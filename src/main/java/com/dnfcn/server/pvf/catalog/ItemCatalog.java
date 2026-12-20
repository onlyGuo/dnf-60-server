package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 物品目录 {@code pvf.items}：equipment/equipment.lst + stackable/stackable.lst 下的全部物品。
 * <p>
 * 首次访问时并行解析全部物品脚本并缓存（约 2~4 秒），之后只读，可多线程并发访问。
 * 移植自 C# Pvf/ItemService.cs（ItemMeta、PickRandomEquipment、SearchCatalog）与 Domain/ItemRules.cs。
 */
@ScriptExposed
public final class ItemCatalog {

    /** 分类键 → 中文名（顺序即 categories() 的顺序）。 */
    static final Map<String, String> CATEGORY_NAMES = new LinkedHashMap<>();

    static {
        CATEGORY_NAMES.put("weapon", "武器");
        CATEGORY_NAMES.put("armor", "防具");
        CATEGORY_NAMES.put("accessory", "首饰");
        CATEGORY_NAMES.put("title", "称号");
        CATEGORY_NAMES.put("avatar", "时装");
        CATEGORY_NAMES.put("creature", "宠物");
        CATEGORY_NAMES.put("artifact", "宠物装备");
        CATEGORY_NAMES.put("equipOther", "其它装备");
        CATEGORY_NAMES.put("consumable", "消耗品");
        CATEGORY_NAMES.put("material", "材料");
        CATEGORY_NAMES.put("expertMaterial", "副职业材料");
        CATEGORY_NAMES.put("recipe", "设计图");
        CATEGORY_NAMES.put("quest", "任务物品");
        CATEGORY_NAMES.put("legacy", "礼盒 / 抽奖");
        CATEGORY_NAMES.put("cash", "点券道具");
        CATEGORY_NAMES.put("card", "附魔卡片");
        CATEGORY_NAMES.put("other", "其它");
    }

    private static final String[] WEAR_TYPES = {"[weapon]", "[title name]", "[coat]", "[shoulder]", "[pants]", "[shoes]",
            "[waist]", "[amulet]", "[wrist]", "[ring]"};
    private static final String[] AVATAR_TYPES = {"[hat avatar]", "[hair avatar]", "[face avatar]", "[coat avatar]",
            "[pants avatar]", "[shoes avatar]", "[breast avatar]", "[waist avatar]", "[skin avatar]"};
    private static final String[] CREATURE_TYPES = {"[creature]", "[artifact red]", "[artifact blue]", "[artifact green]"};
    private static final String[] JOB_TAGS = {"[swordman]", "[fighter]", "[gunner]", "[mage]", "[priest]", "[at gunner]", "[thief]"};

    private final PvfService pvf;
    private volatile Data data;

    /** 已解析的全部数据（不可变）。 */
    private static final class Data {
        final Map<Long, ItemDef> byId;
        final List<ItemDef> sorted;
        final List<ItemDef> searchable;
        final Map<Integer, List<ItemDef>> dropPool;
        final long sellRate;
        final ItemRuleTables.Upgrade upgrade;
        final ItemRuleTables.Disjoint disjoint;

        Data(Map<Long, ItemDef> byId, List<ItemDef> sorted, List<ItemDef> searchable, Map<Integer, List<ItemDef>> dropPool,
             long sellRate, ItemRuleTables.Upgrade upgrade, ItemRuleTables.Disjoint disjoint) {
            this.byId = byId;
            this.sorted = sorted;
            this.searchable = searchable;
            this.dropPool = dropPool;
            this.sellRate = sellRate;
            this.upgrade = upgrade;
            this.disjoint = disjoint;
        }
    }

    public ItemCatalog(PvfService pvf) {
        this.pvf = pvf;
    }

    private Data data() {
        Data d = data;
        if (d != null) return d;
        synchronized (this) {
            if (data == null) data = load();
            return data;
        }
    }

    private Data load() {
        long sellRate = ItemRuleTables.readSellRate(PvfText.read(pvf, "equipment/pricetable.tbl"));
        ItemRuleTables.Upgrade upgrade = ItemRuleTables.readUpgrade(PvfText.read(pvf, "etc/upgrade.etc"));
        ItemRuleTables.Disjoint disjoint = ItemRuleTables.readDisjoint(PvfText.read(pvf, "etc/disjoint.etc"));
        List<Map.Entry<Long, String>> jobs = new ArrayList<>();
        Map<Long, Boolean> isEquip = new HashMap<>();
        for (var e : pvf.lst("equipment/equipment.lst").entrySet()) {
            jobs.add(e);
            isEquip.put(e.getKey(), true);
        }
        for (var e : pvf.lst("stackable/stackable.lst").entrySet()) {
            if (isEquip.containsKey(e.getKey())) continue; // 编号冲突时装备优先（C# 先查装备表）
            jobs.add(e);
            isEquip.put(e.getKey(), false);
        }
        List<ItemDef> parsed = jobs.parallelStream()
                .map(e -> parse(e.getKey(), e.getValue(), isEquip.get(e.getKey())))
                .filter(java.util.Objects::nonNull)
                .toList();
        Map<Long, ItemDef> byId = new HashMap<>(parsed.size() * 2);
        for (ItemDef d : parsed) byId.put(d.id, d);
        List<ItemDef> sorted = new ArrayList<>(parsed);
        sorted.sort((a, b) -> Long.compare(a.id, b.id));
        List<ItemDef> searchable = new ArrayList<>();
        Map<Integer, List<ItemDef>> pool = new TreeMap<>();
        for (ItemDef d : sorted) {
            if (!d.name.isEmpty() && !d.name.contains("不使用")) searchable.add(d);
            // C# EnsureEquipPoolBuilt：equipment/character/ 下、非时装、creation rate > 0
            if (d.isEquipment() && d.path.contains("equipment/character/") && !d.path.contains("/avatar/") && d.creationRate > 0) {
                pool.computeIfAbsent(d.rarity, k -> new ArrayList<>()).add(d);
            }
        }
        pool.replaceAll((k, v) -> List.copyOf(v));
        return new Data(Collections.unmodifiableMap(byId), List.copyOf(sorted), List.copyOf(searchable),
                Collections.unmodifiableMap(pool), sellRate, upgrade, disjoint);
    }

    private ItemDef parse(long id, String path, boolean equipment) {
        String text = PvfText.read(pvf, path);
        ItemDef.Parsed p = new ItemDef.Parsed();
        p.id = id;
        p.path = path;
        p.equipment = equipment;
        if (equipment) {
            p.durability = 30;
            p.slotStart = 9;
            p.slotEnd = 40;
            p.stackLimit = 1;
        } else {
            p.stackLimit = 1000000;
        }
        if (text != null) parseTokens(p, PvfText.tokenize(text));
        if (p.name.isEmpty()) {
            String n = pvf.string(equipment ? 3 : 13, "name_" + id);
            if (n != null) p.name = n;
        }
        finish(p);
        return new ItemDef(this, p);
    }

    private void parseTokens(ItemDef.Parsed p, List<String> t) {
        for (int i = 0; i < t.size(); i++) {
            String tag = t.get(i);
            if (!tag.startsWith("[")) continue;
            String lt = tag.toLowerCase(Locale.ROOT);
            String next = i + 1 < t.size() ? t.get(i + 1) : null;
            switch (lt) {
                case "[name]" -> { if (next != null) p.name = PvfText.resolve(pvf, next); }
                case "[explain]" -> { if (next != null && !next.startsWith("[")) p.explain = PvfText.resolve(pvf, next); }
                case "[flavor text]" -> {
                    if (next != null && !next.startsWith("[") && p.explain.isEmpty()) p.explain = PvfText.resolve(pvf, next);
                }
                case "[grade]" -> { Long v = PvfText.toUInt(next); if (v != null) p.grade = v.intValue(); }
                case "[attach type]" -> { if (next != null) p.attachType = PvfText.unquote(next); }
                case "[item group name]" -> { if (next != null) p.itemGroup = PvfText.unquote(next); }
                case "[creation rate]" -> { Integer v = PvfText.toInt(next); if (v != null && v > 0) p.creationRate = v; }
                case "[rarity]" -> { Integer v = PvfText.toInt(next); if (v != null && v >= 0 && v <= 10) p.rarity = v; }
                case "[weight]" -> { Integer v = PvfText.toInt(next); if (v != null) p.weight = v; }
                case "[minimum level]" -> { Integer v = PvfText.toInt(next); if (v != null && v >= 0) p.minLevel = v; }
                case "[sub type]" -> { Integer v = PvfText.toInt(next); if (v != null) p.subType = v; }
                case "[durability]" -> {
                    Integer v = PvfText.toInt(next);
                    if (v != null && v >= 0) {
                        if (p.equipment) p.durability = Math.min(65535, v);
                        p.durabilityTag = Math.min(65535, v);
                    }
                }
                case "[price]" -> {
                    Long v = PvfText.toUInt(next);
                    if (v != null) { p.price = v; p.hasPrice = true; }
                }
                case "[value]" -> {
                    Long v = PvfText.toUInt(next);
                    if (v != null) { p.value = v; p.hasValue = true; }
                }
                case "[repair price]" -> { Integer v = PvfText.toInt(next); if (v != null) p.repairPrice = v; }
                case "[stack limit]" -> {
                    Long v = PvfText.toLong(next);
                    if (!p.equipment && v != null && v > 0 && v <= Integer.MAX_VALUE) p.stackLimit = v;
                }
                case "[icon]" -> {
                    if (next != null && next.startsWith("`") && i + 2 < t.size()) {
                        Integer f = PvfText.toInt(t.get(i + 2));
                        String img = PvfText.unquote(next).replace('\\', '/');
                        if (f != null && f >= 0 && !img.isEmpty()) {
                            p.iconImg = img;
                            p.iconFrame = f;
                        }
                    }
                }
                case "[equipment type]" -> {
                    if (next != null) {
                        p.equipType = PvfText.unquote(next);
                        if (i + 2 < t.size()) {
                            Integer c = PvfText.toInt(t.get(i + 2));
                            if (c != null) p.equipTypeCode = c;
                        }
                    }
                }
                case "[stackable type]" -> {
                    if (next != null) {
                        p.stackableType = PvfText.unquote(next);
                        if (i + 2 < t.size()) {
                            Integer c = PvfText.toInt(t.get(i + 2));
                            if (c != null) p.stackableTypeCode = c;
                        }
                    }
                }
                case "[usable job]" -> {
                    for (int j = i + 1; j < t.size() && !t.get(j).startsWith("["); j++) {
                        String job = PvfText.unquote(t.get(j));
                        if (!job.startsWith("[")) continue;
                        p.usableJobs.add(job.substring(1, job.length() - 1));
                        if (job.equals("[all]")) p.jobMask = 0x7F;
                        else {
                            for (int k = 0; k < JOB_TAGS.length; k++) if (JOB_TAGS[k].equals(job)) p.jobMask |= 1 << k;
                        }
                    }
                }
                case "[impossible contents]" -> {
                    for (int j = i + 1; j < t.size() && t.get(j).startsWith("`"); j++) {
                        if (t.get(j).equals("`disjoint`") || t.get(j).equals("`[disjoint]`")) p.impossibleDisjoint = true;
                    }
                }
                case "[cash]", "[medal]", "[finish point price]" -> {
                    Long v = PvfText.toUInt(next);
                    if (v != null && v != 0) p.otherCurrency = true;
                }
                default -> { }
            }
        }
    }

    /** 根据类型决定分类、槽位与穿戴栏位（C# ItemService + A12 item_definition.h / equipment.h）。 */
    private static void finish(ItemDef.Parsed p) {
        if (p.equipment) {
            String et = p.equipType;
            boolean avatarPath = p.path.contains("/avatar/") || p.path.contains("/creature/");
            boolean avatarOrCreature = avatarPath || et.contains("avatar") || et.contains("creature") || et.contains("title");
            if (avatarOrCreature) p.creationRate = 0;
            p.slotStart = 9;
            p.slotEnd = 40;
            p.space = 0;
            p.spaceStart = 9;
            p.spaceEnd = 40;
            int w = indexOf(WEAR_TYPES, et), a = indexOf(AVATAR_TYPES, et), c = indexOf(CREATURE_TYPES, et);
            if (w >= 0) {
                p.wearSlot = 9 + w;
                p.category = w == 0 ? "weapon" : w == 1 ? "title" : w <= 6 ? "armor" : "accessory";
            } else if (a >= 0) {
                p.wearSlot = a;
                p.category = "avatar";
                p.space = 1;
                p.spaceStart = 0;
                p.spaceEnd = 104;
            } else if (c >= 0) {
                p.wearSlot = 19 + c;
                p.category = c == 0 ? "creature" : "artifact";
                p.space = 7;
                p.spaceStart = c == 0 ? 0 : 140;
                p.spaceEnd = c == 0 ? 139 : 188;
            } else {
                p.category = p.path.contains("/avatar/") ? "avatar" : "equipOther";
            }
        } else {
            String st = "`" + p.stackableType + "`";
            if (st.contains("[material expert job]")) {
                p.slotStart = 105; p.slotEnd = 136; p.category = "expertMaterial";
            } else if (st.contains("[material]") || st.contains("[recipe]") || st.contains("[avatar jewel]")) {
                p.slotStart = 73; p.slotEnd = 104;
                p.category = st.contains("[recipe]") ? "recipe" : "material";
            } else if (st.contains("[quest]")) {
                p.questItem = true;
                p.slotStart = 137; p.slotEnd = 168; p.category = "quest";
            } else {
                p.slotStart = 41; p.slotEnd = 72;
                p.category = stackableCategory(p.stackableType);
            }
            p.space = 0;
            p.spaceStart = p.slotStart;
            p.spaceEnd = p.slotEnd;
            if (p.stackableType.equals("[creature]") || p.stackableType.equals("[feed]")) {
                p.space = 7; p.spaceStart = 189; p.spaceEnd = 237; p.category = "creature";
            }
        }
    }

    private static String stackableCategory(String st) {
        return switch (st) {
            case "[waste]", "[unlimited waste]", "[throw]", "[booster]", "[booster random]", "[expert town potion]",
                 "[global effect]", "[disguise]" -> "consumable";
            case "[quest receive]" -> "quest";
            case "[legacy]", "[stackable legacy]", "[upgradable legacy]", "[random upgradable legacy]",
                 "[random ss upgradable legacy]", "[random goblin upgradable legacy]", "[set]" -> "legacy";
            case "[cera package]", "[cera booster]", "[avatar gift]", "[avatar emblem]", "[contract]" -> "cash";
            case "[enchant waste]" -> "card";
            default -> "other";
        };
    }

    private static int indexOf(String[] arr, String v) {
        for (int i = 0; i < arr.length; i++) if (arr[i].equals(v)) return i;
        return -1;
    }

    // ------------------------------------------------------------------ 包内供规则使用

    long sellRate() { return data().sellRate; }

    double repairRate(int upgrade) {
        double[] r = data().upgrade.repairRates;
        return upgrade >= 0 && upgrade < r.length ? r[upgrade] : 1.0;
    }

    ItemRuleTables.Upgrade upgradeRules() { return data().upgrade; }

    ItemRuleTables.Disjoint disjointRules() { return data().disjoint; }

    /** 预热（构建全部物品索引）。 */
    public void warmUp() { data(); }

    // ------------------------------------------------------------------ 公开 API

    /** 按编号取物品，不存在返回 null。 */
    public ItemDef get(long id) { return data().byId.get(id); }

    /** 物品是否存在（C# ItemExists：编号 0 = 金币，视为存在）。 */
    public boolean exists(long id) { return id == 0 || data().byId.containsKey(id); }

    /** 物品总数（含无名称物品）。 */
    public int size() { return data().byId.size(); }

    /** 全部物品（按编号排序，含无名称/不使用物品）。 */
    public List<ItemDef> all() { return data().sorted; }

    /**
     * 检索物品（C# SearchCatalog 扩展版）：只检索有名称且名称不含“不使用”的物品；
     * query 为空表示不限，否则匹配名称（忽略大小写）或编号（子串）；category 为 null/""/"all" 不限；
     * minLevel / maxLevel / rarity 为 null 或 -1 不限；offset 从 0 开始，limit ≤ 0 时默认 200，最大 1000。
     */
    public List<ItemDef> search(String query, String category, Integer minLevel, Integer maxLevel, Integer rarity,
                                Integer offset, Integer limit) {
        int off = offset == null || offset < 0 ? 0 : offset;
        int lim = limit == null || limit <= 0 ? 200 : Math.min(1000, limit);
        List<ItemDef> out = new ArrayList<>();
        for (ItemDef d : data().searchable) {
            if (!matches(d, query, category, minLevel, maxLevel, rarity)) continue;
            if (off > 0) { off--; continue; }
            out.add(d);
            if (out.size() >= lim) break;
        }
        return out;
    }

    /** 与 search 相同条件的命中总数。 */
    public int count(String query, String category, Integer minLevel, Integer maxLevel, Integer rarity) {
        int n = 0;
        for (ItemDef d : data().searchable) if (matches(d, query, category, minLevel, maxLevel, rarity)) n++;
        return n;
    }

    private static boolean matches(ItemDef d, String query, String category, Integer minLevel, Integer maxLevel, Integer rarity) {
        if (category != null && !category.isBlank() && !category.equalsIgnoreCase("all") && !d.category.equalsIgnoreCase(category.trim())) return false;
        if (minLevel != null && minLevel >= 0 && d.minLevel < minLevel) return false;
        if (maxLevel != null && maxLevel >= 0 && d.minLevel > maxLevel) return false;
        if (rarity != null && rarity >= 0 && d.rarity != rarity) return false;
        if (query != null && !query.isBlank()) {
            String q = query.trim();
            boolean idHit = Long.toString(d.id).contains(q);
            boolean nameHit = d.name.toLowerCase(Locale.ROOT).contains(q.toLowerCase(Locale.ROOT));
            return idHit || nameHit;
        }
        return true;
    }

    /**
     * 随机装备（C# PickRandomEquipment）：从 rarity 起向下逐档尝试，在 [minLv, maxLv] 内按 [creation rate] 加权抽取；
     * 该档无候选时放宽到 [minLv-3, maxLv+2]。均无结果返回 null。
     */
    public ItemDef randomEquipment(int minLv, int maxLv, int rarity) {
        Map<Integer, List<ItemDef>> pool = data().dropPool;
        if (minLv < 1) minLv = 1;
        if (maxLv < minLv) maxLv = minLv;
        ThreadLocalRandom rng = ThreadLocalRandom.current();
        for (int r = rarity; r >= 0; r--) {
            List<ItemDef> bucket = pool.get(r);
            if (bucket == null || bucket.isEmpty()) continue;
            List<ItemDef> cand = new ArrayList<>();
            long total = 0;
            for (ItemDef m : bucket) {
                if (m.minLevel >= minLv && m.minLevel <= maxLv) { cand.add(m); total += Math.max(1, m.creationRate); }
            }
            if (cand.isEmpty()) {
                for (ItemDef m : bucket) {
                    if (m.minLevel >= Math.max(1, minLv - 3) && m.minLevel <= maxLv + 2) { cand.add(m); total += Math.max(1, m.creationRate); }
                }
            }
            if (!cand.isEmpty() && total > 0) {
                long roll = rng.nextLong(total);
                long acc = 0;
                for (ItemDef m : cand) {
                    acc += Math.max(1, m.creationRate);
                    if (roll < acc) return m;
                }
                return cand.get(cand.size() - 1);
            }
        }
        return null;
    }

    /** 分类键列表（weapon / armor / accessory / title / avatar / creature / artifact / equipOther / consumable / material / expertMaterial / recipe / quest / legacy / cash / card / other）。 */
    public List<String> categories() { return List.copyOf(CATEGORY_NAMES.keySet()); }

    /** 分类中文名，未知返回键本身。 */
    public String categoryName(String key) { return CATEGORY_NAMES.getOrDefault(key, key); }

    /** 分类统计（只统计可检索物品）。 */
    public List<CategoryInfo> categoryInfos() {
        Map<String, Integer> counts = new HashMap<>();
        for (ItemDef d : data().searchable) counts.merge(d.category, 1, Integer::sum);
        List<CategoryInfo> out = new ArrayList<>();
        for (var e : CATEGORY_NAMES.entrySet()) out.add(new CategoryInfo(e.getKey(), e.getValue(), counts.getOrDefault(e.getKey(), 0)));
        return out;
    }

    /** NPC 回收比例（pricetable.tbl [비율] 第一个值，千分率）。 */
    public long sellRatePermille() { return sellRate(); }

    /** 强化规则是否可用（etc/upgrade.etc 解析成功）。 */
    public boolean upgradeAvailable() { return data().upgrade.valid; }

    /** 最大可强化步数（[table] 行数）。 */
    public int upgradeSteps() { return data().upgrade.steps.size(); }

    /** 分解规则是否可用（etc/disjoint.etc 解析成功）。 */
    public boolean disjointAvailable() { return data().disjoint.valid; }

    /** 分解基础产物（无属性晶块，默认 3037）。 */
    public long disjointCubeItem() { return data().disjoint.cubeItemId; }

    /** 分类统计项。 */
    @ScriptExposed
    public static final class CategoryInfo {
        /** 分类键。 */
        public final String key;
        /** 中文名。 */
        public final String name;
        /** 可检索物品数。 */
        public final int count;

        CategoryInfo(String key, String name, int count) {
            this.key = key;
            this.name = name;
            this.count = count;
        }
    }
}
