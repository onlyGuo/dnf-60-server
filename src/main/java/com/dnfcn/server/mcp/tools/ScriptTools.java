package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.mcp.McpArgs;
import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.script.ScriptRecord;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.web.admin.ScriptAdminController;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * 协议脚本工具：直接调用 {@link ScriptAdminController}（保存即热更新、版本历史、审计）。
 * 新建/修改前先做语法检查，有语法错误时拒绝保存（除非 allowErrors=true），避免把坏脚本热更新到线上。
 */
@Component
public class ScriptTools implements McpToolProvider {

    private final ScriptAdminController scripts;
    private final ScriptStore store;
    private final ScriptRuntime runtime;
    private final JsonMapper json = JsonMapper.builder().build();

    public ScriptTools(ScriptAdminController scripts, ScriptStore store, ScriptRuntime runtime) {
        this.scripts = scripts;
        this.store = store;
        this.runtime = runtime;
    }

    @Override
    public int order() { return 30; }

    @Override
    public void register(McpToolRegistry r) {
        r.tool("list_scripts").title("脚本列表")
                .desc("列出协议脚本（PROTOCOL：scope CHANNEL/BRIDGE/UDP + cls + packetId）、公共库（LIBRARY，require('名称')）与事件脚本（EVENT）。"
                        + "每项含 id、版本、是否内置/已改过、调用次数、错误数、平均耗时、最近错误。用 get_script 读源码。")
                .schema(Schema.obj()
                        .enumStr("kind", "类型过滤", false, "PROTOCOL", "LIBRARY", "EVENT")
                        .enumStr("scope", "协议来源过滤", false, "CHANNEL", "BRIDGE", "UDP")
                        .integer("cls", "协议 cls 过滤（频道上行一般为 1，网关为 0）", false)
                        .integer("packetId", "协议号过滤", false)
                        .str("q", "关键字：匹配名称、中文标题、分类或说明", false)
                        .bool("modifiedOnly", "只看改过内置版本的脚本", false, false)
                        .bool("errorsOnly", "只看有运行错误的脚本", false, false)
                        .bool("withDescription", "是否返回 description（较长）", false, false)
                        .integer("offset", "跳过条数", 0, 100000, 0)
                        .integer("limit", "返回条数", 1, 500, 100))
                .read().handler((a, c) -> {
                    String kind = a.str("kind"), scope = a.str("scope");
                    Integer cls = a.integer("cls"), pid = a.integer("packetId");
                    String q = a.str("q") == null ? null : a.str("q").toLowerCase(Locale.ROOT);
                    boolean mod = a.bool("modifiedOnly", false), err = a.bool("errorsOnly", false), desc = a.bool("withDescription", false);
                    List<Map<String, Object>> out = new ArrayList<>();
                    for (Map<String, Object> m : scripts.list()) {
                        if (kind != null && !kind.equals(m.get("kind"))) continue;
                        if (scope != null && !scope.equals(m.get("scope"))) continue;
                        if (cls != null && !cls.equals(m.get("cls"))) continue;
                        if (pid != null && !pid.equals(m.get("packetId"))) continue;
                        if (mod && !Boolean.TRUE.equals(m.get("modified"))) continue;
                        if (err && !(m.get("errors") instanceof Number n && n.longValue() > 0)) continue;
                        if (q != null && !(ServerTools.contains(m.get("name"), q) || ServerTools.contains(m.get("title"), q)
                                || ServerTools.contains(m.get("category"), q) || ServerTools.contains(m.get("description"), q))) continue;
                        if (!desc) m.remove("description");
                        out.add(m);
                    }
                    return Page.of(out, a.integer("offset", 0), a.integer("limit", 100));
                });

        r.tool("get_script").title("读取脚本")
                .desc("读取脚本源码与元数据。可以用 id，或 kind=LIBRARY/EVENT + name，或 scope + cls + packetId（协议）定位。")
                .schema(locator())
                .read().handler((a, c) -> scripts.get(resolve(a).id()));

        r.tool("get_script_builtin").title("读取内置版本")
                .desc("读取脚本对应的内置（随服务端发布）版本源码，用于和当前版本对比或决定是否 reset_script_to_builtin。")
                .schema(locator())
                .read().handler((a, c) -> scripts.builtin(resolve(a).id()));

        r.tool("validate_script").title("语法检查")
                .desc("只做 JS 语法检查（不执行），返回诊断列表 [{line, column, endLine, endColumn, message}]，空数组表示通过。"
                        + "协议/事件脚本还会提示是否定义了 handle(s, pkt)。保存前务必先检查。")
                .schema(Schema.obj()
                        .str("content", "脚本源码", true)
                        .enumStr("kind", "脚本类型，默认 PROTOCOL", false, "PROTOCOL", "LIBRARY", "EVENT"))
                .read().handler((a, c) -> {
                    List<ScriptRuntime.Diagnostic> d = scripts.validate(new ScriptAdminController.ValidateReq(a.reqStr("content"), a.str("kind")));
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("ok", errors(d).isEmpty());
                    m.put("diagnostics", d);
                    return m;
                });

        Schema save = Schema.obj()
                .enumStr("scope", "协议来源（仅 PROTOCOL）：CHANNEL 频道 / BRIDGE 网关 / UDP", false, "CHANNEL", "BRIDGE", "UDP")
                .integer("cls", "协议 cls（仅 PROTOCOL，频道上行一般为 1）", false, 0, 255)
                .integer("packetId", "协议号 0~65535（仅 PROTOCOL）", false, 0, 65535)
                .str("name", "名称：协议常量名 / 库名（require 用）/ 事件名；字母或下划线开头，字母数字 _ . -，≤64", false, 64)
                .str("title", "中文标题", false, 128)
                .str("description", "说明（用途、请求格式、回包、注意事项）", false)
                .str("category", "分类", false, 64)
                .bool("enabled", "是否启用", false)
                .str("content", "完整源码（协议/事件定义 function handle(s, pkt)；公共库用 module.exports）", false)
                .str("note", "修改备注（写入版本历史与审计日志）", false, 255)
                .bool("allowErrors", "有语法错误时仍然保存（默认 false：拒绝保存）", false, false);

        r.tool("create_script").title("新建脚本")
                .desc("新建协议/公共库/事件脚本，保存即热更新（玩家不掉线）。先自动做语法检查，有错误时拒绝保存。"
                        + "同一 (scope, cls, packetId) 或同名库/事件只能有一个。新协议请参考 get_script_typings 与 docs/SCRIPTS.md。")
                .schema(Schema.obj()
                        .enumStr("kind", "脚本类型", true, "PROTOCOL", "LIBRARY", "EVENT")
                        .raw("scope", prop(save, "scope"), false).raw("cls", prop(save, "cls"), false).raw("packetId", prop(save, "packetId"), false)
                        .raw("name", prop(save, "name"), true).raw("title", prop(save, "title"), false)
                        .raw("description", prop(save, "description"), false).raw("category", prop(save, "category"), false)
                        .raw("enabled", prop(save, "enabled"), false).raw("content", prop(save, "content"), true)
                        .raw("note", prop(save, "note"), false).raw("allowErrors", prop(save, "allowErrors"), false))
                .write().handler((a, c) -> {
                    String kind = a.reqStr("kind");
                    checkSyntax(a.reqStr("content"), kind, a.bool("allowErrors", false));
                    Map<String, Object> m = scripts.create(saveReq(a, kind), c.req());
                    return withDiagnostics(m, a.reqStr("content"), kind);
                });

        r.tool("update_script").title("修改脚本")
                .desc("修改脚本（只传要改的字段，类型不可改），保存即热更新并生成新版本（get_script_revisions 可查历史）。"
                        + "修改 content 时先自动做语法检查，有错误时拒绝保存。建议先 get_script 读取当前版本再整体替换 content。")
                .schema(save.integer("id", "脚本 id", true))
                .write().handler((a, c) -> {
                    long id = a.reqLong("id");
                    ScriptRecord old = store.byId(id);
                    if (old == null) throw new IllegalArgumentException("脚本不存在: " + id);
                    if (a.has("content")) checkSyntax(a.reqStr("content"), old.kind(), a.bool("allowErrors", false));
                    Map<String, Object> m = scripts.update(id, saveReq(a, null), c.req());
                    return a.has("content") ? withDiagnostics(m, a.reqStr("content"), old.kind()) : m;
                });

        r.tool("delete_script").title("删除脚本")
                .desc("删除脚本（版本历史一并删除）。删除协议脚本后该协议变为「未实现」；删除公共库会让 require 它的脚本报错。"
                        + "内置脚本被删后会在服务端下次启动时重新导入。只想停用请用 update_script enabled=false。")
                .schema(Schema.obj().integer("id", "脚本 id", true))
                .destructive().handler((a, c) -> scripts.delete(a.reqLong("id"), c.req()));

        r.tool("get_script_revisions").title("脚本版本历史")
                .desc("脚本的历史版本列表（版本号、修改人、时间、备注、修订 id）。用 get_script_revision 读取某个版本源码。")
                .schema(Schema.obj().integer("id", "脚本 id", true))
                .read().handler((a, c) -> Page.wrap(scripts.revisions(a.reqLong("id"))));

        r.tool("get_script_revision").title("读取历史版本")
                .desc("按修订 id 读取历史版本源码（回滚时把它作为 content 传给 update_script）。")
                .schema(Schema.obj().integer("revisionId", "修订 id（来自 get_script_revisions）", true))
                .read().handler((a, c) -> scripts.revision(a.reqLong("revisionId")));

        r.tool("reset_script_to_builtin").title("恢复内置版本")
                .desc("把脚本内容恢复为内置版本（生成新版本，可从历史找回当前内容），立即热更新。")
                .schema(Schema.obj().integer("id", "脚本 id", true))
                .write().handler((a, c) -> scripts.reset(a.reqLong("id"), c.req()));

        r.tool("reload_scripts").title("重新加载全部脚本")
                .desc("从数据库重新加载全部脚本并让代次 +1（各业务线程下次执行时丢弃已编译的处理函数与公共库缓存）。直接改了 scripts 表之后使用。")
                .write().idempotent().handler((a, c) -> scripts.reload(c.req()));

        r.tool("eval_js").title("执行 JS 代码")
                .desc("在服务端执行一段 JS（可访问 server/db/pvf/util/require/log，返回最后一个表达式的值的字符串形式）。"
                        + "传 sessionId 时在该会话的业务线程执行，变量 s 为该会话（s.ch 改动执行后自动落库）；否则在 0 号线程执行且 s 为 null。"
                        + "超时 5 秒（dnf.script.timeout-ms）。能做任何事，请只用于查询与调试，修改存档优先用专用工具。")
                .schema(Schema.obj()
                        .str("code", "JS 代码，如 server.sessions().length 或 require('proto').C2S", true)
                        .integer("sessionId", "在指定会话线程执行（来自 list_sessions）", false))
                .destructive().handler((a, c) -> scripts.eval(new ScriptAdminController.EvalReq(a.reqStr("code"), a.lng("sessionId")), c.req()));

        r.tool("get_script_typings").title("脚本 API 类型声明")
                .desc("返回协议脚本 API 的 TypeScript 类型声明 dnf-api.d.ts（中文注释：PacketReader/PacketWriter、Session s、存档 s.ch/s.account、"
                        + "server/db/pvf/util/log、PVF 静态目录类型，以及当前全部公共库名称）。编写脚本前先读它。也可通过资源 dnf://scripts/dnf-api.d.ts 读取。")
                .read().handler((a, c) -> scripts.typings().getBody());

        r.tool("get_unhandled_packets").title("未实现协议统计")
                .desc("读取事件脚本 packet.unhandled 统计的未实现协议（按 来源:cls:id 去重计数，按次数降序），并标出现在是否已有对应协议脚本。"
                        + "十六进制载荷用 get_logs keyword=未实现协议 查看。")
                .read().handler((a, c) -> unhandled());
    }

    // ------------------------------------------------------------------

    private static Schema locator() {
        return Schema.obj()
                .integer("id", "脚本 id", false)
                .enumStr("kind", "按名称定位时的类型", false, "PROTOCOL", "LIBRARY", "EVENT")
                .str("name", "库名或事件名（配合 kind=LIBRARY/EVENT）", false)
                .enumStr("scope", "协议来源（配合 cls + packetId）", false, "CHANNEL", "BRIDGE", "UDP")
                .integer("cls", "协议 cls", false)
                .integer("packetId", "协议号", false);
    }

    private ScriptRecord resolve(McpArgs a) {
        ScriptRecord s = null;
        if (a.has("id")) {
            s = store.byId(a.reqLong("id"));
        } else if (a.has("packetId")) {
            s = store.protocol(a.str("scope", "CHANNEL"), a.integer("cls", 1), a.reqInt("packetId"));
        } else if (a.has("name")) {
            String kind = a.str("kind", "LIBRARY");
            s = ScriptRecord.EVENT.equals(kind) ? store.event(a.reqStr("name")) : store.library(a.reqStr("name"));
            if (s == null && ScriptRecord.PROTOCOL.equals(kind)) {
                for (ScriptRecord x : store.all()) if (x.kind().equals(kind) && x.name().equalsIgnoreCase(a.reqStr("name"))) s = x;
            }
        } else {
            throw new IllegalArgumentException("请提供 id，或 kind + name，或 scope + cls + packetId");
        }
        if (s == null) throw new IllegalArgumentException("脚本不存在");
        return s;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> prop(Schema s, String name) {
        return (Map<String, Object>) ((Map<String, Object>) s.build().get("properties")).get(name);
    }

    private static ScriptAdminController.SaveReq saveReq(McpArgs a, String kind) {
        return new ScriptAdminController.SaveReq(kind, a.str("scope"), a.integer("cls"), a.integer("packetId"), a.str("name"), a.str("title"),
                a.str("description"), a.str("category"), a.bool("enabled"), a.str("content"), a.str("note"));
    }

    /** 真正的语法错误（去掉「需要定义 handle」这类提示）。 */
    private static List<ScriptRuntime.Diagnostic> errors(List<ScriptRuntime.Diagnostic> d) {
        return d.stream().filter(x -> !x.message().startsWith("提示")).toList();
    }

    /** 有语法错误且不允许保存时抛出异常（转成 isError 结果）。 */
    private void checkSyntax(String content, String kind, boolean allowErrors) {
        List<ScriptRuntime.Diagnostic> d = runtime.validate(content, kind.toUpperCase(Locale.ROOT));
        if (allowErrors || errors(d).isEmpty()) return;
        StringBuilder sb = new StringBuilder("语法检查未通过，未保存：");
        for (ScriptRuntime.Diagnostic x : errors(d)) sb.append("\n第 ").append(x.line()).append(" 行第 ").append(x.column()).append(" 列：").append(x.message());
        throw new IllegalArgumentException(sb.toString());
    }

    private Map<String, Object> withDiagnostics(Map<String, Object> m, String content, String kind) {
        Map<String, Object> out = new LinkedHashMap<>(m);
        out.remove("content");
        out.put("diagnostics", runtime.validate(content, kind.toUpperCase(Locale.ROOT)));
        out.put("hint", "已保存并热更新。请用 get_logs category=script level=ERROR 检查运行错误。");
        return out;
    }

    private Map<String, Object> unhandled() throws Exception {
        String res = runtime.evalSnippet("server.sharedGet('unhandled.stats', {})", null).get(10, TimeUnit.SECONDS);
        if (res == null || res.startsWith("错误")) throw new IllegalStateException("读取统计失败：" + res);
        JsonNode node = json.readTree(res);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map.Entry<String, JsonNode> e : node.properties()) {
            String[] p = e.getKey().split(":");
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", e.getKey());
            m.put("scope", p.length > 0 ? p[0] : null);
            Integer cls = p.length > 1 && p[1].matches("\\d+") ? Integer.valueOf(p[1]) : null;
            Integer id = p.length > 2 && p[2].matches("\\d+") ? Integer.valueOf(p[2]) : null;
            m.put("cls", cls);
            m.put("packetId", id);
            m.put("count", e.getValue().asLong());
            ScriptRecord s = cls == null || id == null ? null : store.protocol(p[0], cls, id);
            m.put("scriptId", s == null ? null : s.id());
            m.put("implementedNow", s != null && s.enabled());
            items.add(m);
        }
        items.sort(Comparator.comparingLong((Map<String, Object> m) -> ((Number) m.get("count")).longValue()).reversed());
        return Page.wrap(items);
    }
}
