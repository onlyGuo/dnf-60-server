package com.dnfcn.server.mcp;

import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * MCP 管理（仅超级管理员）：令牌的创建 / 列表 / 启停 / 删除，以及接入信息（端点、工具清单、客户端配置示例）。
 * 令牌明文只在创建接口的响应中出现一次。说明见 docs/MCP.md。
 */
@RestController
@RequestMapping("/api/admin/mcp")
@RequireRole(2)
public class McpAdminController {

    private final McpTokenService tokens;
    private final McpToolRegistry tools;
    private final McpResources resources;
    private final McpPrompts prompts;
    private final ServerConfigService serverConfig;
    private final ApiSupport api;

    public McpAdminController(McpTokenService tokens, McpToolRegistry tools, McpResources resources, McpPrompts prompts,
                              ServerConfigService serverConfig, ApiSupport api) {
        this.tokens = tokens;
        this.tools = tools;
        this.resources = resources;
        this.prompts = prompts;
        this.serverConfig = serverConfig;
        this.api = api;
    }

    @GetMapping("/tokens")
    public List<Map<String, Object>> list() {
        return tokens.list();
    }

    public record CreateReq(String name, String permission, Integer expiresDays) {}

    /** 创建令牌。响应中的 token 为明文，只返回这一次。 */
    @PostMapping("/tokens")
    public Map<String, Object> create(@RequestBody CreateReq r, HttpServletRequest req) {
        Map<String, Object> m = tokens.create(r.name(), r.permission(), r.expiresDays(), ApiSupport.require(req));
        api.audit(req, "创建 MCP 令牌", String.valueOf(m.get("name")), "权限=" + m.get("permission")
                + (r.expiresDays() == null ? " 永不过期" : " 有效 " + r.expiresDays() + " 天") + " 前缀=" + m.get("prefix"));
        return m;
    }

    public record UpdateReq(Boolean enabled) {}

    @PutMapping("/tokens/{id}")
    public Map<String, Object> update(@PathVariable long id, @RequestBody UpdateReq r, HttpServletRequest req) {
        if (r.enabled() == null) throw new IllegalArgumentException("缺少 enabled");
        Map<String, Object> m = tokens.setEnabled(id, r.enabled());
        api.audit(req, r.enabled() ? "启用 MCP 令牌" : "停用 MCP 令牌", String.valueOf(m.get("name")), null);
        return m;
    }

    @DeleteMapping("/tokens/{id}")
    public Map<String, Object> delete(@PathVariable long id, HttpServletRequest req) {
        Map<String, Object> old = tokens.delete(id);
        api.audit(req, "删除 MCP 令牌", String.valueOf(old.get("name")), null);
        return Map.of("ok", true);
    }

    /** 接入信息：端点、协议版本、工具 / 资源 / 提示词清单、Agent Skill 下载地址、客户端配置示例。 */
    @GetMapping("/info")
    public Map<String, Object> info() {
        String endpoint = serverConfig.webUrl() + "/mcp";
        List<Map<String, Object>> toolList = new ArrayList<>();
        for (McpTool t : tools.all()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", t.name());
            m.put("title", t.title());
            m.put("description", t.description());
            m.put("readOnly", t.readOnly());
            m.put("destructive", !t.readOnly() && t.destructive());
            toolList.add(m);
        }
        Map<String, Object> examples = new LinkedHashMap<>();
        examples.put("claudeCode", "claude mcp add --transport http dnf60 " + endpoint + " --header \"Authorization: Bearer <token>\"");
        examples.put("cursor", """
                {
                  "mcpServers": {
                    "dnf60": {
                      "url": "%s",
                      "headers": { "Authorization": "Bearer <token>" }
                    }
                  }
                }""".formatted(endpoint));
        examples.put("generic", """
                {
                  "mcpServers": {
                    "dnf60": {
                      "type": "http",
                      "url": "%s",
                      "headers": { "Authorization": "Bearer <token>" }
                    }
                  }
                }""".formatted(endpoint));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("endpoint", endpoint);
        m.put("protocolVersion", McpController.LATEST_VERSION);
        m.put("supportedProtocolVersions", McpController.SUPPORTED_VERSIONS);
        m.put("serverName", McpController.SERVER_NAME);
        m.put("serverVersion", McpController.serverVersion());
        m.put("transport", "streamable-http");
        m.put("tools", toolList);
        m.put("resources", resources.list());
        m.put("resourceTemplates", resources.templates());
        m.put("prompts", prompts.list());
        m.put("skillDownload", "/download/agent-skill.zip");
        m.put("clientConfigExamples", examples);
        return m;
    }
}
