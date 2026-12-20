package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

/** 一次掉落结果（C# DropService.RolledDropItem）。 */
@ScriptExposed
public final class DropRoll {

    /** 物品编号，0 = 金币。 */
    public final long itemId;
    /** 数量（金币时为金额）。 */
    public final long count;
    /** 耐久（装备为最大耐久，其它为 0）。 */
    public final int durability;
    /** 稀有度。 */
    public final int rarity;

    DropRoll(long itemId, long count, int durability, int rarity) {
        this.itemId = itemId;
        this.count = count;
        this.durability = durability;
        this.rarity = rarity;
    }

    /** 是否金币。 */
    public boolean isGold() {
        return itemId == 0;
    }

    @Override
    public String toString() {
        return itemId == 0 ? "gold:" + count : itemId + "x" + count;
    }
}
