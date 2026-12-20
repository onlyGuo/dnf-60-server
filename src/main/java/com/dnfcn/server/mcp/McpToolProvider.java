package com.dnfcn.server.mcp;

/** 按业务领域分组注册 MCP 工具（服务器状态、账号、角色、脚本、数据库、文件、PVF、门户）。 */
public interface McpToolProvider {

    /** 注册顺序（小在前），决定 tools/list 中的排列。 */
    int order();

    void register(McpToolRegistry r);
}
