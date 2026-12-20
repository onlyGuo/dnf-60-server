package com.dnfcn.server.web;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.update.PatchService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 前台门户公开接口：服务器状态、公告、排行榜、下载信息。 */
@RestController
@RequestMapping("/api/portal")
public class PortalController {

    private final DnfProperties props;
    private final SessionManager sessions;
    private final JdbcTemplate jdbc;
    private final GameFileService files;
    private final PatchService patch;
    private final ServerConfigService config;
    private final NettyServers netty;

    public PortalController(DnfProperties props, SessionManager sessions, JdbcTemplate jdbc, GameFileService files, PatchService patch,
                            ServerConfigService config, NettyServers netty) {
        this.props = props;
        this.sessions = sessions;
        this.jdbc = jdbc;
        this.files = files;
        this.patch = patch;
        this.config = config;
        this.netty = netty;
    }

    @GetMapping("/status")
    public Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        List<GameSession> playing = sessions.playing();
        m.put("online", playing.size());
        List<Map<String, Object>> chs = new ArrayList<>();
        for (ServerConfigService.ChannelConfig c : config.channels()) {
            if (!c.enabled()) continue;
            long users = playing.stream().filter(s -> s.channelDef() != null && s.channelDef().getId() == c.id()).count();
            chs.add(Map.of("id", c.id(), "name", c.name(), "type", c.type(), "users", users, "maxUsers", c.maxUsers(),
                    "running", netty.isChannelRunning(c.id())));
        }
        m.put("serverName", config.serverName());
        m.put("serverUrl", config.webUrl());
        m.put("channels", chs);
        m.put("serverTime", System.currentTimeMillis());
        m.put("accounts", jdbc.queryForObject("SELECT COUNT(*) FROM accounts", Long.class));
        m.put("characters", jdbc.queryForObject("SELECT COUNT(*) FROM characters WHERE deleted = 0", Long.class));
        m.put("manifestVersion", files.manifestVersion());
        m.put("totalFiles", files.manifest().size());
        m.put("totalSize", files.totalSize());
        // patchAvailable：主推的 patch.zip（原样安装器 + server.ini）可下载；fullPatchAvailable：离线完整补丁可下载
        m.put("patchAvailable", patch.installerAvailable());
        m.put("launcherAvailable", patch.launcherAvailable());
        m.put("fullPatchAvailable", patch.launcherAvailable() || !patch.patchFiles().isEmpty());
        m.put("allowRegister", props.getAuth().isAllowRegister());
        return m;
    }

    @GetMapping("/news")
    public List<Map<String, Object>> news(@RequestParam(defaultValue = "20") int limit) {
        return jdbc.queryForList("SELECT id, title, content, category, pinned, author, created_at FROM news WHERE published = 1 ORDER BY pinned DESC, created_at DESC LIMIT ?",
                Math.min(100, Math.max(1, limit)));
    }

    @GetMapping("/rank")
    public List<Map<String, Object>> rank(@RequestParam(defaultValue = "level") String type, @RequestParam(defaultValue = "50") int limit) {
        String order = switch (type) {
            case "gold" -> "gold DESC";
            case "pvp" -> "win_point DESC";
            case "play" -> "play_seconds DESC";
            default -> "level DESC, exp DESC";
        };
        return jdbc.queryForList("SELECT c.name, c.job, c.grow_type, c.level, c.win_point, c.play_seconds FROM characters c JOIN accounts a ON a.id = c.account_id "
                + "WHERE c.deleted = 0 AND a.role = 0 ORDER BY " + order + " LIMIT ?", Math.min(200, Math.max(1, limit)));
    }
}
