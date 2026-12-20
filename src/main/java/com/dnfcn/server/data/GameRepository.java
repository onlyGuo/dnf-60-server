package com.dnfcn.server.data;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 游戏存档仓储：负责账号/角色聚合的加载与脏数据写回。
 * 所有写回都在单个事务内完成，要么全部成功，要么全部回滚并保留脏标记等待下次重试。
 */
@Repository
public class GameRepository {

    public static final String CHARACTERS = "characters";
    public static final String ITEMS = "character_items";
    public static final String SKILLS = "character_skills";
    public static final String QUESTS = "character_quests";
    public static final String FLAGS = "character_flags";
    public static final String DUNGEONS = "character_dungeons";
    public static final String CHAR_KV = "character_kv";
    public static final String ACCOUNTS = "accounts";
    public static final String ACCOUNT_SETTINGS = "account_settings";
    public static final String ACCOUNT_KV = "account_kv";

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final Map<String, TableMeta> metas = new ConcurrentHashMap<>();

    public GameRepository(JdbcTemplate jdbc, TransactionTemplate tx) {
        this.jdbc = jdbc;
        this.tx = tx;
    }

    public JdbcTemplate jdbc() { return jdbc; }
    public TransactionTemplate tx() { return tx; }

    // ---------------- 元数据 ----------------

    public TableMeta meta(String table) {
        return metas.computeIfAbsent(table, this::loadMeta);
    }

    private TableMeta loadMeta(String table) {
        List<TableMeta.Column> cols = new ArrayList<>();
        List<String> keys = new ArrayList<>();
        jdbc.query("""
                SELECT column_name, data_type, column_default, is_nullable, column_key, extra
                FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?
                ORDER BY ordinal_position""", rs -> {
            String name = rs.getString(1);
            TableMeta.Kind kind = TableMeta.kindOf(rs.getString(2));
            String def = rs.getString(3);
            String extra = rs.getString(6) == null ? "" : rs.getString(6).toLowerCase();
            Object dv = null;
            if (def != null && !extra.contains("default_generated")) {
                try {
                    dv = switch (kind) {
                        case INTEGER -> Long.parseLong(def);
                        case DECIMAL -> Double.parseDouble(def);
                        case STRING -> def;
                        default -> null;
                    };
                } catch (NumberFormatException ignored) {
                    dv = null;
                }
            }
            cols.add(new TableMeta.Column(name, TableMeta.toCamel(name), kind, dv,
                    "YES".equals(rs.getString(4)), extra.contains("auto_increment")));
        }, table);
        if (cols.isEmpty()) throw new IllegalArgumentException("表不存在: " + table);
        jdbc.query("""
                SELECT column_name FROM information_schema.key_column_usage
                WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = 'PRIMARY'
                ORDER BY ordinal_position""", rs -> { keys.add(rs.getString(1)); }, table);
        return new TableMeta(table, cols, keys);
    }

    // ---------------- 账号 ----------------

    public Map<String, Object> findAccountRow(String username) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM accounts WHERE username = ?", username);
        return l.isEmpty() ? null : l.get(0);
    }

    public AccountData loadAccount(long accountId) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM accounts WHERE id = ?", accountId);
        if (l.isEmpty()) return null;
        TrackedRow row = new TrackedRow(meta(ACCOUNTS), l.get(0), false);
        List<Map<String, Object>> s = jdbc.queryForList("SELECT * FROM account_settings WHERE account_id = ?", accountId);
        TrackedRow settings = s.isEmpty()
                ? new TrackedRow(meta(ACCOUNT_SETTINGS), Map.of("account_id", accountId), true)
                : new TrackedRow(meta(ACCOUNT_SETTINGS), s.get(0), false);
        if (s.isEmpty()) settings.markClean(); // 未修改时不必插入空行
        KvStore kv = new KvStore(ACCOUNT_KV, "account_id", accountId);
        jdbc.query("SELECT k, v FROM account_kv WHERE account_id = ?", rs -> { kv.load(rs.getString(1), rs.getString(2)); }, accountId);
        return new AccountData(row, settings, kv);
    }

    // ---------------- 角色 ----------------

    /** 账号下未删除的角色（按 display_order, slot, id 排序），仅主表行。 */
    public List<TrackedRow> listCharacters(long accountId) {
        TableMeta m = meta(CHARACTERS);
        List<TrackedRow> out = new ArrayList<>();
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT * FROM characters WHERE account_id = ? AND deleted = 0 ORDER BY display_order, slot, id", accountId)) {
            out.add(new TrackedRow(m, r, false));
        }
        return out;
    }

    /** 读取某角色已穿戴/背包物品（列表展示外观用）。 */
    public List<TrackedRow> listItems(long characterId, int space) {
        TableMeta m = meta(ITEMS);
        List<TrackedRow> out = new ArrayList<>();
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT * FROM character_items WHERE character_id = ? AND space = ? ORDER BY slot", characterId, space)) {
            out.add(new TrackedRow(m, r, false));
        }
        return out;
    }

    public boolean characterNameExists(String name) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM characters WHERE name = ?", Integer.class, name);
        return n != null && n > 0;
    }

    /** 新建角色主表行，返回角色 id。values 为 snake_case 或 camelCase 字段。 */
    public long createCharacter(long accountId, Map<String, Object> values) {
        TableMeta m = meta(CHARACTERS);
        Map<String, Object> cols = new LinkedHashMap<>();
        cols.put("account_id", accountId);
        for (Map.Entry<String, Object> e : values.entrySet()) {
            TableMeta.Column c = m.resolve(e.getKey());
            if (c == null || c.autoIncrement() || "account_id".equals(c.name())) continue;
            cols.put(c.name(), TableMeta.coerce(c, e.getValue()));
        }
        StringJoiner names = new StringJoiner(","), marks = new StringJoiner(",");
        for (String k : cols.keySet()) { names.add("`" + k + "`"); marks.add("?"); }
        String sql = "INSERT INTO characters (" + names + ") VALUES (" + marks + ")";
        GeneratedKeyHolder kh = new GeneratedKeyHolder();
        List<Object> args = new ArrayList<>(cols.values());
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS);
            for (int i = 0; i < args.size(); i++) ps.setObject(i + 1, args.get(i));
            return ps;
        }, kh);
        Number key = kh.getKey();
        if (key == null) throw new IllegalStateException("创建角色未返回主键");
        return key.longValue();
    }

    /** 软删除角色（保留数据，名字加后缀释放占用）。 */
    public void softDeleteCharacter(long characterId) {
        jdbc.update("UPDATE characters SET deleted = 1, deleted_at = NOW(), name = CONCAT(LEFT(name, 20), '#', id) WHERE id = ?", characterId);
    }

    public CharacterData loadCharacter(long characterId) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM characters WHERE id = ?", characterId);
        if (l.isEmpty()) return null;
        TrackedRow row = new TrackedRow(meta(CHARACTERS), l.get(0), false);
        RowSet items = loadSet(ITEMS, characterId);
        RowSet skills = loadSet(SKILLS, characterId);
        RowSet quests = loadSet(QUESTS, characterId);
        RowSet dungeons = loadSet(DUNGEONS, characterId);
        FlagSet flags = new FlagSet(meta(FLAGS), characterId);
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM character_flags WHERE character_id = ?", characterId)) flags.load(r);
        KvStore kv = new KvStore(CHAR_KV, "character_id", characterId);
        jdbc.query("SELECT k, v FROM character_kv WHERE character_id = ?", rs -> { kv.load(rs.getString(1), rs.getString(2)); }, characterId);
        return new CharacterData(row, items, skills, quests, flags, dungeons, kv);
    }

    private RowSet loadSet(String table, long characterId) {
        RowSet set = new RowSet(meta(table), "character_id", characterId);
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM " + table + " WHERE character_id = ?", characterId)) set.load(r);
        return set;
    }

    // ---------------- 写回 ----------------

    /** 写回角色全部脏数据，返回写入的语句数。 */
    public int flush(CharacterData ch) {
        if (ch == null || !ch.isDirty()) return 0;
        Integer n = tx.execute(st -> {
            int c = 0;
            c += flushRow(ch.row());
            c += flushSet(ch.items());
            c += flushSet(ch.skills());
            c += flushSet(ch.quests());
            c += flushSet(ch.dungeons());
            c += flushFlags(ch.flags());
            c += flushKv(ch.kv());
            return c;
        });
        ch.row().markClean();
        ch.items().markClean();
        ch.skills().markClean();
        ch.quests().markClean();
        ch.dungeons().markClean();
        ch.flags().rows().markClean();
        ch.kv().markClean();
        return n == null ? 0 : n;
    }

    public int flush(AccountData acc) {
        if (acc == null || !acc.isDirty()) return 0;
        Integer n = tx.execute(st -> flushRow(acc.row()) + upsertRow(acc.settings()) + flushKv(acc.kv()));
        acc.row().markClean();
        acc.settings().markClean();
        acc.kv().markClean();
        return n == null ? 0 : n;
    }

    /** UPDATE 主表脏字段（按主键）。 */
    private int flushRow(TrackedRow r) {
        if (!r.isDirty() || r.dirtyColumns().isEmpty()) return 0;
        TableMeta m = r.meta();
        StringJoiner set = new StringJoiner(",");
        List<Object> args = new ArrayList<>();
        for (String c : r.dirtyColumns()) {
            if (m.keys().contains(c)) continue;
            set.add("`" + c + "`=?");
            args.add(r.values().get(c));
        }
        if (args.isEmpty()) return 0;
        StringJoiner where = new StringJoiner(" AND ");
        for (String k : m.keys()) { where.add("`" + k + "`=?"); args.add(r.values().get(k)); }
        jdbc.update("UPDATE `" + m.table() + "` SET " + set + " WHERE " + where, args.toArray());
        return 1;
    }

    /** INSERT ... ON DUPLICATE KEY UPDATE。 */
    private int upsertRow(TrackedRow r) {
        if (!r.isDirty()) return 0;
        TableMeta m = r.meta();
        StringJoiner names = new StringJoiner(","), marks = new StringJoiner(","), upd = new StringJoiner(",");
        List<Object> args = new ArrayList<>();
        for (Map.Entry<String, Object> e : r.values().entrySet()) {
            TableMeta.Column c = m.column(e.getKey());
            if (c == null || c.kind() == TableMeta.Kind.DATETIME) continue;
            if (e.getValue() == null && !c.nullable()) continue;
            names.add("`" + e.getKey() + "`");
            marks.add("?");
            args.add(e.getValue());
            if (!m.keys().contains(e.getKey())) upd.add("`" + e.getKey() + "`=VALUES(`" + e.getKey() + "`)");
        }
        String sql = "INSERT INTO `" + m.table() + "` (" + names + ") VALUES (" + marks + ")"
                + (upd.length() > 0 ? " ON DUPLICATE KEY UPDATE " + upd : " ON DUPLICATE KEY UPDATE `" + m.keys().get(0) + "`=`" + m.keys().get(0) + "`");
        jdbc.update(sql, args.toArray());
        return 1;
    }

    private int flushSet(RowSet set) {
        if (!set.isDirty()) return 0;
        int c = 0;
        TableMeta m = set.meta();
        for (List<Long> k : set.removedKeys()) {
            StringJoiner where = new StringJoiner(" AND ");
            List<Object> args = new ArrayList<>();
            where.add("`" + set.parentColumn() + "`=?");
            args.add(set.parentId());
            for (int i = 0; i < set.keyColumns().size(); i++) {
                where.add("`" + set.keyColumns().get(i) + "`=?");
                args.add(k.get(i));
            }
            jdbc.update("DELETE FROM `" + m.table() + "` WHERE " + where, args.toArray());
            c++;
        }
        for (TrackedRow r : set.dirtyRows()) c += upsertRow(r);
        return c;
    }

    private int flushFlags(FlagSet flags) {
        FlagSet.RowsView v = flags.rows();
        if (!v.isDirty()) return 0;
        int c = 0;
        for (TrackedRow r : v.removed()) {
            jdbc.update("DELETE FROM character_flags WHERE character_id=? AND kind=? AND flag_id=?",
                    r.getLong("character_id"), r.getString("kind"), r.getLong("flag_id"));
            c++;
        }
        for (TrackedRow r : v.dirty()) c += upsertRow(r);
        return c;
    }

    private int flushKv(KvStore kv) {
        if (!kv.isDirty()) return 0;
        int c = 0;
        for (String k : kv.removedKeys()) {
            jdbc.update("DELETE FROM `" + kv.table() + "` WHERE `" + kv.parentColumn() + "`=? AND k=?", kv.parentId(), k);
            c++;
        }
        for (String k : kv.dirtyKeys()) {
            jdbc.update("INSERT INTO `" + kv.table() + "` (`" + kv.parentColumn() + "`, k, v) VALUES (?,?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)",
                    kv.parentId(), k, kv.getRaw(k));
            c++;
        }
        return c;
    }

    // ---------------- 服务端 kv ----------------

    public String serverKv(String key) {
        List<String> l = jdbc.queryForList("SELECT v FROM server_kv WHERE k = ?", String.class, key);
        return l.isEmpty() ? null : l.get(0);
    }

    public void serverKv(String key, String value) {
        if (value == null) jdbc.update("DELETE FROM server_kv WHERE k = ?", key);
        else jdbc.update("INSERT INTO server_kv (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", key, value);
    }

    public Map<String, Object> characterSummary(long id) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM characters WHERE id = ?", id);
        return l.isEmpty() ? new HashMap<>() : l.get(0);
    }
}
