package com.dnfcn.server.mcp;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 工具参数的 JSON Schema 构造器（只生成 tools/list 需要的子集：object + properties + required）。
 * 同一份 schema 也用于 tools/call 时的参数校验，见 {@link McpToolRegistry#validate}。
 */
public final class Schema {

    private final Map<String, Object> props = new LinkedHashMap<>();
    private final List<String> required = new ArrayList<>();

    private Schema() {}

    public static Schema obj() {
        return new Schema();
    }

    /** 没有参数的工具。 */
    public static Map<String, Object> none() {
        return obj().build();
    }

    private Schema prop(String name, Map<String, Object> def, boolean req) {
        props.put(name, def);
        if (req) required.add(name);
        return this;
    }

    private static Map<String, Object> base(String type, String desc) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        if (desc != null) m.put("description", desc);
        return m;
    }

    public Schema str(String name, String desc, boolean req) {
        return prop(name, base("string", desc), req);
    }

    /** 带长度上限的字符串。 */
    public Schema str(String name, String desc, boolean req, int maxLength) {
        Map<String, Object> m = base("string", desc);
        m.put("maxLength", maxLength);
        return prop(name, m, req);
    }

    public Schema enumStr(String name, String desc, boolean req, String... values) {
        Map<String, Object> m = base("string", desc);
        m.put("enum", List.of(values));
        return prop(name, m, req);
    }

    public Schema integer(String name, String desc, boolean req) {
        return prop(name, base("integer", desc), req);
    }

    public Schema integer(String name, String desc, boolean req, long min, long max) {
        Map<String, Object> m = base("integer", desc);
        m.put("minimum", min);
        m.put("maximum", max);
        return prop(name, m, req);
    }

    /** 带默认值的整数（默认值只作说明，由工具自己处理）。 */
    public Schema integer(String name, String desc, long min, long max, long def) {
        Map<String, Object> m = base("integer", desc);
        m.put("minimum", min);
        m.put("maximum", max);
        m.put("default", def);
        return prop(name, m, false);
    }

    public Schema bool(String name, String desc, boolean req) {
        return prop(name, base("boolean", desc), req);
    }

    public Schema bool(String name, String desc, boolean req, boolean def) {
        Map<String, Object> m = base("boolean", desc);
        m.put("default", def);
        return prop(name, m, req);
    }

    /** 必须显式传 true 的确认参数（会踢人、删除等高风险操作）。 */
    public Schema confirm(String what) {
        Map<String, Object> m = base("boolean", "确认执行：必须传 true。" + what + "，调用前请先向用户说明影响并取得同意");
        m.put("const", true);
        return prop("confirm", m, true);
    }

    /** 任意 JSON 对象。 */
    public Schema object(String name, String desc, boolean req) {
        Map<String, Object> m = base("object", desc);
        m.put("additionalProperties", true);
        return prop(name, m, req);
    }

    /** 自定义属性定义。 */
    public Schema raw(String name, Map<String, Object> def, boolean req) {
        return prop(name, def, req);
    }

    public Map<String, Object> build() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "object");
        m.put("properties", props);
        if (!required.isEmpty()) m.put("required", required);
        m.put("additionalProperties", false);
        return m;
    }
}
