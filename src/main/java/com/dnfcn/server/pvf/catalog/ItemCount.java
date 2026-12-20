package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

/** 物品编号 + 数量（任务奖励、分解产出等）。 */
@ScriptExposed
public final class ItemCount {

    /** 物品编号（0 表示金币，仅在注明处使用）。 */
    public final long itemId;
    /** 数量。 */
    public final long count;

    public ItemCount(long itemId, long count) {
        this.itemId = itemId;
        this.count = count;
    }

    @Override
    public String toString() {
        return itemId + "x" + count;
    }
}
