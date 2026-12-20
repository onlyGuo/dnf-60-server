package com.dnfcn.server.mcp;

import java.util.LinkedHashMap;
import java.util.Map;

/** tools/call 的 arguments（已按 inputSchema 校验过类型），提供带默认值的取值方法。 */
public final class McpArgs {

    private final Map<String, Object> raw;

    public McpArgs(Map<String, Object> raw) {
        this.raw = raw == null ? Map.of() : raw;
    }

    public Map<String, Object> raw() { return raw; }

    public boolean has(String k) { return raw.get(k) != null; }

    public String str(String k) {
        Object v = raw.get(k);
        return v == null ? null : String.valueOf(v);
    }

    public String str(String k, String def) {
        String v = str(k);
        return v == null ? def : v;
    }

    public String reqStr(String k) {
        String v = str(k);
        if (v == null) throw new IllegalArgumentException("缺少参数 " + k);
        return v;
    }

    public Integer integer(String k) {
        Object v = raw.get(k);
        return v instanceof Number n ? Integer.valueOf(n.intValue()) : null;
    }

    public int integer(String k, int def) {
        Integer v = integer(k);
        return v == null ? def : v;
    }

    public int reqInt(String k) {
        Integer v = integer(k);
        if (v == null) throw new IllegalArgumentException("缺少参数 " + k);
        return v;
    }

    public Long lng(String k) {
        Object v = raw.get(k);
        return v instanceof Number n ? Long.valueOf(n.longValue()) : null;
    }

    public long reqLong(String k) {
        Long v = lng(k);
        if (v == null) throw new IllegalArgumentException("缺少参数 " + k);
        return v;
    }

    public Boolean bool(String k) {
        Object v = raw.get(k);
        return v instanceof Boolean b ? b : null;
    }

    public boolean bool(String k, boolean def) {
        Boolean v = bool(k);
        return v == null ? def : v;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> map(String k) {
        Object v = raw.get(k);
        return v instanceof Map<?, ?> m ? new LinkedHashMap<>((Map<String, Object>) m) : null;
    }

    /** 只取出给定的键（存在且不为 null 的），用于把参数原样转交给控制器的 body。 */
    public Map<String, Object> pick(String... keys) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (String k : keys) if (raw.get(k) != null) m.put(k, raw.get(k));
        return m;
    }
}
