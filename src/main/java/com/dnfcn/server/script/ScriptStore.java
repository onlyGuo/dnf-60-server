package com.dnfcn.server.script;

import com.dnfcn.server.config.DnfProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 脚本仓库：数据库是唯一真源，内存保留全部脚本索引；任何增删改都会提升 {@link #generation()}，
 * 各业务线程据此热更新自己的 JS 上下文，无需重启、不断开玩家连接。
 * <p>
 * 脚本按客户端版本隔离（scripts.client_version）。运行时只使用激活版本（{@link #activeVersion()}）的脚本；
 * 不带版本参数的查询方法都作用于激活版本，控制台编辑其他版本时使用带 {@code cv} 参数的重载。
 * <p>
 * 内置脚本放在 classpath:scripts/**.js，文件头用注释声明元数据：
 * <pre>
 * // @kind protocol
 * // @scope channel
 * // @cls 1
 * // @id 4
 * // @name SELECT_CHARACTER
 * // @title 选择角色
 * // @category 角色
 * // @desc 进入游戏：载入存档并按顺序下发角色、背包、技能、任务……
 * </pre>
 */
@Component
public class ScriptStore {

    private static final Logger log = LoggerFactory.getLogger(ScriptStore.class);
    private static final Pattern META = Pattern.compile("^//\\s*@(\\w+)\\s+(.*)$");
    /** 未初始化版本列表时的默认版本（同时保持 ch5 历史目录兼容）。 */
    public static final String DEFAULT_VERSION = "ch5";
    /** A12 第十二章版本代号。 */
    public static final String A12_VERSION = "ch12";

    /** 各客户端版本的默认游戏主程序名（A12 已将修复版统一为 DNF.exe）。 */
    public static String defaultExeFor(String cv) {
        return A12_VERSION.equals(cv) ? "DNF.exe" : "DNF_test.exe";
    }

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final DnfProperties props;
    private final Map<Long, ScriptRecord> byId = new ConcurrentHashMap<>();
    private final Map<String, Index> indexes = new ConcurrentHashMap<>();
    private final AtomicLong generation = new AtomicLong(1);
    private final Map<String, ScriptRecord> builtins = new LinkedHashMap<>();
    private final Map<String, Map<String, ScriptRecord>> builtinsByVersion = new ConcurrentHashMap<>();
    private volatile String active = DEFAULT_VERSION;

    /** 一个客户端版本的脚本索引。 */
    private static final class Index {
        final Map<String, ScriptRecord> protocols = new ConcurrentHashMap<>();
        final Map<String, ScriptRecord> libraries = new ConcurrentHashMap<>();
        final Map<String, ScriptRecord> events = new ConcurrentHashMap<>();
    }

    public ScriptStore(JdbcTemplate jdbc, TransactionTemplate tx, DnfProperties props) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.props = props;
    }

    public long generation() { return generation.get(); }

    /**
     * 代次 +1：让各业务线程在下次执行前丢弃已编译的处理函数与公共库模块缓存
     * （PVF 重新加载后调用，使脚本里缓存的 pvf.* 目录对象换成新的）。
     */
    public long bumpGeneration() { return generation.incrementAndGet(); }

    /** 激活的客户端版本（运行时使用的脚本集）。 */
    public String activeVersion() { return active; }

    /** 切换运行时使用的脚本集，代次 +1（各线程丢弃旧版本已编译的处理函数）。 */
    public synchronized void setActiveVersion(String cv) {
        this.active = cv;
        generation.incrementAndGet();
        Index i = idx(cv);
        log.info("运行时脚本切换到客户端版本 {}：协议 {} / 库 {} / 事件 {}", cv, i.protocols.size(), i.libraries.size(), i.events.size());
    }

    private Index idx(String cv) {
        return indexes.computeIfAbsent(cv == null ? active : cv, k -> new Index());
    }

    // ---------------- 启动 ----------------

    /** 读取内置脚本，按版本导入数据库中缺失的，然后加载全部。 */
    public synchronized void init() {
        init(List.of(active), active);
    }

    /**
     * 读取内置脚本，为每个客户端版本导入数据库中缺失的内置脚本、自动升级从未修改过的内置脚本，然后加载全部。
     *
     * @param versions 全部客户端版本代号
     * @param activeCv 激活版本
     */
    public synchronized void init(Collection<String> versions, String activeCv) {
        this.active = activeCv;
        loadBuiltins();
        if (props.getScript().isSeedOnStartup()) {
            for (String cv : versions) seed(cv);
        }
        reloadAll();
    }

    private void seed(String cv) {
        int added = 0, upgraded = 0;
        Map<String, Map<String, Object>> existing = new LinkedHashMap<>();
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT id, kind, scope, cls, packet_id, name, content, builtin_hash FROM scripts WHERE client_version = ?", cv)) {
            existing.put(keyOf((String) r.get("kind"), (String) r.get("scope"), ((Number) r.get("cls")).intValue(),
                    ((Number) r.get("packet_id")).intValue(), (String) r.get("name")), r);
        }
        for (ScriptRecord b : builtinsFor(cv).values()) {
            String k = keyOf(b.kind(), b.scope(), b.cls(), b.packetId(), b.name());
            Map<String, Object> ex = existing.get(k);
            if (ex == null) {
                try {
                    insert(b, cv, "system", "内置脚本导入");
                    added++;
                } catch (org.springframework.dao.DuplicateKeyException dup) {
                    // 另一个实例同时导入了同一脚本，忽略
                }
            } else {
                // 数据库中的版本从未被人改过（仍等于旧的内置哈希）→ 自动升级到新的内置版本
                String dbHash = sha((String) ex.get("content"));
                Object oldBuiltin = ex.get("builtin_hash");
                if (oldBuiltin != null && oldBuiltin.equals(dbHash) && !dbHash.equals(b.builtinHash())) {
                    long id = ((Number) ex.get("id")).longValue();
                    updateContent(id, b.content(), "system", "内置脚本升级", b.builtinHash());
                    upgraded++;
                }
            }
        }
        if (added + upgraded > 0) log.info("[{}] 内置脚本：新增 {} 个，自动升级 {} 个", cv, added, upgraded);
    }

    private void loadBuiltins() {
        builtins.clear();
        builtinsByVersion.clear();
        loadBuiltinsFrom("classpath*:scripts/**/*.js", builtins);
        Map<String, ScriptRecord> ch12 = new LinkedHashMap<>(builtins);
        loadBuiltinsFrom("classpath*:scripts-ch12/**/*.js", ch12);
        builtinsByVersion.put(DEFAULT_VERSION, builtins);
        builtinsByVersion.put(A12_VERSION, ch12);
        log.info("内置脚本：ch5={} 个，ch12={} 个", builtins.size(), ch12.size());
    }

    private Map<String, ScriptRecord> builtinsFor(String cv) {
        if (cv != null) {
            Map<String, ScriptRecord> m = builtinsByVersion.get(cv);
            if (m != null) return m;
        }
        return builtins;
    }

    private void loadBuiltinsFrom(String pattern, Map<String, ScriptRecord> target) {
        try {
            Resource[] res = new PathMatchingResourcePatternResolver().getResources(pattern);
            for (Resource r : res) {
                String fn = r.getFilename();
                if (fn == null || fn.startsWith("_")) continue;
                String content;
                try (var in = r.getInputStream()) {
                    content = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                }
                if (content.startsWith("\uFEFF")) content = content.substring(1);
                ScriptRecord rec = parseBuiltin(fn, content);
                if (rec != null) target.put(keyOf(rec.kind(), rec.scope(), rec.cls(), rec.packetId(), rec.name()), rec);
            }
        } catch (IOException e) {
            log.error("读取内置脚本失败 ({})", pattern, e);
        }
    }

    private ScriptRecord parseBuiltin(String fileName, String content) {
        Map<String, String> m = new LinkedHashMap<>();
        for (String line : content.split("\\R", 40)) {
            Matcher mt = META.matcher(line.trim());
            if (mt.matches()) m.put(mt.group(1).toLowerCase(), mt.group(2).trim());
        }
        String kind = m.getOrDefault("kind", "").toUpperCase();
        if (kind.isEmpty()) {
            log.warn("内置脚本 {} 缺少 @kind，跳过", fileName);
            return null;
        }
        String name = m.getOrDefault("name", fileName.replace(".js", ""));
        String scope = ScriptRecord.PROTOCOL.equals(kind) ? m.getOrDefault("scope", "CHANNEL").toUpperCase() : "";
        int cls = ScriptRecord.PROTOCOL.equals(kind) ? Integer.parseInt(m.getOrDefault("cls", "1")) : 0;
        int id = ScriptRecord.PROTOCOL.equals(kind) ? Integer.parseInt(m.getOrDefault("id", "0")) : 0;
        return new ScriptRecord(0, kind, scope, cls, id, name, m.getOrDefault("title", name), m.getOrDefault("desc", ""),
                m.getOrDefault("category", ""), !"false".equals(m.get("enabled")), content, 1, sha(content), "system", 0, null);
    }

    private static String keyOf(String kind, String scope, int cls, int id, String name) {
        return ScriptRecord.PROTOCOL.equals(kind) ? kind + "|" + scope + "|" + cls + "|" + id : kind + "|" + name;
    }

    public synchronized void reloadAll() {
        byId.clear();
        indexes.clear();
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM scripts")) index(map(r));
        generation.incrementAndGet();
        Index a = idx(active);
        log.info("脚本已加载：共 {} 个，激活版本 {}：协议 {} / 库 {} / 事件 {}", byId.size(), active,
                a.protocols.size(), a.libraries.size(), a.events.size());
    }

    private ScriptRecord map(Map<String, Object> r) {
        Object ts = r.get("updated_at");
        long updated = ts instanceof Timestamp t ? t.getTime() : ts instanceof java.time.LocalDateTime ldt
                ? ldt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() : 0;
        Object cv = r.get("client_version");
        return new ScriptRecord(((Number) r.get("id")).longValue(), (String) r.get("kind"), (String) r.get("scope"),
                ((Number) r.get("cls")).intValue(), ((Number) r.get("packet_id")).intValue(), (String) r.get("name"),
                (String) r.get("title"), (String) r.get("description"), (String) r.get("category"),
                ((Number) r.get("enabled")).intValue() != 0, (String) r.get("content"), ((Number) r.get("version")).intValue(),
                (String) r.get("builtin_hash"), (String) r.get("updated_by"), updated, cv == null ? DEFAULT_VERSION : (String) cv);
    }

    private void index(ScriptRecord s) {
        byId.put(s.id(), s);
        Index i = idx(s.clientVersion());
        switch (s.kind()) {
            case ScriptRecord.PROTOCOL -> i.protocols.put(s.protocolKey(), s);
            case ScriptRecord.LIBRARY -> i.libraries.put(s.name(), s);
            case ScriptRecord.EVENT -> i.events.put(s.name(), s);
            default -> log.warn("未知脚本类型 {} id={}", s.kind(), s.id());
        }
    }

    private void unindex(ScriptRecord s) {
        byId.remove(s.id());
        Index i = idx(s.clientVersion());
        i.protocols.remove(s.protocolKey(), s);
        i.libraries.remove(s.name(), s);
        i.events.remove(s.name(), s);
    }

    // ---------------- 查询（不带版本参数 = 激活版本） ----------------

    public ScriptRecord protocol(String scope, int cls, int id) { return protocol(active, scope, cls, id); }
    public ScriptRecord library(String name) { return library(active, name); }
    public ScriptRecord event(String name) { return event(active, name); }

    public ScriptRecord protocol(String cv, String scope, int cls, int id) { return idx(cv).protocols.get(ScriptRecord.protocolKey(scope, cls, id)); }
    public ScriptRecord library(String cv, String name) { return idx(cv).libraries.get(name); }
    public ScriptRecord event(String cv, String name) { return idx(cv).events.get(name); }

    /** 按 id 查询（id 在全部版本中唯一）。 */
    public ScriptRecord byId(long id) { return byId.get(id); }

    public List<ScriptRecord> all() { return all(active); }

    public List<ScriptRecord> all(String cv) {
        String v = cv == null ? active : cv;
        List<ScriptRecord> l = new ArrayList<>();
        for (ScriptRecord s : byId.values()) if (v.equals(s.clientVersion())) l.add(s);
        l.sort(Comparator.comparing(ScriptRecord::kind).thenComparing(ScriptRecord::scope)
                .thenComparingInt(ScriptRecord::cls).thenComparingInt(ScriptRecord::packetId).thenComparing(ScriptRecord::name));
        return l;
    }

    /** 某版本的脚本数。 */
    public int count(String cv) {
        int n = 0;
        for (ScriptRecord s : byId.values()) if (cv.equals(s.clientVersion())) n++;
        return n;
    }

    public List<String> libraryNames() { return libraryNames(active); }

    public List<String> libraryNames(String cv) { return idx(cv).libraries.keySet().stream().sorted().toList(); }

    public ScriptRecord builtinFor(ScriptRecord s) {
        return builtinsFor(s.clientVersion()).get(keyOf(s.kind(), s.scope(), s.cls(), s.packetId(), s.name()));
    }

    // ---------------- 修改 ----------------

    /** 新建脚本（归属 s.clientVersion()，为空时归属激活版本），返回新记录。 */
    public synchronized ScriptRecord create(ScriptRecord s, String operator) {
        long id = insert(s, s.clientVersion() == null ? active : s.clientVersion(), operator, "创建");
        ScriptRecord rec = map(jdbc.queryForMap("SELECT * FROM scripts WHERE id = ?", id));
        index(rec);
        generation.incrementAndGet();
        return rec;
    }

    private long insert(ScriptRecord s, String cv, String operator, String note) {
        Long id = tx.execute(st -> {
            jdbc.update("""
                    INSERT INTO scripts (client_version, kind, scope, cls, packet_id, name, title, description, category, enabled, content, version, builtin_hash, updated_by)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)""",
                    cv, s.kind(), s.scope(), s.cls(), s.packetId(), s.name(), s.title(), s.description(), s.category(),
                    s.enabled() ? 1 : 0, s.content(), s.builtinHash(), operator);
            Long nid = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
            jdbc.update("INSERT INTO script_revisions (script_id, version, content, note, updated_by) VALUES (?,?,?,?,?)",
                    nid, 1, s.content(), note, operator);
            return nid;
        });
        return id == null ? 0 : id;
    }

    /** 修改元数据与内容。内容变化时版本号 +1 并保存历史。 */
    public synchronized ScriptRecord update(long id, ScriptRecord patch, String operator, String note) {
        ScriptRecord old = byId.get(id);
        if (old == null) throw new IllegalArgumentException("脚本不存在: " + id);
        boolean contentChanged = !old.content().equals(patch.content());
        int version = contentChanged ? old.version() + 1 : old.version();
        tx.executeWithoutResult(st -> {
            jdbc.update("""
                    UPDATE scripts SET scope=?, cls=?, packet_id=?, name=?, title=?, description=?, category=?, enabled=?,
                    content=?, version=?, updated_by=? WHERE id=?""",
                    patch.scope(), patch.cls(), patch.packetId(), patch.name(), patch.title(), patch.description(), patch.category(),
                    patch.enabled() ? 1 : 0, patch.content(), version, operator, id);
            if (contentChanged) {
                jdbc.update("INSERT INTO script_revisions (script_id, version, content, note, updated_by) VALUES (?,?,?,?,?)",
                        id, version, patch.content(), note, operator);
            }
        });
        unindex(old);
        ScriptRecord rec = map(jdbc.queryForMap("SELECT * FROM scripts WHERE id = ?", id));
        index(rec);
        generation.incrementAndGet();
        return rec;
    }

    private void updateContent(long id, String content, String operator, String note, String builtinHash) {
        tx.executeWithoutResult(st -> {
            Integer v = jdbc.queryForObject("SELECT version FROM scripts WHERE id = ?", Integer.class, id);
            int nv = (v == null ? 0 : v) + 1;
            jdbc.update("UPDATE scripts SET content=?, version=?, builtin_hash=?, updated_by=? WHERE id=?", content, nv, builtinHash, operator, id);
            jdbc.update("INSERT INTO script_revisions (script_id, version, content, note, updated_by) VALUES (?,?,?,?,?)",
                    id, nv, content, note, operator);
        });
    }

    /** 恢复为内置版本。 */
    public synchronized ScriptRecord resetToBuiltin(long id, String operator) {
        ScriptRecord s = byId.get(id);
        ScriptRecord b = s == null ? null : builtinFor(s);
        if (b == null) throw new IllegalArgumentException("该脚本没有内置版本");
        updateContent(id, b.content(), operator, "恢复内置版本", b.builtinHash());
        unindex(s);
        ScriptRecord rec = map(jdbc.queryForMap("SELECT * FROM scripts WHERE id = ?", id));
        index(rec);
        generation.incrementAndGet();
        return rec;
    }

    public synchronized void delete(long id) {
        ScriptRecord s = byId.get(id);
        if (s == null) return;
        jdbc.update("DELETE FROM scripts WHERE id = ?", id);
        unindex(s);
        generation.incrementAndGet();
    }

    public List<Map<String, Object>> revisions(long scriptId) {
        return jdbc.queryForList("SELECT id, version, note, updated_by, created_at, CHAR_LENGTH(content) AS size FROM script_revisions WHERE script_id = ? ORDER BY version DESC", scriptId);
    }

    public String revisionContent(long revisionId) {
        return jdbc.queryForObject("SELECT content FROM script_revisions WHERE id = ?", String.class, revisionId);
    }

    // ---------------- 版本副本 ----------------

    /**
     * 为新客户端版本生成脚本副本：from 不为空时复制该版本的全部脚本（当前内容作为副本的 v1），
     * 为空时导入内置脚本。返回脚本数。
     */
    public synchronized int cloneVersion(String from, String to, String operator) {
        if (count(to) > 0) throw new IllegalStateException("版本 " + to + " 已有脚本，不能重复生成副本");
        int n;
        if (from == null || from.isBlank()) {
            if (builtins.isEmpty()) loadBuiltins();
            n = 0;
            for (ScriptRecord b : builtinsFor(to).values()) {
                insert(b, to, operator, "内置脚本导入");
                n++;
            }
        } else {
            String note = "从版本 " + from + " 复制";
            Integer cnt = tx.execute(st -> {
                int c = jdbc.update("""
                        INSERT INTO scripts (client_version, kind, scope, cls, packet_id, name, title, description, category, enabled, content, version, builtin_hash, updated_by)
                        SELECT ?, kind, scope, cls, packet_id, name, title, description, category, enabled, content, 1, builtin_hash, ?
                        FROM scripts WHERE client_version = ?""", to, operator, from);
                jdbc.update("""
                        INSERT INTO script_revisions (script_id, version, content, note, updated_by)
                        SELECT id, 1, content, ?, ? FROM scripts WHERE client_version = ?""", note, operator, to);
                return c;
            });
            n = cnt == null ? 0 : cnt;
        }
        reloadAll();
        log.info("客户端版本 {} 的脚本副本已生成：{} 个（来源 {}）", to, n, from == null || from.isBlank() ? "内置脚本" : from);
        return n;
    }

    /** 删除某版本的全部脚本（历史版本级联删除）。 */
    public synchronized int deleteVersion(String cv) {
        if (cv.equals(active)) throw new IllegalStateException("不能删除激活版本的脚本");
        int n = jdbc.update("DELETE FROM scripts WHERE client_version = ?", cv);
        reloadAll();
        return n;
    }

    public static String sha(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
