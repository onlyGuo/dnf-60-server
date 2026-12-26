package com.dnfcn.server.mcp;

import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.web.ApiSupport;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * MCP 服务端点（Model Context Protocol 2025-06-18，Streamable HTTP 传输，JSON-RPC 2.0）。
 * <ul>
 *   <li>POST /mcp：单个或批量 JSON-RPC 消息；有请求时返回 application/json，只有通知/响应时返回 202。</li>
 *   <li>GET /mcp：不提供服务端推送流，返回 405。</li>
 *   <li>DELETE /mcp：结束会话。</li>
 * </ul>
 * 鉴权：{@code Authorization: Bearer <MCP 令牌>}（控制台「MCP」页创建，表 mcp_tokens），不走 Web 登录令牌拦截器。
 * initialize 时生成 Mcp-Session-Id，之后的请求必须带上；MCP-Protocol-Version 头不受支持时返回 400。
 */
@RestController
public class McpController {

    private static final Logger log = LoggerFactory.getLogger(McpController.class);

    public static final String LATEST_VERSION = "2025-06-18";
    public static final List<String> SUPPORTED_VERSIONS = List.of("2025-06-18", "2025-03-26", "2024-11-05");
    public static final String SERVER_NAME = "dnf60-server";
    public static final String SESSION_HEADER = "Mcp-Session-Id";
    public static final String VERSION_HEADER = "MCP-Protocol-Version";

    static final String INSTRUCTIONS = """
            这是 DNF 国服 60 版本服务器（Java 服务端）的管理接口。可以：查看服务器状态、在线会话与实时日志；管理服务器设置（对外地址 / DDNS）与频道启停；\
            管理账号（封禁、点券、密码）与角色（存档、发物品、完成任务、邮件、GM 动作）；增删改 JS 协议脚本并热更新；查询与修改 MySQL 数据库；\
            管理客户端更新文件；编辑 Script.pvf 并一键应用；查询 PVF 物品/任务/副本/职业目录；管理门户公告与审计日志。
            安全守则：写操作前先读取当前状态；pvf_apply、pvf_restore_backup、stop/restart/delete_channel 会断开在线玩家，必须先告知用户并取得同意（参数 confirm=true），避开高峰期；\
            db_execute 前先用 db_query 预览影响行；改协议脚本前先 validate_script；每次改动后用 get_logs 与 server_status 核对结果。\
            所有写操作都记入审计日志（操作人 mcp:<令牌名>）。详细说明见资源 dnf://docs/MCP.md 与 dnf://skill/SKILL.md。""";

    private final McpTokenService tokens;
    private final McpSessions sessions;
    private final McpToolRegistry tools;
    private final McpResources resources;
    private final McpPrompts prompts;
    private final ServerConfigService serverConfig;
    private final JsonMapper json;

    public McpController(McpTokenService tokens, McpSessions sessions, McpToolRegistry tools, McpResources resources, McpPrompts prompts,
                         ServerConfigService serverConfig) {
        this.tokens = tokens;
        this.sessions = sessions;
        this.tools = tools;
        this.resources = resources;
        this.prompts = prompts;
        this.serverConfig = serverConfig;
        this.json = tools.json();
    }

    public static String serverVersion() {
        String v = McpController.class.getPackage().getImplementationVersion();
        return v == null ? "1.1.1" : v;
    }

    // =====================================================================
    // HTTP
    // =====================================================================

    @PostMapping("/mcp")
    public ResponseEntity<String> post(@RequestBody(required = false) byte[] body, HttpServletRequest req) {
        ResponseEntity<String> denied = precheck(req);
        if (denied != null) return denied;
        McpTokenService.Principal p = tokens.verify(bearer(req), ApiSupport.clientIp(req));
        if (p == null) return unauthorized();

        String pv = req.getHeader(VERSION_HEADER);
        if (pv != null && !pv.isBlank() && !SUPPORTED_VERSIONS.contains(pv.trim())) {
            return rpcError(HttpStatus.BAD_REQUEST, null, McpException.INVALID_REQUEST, "不支持的 MCP-Protocol-Version: " + pv + "，支持 " + SUPPORTED_VERSIONS);
        }

        JsonNode root;
        try {
            root = body == null || body.length == 0 ? null : json.readTree(new String(body, StandardCharsets.UTF_8));
        } catch (JacksonException e) {
            return rpcError(HttpStatus.BAD_REQUEST, null, McpException.PARSE_ERROR, "JSON 解析失败: " + e.getOriginalMessage());
        }
        if (root == null || !(root.isObject() || root.isArray()) || (root.isArray() && root.isEmpty())) {
            return rpcError(HttpStatus.BAD_REQUEST, null, McpException.INVALID_REQUEST, "请求体必须是 JSON-RPC 消息对象或非空数组");
        }

        List<JsonNode> messages = new ArrayList<>();
        if (root.isArray()) root.forEach(messages::add);
        else messages.add(root);
        boolean hasInit = messages.stream().anyMatch(m -> m.isObject() && "initialize".equals(text(m, "method")));

        HttpHeaders headers = new HttpHeaders();
        McpSessions.Session session = null;
        if (hasInit) {
            if (messages.size() > 1) {
                return rpcError(HttpStatus.BAD_REQUEST, null, McpException.INVALID_REQUEST, "initialize 不能放在批量请求中");
            }
        } else {
            String sid = req.getHeader(SESSION_HEADER);
            if (sid == null || sid.isBlank()) {
                return rpcError(HttpStatus.BAD_REQUEST, null, McpException.INVALID_REQUEST, "缺少 Mcp-Session-Id 头，请先调用 initialize");
            }
            session = sessions.get(sid);
            if (session == null || session.tokenId() != p.tokenId()) {
                return rpcError(HttpStatus.NOT_FOUND, null, McpException.INVALID_REQUEST, "会话不存在或已过期，请重新 initialize");
            }
        }

        List<Object> responses = new ArrayList<>();
        for (JsonNode m : messages) {
            Map<String, Object> r = handle(m, p, session, req, headers);
            if (r != null) responses.add(r);
        }
        if (responses.isEmpty()) return ResponseEntity.status(HttpStatus.ACCEPTED).headers(headers).build();
        Object out = root.isArray() ? responses : responses.get(0);
        return ResponseEntity.ok().headers(headers).contentType(MediaType.APPLICATION_JSON).body(json.writeValueAsString(out));
    }

    /** 不提供 GET SSE 流。 */
    @GetMapping("/mcp")
    public ResponseEntity<String> get() {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED).header(HttpHeaders.ALLOW, "POST, DELETE")
                .contentType(MediaType.APPLICATION_JSON).body("{\"error\":\"本服务端不提供 GET SSE 流，请用 POST 发送 JSON-RPC 消息\"}");
    }

    /** 结束会话。 */
    @DeleteMapping("/mcp")
    public ResponseEntity<String> delete(HttpServletRequest req) {
        ResponseEntity<String> denied = precheck(req);
        if (denied != null) return denied;
        McpTokenService.Principal p = tokens.verify(bearer(req), ApiSupport.clientIp(req));
        if (p == null) return unauthorized();
        McpSessions.Session s = sessions.get(req.getHeader(SESSION_HEADER));
        if (s == null || s.tokenId() != p.tokenId()) {
            return rpcError(HttpStatus.NOT_FOUND, null, McpException.INVALID_REQUEST, "会话不存在或已过期");
        }
        sessions.remove(s.id());
        return ResponseEntity.noContent().build();
    }

    // =====================================================================
    // JSON-RPC
    // =====================================================================

    /** 处理一条消息，返回响应对象；通知与客户端的响应返回 null。 */
    @SuppressWarnings("unchecked")
    private Map<String, Object> handle(JsonNode m, McpTokenService.Principal p, McpSessions.Session session, HttpServletRequest req, HttpHeaders headers) {
        if (!m.isObject()) return error(null, McpException.INVALID_REQUEST, "JSON-RPC 消息必须是对象");
        JsonNode idNode = m.get("id");
        boolean hasId = idNode != null && !idNode.isNull();
        Object id = !hasId ? null : idNode.isNumber() ? idNode.numberValue() : idNode.isString() ? idNode.asString() : null;
        String method = text(m, "method");
        if (method == null) return null; // 客户端发来的响应（本服务端不向客户端发请求），忽略
        if (!"2.0".equals(text(m, "jsonrpc"))) return hasId ? error(id, McpException.INVALID_REQUEST, "jsonrpc 必须为 \"2.0\"") : null;
        if (hasId && id == null) return error(null, McpException.INVALID_REQUEST, "id 必须是字符串或数字");
        Map<String, Object> params = m.get("params") != null && m.get("params").isObject()
                ? json.convertValue(m.get("params"), Map.class) : new LinkedHashMap<>();

        if (!hasId) {
            // 通知：initialized / cancelled / progress 等，无需响应
            if ("notifications/initialized".equals(method) && session != null) sessions.markInitialized(session);
            return null;
        }
        try {
            Object result = switch (method) {
                case "initialize" -> initialize(params, p, headers);
                case "ping" -> Map.of();
                case "tools/list" -> Map.of("tools", tools.list(p));
                case "tools/call" -> {
                    Object name = params.get("name");
                    if (!(name instanceof String n) || n.isBlank()) throw McpException.invalidParams("缺少工具名 name");
                    Object args = params.get("arguments");
                    if (args != null && !(args instanceof Map)) throw McpException.invalidParams("arguments 必须是对象");
                    yield tools.call(n, (Map<String, Object>) args, p, req);
                }
                case "resources/list" -> Map.of("resources", resources.list());
                case "resources/templates/list" -> Map.of("resourceTemplates", resources.templates());
                case "resources/read" -> resources.read(params.get("uri") == null ? null : String.valueOf(params.get("uri")));
                case "prompts/list" -> Map.of("prompts", prompts.list());
                case "prompts/get" -> prompts.get(params.get("name") == null ? null : String.valueOf(params.get("name")),
                        params.get("arguments") instanceof Map<?, ?> a ? (Map<String, Object>) a : null);
                default -> throw new McpException(McpException.METHOD_NOT_FOUND, "不支持的方法: " + method);
            };
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("jsonrpc", "2.0");
            r.put("id", id);
            r.put("result", result);
            return r;
        } catch (McpException e) {
            return error(id, e.code(), e.getMessage());
        } catch (Exception e) {
            log.warn("MCP 方法 {} 处理失败", method, e);
            return error(id, McpException.INTERNAL_ERROR, "服务端内部错误: " + McpToolRegistry.errorMessage(e));
        }
    }

    private Map<String, Object> initialize(Map<String, Object> params, McpTokenService.Principal p, HttpHeaders headers) {
        Object requested = params.get("protocolVersion");
        String version = requested instanceof String v && SUPPORTED_VERSIONS.contains(v) ? v : LATEST_VERSION;
        String client = null;
        if (params.get("clientInfo") instanceof Map<?, ?> ci && ci.get("name") != null) client = String.valueOf(ci.get("name"));
        McpSessions.Session s = sessions.create(p.tokenId(), version, client);
        headers.set(SESSION_HEADER, s.id());

        Map<String, Object> caps = new LinkedHashMap<>();
        caps.put("tools", Map.of("listChanged", false));
        caps.put("resources", Map.of());
        caps.put("prompts", Map.of());
        Map<String, Object> info = new LinkedHashMap<>();
        info.put("name", SERVER_NAME);
        info.put("title", "DNF 60 服务器管理（" + safeServerName() + "）");
        info.put("version", serverVersion());
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("protocolVersion", version);
        r.put("capabilities", caps);
        r.put("serverInfo", info);
        r.put("instructions", INSTRUCTIONS + (p.full() ? "" : "\n当前令牌为只读权限（readonly），只能调用只读工具。"));
        return r;
    }

    // =====================================================================
    // 工具方法
    // =====================================================================

    private String safeServerName() {
        try {
            return serverConfig.serverName();
        } catch (Exception e) {
            return "未加载";
        }
    }

    private static String text(JsonNode m, String field) {
        JsonNode n = m.get(field);
        return n != null && n.isString() ? n.asString() : null;
    }

    private static String bearer(HttpServletRequest req) {
        String raw = req.getHeader(HttpHeaders.AUTHORIZATION);
        if (raw == null) return null;
        raw = raw.trim();
        if (raw.regionMatches(true, 0, "Bearer ", 0, 7)) return raw.substring(7).trim();
        return null;
    }

    /**
     * 防 DNS 重绑定：带 Origin 头时只接受本机、或与服务器设置的对外 Web 地址相同的来源（命令行 / IDE 类客户端不带 Origin）。
     */
    private ResponseEntity<String> precheck(HttpServletRequest req) {
        String origin = req.getHeader(HttpHeaders.ORIGIN);
        if (origin == null || origin.isBlank() || "null".equals(origin)) return null;
        String oh;
        try {
            oh = URI.create(origin.trim()).getHost();
        } catch (IllegalArgumentException e) {
            oh = null;
        }
        if (oh != null) {
            String h = oh.toLowerCase(Locale.ROOT).replaceAll("^\\[|]$", "");
            if (h.equals("localhost") || h.equals("127.0.0.1") || h.equals("::1")) return null;
            // 不按请求 Host 放行：DNS 重绑定攻击时 Host 与 Origin 都是攻击者的域名
            try {
                String web = URI.create(serverConfig.webUrl()).getHost();
                if (web != null && web.equalsIgnoreCase(h)) return null;
            } catch (Exception ignored) {
                // 设置未加载或地址非法
            }
        }
        return rpcError(HttpStatus.FORBIDDEN, null, McpException.INVALID_REQUEST, "不允许的 Origin: " + origin);
    }

    private ResponseEntity<String> unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\"dnf60-mcp\", error=\"invalid_token\"")
                .contentType(MediaType.APPLICATION_JSON)
                .body(json.writeValueAsString(error(null, -32001, "MCP 令牌无效、已停用或已过期（请求头 Authorization: Bearer <令牌>，令牌在控制台创建）")));
    }

    private ResponseEntity<String> rpcError(HttpStatus status, Object id, int code, String message) {
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(json.writeValueAsString(error(id, code, message)));
    }

    private static Map<String, Object> error(Object id, int code, String message) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("code", code);
        e.put("message", message);
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("jsonrpc", "2.0");
        r.put("id", id);
        r.put("error", e);
        return r;
    }
}
