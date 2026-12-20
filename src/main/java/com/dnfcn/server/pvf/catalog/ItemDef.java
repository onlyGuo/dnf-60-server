package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/**
 * 一个物品（装备 .equ 或可堆叠物品 .stk）的静态定义。
 * <p>
 * 字段含义与 C# ItemService.ItemMeta / ItemRules.ItemCommerceInfo 对齐；规则方法（出售、修理、强化、分解）
 * 移植自 C# Domain/ItemRules.cs（其本身移植自 A12 item_commerce.h / item_disjoint.h / upgrade_rules.h）。
 */
@ScriptExposed
public final class ItemDef {

    /** 物品编号（equipment.lst / stackable.lst 中的编号）。 */
    public final long id;
    /** 中文名称（[name] 引用解析结果），可能为空串。 */
    public final String name;
    /** 说明文本（[explain]，可堆叠物品取 [flavor text]），可能为空串。 */
    public final String explain;
    /** PVF 脚本路径（小写）。 */
    public final String path;
    /** "equipment" 或 "stackable"。 */
    public final String kind;
    /** 分类键，见 {@link ItemCatalog#categories()}。 */
    public final String category;
    /** [equipment type] 原值（去掉反引号，如 "[coat]"）；可堆叠物品为空串。 */
    public final String equipType;
    /** [equipment type] 后面的数字（PVF 原值，含义未确认），无则 -1。 */
    public final int equipTypeCode;
    /** [stackable type] 原值（去掉反引号，如 "[waste]"）；装备为空串。 */
    public final String stackableType;
    /** [stackable type] 后面的数字（PVF 原值），无则 -1。 */
    public final int stackableTypeCode;
    /**
     * 穿戴栏位（客户端 tab=3 的槽位号，按 A12 ReadEquipmentRule / C# 强化逻辑）：
     * 武器 9、称号 10、上衣 11、头肩 12、下装 13、鞋 14、腰带 15、项链 16、手镯 17、戒指 18；
     * 时装 0..8（帽、头发、脸、上衣、下装、鞋、胸、腰、皮肤，属于时装栏）；宠物 19、红/蓝/绿宠物装备 20..22。
     * 非装备或无法穿戴为 -1。
     */
    public final int wearSlot;
    /** 背包页签（C# 行为：全部放在主背包，固定为 0）。 */
    public final int invTab;
    /** 主背包可放置的起始槽位（与 C# ItemMeta.SlotStart 完全一致：装备 9、消耗品 41、材料 73、副职材料 105、任务 137）。 */
    public final int slotStart;
    /** 主背包可放置的结束槽位（与 C# ItemMeta.SlotEnd 一致：40 / 72 / 104 / 136 / 168）。 */
    public final int slotEnd;
    /** A12 物品空间：0 主背包、1 时装栏、7 宠物栏（C# 未实现时装/宠物栏，仅供参考）。 */
    public final int space;
    /** A12 空间内槽位起点（space=0 时同 slotStart）。 */
    public final int spaceSlotStart;
    /** A12 空间内槽位终点（space=0 时同 slotEnd）。 */
    public final int spaceSlotEnd;
    /** 是否任务物品（[stackable type] 含 [quest]）。 */
    public final boolean isQuestItem;
    /** [minimum level]，默认 1。 */
    public final int minLevel;
    /** [rarity]（C# 接受 0..10，默认 0）：0 普通、1 高级、2 稀有、3 神器、4 史诗、5 勇者。 */
    public final int rarity;
    /** [grade]（装备等级档，强化费用/分解额外产出用），默认 0。 */
    public final int grade;
    /** 最大耐久（装备默认 30，PVF [durability] 覆盖；可堆叠物品为 0）。 */
    public final int durability;
    /** [price] NPC 商店购买价（金币），无则 0。 */
    public final long price;
    /** [value] NPC 回收基础价（金币），无则 0（出售规则见 {@link #sellPrice()}）。 */
    public final long value;
    /** [creation rate] 随机掉落权重；时装/宠物/称号恒为 0（C# 规则）。 */
    public final int creationRate;
    /** 堆叠上限：可堆叠物品取 [stack limit]（缺省 1000000，A12 规则），装备为 1。 */
    public final long stackLimit;
    /** 可使用职业（[usable job] 去掉括号，如 "all"、"swordman"、"at gunner"）。 */
    public final List<String> usableJobs;
    /** 可使用职业位掩码（A12：bit0 鬼剑士 … bit6 盗贼，all = 0x7F）。 */
    public final int usableJobMask;
    /** [attach type] 原值（去掉反引号，如 "[free]"、"[trade]"、"[sealing]"），无则空串。 */
    public final String attachType;
    /** [item group name]（去掉反引号），无则空串。 */
    public final String itemGroup;
    /** [weight] 重量（克），无则 0。 */
    public final int weight;
    /** [sub type]，无则 -1。 */
    public final int subType;
    /** 图标 IMG 路径（如 "Item/IconArmor.img"），无则空串。 */
    public final String iconImg;
    /** 图标帧号，无则 -1。 */
    public final int iconFrame;
    /** [impossible contents] 含 disjoint：不可分解。 */
    public final boolean impossibleDisjoint;
    /** 以点券 / 勋章 / 终点币等其它货币计价（[cash]/[medal]/[finish point price] 非 0）。 */
    public final boolean otherCurrency;

    // ---- 规则计算用的原始值（不对 JS 公开） ----
    final boolean hasPrice;
    final boolean hasValue;
    /** [durability] 原值（ReadItemCommerce 语义，缺省 0）。 */
    final int durabilityTag;
    /** [repair price] 原值，无则 -1。 */
    final long repairPrice;
    private final ItemCatalog owner;

    ItemDef(ItemCatalog owner, Parsed p) {
        this.owner = owner;
        this.id = p.id;
        this.name = p.name;
        this.explain = p.explain;
        this.path = p.path;
        this.kind = p.equipment ? "equipment" : "stackable";
        this.category = p.category;
        this.equipType = p.equipType;
        this.equipTypeCode = p.equipTypeCode;
        this.stackableType = p.stackableType;
        this.stackableTypeCode = p.stackableTypeCode;
        this.wearSlot = p.wearSlot;
        this.invTab = 0;
        this.slotStart = p.slotStart;
        this.slotEnd = p.slotEnd;
        this.space = p.space;
        this.spaceSlotStart = p.spaceStart;
        this.spaceSlotEnd = p.spaceEnd;
        this.isQuestItem = p.questItem;
        this.minLevel = p.minLevel;
        this.rarity = p.rarity;
        this.grade = p.grade;
        this.durability = p.durability;
        this.price = p.price;
        this.value = p.value;
        this.creationRate = p.creationRate;
        this.stackLimit = p.stackLimit;
        this.usableJobs = List.copyOf(p.usableJobs);
        this.usableJobMask = p.jobMask;
        this.attachType = p.attachType;
        this.itemGroup = p.itemGroup;
        this.weight = p.weight;
        this.subType = p.subType;
        this.iconImg = p.iconImg;
        this.iconFrame = p.iconFrame;
        this.impossibleDisjoint = p.impossibleDisjoint;
        this.otherCurrency = p.otherCurrency;
        this.hasPrice = p.hasPrice;
        this.hasValue = p.hasValue;
        this.durabilityTag = p.durabilityTag;
        this.repairPrice = p.repairPrice;
    }

    /** 是否装备。 */
    public boolean isEquipment() { return "equipment".equals(kind); }

    /** 是否可堆叠物品。 */
    public boolean isStackable() { return "stackable".equals(kind); }

    /** 稀有度（商业规则用，截断到 0..5，同 C# ReadItemCommerce）。 */
    public int commerceRarity() { return Math.min(5, Math.max(0, rarity)); }

    /** 用于出售/分解的价值：[value]，缺失时退回 [price]（C# ReadItemCommerce）。 */
    public long commerceValue() { return hasValue ? value : (hasPrice ? price : 0); }

    /** 是否能被职业 job（0 鬼剑士 … 6 盗贼）使用。 */
    public boolean usableBy(int job) {
        if (usableJobMask == 0) return true;
        return job >= 0 && job < 7 && (usableJobMask & (1 << job)) != 0;
    }

    /** 满耐久、单个的 NPC 回收价：value × pricetable.tbl [비율] / 1000（缺省比例 200 = 20%）。 */
    public long sellPrice() {
        return sellPrice(durabilityTag, 1);
    }

    /**
     * NPC 回收价（C# ItemRules.ComputeSellValue）：单价 = value × 比例 / 1000，
     * 装备再按 当前耐久 / 最大耐久 折算，最后乘数量，上限 int.MaxValue。
     */
    public long sellPrice(long curDurability, long count) {
        if (count <= 0) return 0;
        long rate = owner.sellRate();
        long unit = commerceValue() * rate / 1000L;
        if (isEquipment() && durabilityTag > 0) {
            long dur = Math.min(Math.max(0, curDurability), durabilityTag);
            unit = unit * dur / durabilityTag;
        }
        long total = unit * count;
        return Math.min(total, Integer.MAX_VALUE);
    }

    /** 修理 durabilityMissing 点耐久的费用（强化 +0）。 */
    public long repairCost(int durabilityMissing) {
        return repairCostAt(durabilityTag - durabilityMissing, 0);
    }

    /**
     * 修理费用（C# ItemRules.ComputeRepairCost）：
     * floor(repair × (grade + 5) / 10) × 0.1 / 最大耐久 × 缺失耐久 × upgrade.etc 强化等级修理倍率。
     * repair 取 [repair price]，缺省依次退回 [value]、[price]。
     */
    public long repairCostAt(int curDurability, int upgrade) {
        int dur = Math.max(0, Math.min(65535, durabilityTag));
        if (!isEquipment() || dur <= 0 || curDurability >= dur) return 0;
        long repair = repairPrice;
        if (repair < 0) repair = hasValue ? value : (hasPrice ? price : 0);
        if (repair <= 0) return 0;
        double rate = owner.repairRate(upgrade);
        double product = (double) repair * (grade + 5);
        double amount = Math.floor(product / 10.0) * 0.1 / dur * (dur - curDurability) * rate;
        if (Double.isNaN(amount) || Double.isInfinite(amount) || amount < 0) return 0;
        return (long) Math.min(amount, Integer.MAX_VALUE);
    }

    /** 能否丢弃/销毁（C# CanDestroyItem：[attach type] 为空或 free/trade/sealing/sealing trade）。 */
    public boolean canDestroy() {
        if (attachType.isEmpty()) return true;
        return attachType.equals("[free]") || attachType.equals("[trade]")
                || attachType.equals("[sealing]") || attachType.equals("[sealing trade]");
    }

    /** 能否在 NPC 处分解（C# CanDisjointItem：装备、可销毁、未禁止分解、非称号）。 */
    public boolean canDisjoint() {
        return isEquipment() && canDestroy() && !impossibleDisjoint
                && !equipType.isEmpty() && !equipType.equals("[title name]");
    }

    /** 强化报价与该级规则（C# UpgradeRulesInfo.Quote）；不可强化返回 null。 */
    public UpgradeQuote upgradeRule(int currentLevel) {
        return owner.upgradeRules().quote(this, currentLevel);
    }

    /** 强化失败结果码（A12 FailureResult）：达到稀有度破坏等级时 3（破坏），否则按该级 [table] 惩罚 1/2/3。 */
    public int upgradeFailureResult(int currentLevel) {
        UpgradeQuote q = upgradeRule(currentLevel);
        return q == null ? 0 : q.failureResult;
    }

    /** 强化失败破坏时的额外补偿个数（A12 UpgradeRules.DestructionBonus），无则 0。 */
    public long upgradeDestructionBonus(int level) {
        return owner.upgradeRules().destructionBonus(grade, commerceRarity(), level);
    }

    /** 分解产出（C# ItemRules.RollDisjoint）；alwaysJackpot 对应 data/disjoint.ini AlwaysJackpot。 */
    public List<ItemCount> rollDisjoint(boolean alwaysJackpot) {
        return owner.disjointRules().roll(this, alwaysJackpot, owner.sellRate());
    }

    @Override
    public String toString() {
        return "ItemDef[" + id + " " + name + " " + category + "]";
    }

    /** 解析中间结果（包内使用）。 */
    static final class Parsed {
        long id;
        String name = "", explain = "", path = "", category = "other";
        boolean equipment;
        String equipType = "", stackableType = "", attachType = "", itemGroup = "", iconImg = "";
        int equipTypeCode = -1, stackableTypeCode = -1, wearSlot = -1;
        int slotStart = 41, slotEnd = 72, space = 0, spaceStart = 41, spaceEnd = 72;
        boolean questItem;
        int minLevel = 1, rarity = 0, grade = 0, durability = 0, creationRate = 0, weight = 0, subType = -1, iconFrame = -1;
        long price = 0, value = 0, stackLimit = 1, repairPrice = -1;
        boolean hasPrice, hasValue, impossibleDisjoint, otherCurrency;
        int durabilityTag = 0, jobMask = 0;
        List<String> usableJobs = new java.util.ArrayList<>();
    }
}
