package com.dnfcn.server.script;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.data.AccountData;
import com.dnfcn.server.data.CharacterData;
import com.dnfcn.server.data.JsValues;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.Lane;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.net.Packet;
import com.dnfcn.server.script.api.JsDb;
import com.dnfcn.server.script.api.JsPvf;
import com.dnfcn.server.script.api.JsServer;
import com.dnfcn.server.script.api.JsSession;
import com.dnfcn.server.script.api.JsUtil;
import com.dnfcn.server.script.api.PacketReader;
import com.dnfcn.server.script.api.PacketWriter;
import com.dnfcn.server.script.api.RemoteSession;
import jakarta.annotation.PreDestroy;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Engine;
import org.graalvm.polyglot.HostAccess;
import org.graalvm.polyglot.PolyglotException;
import org.graalvm.polyglot.Source;
import org.graalvm.polyglot.SourceSection;
import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyExecutable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * JS 协议引擎。
 * <p>
 * Java 负责网络拆包、解密、会话与存档；每个协议包按 (来源, cls, 协议号) 找到对应脚本的
 * {@code handle(s, pkt)} 执行。每条业务线程拥有独立的 GraalJS 上下文；脚本仓库代次变化时，
 * 线程在下一次执行前丢弃已编译的处理函数与公共库缓存，实现热更新。
 * 每次处理结束后自动把会话的账号 / 角色脏数据写回 MySQL。
 */
@Service
public class ScriptRuntime {

    private static final Logger log = LoggerFactory.getLogger(ScriptRuntime.class);
    private static final ThreadLocal<GameSession> CURRENT = new ThreadLocal<>();
    private static final ThreadLocal<String> CURRENT_SCRIPT = new ThreadLocal<>();
    private static final String WRAP_HEAD = "(function(module, exports){";

    private final ScriptServices services;
    private final ScriptStore store;
    private final LogHub logs;
    private final Map<Integer, LaneRuntime> runtimes = new ConcurrentHashMap<>();
    private final Map<Long, ScriptStats> stats = new ConcurrentHashMap<>();
    private final Map<Integer, ScheduledFuture<?>> globalTimers = new ConcurrentHashMap<>();
    private final AtomicInteger globalTimerSeq = new AtomicInteger();
    private final ScheduledExecutorService watchdog = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "script-watchdog");
        t.setDaemon(true);
        return t;
    });
    private Engine engine;
    private HostAccess hostAccess;
    private String prelude;

    public ScriptRuntime(ScriptServices services, ScriptStore store, LogHub logs) {
        this.services = services;
        this.store = store;
        this.logs = logs;
    }

    public ScriptServices services() { return services; }
    public ScriptStore store() { return store; }

    public synchronized void init() throws IOException {
        if (engine != null) return;
        engine = Engine.newBuilder("js")
                .option("engine.WarnInterpreterOnly", "false")
                .build();
        hostAccess = ScriptHostAccess.build();
        prelude = new String(new ClassPathResource("scripts/_prelude.js").getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        log.info("JS 引擎就绪：{} {}", engine.getImplementationName(), engine.getVersion());
    }

    // =====================================================================
    // 每条业务线程的 JS 上下文
    // =====================================================================

    private final class LaneRuntime {
        final Lane lane;
        final Context ctx;
        final Map<Long, Value> handlers = new HashMap<>();
        final Map<Long, Integer> handlerVersions = new HashMap<>();
        final Value resetModules;
        long generation;

        LaneRuntime(Lane lane) {
            this.lane = lane;
            this.ctx = newContext();
            Value b = ctx.getBindings("js");
            b.putMember("__log", (ProxyExecutable) a -> {
                logScript(a.length > 0 ? a[0].asString() : "INFO", a.length > 1 ? a[1].asString() : "");
                return null;
            });
            b.putMember("__host_loadLib", (ProxyExecutable) a -> loadLibrary(a[0].asString()));
            b.putMember("server", new JsServer(ScriptRuntime.this));
            b.putMember("db", new JsDb(services.repo()));
            b.putMember("pvf", new JsPvf(services.pvf(), services.catalogs()));
            b.putMember("util", new JsUtil());
            b.putMember("writer", (ProxyExecutable) a -> new PacketWriter());
            b.putMember("reader", (ProxyExecutable) a -> new PacketReader(a.length > 0 ? PacketWriter.toBytes(JsValues.toJava(a[0])) : new byte[0]));
            ctx.eval(Source.newBuilder("js", prelude, "prelude.js").buildLiteral());
            resetModules = b.getMember("__resetModules");
            generation = store.generation();
        }

        void ensureFresh() {
            long g = store.generation();
            if (g != generation) {
                handlers.clear();
                handlerVersions.clear();
                resetModules.executeVoid();
                generation = g;
            }
        }

        /** 编译（或取缓存）协议/事件处理函数。 */
        Value handler(ScriptRecord rec) {
            Value fn = handlers.get(rec.id());
            Integer v = handlerVersions.get(rec.id());
            if (fn != null && v != null && v == rec.version()) return fn;
            String code = WRAP_HEAD + rec.content()
                    + "\n;return (typeof handle === 'function') ? handle : (module.exports && module.exports.handle);})";
            Value factory = ctx.eval(Source.newBuilder("js", code, rec.sourceName()).buildLiteral());
            Value module = ctx.eval("js", "({ exports: {} })");
            fn = factory.execute(module, module.getMember("exports"));
            if (fn == null || !fn.canExecute()) throw new IllegalStateException(rec.sourceName() + " 没有定义 handle(s, pkt) 函数");
            handlers.put(rec.id(), fn);
            handlerVersions.put(rec.id(), rec.version());
            return fn;
        }

        /** require(name) 的宿主端：返回库的工厂函数（module, exports）。 */
        Value loadLibrary(String name) {
            ScriptRecord rec = store.library(name);
            if (rec == null || !rec.enabled()) return null;
            String code = WRAP_HEAD + rec.content() + "\n})";
            return ctx.eval(Source.newBuilder("js", code, rec.sourceName()).buildLiteral());
        }
    }

    private Context newContext() {
        return Context.newBuilder("js")
                .engine(engine)
                .allowHostAccess(hostAccess)
                .allowHostClassLookup(c -> false)
                .allowExperimentalOptions(true)
                .option("js.foreign-object-prototype", "true")
                .option("js.ecmascript-version", "latest")
                .build();
    }

    private LaneRuntime laneRuntime(Lane lane) {
        if (!lane.inLane()) throw new IllegalStateException("脚本只能在业务线程中执行");
        return runtimes.computeIfAbsent(lane.index(), i -> new LaneRuntime(lane));
    }

    // =====================================================================
    // 执行入口
    // =====================================================================

    /** 收到协议包：投递到会话线程执行对应脚本。 */
    public void dispatch(GameSession s, Packet p) {
        s.lane().execute(() -> handlePacket(s, p));
    }

    private void handlePacket(GameSession s, Packet p) {
        if (s.isClosed()) return;
        LaneRuntime r;
        try {
            r = laneRuntime(s.lane());
            r.ensureFresh();
        } catch (Throwable t) {
            logs.error("script", s.label(), "JS 上下文初始化失败: " + t);
            return;
        }
        ScriptRecord rec = store.protocol(p.scope(), p.cls(), p.id());
        if (rec == null || !rec.enabled()) {
            logs.warn("packet", s.label(), "未实现协议 " + p.scope() + " cls=" + p.cls() + " id=" + p.id()
                    + " len=" + p.payload().length + " " + GameCrypto.hex(p.payload(), 64));
            ScriptRecord ev = store.event("packet.unhandled");
            if (ev != null && ev.enabled()) invoke(r, ev, s, js(s), new PacketReader(p));
            return;
        }
        invoke(r, rec, s, js(s), new PacketReader(p));
    }

    /** 执行脚本函数（含超时保护、统计、错误日志与自动落库）。 */
    private Object invoke(LaneRuntime r, ScriptRecord rec, GameSession s, Object... args) {
        ScriptStats st = stats.computeIfAbsent(rec.id(), k -> new ScriptStats());
        long t0 = System.nanoTime();
        GameSession prevSession = CURRENT.get();
        String prevScript = CURRENT_SCRIPT.get();
        CURRENT.set(s);
        CURRENT_SCRIPT.set(rec.sourceName());
        ScheduledFuture<?> wd = watchdog.schedule(() -> interrupt(r), services.props().getScript().getTimeoutMs(), TimeUnit.MILLISECONDS);
        try {
            Value fn = r.handler(rec);
            Value res = fn.execute(args);
            return res == null || res.isNull() ? null : JsValues.toJava(res);
        } catch (PolyglotException e) {
            String msg = describe(e, rec);
            st.error(msg);
            logs.error("script", s == null ? null : s.label(), msg);
            return null;
        } catch (Throwable e) {
            String msg = rec.sourceName() + ": " + e;
            st.error(msg);
            logs.error("script", s == null ? null : s.label(), msg);
            log.error("脚本执行异常 {}", rec.sourceName(), e);
            return null;
        } finally {
            wd.cancel(false);
            st.record(System.nanoTime() - t0);
            CURRENT.set(prevSession);
            CURRENT_SCRIPT.set(prevScript);
            if (s != null && prevSession == null) flush(s);
        }
    }

    private void interrupt(LaneRuntime r) {
        try {
            r.ctx.interrupt(Duration.ofSeconds(2));
            logs.error("script", null, "脚本执行超时（>" + services.props().getScript().getTimeoutMs() + "ms），已中断");
        } catch (TimeoutException e) {
            logs.error("script", null, "脚本超时且无法中断，线程 lane-" + r.lane.index() + " 可能卡死");
        }
    }

    /** 触发事件脚本（如 channel.connect）；会话为空时在 0 号线程执行。 */
    public CompletableFuture<Object> fireEvent(GameSession s, String event, Object... args) {
        Lane lane = s != null ? s.lane() : services.sessions().lane(0);
        return lane.submit(() -> {
            ScriptRecord rec = store.event(event);
            if (rec == null || !rec.enabled()) return null;
            LaneRuntime r = laneRuntime(lane);
            r.ensureFresh();
            Object[] full = new Object[args.length + 1];
            full[0] = s == null ? null : js(s);
            System.arraycopy(args, 0, full, 1, args.length);
            return invoke(r, rec, s, full);
        });
    }

    /**
     * 调用公共库导出的函数（Web 控制台 GM 操作等使用）。会话不为空时在其线程执行，
     * 第一个参数自动传入该会话的 {@code s}；返回值转换为 Java 对象。
     */
    public CompletableFuture<Object> callLibrary(GameSession s, String lib, String fn, Object... args) {
        Lane lane = s != null ? s.lane() : services.sessions().lane(0);
        return lane.submit(() -> callLibraryInLane(lane, s, lib, fn, args));
    }

    private Object callLibraryInLane(Lane lane, GameSession s, String lib, String fn, Object[] args) {
        LaneRuntime r = laneRuntime(lane);
        r.ensureFresh();
        GameSession prev = CURRENT.get();
        CURRENT.set(s);
        CURRENT_SCRIPT.set("lib/" + lib + ".js");
        try {
            Value exports = r.ctx.getBindings("js").getMember("require").execute(lib);
            Value f = exports.getMember(fn);
            if (f == null || !f.canExecute()) throw new IllegalArgumentException("库 " + lib + " 没有导出函数 " + fn);
            Object[] full = new Object[args.length + 1];
            full[0] = s == null ? null : js(s);
            for (int i = 0; i < args.length; i++) full[i + 1] = toGuest(r.ctx, args[i]);
            Value res = f.execute(full);
            return res == null || res.isNull() ? null : JsValues.toJava(res);
        } catch (PolyglotException e) {
            String msg = describe(e, null);
            logs.error("script", s == null ? null : s.label(), msg);
            throw new IllegalStateException(msg);
        } finally {
            CURRENT.set(prev);
            CURRENT_SCRIPT.remove();
            if (s != null && prev == null) flush(s);
        }
    }

    /** Java Map/List 转成 JS 对象，方便库函数按普通对象使用参数。 */
    private static Object toGuest(Context ctx, Object o) {
        if (o instanceof Map<?, ?> || o instanceof List<?>) {
            try {
                String json = tools.jackson.databind.json.JsonMapper.builder().build().writeValueAsString(o);
                return ctx.getBindings("js").getMember("JSON").invokeMember("parse", json);
            } catch (Exception e) {
                return o;
            }
        }
        return o;
    }

    /** 跨线程投递：在目标会话线程里执行库函数（不等待结果）。 */
    public void post(GameSession target, String lib, String fn, Object[] args) {
        target.lane().execute(() -> {
            try {
                callLibraryInLane(target.lane(), target, lib, fn, args);
            } catch (Exception e) {
                // 已记录日志
            }
        });
    }

    // =====================================================================
    // 定时器
    // =====================================================================

    /** 会话定时器（在会话线程执行，回调后自动落库），返回定时器编号。 */
    public int sessionTimer(GameSession s, Value fn, long delayMs, long periodMs) {
        if (fn == null || !fn.canExecute()) throw new IllegalArgumentException("setTimeout/setInterval 第一个参数必须是函数");
        String script = CURRENT_SCRIPT.get();
        int[] holder = new int[1];
        Runnable task = () -> {
            if (s.isClosed()) { s.removeTimer(holder[0]); return; }
            runCallback(s, fn, script);
            if (periodMs <= 0) s.removeTimer(holder[0]);
        };
        ScheduledFuture<?> f = periodMs > 0 ? s.lane().scheduleRepeat(task, Math.max(0, delayMs), periodMs)
                : s.lane().schedule(task, Math.max(0, delayMs));
        holder[0] = s.addTimer(f);
        return holder[0];
    }

    /** 全局定时器（在当前线程执行）。 */
    public int globalTimer(Value fn, long delayMs, long periodMs) {
        if (fn == null || !fn.canExecute()) throw new IllegalArgumentException("第一个参数必须是函数");
        Lane lane = null;
        for (Lane l : services.sessions().lanes()) if (l.inLane()) lane = l;
        if (lane == null) throw new IllegalStateException("只能在脚本线程中创建定时器");
        String script = CURRENT_SCRIPT.get();
        int id = globalTimerSeq.incrementAndGet();
        Runnable task = () -> {
            runCallback(null, fn, script);
            if (periodMs <= 0) globalTimers.remove(id);
        };
        ScheduledFuture<?> f = periodMs > 0 ? lane.scheduleRepeat(task, Math.max(0, delayMs), periodMs) : lane.schedule(task, Math.max(0, delayMs));
        globalTimers.put(id, f);
        return id;
    }

    public void clearGlobalTimer(int id) {
        ScheduledFuture<?> f = globalTimers.remove(id);
        if (f != null) f.cancel(false);
    }

    private void runCallback(GameSession s, Value fn, String script) {
        CURRENT.set(s);
        CURRENT_SCRIPT.set(script);
        try {
            fn.executeVoid();
        } catch (PolyglotException e) {
            logs.error("script", s == null ? null : s.label(), "定时器回调出错: " + describe(e, null));
        } catch (Throwable t) {
            logs.error("script", s == null ? null : s.label(), "定时器回调出错: " + t);
        } finally {
            CURRENT.remove();
            CURRENT_SCRIPT.remove();
            if (s != null) flush(s);
        }
    }

    // =====================================================================
    // 会话 / 存档
    // =====================================================================

    public JsSession js(GameSession s) {
        return (JsSession) s.attrs().computeIfAbsent("__js", k -> new JsSession(s, this));
    }

    public RemoteSession remote(GameSession s) {
        return new RemoteSession(s, this);
    }

    /** 绑定账号（登录成功后调用），可选择踢掉该账号的其他频道连接。 */
    public AccountData bindAccount(GameSession s, long accountId, boolean kickOthers) {
        AccountData acc = services.repo().loadAccount(accountId);
        if (acc == null) throw new IllegalArgumentException("账号不存在: " + accountId);
        if (kickOthers) {
            for (GameSession other : services.sessions().byAccount(accountId)) {
                if (other != s) {
                    logs.warn("system", other.label(), "同账号在别处登录，断开旧连接");
                    other.lane().execute(() -> { flush(other); other.close("重复登录"); });
                }
            }
        }
        s.account(acc);
        services.auth().touchLogin(accountId, s.remoteIp());
        return acc;
    }

    /** 载入角色存档（校验归属）；该角色在其他会话中在线时先保存并断开对方。 */
    public CharacterData selectCharacter(GameSession s, long characterId) {
        if (s.account() == null) throw new IllegalStateException("尚未登录");
        if (s.character() != null && s.character().id() == characterId) return s.character();
        if (s.character() != null) unselectCharacter(s);
        GameSession other = services.sessions().byCharacter(characterId);
        if (other != null && other != s) {
            CompletableFuture<Object> f = other.lane().submit(() -> { flush(other); other.character(null); other.close("角色在别处登录"); return null; });
            try { f.get(5, TimeUnit.SECONDS); } catch (Exception ignored) { /* 继续 */ }
        }
        CharacterData ch = services.repo().loadCharacter(characterId);
        if (ch == null) throw new IllegalArgumentException("角色不存在: " + characterId);
        if (ch.accountId() != s.account().id()) throw new IllegalArgumentException("角色不属于当前账号");
        if (ch.row().getLong("deleted") != 0) throw new IllegalArgumentException("角色已删除");
        services.repo().jdbc().update("UPDATE characters SET last_login_at = NOW() WHERE id = ?", characterId);
        s.character(ch);
        s.attrs().put("__selectedAt", System.currentTimeMillis());
        return ch;
    }

    public void unselectCharacter(GameSession s) {
        CharacterData ch = s.character();
        if (ch == null) return;
        Object at = s.attrs().remove("__selectedAt");
        if (at instanceof Long t) ch.row().add("play_seconds", (System.currentTimeMillis() - t) / 1000);
        flush(s);
        s.character(null);
    }

    /** 写回会话的账号与角色脏数据。失败时保留脏标记，下次重试。 */
    public void flush(GameSession s) {
        try {
            services.repo().flush(s.account());
            services.repo().flush(s.character());
        } catch (Exception e) {
            logs.error("system", s.label(), "存档写入失败（稍后重试）: " + e.getMessage());
            log.error("flush failed for {}", s.label(), e);
        }
    }

    /** 连接断开：执行断线事件，保存存档，清理定时器。 */
    public void onDisconnect(GameSession s, String event) {
        s.lane().execute(() -> {
            try {
                ScriptRecord rec = store.event(event);
                if (rec != null && rec.enabled()) invoke(laneRuntime(s.lane()), rec, s, js(s));
            } catch (Throwable t) {
                logs.error("script", s.label(), "断线事件出错: " + t);
            } finally {
                s.clearTimers();
                if (s.character() != null) unselectCharacter(s);
                flush(s);
                services.sessions().unregister(s);
            }
        });
    }

    // =====================================================================
    // 控制台：语法检查 / 运行代码片段 / 统计
    // =====================================================================

    public record Diagnostic(int line, int column, int endLine, int endColumn, String message) {}

    /** 语法检查（不执行），返回错误列表。 */
    public List<Diagnostic> validate(String content, String kind) {
        List<Diagnostic> out = new ArrayList<>();
        String code = WRAP_HEAD + content + "\n})";
        try (Context c = newContext()) {
            c.parse(Source.newBuilder("js", code, "check.js").buildLiteral());
        } catch (PolyglotException e) {
            SourceSection ss = e.getSourceLocation();
            if (ss != null) {
                int col = ss.getStartLine() == 1 ? Math.max(1, ss.getStartColumn() - WRAP_HEAD.length()) : ss.getStartColumn();
                int ecol = ss.getEndLine() == 1 ? Math.max(1, ss.getEndColumn() - WRAP_HEAD.length()) : ss.getEndColumn();
                out.add(new Diagnostic(ss.getStartLine(), col, ss.getEndLine(), ecol + 1, cleanSyntaxMessage(e.getMessage())));
            } else {
                out.add(new Diagnostic(1, 1, 1, 2, cleanSyntaxMessage(e.getMessage())));
            }
        }
        if (out.isEmpty() && !ScriptRecord.LIBRARY.equals(kind) && !content.contains("handle")) {
            out.add(new Diagnostic(1, 1, 1, 2, "提示：协议/事件脚本需要定义 function handle(s, pkt) { ... }"));
        }
        return out;
    }

    /** 去掉 GraalJS 语法错误中的内部包装代码与文件位置，只保留原因。 */
    private static String cleanSyntaxMessage(String msg) {
        if (msg == null) return "语法错误";
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(\\w*Error): check\\.js:\\d+:\\d+ ([^\\r\\n]*)").matcher(msg);
        if (m.find()) return "语法错误：" + m.group(2);
        int nl = msg.indexOf('\n');
        return nl > 0 ? msg.substring(0, nl).trim() : msg;
    }

    /** 在 0 号线程执行一段代码（可访问 server/db/pvf/util/require），返回结果的字符串形式。 */
    public CompletableFuture<String> evalSnippet(String code, Long sessionId) {
        GameSession s = sessionId == null ? null : services.sessions().get(sessionId);
        Lane lane = s != null ? s.lane() : services.sessions().lane(0);
        return lane.submit(() -> {
            LaneRuntime r = laneRuntime(lane);
            r.ensureFresh();
            CURRENT.set(s);
            CURRENT_SCRIPT.set("console.js");
            ScheduledFuture<?> wd = watchdog.schedule(() -> interrupt(r), services.props().getScript().getTimeoutMs(), TimeUnit.MILLISECONDS);
            try {
                Value fn = r.ctx.eval(Source.newBuilder("js", "(function(s){ return eval(" + quote(code) + "); })", "console.js").buildLiteral());
                Value v = fn.execute(s == null ? null : js(s));
                return r.ctx.getBindings("js").getMember("__inspect").execute(v).asString();
            } catch (PolyglotException e) {
                return "错误: " + describe(e, null);
            } finally {
                wd.cancel(false);
                CURRENT.remove();
                CURRENT_SCRIPT.remove();
                if (s != null) flush(s);
            }
        });
    }

    private static String quote(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\u2028' -> sb.append("\\u2028");
                case '\u2029' -> sb.append("\\u2029");
                default -> sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    public Map<Long, ScriptStats> stats() { return stats; }

    public Map<String, Object> laneInfo() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Lane l : services.sessions().lanes()) {
            LaneRuntime r = runtimes.get(l.index());
            m.put("lane-" + l.index(), Map.of("sessions", l.sessions().get(), "contextReady", r != null,
                    "compiled", r == null ? 0 : r.handlers.size(), "generation", r == null ? 0 : r.generation));
        }
        return m;
    }

    // =====================================================================
    // 日志
    // =====================================================================

    private void logScript(String level, String msg) {
        GameSession s = CURRENT.get();
        String script = CURRENT_SCRIPT.get();
        logs.publish(level, "script", s == null ? null : s.label(), (script == null ? "" : "[" + script + "] ") + msg);
    }

    private static String describe(PolyglotException e, ScriptRecord rec) {
        StringBuilder sb = new StringBuilder();
        if (e.isInterrupted() || e.isCancelled()) sb.append("执行被中断（超时）");
        else sb.append(e.getMessage());
        SourceSection ss = e.getSourceLocation();
        if (ss != null) sb.append(" @ ").append(ss.getSource().getName()).append(':').append(ss.getStartLine());
        else if (rec != null) sb.append(" @ ").append(rec.sourceName());
        int n = 0;
        for (PolyglotException.StackFrame f : e.getPolyglotStackTrace()) {
            if (!f.isGuestFrame() || f.getSourceLocation() == null) continue;
            if (n++ >= 6) break;
            sb.append("\n    at ").append(f.getRootName()).append(" (").append(f.getSourceLocation().getSource().getName())
                    .append(':').append(f.getSourceLocation().getStartLine()).append(')');
        }
        return sb.toString();
    }

    @PreDestroy
    public void shutdown() {
        watchdog.shutdownNow();
        for (ScheduledFuture<?> f : globalTimers.values()) f.cancel(false);
    }

    /** 当前线程正在处理的会话（Java 扩展 API 使用）。 */
    public static GameSession currentSession() { return CURRENT.get(); }

    /** 供认证使用。 */
    public AuthService auth() { return services.auth(); }
}
