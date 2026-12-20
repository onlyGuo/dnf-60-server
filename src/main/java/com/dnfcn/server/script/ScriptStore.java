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

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final DnfProperties props;
    private final Map<Long, ScriptRecord> byId = new ConcurrentHashMap<>();
    private final Map<String, ScriptRecord> protocols = new ConcurrentHashMap<>();
    private final Map<String, ScriptRecord> libraries = new ConcurrentHashMap<>();
    private final Map<String, ScriptRecord> events = new ConcurrentHashMap<>();
    private final AtomicLong generation = new AtomicLong(1);
    private final Map<String, ScriptRecord> builtins = new LinkedHashMap<>();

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

    // ---------------- 启动 ----------------

    /** 读取内置脚本，导入数据库中缺失的，然后加载全部。 */
    public synchronized void init() {
        loadBuiltins();
        if (props.getScript().isSeedOnStartup()) {
            int added = 0, upgraded = 0;
            Map<String, Map<String, Object>> existing = new LinkedHashMap<>();
            for (Map<String, Object> r : jdbc.queryForList("SELECT id, kind, scope, cls, packet_id, name, content, builtin_hash FROM scripts")) {
                existing.put(keyOf((String) r.get("kind"), (String) r.get("scope"), ((Number) r.get("cls")).intValue(),
                        ((Number) r.get("packet_id")).intValue(), (String) r.get("name")), r);
            }
            for (ScriptRecord b : builtins.values()) {
                String k = keyOf(b.kind(), b.scope(), b.cls(), b.packetId(), b.name());
                Map<String, Object> ex = existing.get(k);
                if (ex == null) {
                    try {
                        insert(b, "system", "内置脚本导入");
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
            if (added + upgraded > 0) log.info("内置脚本：新增 {} 个，自动升级 {} 个", added, upgraded);
        }
        reloadAll();
    }

    private void loadBuiltins() {
        builtins.clear();
        try {
            Resource[] res = new PathMatchingResourcePatternResolver().getResources("classpath*:scripts/**/*.js");
            for (Resource r : res) {
                String fn = r.getFilename();
                if (fn == null || fn.startsWith("_")) continue;
                String content;
                try (var in = r.getInputStream()) {
                    content = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                }
                if (content.startsWith("\uFEFF")) content = content.substring(1);
                ScriptRecord rec = parseBuiltin(fn, content);
                if (rec != null) builtins.put(keyOf(rec.kind(), rec.scope(), rec.cls(), rec.packetId(), rec.name()), rec);
            }
        } catch (IOException e) {
            log.error("读取内置脚本失败", e);
        }
        log.info("内置脚本 {} 个", builtins.size());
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
                m.getOrDefault("category", ""), !"false".equals(m.get("enabled")), content, 1, sha(content), "system", 0);
    }

    private static String keyOf(String kind, String scope, int cls, int id, String name) {
        return ScriptRecord.PROTOCOL.equals(kind) ? kind + "|" + scope + "|" + cls + "|" + id : kind + "|" + name;
    }

    public synchronized void reloadAll() {
        byId.clear();
        protocols.clear();
        libraries.clear();
        events.clear();
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM scripts")) index(map(r));
        generation.incrementAndGet();
        log.info("脚本已加载：协议 {} / 库 {} / 事件 {}", protocols.size(), libraries.size(), events.size());
    }

    private ScriptRecord map(Map<String, Object> r) {
        Object ts = r.get("updated_at");
        long updated = ts instanceof Timestamp t ? t.getTime() : ts instanceof java.time.LocalDateTime ldt
                ? ldt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() : 0;
        return new ScriptRecord(((Number) r.get("id")).longValue(), (String) r.get("kind"), (String) r.get("scope"),
                ((Number) r.get("cls")).intValue(), ((Number) r.get("packet_id")).intValue(), (String) r.get("name"),
                (String) r.get("title"), (String) r.get("description"), (String) r.get("category"),
                ((Number) r.get("enabled")).intValue() != 0, (String) r.get("content"), ((Number) r.get("version")).intValue(),
                (String) r.get("builtin_hash"), (String) r.get("updated_by"), updated);
    }

    private void index(ScriptRecord s) {
        byId.put(s.id(), s);
        switch (s.kind()) {
            case ScriptRecord.PROTOCOL -> protocols.put(s.protocolKey(), s);
            case ScriptRecord.LIBRARY -> libraries.put(s.name(), s);
            case ScriptRecord.EVENT -> events.put(s.name(), s);
            default -> log.warn("未知脚本类型 {} id={}", s.kind(), s.id());
        }
    }

    private void unindex(ScriptRecord s) {
        byId.remove(s.id());
        protocols.remove(s.protocolKey(), s);
        libraries.remove(s.name(), s);
        events.remove(s.name(), s);
    }

    // ---------------- 查询 ----------------

    public ScriptRecord protocol(String scope, int cls, int id) { return protocols.get(ScriptRecord.protocolKey(scope, cls, id)); }
    public ScriptRecord library(String name) { return libraries.get(name); }
    public ScriptRecord event(String name) { return events.get(name); }
    public ScriptRecord byId(long id) { return byId.get(id); }

    public List<ScriptRecord> all() {
        List<ScriptRecord> l = new ArrayList<>(byId.values());
        l.sort(Comparator.comparing(ScriptRecord::kind).thenComparing(ScriptRecord::scope)
                .thenComparingInt(ScriptRecord::cls).thenComparingInt(ScriptRecord::packetId).thenComparing(ScriptRecord::name));
        return l;
    }

    public List<String> libraryNames() { return libraries.keySet().stream().sorted().toList(); }

    public ScriptRecord builtinFor(ScriptRecord s) {
        return builtins.get(keyOf(s.kind(), s.scope(), s.cls(), s.packetId(), s.name()));
    }

    // ---------------- 修改 ----------------

    /** 新建脚本，返回新记录。 */
    public synchronized ScriptRecord create(ScriptRecord s, String operator) {
        long id = insert(s, operator, "创建");
        ScriptRecord rec = map(jdbc.queryForMap("SELECT * FROM scripts WHERE id = ?", id));
        index(rec);
        generation.incrementAndGet();
        return rec;
    }

    private long insert(ScriptRecord s, String operator, String note) {
        Long id = tx.execute(st -> {
            jdbc.update("""
                    INSERT INTO scripts (kind, scope, cls, packet_id, name, title, description, category, enabled, content, version, builtin_hash, updated_by)
                    VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)""",
                    s.kind(), s.scope(), s.cls(), s.packetId(), s.name(), s.title(), s.description(), s.category(),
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

    public static String sha(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
