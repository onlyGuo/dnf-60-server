package com.dnfcn.server.update;

import com.dnfcn.server.config.DnfProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

/**
 * 服务端保存的完整游戏客户端：文件清单（SHA-256，缓存在 game_files 表）、差异比对、文件管理。
 * <p>
 * 客户端更新流程：登录器取清单 → 计算本地对应文件哈希 → POST /api/update/check 提交 →
 * 服务端返回需要下载的文件及地址 → 登录器逐个下载（支持断点续传）。
 */
@Service
public class GameFileService {

    private static final Logger log = LoggerFactory.getLogger(GameFileService.class);

    /** 永不分发的文件（玩家本地数据、调试产物）。 */
    private static final List<Pattern> IGNORE = List.of(
            Pattern.compile("(?i)^screenshot/.*"),
            Pattern.compile("(?i).*\\.(log|tmp|bak|id0|id1|id2|nam|til|dmp)$"),
            Pattern.compile("(?i)^dnf_china\\.cfg$"),
            Pattern.compile("(?i)^logininfo\\.inf$"),
            Pattern.compile("(?i)^launcher\\.ini$"),
            Pattern.compile("(?i)^plugins/.*\\.log$"),
            Pattern.compile("(?i)^copy\\.log$"));

    private final DnfProperties props;
    private final JdbcTemplate jdbc;
    private final AtomicBoolean scanning = new AtomicBoolean();
    private final AtomicLong scanDone = new AtomicLong();
    private final AtomicLong scanTotal = new AtomicLong();
    private volatile String manifestVersion = "";
    private volatile long lastScanAt;
    private final Map<String, FileEntry> cache = new ConcurrentHashMap<>();
    /** 所属客户端版本（Spring 单例跟随激活版本切换；未激活版本使用独立实例）。 */
    private volatile String clientVersion;
    /** 由客户端版本管理指定的游戏目录（为空时取 dnf.paths.game-root）。 */
    private volatile Path rootOverride;

    public record FileEntry(String path, long size, String sha256, long mtime, String category, boolean required) {}

    public record Diff(String path, long size, String sha256, String reason) {}

    @org.springframework.beans.factory.annotation.Autowired
    public GameFileService(DnfProperties props, JdbcTemplate jdbc) {
        this(props, jdbc, "ch5", null);
    }

    /** 独立实例（未激活的客户端版本管理自己的游戏目录）。 */
    public GameFileService(DnfProperties props, JdbcTemplate jdbc, String clientVersion, Path root) {
        this.props = props;
        this.jdbc = jdbc;
        this.clientVersion = clientVersion;
        this.rootOverride = root == null ? null : root.toAbsolutePath().normalize();
    }

    public String clientVersion() { return clientVersion; }

    public Path root() {
        Path o = rootOverride;
        if (o != null) return o;
        return Path.of(props.getPaths().getGameRoot()).toAbsolutePath().normalize();
    }

    /**
     * 切换激活版本（仅 Spring 单例）：清空内存清单，之后需调用 {@link #rescan()}。
     * 扫描进行中时等待其结束，避免把旧目录的结果写进新版本。
     */
    public synchronized void switchTo(String cv, Path root) {
        for (int i = 0; i < 600 && scanning.get(); i++) {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        this.clientVersion = cv;
        this.rootOverride = root == null ? null : root.toAbsolutePath().normalize();
        cache.clear();
        manifestVersion = "";
        lastScanAt = 0;
        scanDone.set(0);
        scanTotal.set(0);
    }

    /** 把相对路径解析到游戏根目录内，拒绝 .. 越界。 */
    public Path resolve(String rel) {
        String r = normalize(rel);
        Path p = root().resolve(r).normalize();
        if (!p.startsWith(root())) throw new IllegalArgumentException("非法路径: " + rel);
        return p;
    }

    public static String normalize(String rel) {
        String r = rel == null ? "" : rel.replace('\\', '/').trim();
        while (r.startsWith("/")) r = r.substring(1);
        if (r.contains("..")) {
            for (String part : r.split("/")) if ("..".equals(part)) throw new IllegalArgumentException("非法路径: " + rel);
        }
        return r;
    }

    public static boolean ignored(String rel) {
        for (Pattern p : IGNORE) if (p.matcher(rel).matches()) return true;
        return false;
    }

    // ---------------- 扫描 ----------------

    public boolean isScanning() { return scanning.get(); }
    public long scanDone() { return scanDone.get(); }
    public long scanTotal() { return scanTotal.get(); }
    public long lastScanAt() { return lastScanAt; }
    public String manifestVersion() { return manifestVersion; }

    /** 全量扫描游戏目录，仅对大小或修改时间变化的文件重新计算哈希。 */
    public void rescan() throws IOException {
        if (!scanning.compareAndSet(false, true)) return;
        try {
            Path root = root();
            String cv = clientVersion;
            Files.createDirectories(root);
            Map<String, FileEntry> db = new HashMap<>();
            jdbc.query("SELECT path, size, sha256, mtime, category, required FROM game_files WHERE client_version = ?", rs -> {
                db.put(rs.getString(1), new FileEntry(rs.getString(1), rs.getLong(2), rs.getString(3), rs.getLong(4), rs.getString(5), rs.getInt(6) != 0));
            }, cv);
            List<Path> files = new ArrayList<>();
            Files.walkFileTree(root, new SimpleFileVisitor<>() {
                @Override
                public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
                    if (attrs.isRegularFile()) files.add(file);
                    return FileVisitResult.CONTINUE;
                }
            });
            scanTotal.set(files.size());
            scanDone.set(0);
            long t = System.currentTimeMillis();
            int hashed = 0;
            Map<String, FileEntry> seen = new LinkedHashMap<>();
            for (Path f : files) {
                String rel = root.relativize(f).toString().replace('\\', '/');
                scanDone.incrementAndGet();
                if (ignored(rel)) continue;
                long size = Files.size(f);
                long mtime = Files.getLastModifiedTime(f).toMillis();
                FileEntry old = db.get(rel);
                FileEntry e;
                if (old != null && old.size() == size && old.mtime() == mtime) {
                    e = old;
                } else {
                    String sha = sha256(f);
                    hashed++;
                    String cat = old != null ? old.category() : defaultCategory(rel);
                    boolean req = old == null || old.required();
                    e = new FileEntry(rel, size, sha, mtime, cat, req);
                    upsert(e);
                }
                seen.put(rel, e);
            }
            for (String rel : db.keySet()) if (!seen.containsKey(rel)) jdbc.update("DELETE FROM game_files WHERE client_version = ? AND path = ?", cv, rel);
            cache.clear();
            cache.putAll(seen);
            recomputeVersion();
            lastScanAt = System.currentTimeMillis();
            log.info("[{}] 客户端文件扫描完成：{} 个文件，重新计算哈希 {} 个，用时 {}s，清单版本 {}",
                    cv, seen.size(), hashed, (System.currentTimeMillis() - t) / 1000, manifestVersion);
        } finally {
            scanning.set(false);
        }
    }

    private String defaultCategory(String rel) {
        for (String g : props.getPatch().getInclude()) if (globMatch(g, rel)) return "patch";
        return "resource";
    }

    public static boolean globMatch(String glob, String rel) {
        String re = glob.replace("\\", "/").replace(".", "\\.").replace("**", "\u0001").replace("*", "[^/]*").replace("\u0001", ".*");
        return rel.toLowerCase(Locale.ROOT).matches(re.toLowerCase(Locale.ROOT));
    }

    private void upsert(FileEntry e) {
        jdbc.update("""
                INSERT INTO game_files (client_version, path, size, sha256, mtime, category, required) VALUES (?,?,?,?,?,?,?)
                ON DUPLICATE KEY UPDATE size=VALUES(size), sha256=VALUES(sha256), mtime=VALUES(mtime)""",
                clientVersion, e.path(), e.size(), e.sha256(), e.mtime(), e.category(), e.required() ? 1 : 0);
    }

    private void recomputeVersion() {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            cache.keySet().stream().sorted().forEach(k -> {
                FileEntry e = cache.get(k);
                if ("ignore".equals(e.category())) return;
                md.update(k.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                md.update(e.sha256().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            });
            manifestVersion = HexFormat.of().formatHex(md.digest()).substring(0, 16);
        } catch (Exception ex) {
            manifestVersion = Long.toHexString(System.currentTimeMillis());
        }
    }

    /** 单个文件变化后（上传/删除）更新清单。 */
    public void refreshFile(String rel) throws IOException {
        rel = normalize(rel);
        Path f = resolve(rel);
        if (!Files.isRegularFile(f) || ignored(rel)) {
            jdbc.update("DELETE FROM game_files WHERE client_version = ? AND path = ?", clientVersion, rel);
            cache.remove(rel);
        } else {
            FileEntry old = cache.get(rel);
            FileEntry e = new FileEntry(rel, Files.size(f), sha256(f), Files.getLastModifiedTime(f).toMillis(),
                    old != null ? old.category() : defaultCategory(rel), old == null || old.required());
            upsert(e);
            cache.put(rel, e);
        }
        recomputeVersion();
    }

    /** 目录变化（删除/改名目录）后刷新该前缀下的条目。 */
    public void refreshPrefix(String prefix) throws IOException {
        String p = normalize(prefix);
        for (String k : new ArrayList<>(cache.keySet())) if (k.startsWith(p)) refreshFile(k);
        Path dir = resolve(p);
        if (Files.isDirectory(dir)) {
            try (var s = Files.walk(dir)) {
                for (Path f : s.filter(Files::isRegularFile).toList()) refreshFile(root().relativize(f).toString().replace('\\', '/'));
            }
        }
    }

    public static String sha256(Path f) throws IOException {
        try (InputStream in = Files.newInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[1 << 20];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            return HexFormat.of().formatHex(md.digest());
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---------------- 清单 / 差异 ----------------

    public List<FileEntry> manifest() {
        return cache.values().stream().filter(e -> !"ignore".equals(e.category()))
                .sorted((a, b) -> a.path().compareToIgnoreCase(b.path())).toList();
    }

    public FileEntry entry(String rel) { return cache.get(normalize(rel)); }

    /**
     * 比对客户端上报的文件哈希，返回需要下载的文件。
     *
     * @param client 客户端文件：路径 → sha256（小写十六进制），不存在的文件可以不报或报空串
     */
    public List<Diff> diff(Map<String, String> client) {
        Map<String, String> norm = new HashMap<>();
        for (Map.Entry<String, String> e : client.entrySet()) norm.put(normalize(e.getKey()).toLowerCase(Locale.ROOT), e.getValue());
        List<Diff> out = new ArrayList<>();
        for (FileEntry e : manifest()) {
            if (!e.required()) {
                if (norm.containsKey(e.path().toLowerCase(Locale.ROOT))) continue;
            }
            String h = norm.get(e.path().toLowerCase(Locale.ROOT));
            if (h == null || h.isEmpty()) out.add(new Diff(e.path(), e.size(), e.sha256(), "missing"));
            else if (!h.equalsIgnoreCase(e.sha256())) out.add(new Diff(e.path(), e.size(), e.sha256(), "changed"));
        }
        return out;
    }

    public void setMeta(String rel, String category, Boolean required) {
        rel = normalize(rel);
        if (category != null) jdbc.update("UPDATE game_files SET category = ? WHERE client_version = ? AND path = ?", category, clientVersion, rel);
        if (required != null) jdbc.update("UPDATE game_files SET required = ? WHERE client_version = ? AND path = ?", required ? 1 : 0, clientVersion, rel);
        FileEntry e = cache.get(rel);
        if (e != null) cache.put(rel, new FileEntry(e.path(), e.size(), e.sha256(), e.mtime(),
                category != null ? category : e.category(), required != null ? required : e.required()));
        recomputeVersion();
    }

    /**
     * 清空游戏目录下的全部文件与子目录（目录本身保留），同时清除该版本的文件清单。返回删除的文件数。
     * 扫描进行中时拒绝，避免扫描把已删除的文件又写回清单。
     */
    public synchronized int clearAll() throws IOException {
        if (scanning.get()) throw new IllegalStateException("正在扫描客户端文件，请扫描结束后再清空");
        Path root = root();
        int[] n = {0};
        if (Files.isDirectory(root)) {
            try (var s = Files.list(root)) {
                for (Path child : s.toList()) {
                    Files.walkFileTree(child, new SimpleFileVisitor<>() {
                        @Override
                        public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                            Files.delete(file);
                            n[0]++;
                            return FileVisitResult.CONTINUE;
                        }

                        @Override
                        public FileVisitResult postVisitDirectory(Path dir, IOException e) throws IOException {
                            if (e != null) throw e;
                            Files.delete(dir);
                            return FileVisitResult.CONTINUE;
                        }
                    });
                }
            }
        }
        jdbc.update("DELETE FROM game_files WHERE client_version = ?", clientVersion);
        cache.clear();
        recomputeVersion();
        lastScanAt = System.currentTimeMillis();
        log.info("[{}] 已清空客户端目录 {}：删除 {} 个文件", clientVersion, root, n[0]);
        return n[0];
    }

    public long totalSize() {
        long s = 0;
        for (FileEntry e : manifest()) s += e.size();
        return s;
    }
}
