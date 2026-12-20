package com.dnfcn.server.mcp;

import jakarta.servlet.http.HttpServletRequest;

/**
 * 一次工具调用的上下文。
 * <p>
 * {@link #req()} 是本次 POST /mcp 的请求对象，已把 MCP 令牌对应的身份（用户名 mcp:名称）放进
 * {@code WebConfig.ATTR_TOKEN} 属性，所以可以直接传给现有控制器方法：它们的 {@code ApiSupport.audit(req, ...)}
 * 与 {@code ApiSupport.require(req)} 会把操作人记为 mcp:名称、IP 记为调用方 IP。
 */
public record McpCall(McpTokenService.Principal principal, HttpServletRequest req, String toolName) {

    public String operator() { return principal.operator(); }
}
