package com.dnfcn.server.pvf;

import com.dnfcn.server.config.DnfProperties;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Script.pvf 访问服务：归档读取、字符串表（string.lst → *.chn.str）、.lst 索引、脚本解析缓存。
 * 各类「PVF 静态对象」目录（物品、任务、副本……）在 {@link PvfCatalogs} 中基于本服务构建。
 * <p>
 * 归档与全部缓存放在一个不可变的 {@link State} 里整体替换，重新加载时不会出现「新归档 + 旧缓存」的混合状态；
 * 被替换下来的旧归档延迟 {@link #retireDelayMs} 毫秒后关闭，保证正在进行的读取能完成。
 */
@Service
public class PvfService {

    private static final Logger log = LoggerFactory.getLogger(PvfService.class);
    private static final Pattern LINK = Pattern.compile("<(\\d+)::([^>`]+)`?>");
    private static final int CACHE_SIZE = 6000;

    private final DnfProperties props;
    private volatile State state;
    private final List<PvfArchive> retired = Collections.synchronizedList(new ArrayList<>());
    private volatile long retireDelayMs = 30_000;

    /** 一次加载的归档及其派生缓存。 */
    private static final class State {
        final PvfArchive archive;
        final Map<Integer, String> stringFiles = new ConcurrentHashMap<>();
        final Map<Integer, Map<String, String>> stringTables = new ConcurrentHashMap<>();
        final Map<String, Map<Long, String>> lstCache = new ConcurrentHashMap<>();
        final Map<String, PvfScript> scriptCache = Collections.synchronizedMap(new LinkedHashMap<>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, PvfScript> e) {
                return size() > CACHE_SIZE;
            }
        });

        State(PvfArchive archive) {
            this.archive = archive;
        }
    }

    /** 由客户端版本管理指定的 Script.pvf 路径（为空时按 dnf.paths.* 计算）。 */
    private volatile Path pathOverride;

    @org.springframework.beans.factory.annotation.Autowired
    public PvfService(DnfProperties props) {
        this.props = props;
    }

    /** 独立实例（未激活的客户端版本浏览 / 编辑自己的 Script.pvf）。 */
    public PvfService(Path pvfPath) {
        this.props = null;
        this.pathOverride = pvfPath.toAbsolutePath().normalize();
    }

    public Path pvfPath() {
        Path o = pathOverride;
        if (o != null) return o;
        String p = props.getPaths().getPvf();
        if (p == null || p.isBlank()) return Path.of(props.getPaths().getGameRoot(), "Script.pvf").toAbsolutePath().normalize();
        return Path.of(p).toAbsolutePath().normalize();
    }

    /** 切换激活版本时改为该版本的 Script.pvf（随后需调用 {@link #open()} 或 {@link #unload()}）。 */
    public void setPvfPath(Path p) {
        this.pathOverride = p == null ? null : p.toAbsolutePath().normalize();
    }

    /** 卸载当前归档（新激活的版本还没有 Script.pvf 时调用）。 */
    public synchronized void unload() {
        State old = this.state;
        this.state = null;
        if (old != null) retire(old.archive);
    }

    /** 旧归档延迟关闭的毫秒数（测试可设为 0）。 */
    public void setRetireDelayMs(long ms) { this.retireDelayMs = Math.max(0, ms); }

    /** 打开（或重新打开）PVF。 */
    public synchronized void open() throws IOException {
        Path p = pvfPath();
        if (!Files.exists(p)) throw new IOException("找不到 Script.pvf: " + p);
        long t = System.currentTimeMillis();
        PvfArchive a = new PvfArchive(p);
        State s = new State(a);
        // 先在新状态上建立字符串表索引，再整体替换
        lst(s, "string.lst").forEach((k, v) -> s.stringFiles.put(k.intValue(), v));
        State old = this.state;
        this.state = s;
        if (old != null) retire(old.archive);
        log.info("PVF 已加载: {} 条目 {} 个，字符串表 {} 个，用时 {}ms", p, a.size(), s.stringFiles.size(), System.currentTimeMillis() - t);
    }

    private void retire(PvfArchive old) {
        long delay = retireDelayMs;
        if (delay <= 0) {
            closeQuietly(old);
            return;
        }
        retired.add(old);
        Thread.ofVirtual().name("pvf-retire").start(() -> {
            try {
                Thread.sleep(delay);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            retired.remove(old);
            closeQuietly(old);
        });
    }

    private static void closeQuietly(PvfArchive a) {
        try {
            a.close();
        } catch (IOException ignored) {
            // 忽略
        }
    }

    /** 关闭当前及所有待关闭的归档。 */
    @PreDestroy
    public synchronized void close() {
        State s = state;
        state = null;
        if (s != null) closeQuietly(s.archive);
        synchronized (retired) {
            for (PvfArchive a : retired) closeQuietly(a);
            retired.clear();
        }
    }

    public boolean isLoaded() { return state != null; }

    private State st() {
        State s = state;
        if (s == null) throw new IllegalStateException("PVF 未加载：" + pvfPath() + (Files.exists(pvfPath()) ? "" : "（文件不存在，请先在「文件管理」中上传 Script.pvf）"));
        return s;
    }

    public PvfArchive archive() {
        return st().archive;
    }

    // ---------------- 原始访问 ----------------

    public boolean exists(String path) { return archive().exists(path); }

    public byte[] read(String path) { return archive().read(path); }

    /** 文本编码：*.chn.str 等中文字符串文件（路径含 ".chn."）用 GBK，其余 CP949。 */
    public static Charset charsetFor(String path) {
        return PvfArchive.normalize(path).contains(".chn.") ? PvfArchive.GBK : PvfArchive.CP949;
    }

    /** 读文本；*.chn.str 等中文字符串文件自动用 GBK，其余 CP949。 */
    public String text(String path) {
        String lp = PvfArchive.normalize(path);
        return archive().readText(lp, charsetFor(lp));
    }

    // ---------------- 字符串 ----------------

    /** 字符串表 n 中 key 对应的中文文本。 */
    public String string(int table, String key) {
        State s = st();
        Map<String, String> t = s.stringTables.computeIfAbsent(table, n -> loadStringTable(s, n));
        return t.get(key);
    }

    private static Map<String, String> loadStringTable(State s, int table) {
        Map<String, String> m = new ConcurrentHashMap<>();
        String file = s.stringFiles.get(table);
        if (file == null) return m;
        String txt = s.archive.readText(file, charsetFor(file));
        if (txt == null) return m;
        for (String line : txt.split("\\R")) {
            if (line.startsWith("//")) continue;
            int gt = line.indexOf('>');
            if (gt <= 0) continue;
            m.put(line.substring(0, gt).trim(), line.substring(gt + 1).trim());
        }
        return m;
    }

    /** 把 {@code <3::name_45438>} 解析为文本，无法解析返回 null。 */
    public String resolveLink(String raw) {
        Matcher m = LINK.matcher(raw);
        if (!m.matches()) return null;
        return string(Integer.parseInt(m.group(1)), m.group(2).trim());
    }

    // ---------------- .lst ----------------

    /**
     * 解析 .lst 列表：编号 → 完整 PVF 路径（已拼上列表所在目录，小写）。
     */
    public Map<Long, String> lst(String lstPath) {
        return lst(st(), lstPath);
    }

    private static Map<Long, String> lst(State s, String lstPath) {
        String key = PvfArchive.normalize(lstPath);
        return s.lstCache.computeIfAbsent(key, k -> {
            Map<Long, String> out = new TreeMap<>();
            String txt = s.archive.readText(k, PvfArchive.CP949);
            if (txt == null) return Collections.unmodifiableMap(out);
            int slash = k.lastIndexOf('/');
            String dir = slash < 0 ? "" : k.substring(0, slash + 1);
            boolean root = "string.lst".equals(k);
            for (String raw : txt.split("\\R")) {
                String line = raw.trim();
                if (line.isEmpty() || line.startsWith("//") || line.startsWith("#")) continue;
                int sep = 0;
                while (sep < line.length() && (Character.isDigit(line.charAt(sep)) || line.charAt(sep) == '-')) sep++;
                if (sep == 0) continue;
                long id;
                try {
                    id = Long.parseLong(line.substring(0, sep));
                } catch (NumberFormatException e) {
                    continue;
                }
                String rest = line.substring(sep).trim();
                int cmt = rest.indexOf("//");
                if (cmt >= 0) rest = rest.substring(0, cmt).trim();
                rest = rest.replace("`", "").replace("\"", "").trim();
                if (rest.isEmpty()) continue;
                out.put(id, root ? rest : PvfArchive.normalize(dir + rest));
            }
            return Collections.unmodifiableMap(out);
        });
    }

    // ---------------- 脚本 ----------------

    /** 解析 PVF 脚本（带缓存），不存在返回 null。 */
    public PvfScript script(String path) {
        State s = st();
        String key = PvfArchive.normalize(path);
        PvfScript sc = s.scriptCache.get(key);
        if (sc != null) return sc;
        String txt = s.archive.readText(key, PvfArchive.CP949);
        if (txt == null) return null;
        sc = PvfScript.parse(key, txt, this::resolveLink);
        s.scriptCache.put(key, sc);
        return sc;
    }

    public int cacheSize() {
        State s = state;
        return s == null ? 0 : s.scriptCache.size();
    }
}
