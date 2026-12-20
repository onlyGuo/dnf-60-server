package com.dnfcn.server.data;

import org.graalvm.polyglot.Value;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * 某个角色（或账号）名下一张子表的全部行，例如背包物品、技能、任务。
 * <p>
 * 行以「除父键外的主键列」为键（如物品是 [space, slot]），脚本通过 get/put/remove 读写，
 * 新增/修改/删除都会被记录，会话 flush 时一次性写回数据库。
 */
@com.dnfcn.server.script.ScriptExposed
public final class RowSet {

    private final TableMeta meta;
    private final String parentColumn;
    private final long parentId;
    private final List<String> keyColumns;
    /** 有序：按键升序，方便脚本遍历背包等。 */
    private final TreeMap<List<Long>, TrackedRow> rows = new TreeMap<>(RowSet::compareKeys);
    private final Set<List<Long>> removed = new LinkedHashSet<>();

    public RowSet(TableMeta meta, String parentColumn, long parentId) {
        this.meta = meta;
        this.parentColumn = parentColumn;
        this.parentId = parentId;
        List<String> ks = new ArrayList<>(meta.keys());
        ks.remove(parentColumn);
        this.keyColumns = List.copyOf(ks);
    }

    private static int compareKeys(List<Long> a, List<Long> b) {
        for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
            int c = Long.compare(a.get(i), b.get(i));
            if (c != 0) return c;
        }
        return Integer.compare(a.size(), b.size());
    }

    public TableMeta meta() { return meta; }
    public List<String> keyColumns() { return keyColumns; }
    public String parentColumn() { return parentColumn; }
    public long parentId() { return parentId; }

    /** 仅供仓储层加载数据时调用。 */
    void load(Map<String, Object> dbRow) {
        TrackedRow r = new TrackedRow(meta, dbRow, false);
        rows.put(keyOf(r), r);
    }

    private List<Long> keyOf(TrackedRow r) {
        List<Long> k = new ArrayList<>(keyColumns.size());
        for (String c : keyColumns) k.add(r.getLong(c));
        return k;
    }

    private List<Long> key(long... keys) {
        if (keys.length != keyColumns.size())
            throw new IllegalArgumentException(meta.table() + " 需要 " + keyColumns.size() + " 个键 " + keyColumns + "，实际 " + keys.length);
        List<Long> k = new ArrayList<>(keys.length);
        for (long x : keys) k.add(x);
        return k;
    }

    // ---------------- 脚本 API ----------------

    /** 按键取一行，不存在返回 null。例：items.get(0, 9)。 */
    public TrackedRow get(long... keys) {
        return rows.get(key(keys));
    }

    public boolean has(long... keys) {
        return rows.containsKey(key(keys));
    }

    /**
     * 新增或修改一行。keys 为主键数组，values 为其余字段（camelCase）。
     * 例：items.put([0, 9], { itemId: 27000, count: 1, durability: 30 })
     */
    public TrackedRow put(long[] keys, Value values) {
        return putMap(keys, values == null || values.isNull() ? Map.of() : JsValues.toMap(values));
    }

    public TrackedRow putMap(long[] keys, Map<String, Object> values) {
        List<Long> k = key(keys);
        TrackedRow r = rows.get(k);
        if (r == null) {
            Map<String, Object> init = new HashMap<>();
            init.put(parentColumn, parentId);
            for (int i = 0; i < keyColumns.size(); i++) init.put(keyColumns.get(i), keys[i]);
            r = new TrackedRow(meta, init, true);
            rows.put(k, r);
            removed.remove(k);
        }
        for (Map.Entry<String, Object> e : values.entrySet()) {
            TableMeta.Column c = meta.resolve(e.getKey());
            if (c == null) throw new IllegalArgumentException("表 " + meta.table() + " 没有字段: " + e.getKey());
            if (c.name().equals(parentColumn) || keyColumns.contains(c.name())) continue;
            r.set(c.name(), e.getValue());
        }
        return r;
    }

    /** 删除一行，返回是否存在。 */
    public boolean remove(long... keys) {
        List<Long> k = key(keys);
        TrackedRow r = rows.remove(k);
        if (r == null) return false;
        if (!r.isNew()) removed.add(k);
        return true;
    }

    /** 移动一行到新键（如物品换格子），目标已有行时互换。 */
    public void move(long[] from, long[] to) {
        TrackedRow a = get(from);
        TrackedRow b = get(to);
        Map<String, Object> av = a == null ? null : payload(a);
        Map<String, Object> bv = b == null ? null : payload(b);
        if (a != null) remove(from);
        if (b != null) remove(to);
        if (av != null) putMap(to, av);
        if (bv != null) putMap(from, bv);
    }

    private Map<String, Object> payload(TrackedRow r) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : r.values().entrySet()) {
            if (e.getKey().equals(parentColumn) || keyColumns.contains(e.getKey())) continue;
            if ("updated_at".equals(e.getKey())) continue;
            m.put(e.getKey(), e.getValue());
        }
        return m;
    }

    /** 全部行（按键升序）。 */
    public List<TrackedRow> list() {
        return new ArrayList<>(rows.values());
    }

    /** 第一个键列等于 first 的全部行，例如 items.where(0) 取背包空间全部物品。 */
    public List<TrackedRow> where(long first) {
        List<TrackedRow> out = new ArrayList<>();
        for (Map.Entry<List<Long>, TrackedRow> e : rows.entrySet()) if (e.getKey().get(0) == first) out.add(e.getValue());
        return out;
    }

    public int size() { return rows.size(); }

    public void clear() {
        for (List<Long> k : new ArrayList<>(rows.keySet())) {
            long[] arr = k.stream().mapToLong(Long::longValue).toArray();
            remove(arr);
        }
    }

    // ---------------- 落库 ----------------

    public boolean isDirty() {
        if (!removed.isEmpty()) return true;
        for (TrackedRow r : rows.values()) if (r.isDirty()) return true;
        return false;
    }

    Set<List<Long>> removedKeys() { return removed; }

    List<TrackedRow> dirtyRows() {
        List<TrackedRow> out = new ArrayList<>();
        for (TrackedRow r : rows.values()) if (r.isDirty()) out.add(r);
        return out;
    }

    void markClean() {
        removed.clear();
        for (TrackedRow r : rows.values()) r.markClean();
    }

    @Override
    public String toString() {
        return meta.table() + "(" + rows.size() + " rows) " + Arrays.toString(keyColumns.toArray());
    }
}
