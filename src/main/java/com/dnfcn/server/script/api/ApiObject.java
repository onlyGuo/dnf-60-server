package com.dnfcn.server.script.api;

import com.dnfcn.server.data.JsValues;
import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyExecutable;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * 注入到 JS 的 API 对象基类：用 {@link #prop} 注册只读/可写属性，用 {@link #fn} 注册方法。
 * 脚本里可以像普通 JS 对象一样使用：{@code s.ch.gold}、{@code s.reply(4, w)}。
 */
public abstract class ApiObject implements ProxyObject {

    private final Map<String, Supplier<Object>> getters = new LinkedHashMap<>();
    private final Map<String, Consumer<Value>> setters = new LinkedHashMap<>();
    private final Map<String, ProxyExecutable> functions = new LinkedHashMap<>();

    protected void prop(String name, Supplier<Object> getter) {
        getters.put(name, getter);
    }

    protected void prop(String name, Supplier<Object> getter, Consumer<Value> setter) {
        getters.put(name, getter);
        setters.put(name, setter);
    }

    protected void fn(String name, Function<Value[], Object> body) {
        functions.put(name, body::apply);
    }

    @Override
    public Object getMember(String key) {
        Supplier<Object> g = getters.get(key);
        if (g != null) return g.get();
        return functions.get(key);
    }

    @Override
    public Object getMemberKeys() {
        ArrayList<Object> keys = new ArrayList<>(getters.keySet());
        keys.addAll(functions.keySet());
        return ProxyArray.fromList(keys);
    }

    @Override
    public boolean hasMember(String key) {
        return getters.containsKey(key) || functions.containsKey(key);
    }

    @Override
    public void putMember(String key, Value value) {
        Consumer<Value> s = setters.get(key);
        if (s == null) throw new UnsupportedOperationException("属性只读: " + key);
        s.accept(value);
    }

    // ---------------- 参数工具 ----------------

    protected static Value arg(Value[] a, int i) {
        return i < a.length ? a[i] : null;
    }

    protected static boolean has(Value[] a, int i) {
        return i < a.length && a[i] != null && !a[i].isNull();
    }

    protected static long num(Value[] a, int i, long def) {
        if (!has(a, i)) return def;
        Value v = a[i];
        if (v.isNumber()) return v.fitsInLong() ? v.asLong() : (long) v.asDouble();
        if (v.isBoolean()) return v.asBoolean() ? 1 : 0;
        if (v.isString()) return Long.parseLong(v.asString().trim());
        if (v.isHostObject() && v.asHostObject() instanceof Number n) return n.longValue();
        throw new IllegalArgumentException("第 " + (i + 1) + " 个参数需要数字，实际为: " + v);
    }

    protected static long num(Value[] a, int i) {
        if (!has(a, i)) throw new IllegalArgumentException("缺少第 " + (i + 1) + " 个参数（数字）");
        return num(a, i, 0);
    }

    protected static double dbl(Value[] a, int i, double def) {
        if (!has(a, i)) return def;
        return a[i].asDouble();
    }

    protected static String str(Value[] a, int i, String def) {
        if (!has(a, i)) return def;
        Value v = a[i];
        return v.isString() ? v.asString() : v.toString();
    }

    protected static String str(Value[] a, int i) {
        if (!has(a, i)) throw new IllegalArgumentException("缺少第 " + (i + 1) + " 个参数（字符串）");
        return str(a, i, null);
    }

    protected static boolean bool(Value[] a, int i, boolean def) {
        if (!has(a, i)) return def;
        Value v = a[i];
        return v.isBoolean() ? v.asBoolean() : v.isNumber() ? v.asDouble() != 0 : Boolean.parseBoolean(v.toString());
    }

    protected static byte[] bytes(Value[] a, int i) {
        if (!has(a, i)) return new byte[0];
        return PacketWriter.toBytes(JsValues.toJava(a[i]));
    }

    protected static Object java(Value[] a, int i) {
        return has(a, i) ? JsValues.toJava(a[i]) : null;
    }

    protected static Object[] javaArgs(Value[] a, int from) {
        Object[] out = new Object[Math.max(0, a.length - from)];
        for (int i = from; i < a.length; i++) out[i - from] = JsValues.toJava(a[i]);
        return out;
    }
}
