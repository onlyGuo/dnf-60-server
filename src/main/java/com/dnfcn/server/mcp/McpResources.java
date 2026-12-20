package com.dnfcn.server.mcp;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptRecord;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.web.admin.DashboardController;
import com.dnfcn.server.web.admin.PvfAdminController;
import com.dnfcn.server.web.admin.ScriptAdminController;
import com.dnfcn.server.web.admin.ServerAdminController;
import org.springframework.stereotype.Component;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * MCP 资源（resources/list、resources/templates/list、resources/read）：
 * <ul>
 *   <li>{@code dnf://server/overview}：服务器概况（JSON）</li>
 *   <li>{@code dnf://scripts/dnf-api.d.ts}：协议脚本 API 类型声明（含当前公共库名称）</li>
 *   <li>{@code dnf://docs/<文件名>}：docs 下的各文档</li>
 *   <li>{@code dnf://skill/<路径>}：Agent Skill 文件（SKILL.md 与 references）</li>
 *   <li>模板 {@code dnf://scripts/{id}}（脚本源码）、{@code dnf://pvf/{path}}（PVF 文件文本）</li>
 * </ul>
 * 资源全部只读，readonly 令牌可读。
 */
@Component
public class McpResources {

    public static final String OVERVIEW = "dnf://server/overview";
    public static final String TYPINGS = "dnf://scripts/dnf-api.d.ts";

    private final DashboardController dashboard;
    private final ServerAdminController server;
    private final ScriptAdminController scripts;
    private final ScriptStore store;
    private final PvfAdminController pvfAdmin;
    private final PvfService pvf;
    private final McpContent content;
    private final McpToolRegistry tools;

    public McpResources(DashboardController dashboard, ServerAdminController server, ScriptAdminController scripts, ScriptStore store,
                        PvfAdminController pvfAdmin, PvfService pvf, McpContent content, McpToolRegistry tools) {
        this.dashboard = dashboard;
        this.server = server;
        this.scripts = scripts;
        this.store = store;
        this.pvfAdmin = pvfAdmin;
        this.pvf = pvf;
        this.content = content;
        this.tools = tools;
    }

    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        out.add(res(OVERVIEW, "server-overview", "服务器概况", "服务器名称与对外地址、在线人数、频道运行状态、脚本与 PVF 状态的快照（JSON）", "application/json"));
        out.add(res(TYPINGS, "dnf-api.d.ts", "协议脚本 API 类型声明",
                "JS 协议脚本可用的全部 API（PacketReader/Writer、Session、存档、server/db/pvf/util、PVF 目录）的 TypeScript 声明与中文注释", "text/plain"));
        for (String name : content.docs().keySet()) {
            out.add(res("dnf://docs/" + name, "docs/" + name, "文档 " + name, docTitle(name), "text/markdown"));
        }
        for (String path : content.skillFiles().keySet()) {
            if (!path.endsWith(".md")) continue;
            out.add(res("dnf://skill/" + path, "skill/" + path, "Agent Skill " + path, "dnf60-server-admin 技能文件：" + path, "text/markdown"));
        }
        return out;
    }

    public List<Map<String, Object>> templates() {
        List<Map<String, Object>> out = new ArrayList<>();
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("uriTemplate", "dnf://scripts/{id}");
        a.put("name", "script-source");
        a.put("title", "脚本源码");
        a.put("description", "按脚本 id 读取协议脚本 / 公共库 / 事件脚本源码（id 见 list_scripts）");
        a.put("mimeType", "text/javascript");
        out.add(a);
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("uriTemplate", "dnf://pvf/{path}");
        b.put("name", "pvf-file");
        b.put("title", "PVF 文件");
        b.put("description", "读取 Script.pvf 内文件的文本（路径小写、正斜杠，如 dnf://pvf/character/swordman/swordman.chr）");
        b.put("mimeType", "text/plain");
        out.add(b);
        return out;
    }

    /** resources/read。资源不存在抛 {@link McpException#RESOURCE_NOT_FOUND}。 */
    public Map<String, Object> read(String uri) throws Exception {
        if (uri == null || uri.isBlank()) throw McpException.invalidParams("缺少 uri");
        String text;
        String mime;
        if (OVERVIEW.equals(uri)) {
            text = tools.json().writerWithDefaultPrettyPrinter().writeValueAsString(overview());
            mime = "application/json";
        } else if (TYPINGS.equals(uri)) {
            text = scripts.typings().getBody();
            mime = "text/plain";
        } else if (uri.startsWith("dnf://docs/")) {
            text = content.docs().get(decode(uri.substring("dnf://docs/".length())));
            mime = "text/markdown";
        } else if (uri.startsWith("dnf://skill/")) {
            byte[] b = content.skillFiles().get(decode(uri.substring("dnf://skill/".length())));
            text = b == null ? null : new String(b, StandardCharsets.UTF_8);
            mime = uri.endsWith(".md") ? "text/markdown" : "text/plain";
        } else if (uri.startsWith("dnf://scripts/") && uri.substring("dnf://scripts/".length()).matches("\\d+")) {
            ScriptRecord s = store.byId(Long.parseLong(uri.substring("dnf://scripts/".length())));
            text = s == null ? null : s.content();
            mime = "text/javascript";
        } else if (uri.startsWith("dnf://pvf/")) {
            String path = decode(uri.substring("dnf://pvf/".length()));
            if (!pvf.isLoaded()) throw new McpException(McpException.INTERNAL_ERROR, "Script.pvf 尚未加载");
            Map<String, Object> f;
            try {
                f = pvfAdmin.file(path, false, null);
            } catch (IllegalArgumentException e) {
                f = null;
            }
            if (f != null && Boolean.TRUE.equals(f.get("binary"))) throw McpException.invalidParams("二进制文件不能作为文本资源读取: " + path);
            text = f == null ? null : (String) f.get("content");
            mime = "text/plain";
        } else {
            throw new McpException(McpException.RESOURCE_NOT_FOUND, "资源不存在: " + uri);
        }
        if (text == null) throw new McpException(McpException.RESOURCE_NOT_FOUND, "资源不存在: " + uri);
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("uri", uri);
        c.put("mimeType", mime);
        c.put("text", text);
        return Map.of("contents", List.of(c));
    }

    /** 服务器概况：仪表盘 + 服务器设置 + 频道 + MCP 工具数量。 */
    public Map<String, Object> overview() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("dashboard", dashboard.dashboard());
        m.put("settings", server.settings());
        m.put("channels", server.channels());
        m.put("mcpTools", tools.all().size());
        return m;
    }

    private static Map<String, Object> res(String uri, String name, String title, String desc, String mime) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("uri", uri);
        m.put("name", name);
        m.put("title", title);
        m.put("description", desc);
        m.put("mimeType", mime);
        return m;
    }

    private static String decode(String s) {
        return URLDecoder.decode(s.replace("+", "%2B"), StandardCharsets.UTF_8);
    }

    private static String docTitle(String name) {
        return switch (name) {
            case "MCP.md" -> "MCP 服务说明：协议、鉴权、令牌、客户端配置、工具清单";
            case "SCRIPTS.md" -> "协议脚本与公共库说明：目录、公共库接口、协议清单、存档模型、新增协议方法";
            case "SCRIPTS_ITEMS.md" -> "物品、商店、强化等物品类协议与公共库";
            case "SCRIPTS_DUNGEON.md" -> "副本、战斗、掉落、结算类协议与公共库";
            case "SCRIPTS_SOCIAL.md" -> "组队、交易、公会、拍卖、PVP 等社交类协议与公共库";
            case "PVF_CATALOGS.md" -> "PVF 静态目录（物品、任务、副本、职业、怪物、城镇、规则）";
            case "PVF_EDITING.md" -> "PVF 格式、在线编辑、一键应用与备份恢复";
            case "SERVER_CONFIG.md" -> "服务器设置、DDNS、频道管理与补丁下载";
            default -> "项目文档 " + name;
        };
    }
}
