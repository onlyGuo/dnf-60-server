package com.dnfcn.server.update;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.log.LogHub;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

/**
 * 客户端补丁文件集同步。
 * <p>
 * 补丁文件集（修复版 DNF_test.exe、version.dll、插件、D3D 桥接等）随代码仓库放在 {@code client-patch/}，
 * 并由 {@code manifest.json} 记录每个文件的 SHA-256。服务端启动时把它同步到游戏目录，这样不论游戏目录原来是什么状态
 * （空目录、旧版补丁），补丁包与登录器分发出去的补丁文件都是仓库里的正确版本。
 * <p>
 * 模式（{@code dnf.patch.sync} / 环境变量 DNF_PATCH_SYNC）：
 * overwrite=缺失或哈希不同就覆盖（旧文件先备份）；missing=只补缺失；off=不同步。
 */
@Service
public class ClientPatchService {

    private static final Logger log = LoggerFactory.getLogger(ClientPatchService.class);
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");

    /** 一次同步的结果。 */
    public record Result(String mode, int total, int ok, List<String> copied, List<String> skipped, List<String> removed,
                         List<String> problems) {
        public boolean changed() { return !copied.isEmpty() || !removed.isEmpty(); }
    }

    private record Entry(String path, long size, String sha256) {}

    private final DnfProperties props;
    private final LogHub logs;
    private volatile Result last;
    /** 激活的客户端版本对应的游戏目录 / 补丁目录（由客户端版本管理设置；为空时取 dnf.paths.game-root / dnf.patch.dir）。 */
    private volatile Path rootOverride;
    private volatile Path dirOverride;

    public ClientPatchService(DnfProperties props, LogHub logs) {
        this.props = props;
        this.logs = logs;
    }

    public Path patchDir() {
        Path o = dirOverride;
        return o != null ? o : Path.of(props.getPatch().getDir()).toAbsolutePath().normalize();
    }

    public Path gameRoot() {
        Path o = rootOverride;
        return o != null ? o : Path.of(props.getPaths().getGameRoot()).toAbsolutePath().normalize();
    }

    /** 切换激活的客户端版本：之后的 sync / ensureCategories 作用于该版本的游戏目录与补丁目录。 */
    public void useVersion(Path gameRoot, Path patchDir) {
        this.rootOverride = gameRoot == null ? null : gameRoot.toAbsolutePath().normalize();
        this.dirOverride = patchDir == null ? null : patchDir.toAbsolutePath().normalize();
    }

    public Result lastResult() { return last; }

    /** 清单里的补丁文件路径（相对游戏根目录，正斜杠）。 */
    public List<String> patchPaths() {
        try {
            List<String> out = new ArrayList<>();
            for (Entry e : readManifest().files) out.add(e.path());
            return out;
        } catch (IOException e) {
            return List.of();
        }
    }

    private record Manifest(List<Entry> files, List<String> obsolete) {}

    private Manifest readManifest() throws IOException {
        Path mf = patchDir().resolve("manifest.json");
        if (!Files.isRegularFile(mf)) throw new IOException("找不到补丁清单 " + mf);
        JsonNode root = JsonMapper.builder().build().readTree(Files.readString(mf));
        List<Entry> files = new ArrayList<>();
        for (JsonNode f : root.path("files")) {
            files.add(new Entry(GameFileService.normalize(f.path("path").asString("")), f.path("size").asLong(-1), f.path("sha256").asString("").toLowerCase()));
        }
        List<String> obsolete = new ArrayList<>();
        for (JsonNode o : root.path("obsolete")) obsolete.add(GameFileService.normalize(o.asString("")));
        return new Manifest(files, obsolete);
    }

    /** 把补丁文件集同步到游戏目录。任何错误都记录到结果里，不抛异常（不能因为补丁同步失败而起不来）。 */
    public Result sync() {
        String mode = props.getPatch().getSync() == null ? "overwrite" : props.getPatch().getSync().trim().toLowerCase();
        List<String> copied = new ArrayList<>(), skipped = new ArrayList<>(), removed = new ArrayList<>(), problems = new ArrayList<>();
        if ("off".equals(mode)) {
            log.info("客户端补丁同步已关闭（dnf.patch.sync=off）");
            return last = new Result(mode, 0, 0, copied, skipped, removed, problems);
        }
        if (dirOverride != null && !Files.isRegularFile(dirOverride.resolve("manifest.json"))) {
            log.info("当前客户端版本没有补丁文件集（{} 不存在），跳过补丁同步", dirOverride.resolve("manifest.json"));
            return last = new Result("none", 0, 0, copied, skipped, removed, problems);
        }
        if (!"overwrite".equals(mode) && !"missing".equals(mode)) {
            problems.add("未知的同步模式 " + mode + "（可选 overwrite / missing / off）");
            return fail(mode, problems);
        }
        Manifest mf;
        try {
            mf = readManifest();
        } catch (Exception e) {
            problems.add("读取补丁清单失败：" + e.getMessage());
            return fail(mode, problems);
        }
        Path root = gameRoot();
        Path dir = patchDir();
        Path backup = Path.of(props.getPaths().getData(), "client-patch-backup", LocalDateTime.now().format(STAMP)).toAbsolutePath().normalize();
        int ok = 0;
        try {
            Files.createDirectories(root);
        } catch (IOException e) {
            problems.add("无法创建游戏目录 " + root + "：" + e.getMessage());
            return fail(mode, problems);
        }
        for (Entry e : mf.files()) {
            try {
                Path src = dir.resolve(e.path()).normalize();
                Path dst = root.resolve(e.path()).normalize();
                if (!src.startsWith(dir) || !dst.startsWith(root)) throw new IOException("非法路径 " + e.path());
                if (!Files.isRegularFile(src)) throw new IOException("补丁目录缺少文件 " + e.path());
                String srcHash = GameFileService.sha256(src);
                if (!srcHash.equalsIgnoreCase(e.sha256())) {
                    throw new IOException("补丁文件 " + e.path() + " 与 manifest.json 的哈希不一致（请运行 client-patch/make-manifest.ps1）");
                }
                boolean exists = Files.isRegularFile(dst);
                boolean same = exists && Files.size(dst) == e.size() && GameFileService.sha256(dst).equalsIgnoreCase(srcHash);
                if (same) { ok++; continue; }
                if (exists && "missing".equals(mode)) { skipped.add(e.path()); continue; }
                if (exists) {
                    Path bk = backup.resolve(e.path());
                    Files.createDirectories(bk.getParent());
                    Files.copy(dst, bk, StandardCopyOption.REPLACE_EXISTING);
                }
                Files.createDirectories(dst.getParent());
                Path tmp = dst.resolveSibling(dst.getFileName() + ".patch-tmp");
                Files.copy(src, tmp, StandardCopyOption.REPLACE_EXISTING);
                Files.move(tmp, dst, StandardCopyOption.REPLACE_EXISTING);
                copied.add(e.path());
                ok++;
            } catch (Exception ex) {
                problems.add(e.path() + "：" + ex.getMessage());
            }
        }
        for (String o : mf.obsolete()) {
            try {
                Path f = root.resolve(o).normalize();
                if (f.startsWith(root) && Files.deleteIfExists(f)) removed.add(o);
            } catch (Exception ex) {
                problems.add("删除废弃文件 " + o + " 失败：" + ex.getMessage());
            }
        }
        Result r = new Result(mode, mf.files().size(), ok, copied, skipped, removed, problems);
        last = r;
        String msg = "客户端补丁同步（" + mode + "）：共 " + r.total() + " 个，已是最新 " + (ok - copied.size()) + "，更新 " + copied.size()
                + (skipped.isEmpty() ? "" : "，保留已有 " + skipped.size()) + (removed.isEmpty() ? "" : "，删除废弃 " + removed.size());
        if (!copied.isEmpty()) msg += "：" + String.join(", ", copied);
        if (problems.isEmpty()) {
            log.info(msg);
            logs.info("system", null, msg);
        } else {
            log.warn("{}；问题 {} 个：{}", msg, problems.size(), problems);
            logs.warn("system", null, msg + "；问题：" + String.join(" | ", problems));
        }
        return r;
    }

    private Result fail(String mode, List<String> problems) {
        log.warn("客户端补丁同步失败：{}", problems);
        logs.warn("system", null, "客户端补丁同步失败：" + String.join(" | ", problems));
        return last = new Result(mode, 0, 0, List.of(), List.of(), List.of(), problems);
    }

    /** 扫描完成后调用：把清单里的文件都归为「补丁文件」（进入补丁包与登录器强制更新）。 */
    public void ensureCategories(GameFileService files) {
        for (String p : patchPaths()) {
            GameFileService.FileEntry e = files.entry(p);
            if (e != null && (!"patch".equals(e.category()) || !e.required())) files.setMeta(p, "patch", true);
        }
    }
}
