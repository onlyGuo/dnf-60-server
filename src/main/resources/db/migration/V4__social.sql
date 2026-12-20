-- 社交 / PVP / 公会 / 拍卖 / 师徒 / 面对面交易 数据表（脚本 lib/guild、auction、mentor、pvp、trade 使用）
-- 好友（kind=1）与黑名单（kind=2）沿用 V1 的 character_relations；系统邮件沿用 mails（sender_name '拍卖行' / '交易'）。

-- ============ 公会 ============
CREATE TABLE guilds (
    id           BIGINT       NOT NULL AUTO_INCREMENT,
    name         VARCHAR(32)  NOT NULL COMMENT '公会名（A12 CHECK_GUILD_NAME_DOUBLE，≤22 字节 GBK）',
    address      VARCHAR(16)  NOT NULL COMMENT '公会地址（A12 CHECK_GUILD_ADDRESS_DOUBLE，[A-Za-z0-9_]≤12）',
    master_id    BIGINT       NOT NULL COMMENT '会长角色 id',
    level        TINYINT      NOT NULL DEFAULT 0 COMMENT '公会等级（etc/guild.etc [guild levelup cost]）',
    experience   INT          NOT NULL DEFAULT 0 COMMENT '公会经验',
    funds        BIGINT       NOT NULL DEFAULT 0 COMMENT '公会资金（预留）',
    points       INT          NOT NULL DEFAULT 0 COMMENT '公会积分（预留）',
    skill_points SMALLINT     NOT NULL DEFAULT 0 COMMENT '公会技能点（预留）',
    message      VARCHAR(200) NOT NULL DEFAULT '' COMMENT '公会公告（NOTIFY_MESSAGE_TO_GUILD）',
    created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_guilds_name (name),
    UNIQUE KEY uk_guilds_address (address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='公会';

CREATE TABLE guild_members (
    character_id BIGINT      NOT NULL,
    guild_id     BIGINT      NOT NULL,
    grade        TINYINT     NOT NULL DEFAULT 0 COMMENT '0 会员 1 会长 2 副会长 3 干部 4 预留（A12 guild_members.grade）',
    memo         VARCHAR(32) NOT NULL DEFAULT '',
    joined_at    DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (character_id),
    KEY idx_guild_members_guild (guild_id, grade),
    CONSTRAINT fk_guild_members_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE,
    CONSTRAINT fk_guild_members_guild FOREIGN KEY (guild_id) REFERENCES guilds (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='公会成员（一个角色只能在一个公会）';

-- ============ 拍卖行 ============
CREATE TABLE auctions (
    id            BIGINT      NOT NULL AUTO_INCREMENT,
    token         CHAR(32)    NOT NULL COMMENT '插入时生成的随机令牌（脚本无 LAST_INSERT_ID，用它回查 id）',
    seller_id     BIGINT      NOT NULL,
    seller_name   VARCHAR(32) NOT NULL,
    item_id       INT         NOT NULL,
    count         INT         NOT NULL,
    upgrade       TINYINT     NOT NULL DEFAULT 0,
    durability    SMALLINT    NOT NULL DEFAULT 0,
    grade         TINYINT     NOT NULL DEFAULT 0,
    seal          TINYINT     NOT NULL DEFAULT 0,
    bid           INT         NOT NULL COMMENT '起拍价',
    buyout        INT         NOT NULL COMMENT '一口价',
    bidder_id     BIGINT      NOT NULL DEFAULT 0,
    bidder_name   VARCHAR(32) NOT NULL DEFAULT '',
    highest_bid   INT         NOT NULL DEFAULT 0,
    revision      INT         NOT NULL DEFAULT 0 COMMENT '每次出价 +1，乐观锁',
    fee_percent   TINYINT     NOT NULL DEFAULT 5 COMMENT '成交手续费（A12 5%）',
    deposit       INT         NOT NULL DEFAULT 10000 COMMENT '上架押金（A12 10000，流拍/成交退回，取消不退）',
    created_at    BIGINT      NOT NULL COMMENT 'unix 秒',
    deadline      BIGINT      NOT NULL COMMENT 'unix 秒（A12 created_at + 259200）',
    state         TINYINT     NOT NULL DEFAULT 0 COMMENT '0 拍卖中 1 成交 2 流拍 3 取消',
    final_price   INT         NOT NULL DEFAULT 0,
    settled_at    BIGINT      NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uk_auctions_token (token),
    KEY idx_auctions_due (state, deadline),
    KEY idx_auctions_seller (seller_id, state),
    KEY idx_auctions_bidder (bidder_id, state),
    KEY idx_auctions_item (item_id, state)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='拍卖行（结算/退回通过 mails 表，sender_name=拍卖行）';

-- ============ 师徒 ============
CREATE TABLE mentor_relations (
    student_id  BIGINT   NOT NULL COMMENT '徒弟（等级低的一方）',
    mentor_id   BIGINT   NOT NULL COMMENT '师父',
    experience  INT      NOT NULL DEFAULT 0 COMMENT '师徒经验（member_exp.tbl）',
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id),
    KEY idx_mentor_relations_mentor (mentor_id),
    CONSTRAINT fk_mentor_student FOREIGN KEY (student_id) REFERENCES characters (id) ON DELETE CASCADE,
    CONSTRAINT fk_mentor_mentor FOREIGN KEY (mentor_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='师徒关系（A12 mentor_relations）';

-- ============ PVP 战绩 ============
CREATE TABLE character_pvp (
    character_id BIGINT NOT NULL,
    wins         INT    NOT NULL DEFAULT 0,
    losses       INT    NOT NULL DEFAULT 0,
    draws        INT    NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id),
    CONSTRAINT fk_character_pvp FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='决斗胜负场（胜点/段位/经验在 characters.win_point/pvp_grade/pvp_point）';

-- ============ 面对面交易托管 ============
CREATE TABLE trade_escrow (
    id           BIGINT      NOT NULL AUTO_INCREMENT,
    trade_key    VARCHAR(64) NOT NULL,
    from_id      BIGINT      NOT NULL,
    to_id        BIGINT      NOT NULL,
    item_id      INT         NOT NULL DEFAULT 0 COMMENT '0 = 金币',
    count        INT         NOT NULL DEFAULT 0,
    upgrade      TINYINT     NOT NULL DEFAULT 0,
    grade        TINYINT     NOT NULL DEFAULT 0,
    gold         BIGINT      NOT NULL DEFAULT 0,
    state        TINYINT     NOT NULL DEFAULT 0 COMMENT '0 已从卖方扣除待交付 1 已交付 2 已退回',
    created_at   BIGINT      NOT NULL,
    PRIMARY KEY (id),
    KEY idx_trade_escrow_key (trade_key),
    KEY idx_trade_escrow_state (state, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='交易两阶段提交的托管记录（崩溃恢复用）';
