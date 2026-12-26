package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/**
 * 技能定义（skill/*skill.lst → .skl），字段合并 C# CharacterService.SkillMeta 与 Domain/SkillRules.SkillLearningSpec。
 * 学习校验规则与 C# HandleLearnSkillEnhanced 一致，见各方法说明。
 */
@ScriptExposed
public final class SkillDef {

    /** 技能编号（职业技能列表内的编号，0..255）。 */
    public final int id;
    /** 所属职业。 */
    public final int job;
    /** 中文名称，可能为空串。 */
    public final String name;
    /** .skl 路径（小写）。 */
    public final String path;
    /** [type] 原值（去反引号，如 "[active]"、"[passive]"），无则空串。 */
    public final String type;
    /** 是否主动技能（[type] 含 active）。 */
    public final boolean isActive;
    /** [skill class] 技能分组 0..4（快捷栏调色板组：起始槽位 6 + class × 42）。 */
    public final int skillClass;
    /** [required level] 学习所需最低等级（≥1，缺省 1）。 */
    public final int requiredLevel;
    /** [required level range] 每升一级增加的需求等级（缺省 0，计算时按至少 1 处理）。 */
    public final int levelStep;
    /** [maximum level] 最大等级（缺省 20）。 */
    public final int maxLevel;
    /** 是否存在 [growtype maximum level]。 */
    public final boolean hasGrowTypeMaxLevel;
    /** [growtype maximum level] 各转职最大等级（5 项；缺省 1,1,1,1,1）。 */
    public final List<Integer> growTypeMaxLevels;
    /** 是否存在 [second growtype maximum level]（一次/二次觉醒最大等级，10 项）。 */
    public final boolean hasSecondGrowTypeMaxLevel;
    /** [second growtype maximum level] 各转职觉醒最大等级（10 项；缺省全 0）。 */
    public final List<Integer> secondGrowTypeMaxLevels;
    /** [growtype fitness] 各转职 SP 折扣百分比（5 项，缺省 0）。 */
    public final List<Integer> growTypeFitness;
    /** [purchase cost] 学习 SP 基础消耗（缺省 0）。 */
    public final int purchaseCost;
    /** [purchase cost] 逐级 SP 基础消耗表（若 PVF 提供多项则按当前等级取值，超出取末项）。 */
    public final List<Integer> purchaseCosts;
    /** C# SkillMeta.ConsumeSp：[consume SP] / [purchase cost] 后出现者为准，缺省 20（作为 spCost 的回退值）。 */
    public final int consumeSp;
    /** [pre required skill] 前置技能（技能编号 + 等级）。 */
    public final List<SkillLevel> preRequired;
    /** 图标 IMG 路径（[icon] 第一项），无则空串。 */
    public final String iconImg;
    /** 图标帧号，无则 -1。 */
    public final int iconFrame;

    /** [growtype maximum level] 是否出现在最后一个 [maximum level] 之后（C# 逐行解析时后者覆盖前者）。 */
    final boolean growMaxLast;

    SkillDef(int id, int job, String name, String path, String type, int skillClass, int requiredLevel, int levelStep,
             int maxLevel, boolean hasGrowMax, List<Integer> growMax, List<Integer> fitness, int purchaseCost, int consumeSp,
             List<SkillLevel> pre, String iconImg, int iconFrame, boolean growMaxLast) {
        this(id, job, name, path, type, skillClass, requiredLevel, levelStep, maxLevel, hasGrowMax, growMax,
                false, List.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0), fitness, purchaseCost,
                purchaseCost > 0 ? List.of(purchaseCost) : List.of(), consumeSp, pre, iconImg, iconFrame, growMaxLast);
    }

    SkillDef(int id, int job, String name, String path, String type, int skillClass, int requiredLevel, int levelStep,
             int maxLevel, boolean hasGrowMax, List<Integer> growMax, boolean hasSecondGrowMax, List<Integer> secondGrowMax,
             List<Integer> fitness, int purchaseCost, List<Integer> purchaseCosts, int consumeSp,
             List<SkillLevel> pre, String iconImg, int iconFrame, boolean growMaxLast) {
        this.growMaxLast = growMaxLast;
        this.id = id;
        this.job = job;
        this.name = name;
        this.path = path;
        this.type = type;
        this.isActive = type.toLowerCase(java.util.Locale.ROOT).contains("active");
        this.skillClass = skillClass;
        this.requiredLevel = requiredLevel;
        this.levelStep = levelStep;
        this.maxLevel = maxLevel;
        this.hasGrowTypeMaxLevel = hasGrowMax;
        this.growTypeMaxLevels = List.copyOf(growMax);
        this.hasSecondGrowTypeMaxLevel = hasSecondGrowMax;
        this.secondGrowTypeMaxLevels = List.copyOf(secondGrowMax);
        this.growTypeFitness = List.copyOf(fitness);
        this.purchaseCost = purchaseCost;
        this.purchaseCosts = List.copyOf(purchaseCosts);
        this.consumeSp = consumeSp;
        this.preRequired = List.copyOf(pre);
        this.iconImg = iconImg;
        this.iconFrame = iconFrame;
    }

    /**
     * 某转职下的最大等级（C# GetSkillMeta + HandleLearnSkillEnhanced）：
     * 有 [growtype maximum level] 时取该转职对应值（缺项为 0），否则取 [maximum level]；
     * 再与 SkillRules 的 GrowTypeMaxLevel（>0 时）取较小值。0 表示该转职不能学习。
     */
    public int maxLevelFor(int growType) {
        return maxLevelFor(growType, 0);
    }

    /**
     * 含觉醒阶段（awakening 1..2）的最大等级（A12 SkillLearningMaximum：[second growtype maximum level]）。
     */
    public int maxLevelFor(int growType, int awakening) {
        int m;
        if (hasGrowTypeMaxLevel && growMaxLast) m = growType >= 0 && growType < 5 && growType < growTypeMaxLevels.size() ? growTypeMaxLevels.get(growType) : 0;
        else m = maxLevel;
        if (hasGrowTypeMaxLevel && growType >= 0 && growType < growTypeMaxLevels.size() && growTypeMaxLevels.get(growType) > 0) {
            m = Math.min(m, growTypeMaxLevels.get(growType));
        }
        if (hasSecondGrowTypeMaxLevel && awakening >= 1 && awakening <= 2 && growType >= 0 && growType < 5) {
            int idx = growType * 2 + awakening - 1;
            if (idx < secondGrowTypeMaxLevels.size()) {
                m = Math.max(m, secondGrowTypeMaxLevels.get(idx));
            }
        }
        return Math.max(0, m);
    }

    /** 该转职是否可学习（maxLevelFor(growType) > 0）。 */
    public boolean availableFor(int growType) {
        return maxLevelFor(growType) > 0;
    }

    /**
     * 学习/升级一次消耗的 SP（C# SkillRules.ComputeSpCost）：
     * [purchase cost] × (100 - fitness[growType]) / 100；没有 [purchase cost] 时退回 consumeSp。
     */
    public int spCost(int growType) {
        return spCostAt(growType, 0);
    }

    /**
     * 从 currentLevel 升到下一级消耗的 SP（A12 PrepareSkillLearning：支持多级 [purchase cost] 数组）。
     */
    public int spCostAt(int growType, int currentLevel) {
        int base = purchaseCost;
        if (!purchaseCosts.isEmpty()) {
            int idx = Math.max(0, Math.min(currentLevel, purchaseCosts.size() - 1));
            base = purchaseCosts.get(idx);
        }
        if (base <= 0) return consumeSp;
        int g = growType >= 0 && growType < growTypeFitness.size() ? growTypeFitness.get(growType) : 0;
        if (g < 0 || g >= 100) g = 0;
        return Math.max(0, base * (100 - g) / 100);
    }

    /** 从 currentLevel 升到下一级所需角色等级：requiredLevel + currentLevel × max(1, levelStep)。 */
    public int requiredLevelAt(int currentLevel) {
        return requiredLevel + Math.max(0, currentLevel) * Math.max(1, levelStep);
    }

    /** A12 逐级需求角色等级：requiredLevel + currentLevel × max(0, levelStep)（允许 [required level range] 为 0）。 */
    public int requiredLevelStep(int currentLevel) {
        return requiredLevel + Math.max(0, currentLevel) * Math.max(0, levelStep);
    }

    /**
     * 能否从 currentLevel 学习到下一级（不含前置技能检查，前置请用 {@link #missingPreRequired}）：
     * 剩余 SP ≥ spCost、角色等级 ≥ requiredLevelAt、currentLevel &lt; maxLevelFor。
     */
    public boolean canLearn(int growType, int charLevel, int currentLevel, int sp) {
        return sp >= spCost(growType) && charLevel >= requiredLevelAt(currentLevel) && currentLevel < maxLevelFor(growType);
    }

    /**
     * 检查前置技能：learned 为角色已学技能列表（SkillLevel 或任意带 skillId/level 的对象均可，这里接受 SkillLevel 列表），
     * 返回第一个未满足的前置技能，全部满足返回 null。
     */
    public SkillLevel missingPreRequired(List<SkillLevel> learned) {
        for (SkillLevel pre : preRequired) {
            boolean ok = false;
            if (learned != null) {
                for (SkillLevel s : learned) {
                    if (s != null && s.skillId == pre.skillId && s.level >= pre.level) { ok = true; break; }
                }
            }
            if (!ok) return pre;
        }
        return null;
    }

    /** 按技能编号与等级数组检查前置技能（ids[i] 对应 levels[i]），全部满足返回 true。 */
    public boolean preRequiredMet(List<Integer> ids, List<Integer> levels) {
        for (SkillLevel pre : preRequired) {
            boolean ok = false;
            for (int i = 0; ids != null && levels != null && i < ids.size() && i < levels.size(); i++) {
                if (ids.get(i) != null && ids.get(i) == pre.skillId && levels.get(i) != null && levels.get(i) >= pre.level) { ok = true; break; }
            }
            if (!ok) return false;
        }
        return true;
    }

    @Override
    public String toString() {
        return "SkillDef[" + job + ":" + id + " " + name + "]";
    }
}
