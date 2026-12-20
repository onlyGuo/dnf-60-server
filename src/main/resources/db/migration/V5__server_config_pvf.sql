-- =====================================================================
-- V5：服务器信息配置、频道管理、PVF 待应用变更
-- =====================================================================

-- 服务器设置（单行表，id 固定为 1）。首次启动时由 application.yml 的 dnf.public-host / dnf.public-web-url 初始化。
CREATE TABLE server_settings (
    id          TINYINT      NOT NULL PRIMARY KEY COMMENT '固定为 1',
    server_name VARCHAR(64)  NOT NULL COMMENT '服务器名称（登录器、门户、server.ini 显示）',
    host_mode   VARCHAR(8)   NOT NULL DEFAULT 'fixed' COMMENT '对外地址模式：fixed=固定 IPv4，ddns=域名（定时解析为 IPv4）',
    host_value  VARCHAR(255) NOT NULL COMMENT '对外地址值：IPv4 或域名',
    web_port    INT          NOT NULL DEFAULT 8080 COMMENT '对外 Web 端口（仅用于拼接默认对外 Web 地址）',
    web_url     VARCHAR(255) NOT NULL DEFAULT '' COMMENT '对外 Web 地址，留空 = http://对外地址:Web端口',
    updated_by  VARCHAR(64)  NULL,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '服务器设置';

-- 频道表。首次启动时由 dnf.channel.list 导入。
CREATE TABLE server_channels (
    id          INT          NOT NULL PRIMARY KEY COMMENT '频道号（客户端以 "Channel N" 匹配 channel_info 映射）',
    port        INT          NOT NULL COMMENT '监听端口',
    name        VARCHAR(64)  NOT NULL COMMENT '频道显示名',
    type        VARCHAR(8)   NOT NULL DEFAULT 'normal' COMMENT 'normal=普通 pvp=决斗频道',
    max_users   INT          NOT NULL DEFAULT 1000 COMMENT '最大人数（下发给客户端显示负载）',
    host_mode   VARCHAR(8)   NOT NULL DEFAULT 'inherit' COMMENT '地址覆盖：inherit=继承服务器 fixed=固定 IPv4 ddns=域名',
    host_value  VARCHAR(255) NOT NULL DEFAULT '' COMMENT '覆盖地址值（inherit 时忽略）',
    enabled     TINYINT      NOT NULL DEFAULT 1 COMMENT '是否启用（启用的频道在启动时监听）',
    sort_order  INT          NOT NULL DEFAULT 0 COMMENT '排序（小在前，相同按频道号）',
    remark      VARCHAR(255) NOT NULL DEFAULT '' COMMENT '备注',
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_server_channels_port (port)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '频道配置';

-- PVF 待应用变更：保存不改动 Script.pvf，「一键应用」时统一写入新 PVF 并清空。
CREATE TABLE pvf_pending_edits (
    path        VARCHAR(512) NOT NULL PRIMARY KEY COMMENT 'PVF 内路径（小写、正斜杠）',
    op          VARCHAR(8)   NOT NULL COMMENT 'upsert=修改或新增 delete=删除',
    content     LONGBLOB     NULL COMMENT '新文件字节（已按 charset 编码；delete 时为空）',
    charset     VARCHAR(16)  NULL COMMENT '文本编码 CP949/GBK；二进制上传为空',
    size        INT          NOT NULL DEFAULT 0 COMMENT '新内容字节数',
    sha256      CHAR(64)     NULL COMMENT '新内容 SHA-256',
    orig_sha256 CHAR(64)     NULL COMMENT '保存时 PVF 中原文件的 SHA-256（新增文件为空），应用前用于检测原文件是否已变化',
    note        VARCHAR(255) NULL COMMENT '备注',
    updated_by  VARCHAR(64)  NULL COMMENT '修改人',
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'PVF 待应用变更';
