package com.dnfcn.server.data;

import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.time.temporal.TemporalAccessor;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * 一行数据库记录的内存副本，带脏字段跟踪。
 * <p>
 * 脚本里按 camelCase 读写字段（如 {@code ch.posX = 100}），写入即标记为脏，
 * 每个协议处理结束后由会话统一落库，确保游戏内任何进展都不会丢失。
 */
public final class TrackedRow implements ProxyObject {

    private final TableMeta meta;
    private final Map<String, Object> values = new LinkedHashMap<>();
    private final Set<String> dirty = new LinkedHashSet<>();
    private boolean isNew;

    public TrackedRow(TableMeta meta, Map<String, Object> loaded, boolean isNew) {
        this.meta = meta;
        this.isNew = isNew;
        for (TableMeta.Column c : meta.columns().values()) {
            Object v = loaded.containsKey(c.name()) ? loaded.get(c.name()) : c.defaultValue();
            values.put(c.name(), v instanceof TemporalAccessor || v == null ? v : TableMeta.coerce(c, v));
        }
        if (isNew) {
            for (String k : loaded.keySet()) if (meta.column(k) != null) dirty.add(k);
        }
    }

    public TableMeta meta() { return meta; }

    public Object get(String name) {
        TableMeta.Column c = meta.resolve(name);
        return c == null ? null : values.get(c.name());
    }

    public long getLong(String name) {
        Object v = get(name);
        return v instanceof Number n ? n.longValue() : 0L;
    }

    public int getInt(String name) { return (int) getLong(name); }

    public String getString(String name) {
        Object v = get(name);
        return v == null ? null : v.toString();
    }

    public byte[] getBytes(String name) {
        Object v = get(name);
        return v instanceof byte[] b ? b : null;
    }

    /** 设置字段并标脏；值与原值相同时不标脏。 */
    public TrackedRow set(String name, Object value) {
        TableMeta.Column c = meta.resolve(name);
        if (c == null) throw new IllegalArgumentException("表 " + meta.table() + " 没有字段: " + name);
        Object nv = TableMeta.coerce(c, value);
        Object old = values.get(c.name());
        if (!java.util.Objects.deepEquals(old, nv)) {
            values.put(c.name(), nv);
            dirty.add(c.name());
        }
        return this;
    }

    public void add(String name, long delta) {
        set(name, getLong(name) + delta);
    }

    public Map<String, Object> values() { return values; }
    public Set<String> dirtyColumns() { return dirty; }
    public boolean isDirty() { return isNew || !dirty.isEmpty(); }
    public boolean isNew() { return isNew; }

    public void markClean() {
        dirty.clear();
        isNew = false;
    }

    /** 转成 camelCase 键的普通 Map（Web 接口输出用）。 */
    public Map<String, Object> toCamelMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : values.entrySet()) {
            Object v = e.getValue();
            if (v instanceof TemporalAccessor) v = v.toString();
            m.put(TableMeta.toCamel(e.getKey()), v);
        }
        return m;
    }

    // ---------------- ProxyObject（脚本访问） ----------------

    @Override
    public Object getMember(String key) {
        TableMeta.Column c = meta.resolve(key);
        if (c == null) return null;
        Object v = values.get(c.name());
        if (v instanceof TemporalAccessor) return v.toString();
        return v;
    }

    @Override
    public Object getMemberKeys() {
        return ProxyArray.fromList(new java.util.ArrayList<>(meta.camelNames()));
    }

    @Override
    public boolean hasMember(String key) {
        return meta.resolve(key) != null;
    }

    @Override
    public void putMember(String key, Value value) {
        set(key, JsValues.toJava(value));
    }

    @Override
    public boolean removeMember(String key) {
        throw new UnsupportedOperationException("不能删除数据库字段: " + key);
    }

    @Override
    public String toString() {
        return meta.table() + toCamelMap();
    }
}
