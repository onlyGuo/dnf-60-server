package com.dnfcn.server.version;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.pvf.edit.PvfApplyService;
import com.dnfcn.server.pvf.edit.PvfEditService;
import com.dnfcn.server.pvf.npk.NpkIconService;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.ClientPatchService;
import com.dnfcn.server.update.GameFileService;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * 客户端版本管理。
 * <p>
 * 每个客户端版本有自己的一套：协议脚本（scripts.client_version）、Script.pvf 与待应用变更（pvf_pending_edits.client_version）、
 * 游戏客户端目录与文件清单（game_files.client_version）。同一时刻只有一个<b>激活版本</b>：
 * 频道、脚本运行时、PVF 静态目录、登录器更新都使用激活版本。
 * <p>
 * 实现：Spring 单例 {@link PvfService} / {@link PvfEditService} / {@link GameFileService} 始终指向激活版本（MCP、脚本 API 等原有调用方不变）；
 * 控制台查看未激活版本时，为它创建独立的实例（{@link Workspace}），互不影响。
 * 控制台请求用请求头 {@value #HEADER}（或查询参数 {@value #PARAM}）指定要查看的版本，缺省为激活版本。
 */
@Service
public class ClientVersionService {

    private static final Logger log = LoggerFactory.getLogger(ClientVersionService.class);
    public static final String HEADER = "X-Client-Version";
    public static final String PARAM = "cv";
    public static final String DEFAULT = ScriptStore.DEFAULT_VERSION;
    public static final String NOTICE = "服务器正在切换客户端版本，即将断开连接，请稍后重新登录";
    private static final Pattern CODE = Pattern.compile("^[a-z][a-z0-9_-]{0,31}$");

    private final JdbcTemplate jdbc;
    private final DnfProperties props;
    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final PvfEditService edits;
    private final PvfApplyService apply;
    private final GameFileService files;
    private final ScriptStore store;
    private final ScriptRuntime runtime;
    private final NettyServers netty;
    private final NpkIconService npk;
    private final ClientPatchService clientPatch;
    private final LogHub logs;

    private volatile Map<String, ClientVersion> versions = Map.of();
    private volatile String active = DEFAULT;
    private final Map<String, Workspace> standalone = new ConcurrentHashMap<>();
    private volatile long noticeDelayMs = 2000;

    /**
     * 某版本的 PVF / 待应用变更 / 客户端文件服务。激活版本为 Spring 单例，其他版本为独立实例。
     */
    public record Workspace(ClientVersion version, boolean active, PvfService pvf, PvfEditService edits, GameFileService files) {
        public String code() { return version.code(); }

        public PvfApplyService.Target target() {
            return new PvfApplyService.Target(version.code(), active, pvf, edits, files, version.backupDir());
        }
    }

    public ClientVersionService(JdbcTemplate jdbc, DnfProperties props, PvfService pvf, PvfCatalogs catalogs, PvfEditService edits,
                                PvfApplyService apply, GameFileService files, ScriptStore store, ScriptRuntime runtime, NettyServers netty,
                                NpkIconService npk, ClientPatchService clientPatch, LogHub logs) {
        this.jdbc = jdbc;
        this.props = props;
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.edits = edits;
        this.apply = apply;
        this.files = files;
        this.store = store;
        this.runtime = runtime;
        this.netty = netty;
        this.npk = npk;
        this.clientPatch = clientPatch;
        this.logs = logs;
    }

    public PvfApplyService apply() { return apply; }

    /** 测试用：发出断线提示后等待的毫秒数。 */
    public void setNoticeDelayMs(long ms) { this.noticeDelayMs = Math.max(0, ms); }

    // =====================================================================
    // 启动 / 查询
    // =====================================================================

    /** 启动时调用（打开 PVF 之前）：读取版本表，保证只有一个激活版本，把运行时服务指向激活版本。 */
    public synchronized void init() {
        reloadVersions();
        ClientVersion a = versions.values().stream().filter(ClientVersion::active).findFirst()
                .orElse(versions.containsKey(DEFAULT) ? versions.get(DEFAULT) : versions.values().stream().findFirst().orElse(null));
        if (a == null) throw new IllegalStateException("client_versions 表为空");
        jdbc.update("UPDATE client_versions SET active = (code = ?)", a.code());
        reloadVersions();
        active = a.code();
        pointRuntimeTo(versions.get(active));
        log.info("客户端版本 {} 个，激活版本：{}（{}），游戏目录 {}", versions.size(), a.name(), a.code(), a.gameRoot());
    }

    private void reloadVersions() {
        Map<String, ClientVersion> m = new LinkedHashMap<>();
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM client_versions ORDER BY sort_order, created_at, code")) {
            ClientVersion v = resolve(r);
            m.put(v.code(), v);
        }
        versions = java.util.Collections.unmodifiableMap(m);
    }

    private ClientVersion resolve(Map<String, Object> r) {
        String code = (String) r.get("code");
        String rawRoot = str(r.get("game_root"));
        String rawPvf = str(r.get("pvf_path"));
        Path root = rootFor(code, rawRoot);
        Path pvfPath;
        if (!rawPvf.isBlank()) pvfPath = Path.of(rawPvf);
        else if (DEFAULT.equals(code) && rawRoot.isBlank() && props.getPaths().getPvf() != null && !props.getPaths().getPvf().isBlank()) pvfPath = Path.of(props.getPaths().getPvf());
        else pvfPath = root.resolve("Script.pvf");
        Path patch = DEFAULT.equals(code) ? Path.of(props.getPatch().getDir()) : Path.of(props.getPatch().getDir() + "-" + code);
        Object ts = r.get("updated_at");
        long at = ts instanceof Timestamp t ? t.getTime() : ts instanceof java.time.LocalDateTime ldt
                ? ldt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() : 0;
        return new ClientVersion(code, (String) r.get("name"), rawRoot, rawPvf, num(r.get("builtin")) != 0, num(r.get("active")) != 0,
                num(r.get("sort_order")), str(r.get("remark")), (String) r.get("updated_by"), at,
                root.toAbsolutePath().normalize(), pvfPath.toAbsolutePath().normalize(), patch.toAbsolutePath().normalize(),
                PvfApplyService.backupDirFor(props, code));
    }

    /** 游戏目录：配置值；为空时 ch5 = dnf.paths.game-root，其他版本 = game-root 的同级目录/&lt;代号&gt;。 */
    private Path rootFor(String code, String raw) {
        if (raw != null && !raw.isBlank()) return Path.of(raw).toAbsolutePath().normalize();
        Path base = Path.of(props.getPaths().getGameRoot()).toAbsolutePath().normalize();
        if (DEFAULT.equals(code)) return base;
        Path parent = base.getParent();
        return (parent == null ? base : parent).resolve(code).normalize();
    }

    private static String str(Object o) { return o == null ? "" : o.toString(); }

    private static int num(Object o) { return o instanceof Number n ? n.intValue() : 0; }

    public List<ClientVersion> list() { return new ArrayList<>(versions.values()); }

    public List<String> codes() { return new ArrayList<>(versions.keySet()); }

    public String activeCode() { return active; }

    public ClientVersion active() { return versions.get(active); }

    public ClientVersion get(String code) { return code == null ? null : versions.get(code); }

    public ClientVersion require(String code) {
        ClientVersion v = get(code);
        if (v == null) throw new IllegalArgumentException("客户端版本不存在: " + code);
        return v;
    }

    /**
     * 当前请求要查看的版本：请求头 X-Client-Version 或查询参数 cv；都没有（或不在请求线程中，例如 MCP 内部调用以外的后台任务）时为激活版本。
     */
    public String current() {
        RequestAttributes ra = RequestContextHolder.getRequestAttributes();
        if (ra instanceof ServletRequestAttributes sra) {
            HttpServletRequest req = sra.getRequest();
            String v = req.getHeader(HEADER);
            if (v == null || v.isBlank()) v = req.getParameter(PARAM);
            if (v != null && !v.isBlank()) {
                v = v.trim();
                if (!versions.containsKey(v)) throw new IllegalArgumentException("客户端版本不存在: " + v);
                return v;
            }
        }
        return active;
    }

    /** 当前请求要查看的版本的服务。 */
    public Workspace currentWorkspace() { return workspace(current()); }

    /** 某版本的服务（未激活版本首次访问时创建独立实例，并在 Script.pvf 存在时打开它）。 */
    public Workspace workspace(String code) {
        ClientVersion v = require(code);
        if (code.equals(active)) return new Workspace(v, true, pvf, edits, files);
        Workspace w = standalone.computeIfAbsent(code, k -> createStandalone(v));
        PvfService p = w.pvf();
        if (!p.isLoaded() && Files.isRegularFile(p.pvfPath()) && !apply.busy(code)) {
            synchronized (p) {
                if (!p.isLoaded()) {
                    try {
                        p.open();
                    } catch (Exception e) {
                        log.warn("[{}] 打开 Script.pvf 失败: {}", code, e.getMessage());
                    }
                }
            }
        }
        return w;
    }

    private Workspace createStandalone(ClientVersion v) {
        PvfService p = new PvfService(v.pvfPath());
        PvfEditService e = new PvfEditService(jdbc, p, v.code());
        GameFileService f = new GameFileService(props, jdbc, v.code(), v.gameRoot());
        Thread.ofVirtual().name("game-files-scan-" + v.code()).start(() -> {
            try {
                f.rescan();
            } catch (Exception ex) {
                log.warn("[{}] 客户端文件扫描失败: {}", v.code(), ex.getMessage());
            }
        });
        return new Workspace(v, false, p, e, f);
    }

    private void closeStandalone(String code) {
        Workspace w = standalone.remove(code);
        if (w != null) w.pvf().close();
    }

    /** 让 Spring 单例服务（运行时）指向某版本的目录（不打开 PVF）。 */
    private void pointRuntimeTo(ClientVersion v) {
        pvf.setPvfPath(v.pvfPath());
        catalogs.setClientVersion(v.code());
        edits.setClientVersion(v.code());
        files.switchTo(v.code(), v.gameRoot());
        npk.setPackDir(v.gameRoot().resolve("ImagePacks2"));
        clientPatch.useVersion(v.gameRoot(), v.patchDir());
    }

    // =====================================================================
    // 视图
    // =====================================================================

    public Map<String, Object> view(ClientVersion v) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", v.code());
        m.put("name", v.name());
        m.put("builtin", v.builtin());
        m.put("active", v.code().equals(active));
        m.put("sortOrder", v.sortOrder());
        m.put("remark", v.remark());
        m.put("gameRoot", v.gameRoot().toString());
        m.put("gameRootRaw", v.gameRootRaw());
        m.put("defaultGameRoot", rootFor(v.code(), "").toString());
        m.put("gameRootExists", Files.isDirectory(v.gameRoot()));
        m.put("pvfPath", v.pvfPath().toString());
        m.put("pvfPathRaw", v.pvfPathRaw());
        boolean pvfExists = Files.isRegularFile(v.pvfPath());
        m.put("pvfExists", pvfExists);
        try {
            m.put("pvfSize", pvfExists ? Files.size(v.pvfPath()) : 0);
        } catch (IOException e) {
            m.put("pvfSize", 0);
        }
        m.put("patchDir", v.patchDir().toString());
        m.put("patchExists", Files.isRegularFile(v.patchDir().resolve("manifest.json")));
        m.put("scripts", store.count(v.code()));
        m.put("pendingEdits", count("SELECT COUNT(*) FROM pvf_pending_edits WHERE client_version = ?", v.code()));
        m.put("files", count("SELECT COUNT(*) FROM game_files WHERE client_version = ?", v.code()));
        m.put("updatedBy", v.updatedBy());
        m.put("updatedAt", v.updatedAt());
        return m;
    }

    private int count(String sql, String code) {
        Integer n = jdbc.queryForObject(sql, Integer.class, code);
        return n == null ? 0 : n;
    }

    // =====================================================================
    // 新建 / 修改 / 删除
    // =====================================================================

    /**
     * 新建 / 修改请求。
     *
     * @param copyFrom 新建时脚本副本的来源版本：null = 激活版本，空串或 "builtin" = 内置脚本
     */
    public record SaveReq(String code, String name, String gameRoot, String pvfPath, String remark, Integer sortOrder, String copyFrom) {}

    public synchronized ClientVersion create(SaveReq r, String operator) {
        String code = r.code() == null ? "" : r.code().trim().toLowerCase();
        if (!CODE.matcher(code).matches()) throw new IllegalArgumentException("版本代号只能包含小写字母、数字、下划线、横线，以字母开头，最多 32 个字符");
        if (versions.containsKey(code)) throw new IllegalArgumentException("版本代号已存在: " + code);
        String name = checkName(r.name());
        String rawRoot = checkPath(r.gameRoot(), "游戏目录");
        String rawPvf = checkPath(r.pvfPath(), "Script.pvf 路径");
        String from = r.copyFrom() == null ? active : r.copyFrom().trim();
        if ("builtin".equals(from)) from = "";
        if (!from.isEmpty()) require(from);
        Path root = rootFor(code, rawRoot);
        Path pvfPath = rawPvf.isBlank() ? root.resolve("Script.pvf").normalize() : Path.of(rawPvf).toAbsolutePath().normalize();
        checkCollision(code, root, pvfPath);
        try {
            Files.createDirectories(root);
        } catch (IOException e) {
            throw new IllegalArgumentException("无法创建游戏目录 " + root + "：" + e.getMessage());
        }
        int sort = r.sortOrder() != null ? r.sortOrder() : versions.values().stream().mapToInt(ClientVersion::sortOrder).max().orElse(0) + 1;
        jdbc.update("INSERT INTO client_versions (code, name, game_root, pvf_path, builtin, active, sort_order, remark, updated_by) VALUES (?,?,?,?,0,0,?,?,?)",
                code, name, rawRoot, rawPvf, sort, remark(r.remark()), operator);
        try {
            store.cloneVersion(from.isEmpty() ? null : from, code, operator);
        } catch (RuntimeException e) {
            jdbc.update("DELETE FROM scripts WHERE client_version = ?", code);
            jdbc.update("DELETE FROM client_versions WHERE code = ?", code);
            store.reloadAll();
            throw e;
        }
        reloadVersions();
        logs.info("system", null, "新建客户端版本 " + name + "（" + code + "），脚本副本来源：" + (from.isEmpty() ? "内置脚本" : from) + "，游戏目录 " + root);
        return versions.get(code);
    }

    public synchronized ClientVersion update(String code, SaveReq r, String operator) {
        ClientVersion old = require(code);
        String name = r.name() == null ? old.name() : checkName(r.name());
        String rawRoot = r.gameRoot() == null ? old.gameRootRaw() : checkPath(r.gameRoot(), "游戏目录");
        String rawPvf = r.pvfPath() == null ? old.pvfPathRaw() : checkPath(r.pvfPath(), "Script.pvf 路径");
        String remark = r.remark() == null ? old.remark() : remark(r.remark());
        int sort = r.sortOrder() == null ? old.sortOrder() : r.sortOrder();
        boolean pathChanged = !Objects.equals(rawRoot, old.gameRootRaw()) || !Objects.equals(rawPvf, old.pvfPathRaw());
        if (pathChanged) {
            if (code.equals(active)) throw new IllegalStateException("激活版本不能修改目录，请先激活其他版本再修改");
            if (apply.busy(code)) throw new IllegalStateException("该版本的 PVF 任务执行中，请稍候");
            Path root = rootFor(code, rawRoot);
            Path pvfPath = !rawPvf.isBlank() ? Path.of(rawPvf).toAbsolutePath().normalize()
                    : DEFAULT.equals(code) && rawRoot.isBlank() && props.getPaths().getPvf() != null && !props.getPaths().getPvf().isBlank()
                    ? Path.of(props.getPaths().getPvf()).toAbsolutePath().normalize() : root.resolve("Script.pvf").normalize();
            checkCollision(code, root, pvfPath);
            try {
                Files.createDirectories(root);
            } catch (IOException e) {
                throw new IllegalArgumentException("无法创建游戏目录 " + root + "：" + e.getMessage());
            }
        }
        jdbc.update("UPDATE client_versions SET name=?, game_root=?, pvf_path=?, remark=?, sort_order=?, updated_by=? WHERE code=?",
                name, rawRoot, rawPvf, remark, sort, operator, code);
        if (pathChanged) closeStandalone(code);
        reloadVersions();
        return versions.get(code);
    }

    /** 删除自定义版本：删除其脚本、待应用变更与文件清单记录；磁盘上的游戏目录保留。返回游戏目录。 */
    public synchronized Path delete(String code, String operator) {
        ClientVersion v = require(code);
        if (v.builtin()) throw new IllegalArgumentException("内置版本不能删除");
        if (code.equals(active)) throw new IllegalStateException("不能删除激活版本，请先激活其他版本");
        if (apply.busy(code)) throw new IllegalStateException("该版本的 PVF 任务执行中，请稍候");
        closeStandalone(code);
        store.deleteVersion(code);
        jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version = ?", code);
        jdbc.update("DELETE FROM game_files WHERE client_version = ?", code);
        jdbc.update("DELETE FROM client_versions WHERE code = ?", code);
        reloadVersions();
        logs.info("system", null, operator + " 删除客户端版本 " + v.name() + "（" + code + "），游戏目录 " + v.gameRoot() + " 已保留在磁盘上");
        return v.gameRoot();
    }

    private static String checkName(String name) {
        String n = name == null ? "" : name.trim();
        if (n.isEmpty()) throw new IllegalArgumentException("请填写版本名称");
        if (n.length() > 64) throw new IllegalArgumentException("版本名称最多 64 个字符");
        return n;
    }

    private static String checkPath(String p, String label) {
        String v = p == null ? "" : p.trim();
        if (v.length() > 512) throw new IllegalArgumentException(label + "最多 512 个字符");
        for (char c : v.toCharArray()) if (c < 0x20) throw new IllegalArgumentException(label + "含控制字符");
        return v;
    }

    private static String remark(String r) {
        String v = r == null ? "" : r.trim();
        return v.length() > 255 ? v.substring(0, 255) : v;
    }

    /** 不同版本不能共用游戏目录或 Script.pvf（否则一个版本的上传 / 应用会改掉另一个版本）。 */
    private void checkCollision(String code, Path root, Path pvfPath) {
        for (ClientVersion o : versions.values()) {
            if (o.code().equals(code)) continue;
            if (o.gameRoot().equals(root)) throw new IllegalArgumentException("游戏目录 " + root + " 已被「" + o.name() + "」使用");
            if (o.pvfPath().equals(pvfPath)) throw new IllegalArgumentException("Script.pvf " + pvfPath + " 已被「" + o.name() + "」使用");
        }
    }

    // =====================================================================
    // 激活
    // =====================================================================

    /**
     * 激活某版本：暂停频道 → 提示并断开在线玩家（落库）→ 运行时切换到该版本的 Script.pvf / 静态目录 / 脚本集 / 游戏目录 →
     * 恢复频道 → 后台同步补丁并扫描客户端文件。切换失败时回到原版本。
     */
    public synchronized Map<String, Object> activate(String code, String operator) {
        ClientVersion target = require(code);
        if (code.equals(active)) throw new IllegalArgumentException("「" + target.name() + "」已经是激活版本");
        if (apply.busy()) throw new IllegalStateException("PVF 任务执行中，请稍候再切换版本");
        if (!Files.isRegularFile(target.pvfPath())) {
            throw new IllegalStateException("「" + target.name() + "」还没有 Script.pvf（" + target.pvfPath() + "），请先在「文件管理」中切换到该版本上传客户端文件");
        }
        if (store.count(code) == 0) throw new IllegalStateException("「" + target.name() + "」没有协议脚本，请先在「协议管理」中添加");
        try (PvfArchive a = new PvfArchive(target.pvfPath())) {
            if (a.size() == 0) throw new IllegalStateException("「" + target.name() + "」的 Script.pvf 是空的");
        } catch (IOException e) {
            throw new IllegalStateException("无法读取「" + target.name() + "」的 Script.pvf：" + e.getMessage());
        }
        ClientVersion old = versions.get(active);
        long t0 = System.currentTimeMillis();
        Map<String, Object> out = new LinkedHashMap<>();
        netty.pauseChannels(true);
        try {
            int online = runtime.services().sessions().playing().size();
            long delay = 0;
            if (online > 0) {
                try {
                    runtime.callLibrary(null, "gm", "broadcast", NOTICE).get(5, TimeUnit.SECONDS);
                    delay = noticeDelayMs;
                } catch (Exception e) {
                    log.warn("切换版本前发送全服提示失败（继续）: {}", e.getMessage());
                }
            }
            int kicked = netty.kickAllChannelSessions("服务器切换客户端版本，请稍后重新登录", delay);
            out.put("kicked", kicked);
            closeStandalone(code);
            try {
                switchRuntime(target);
                jdbc.update("UPDATE client_versions SET active = (code = ?)", code);
                jdbc.update("UPDATE client_versions SET updated_by = ? WHERE code = ?", operator, code);
            } catch (Exception e) {
                log.error("切换到客户端版本 {} 失败，回到 {}", code, old.code(), e);
                try {
                    switchRuntime(old);
                    jdbc.update("UPDATE client_versions SET active = (code = ?)", old.code());
                } catch (Exception e2) {
                    log.error("回到客户端版本 {} 也失败了", old.code(), e2);
                }
                throw new IllegalStateException("切换失败，已回到「" + old.name() + "」：" + (e.getMessage() == null ? e.toString() : e.getMessage()));
            }
            reloadVersions();
        } finally {
            netty.pauseChannels(false);
        }
        Thread.ofVirtual().name("version-switch-scan").start(() -> {
            try {
                clientPatch.sync();
                files.rescan();
                clientPatch.ensureCategories(files);
            } catch (Exception e) {
                log.error("客户端文件扫描失败: {}", e.getMessage(), e);
            }
        });
        runtime.fireEvent(null, "server.start");
        String msg = "客户端版本已切换：" + old.name() + " → " + target.name() + "，断开 " + out.get("kicked") + " 个连接，用时 "
                + (System.currentTimeMillis() - t0) + "ms";
        log.info(msg);
        logs.info("system", null, msg);
        out.put("ok", true);
        out.put("from", old.code());
        out.put("active", code);
        out.put("pvfEntries", pvf.isLoaded() ? pvf.archive().size() : 0);
        out.put("scripts", store.count(code));
        out.put("elapsedMs", System.currentTimeMillis() - t0);
        return out;
    }

    private void switchRuntime(ClientVersion v) throws IOException {
        active = v.code();
        pointRuntimeTo(v);
        pvf.open();
        catalogs.init();
        store.setActiveVersion(v.code());
    }

    @PreDestroy
    public void shutdown() {
        for (String code : new ArrayList<>(standalone.keySet())) closeStandalone(code);
    }
}
