-- =====================================================================
-- V6：MCP（Model Context Protocol）访问令牌
-- =====================================================================

-- AI Agent 通过 POST /mcp 管理服务器时使用的令牌。明文只在创建时返回一次，库中只保存 SHA-256。
-- 审计日志的操作人记为 mcp:<name>（audit_log.operator 为 VARCHAR(32)，所以 name 最长 28 个字符）。
CREATE TABLE mcp_tokens (
    id            BIGINT       NOT NULL AUTO_INCREMENT,
    name          VARCHAR(28)  NOT NULL COMMENT '令牌名称（唯一，审计日志操作人为 mcp:名称）',
    token_hash    CHAR(64)     NOT NULL COMMENT '令牌明文的 SHA-256（小写十六进制）',
    token_prefix  VARCHAR(16)  NOT NULL COMMENT '明文前缀，仅用于在控制台辨认令牌',
    permission    VARCHAR(8)   NOT NULL DEFAULT 'readonly' COMMENT 'readonly=只能调用只读工具 full=全部工具',
    created_by    VARCHAR(32)  NULL COMMENT '创建人用户名',
    created_by_id BIGINT       NULL COMMENT '创建人账号 id（MCP 调用沿用其账号做「不能修改自己」等校验）',
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_used_at  DATETIME     NULL COMMENT '最后使用时间（约每分钟更新一次）',
    last_used_ip  VARCHAR(64)  NULL COMMENT '最后使用的客户端 IP',
    expires_at    DATETIME     NULL COMMENT '过期时间，NULL 表示永不过期',
    enabled       TINYINT      NOT NULL DEFAULT 1 COMMENT '1=启用 0=停用',
    PRIMARY KEY (id),
    UNIQUE KEY uk_mcp_tokens_name (name),
    UNIQUE KEY uk_mcp_tokens_hash (token_hash)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'MCP 访问令牌';
