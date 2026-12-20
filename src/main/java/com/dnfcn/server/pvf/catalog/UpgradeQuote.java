package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

/**
 * 某件装备从 currentLevel 强化到 currentLevel+1 的报价与规则（etc/upgrade.etc）。
 * 成功判定（C# HandleUpgradeItem）：{@code random(100000) >= failureProbability} 即成功。
 */
@ScriptExposed
public final class UpgradeQuote {

    /** 当前强化等级。 */
    public final int currentLevel;
    /** 金币费用：round(round([cost][grade] × [type][slot-9]) × [cost weights by rarity][rarity])。 */
    public final long gold;
    /** 失败概率（十万分率，[table] 第 6 列）。 */
    public final long failureProbability;
    /** 成功率（百分比，= (100000 - failureProbability) / 1000）。 */
    public final double successRate;
    /** 失败惩罚：1 保持、2 降级、3 破坏（[table] 第 7 列）。 */
    public final int penalty;
    /** 降级级数（[table] 第 8 列）。 */
    public final int downgrade;
    /** 所需强化材料物品编号（[table] 第 9 列）。 */
    public final long material;
    /** 所需材料数量（[table] 第 10 列）。 */
    public final long materialCount;
    /** 该稀有度的破坏等级（[destroy level by rarity]，-1 表示未配置）。 */
    public final int destroyLevel;
    /** 该稀有度的最大强化等级（[max upgrade level by rarity]，-1 表示未配置）。 */
    public final int maxLevel;
    /** 失败时的最终结果码：达到破坏等级为 3，否则为 penalty（A12 FailureResult）。 */
    public final int failureResult;
    /** 失败后的强化等级（C#：破坏 0，降级 max(0, cur - downgrade)，保持 cur）。 */
    public final int levelAfterFailure;
    /** 达到 [notice] 公告等级（成功后等级 ≥ notice）。 */
    public final boolean notice;

    UpgradeQuote(int currentLevel, long gold, long failure, int penalty, int downgrade, long material, long materialCount,
                 int destroyLevel, int maxLevel, int noticeLevel) {
        this.currentLevel = currentLevel;
        this.gold = gold;
        this.failureProbability = failure;
        this.successRate = (100000 - failure) / 1000.0;
        this.penalty = penalty;
        this.downgrade = downgrade;
        this.material = material;
        this.materialCount = materialCount;
        this.destroyLevel = destroyLevel;
        this.maxLevel = maxLevel;
        this.failureResult = destroyLevel >= 0 && currentLevel >= destroyLevel ? 3 : penalty;
        this.levelAfterFailure = failureResult == 3 ? 0
                : failureResult == 2 ? (downgrade >= currentLevel ? 0 : currentLevel - downgrade) : currentLevel;
        this.notice = noticeLevel >= 0 && currentLevel + 1 >= noticeLevel;
    }

    /** 是否已达最大强化等级（不可再强化）。 */
    public boolean atMax() {
        return maxLevel >= 0 && currentLevel >= maxLevel;
    }

    /** 掷一次强化（ThreadLocalRandom），true = 成功。 */
    public boolean roll() {
        return java.util.concurrent.ThreadLocalRandom.current().nextInt(100000) >= failureProbability;
    }
}
