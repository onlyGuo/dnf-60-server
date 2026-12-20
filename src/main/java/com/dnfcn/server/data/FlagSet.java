package com.dnfcn.server.data;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 角色标志位（character_flags）。kind 为字符串分类，例如：
 * <ul>
 *   <li>{@code tutorial}：新手引导完成标记</li>
 *   <li>{@code dungeon_open}：任务解锁的隐藏副本</li>
 *   <li>{@code title}、{@code event} …：脚本自定义</li>
 * </ul>
 * 底层是 RowSet（键 [kind, flagId]），kind 列为字符串，所以单独封装。
 */
@com.dnfcn.server.script.ScriptExposed
public final class FlagSet {

    private final TableMeta meta;
    private final long characterId;
    private final Map<String, Map<Long, TrackedRow>> byKind = new java.util.LinkedHashMap<>();
    private final RowsView rows = new RowsView();
    private final List<TrackedRow> removedRows = new ArrayList<>();

    public FlagSet(TableMeta meta, long characterId) {
        this.meta = meta;
        this.characterId = characterId;
    }

    void load(Map<String, Object> dbRow) {
        TrackedRow r = new TrackedRow(meta, dbRow, false);
        byKind.computeIfAbsent(r.getString("kind"), k -> new java.util.TreeMap<>()).put(r.getLong("flag_id"), r);
    }

    /** 是否设置了某标志。 */
    public boolean has(String kind, long flagId) {
        Map<Long, TrackedRow> m = byKind.get(kind);
        return m != null && m.containsKey(flagId);
    }

    /** 标志值（未设置返回 0）。 */
    public long get(String kind, long flagId) {
        Map<Long, TrackedRow> m = byKind.get(kind);
        TrackedRow r = m == null ? null : m.get(flagId);
        return r == null ? 0 : r.getLong("value");
    }

    /** 设置标志（value 默认 1）。 */
    public void set(String kind, long flagId, long value) {
        Map<Long, TrackedRow> m = byKind.computeIfAbsent(kind, k -> new java.util.TreeMap<>());
        TrackedRow r = m.get(flagId);
        if (r == null) {
            r = new TrackedRow(meta, Map.of("character_id", characterId, "kind", kind, "flag_id", flagId, "value", value), true);
            m.put(flagId, r);
        } else {
            r.set("value", value);
        }
    }

    public void set(String kind, long flagId) { set(kind, flagId, 1); }

    public boolean remove(String kind, long flagId) {
        Map<Long, TrackedRow> m = byKind.get(kind);
        TrackedRow r = m == null ? null : m.remove(flagId);
        if (r == null) return false;
        if (!r.isNew()) removedRows.add(r);
        return true;
    }

    /** 某分类下所有已设置的 flagId（升序）。 */
    public List<Long> list(String kind) {
        Map<Long, TrackedRow> m = byKind.get(kind);
        return m == null ? new ArrayList<>() : new ArrayList<>(m.keySet());
    }

    public List<String> kinds() { return new ArrayList<>(byKind.keySet()); }

    RowsView rows() { return rows; }

    /** 落库视图。 */
    final class RowsView {
        boolean isDirty() {
            if (!removedRows.isEmpty()) return true;
            for (Map<Long, TrackedRow> m : byKind.values()) for (TrackedRow r : m.values()) if (r.isDirty()) return true;
            return false;
        }

        List<TrackedRow> dirty() {
            List<TrackedRow> out = new ArrayList<>();
            for (Map<Long, TrackedRow> m : byKind.values()) for (TrackedRow r : m.values()) if (r.isDirty()) out.add(r);
            return out;
        }

        List<TrackedRow> removed() { return removedRows; }

        void markClean() {
            removedRows.clear();
            for (Map<Long, TrackedRow> m : byKind.values()) for (TrackedRow r : m.values()) r.markClean();
        }
    }
}
