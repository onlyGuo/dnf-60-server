package com.dnfcn.server.mcp;

import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.WebConfig;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;

/**
 * MCP 工具注册表：收集各 {@link McpToolProvider} 注册的工具，负责权限检查、参数校验、执行、
 * 异常转 isError、结果截断与补写审计日志。
 */
@Component
public class McpToolRegistry {

    private static final Logger log = LoggerFactory.getLogger(McpToolRegistry.class);
    /** 单次工具结果文本上限（字符）。超过时截断并提示用分页/过滤参数。 */
    public static final int MAX_TEXT = 100_000;

    private final Map<String, McpTool> tools = new LinkedHashMap<>();
    private final JsonMapper json;
    private final ApiSupport api;
    private final LogHub logs;

    public McpToolRegistry(List<McpToolProvider> providers, ObjectProvider<JsonMapper> mapper, ApiSupport api, LogHub logs) {
        this.json = mapper.getIfAvailable(() -> JsonMapper.builder().build());
        this.api = api;
        this.logs = logs;
        List<McpToolProvider> sorted = new ArrayList<>(providers);
        sorted.sort(Comparator.comparingInt(McpToolProvider::order));
        for (McpToolProvider p : sorted) p.register(this);
    }

    public McpTool.Builder tool(String name) {
        if (!name.matches("^[a-z][a-z0-9_]{1,63}$")) throw new IllegalArgumentException("工具名需为小写 snake_case: " + name);
        return new McpTool.Builder(this, name);
    }

    void add(McpTool t) {
        if (tools.putIfAbsent(t.name(), t) != null) throw new IllegalStateException("工具重复注册: " + t.name());
    }

    public Collection<McpTool> all() { return tools.values(); }

    public McpTool get(String name) { return tools.get(name); }

    public JsonMapper json() { return json; }

    /** tools/list：readonly 令牌只列出只读工具。 */
    public List<Map<String, Object>> list(McpTokenService.Principal p) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (McpTool t : tools.values()) if (t.readOnly() || p.full()) out.add(t.describe());
        return out;
    }

    // =====================================================================
    // 调用
    // =====================================================================

    /** tools/call。未知工具与参数不合法抛 {@link McpException}（JSON-RPC 错误），业务失败返回 isError 结果。 */
    public Map<String, Object> call(String name, Map<String, Object> arguments, McpTokenService.Principal p, HttpServletRequest req) {
        McpTool t = tools.get(name);
        if (t == null) throw McpException.invalidParams("未知工具: " + name + "（用 tools/list 查看可用工具）");
        if (!t.readOnly() && !p.full()) {
            logs.warn("gm", null, "MCP 令牌 " + p.name() + "（只读）尝试调用写工具 " + name + "，已拒绝");
            return error("权限不足：当前 MCP 令牌是只读权限（readonly），不能调用写工具 " + name + "。请让管理员在控制台创建 full 权限的令牌。");
        }
        Map<String, Object> args = validate(t, arguments);
        req.setAttribute(WebConfig.ATTR_TOKEN, p.asWebToken());
        McpCall call = new McpCall(p, req, name);
        Object result;
        try {
            result = t.handler().call(new McpArgs(args), call);
        } catch (McpException e) {
            throw e;
        } catch (Throwable e) {
            String msg = errorMessage(e);
            if (!t.readOnly()) logs.warn("gm", null, "MCP " + p.operator() + " 调用 " + name + " 失败：" + msg);
            if (isUnexpected(e)) log.warn("MCP 工具 {} 执行异常", name, e);
            return error(msg);
        }
        if (!t.readOnly()) {
            if (!t.selfAudit()) api.audit(req, "MCP " + name, null, compact(args, 2000));
            logs.info("gm", null, "MCP " + p.operator() + " 调用 " + name);
        }
        return success(result);
    }

    private Map<String, Object> success(Object result) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (result instanceof String s) {
            m.put("content", List.of(text(truncate(s))));
            m.put("isError", false);
            return m;
        }
        JsonNode node = json.valueToTree(result);
        String text = json.writeValueAsString(node);
        if (text.length() > MAX_TEXT) {
            ObjectNode sc = json.createObjectNode();
            sc.put("truncated", true);
            sc.put("totalChars", text.length());
            sc.put("hint", truncateHint(text.length()));
            m.put("content", List.of(text(truncate(text))));
            m.put("structuredContent", sc);
        } else {
            m.put("content", List.of(text(text)));
            if (node.isObject()) {
                m.put("structuredContent", node);
            } else {
                ObjectNode sc = json.createObjectNode();
                sc.set("result", node);
                m.put("structuredContent", sc);
            }
        }
        m.put("isError", false);
        return m;
    }

    public static Map<String, Object> error(String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("content", List.of(text(message)));
        m.put("isError", true);
        return m;
    }

    private static Map<String, Object> text(String s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "text");
        m.put("text", s);
        return m;
    }

    private static String truncate(String s) {
        if (s.length() <= MAX_TEXT) return s;
        return s.substring(0, MAX_TEXT) + "\n…" + truncateHint(s.length());
    }

    private static String truncateHint(int total) {
        return "（结果过长已截断：共 " + total + " 字符，只返回前 " + MAX_TEXT + " 字符。请使用分页、过滤或 offset/maxChars 参数缩小范围）";
    }

    private String compact(Map<String, Object> args, int max) {
        try {
            String s = json.writeValueAsString(args);
            return s.length() > max ? s.substring(0, max) + "…" : s;
        } catch (Exception e) {
            return String.valueOf(args);
        }
    }

    /** 业务异常转中文原因（与 ApiSupport 的 REST 错误格式一致）。 */
    static String errorMessage(Throwable e) {
        Throwable t = e;
        while ((t instanceof ExecutionException || t instanceof CompletionException) && t.getCause() != null) t = t.getCause();
        if (t instanceof EmptyResultDataAccessException) return "记录不存在";
        if (t instanceof DataAccessException d) return "数据库错误: " + d.getMostSpecificCause().getMessage();
        if (t instanceof ResponseStatusException r) return String.valueOf(r.getReason());
        if (t instanceof IllegalArgumentException || t instanceof IllegalStateException) return String.valueOf(t.getMessage());
        if (t instanceof TimeoutException) return "执行超时（业务线程繁忙或脚本卡住），请查看 get_logs";
        return "执行失败：" + t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage());
    }

    private static boolean isUnexpected(Throwable e) {
        Throwable t = e;
        while ((t instanceof ExecutionException || t instanceof CompletionException) && t.getCause() != null) t = t.getCause();
        return !(t instanceof IllegalArgumentException || t instanceof IllegalStateException || t instanceof DataAccessException
                || t instanceof ResponseStatusException || t instanceof TimeoutException);
    }

    // =====================================================================
    // 参数校验（按 inputSchema 的子集：type / required / enum / const / minimum / maximum / maxLength）
    // =====================================================================

    @SuppressWarnings("unchecked")
    static Map<String, Object> validate(McpTool t, Map<String, Object> arguments) {
        Map<String, Object> schema = t.inputSchema();
        Map<String, Object> props = (Map<String, Object>) schema.getOrDefault("properties", Map.of());
        List<String> required = (List<String>) schema.getOrDefault("required", List.of());
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> in = arguments == null ? Map.of() : arguments;
        for (Map.Entry<String, Object> e : in.entrySet()) {
            Map<String, Object> def = (Map<String, Object>) props.get(e.getKey());
            if (def == null) {
                throw McpException.invalidParams("工具 " + t.name() + " 没有参数 " + e.getKey() + "，可用参数：" + String.join(", ", props.keySet()));
            }
            if (e.getValue() == null) continue;
            out.put(e.getKey(), check(t.name(), e.getKey(), def, e.getValue()));
        }
        for (String r : required) {
            if (out.get(r) == null) throw McpException.invalidParams("工具 " + t.name() + " 缺少必填参数 " + r);
        }
        return out;
    }

    private static Object check(String tool, String name, Map<String, Object> def, Object v) {
        String type = String.valueOf(def.get("type"));
        String where = "参数 " + name;
        Object val = switch (type) {
            case "string" -> {
                if (v instanceof String s) yield s;
                if (v instanceof Number || v instanceof Boolean) yield String.valueOf(v);
                throw McpException.invalidParams(where + " 应为字符串");
            }
            case "integer" -> {
                if (v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) yield ((Number) v).longValue();
                if (v instanceof java.math.BigInteger b) {
                    if (b.bitLength() > 63) throw McpException.invalidParams(where + " 超出范围");
                    yield b.longValue();
                }
                if (v instanceof Number n && n.doubleValue() == Math.rint(n.doubleValue())) yield n.longValue();
                if (v instanceof String s && s.trim().matches("-?\\d{1,18}")) yield Long.parseLong(s.trim());
                throw McpException.invalidParams(where + " 应为整数");
            }
            case "number" -> {
                if (v instanceof Number n) yield n;
                if (v instanceof String s && s.trim().matches("-?\\d+(\\.\\d+)?")) yield Double.parseDouble(s.trim());
                throw McpException.invalidParams(where + " 应为数字");
            }
            case "boolean" -> {
                if (v instanceof Boolean b) yield b;
                if ("true".equals(v)) yield Boolean.TRUE;
                if ("false".equals(v)) yield Boolean.FALSE;
                throw McpException.invalidParams(where + " 应为 true 或 false");
            }
            case "object" -> {
                if (v instanceof Map<?, ?>) yield v;
                throw McpException.invalidParams(where + " 应为 JSON 对象");
            }
            case "array" -> {
                if (v instanceof List<?>) yield v;
                throw McpException.invalidParams(where + " 应为数组");
            }
            default -> v;
        };
        // 整数统一转成 Integer（在 int 范围内时），控制器里多用 ((Number) x).intValue()
        if (val instanceof Long l && l >= Integer.MIN_VALUE && l <= Integer.MAX_VALUE) val = l.intValue();
        Object en = def.get("enum");
        if (en instanceof List<?> l && !l.contains(val)) {
            Object hit = null;
            for (Object o : l) if (String.valueOf(o).equalsIgnoreCase(String.valueOf(val))) hit = o;
            if (hit == null) throw McpException.invalidParams(where + " 只能是 " + l);
            val = hit;
        }
        if (def.containsKey("const") && !def.get("const").equals(val)) {
            throw McpException.invalidParams(where + " 必须为 " + def.get("const") + (name.equals("confirm") ? "（这是高风险操作，请先向用户确认后再传 confirm=true）" : ""));
        }
        if (val instanceof Number n && !(val instanceof Double)) {
            if (def.get("minimum") instanceof Number min && n.longValue() < min.longValue()) throw McpException.invalidParams(where + " 不能小于 " + min);
            if (def.get("maximum") instanceof Number max && n.longValue() > max.longValue()) throw McpException.invalidParams(where + " 不能大于 " + max);
        }
        if (val instanceof String s && def.get("maxLength") instanceof Number ml && s.length() > ml.intValue()) {
            throw McpException.invalidParams(where + " 长度不能超过 " + ml);
        }
        return val;
    }
}
