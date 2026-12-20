package com.dnfcn.server.data;

import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Value;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 键值扩展存储（值为 JSON 文本）。脚本新增的任何进展（成就、活动计数、隐藏副本解锁……）
 * 不需要改表结构，直接 {@code ch.kv.set('achievement', {...})} 即可持久化。
 */
@com.dnfcn.server.script.ScriptExposed
public final class KvStore {

    private final String table;
    private final String parentColumn;
    private final long parentId;
    private final Map<String, String> values = new LinkedHashMap<>();
    private final Set<String> dirty = new LinkedHashSet<>();
    private final Set<String> removed = new LinkedHashSet<>();

    public KvStore(String table, String parentColumn, long parentId) {
        this.table = table;
        this.parentColumn = parentColumn;
        this.parentId = parentId;
    }

    void load(String k, String v) { values.put(k, v); }

    public String table() { return table; }
    public String parentColumn() { return parentColumn; }
    public long parentId() { return parentId; }

    // ---------------- 脚本 API ----------------

    /** 读取并解析 JSON 值；不存在时返回 def。 */
    public Value get(String key, Value def) {
        String raw = values.get(key);
        if (raw == null) return def;
        Value json = Context.getCurrent().getBindings("js").getMember("JSON");
        return json.invokeMember("parse", raw);
    }

    /** 写入任意可 JSON 序列化的值。 */
    public void set(String key, Value value) {
        if (key == null || key.isEmpty() || key.length() > 64) throw new IllegalArgumentException("kv 键长度必须为 1..64");
        Value json = Context.getCurrent().getBindings("js").getMember("JSON");
        String raw = json.invokeMember("stringify", value).asString();
        setRaw(key, raw);
    }

    public boolean has(String key) { return values.containsKey(key); }

    public void remove(String key) {
        if (values.remove(key) != null) {
            dirty.remove(key);
            removed.add(key);
        }
    }

    public List<String> keys() { return new ArrayList<>(values.keySet()); }

    // ---------------- Java API ----------------

    public String getRaw(String key) { return values.get(key); }

    public void setRaw(String key, String raw) {
        if (!raw.equals(values.get(key))) {
            values.put(key, raw);
            dirty.add(key);
            removed.remove(key);
        }
    }

    public Map<String, String> snapshot() { return new LinkedHashMap<>(values); }

    boolean isDirty() { return !dirty.isEmpty() || !removed.isEmpty(); }
    Set<String> dirtyKeys() { return dirty; }
    Set<String> removedKeys() { return removed; }

    void markClean() {
        dirty.clear();
        removed.clear();
    }
}
