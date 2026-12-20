package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/** 怪物定义（monster/monster.lst → .mob），字段对应 C# DropService.MonsterDropDef。 */
@ScriptExposed
public final class MonsterDef {

    /** 怪物编号。 */
    public final int id;
    /** 中文名称，可能为空串。 */
    public final String name;
    /** .mob 路径（小写），不在列表中时为空串。 */
    public final String path;
    /** 是否存在于 monster.lst。 */
    public final boolean exists;
    /** [level] 下限（缺省 1）。 */
    public final int minLevel;
    /** [level] 上限（缺省同下限）。 */
    public final int maxLevel;
    /** [item] 专属掉落（物品编号 + 万分率）。 */
    public final List<DropEntry> items;
    /** [common champion drop item] 精英（role 1/2）额外掉落（物品编号 + 万分率）。 */
    public final List<DropEntry> championItems;
    /** [category] 标签（去反引号与括号，如 "human"、"goblin"）。 */
    public final List<String> categories;
    /** A12 IsNamedMonster：编号 50000..51000 或 56000..60000。 */
    public final boolean isNamed;

    MonsterDef(int id, String name, String path, boolean exists, int minLevel, int maxLevel, List<DropEntry> items,
               List<DropEntry> championItems, List<String> categories) {
        this.id = id;
        this.name = name;
        this.path = path;
        this.exists = exists;
        this.minLevel = minLevel;
        this.maxLevel = maxLevel;
        this.items = List.copyOf(items);
        this.championItems = List.copyOf(championItems);
        this.categories = List.copyOf(categories);
        this.isNamed = (id >= 50000 && id <= 51000) || (id >= 56000 && id <= 60000);
    }

    /** 掉落表项。 */
    @ScriptExposed
    public static final class DropEntry {
        /** 物品编号。 */
        public final long itemId;
        /** 掉落概率（万分率）。 */
        public final int prob;

        DropEntry(long itemId, int prob) {
            this.itemId = itemId;
            this.prob = prob;
        }
    }
}
