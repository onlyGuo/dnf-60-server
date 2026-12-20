package com.dnfcn.server.mcp;

/** JSON-RPC 协议错误（返回 error 对象，而不是 isError 的工具结果）。 */
public class McpException extends RuntimeException {

    public static final int PARSE_ERROR = -32700;
    public static final int INVALID_REQUEST = -32600;
    public static final int METHOD_NOT_FOUND = -32601;
    public static final int INVALID_PARAMS = -32602;
    public static final int INTERNAL_ERROR = -32603;
    /** MCP 约定：资源不存在。 */
    public static final int RESOURCE_NOT_FOUND = -32002;

    private final int code;

    public McpException(int code, String message) {
        super(message);
        this.code = code;
    }

    public int code() { return code; }

    public static McpException invalidParams(String msg) {
        return new McpException(INVALID_PARAMS, msg);
    }
}
