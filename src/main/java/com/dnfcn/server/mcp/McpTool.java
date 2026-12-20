package com.dnfcn.server.mcp;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 一个 MCP 工具的定义。
 *
 * @param readOnly    只读（readonly 令牌只能调用这类工具）
 * @param destructive 可能造成破坏或影响在线玩家（删除、踢人、应用 PVF、任意 SQL 等）
 * @param idempotent  重复调用结果相同
 * @param selfAudit   复用的控制器方法已经写审计日志；为 false 的写工具由 MCP 层补写一条
 */
public record McpTool(String name, String title, String description, Map<String, Object> inputSchema,
                      boolean readOnly, boolean destructive, boolean idempotent, boolean selfAudit, Handler handler) {

    /** 工具实现：返回值会序列化为 JSON（structuredContent + 文本）。抛出的业务异常转成 isError 结果。 */
    @FunctionalInterface
    public interface Handler {
        Object call(McpArgs args, McpCall call) throws Exception;
    }

    /** tools/list 中的一项。 */
    public Map<String, Object> describe() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("title", title);
        m.put("description", description);
        m.put("inputSchema", inputSchema);
        Map<String, Object> ann = new LinkedHashMap<>();
        ann.put("title", title);
        ann.put("readOnlyHint", readOnly);
        ann.put("destructiveHint", !readOnly && destructive);
        ann.put("idempotentHint", idempotent);
        ann.put("openWorldHint", false);
        m.put("annotations", ann);
        return m;
    }

    /** 流式构造：{@code r.tool("name").title(..).desc(..).schema(..).write().handler(..)}。 */
    public static final class Builder {
        private final McpToolRegistry registry;
        private final String name;
        private String title;
        private String description = "";
        private Map<String, Object> schema = Schema.none();
        private boolean readOnly = true;
        private boolean destructive;
        private boolean idempotent;
        private boolean selfAudit = true;

        Builder(McpToolRegistry registry, String name) {
            this.registry = registry;
            this.name = name;
            this.title = name;
        }

        public Builder title(String t) { this.title = t; return this; }
        public Builder desc(String d) { this.description = d; return this; }
        public Builder schema(Schema s) { this.schema = s.build(); return this; }

        /** 只读工具（默认）。 */
        public Builder read() { this.readOnly = true; this.idempotent = true; return this; }

        /** 写工具（需要 full 令牌）。 */
        public Builder write() { this.readOnly = false; return this; }

        public Builder destructive() { this.readOnly = false; this.destructive = true; return this; }
        public Builder idempotent() { this.idempotent = true; return this; }

        /** 复用的逻辑本身不写审计日志，由 MCP 层补写。 */
        public Builder mcpAudit() { this.selfAudit = false; return this; }

        public void handler(Handler h) {
            registry.add(new McpTool(name, title, description, schema, readOnly, destructive, readOnly || idempotent, selfAudit, h));
        }
    }
}
