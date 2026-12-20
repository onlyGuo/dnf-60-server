-- DNF 国服 60 版本服务端 初始库结构
-- 约定：所有游戏内进展都落库；脚本层新增的进展优先写入 *_kv 表，避免频繁改表。

-- ============ 账号 ============
CREATE TABLE accounts (
    id              BIGINT       NOT NULL AUTO_INCREMENT,
    username        VARCHAR(32)  NOT NULL,
    password_hash   VARCHAR(100) NOT NULL,
    role            TINYINT      NOT NULL DEFAULT 0 COMMENT '0=玩家 1=GM 2=超级管理员',
    status          TINYINT      NOT NULL DEFAULT 0 COMMENT '0=正常 1=封禁',
    ban_reason      VARCHAR(255) NULL,
    cera            BIGINT       NOT NULL DEFAULT 0 COMMENT '点券（账号级）',
    cera_point      BIGINT       NOT NULL DEFAULT 0 COMMENT '代币券',
    email           VARCHAR(128) NULL,
    max_slots       TINYINT      NOT NULL DEFAULT 8,
    created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at   DATETIME     NULL,
    last_login_ip   VARCHAR(64)  NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_accounts_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='游戏账号';

CREATE TABLE account_settings (
    account_id    BIGINT     NOT NULL,
    game_options  VARBINARY(512)  NULL COMMENT '客户端游戏设置（210）',
    key_bindings  VARBINARY(1024) NULL COMMENT '客户端键位（211/235）',
    updated_at    DATETIME   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id),
    CONSTRAINT fk_account_settings FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE account_kv (
    account_id  BIGINT      NOT NULL,
    k           VARCHAR(64) NOT NULL,
    v           MEDIUMTEXT  NOT NULL,
    updated_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id, k),
    CONSTRAINT fk_account_kv FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='账号级脚本扩展数据（JSON）';

-- ============ 角色 ============
CREATE TABLE characters (
    id                 BIGINT      NOT NULL AUTO_INCREMENT,
    account_id         BIGINT      NOT NULL,
    slot               TINYINT     NOT NULL DEFAULT 0,
    display_order      INT         NOT NULL DEFAULT 0,
    name               VARCHAR(32) NOT NULL,
    job                TINYINT     NOT NULL,
    grow_type          TINYINT     NOT NULL DEFAULT 0,
    awakening          TINYINT     NOT NULL DEFAULT 0,
    level              SMALLINT    NOT NULL DEFAULT 1,
    exp                BIGINT      NOT NULL DEFAULT 0,
    gold               BIGINT      NOT NULL DEFAULT 0,
    sp                 INT         NOT NULL DEFAULT 0,
    tp                 INT         NOT NULL DEFAULT 0,
    village            TINYINT     NOT NULL DEFAULT 1,
    area               TINYINT     NOT NULL DEFAULT 0,
    pos_x              SMALLINT    NOT NULL DEFAULT 200,
    pos_y              SMALLINT    NOT NULL DEFAULT 200,
    direction          TINYINT     NOT NULL DEFAULT 5,
    fatigue_used       SMALLINT    NOT NULL DEFAULT 0,
    fatigue_max        SMALLINT    NOT NULL DEFAULT 156,
    fatigue_buff       SMALLINT    NOT NULL DEFAULT 0,
    fatigue_reset_day  INT         NOT NULL DEFAULT 0 COMMENT '上次疲劳重置的游戏日',
    stamina            TINYINT     NOT NULL DEFAULT 100 COMMENT '健康度/虚弱 0..100',
    stamina_updated_at BIGINT      NOT NULL DEFAULT 0,
    win_point          INT         NOT NULL DEFAULT 0,
    pvp_grade          TINYINT     NOT NULL DEFAULT 0,
    pvp_point          INT         NOT NULL DEFAULT 0,
    bonus_str          INT         NOT NULL DEFAULT 0,
    bonus_vit          INT         NOT NULL DEFAULT 0,
    bonus_int          INT         NOT NULL DEFAULT 0,
    bonus_spr          INT         NOT NULL DEFAULT 0,
    tutorial_done      TINYINT     NOT NULL DEFAULT 0,
    expert_job         TINYINT     NOT NULL DEFAULT 0,
    expert_level       SMALLINT    NOT NULL DEFAULT 0,
    expert_exp         INT         NOT NULL DEFAULT 0,
    skill_tree         TINYINT     NOT NULL DEFAULT 0,
    last_dgn_village   TINYINT     NOT NULL DEFAULT 1,
    last_dgn_area      TINYINT     NOT NULL DEFAULT 2,
    last_dgn_x         SMALLINT    NOT NULL DEFAULT 565,
    last_dgn_y         SMALLINT    NOT NULL DEFAULT 250,
    play_seconds       BIGINT      NOT NULL DEFAULT 0,
    deleted            TINYINT     NOT NULL DEFAULT 0,
    deleted_at         DATETIME    NULL,
    created_at         DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    last_login_at      DATETIME    NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_characters_name (name),
    KEY idx_characters_account (account_id, deleted),
    CONSTRAINT fk_characters_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=10001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='游戏角色';

-- 物品：space 0=背包(含穿戴 0..8/金币/复活币) 1=个人仓库 2=账号金库 3=时装 4=宠物 ...（由脚本约定）
CREATE TABLE character_items (
    character_id   BIGINT   NOT NULL,
    space          TINYINT  NOT NULL DEFAULT 0,
    slot           SMALLINT NOT NULL,
    item_id        INT      NOT NULL,
    count          INT      NOT NULL DEFAULT 1,
    upgrade        TINYINT  NOT NULL DEFAULT 0 COMMENT '强化等级',
    durability     SMALLINT NOT NULL DEFAULT 0,
    grade          TINYINT  NOT NULL DEFAULT 0 COMMENT '品级 0最下级..4最上级',
    amplify_type   TINYINT  NOT NULL DEFAULT 0,
    amplify_value  INT      NOT NULL DEFAULT 0,
    seal           TINYINT  NOT NULL DEFAULT 0,
    locked         TINYINT  NOT NULL DEFAULT 0,
    expire_at      BIGINT   NOT NULL DEFAULT 0,
    extra          VARBINARY(255) NULL COMMENT '脚本扩展字节',
    updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, space, slot),
    KEY idx_items_item (item_id),
    CONSTRAINT fk_items_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色物品';

CREATE TABLE character_skills (
    character_id BIGINT   NOT NULL,
    tree         TINYINT  NOT NULL DEFAULT 0,
    skill_id     SMALLINT NOT NULL,
    level        TINYINT  NOT NULL DEFAULT 1,
    slot         SMALLINT NOT NULL DEFAULT -1 COMMENT '快捷栏/技能栏位置，-1 表示未放置',
    PRIMARY KEY (character_id, tree, skill_id),
    CONSTRAINT fk_skills_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色技能';

CREATE TABLE character_quests (
    character_id BIGINT   NOT NULL,
    quest_id     INT      NOT NULL,
    state        TINYINT  NOT NULL DEFAULT 1 COMMENT '1=进行中 2=已完成',
    progress     BIGINT   NOT NULL DEFAULT 0,
    slot         TINYINT  NOT NULL DEFAULT -1,
    accepted_at  DATETIME NULL,
    completed_at DATETIME NULL,
    PRIMARY KEY (character_id, quest_id),
    KEY idx_quests_state (character_id, state),
    CONSTRAINT fk_quests_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色任务';

CREATE TABLE character_flags (
    character_id BIGINT      NOT NULL,
    kind         VARCHAR(32) NOT NULL COMMENT 'tutorial / dungeon_open / title ...',
    flag_id      INT         NOT NULL,
    value        BIGINT      NOT NULL DEFAULT 1,
    updated_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, kind, flag_id),
    CONSTRAINT fk_flags_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色标志位（新手引导、隐藏副本解锁等）';

CREATE TABLE character_dungeons (
    character_id   BIGINT   NOT NULL,
    dungeon_id     INT      NOT NULL,
    max_difficulty TINYINT  NOT NULL DEFAULT 0 COMMENT '已解锁最高难度 0普通..3王者',
    clear_count    INT      NOT NULL DEFAULT 0,
    best_rank      TINYINT  NOT NULL DEFAULT 0,
    best_time_ms   INT      NOT NULL DEFAULT 0,
    updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, dungeon_id),
    CONSTRAINT fk_dungeons_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色副本进度';

CREATE TABLE character_kv (
    character_id BIGINT      NOT NULL,
    k            VARCHAR(64) NOT NULL,
    v            MEDIUMTEXT  NOT NULL,
    updated_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, k),
    CONSTRAINT fk_character_kv FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色级脚本扩展数据（JSON）';

-- ============ 社交 ============
CREATE TABLE character_relations (
    character_id BIGINT      NOT NULL,
    kind         TINYINT     NOT NULL COMMENT '1=好友 2=黑名单',
    target_name  VARCHAR(32) NOT NULL,
    target_id    BIGINT      NULL,
    memo         VARCHAR(64) NULL,
    created_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id, kind, target_name),
    CONSTRAINT fk_relations_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mails (
    id            BIGINT       NOT NULL AUTO_INCREMENT,
    character_id  BIGINT       NOT NULL,
    sender_name   VARCHAR(32)  NOT NULL DEFAULT 'GM',
    title         VARCHAR(64)  NOT NULL DEFAULT '',
    body          VARCHAR(512) NOT NULL DEFAULT '',
    gold          BIGINT       NOT NULL DEFAULT 0,
    item_id       INT          NOT NULL DEFAULT 0,
    item_count    INT          NOT NULL DEFAULT 0,
    item_upgrade  TINYINT      NOT NULL DEFAULT 0,
    is_read       TINYINT      NOT NULL DEFAULT 0,
    claimed       TINYINT      NOT NULL DEFAULT 0,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_mails_character (character_id, claimed),
    CONSTRAINT fk_mails_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='邮件';

-- ============ 服务端全局 ============
CREATE TABLE server_kv (
    k          VARCHAR(64) NOT NULL,
    v          MEDIUMTEXT  NOT NULL,
    updated_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='服务端全局脚本数据（JSON）';

-- ============ 协议脚本 ============
CREATE TABLE scripts (
    id          BIGINT       NOT NULL AUTO_INCREMENT,
    kind        VARCHAR(16)  NOT NULL COMMENT 'PROTOCOL / LIBRARY / EVENT',
    scope       VARCHAR(16)  NOT NULL DEFAULT '' COMMENT 'PROTOCOL: CHANNEL / BRIDGE / UDP',
    cls         INT          NOT NULL DEFAULT 1,
    packet_id   INT          NOT NULL DEFAULT 0,
    name        VARCHAR(64)  NOT NULL COMMENT '协议常量名 / 库名 / 事件名',
    title       VARCHAR(64)  NOT NULL DEFAULT '' COMMENT '中文名称',
    description VARCHAR(1024) NOT NULL DEFAULT '',
    category    VARCHAR(32)  NOT NULL DEFAULT '',
    enabled     TINYINT      NOT NULL DEFAULT 1,
    content     MEDIUMTEXT   NOT NULL,
    version     INT          NOT NULL DEFAULT 1,
    builtin_hash VARCHAR(64) NULL COMMENT '内置种子脚本的哈希，用于判断是否被修改过',
    updated_by  VARCHAR(32)  NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_scripts_key (kind, scope, cls, packet_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='JS 协议/库/事件脚本';

CREATE TABLE script_revisions (
    id          BIGINT      NOT NULL AUTO_INCREMENT,
    script_id   BIGINT      NOT NULL,
    version     INT         NOT NULL,
    content     MEDIUMTEXT  NOT NULL,
    note        VARCHAR(255) NULL,
    updated_by  VARCHAR(32) NULL,
    created_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_revisions_script (script_id, version),
    CONSTRAINT fk_revisions_script FOREIGN KEY (script_id) REFERENCES scripts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='脚本历史版本';

-- ============ 客户端文件 / 更新 ============
CREATE TABLE game_files (
    path        VARCHAR(400) NOT NULL COMMENT '相对游戏根目录，正斜杠',
    size        BIGINT       NOT NULL,
    sha256      CHAR(64)     NOT NULL,
    mtime       BIGINT       NOT NULL,
    category    VARCHAR(16)  NOT NULL DEFAULT 'resource' COMMENT 'resource / patch / ignore',
    required    TINYINT      NOT NULL DEFAULT 1 COMMENT '是否强制与服务器一致',
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin COMMENT='客户端文件清单（更新用）';

-- ============ 门户 / 审计 ============
CREATE TABLE news (
    id         BIGINT       NOT NULL AUTO_INCREMENT,
    title      VARCHAR(128) NOT NULL,
    content    TEXT         NOT NULL,
    category   VARCHAR(16)  NOT NULL DEFAULT '公告',
    pinned     TINYINT      NOT NULL DEFAULT 0,
    published  TINYINT      NOT NULL DEFAULT 1,
    author     VARCHAR(32)  NULL,
    created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='门户公告';

CREATE TABLE audit_log (
    id         BIGINT       NOT NULL AUTO_INCREMENT,
    operator   VARCHAR(32)  NOT NULL,
    action     VARCHAR(64)  NOT NULL,
    target     VARCHAR(128) NULL,
    detail     TEXT         NULL,
    ip         VARCHAR(64)  NULL,
    created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_audit_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='后台操作审计';

INSERT INTO news (title, content, category, pinned, author) VALUES
('欢迎来到 DNF 60 怀旧服', '下载补丁安装到原版客户端目录，启动登录器即可自动更新并进入游戏。', '公告', 1, 'system');
