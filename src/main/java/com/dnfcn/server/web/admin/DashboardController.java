package com.dnfcn.server.web.admin;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 控制台首页、在线会话、实时日志、全服公告、审计日志。 */
@RestController
@RequestMapping("/api/admin")
@RequireRole(1)
public class DashboardController {

    private final SessionManager sessions;
    private final NettyServers netty;
    private final ScriptRuntime runtime;
    private final ScriptStore store;
    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final GameFileService files;
    private final LogHub logs;
    private final JdbcTemplate jdbc;
    private final DnfProperties props;
    private final ApiSupport api;
    private final ServerConfigService serverConfig;

    public DashboardController(SessionManager sessions, NettyServers netty, ScriptRuntime runtime, ScriptStore store, PvfService pvf,
                               PvfCatalogs catalogs, GameFileService files, LogHub logs, JdbcTemplate jdbc, DnfProperties props, ApiSupport api,
                               ServerConfigService serverConfig) {
        this.sessions = sessions;
        this.netty = netty;
        this.runtime = runtime;
        this.store = store;
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.files = files;
        this.logs = logs;
        this.jdbc = jdbc;
        this.props = props;
        this.api = api;
        this.serverConfig = serverConfig;
    }

    @GetMapping("/dashboard")
    public Map<String, Object> dashboard() {
        Map<String, Object> m = new LinkedHashMap<>();
        Runtime rt = Runtime.getRuntime();
        m.put("uptimeMs", ManagementFactory.getRuntimeMXBean().getUptime());
        m.put("javaVersion", System.getProperty("java.version"));
        m.put("memory", Map.of("used", rt.totalMemory() - rt.freeMemory(), "total", rt.totalMemory(), "max", rt.maxMemory()));
        m.put("sessions", sessions.count());
        m.put("online", sessions.playing().size());
        m.put("accounts", jdbc.queryForObject("SELECT COUNT(*) FROM accounts", Long.class));
        m.put("characters", jdbc.queryForObject("SELECT COUNT(*) FROM characters WHERE deleted = 0", Long.class));
        m.put("listeners", netty.status());
        m.put("lanes", runtime.laneInfo());
        m.put("scripts", Map.of("total", store.all().size(), "generation", store.generation(),
                "errors", runtime.stats().values().stream().mapToLong(s -> s.errors.get()).sum(),
                "calls", runtime.stats().values().stream().mapToLong(s -> s.calls.get()).sum()));
        m.put("pvf", Map.of("loaded", pvf.isLoaded(), "path", pvf.pvfPath().toString(),
                "entries", pvf.isLoaded() ? pvf.archive().size() : 0, "catalogs", new ArrayList<>(catalogs.all().keySet()), "cache", pvf.cacheSize()));
        m.put("files", Map.of("version", files.manifestVersion(), "count", files.manifest().size(), "size", files.totalSize(), "scanning", files.isScanning()));
        m.put("config", Map.of("serverName", serverConfig.serverName(), "publicHost", serverConfig.publicIp(),
                "publicHostValue", serverConfig.settings().hostValue(), "webUrl", serverConfig.webUrl(), "bridgePorts", props.getBridge().getPorts(),
                "channels", serverConfig.channels().stream().map(c -> Map.of("id", c.id(), "port", c.port(), "name", c.name(),
                        "enabled", c.enabled(), "running", netty.isChannelRunning(c.id()))).toList(),
                "udpPort", props.getUdp().getPort(), "aesKey", props.getChannel().getAesKey(), "notifyPadding", props.getChannel().getNotifyPadding()));
        return m;
    }

    @GetMapping("/sessions")
    public List<Map<String, Object>> sessions() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (GameSession s : sessions.all()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", s.id());
            m.put("scope", s.scope());
            m.put("port", s.port());
            m.put("channelId", s.channelDef() == null ? null : s.channelDef().getId());
            m.put("remoteIp", s.remoteIp());
            m.put("connectedAt", s.connectedAt());
            m.put("lastActiveAt", s.lastActiveAt());
            m.put("rx", s.rxPackets());
            m.put("tx", s.txPackets());
            m.put("lane", s.lane().index());
            m.put("timers", s.timerCount());
            m.put("accountId", s.account() == null ? null : s.account().id());
            m.put("username", s.account() == null ? null : s.account().username());
            m.put("characterId", s.character() == null ? null : s.character().id());
            m.put("characterName", s.character() == null ? null : s.character().name());
            m.put("level", s.character() == null ? null : s.character().row().getLong("level"));
            m.put("job", s.character() == null ? null : s.character().row().getLong("job"));
            out.add(m);
        }
        return out;
    }

    @PostMapping("/sessions/{id}/kick")
    public Map<String, Object> kick(@PathVariable long id, HttpServletRequest req) {
        GameSession s = sessions.get(id);
        if (s == null) throw new IllegalArgumentException("会话不存在");
        api.audit(req, "踢下线", s.label(), null);
        s.close("GM 踢下线");
        return Map.of("ok", true);
    }

    public record Broadcast(String message) {}

    /** 全服公告：调用 gm 公共库的 broadcast(null, message)。 */
    @PostMapping("/broadcast")
    public Map<String, Object> broadcast(@RequestBody Broadcast b, HttpServletRequest req) throws Exception {
        api.audit(req, "全服公告", null, b.message());
        Object r = runtime.callLibrary(null, "gm", "broadcast", b.message()).get();
        return Map.of("ok", true, "result", r == null ? "" : r);
    }

    @GetMapping("/logs")
    public List<LogHub.Entry> logs(@RequestParam(defaultValue = "0") long after, @RequestParam(defaultValue = "500") int limit) {
        return logs.since(after, Math.min(5000, limit));
    }

    @GetMapping("/logs/stream")
    public SseEmitter stream() {
        return logs.subscribe();
    }

    @RequireRole(2)
    @PostMapping("/logs/clear")
    public Map<String, Object> clearLogs() {
        logs.clear();
        return Map.of("ok", true);
    }

    @GetMapping("/audit")
    public Map<String, Object> audit(@RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "50") int size,
                                     @RequestParam(required = false) String q) {
        int sz = Math.min(200, Math.max(1, size));
        int off = (Math.max(1, page) - 1) * sz;
        String where = q == null || q.isBlank() ? "" : " WHERE operator LIKE ? OR action LIKE ? OR target LIKE ?";
        Object[] args = q == null || q.isBlank() ? new Object[0] : new Object[]{"%" + q + "%", "%" + q + "%", "%" + q + "%"};
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log" + where, Long.class, args);
        List<Object> a2 = new ArrayList<>(List.of(args));
        a2.add(sz);
        a2.add(off);
        return Map.of("total", total == null ? 0 : total,
                "items", jdbc.queryForList("SELECT * FROM audit_log" + where + " ORDER BY id DESC LIMIT ? OFFSET ?", a2.toArray()));
    }
}
