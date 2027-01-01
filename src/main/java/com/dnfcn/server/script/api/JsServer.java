package com.dnfcn.server.script.api;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.script.ScriptRuntime;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 全局对象 {@code server}：在线会话、广播、跨线程投递、全局共享数据、服务端配置、游戏日计算。
 */
public final class JsServer extends ApiObject {

    /** 全局共享数据（JSON 文本），所有线程可见。 */
    private static final Map<String, String> SHARED = new ConcurrentHashMap<>();

    public JsServer(ScriptRuntime rt) {
        var svc = rt.services();
        DnfProperties p = svc.props();

        prop("now", System::currentTimeMillis);
        prop("unix", () -> System.currentTimeMillis() / 1000);
        prop("generation", () -> rt.store().generation());
        prop("online", () -> svc.sessions().playing().size());
        prop("config", () -> {
            ServerConfigService cfg = svc.config();
            Map<String, Object> m = new LinkedHashMap<>();
            String ip = cfg.publicIp();
            m.put("serverName", cfg.serverName());
            m.put("publicHostMode", cfg.settings().hostMode());
            m.put("publicHostValue", cfg.settings().hostValue());
            m.put("publicIp", ip);
            // 兼容旧脚本：publicHost 等于解析后的对外 IP
            m.put("publicHost", ip);
            m.put("webUrl", cfg.webUrl());
            m.put("serverGroup", p.getChannel().getServerGroup());
            m.put("udpPort", p.getUdp().getPort());
            m.put("relayTcpPort", p.getRelay().isEnabled() ? p.getRelay().getPort() : 0);
            m.put("bridgePorts", ProxyArray.fromList(new ArrayList<>(p.getBridge().getPorts())));
            List<Object> chs = new ArrayList<>();
            for (ServerConfigService.ChannelConfig c : cfg.channels()) {
                Map<String, Object> cm = new LinkedHashMap<>();
                cm.put("id", c.id());
                cm.put("port", c.port());
                cm.put("name", c.name());
                cm.put("maxUsers", c.maxUsers());
                cm.put("type", c.type());
                cm.put("users", countOn(rt, c.id()));
                cm.put("host", cfg.channelHost(c));
                cm.put("enabled", c.enabled());
                cm.put("running", svc.netty().isChannelRunning(c.id()));
                chs.add(ProxyObject.fromMap(cm));
            }
            m.put("channels", ProxyArray.fromList(chs));
            return ProxyObject.fromMap(m);
        });

        fn("sessions", a -> {
            List<Object> l = new ArrayList<>();
            for (GameSession gs : svc.sessions().playing()) l.add(rt.remote(gs));
            return ProxyArray.fromList(l);
        });
        fn("session", a -> {
            GameSession gs = svc.sessions().get(num(a, 0));
            return gs == null ? null : rt.remote(gs);
        });
        fn("byCharacter", a -> {
            GameSession gs = svc.sessions().byCharacter(num(a, 0));
            return gs == null ? null : rt.remote(gs);
        });
        fn("byName", a -> {
            String n = str(a, 0);
            for (GameSession gs : svc.sessions().playing()) if (n.equals(gs.character().name())) return rt.remote(gs);
            return null;
        });
        fn("broadcast", a -> {
            int cls = (int) num(a, 0), id = (int) num(a, 1);
            byte[] data = bytes(a, 2);
            long channelId = num(a, 3, 0);
            int n = 0;
            for (GameSession gs : svc.sessions().playing()) {
                if (channelId != 0 && (gs.channelDef() == null || gs.channelDef().getId() != channelId)) continue;
                gs.send(cls, id, data);
                n++;
            }
            return n;
        });
        fn("post", a -> {
            GameSession gs = svc.sessions().get(num(a, 0));
            if (gs == null) return false;
            rt.post(gs, str(a, 1), str(a, 2), javaArgs(a, 3));
            return true;
        });
        fn("setTimeout", a -> rt.globalTimer(arg(a, 0), num(a, 1, 0), 0));
        fn("setInterval", a -> rt.globalTimer(arg(a, 0), num(a, 1, 1000), Math.max(100, num(a, 1, 1000))));
        fn("clearTimer", a -> { rt.clearGlobalTimer((int) num(a, 0, 0)); return null; });

        // 共享数据（JSON 序列化后保存，跨线程安全）
        fn("sharedGet", a -> {
            String raw = SHARED.get(str(a, 0));
            if (raw == null) return has(a, 1) ? a[1] : null;
            return json().invokeMember("parse", raw);
        });
        fn("sharedSet", a -> {
            String k = str(a, 0);
            if (!has(a, 1)) SHARED.remove(k);
            else SHARED.put(k, json().invokeMember("stringify", a[1]).asString());
            return null;
        });
        // 原子比较并写入：当前值（JSON 比较）等于 expected 时写入 value，返回是否成功；expected 为 null 表示「键不存在」
        fn("sharedCompareAndSet", a -> {
            String k = str(a, 0);
            String expected = has(a, 1) ? json().invokeMember("stringify", a[1]).asString() : null;
            String next = has(a, 2) ? json().invokeMember("stringify", a[2]).asString() : null;
            boolean[] ok = {false};
            SHARED.compute(k, (key, cur) -> {
                if (java.util.Objects.equals(cur, expected)) {
                    ok[0] = true;
                    return next;
                }
                return cur;
            });
            return ok[0];
        });
        // 读取服务端数据目录（dnf.paths.data）下的文本文件，默认 GBK；不允许 .. 越界
        fn("readDataFile", a -> {
            java.nio.file.Path base = java.nio.file.Path.of(p.getPaths().getData()).toAbsolutePath().normalize();
            java.nio.file.Path f = base.resolve(str(a, 0)).normalize();
            if (!f.startsWith(base)) throw new IllegalArgumentException("非法路径");
            if (!java.nio.file.Files.isRegularFile(f)) return null;
            try {
                return new String(java.nio.file.Files.readAllBytes(f), java.nio.charset.Charset.forName(str(a, 1, "GBK")));
            } catch (java.io.IOException e) {
                throw new IllegalStateException("读取失败: " + e.getMessage());
            }
        });
        // 持久化的服务端 kv（server_kv 表）
        fn("kvGet", a -> {
            String raw = svc.repo().serverKv(str(a, 0));
            if (raw == null) return has(a, 1) ? a[1] : null;
            return json().invokeMember("parse", raw);
        });
        fn("kvSet", a -> {
            svc.repo().serverKv(str(a, 0), has(a, 1) ? json().invokeMember("stringify", a[1]).asString() : null);
            return null;
        });

        // 游戏日：北京时间每天 06:00 为日界线，返回自 1970 起的天序号
        fn("gameDay", a -> gameDay(has(a, 0) ? num(a, 0) : System.currentTimeMillis() / 1000));
    }

    public static long gameDay(long unixSeconds) {
        long shifted = unixSeconds + ZoneOffset.ofHours(8).getTotalSeconds() - 6 * 3600;
        return Math.floorDiv(shifted, 86400);
    }

    private static int countOn(ScriptRuntime rt, int channelId) {
        int n = 0;
        for (GameSession gs : rt.services().sessions().playing()) if (gs.channelDef() != null && gs.channelDef().getId() == channelId) n++;
        return n;
    }

    private static Value json() {
        return Context.getCurrent().getBindings("js").getMember("JSON");
    }
}
