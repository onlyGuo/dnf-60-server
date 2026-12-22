-- =====================================================================
-- V7：客户端版本管理
-- 每个客户端版本有独立的协议脚本、PVF 待应用变更、客户端文件清单（游戏目录）。
-- 同一时刻只有一个版本处于「激活」状态，游戏服务（频道、脚本运行时、登录器更新）使用激活版本。
-- =====================================================================

CREATE TABLE client_versions (
    code        VARCHAR(32)  NOT NULL PRIMARY KEY COMMENT '版本代号（小写字母、数字、下划线、横线）',
    name        VARCHAR(64)  NOT NULL COMMENT '版本名称',
    game_root   VARCHAR(512) NOT NULL DEFAULT '' COMMENT '游戏客户端目录，留空：ch5 = dnf.paths.game-root，其他 = game-root 同级目录/<代号>',
    pvf_path    VARCHAR(512) NOT NULL DEFAULT '' COMMENT 'Script.pvf 路径，留空 = 游戏目录/Script.pvf（ch5 先取 dnf.paths.pvf）',
    builtin     TINYINT      NOT NULL DEFAULT 0 COMMENT '内置版本不可删除',
    active      TINYINT      NOT NULL DEFAULT 0 COMMENT '是否为激活版本（只有一个为 1）',
    sort_order  INT          NOT NULL DEFAULT 0 COMMENT '排序（小在前）',
    remark      VARCHAR(255) NOT NULL DEFAULT '' COMMENT '备注',
    updated_by  VARCHAR(64)  NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '客户端版本';

INSERT INTO client_versions (code, name, builtin, active, sort_order, remark) VALUES
    ('ch5', '第五章：进化之光', 1, 1, 5, '内置版本（默认激活）'),
    ('ch12', '第十二章：天界玫瑰', 1, 0, 12, '内置版本');

-- 协议脚本按版本隔离（已有脚本归入 ch5）
ALTER TABLE scripts
    ADD COLUMN client_version VARCHAR(32) NOT NULL DEFAULT 'ch5' COMMENT '所属客户端版本' AFTER id,
    DROP INDEX uk_scripts_key,
    ADD UNIQUE KEY uk_scripts_key (client_version, kind, scope, cls, packet_id, name);

-- PVF 待应用变更按版本隔离
ALTER TABLE pvf_pending_edits
    ADD COLUMN client_version VARCHAR(32) NOT NULL DEFAULT 'ch5' COMMENT '所属客户端版本' FIRST,
    DROP PRIMARY KEY,
    ADD PRIMARY KEY (client_version, path);

-- 客户端文件清单按版本隔离
ALTER TABLE game_files
    ADD COLUMN client_version VARCHAR(32) NOT NULL DEFAULT 'ch5' COMMENT '所属客户端版本' FIRST,
    DROP PRIMARY KEY,
    ADD PRIMARY KEY (client_version, path);
