package com.dnfcn.server.data;

import org.graalvm.polyglot.Value;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 脚本值（polyglot Value）与普通 Java 值之间的转换。
 * 脚本对象跨线程/跨上下文保存前必须先转成 Java 值。
 */
public final class JsValues {

    private JsValues() {}

    public static Object toJava(Value v) {
        if (v == null || v.isNull()) return null;
        if (v.isBoolean()) return v.asBoolean();
        if (v.isNumber()) {
            if (v.fitsInLong()) return v.asLong();
            return v.asDouble();
        }
        if (v.isString()) return v.asString();
        if (v.isHostObject()) return v.asHostObject();
        if (v.isProxyObject()) return v.asProxyObject();
        if (v.hasBufferElements()) {
            long n = v.getBufferSize();
            byte[] b = new byte[(int) n];
            for (int i = 0; i < n; i++) b[i] = v.readBufferByte(i);
            return b;
        }
        if (v.hasArrayElements()) {
            // Uint8Array 等类型化数组 → byte[]
            String cls = v.getMetaObject() == null ? "" : v.getMetaObject().getMetaSimpleName();
            if ("Uint8Array".equals(cls) || "Int8Array".equals(cls)) {
                byte[] b = new byte[(int) v.getArraySize()];
                for (int i = 0; i < b.length; i++) b[i] = (byte) v.getArrayElement(i).asInt();
                return b;
            }
            List<Object> list = new ArrayList<>((int) v.getArraySize());
            for (long i = 0; i < v.getArraySize(); i++) list.add(toJava(v.getArrayElement(i)));
            return list;
        }
        if (v.isDate() && v.isTime()) {
            return v.asInstant().toEpochMilli();
        }
        if (v.hasMembers()) {
            Map<String, Object> m = new LinkedHashMap<>();
            for (String k : v.getMemberKeys()) {
                Value mv = v.getMember(k);
                if (mv != null && mv.canExecute()) continue;
                m.put(k, toJava(mv));
            }
            return m;
        }
        return v.toString();
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> toMap(Value v) {
        Object o = toJava(v);
        if (o instanceof Map<?, ?> m) return (Map<String, Object>) m;
        throw new IllegalArgumentException("需要一个对象参数，实际为: " + v);
    }
}
