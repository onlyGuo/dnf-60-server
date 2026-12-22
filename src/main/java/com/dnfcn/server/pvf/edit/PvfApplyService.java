package com.dnfcn.server.pvf.edit;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.pvf.PvfWriter;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.web.ApiSupport;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * PVF「一键应用」与「从备份恢复」任务（后台单线程执行，可轮询进度/日志）。
 * <p>
 * 一键应用：① 生成新 PVF（临时文件）并校验 → ② 暂停频道接受新连接，发提示后把在线玩家落库并断开 →
 * ③ 备份当前 Script.pvf 到 data/pvf-backups/Script-时间.pvf（保留最近 5 份）并原子替换 →
 * ④ PvfService.open() + PvfCatalogs.init()，脚本仓库代次 +1（各线程 JS 上下文丢弃缓存的模块与 pvf.* 目录引用）→
 * ⑤ GameFileService.refreshFile 更新客户端清单版本（登录器下次启动会下载新 PVF）→ ⑥ 恢复频道 → ⑦ 清空已应用的变更并写审计。
 * 替换之后任一步失败：用备份恢复原文件并重新加载、刷新清单，然后恢复频道并报告错误。
 * <p>
 * 未激活的客户端版本（{@link Target#active()} = false）没有在线玩家使用：跳过 ②⑥ 与静态目录重建，
 * 只替换该版本的 Script.pvf、重新打开它的归档并刷新它的客户端清单。备份放在 data/pvf-backups/&lt;版本代号&gt;/（ch5 为 data/pvf-backups/）。
 */
@Service
public class PvfApplyService {

    private static final Logger log = LoggerFactory.getLogger(PvfApplyService.class);
    private static final int KEEP_BACKUPS = 5;
    private static final Pattern BACKUP_NAME = Pattern.compile("^Script-\\d{8}-\\d{6}(-\\d+)?\\.pvf$");
    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    public static final String NOTICE = "服务器正在更新游戏数据，即将断开连接，请稍后重新登录";

    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final ScriptStore store;
    private final ScriptRuntime runtime;
    private final GameFileService files;
    private final NettyServers netty;
    private final PvfEditService edits;
    private final ApiSupport api;
    private final DnfProperties props;
    private final LogHub logs;
    private final ExecutorService exec = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "pvf-apply");
        t.setDaemon(true);
        return t;
    });
    private final Map<String, Task> tasks = Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Task> e) {
            return size() > 20;
        }
    });
    private volatile Task current;
    /** 每个客户端版本最近一个任务。 */
    private final Map<String, Task> latest = new ConcurrentHashMap<>();
    private volatile Consumer<String> faultInjector;
    private volatile long noticeDelayMs = 2000;

    /**
     * 应用目标：某个客户端版本的 PVF、待应用变更与客户端清单。
     *
     * @param active 是否为激活版本（运行时正在使用：需要断开玩家、重建静态目录、脚本代次 +1）
     */
    public record Target(String clientVersion, boolean active, PvfService pvf, PvfEditService edits, GameFileService files, Path backupDir) {}

    public PvfApplyService(PvfService pvf, PvfCatalogs catalogs, ScriptStore store, ScriptRuntime runtime, GameFileService files,
                           NettyServers netty, PvfEditService edits, ApiSupport api, DnfProperties props, LogHub logs) {
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.store = store;
        this.runtime = runtime;
        this.files = files;
        this.netty = netty;
        this.edits = edits;
        this.api = api;
        this.props = props;
        this.logs = logs;
    }

    /** 某客户端版本的 PVF 备份目录：ch5 为 data/pvf-backups（兼容旧版本），其他为 data/pvf-backups/&lt;代号&gt;。 */
    public static Path backupDirFor(DnfProperties props, String clientVersion) {
        Path base = Path.of(props.getPaths().getData(), "pvf-backups");
        if (clientVersion != null && !ScriptStore.DEFAULT_VERSION.equals(clientVersion)) base = base.resolve(clientVersion);
        return base.toAbsolutePath().normalize();
    }

    /** 激活版本（Spring 单例）对应的目标。 */
    public Target activeTarget() {
        String cv = edits.clientVersion();
        return new Target(cv, true, pvf, edits, files, backupDirFor(props, cv));
    }

    // =====================================================================
    // 任务状态
    // =====================================================================

    /** 一个应用/恢复任务。 */
    public static final class Task {
        public final String id = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        public final String type;
        public final String operator;
        public final String clientVersion;
        public final long startedAt = System.currentTimeMillis();
        volatile String status = "running";
        volatile String step = "排队中";
        volatile int progress;
        volatile String error;
        volatile boolean rolledBack;
        volatile long finishedAt;
        volatile String backup;
        final List<Map<String, Object>> logLines = Collections.synchronizedList(new ArrayList<>());
        final Map<String, Object> result = Collections.synchronizedMap(new LinkedHashMap<>());

        Task(String type, String operator, String clientVersion) {
            this.type = type;
            this.operator = operator;
            this.clientVersion = clientVersion;
        }

        public String status() { return status; }
        public boolean done() { return !"running".equals(status); }
        public String error() { return error; }
        public boolean rolledBack() { return rolledBack; }

        public Map<String, Object> view() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("type", type);
            m.put("clientVersion", clientVersion);
            m.put("status", status);
            m.put("step", step);
            m.put("progress", progress);
            m.put("operator", operator);
            m.put("startedAt", startedAt);
            m.put("finishedAt", finishedAt == 0 ? null : finishedAt);
            m.put("error", error);
            m.put("rolledBack", rolledBack);
            m.put("backup", backup);
            synchronized (result) {
                m.put("result", new LinkedHashMap<>(result));
            }
            synchronized (logLines) {
                m.put("logs", new ArrayList<>(logLines));
            }
            return m;
        }
    }

    /** 是否有任务在执行（任何版本）。 */
    public boolean busy() {
        Task t = current;
        return t != null && !t.done();
    }

    /** 某版本是否有任务在执行。 */
    public boolean busy(String clientVersion) {
        Task t = current;
        return t != null && !t.done() && t.clientVersion.equals(clientVersion);
    }

    /** 任务；id 为空时返回激活版本最近的任务。 */
    public Task task(String id) {
        return task(id, edits.clientVersion());
    }

    /** 任务；id 为空时返回该版本最近的任务。 */
    public Task task(String id, String clientVersion) {
        if (id == null || id.isBlank()) return latest.get(clientVersion);
        return tasks.get(id);
    }

    /** 测试用：在每个步骤开始前回调（抛异常即模拟该步骤失败）。步骤名：generate/kick/backup/replace/reload/manifest/resume。 */
    public void setFaultInjector(Consumer<String> f) { this.faultInjector = f; }

    /** 发出断线提示后等待的毫秒数（测试可调小）。 */
    public void setNoticeDelayMs(long ms) { this.noticeDelayMs = Math.max(0, ms); }

    // =====================================================================
    // 启动任务
    // =====================================================================

    /** 一键应用激活版本的全部待应用变更。force=true 时忽略「原文件已变化」冲突。 */
    public Task startApply(String operator, String ip, boolean force) {
        return startApply(activeTarget(), operator, ip, force);
    }

    /** 一键应用指定版本的全部待应用变更。 */
    public synchronized Task startApply(Target tg, String operator, String ip, boolean force) {
        if (busy()) throw new IllegalStateException("已有 PVF 任务在执行中（" + current.id + "，版本 " + current.clientVersion + "）");
        if (!tg.pvf().isLoaded()) throw new IllegalStateException("PVF 未加载，无法应用变更：" + tg.pvf().pvfPath());
        if (tg.edits().count() == 0) throw new IllegalArgumentException("没有待应用的变更");
        Task t = new Task("apply", operator, tg.clientVersion());
        begin(t, tg);
        exec.execute(() -> runApply(t, tg, ip, force));
        return t;
    }

    /** 激活版本从备份恢复 Script.pvf。 */
    public Task startRestore(String name, String operator, String ip) {
        return startRestore(activeTarget(), name, operator, ip);
    }

    /** 指定版本从备份恢复 Script.pvf。 */
    public synchronized Task startRestore(Target tg, String name, String operator, String ip) {
        if (busy()) throw new IllegalStateException("已有 PVF 任务在执行中（" + current.id + "，版本 " + current.clientVersion + "）");
        Path b = backupFile(tg, name);
        Task t = new Task("restore", operator, tg.clientVersion());
        begin(t, tg);
        exec.execute(() -> runRestore(t, tg, b, ip));
        return t;
    }

    private void begin(Task t, Target tg) {
        current = t;
        latest.put(tg.clientVersion(), t);
        tasks.put(t.id, t);
        tg.edits().freeze(true);
    }

    // =====================================================================
    // 执行
    // =====================================================================

    /** 执行上下文：记录已做的、需要回滚的动作。 */
    private final class Run {
        final Task t;
        final Target tg;
        boolean paused;
        boolean replaced;
        Path backup;
        Path tmp;

        Run(Task t, Target tg) {
            this.t = t;
            this.tg = tg;
        }

        void step(String name, int progress) {
            t.step = name;
            t.progress = progress;
            log("【" + name + "】");
        }

        void log(String msg) {
            Map<String, Object> l = new LinkedHashMap<>();
            l.put("time", System.currentTimeMillis());
            l.put("message", msg);
            t.logLines.add(l);
            logs.info("system", null, "[PVF " + ("apply".equals(t.type) ? "应用" : "恢复") + " " + tg.clientVersion() + " " + t.id + "] " + msg);
        }

        void fault(String step) {
            Consumer<String> f = faultInjector;
            if (f != null) f.accept(step);
        }
    }

    private void runApply(Task t, Target tg, String ip, boolean force) {
        Run r = new Run(t, tg);
        List<PvfEditService.Change> changes = List.of();
        try {
            r.step("准备", 2);
            changes = tg.edits().loadAll();
            if (changes.isEmpty()) throw new IllegalStateException("没有待应用的变更");
            PvfArchive cur = tg.pvf().archive();
            List<String> conflicts = new ArrayList<>();
            Map<String, byte[]> map = new LinkedHashMap<>();
            for (PvfEditService.Change c : changes) {
                byte[] now = cur.read(c.path());
                String nowSha = now == null ? null : PvfEditService.sha256(now);
                boolean conflict = c.origSha256() == null ? now != null : !c.origSha256().equals(nowSha);
                if (conflict) conflicts.add(c.path());
                map.put(c.path(), PvfEditService.OP_DELETE.equals(c.op()) ? null : c.content());
            }
            if (!conflicts.isEmpty()) {
                String msg = "以下文件在保存后已发生变化（可能已从备份恢复）：" + String.join("，", conflicts.subList(0, Math.min(10, conflicts.size())))
                        + (conflicts.size() > 10 ? " 等 " + conflicts.size() + " 个" : "");
                if (!force) throw new IllegalStateException(msg + "。请重新编辑，或使用强制应用");
                r.log("强制应用：" + msg);
            }
            r.log("客户端版本 " + tg.clientVersion() + (tg.active() ? "（激活版本）" : "（未激活，不影响在线玩家）") + "，待应用变更 " + changes.size() + " 个");
            t.result.put("changes", changes.size());

            r.step("生成新 PVF", 5);
            r.fault("generate");
            Path target = tg.pvf().pvfPath();
            r.tmp = target.resolveSibling(target.getFileName() + ".applying.tmp");
            PvfWriter.Result wr = PvfWriter.write(cur, map, r.tmp, r::log);
            t.result.put("entries", wr.entries());
            t.result.put("modified", wr.modified());
            t.result.put("added", wr.added());
            t.result.put("deleted", wr.deleted());
            t.result.put("size", wr.size());

            swapIn(r, target, ip);

            r.step("清理待应用变更", 98);
            int cleared = tg.edits().clear(changes);
            r.log("已清除 " + cleared + " 个已应用的变更");
            finish(r, null);
            audit(t, ip, "PVF 一键应用", "成功：" + changes.size() + " 个变更，备份 " + t.backup + "，清单版本 " + tg.files().manifestVersion());
        } catch (Throwable e) {
            failAndRollback(r, e);
            audit(t, ip, "PVF 一键应用", "失败：" + t.error + (t.rolledBack ? "（已回滚）" : ""));
        }
    }

    private void runRestore(Task t, Target tg, Path backupSrc, String ip) {
        Run r = new Run(t, tg);
        try {
            r.step("校验备份", 5);
            r.fault("generate");
            Path target = tg.pvf().pvfPath();
            r.tmp = target.resolveSibling(target.getFileName() + ".restoring.tmp");
            Files.createDirectories(target.getParent());
            Files.copy(backupSrc, r.tmp, StandardCopyOption.REPLACE_EXISTING);
            try (PvfArchive a = new PvfArchive(r.tmp)) {
                if (a.isLegacyXor()) throw new IOException("备份文件目录 CRC 校验失败");
                r.log("备份 " + backupSrc.getFileName() + " 校验通过：" + a.size() + " 个文件");
                t.result.put("entries", a.size());
            }
            t.result.put("restoredFrom", backupSrc.getFileName().toString());
            swapIn(r, target, ip);
            finish(r, null);
            audit(t, ip, "PVF 从备份恢复", "成功：" + backupSrc.getFileName() + "，恢复前备份 " + t.backup);
        } catch (Throwable e) {
            failAndRollback(r, e);
            audit(t, ip, "PVF 从备份恢复", "失败：" + backupSrc.getFileName() + "：" + t.error + (t.rolledBack ? "（已回滚）" : ""));
        }
    }

    /** ②~⑥：断线 → 备份 → 替换 → 重载 → 刷新清单 → 恢复频道（未激活版本跳过断线与恢复频道）。 */
    private void swapIn(Run r, Path target, String ip) throws Exception {
        Task t = r.t;
        Target tg = r.tg;
        if (tg.active()) {
            r.step("断开在线玩家", 45);
            r.fault("kick");
            netty.pauseChannels(true);
            r.paused = true;
            int online = runtime.services().sessions().playing().size();
            long delay = 0;
            if (online > 0) {
                try {
                    runtime.callLibrary(null, "gm", "broadcast", NOTICE).get(5, TimeUnit.SECONDS);
                    delay = noticeDelayMs;
                    r.log("已发送全服提示：" + NOTICE);
                } catch (Exception e) {
                    r.log("发送全服提示失败（继续）：" + e.getMessage());
                }
            }
            int kicked = netty.kickAllChannelSessions("服务器更新 PVF，请稍后重新登录", delay);
            t.result.put("kicked", kicked);
            r.log("已落库并断开 " + kicked + " 个频道连接，频道暂停接受新连接");
        } else {
            r.log("未激活版本：不断开在线玩家");
        }

        r.step("备份当前 PVF", 55);
        r.fault("backup");
        if (Files.exists(target)) {
            r.backup = backupCurrent(tg, target);
            t.backup = r.backup.getFileName().toString();
            r.log("已备份到 " + r.backup);
        }

        r.step("替换 Script.pvf", 65);
        r.fault("replace");
        PvfWriter.replaceFile(r.tmp, target);
        r.tmp = null;
        r.replaced = true;
        r.log("已替换 " + target);

        r.step(tg.active() ? "重新加载 PVF 与脚本" : "重新加载 PVF", 75);
        r.fault("reload");
        reload(r);

        r.step("刷新客户端清单", 85);
        r.fault("manifest");
        String before = tg.files().manifestVersion();
        refreshManifest(tg, target);
        t.result.put("manifestBefore", before);
        t.result.put("manifestVersion", tg.files().manifestVersion());
        r.log("客户端清单版本 " + before + " → " + tg.files().manifestVersion());

        if (tg.active()) {
            r.step("恢复频道", 95);
            r.fault("resume");
            netty.pauseChannels(false);
            r.paused = false;
        }
        pruneBackups(tg);
    }

    private void reload(Run r) throws IOException {
        Target tg = r.tg;
        tg.pvf().open();
        if (tg.active()) {
            catalogs.init();
            long g = store.bumpGeneration();
            r.log("PVF 已重新加载（" + tg.pvf().archive().size() + " 个文件），静态目录已重建，脚本代次 → " + g);
        } else {
            r.log("PVF 已重新加载（" + tg.pvf().archive().size() + " 个文件）");
        }
    }

    private void refreshManifest(Target tg, Path target) throws IOException {
        Path root = tg.files().root();
        Path t = target.toAbsolutePath().normalize();
        if (t.startsWith(root)) tg.files().refreshFile(root.relativize(t).toString().replace('\\', '/'));
        else log.warn("Script.pvf 不在客户端目录 {} 内，未刷新客户端清单", root);
    }

    private void finish(Run r, String error) {
        Task t = r.t;
        t.error = error;
        t.status = error == null ? "success" : "failed";
        t.progress = 100;
        t.step = error == null ? "完成" : "失败";
        t.finishedAt = System.currentTimeMillis();
        r.log(error == null ? "完成" : "失败：" + error);
        r.tg.edits().freeze(false);
    }

    private void failAndRollback(Run r, Throwable e) {
        Task t = r.t;
        Target tg = r.tg;
        String msg = e.getMessage() == null ? e.toString() : e.getMessage();
        if (e instanceof IllegalStateException || e instanceof IllegalArgumentException) log.warn("PVF 任务 {} 失败: {}", t.id, msg);
        else log.error("PVF 任务 {} 失败: {}", t.id, msg, e);
        r.log("出错：" + msg);
        try {
            if (r.tmp != null) Files.deleteIfExists(r.tmp);
        } catch (IOException ignored) {
            // 忽略
        }
        boolean rolled = false;
        if (r.replaced && r.backup != null) {
            try {
                r.log("开始回滚：用备份 " + r.backup.getFileName() + " 恢复原 Script.pvf");
                Path target = tg.pvf().pvfPath();
                Path back = target.resolveSibling(target.getFileName() + ".rollback.tmp");
                Files.copy(r.backup, back, StandardCopyOption.REPLACE_EXISTING);
                PvfWriter.replaceFile(back, target);
                reload(r);
                refreshManifest(tg, target);
                rolled = true;
                r.log("回滚完成，清单版本 " + tg.files().manifestVersion());
            } catch (Throwable re) {
                r.log("回滚失败：" + re + "。请在控制台「PVF 备份」中手动恢复 " + r.backup.getFileName());
                log.error("PVF 回滚失败", re);
            }
        } else if (r.replaced) {
            r.log("没有可用的备份，无法回滚");
        } else {
            // 尚未替换：确保内存中的 PVF 仍是原来的（失败可能发生在 reload 之前），无需恢复文件
            rolled = true;
        }
        if (r.paused) {
            netty.pauseChannels(false);
            r.paused = false;
            r.log("频道已恢复接受新连接");
        }
        t.rolledBack = rolled && r.replaced;
        finish(r, msg);
    }

    private void audit(Task t, String ip, String action, String detail) {
        try {
            api.audit(t.operator, ip, action, "Script.pvf [" + t.clientVersion + "]", detail);
        } catch (Exception e) {
            log.warn("写审计日志失败: {}", e.toString());
        }
    }

    // =====================================================================
    // 备份
    // =====================================================================

    /** 激活版本的备份目录。 */
    public Path backupDir() throws IOException {
        return backupDir(activeTarget());
    }

    public Path backupDir(Target tg) throws IOException {
        Path d = tg.backupDir();
        Files.createDirectories(d);
        return d;
    }

    private Path backupCurrent(Target tg, Path target) throws IOException {
        Path dir = backupDir(tg);
        String base = "Script-" + LocalDateTime.now().format(TS);
        Path b = dir.resolve(base + ".pvf");
        for (int i = 1; Files.exists(b); i++) b = dir.resolve(base + "-" + i + ".pvf");
        Path tmp = dir.resolve(b.getFileName() + ".tmp");
        Files.copy(target, tmp, StandardCopyOption.REPLACE_EXISTING);
        Files.move(tmp, b, StandardCopyOption.ATOMIC_MOVE);
        return b;
    }

    private void pruneBackups(Target tg) {
        try {
            List<Path> l = listBackupFiles(tg);
            for (int i = KEEP_BACKUPS; i < l.size(); i++) Files.deleteIfExists(l.get(i));
        } catch (IOException e) {
            log.warn("清理旧 PVF 备份失败: {}", e.toString());
        }
    }

    /** 备份文件（新在前）。 */
    private List<Path> listBackupFiles(Target tg) throws IOException {
        try (var s = Files.list(backupDir(tg))) {
            return s.filter(p -> BACKUP_NAME.matcher(p.getFileName().toString()).matches() && Files.isRegularFile(p))
                    .sorted(Comparator.comparingLong((Path p) -> p.toFile().lastModified())
                            .thenComparing(p -> p.getFileName().toString()).reversed()).toList();
        }
    }

    /** 激活版本的备份列表。 */
    public List<Map<String, Object>> backups() throws IOException {
        return backups(activeTarget());
    }

    public List<Map<String, Object>> backups(Target tg) throws IOException {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Path p : listBackupFiles(tg)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", p.getFileName().toString());
            m.put("size", Files.size(p));
            m.put("createdAt", Files.getLastModifiedTime(p).toMillis());
            out.add(m);
        }
        return out;
    }

    private Path backupFile(Target tg, String name) {
        if (name == null || !BACKUP_NAME.matcher(name).matches()) throw new IllegalArgumentException("备份文件名无效: " + name);
        try {
            Path p = backupDir(tg).resolve(name);
            if (!Files.isRegularFile(p)) throw new IllegalArgumentException("备份不存在: " + name);
            return p;
        } catch (IOException e) {
            throw new IllegalStateException("读取备份目录失败: " + e.getMessage());
        }
    }

    @PreDestroy
    public void shutdown() {
        exec.shutdownNow();
    }
}
