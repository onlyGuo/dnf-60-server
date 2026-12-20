package com.dnfcn.server.web.admin;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.env.Environment;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 服务器信息配置与频道管理（仅超级管理员）。修改立即生效并写审计日志；说明见 docs/SERVER_CONFIG.md。
 */
@RestController
@RequestMapping("/api/admin/server")
@RequireRole(2)
public class ServerAdminController {

    private final ServerConfigService config;
    private final NettyServers netty;
    private final DnfProperties props;
    private final Environment env;
    private final ApiSupport api;

    public ServerAdminController(ServerConfigService config, NettyServers netty, DnfProperties props, Environment env, ApiSupport api) {
        this.config = config;
        this.netty = netty;
        this.props = props;
        this.env = env;
        this.api = api;
    }

    // =====================================================================
    // 服务器设置
    // =====================================================================

    @GetMapping("/settings")
    public Map<String, Object> settings() {
        ServerConfigService.Settings s = config.settings();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("serverName", s.serverName());
        m.put("publicHostMode", s.hostMode());
        m.put("publicHostValue", s.hostValue());
        m.put("webPort", s.webPort());
        m.put("webUrl", s.webUrl());
        m.put("effectiveWebUrl", config.webUrl());
        m.put("publicIp", config.publicIp());
        ServerConfigService.Resolution r = ServerConfigService.MODE_DDNS.equals(s.hostMode()) ? config.resolution(s.hostValue()) : null;
        m.put("ddns", r == null ? null : resolutionView(r));
        m.put("updatedBy", s.updatedBy());
        m.put("updatedAt", s.updatedAt());
        Map<String, Object> ro = new LinkedHashMap<>();
        ro.put("bridgePorts", props.getBridge().getPorts());
        ro.put("loginBridgePort", config.bridgePort());
        ro.put("udpEnabled", props.getUdp().isEnabled());
        ro.put("udpPort", props.getUdp().getPort());
        ro.put("bindHost", props.getBindHost());
        ro.put("httpPort", env.getProperty("server.port", Integer.class, 8080));
        ro.put("note", "以上项目在 application.yml 中配置，修改后重启生效");
        m.put("readonly", ro);
        m.put("restartRequired", List.of("bridgePorts", "udpPort", "bindHost", "httpPort"));
        return m;
    }

    public record SettingsReq(String serverName, String publicHostMode, String publicHostValue, Integer webPort, String webUrl) {}

    @PutMapping("/settings")
    public Map<String, Object> saveSettings(@RequestBody SettingsReq r, HttpServletRequest req) {
        ServerConfigService.Settings before = config.settings();
        ServerConfigService.Settings after = config.updateSettings(r.serverName(), r.publicHostMode(), r.publicHostValue(), r.webPort(), r.webUrl(),
                ApiSupport.operator(req));
        api.audit(req, "修改服务器设置", after.serverName(), describe(before) + " → " + describe(after));
        return settings();
    }

    private static String describe(ServerConfigService.Settings s) {
        return "名称=" + s.serverName() + " 地址=" + s.hostMode() + ":" + s.hostValue() + " Web端口=" + s.webPort() + " Web地址=" + s.webUrl();
    }

    /** 立即解析服务器与各频道用到的 DDNS 域名，返回服务器对外 IP。 */
    @PostMapping("/settings/resolve")
    public Map<String, Object> resolve(HttpServletRequest req) {
        String ip = config.resolveAll();
        ServerConfigService.Settings s = config.settings();
        List<Map<String, Object>> list = new ArrayList<>();
        for (ServerConfigService.Resolution r : config.resolutions().values()) list.add(resolutionView(r));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ip", ip);
        m.put("mode", s.hostMode());
        m.put("host", s.hostValue());
        ServerConfigService.Resolution own = ServerConfigService.MODE_DDNS.equals(s.hostMode()) ? config.resolution(s.hostValue()) : null;
        m.put("error", own == null ? null : own.error());
        m.put("resolutions", list);
        api.audit(req, "立即解析 DDNS", s.hostValue(), "IP=" + ip);
        return m;
    }

    private static Map<String, Object> resolutionView(ServerConfigService.Resolution r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("host", r.host());
        m.put("ip", r.ip());
        m.put("resolvedAt", r.resolvedAt() == 0 ? null : r.resolvedAt());
        m.put("error", r.error());
        m.put("errorAt", r.errorAt() == 0 ? null : r.errorAt());
        return m;
    }

    // =====================================================================
    // 频道
    // =====================================================================

    @GetMapping("/channels")
    public List<Map<String, Object>> channels() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ServerConfigService.ChannelConfig c : config.channels()) out.add(view(c));
        return out;
    }

    private Map<String, Object> view(ServerConfigService.ChannelConfig c) {
        NettyServers.ChannelStatus st = netty.channelStatus(c.id());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.id());
        m.put("port", c.port());
        m.put("name", c.name());
        m.put("type", c.type());
        m.put("maxUsers", c.maxUsers());
        m.put("hostMode", c.hostMode());
        m.put("hostValue", c.hostValue());
        m.put("host", config.channelHost(c));
        m.put("enabled", c.enabled());
        m.put("sortOrder", c.sortOrder());
        m.put("remark", c.remark());
        m.put("running", st.running());
        m.put("listeningPort", st.running() ? st.port() : null);
        m.put("paused", st.paused());
        m.put("error", st.error());
        m.put("startedAt", st.startedAt() == 0 ? null : st.startedAt());
        m.put("connections", st.connections());
        m.put("online", st.online());
        m.put("restartPending", st.running() && st.port() != c.port());
        return m;
    }

    public record ChannelReq(Integer id, Integer port, String name, String type, Integer maxUsers, String hostMode, String hostValue,
                             Boolean enabled, Integer sortOrder, String remark) {}

    @PostMapping("/channels")
    public Map<String, Object> create(@RequestBody ChannelReq r, HttpServletRequest req) {
        if (r.id() == null) throw new IllegalArgumentException("缺少频道号 id");
        if (r.port() == null) throw new IllegalArgumentException("缺少端口 port");
        ServerConfigService.ChannelConfig c = config.createChannel(new ServerConfigService.ChannelConfig(r.id(), r.port(), r.name(), r.type(),
                r.maxUsers() == null ? 0 : r.maxUsers(), r.hostMode(), r.hostValue(), r.enabled() == null || r.enabled(),
                r.sortOrder() == null ? nextSort() : r.sortOrder(), r.remark()));
        NettyServers.ChannelStatus st = netty.syncChannel(c.id());
        api.audit(req, "新建频道", "频道 " + c.id(), c.toString());
        return withWarning(view(c), st);
    }

    private int nextSort() {
        int max = -1;
        for (ServerConfigService.ChannelConfig c : config.channels()) max = Math.max(max, c.sortOrder());
        return max + 1;
    }

    @PutMapping("/channels/{id}")
    public Map<String, Object> update(@PathVariable int id, @RequestBody ChannelReq r, HttpServletRequest req) {
        ServerConfigService.ChannelConfig old = config.channel(id);
        if (old == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        if (r.id() != null && r.id() != id) throw new IllegalArgumentException("频道号不能修改（如需更换请新建频道后删除旧频道）");
        ServerConfigService.ChannelConfig c = config.updateChannel(id, new ServerConfigService.ChannelConfig(id,
                r.port() == null ? old.port() : r.port(),
                r.name() == null ? old.name() : r.name(),
                r.type() == null ? old.type() : r.type(),
                r.maxUsers() == null ? old.maxUsers() : r.maxUsers(),
                r.hostMode() == null ? old.hostMode() : r.hostMode(),
                r.hostValue() == null ? old.hostValue() : r.hostValue(),
                r.enabled() == null ? old.enabled() : r.enabled(),
                r.sortOrder() == null ? old.sortOrder() : r.sortOrder(),
                r.remark() == null ? old.remark() : r.remark()));
        NettyServers.ChannelStatus st = netty.syncChannel(id);
        api.audit(req, "修改频道", "频道 " + id, old + " → " + c);
        return withWarning(view(c), st);
    }

    private static Map<String, Object> withWarning(Map<String, Object> view, NettyServers.ChannelStatus st) {
        if (st != null && st.error() != null) view.put("warning", "配置已保存，但" + st.error());
        return view;
    }

    @DeleteMapping("/channels/{id}")
    public Map<String, Object> delete(@PathVariable int id, HttpServletRequest req) {
        ServerConfigService.ChannelConfig old = config.channel(id);
        if (old == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        int kicked = netty.stopChannel(id, "频道已删除");
        config.deleteChannel(id);
        netty.syncChannel(id);
        api.audit(req, "删除频道", "频道 " + id, old + "，断开 " + kicked + " 个连接");
        return Map.of("ok", true, "kicked", kicked);
    }

    @PostMapping("/channels/{id}/start")
    public Map<String, Object> start(@PathVariable int id, HttpServletRequest req) {
        ServerConfigService.ChannelConfig c = require(id);
        try {
            netty.startChannel(id);
        } catch (IllegalStateException e) {
            api.audit(req, "启动频道", "频道 " + id, "失败：" + e.getMessage());
            throw e;
        }
        api.audit(req, "启动频道", "频道 " + id, "端口 " + c.port());
        return view(c);
    }

    @PostMapping("/channels/{id}/stop")
    public Map<String, Object> stop(@PathVariable int id, HttpServletRequest req) {
        ServerConfigService.ChannelConfig c = require(id);
        int kicked = netty.stopChannel(id, "频道已停止");
        api.audit(req, "停止频道", "频道 " + id, "断开 " + kicked + " 个连接");
        Map<String, Object> m = view(c);
        m.put("kicked", kicked);
        return m;
    }

    @PostMapping("/channels/{id}/restart")
    public Map<String, Object> restart(@PathVariable int id, HttpServletRequest req) {
        ServerConfigService.ChannelConfig c = require(id);
        try {
            netty.restartChannel(id);
        } catch (IllegalStateException e) {
            api.audit(req, "重启频道", "频道 " + id, "失败：" + e.getMessage());
            throw e;
        }
        api.audit(req, "重启频道", "频道 " + id, "端口 " + c.port());
        return view(c);
    }

    private ServerConfigService.ChannelConfig require(int id) {
        ServerConfigService.ChannelConfig c = config.channel(id);
        if (c == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        return c;
    }
}
