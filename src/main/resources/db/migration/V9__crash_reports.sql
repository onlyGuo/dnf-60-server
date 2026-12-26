-- =====================================================================
-- V9：客户端崩溃与诊断日志上报
-- 登录器与客户端插件在游戏崩溃时（或玩家手动点击上传诊断日志时）自动上报日志快照，便于远程定位问题。
-- =====================================================================

CREATE TABLE client_crash_reports (
    id              BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
    client_version  VARCHAR(32)   NOT NULL DEFAULT '' COMMENT '服务端当前激活客户端版本（如 ch12）',
    trigger_type    VARCHAR(32)   NOT NULL DEFAULT 'auto' COMMENT '触发来源：veh / process_exit / startup_pending / manual',
    username        VARCHAR(64)   NOT NULL DEFAULT '' COMMENT '登录器记录的账号名（未登录可为空）',
    client_ip       VARCHAR(64)   NOT NULL DEFAULT '' COMMENT '上报客户端 IP',
    exe_name        VARCHAR(128)  NOT NULL DEFAULT '' COMMENT '游戏主程序名（如 DNF.exe）',
    exit_code       VARCHAR(32)   NOT NULL DEFAULT '' COMMENT '进程退出码或异常码（如 0xC0000005）',
    fault_location  VARCHAR(255)  NOT NULL DEFAULT '' COMMENT '崩溃模块与偏移（如 DNF.exe+0x1708900）',
    os_info         VARCHAR(255)  NOT NULL DEFAULT '' COMMENT '客户端系统与环境信息',
    game_dir        VARCHAR(512)  NOT NULL DEFAULT '' COMMENT '客户端所在目录路径',
    summary         VARCHAR(512)  NOT NULL DEFAULT '' COMMENT '摘要说明',
    files_info      MEDIUMTEXT    NULL COMMENT '关键补丁/DLL 文件完整性校验摘要',
    plugins_log     MEDIUMTEXT    NULL COMMENT 'plugins/plugins.log 尾部内容',
    dnf_trc         MEDIUMTEXT    NULL COMMENT 'DNF.trc 解码后的尾部文本（UTF-8）',
    launcher_log    MEDIUMTEXT    NULL COMMENT 'launcher.log 尾部内容',
    extra_log       MEDIUMTEXT    NULL COMMENT 'crash_pending.log / BugTrace.log / dmp 列表等补充信息',
    created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_crash_created (created_at),
    INDEX idx_crash_user (username, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '客户端崩溃与诊断日志上报';
