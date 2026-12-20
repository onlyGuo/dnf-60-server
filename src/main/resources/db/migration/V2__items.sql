-- 物品 / 商业协议（scripts/lib/inventory.js、mail.js 等）需要的字段。只追加列，带默认值，旧代码的 INSERT 不受影响。

-- 附魔卡片（A12 CharacterItem.EnchantCard，背包记录 21 字节中的 u32 字段；290 ENCHANT_BY_BEAD 写入）
ALTER TABLE character_items
    ADD COLUMN enchant_card INT NOT NULL DEFAULT 0 COMMENT '附魔卡片物品编号';

-- 邮件附件的完整物品实例与邮件状态（A12 character_mail：sender、kept、deleted；附件保留耐久/品级/增幅/封装/时限）
ALTER TABLE mails
    ADD COLUMN sender_id          BIGINT   NOT NULL DEFAULT 0 COMMENT '发件角色（0 = 系统/GM）',
    ADD COLUMN item_durability    SMALLINT NOT NULL DEFAULT -1 COMMENT '附件耐久（-1 = 写满 PVF 耐久）',
    ADD COLUMN item_grade         TINYINT  NOT NULL DEFAULT -1 COMMENT '附件品级（-1 = 取正文 [grade=n] 标记，缺省 4）',
    ADD COLUMN item_amplify_type  TINYINT  NOT NULL DEFAULT 0,
    ADD COLUMN item_amplify_value INT      NOT NULL DEFAULT 0,
    ADD COLUMN item_seal          TINYINT  NOT NULL DEFAULT 0,
    ADD COLUMN item_expire_at     BIGINT   NOT NULL DEFAULT 0,
    ADD COLUMN item_enchant_card  INT      NOT NULL DEFAULT 0,
    ADD COLUMN kept               TINYINT  NOT NULL DEFAULT 0 COMMENT '1 = 已保存（A12 action 3）',
    ADD COLUMN deleted            TINYINT  NOT NULL DEFAULT 0 COMMENT '1 = 已删除（A12 action 0）';
