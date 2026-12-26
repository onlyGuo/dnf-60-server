package com.dnfcn.server.log;

import com.dnfcn.server.script.ScriptStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 客户端崩溃与诊断日志接收、落库、落盘及查询服务。
 */
@Service
public class CrashReportService {

    private static final Logger log = LoggerFactory.getLogger(CrashReportService.class);
    private static final DateTimeFormatter FILE_STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    private static final Pattern VEH_PATTERN = Pattern.compile("\\[VEH]\\s+code=(0x[0-9A-Fa-f]+)\\s+at=([^\\s(]+)");

    private static final int MAX_PER_IP_PER_MINUTE = 15;
    private static final int KEEP_MAX_ROWS = 1000;

    public record SubmitReq(
            String triggerType,
            String username,
            String exeName,
            String exitCode,
            String faultLocation,
            String osInfo,
            String gameDir,
            String summary,
            String filesInfo,
            String pluginsLog,
            String dnfTrc,
            String launcherLog,
            String extraLog
    ) {}

    private final JdbcTemplate jdbc;
    private final LogHub logs;
    private final ScriptStore store;
    private final Environment env;
    private final Map<String, Deque<Long>> rateWindows = new ConcurrentHashMap<>();
    private final AtomicInteger insertCounter = new AtomicInteger();

    public CrashReportService(JdbcTemplate jdbc, LogHub logs, ScriptStore store, Environment env) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.store = store;
        this.env = env;
    }

    public Map<String, Object> submit(SubmitReq r, String clientIp) {
        if (r == null) throw new IllegalArgumentException("上报内容不能为空");
        String ip = clip(blankTo(clientIp, "unknown"), 64);
        checkRateLimit(ip);

        String trigger = clip(blankTo(r.triggerType(), "auto"), 32);
        String username = clip(blankTo(r.username(), ""), 64);
        String exeName = clip(blankTo(r.exeName(), ""), 128);
        String exitCode = clip(blankTo(r.exitCode(), ""), 32);
        String faultLoc = clip(blankTo(r.faultLocation(), ""), 255);
        String osInfo = clip(blankTo(r.osInfo(), ""), 255);
        String gameDir = clip(blankTo(r.gameDir(), ""), 512);
        String summary = clip(blankTo(r.summary(), ""), 512);

        String filesInfo = tailClip(r.filesInfo(), 32_768);
        String pluginsLog = tailClip(r.pluginsLog(), 131_072);
        String dnfTrc = tailClip(r.dnfTrc(), 131_072);
        String launcherLog = tailClip(r.launcherLog(), 65_536);
        String extraLog = tailClip(r.extraLog(), 65_536);

        // 若客户端未显式提取异常码与崩溃偏移，从 VEH 日志行自动提取（取最后一次 VEH 记录）
        if (exitCode.isEmpty() || faultLoc.isEmpty()) {
            String[] extracted = extractVeh(extraLog, pluginsLog);
            if (exitCode.isEmpty() && extracted[0] != null) exitCode = clip(extracted[0], 32);
            if (faultLoc.isEmpty() && extracted[1] != null) faultLoc = clip(extracted[1], 255);
        }
        if (summary.isEmpty()) {
            if (!faultLoc.isEmpty()) summary = "崩溃位置 " + faultLoc + (exitCode.isEmpty() ? "" : " (" + exitCode + ")");
            else if (!exitCode.isEmpty()) summary = "异常退出码 " + exitCode;
            else if ("manual".equalsIgnoreCase(trigger)) summary = "玩家手动上传诊断日志";
            else summary = "客户端异常退出上报";
        }

        String cv = clip(blankTo(store.activeVersion(), ""), 32);
        String finalTrigger = trigger;
        String finalUsername = username;
        String finalExe = exeName;
        String finalExit = exitCode;
        String finalFault = faultLoc;
        String finalOs = osInfo;
        String finalDir = gameDir;
        String finalSummary = summary;

        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement("""
                    INSERT INTO client_crash_reports
                    (client_version, trigger_type, username, client_ip, exe_name, exit_code, fault_location,
                     os_info, game_dir, summary, files_info, plugins_log, dnf_trc, launcher_log, extra_log)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", Statement.RETURN_GENERATED_KEYS);
            ps.setString(1, cv);
            ps.setString(2, finalTrigger);
            ps.setString(3, finalUsername);
            ps.setString(4, ip);
            ps.setString(5, finalExe);
            ps.setString(6, finalExit);
            ps.setString(7, finalFault);
            ps.setString(8, finalOs);
            ps.setString(9, finalDir);
            ps.setString(10, finalSummary);
            ps.setString(11, filesInfo);
            ps.setString(12, pluginsLog);
            ps.setString(13, dnfTrc);
            ps.setString(14, launcherLog);
            ps.setString(15, extraLog);
            return ps;
        }, kh);
        long id = kh.getKey() != null ? kh.getKey().longValue() : 0L;

        writeDiskSnapshot(id, cv, trigger, username, ip, exeName, exitCode, faultLoc, osInfo, gameDir, summary,
                filesInfo, extraLog, pluginsLog, dnfTrc, launcherLog);

        if (insertCounter.incrementAndGet() % 10 == 0) {
            pruneOldRows();
        }

        String sess = username.isEmpty() ? ip : (username + "@" + ip);
        String hubMsg = "客户端" + ("manual".equalsIgnoreCase(trigger) ? "诊断" : "崩溃")
                + "日志 #" + id + " [" + cv + "] trigger=" + trigger
                + (exeName.isEmpty() ? "" : " exe=" + exeName)
                + (exitCode.isEmpty() ? "" : " code=" + exitCode)
                + (faultLoc.isEmpty() ? "" : " at=" + faultLoc)
                + " — " + summary;
        if ("manual".equalsIgnoreCase(trigger)) {
            logs.info("crash", sess, hubMsg);
        } else {
            logs.error("crash", sess, hubMsg);
        }

        return Map.of("ok", true, "id", id);
    }

    public Map<String, Object> list(int page, int size, String q) {
        int sz = Math.min(200, Math.max(1, size));
        int off = (Math.max(1, page) - 1) * sz;
        String kw = q == null ? "" : q.trim();
        String where = kw.isEmpty()
                ? ""
                : " WHERE username LIKE ? OR client_ip LIKE ? OR fault_location LIKE ? OR exit_code LIKE ? OR summary LIKE ? OR game_dir LIKE ?";
        Object[] filterArgs = kw.isEmpty()
                ? new Object[0]
                : new Object[]{"%" + kw + "%", "%" + kw + "%", "%" + kw + "%", "%" + kw + "%", "%" + kw + "%", "%" + kw + "%"};
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM client_crash_reports" + where, Long.class, filterArgs);
        List<Object> queryArgs = new ArrayList<>(List.of(filterArgs));
        queryArgs.add(sz);
        queryArgs.add(off);
        List<Map<String, Object>> items = jdbc.queryForList("""
                SELECT id, client_version, trigger_type, username, client_ip, exe_name, exit_code, fault_location,
                       os_info, game_dir, summary,
                       CHAR_LENGTH(COALESCE(plugins_log, '')) AS plugins_log_len,
                       CHAR_LENGTH(COALESCE(dnf_trc, '')) AS dnf_trc_len,
                       CHAR_LENGTH(COALESCE(launcher_log, '')) AS launcher_log_len,
                       created_at
                FROM client_crash_reports""" + where + " ORDER BY id DESC LIMIT ? OFFSET ?", queryArgs.toArray());
        return Map.of("total", total == null ? 0L : total, "items", items);
    }

    public Map<String, Object> get(long id) {
        List<Map<String, Object>> list = jdbc.queryForList("SELECT * FROM client_crash_reports WHERE id = ?", id);
        if (list.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "崩溃日志 #" + id + " 不存在");
        return list.getFirst();
    }

    public void delete(long id) {
        int n = jdbc.update("DELETE FROM client_crash_reports WHERE id = ?", id);
        if (n == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "崩溃日志 #" + id + " 不存在");
    }

    public int clear() {
        return jdbc.update("DELETE FROM client_crash_reports");
    }

    private void checkRateLimit(String ip) {
        long now = System.currentTimeMillis();
        Deque<Long> q = rateWindows.computeIfAbsent(ip, k -> new ArrayDeque<>());
        synchronized (q) {
            while (!q.isEmpty() && now - q.peekFirst() > 60_000L) q.pollFirst();
            if (q.size() >= MAX_PER_IP_PER_MINUTE) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "日志上报过于频繁，请稍后再试");
            }
            q.addLast(now);
        }
    }

    private void pruneOldRows() {
        try {
            List<Long> cutoffs = jdbc.queryForList(
                    "SELECT id FROM client_crash_reports ORDER BY id DESC LIMIT 1 OFFSET " + KEEP_MAX_ROWS, Long.class);
            if (!cutoffs.isEmpty() && cutoffs.getFirst() != null) {
                jdbc.update("DELETE FROM client_crash_reports WHERE id <= ?", cutoffs.getFirst());
            }
        } catch (Exception e) {
            log.debug("清理历史崩溃日志失败: {}", e.getMessage());
        }
    }

    private void writeDiskSnapshot(long id, String cv, String trigger, String user, String ip, String exe,
                                   String code, String fault, String os, String dir, String summary,
                                   String filesInfo, String extraLog, String pluginsLog, String dnfTrc, String launcherLog) {
        try {
            String logFile = env.getProperty("logging.file.name", "./logs/server.log");
            Path logDir = Path.of(logFile).toAbsolutePath().normalize().getParent();
            if (logDir == null) return;
            Path crashDir = logDir.resolve("crash-reports");
            Files.createDirectories(crashDir);
            String safeUser = user.replaceAll("[^A-Za-z0-9_-]", "_");
            String fn = "crash-" + LocalDateTime.now().format(FILE_STAMP) + "-#" + id
                    + (safeUser.isEmpty() ? "" : "-" + safeUser) + ".log";
            StringBuilder sb = new StringBuilder(16_384);
            sb.append("=== DNF60 Client Crash / Diagnostic Report #").append(id).append(" ===\n");
            sb.append("Time          : ").append(LocalDateTime.now()).append('\n');
            sb.append("ClientVersion : ").append(cv).append('\n');
            sb.append("Trigger       : ").append(trigger).append('\n');
            sb.append("Username      : ").append(user).append('\n');
            sb.append("ClientIP      : ").append(ip).append('\n');
            sb.append("ExeName       : ").append(exe).append('\n');
            sb.append("ExitCode      : ").append(code).append('\n');
            sb.append("FaultLocation : ").append(fault).append('\n');
            sb.append("OS            : ").append(os).append('\n');
            sb.append("GameDir       : ").append(dir).append('\n');
            sb.append("Summary       : ").append(summary).append("\n\n");
            appendSection(sb, "Key Files Integrity", filesInfo);
            appendSection(sb, "Extra / Crash Pending Info", extraLog);
            appendSection(sb, "plugins/plugins.log", pluginsLog);
            appendSection(sb, "DNF.trc (Decoded)", dnfTrc);
            appendSection(sb, "launcher.log", launcherLog);
            Files.writeString(crashDir.resolve(fn), sb.toString(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            log.debug("写入崩溃日志磁盘快照失败: {}", e.getMessage());
        }
    }

    private static void appendSection(StringBuilder sb, String title, String content) {
        if (content == null || content.isBlank()) return;
        sb.append("==================== ").append(title).append(" ====================\n");
        sb.append(content);
        if (!content.endsWith("\n")) sb.append('\n');
        sb.append('\n');
    }

    private static String[] extractVeh(String... sources) {
        String code = null, loc = null;
        for (String s : sources) {
            if (s == null || s.isEmpty()) continue;
            Matcher m = VEH_PATTERN.matcher(s);
            while (m.find()) {
                code = m.group(1);
                loc = m.group(2);
            }
            if (code != null) break;
        }
        return new String[]{code, loc};
    }

    private static String blankTo(String s, String def) {
        return s == null || s.isBlank() ? def : s.trim();
    }

    private static String clip(String s, int maxChars) {
        if (s == null) return "";
        return s.length() <= maxChars ? s : s.substring(0, maxChars);
    }

    private static String tailClip(String s, int maxChars) {
        if (s == null || s.isEmpty()) return null;
        if (s.length() <= maxChars) return s;
        return "...(truncated " + (s.length() - maxChars) + " chars)...\n" + s.substring(s.length() - maxChars);
    }
}
