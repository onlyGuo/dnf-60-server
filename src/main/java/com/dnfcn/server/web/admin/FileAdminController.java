package com.dnfcn.server.web.admin;

import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.version.ClientVersionService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * 客户端文件管理（仅超级管理员）：浏览、上传（覆盖即发布更新）、新建目录、改名、删除、分类与强制更新标记、重新扫描。
 * 分类：resource=普通资源，patch=补丁修复文件（列入 /api/patch/info 供在线安装器下载，并打进离线完整补丁 patch-full.zip），ignore=不分发。
 * <p>
 * 每个客户端版本有自己的游戏目录与文件清单：请求头 X-Client-Version（或参数 cv）指定版本，缺省为激活版本。
 * 登录器更新与补丁包只分发激活版本的文件。
 */
@RestController
@RequestMapping("/api/admin/files")
@RequireRole(2)
public class FileAdminController {

    private final ClientVersionService versions;
    private final ApiSupport api;

    public FileAdminController(ClientVersionService versions, ApiSupport api) {
        this.versions = versions;
        this.api = api;
    }

    /** 当前请求查看的版本的文件服务。 */
    private GameFileService files() { return versions.currentWorkspace().files(); }

    private String tag(GameFileService files, String path) { return "[" + files.clientVersion() + "] " + (path == null ? "" : path); }

    @GetMapping("/status")
    public Map<String, Object> status() {
        ClientVersionService.Workspace w = versions.currentWorkspace();
        GameFileService files = w.files();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("clientVersion", w.code());
        m.put("active", w.active());
        m.put("root", files.root().toString());
        m.put("scanning", files.isScanning());
        m.put("done", files.scanDone());
        m.put("total", files.scanTotal());
        m.put("version", files.manifestVersion());
        m.put("lastScanAt", files.lastScanAt());
        m.put("fileCount", files.manifest().size());
        m.put("totalSize", files.totalSize());
        m.put("patchFiles", files.manifest().stream().filter(e -> "patch".equals(e.category())).count());
        return m;
    }

    @GetMapping
    public Map<String, Object> list(@RequestParam(defaultValue = "") String dir) throws IOException {
        GameFileService files = files();
        Files.createDirectories(files.root());
        String rel = GameFileService.normalize(dir);
        Path p = files.resolve(rel);
        if (!Files.isDirectory(p)) throw new IllegalArgumentException("目录不存在: " + rel);
        List<Map<String, Object>> entries = new ArrayList<>();
        try (Stream<Path> s = Files.list(p)) {
            for (Path c : s.sorted(Comparator.comparing((Path x) -> !Files.isDirectory(x)).thenComparing(x -> x.getFileName().toString().toLowerCase())).toList()) {
                String cr = files.root().relativize(c).toString().replace('\\', '/');
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("name", c.getFileName().toString());
                m.put("path", cr);
                boolean isDir = Files.isDirectory(c);
                m.put("dir", isDir);
                if (isDir) {
                    try (Stream<Path> cs = Files.list(c)) {
                        m.put("children", cs.count());
                    }
                } else {
                    m.put("size", Files.size(c));
                    m.put("mtime", Files.getLastModifiedTime(c).toMillis());
                    GameFileService.FileEntry e = files.entry(cr);
                    m.put("sha256", e == null ? null : e.sha256());
                    m.put("category", e == null ? (GameFileService.ignored(cr) ? "ignore" : null) : e.category());
                    m.put("required", e == null || e.required());
                    m.put("tracked", e != null);
                }
                entries.add(m);
            }
        }
        return Map.of("dir", rel, "entries", entries);
    }

    /** 上传到 dir 目录；文件名可带子路径（目录上传时浏览器提供 webkitRelativePath）。 */
    @PostMapping("/upload")
    public Map<String, Object> upload(@RequestParam(defaultValue = "") String dir, @RequestParam("files") List<MultipartFile> uploads,
                                      @RequestParam(value = "paths", required = false) List<String> paths, HttpServletRequest req) throws IOException {
        GameFileService files = files();
        String base = GameFileService.normalize(dir);
        List<String> saved = new ArrayList<>();
        for (int i = 0; i < uploads.size(); i++) {
            MultipartFile f = uploads.get(i);
            String name = paths != null && i < paths.size() && !paths.get(i).isBlank() ? paths.get(i) : f.getOriginalFilename();
            if (name == null || name.isBlank()) continue;
            try (InputStream in = f.getInputStream()) {
                saved.add(store(files, base, name, in));
            }
        }
        api.audit(req, "上传客户端文件", tag(files, base), String.join(", ", saved));
        return Map.of("ok", true, "saved", saved, "version", files.manifestVersion());
    }

    /** 上传单个文件的字节内容（MCP files_upload_base64 使用），规则与 multipart 上传相同。 */
    public Map<String, Object> uploadBytes(String dir, String name, byte[] data, HttpServletRequest req) throws IOException {
        if (name == null || name.isBlank()) throw new IllegalArgumentException("缺少文件名");
        GameFileService files = files();
        String base = GameFileService.normalize(dir == null ? "" : dir);
        String rel = store(files, base, name, new java.io.ByteArrayInputStream(data));
        api.audit(req, "上传客户端文件", tag(files, base), rel + "（" + data.length + " 字节）");
        return Map.of("ok", true, "saved", List.of(rel), "size", data.length, "version", files.manifestVersion());
    }

    /** 写到临时文件再原子替换，并刷新清单（覆盖即发布更新）。返回相对路径。 */
    private static String store(GameFileService files, String base, String name, InputStream in) throws IOException {
        String rel = GameFileService.normalize(base.isEmpty() ? name : base + "/" + name);
        Path target = files.resolve(rel);
        Files.createDirectories(target.getParent());
        Path tmp = target.resolveSibling(target.getFileName() + ".uploading");
        Files.copy(in, tmp, StandardCopyOption.REPLACE_EXISTING);
        Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        files.refreshFile(rel);
        return rel;
    }

    public record PathReq(String path) {}

    public record RenameReq(String from, String to) {}

    public record MetaReq(String path, String category, Boolean required) {}

    public record TextReq(String path, String content) {}

    @PostMapping("/mkdir")
    public Map<String, Object> mkdir(@RequestBody PathReq r, HttpServletRequest req) throws IOException {
        GameFileService files = files();
        Files.createDirectories(files.resolve(r.path()));
        api.audit(req, "新建目录", tag(files, r.path()), null);
        return Map.of("ok", true);
    }

    @PostMapping("/rename")
    public Map<String, Object> rename(@RequestBody RenameReq r, HttpServletRequest req) throws IOException {
        GameFileService files = files();
        Path from = files.resolve(r.from()), to = files.resolve(r.to());
        if (!Files.exists(from)) throw new IllegalArgumentException("源不存在");
        if (Files.exists(to)) throw new IllegalArgumentException("目标已存在");
        Files.createDirectories(to.getParent());
        Files.move(from, to);
        files.refreshPrefix(r.from());
        files.refreshPrefix(r.to());
        api.audit(req, "重命名文件", tag(files, r.from()), r.to());
        return Map.of("ok", true);
    }

    @DeleteMapping
    public Map<String, Object> delete(@RequestParam String path, HttpServletRequest req) throws IOException {
        GameFileService files = files();
        String rel = GameFileService.normalize(path);
        if (rel.isEmpty()) throw new IllegalArgumentException("不能删除根目录");
        Path p = files.resolve(rel);
        if (Files.isDirectory(p)) {
            try (Stream<Path> s = Files.walk(p)) {
                for (Path x : s.sorted(Comparator.reverseOrder()).toList()) Files.delete(x);
            }
        } else {
            Files.deleteIfExists(p);
        }
        files.refreshPrefix(rel);
        api.audit(req, "删除客户端文件", tag(files, rel), null);
        return Map.of("ok", true);
    }

    @PutMapping("/meta")
    public Map<String, Object> meta(@RequestBody MetaReq r, HttpServletRequest req) {
        if (r.category() != null && !List.of("resource", "patch", "ignore").contains(r.category())) throw new IllegalArgumentException("分类只能是 resource / patch / ignore");
        GameFileService files = files();
        files.setMeta(r.path(), r.category(), r.required());
        api.audit(req, "修改文件分类", tag(files, r.path()), r.category() + " required=" + r.required());
        return Map.of("ok", true);
    }

    public record ClearReq(String confirm) {}

    /**
     * 清空当前查看版本的全部客户端文件（游戏目录本身保留）。
     * 激活版本正在为玩家提供服务，不允许清空；必须传 confirm = 版本代号。
     */
    @PostMapping("/clear")
    public Map<String, Object> clear(@RequestBody ClearReq r, HttpServletRequest req) throws IOException {
        ClientVersionService.Workspace w = versions.currentWorkspace();
        if (w.active()) throw new IllegalStateException("「" + w.version().name() + "」是激活版本，正在为玩家提供服务，不能清空。请先激活其他版本");
        if (versions.apply().busy(w.code())) throw new IllegalStateException("该版本的 PVF 任务执行中，请稍候");
        if (r == null || !w.code().equals(r.confirm())) throw new IllegalArgumentException("请输入版本代号 " + w.code() + " 确认清空");
        w.pvf().unload();
        int n = w.files().clearAll();
        api.audit(req, "清空客户端文件", tag(w.files(), ""), "删除 " + n + " 个文件，目录 " + w.files().root());
        return Map.of("ok", true, "deleted", n, "version", w.files().manifestVersion());
    }

    @PostMapping("/rescan")
    public Map<String, Object> rescan() {
        GameFileService files = files();
        Thread.ofVirtual().start(() -> {
            try {
                files.rescan();
            } catch (IOException ignored) {
                // 记录在服务日志
            }
        });
        return Map.of("ok", true);
    }

    @GetMapping("/download")
    public ResponseEntity<FileSystemResource> download(@RequestParam String path) {
        Path p = files().resolve(path);
        if (!Files.isRegularFile(p)) return ResponseEntity.notFound().build();
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(p.getFileName().toString(), StandardCharsets.UTF_8).build().toString())
                .body(new FileSystemResource(p));
    }

    /** 读取小文本文件（ini/cfg/txt 等，≤1MB），按 GBK 解码。 */
    @GetMapping("/text")
    public Map<String, Object> text(@RequestParam String path, @RequestParam(defaultValue = "GBK") String charset) throws IOException {
        Path p = files().resolve(path);
        if (!Files.isRegularFile(p) || Files.size(p) > 1 << 20) throw new IllegalArgumentException("文件不存在或超过 1MB");
        return Map.of("path", path, "content", new String(Files.readAllBytes(p), java.nio.charset.Charset.forName(charset)));
    }

    @PostMapping("/text")
    public Map<String, Object> saveText(@RequestBody TextReq r, @RequestParam(defaultValue = "GBK") String charset, HttpServletRequest req) throws IOException {
        GameFileService files = files();
        Path p = files.resolve(r.path());
        Files.createDirectories(p.getParent());
        Files.write(p, r.content().getBytes(java.nio.charset.Charset.forName(charset)));
        files.refreshFile(r.path());
        api.audit(req, "编辑客户端文件", tag(files, r.path()), null);
        return Map.of("ok", true);
    }
}
