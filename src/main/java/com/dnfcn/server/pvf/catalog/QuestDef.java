package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.List;

/**
 * 任务定义（quest/quest.lst → .qst），字段覆盖 C# QuestService.QuestInfo 的全部内容。
 */
@ScriptExposed
public final class QuestDef {

    /** 任务编号。 */
    public final int id;
    /** 中文名称（C#：只在 quest.chn.str 中按键查找；找不到时用引用的实际字符串表解析）。 */
    public final String name;
    /** .qst 路径（小写）。 */
    public final String path;
    /** 是否废弃任务（名称含“不使用”/“(后续确认)”等，C# ApplyQuestName）。 */
    public final boolean isUnused;
    /** [exposed by npc]（缺省 true）。 */
    public final boolean exposedByNpc;
    /** [first exposed by npc]（缺省 true）。 */
    public final boolean firstExposedByNpc;
    /** [event] 非 0 = 事件任务（C# 已不再据此过滤）。 */
    public final boolean isEvent;
    /** [creature kind]，-1 表示无宠物要求。 */
    public final int requiredCreatureKind;
    /** [PVP RANK]，0 表示无要求。 */
    public final int requiredPvpRank;
    /** [grade] 原值（去反引号，如 "[common unique]"、"[epic]"、"[daily]"）。 */
    public final String grade;
    /** [type] 原值（去反引号，如 "[meet npc]"、"[hunt monster]"）。 */
    public final String questType;
    /** [sub type]，缺省 -1。 */
    public final int subType;
    /** [reward type] 原值（去反引号），缺省 "[item]"；含 "grow type" 为转职任务。 */
    public final String rewardType;
    /** [difficulty] 首字母（大写，如 "S"、"A"），无则空串。 */
    public final String difficulty;
    /** [ignore quest level 4 exp]：按角色等级而非任务等级计算经验/金币。 */
    public final boolean ignoreQuestLevelForExp;
    /** [npc index] 接取 NPC，-1 无。 */
    public final int npcIndex;
    /** [complete npc index] 交付 NPC（缺省同 npcIndex）。 */
    public final int completeNpcIndex;
    /** [level] 最低等级（缺省 1）。 */
    public final int minLevel;
    /** [level] 最高等级（缺省 99）。 */
    public final int maxLevel;
    /** [job] 原值（去反引号，如 "[all]"、"[swordman]"）。 */
    public final String job;
    /** [grow type]，-1 不限。 */
    public final int growType;
    /** [target character] 规则（有则优先于 job/growType）。 */
    public final List<QuestTarget> targetCharacters;
    /** [exceptional grow type] 排除的转职列表。 */
    public final List<Integer> exceptionalGrowTypes;
    /** [gold multiple] 金币倍率（百分比，0 表示使用显式金币）。 */
    public final int goldMultiple;
    /** [int data] 任务参数（含义随 [type] 变化）。 */
    public final List<Integer> intData;
    /** [pre required quest] 全部前置任务（所有分组合并）。 */
    public final List<Integer> preRequiredQuests;
    /** [pre required quest] 分组：每个 [pre required quest] 块是一组，任意一组全部完成即满足（分支前置）。 */
    public final List<List<Integer>> preRequiredQuestGroups;
    /** [collision quest] 互斥任务（已接或已完成任意一个则不可接）。 */
    public final List<Integer> collisionQuests;
    /** [depend give item] 接取时发放的道具。 */
    public final List<ItemCount> dependGiveItems;
    /** [reward int data] 按 (物品, 数量) 成对解析的奖励。 */
    public final List<ItemCount> rewardItems;
    /** [reward int data] 原始整数（转职任务时第 0 项为新的 growType）。 */
    public final List<Integer> rewardRawInts;
    /** [reward selection int data] 可选奖励（玩家选其一）。 */
    public final List<ItemCount> selectRewardItems;
    /** [monster reward item] 怪物掉落任务道具规则。 */
    public final List<QuestMonsterDrop> monsterRewardItems;
    /** [clear reward item] 通关掉落任务道具规则。 */
    public final List<QuestClearDrop> clearRewardItems;

    QuestDef(Parse p) {
        this.id = p.id;
        this.name = p.name;
        this.path = p.path;
        this.isUnused = p.isUnused;
        this.exposedByNpc = p.exposedByNpc;
        this.firstExposedByNpc = p.firstExposedByNpc;
        this.isEvent = p.isEvent;
        this.requiredCreatureKind = p.requiredCreatureKind;
        this.requiredPvpRank = p.requiredPvpRank;
        this.grade = p.grade;
        this.questType = p.questType;
        this.subType = p.subType;
        this.rewardType = p.rewardType;
        this.difficulty = p.difficulty == 0 ? "" : String.valueOf(p.difficulty);
        this.ignoreQuestLevelForExp = p.ignoreLevel;
        this.npcIndex = p.npcIndex;
        this.completeNpcIndex = p.completeNpcIndex < 0 ? p.npcIndex : p.completeNpcIndex;
        this.minLevel = p.minLevel;
        this.maxLevel = p.maxLevel;
        this.job = p.job;
        this.growType = p.growType;
        this.targetCharacters = List.copyOf(p.targets);
        this.exceptionalGrowTypes = List.copyOf(p.exceptional);
        this.goldMultiple = p.goldMultiple;
        this.intData = List.copyOf(p.intData);
        this.preRequiredQuests = List.copyOf(p.pre);
        List<List<Integer>> groups = new ArrayList<>();
        for (List<Integer> g : p.preGroups) groups.add(List.copyOf(g));
        this.preRequiredQuestGroups = List.copyOf(groups);
        this.collisionQuests = List.copyOf(p.collision);
        this.dependGiveItems = List.copyOf(p.depend);
        this.rewardItems = List.copyOf(p.reward);
        this.rewardRawInts = List.copyOf(p.rewardRaw);
        this.selectRewardItems = List.copyOf(p.select);
        this.monsterRewardItems = List.copyOf(p.monsterDrops);
        this.clearRewardItems = List.copyOf(p.clearDrops);
    }

    /** 是否可重复任务（[grade] 含 repeat 或 daily）。 */
    public boolean isRepeatable() {
        String g = grade.toLowerCase(java.util.Locale.ROOT);
        return g.contains("repeat") || g.contains("daily");
    }

    /** 是否转职任务（[reward type] 含 "grow type"）。 */
    public boolean isGrowTypeReward() {
        return rewardType.toLowerCase(java.util.Locale.ROOT).contains("grow type");
    }

    /** 转职任务奖励的新 growType（rewardRawInts[0]），非转职任务返回 -1。 */
    public int rewardGrowType() {
        return isGrowTypeReward() && !rewardRawInts.isEmpty() && rewardRawInts.get(0) >= 0 ? rewardRawInts.get(0) : -1;
    }

    @Override
    public String toString() {
        return "QuestDef[" + id + " " + name + "]";
    }

    /** [target character] 规则。 */
    @ScriptExposed
    public static final class QuestTarget {
        /** 职业标签（如 "[swordman]"）。 */
        public final String job;
        /** 转职，-1 不限。 */
        public final int growType;
        /** 第二转职（觉醒），-1 不限（C# 只记录不判断）。 */
        public final int secondGrowType;

        QuestTarget(String job, int growType, int secondGrowType) {
            this.job = job;
            this.growType = growType;
            this.secondGrowType = secondGrowType;
        }
    }

    /** [monster reward item]：怪物 dungeonId/difficulty 下按 probPercent% 掉落任务道具，背包最多 maxCount 个。 */
    @ScriptExposed
    public static final class QuestMonsterDrop {
        /** 怪物编号。 */
        public final int monsterId;
        /** 副本编号。 */
        public final int dungeonId;
        /** 难度（0 普通 … 3 王者；PVF 原值）。 */
        public final int difficulty;
        /** 道具编号。 */
        public final long itemId;
        /** 每次掉落数量。 */
        public final long count;
        /** 掉落概率（百分比）。 */
        public final int probPercent;
        /** 最多持有数量。 */
        public final long maxCount;

        QuestMonsterDrop(int monsterId, int dungeonId, int difficulty, long itemId, long count, int probPercent, long maxCount) {
            this.monsterId = monsterId;
            this.dungeonId = dungeonId;
            this.difficulty = difficulty;
            this.itemId = itemId;
            this.count = count;
            this.probPercent = probPercent;
            this.maxCount = maxCount;
        }
    }

    /** [clear reward item]：通关 dungeonId/difficulty 时按 probPercent% 获得任务道具。 */
    @ScriptExposed
    public static final class QuestClearDrop {
        /** 副本编号。 */
        public final int dungeonId;
        /** 难度。 */
        public final int difficulty;
        /** 道具编号。 */
        public final long itemId;
        /** 数量。 */
        public final long count;
        /** 概率（百分比）。 */
        public final int probPercent;
        /** 最多持有数量。 */
        public final long maxCount;

        QuestClearDrop(int dungeonId, int difficulty, long itemId, long count, int probPercent, long maxCount) {
            this.dungeonId = dungeonId;
            this.difficulty = difficulty;
            this.itemId = itemId;
            this.count = count;
            this.probPercent = probPercent;
            this.maxCount = maxCount;
        }
    }

    /** 解析中间结果。 */
    static final class Parse {
        int id;
        String name = "", path = "", grade = "", questType = "", rewardType = "[item]", job = "[all]";
        boolean isUnused, exposedByNpc = true, firstExposedByNpc = true, isEvent, ignoreLevel;
        int requiredCreatureKind = -1, requiredPvpRank = 0, subType = -1, npcIndex = -1, completeNpcIndex = -1;
        int minLevel = 1, maxLevel = 99, growType = -1, goldMultiple = 0;
        char difficulty = 0;
        final List<QuestTarget> targets = new ArrayList<>();
        final List<Integer> exceptional = new ArrayList<>(), intData = new ArrayList<>(), pre = new ArrayList<>(),
                collision = new ArrayList<>(), rewardRaw = new ArrayList<>();
        final List<List<Integer>> preGroups = new ArrayList<>();
        final List<ItemCount> depend = new ArrayList<>(), reward = new ArrayList<>(), select = new ArrayList<>();
        final List<QuestMonsterDrop> monsterDrops = new ArrayList<>();
        final List<QuestClearDrop> clearDrops = new ArrayList<>();
    }
}
