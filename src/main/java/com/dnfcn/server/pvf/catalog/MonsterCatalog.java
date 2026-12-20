package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 怪物与掉落目录 {@code pvf.monsters}：monster/monster.lst 与掉落表
 * etc/itemdropinfo_monseter.etc、itemdropinfo_common.etc、worlddrop.etc、itemdropinfo_clearreward.etc。
 * <p>
 * 逐行移植自 C# Pvf/DropService.cs（RollMonsterDrops、RollClearRewardCardItem、GetGoldCardCost、GetMonsterLevel）。
 * 怪物脚本按需解析并缓存；掉落表首次使用时解析。随机数使用 ThreadLocalRandom。
 */
@ScriptExposed
public final class MonsterCatalog {

    private final PvfService pvf;
    private final ItemCatalog items;
    private final Map<Integer, MonsterDef> cache = new ConcurrentHashMap<>();
    private volatile Tables tables;

    /** 掉落表（C# DropService 的静态字段）。 */
    private static final class Tables {
        final Map<Long, String> paths;
        final List<int[]> probRows = new ArrayList<>(); // min,max,gold,consumable,equip,recipe,artifact
        final Map<Integer, int[]> goldRef = new HashMap<>(); // lv -> {gold, randPct}
        final Map<Integer, int[]> levelRange = new HashMap<>(); // lv -> {-lv, +lv}
        final Map<Integer, List<long[]>> world = new HashMap<>(); // lv -> {itemId, rate}
        final Map<Integer, Long> goldCardCosts = new HashMap<>();
        int[] equipRarity = {6850, 9754, 9999, 10000};
        int[] clearCardRarity = {8000, 9667, 9999, 10000};
        final double[] diffBonus = {1.0, 1.2, 1.4, 1.6};
        final double[] roleBonus = {1.0, 2.0, 3.0, 4.0};

        Tables(Map<Long, String> paths) {
            this.paths = paths;
        }
    }

    public MonsterCatalog(PvfService pvf, ItemCatalog items) {
        this.pvf = pvf;
        this.items = items;
    }

    private Tables tables() {
        Tables t = tables;
        if (t != null) return t;
        synchronized (this) {
            if (tables == null) tables = loadTables();
            return tables;
        }
    }

    private Tables loadTables() {
        Tables t = new Tables(pvf.lst("monster/monster.lst"));
        parseMonsterDrop(t, PvfText.read(pvf, "etc/itemdropinfo_monseter.etc"));
        parseCommonDrop(t, PvfText.read(pvf, "etc/itemdropinfo_common.etc"));
        parseWorldDrop(t, PvfText.read(pvf, "etc/worlddrop.etc"));
        parseClearReward(t, PvfText.read(pvf, "etc/itemdropinfo_clearreward.etc"));
        return t;
    }

    private static void parseMonsterDrop(Tables t, String text) {
        String section = "";
        int rarityRow = 0;
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.startsWith("[")) {
                section = line.toLowerCase(Locale.ROOT);
                rarityRow = 0;
                continue;
            }
            String[] p = PvfText.split(line);
            if (section.equals("[drop prob]") && p.length >= 7) {
                int[] row = new int[7];
                boolean ok = true;
                for (int i = 0; i < 7; i++) { Integer v = PvfText.toInt(p[i]); if (v == null) { ok = false; break; } row[i] = v; }
                if (ok) t.probRows.add(row);
            } else if (section.equals("[basis of rarity dicision]") && p.length >= 4) {
                if (rarityRow == 1) {
                    int[] r = ints(p, 4);
                    if (r != null) t.equipRarity = r;
                }
                rarityRow++;
            } else if (section.equals("[item drop ref table]") && p.length >= 3) {
                int[] r = ints(p, 3);
                if (r != null) t.levelRange.put(r[0], new int[]{r[1], r[2]});
            }
        }
    }

    private static void parseCommonDrop(Tables t, String text) {
        boolean inGold = false;
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (PvfText.startsWithIgnoreCase(line, "[gold drop ref table]")) { inGold = true; continue; }
            if (line.startsWith("[")) { inGold = false; continue; }
            if (inGold) {
                int[] r = ints(PvfText.split(line), 3);
                if (r != null) t.goldRef.put(r[0], new int[]{r[1], r[2]});
            }
        }
    }

    private static void parseWorldDrop(Tables t, String text) {
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty() || line.startsWith("[")) continue;
            String[] p = PvfText.split(line);
            Integer lv = p.length >= 4 ? PvfText.toInt(p[0]) : null;
            if (lv == null) continue;
            List<long[]> list = new ArrayList<>();
            for (int k = 2; k + 1 < p.length; k += 2) {
                if (p[k].equals("-1")) break;
                Long id = PvfText.toUInt(p[k]);
                Integer rate = PvfText.toInt(p[k + 1]);
                if (id != null && rate != null && rate > 0 && id < 2000000) list.add(new long[]{id, rate});
            }
            if (!list.isEmpty()) t.world.put(lv, list);
        }
    }

    private static void parseClearReward(Tables t, String text) {
        String section = "";
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.startsWith("[")) { section = line.toLowerCase(Locale.ROOT); continue; }
            String[] p = PvfText.split(line);
            if (section.equals("[gold card cost table]") && p.length >= 2) {
                Integer lv = PvfText.toInt(p[0]);
                Long cost = PvfText.toUInt(p[1]);
                if (lv != null && cost != null) t.goldCardCosts.put(lv, cost);
            } else if (section.equals("[basis of rarity dicision]") && p.length >= 4) {
                int[] r = ints(p, 4);
                if (r != null) t.clearCardRarity = r;
            }
        }
    }

    private static int[] ints(String[] p, int n) {
        int[] r = new int[n];
        for (int i = 0; i < n; i++) {
            Integer v = PvfText.toInt(p[i]);
            if (v == null) return null;
            r[i] = v;
        }
        return r;
    }

    // ------------------------------------------------------------------ 怪物

    /** 怪物定义；不在 monster.lst 中时返回 exists=false、等级 1 的占位定义（C# 行为）。 */
    public MonsterDef get(int id) {
        return cache.computeIfAbsent(id, this::parseMonster);
    }

    /** 是否存在于 monster.lst。 */
    public boolean exists(int id) {
        return tables().paths.containsKey((long) id);
    }

    /** monster.lst 条目数。 */
    public int size() {
        return tables().paths.size();
    }

    private MonsterDef parseMonster(int id) {
        String path = tables().paths.get((long) id);
        String text = path == null ? null : PvfText.read(pvf, path);
        if (text == null) return new MonsterDef(id, "", path == null ? "" : path, false, 1, 1, List.of(), List.of(), List.of());
        int minL = 1, maxL = 1;
        String name = "";
        List<MonsterDef.DropEntry> drops = new ArrayList<>(), champ = new ArrayList<>();
        List<String> cats = new ArrayList<>();
        boolean inItem = false, inChamp = false, inCat = false;
        List<String> lines = PvfText.lines(text);
        for (int i = 0; i < lines.size(); i++) {
            String line = PvfText.strip(lines.get(i));
            if (line.isEmpty()) continue;
            if (PvfText.startsWithIgnoreCase(line, "[/item]")) { inItem = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/common champion drop item]")) { inChamp = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/category]")) { inCat = false; continue; }
            if (inCat) {
                if (line.startsWith("[")) inCat = false;
                else {
                    for (String s : line.split("`")) {
                        String c = s.trim();
                        if (c.startsWith("[") && c.endsWith("]")) cats.add(c.substring(1, c.length() - 1));
                    }
                    continue;
                }
            }
            if (inItem || inChamp) {
                if (line.startsWith("[")) { inItem = false; inChamp = false; i--; continue; }
                String[] p = PvfText.split(line);
                Long item = p.length >= 2 ? PvfText.toUInt(p[0]) : null;
                Integer prob = p.length >= 2 ? PvfText.toInt(p[1]) : null;
                if (item != null && prob != null && prob > 0) (inItem ? drops : champ).add(new MonsterDef.DropEntry(item, prob));
                continue;
            }
            if (PvfText.startsWithIgnoreCase(line, "[level]")) {
                String rest = line.substring(7).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(++i));
                String[] p = PvfText.split(rest);
                Integer a = p.length >= 1 ? PvfText.toInt(p[0]) : null, b = p.length >= 2 ? PvfText.toInt(p[1]) : null;
                if (a != null && b != null) { minL = Math.max(1, a); maxL = Math.max(minL, b); }
                else if (p.length == 1 && a != null) { minL = Math.max(1, a); maxL = minL; }
            } else if (line.equalsIgnoreCase("[item]")) inItem = true;
            else if (PvfText.startsWithIgnoreCase(line, "[common champion drop item]")) inChamp = true;
            else if (line.equalsIgnoreCase("[category]")) inCat = true;
            else if (PvfText.startsWithIgnoreCase(line, "[name]") && name.isEmpty()) {
                String rest = line.substring(6).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(i + 1));
                name = PvfText.resolve(pvf, PvfText.firstToken(rest));
            }
        }
        return new MonsterDef(id, name, path, true, minL, maxL, drops, champ, cats);
    }

    /**
     * 怪物等级（C# GetMonsterLevel）：fallback 落在 [level] 区间内取 fallback，否则取下限；
     * 未定义的怪物按等级 1 处理（与 C# 一致）。
     */
    public int level(int id, int fallback) {
        MonsterDef d = get(id);
        if (d == null || d.minLevel <= 0) return Math.max(1, fallback);
        if (fallback >= d.minLevel && fallback <= d.maxLevel) return fallback;
        return d.minLevel;
    }

    /** A12 MonsterRole：怪物种类 5..8 映射为 0..3，其余原样。 */
    public int roleOfKind(int kind) {
        return kind >= 5 && kind <= 8 ? kind - 5 : kind;
    }

    // ------------------------------------------------------------------ 掉落

    /**
     * 击杀掉落（C# RollMonsterDrops）。role：0 普通、1 精英、2 超级精英、3 Boss；difficulty：0..3。
     * 依次为：金币（Boss 两堆且概率至少 85%）、.mob [item]（× 难度 × 角色倍率）、精英 [common champion drop item]、
     * worlddrop.etc 消耗品/材料、随机装备（Boss 概率至少 45%）。
     */
    public List<DropRoll> rollDrops(int monsterId, int level, int role, int difficulty) {
        ThreadLocalRandom rng = ThreadLocalRandom.current();
        List<DropRoll> out = new ArrayList<>();
        MonsterDef mob = get(monsterId);
        Tables t = tables();
        int lv = Math.max(1, Math.min(85, level));
        double diffMult = difficulty >= 0 && difficulty < t.diffBonus.length ? t.diffBonus[difficulty] : 1.0;
        double roleMult = role >= 0 && role < t.roleBonus.length ? t.roleBonus[role] : 1.0;
        int[] row = probRow(t, lv);

        int goldProb = (int) Math.round((row != null ? row[2] : 1150) * roleMult);
        if (role == 3) goldProb = Math.max(goldProb, 8500);
        int piles = role == 3 ? 2 : 1;
        for (int p = 0; p < piles; p++) {
            if (rng.nextInt(10000) < goldProb) {
                long g = rollGold(t, lv, roleMult, rng);
                if (g > 0) out.add(new DropRoll(0, g, 0, 0));
            }
        }
        if (mob != null) {
            for (MonsterDef.DropEntry e : mob.items) {
                int prob = (int) Math.round(e.prob * diffMult * roleMult);
                if (prob > 0 && rng.nextInt(10000) < prob && items.exists(e.itemId)) out.add(itemRoll(e.itemId, 1));
            }
            if ((role == 1 || role == 2)) {
                for (MonsterDef.DropEntry e : mob.championItems) {
                    if (e.prob > 0 && rng.nextInt(10000) < e.prob && items.exists(e.itemId)) out.add(itemRoll(e.itemId, 1));
                }
            }
        }
        int consProb = (int) Math.round((row != null ? row[3] : 60) * diffMult * roleMult);
        if (rng.nextInt(10000) < consProb) {
            long w = pickWorld(t, lv, rng);
            if (w != 0) out.add(itemRoll(w, 1));
        }
        int equipProb = (int) Math.round((row != null ? row[4] : 190) * diffMult * roleMult);
        if (role == 3) equipProb = Math.max(equipProb, 4500);
        if (rng.nextInt(10000) < equipProb) {
            int[] win = equipWindow(t, lv);
            int rarity = rollRarity(t.equipRarity, rng);
            ItemDef eq = items.randomEquipment(win[0], win[1], rarity);
            if (eq != null) out.add(new DropRoll(eq.id, 1, eq.durability, eq.rarity));
        }
        return out;
    }

    /**
     * 通关翻牌（C# RollClearRewardCardItem）：等级 = 副本等级 + 难度；免费卡 90%+难度×3%（上限 +9%）出物品，
     * 黄金卡必出物品且普通稀有度有 45% 升为高级；物品 90%（黄金卡 100%）为随机装备，否则 worlddrop 材料 ×2；
     * 都失败时给 1000（野生草莓，不存在则 3037）×2。
     */
    public DropRoll rollClearCard(int dungeonLevel, int difficulty, boolean isGold) {
        ThreadLocalRandom rng = ThreadLocalRandom.current();
        Tables t = tables();
        int lv = Math.max(1, dungeonLevel + difficulty);
        int itemRoll = rng.nextInt(10000);
        int itemChance = 9000 + Math.min(900, difficulty * 300);
        if (isGold) itemChance = 10000;
        if (itemRoll < itemChance) {
            int[] win = equipWindow(t, lv);
            int rarity = rollRarity(t.clearCardRarity, rng);
            if (isGold && rarity == 0 && rng.nextInt(100) < 45) rarity = 1;
            if (rng.nextInt(10000) < 9000 || isGold) {
                ItemDef eq = items.randomEquipment(win[0], win[1], rarity);
                if (eq != null) return new DropRoll(eq.id, 1, eq.durability, eq.rarity);
            }
            long w = pickWorld(t, lv, rng);
            if (w != 0) {
                ItemDef wm = items.get(w);
                return new DropRoll(w, 2, 0, wm == null ? 0 : wm.rarity);
            }
        }
        long fb = items.exists(1000) ? 1000 : 3037;
        return itemRoll(fb, 2);
    }

    /** 黄金卡费用（itemdropinfo_clearreward.etc [gold card cost table]，等级截断到 1..70，缺失时 100 × 等级）。 */
    public long goldCardCost(int dungeonLevel) {
        int lv = Math.max(1, Math.min(70, dungeonLevel));
        Long c = tables().goldCardCosts.get(lv);
        return c != null ? c : 100L * lv;
    }

    /** 掉落装备的等级窗口 [min, max]（itemdropinfo_monseter.etc [item drop ref table]，缺省 ±3）。 */
    public List<Integer> equipLevelWindow(int level) {
        int[] w = equipWindow(tables(), level);
        return List.of(w[0], w[1]);
    }

    /** worlddrop.etc 按等级抽一个世界掉落物品，无结果返回 0。 */
    public long rollWorldDrop(int level) {
        return pickWorld(tables(), level, ThreadLocalRandom.current());
    }

    private DropRoll itemRoll(long id, long count) {
        ItemDef m = items.get(id);
        if (m == null) return new DropRoll(id, count, 0, 0);
        return new DropRoll(id, count, m.isEquipment() ? m.durability : 0, m.rarity);
    }

    private static int[] probRow(Tables t, int lv) {
        for (int[] r : t.probRows) if (lv >= r[0] && lv <= r[1]) return r;
        return t.probRows.isEmpty() ? null : t.probRows.get(t.probRows.size() - 1);
    }

    private static long rollGold(Tables t, int lv, double roleMult, ThreadLocalRandom rng) {
        int base = 18, pct = 15;
        int[] e = t.goldRef.get(lv);
        if (e != null) { base = e[0]; pct = e[1]; }
        else if (!t.goldRef.isEmpty()) base = 18 + lv * 12;
        int delta = Math.max(1, base * pct / 100);
        int rolled = base + rng.nextInt(-delta, delta + 1);
        if (roleMult > 1.0) rolled = (int) Math.round(rolled * Math.min(2.5, 0.75 + 0.35 * roleMult));
        return Math.max(1, rolled);
    }

    private static int[] equipWindow(Tables t, int lv) {
        int[] w = t.levelRange.get(lv);
        if (w != null) {
            int min = Math.max(1, lv - w[0]);
            return new int[]{min, Math.max(min, lv + w[1])};
        }
        return new int[]{Math.max(1, lv - 3), lv + 3};
    }

    private static int rollRarity(int[] th, ThreadLocalRandom rng) {
        int r = rng.nextInt(10000);
        for (int i = 0; i < th.length; i++) if (r < th[i]) return i;
        return 0;
    }

    private long pickWorld(Tables t, int lv, ThreadLocalRandom rng) {
        List<long[]> list = null;
        for (int probe = lv; probe >= 1; probe--) {
            list = t.world.get(probe);
            if (list != null && !list.isEmpty()) break;
        }
        if (list == null || list.isEmpty()) return 0;
        long total = 0;
        for (long[] e : list) total += e[1];
        if (total <= 0) return 0;
        long roll = rng.nextLong(total), acc = 0;
        for (long[] e : list) {
            acc += e[1];
            if (roll < acc && items.exists(e[0])) return e[0];
        }
        return 0;
    }
}
