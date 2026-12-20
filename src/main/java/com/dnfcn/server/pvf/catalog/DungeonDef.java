package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/**
 * 副本定义（dungeon/dungeon.lst → .dgn）。网格与起点/Boss 字段按 C# DungeonService.ParseDungeon 逐行解析；
 * 入场规则字段按 A12 dungeon_entry.h ReadDungeonEntryRequirement 解析。
 */
@ScriptExposed
public final class DungeonDef {

    /** 副本编号。 */
    public final int id;
    /** 中文名（[name]），可能为空串。 */
    public final String name;
    /** .dgn 路径（小写）。 */
    public final String path;
    /** 文件名（小写、无扩展名），用于把没有 [dungeon] 声明的地图归入本副本（C# FolderKey）。 */
    public final String folderKey;
    /** [minimum required level] 最低进入等级（缺省 1）。 */
    public final int minLevel;
    /** [basis level] 副本基准等级（缺省 1），怪物等级 = basisLevel + 难度。 */
    public final int basisLevel;
    /** [experience increasing point] 经验倍率（缺省 1.0）。 */
    public final double expIncreasingPoint;
    /** [size] 网格宽。 */
    public final int gridWidth;
    /** [size] 网格高。 */
    public final int gridHeight;
    /** [greed] 每个格子的门掩码，按行展开：下标 = y × gridWidth + x；bit0 右、bit1 上、bit2 左、bit3 下。 */
    public final List<Integer> cellGateMasks;
    /** [start map] 起点候选。 */
    public final List<GridPos> startPositions;
    /** [boss map] Boss 房候选（与起点按下标配对）。 */
    public final List<GridPos> bossPositions;
    /** 是否有 Boss 房（[boss map] 出现负坐标或为空时为 false；教程 10000 为 false）。 */
    public final boolean hasBossRoom;

    /** [required item] 门票物品编号，0 = 无。 */
    public final long requiredItem;
    /** 门票数量。 */
    public final long requiredItemCount;
    /** 门票是否消耗。 */
    public final boolean requiredItemConsume;
    /** [event required item] 活动门票编号，0 = 无。 */
    public final long eventRequiredItem;
    /** 活动门票数量。 */
    public final long eventRequiredItemCount;
    /** [necessary party] 最少队伍人数，0 = 不限。 */
    public final int necessaryParty;
    /** [dimension dungeon] 第 1 个值：异次元分组，0 = 非异次元。 */
    public final int dimensionGroup;
    /** [dimension dungeon] 第 2 个值：每日进入次数上限。 */
    public final int dailyEntryLimit;
    /** [dungeon type] 原值（去反引号，如 "tower of death"），无则空串。 */
    public final String dungeonType;
    /** 死亡之塔（[dungeon type] = tower of death）。 */
    public final boolean isTower;
    /** 无限祭坛（[blood dungeon] = 1）。 */
    public final boolean isAltar;
    /** 远古副本（[ancient dungeon] 非 0）。 */
    public final boolean isAncient;
    /** 活动副本（[event dungeon] 非 0）。 */
    public final boolean isEvent;
    /** 深渊副本（[hell dungeon] = 1）。 */
    public final boolean isHell;
    /** 是否消耗疲劳（非塔、非祭坛、非活动副本）。 */
    public final boolean usesFatigue;
    /** 是否计算 COF（活动副本可由 [event dungeon cof] 关闭）。 */
    public final boolean usesCof;
    /** 虚弱状态也可进入（不耗疲劳、异次元、远古、活动副本）。 */
    public final boolean weaknessExempt;

    DungeonDef(Parse p) {
        this.id = p.id;
        this.name = p.name;
        this.path = p.path;
        this.folderKey = p.folderKey;
        this.minLevel = p.minLevel;
        this.basisLevel = p.basisLevel;
        this.expIncreasingPoint = p.expPoint;
        this.gridWidth = p.width;
        this.gridHeight = p.height;
        this.cellGateMasks = List.copyOf(p.masks);
        this.startPositions = List.copyOf(p.starts);
        this.bossPositions = List.copyOf(p.bosses);
        this.hasBossRoom = p.hasBoss;
        this.requiredItem = p.reqItem;
        this.requiredItemCount = p.reqCount;
        this.requiredItemConsume = p.reqConsume;
        this.eventRequiredItem = p.evItem;
        this.eventRequiredItemCount = p.evCount;
        this.necessaryParty = p.party;
        this.dimensionGroup = p.dimension;
        this.dailyEntryLimit = p.dailyLimit;
        this.dungeonType = p.type;
        this.isTower = p.tower;
        this.isAltar = p.altar;
        this.isAncient = p.ancient;
        this.isEvent = p.event;
        this.isHell = p.hell;
        this.usesFatigue = !p.tower && !p.altar && !p.event;
        this.usesCof = p.usesCof;
        this.weaknessExempt = !usesFatigue || p.dimension != 0 || p.ancient || p.event;
    }

    /** 格子 (x, y) 的门掩码，越界返回 0。 */
    public int gateMask(int x, int y) {
        if (x < 0 || y < 0 || x >= gridWidth || y >= gridHeight) return 0;
        return cellGateMasks.get(y * gridWidth + x);
    }

    /** 网格坐标。 */
    @ScriptExposed
    public static final class GridPos {
        /** 列。 */
        public final int x;
        /** 行。 */
        public final int y;

        GridPos(int x, int y) {
            this.x = x;
            this.y = y;
        }

        @Override
        public String toString() {
            return "(" + x + "," + y + ")";
        }
    }

    /** 解析中间结果。 */
    static final class Parse {
        int id, minLevel = 1, basisLevel = 1, width = 1, height = 1, party, dimension, dailyLimit;
        String name = "", path = "", folderKey = "", type = "";
        double expPoint = 1.0;
        boolean hasBoss = true, reqConsume, tower, altar, ancient, event, hell, usesCof = true;
        long reqItem, reqCount, evItem, evCount;
        List<Integer> masks = new java.util.ArrayList<>();
        List<GridPos> starts = new java.util.ArrayList<>(), bosses = new java.util.ArrayList<>();
    }
}
