package com.dnfcn.server.pvf.catalog;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 物品规则表：equipment/pricetable.tbl、etc/upgrade.etc、etc/disjoint.etc 的解析结果（包内使用，不对 JS 公开）。
 * 解析逻辑移植自 C# Domain/ItemRules.cs（ReadSellRate / ReadRepairRates / ReadUpgradeRules / ReadDisjointRules），
 * 以及 A12 upgrade_rules.h 中 C# 未实现的分解补偿规则。
 */
final class ItemRuleTables {

    private ItemRuleTables() {}

    static final String[] RARITY_NAMES = {"`common`", "`uncommon`", "`rare`", "`unique`", "`epic`", "`chronicle`"};

    /** pricetable.tbl [비율] 第一个值（村庄出售比例，千分率），缺省 200。 */
    static long readSellRate(String text) {
        if (text == null) return 200;
        List<String> t = PvfText.tokenize(text);
        for (int i = 0; i + 1 < t.size(); i++) {
            if (t.get(i).equals("[비율]")) {
                Long r = PvfText.toUInt(t.get(i + 1));
                if (r != null && r <= 1000) return r;
            }
        }
        return 200;
    }

    // ------------------------------------------------------------------ 强化

    static final class Upgrade {
        boolean valid;
        int noticeLevel = -1;
        final List<long[]> steps = new ArrayList<>(); // {failure, penalty, downgrade, material, count}
        final float[] rarityCost = new float[6];
        final float[] typeCost = new float[10];
        final long[] costs = new long[100];
        final int[] destroyLevel = {-1, -1, -1, -1, -1, -1};
        final int[] maxLevel = {-1, -1, -1, -1, -1, -1};
        final double[] repairRates = new double[100];
        // A12 分解补偿
        final float[] bonusWeight = new float[6];
        final long[] gradeCorrection = new long[6];
        long bonusMinimumGrade, bonusMinimumUpgrade;

        Upgrade() {
            Arrays.fill(repairRates, 1.0);
        }

        /** C# UpgradeRulesInfo.Quote。 */
        UpgradeQuote quote(ItemDef item, int curLevel) {
            if (!valid || item == null || !item.isEquipment()) return null;
            int slot = item.wearSlot;
            int grade = item.grade;
            int rarity = item.commerceRarity();
            if (grade < 0 || grade >= costs.length || slot < 9 || slot > 18 || curLevel < 0 || curLevel >= steps.size()) return null;
            double byType = Math.floor((double) costs[grade] * typeCost[slot - 9] + 0.5);
            double byRarity = Math.floor(byType * rarityCost[rarity] + 0.5);
            if (Double.isNaN(byRarity) || Double.isInfinite(byRarity) || byRarity < 0 || byRarity > Integer.MAX_VALUE) return null;
            long[] s = steps.get(curLevel);
            return new UpgradeQuote(curLevel, (long) byRarity, s[0], (int) s[1], (int) s[2], s[3], s[4],
                    destroyLevel[rarity], maxLevel[rarity], noticeLevel);
        }

        /** A12 UpgradeRules.DestructionBonus：weight × (level - 常数)²。 */
        long destructionBonus(int grade, int rarity, int level) {
            if (!valid || rarity < 0 || rarity >= 6 || grade < gradeCorrection[rarity]
                    || grade - gradeCorrection[rarity] < bonusMinimumGrade || level <= bonusMinimumUpgrade) return 0;
            double diff = level - bonusMinimumUpgrade;
            double count = diff * diff * bonusWeight[rarity];
            return Double.isFinite(count) && count <= Integer.MAX_VALUE ? (long) count : 0;
        }
    }

    static Upgrade readUpgrade(String text) {
        Upgrade u = new Upgrade();
        if (text == null || text.isEmpty()) return u;
        // [table] 逐行读取：每行第 6..10 列为 失败率/惩罚/降级/材料/材料数。
        // 真实 PVF 每行 10 列（C# 与 A12 均假定 15 列，在本 PVF 上会错位），因此按行解析。
        int ts = PvfText.indexOfIgnoreCase(text, "[table]");
        int te = ts < 0 ? -1 : PvfText.indexOfIgnoreCase(text, "[/table]", ts);
        if (ts >= 0) {
            String block = text.substring(ts + 7, te > ts ? te : text.length());
            for (String raw : PvfText.lines(block)) {
                String line = PvfText.strip(raw);
                if (line.isEmpty()) continue;
                if (line.startsWith("[")) break;
                String[] p = PvfText.split(line);
                if (p.length < 10) continue;
                Long f = PvfText.toLong(p[5]), pen = PvfText.toLong(p[6]), dg = PvfText.toLong(p[7]),
                        mat = PvfText.toLong(p[8]), cnt = PvfText.toLong(p[9]);
                if (f == null || pen == null || dg == null || mat == null || cnt == null) continue;
                u.steps.add(new long[]{f, pen, dg, mat, cnt});
            }
        }
        List<String> t = PvfText.tokenize(text);
        for (int i = 0; i < t.size(); ) {
            String tag = t.get(i++);
            switch (tag) {
                case "[notice]" -> {
                    if (i < t.size()) u.noticeLevel = PvfText.toInt(t.get(i++), -1);
                }
                case "[cost weights by rarity]" -> {
                    for (int k = 0; k < 6 && i < t.size(); k++) u.rarityCost[k] = floatOr(t.get(i++));
                }
                case "[type]" -> {
                    for (int k = 0; k < 10 && i < t.size(); k++) u.typeCost[k] = floatOr(t.get(i++));
                }
                case "[cost]" -> {
                    for (int k = 0; k < 100 && i < t.size(); k++) {
                        Long v = PvfText.toLong(t.get(i++));
                        u.costs[k] = v == null ? 0 : v;
                    }
                }
                case "[repair cost rate by upgrade level]" -> {
                    int n = 0;
                    while (i < t.size() && n < u.repairRates.length && !t.get(i).startsWith("[")) {
                        Float v = PvfText.toFloat(t.get(i++));
                        if (v != null && v >= 0) u.repairRates[n++] = Double.parseDouble(t.get(i - 1));
                    }
                }
                case "[destroy level by rarity]", "[max upgrade level by rarity]", "[correction grade by rarity]",
                     "[upgrade failed bonus weight by rarity]" -> {
                    while (i + 1 < t.size() && t.get(i).startsWith("`")) {
                        int ri = Arrays.asList(RARITY_NAMES).indexOf(t.get(i++));
                        String v = t.get(i++);
                        if (ri < 0) continue;
                        switch (tag) {
                            case "[destroy level by rarity]" -> u.destroyLevel[ri] = PvfText.toInt(v, -1);
                            case "[max upgrade level by rarity]" -> u.maxLevel[ri] = PvfText.toInt(v, -1);
                            case "[correction grade by rarity]" -> u.gradeCorrection[ri] = PvfText.toInt(v, 0);
                            default -> u.bonusWeight[ri] = floatOr(v);
                        }
                    }
                }
                case "[equip level const]" -> {
                    if (i < t.size()) u.bonusMinimumGrade = Math.max(0, PvfText.toInt(t.get(i++), 0));
                }
                case "[upgrade const for bonus item count]" -> {
                    if (i < t.size()) u.bonusMinimumUpgrade = Math.max(0, PvfText.toInt(t.get(i++), 0));
                }
                default -> { }
            }
        }
        u.valid = !u.steps.isEmpty();
        return u;
    }

    private static float floatOr(String s) {
        Float f = PvfText.toFloat(s);
        return f == null ? 0f : f;
    }

    // ------------------------------------------------------------------ 分解

    static final class Disjoint {
        boolean valid;
        long cubeItemId = 3037;
        long divisor = 100;
        final float[] factor = new float[6];
        final float[] jackpotDivisor = new float[6];
        final float[] ordinaryDivisor = new float[6];
        final long[] chance = new long[6];
        @SuppressWarnings("unchecked")
        final List<Long>[] additional = new List[]{new ArrayList<>(), new ArrayList<>(), new ArrayList<>(),
                new ArrayList<>(), new ArrayList<>(), new ArrayList<>()};

        /** C# ItemRules.RollDisjoint。 */
        List<ItemCount> roll(ItemDef item, boolean alwaysJackpot, long sellRate) {
            List<ItemCount> res = new ArrayList<>();
            if (!valid || item == null || !item.canDisjoint() || !(item.hasValue || item.hasPrice)) return res;
            ThreadLocalRandom rng = ThreadLocalRandom.current();
            int rarity = item.commerceRarity();
            long adjusted = item.commerceValue() * 11L / 10L;
            long price = adjusted * sellRate / 1000L;
            double cubeCnt = (double) (price * 1000L / divisor) * factor[rarity] / 1000.0;
            long base = (long) Math.max(1.0, Math.min(Integer.MAX_VALUE, cubeCnt));
            res.add(new ItemCount(cubeItemId, base));
            List<Long> pool = additional[rarity];
            if (!pool.isEmpty() && jackpotDivisor[rarity] > 0f && ordinaryDivisor[rarity] > 0f) {
                long key = pool.get(rng.nextInt(pool.size()));
                boolean jackpot = alwaysJackpot || rng.nextInt(10000) < (int) (chance[rarity] * 100);
                float div = jackpot ? jackpotDivisor[rarity] : ordinaryDivisor[rarity];
                double extraCnt = (double) item.grade / div;
                long extra = (long) Math.max(1.0, Math.min(Integer.MAX_VALUE, extraCnt));
                res.add(new ItemCount(key, extra));
            }
            return res;
        }
    }

    /** C# ItemRules.ReadDisjointRules（逐 token 移植）。 */
    static Disjoint readDisjoint(String text) {
        Disjoint d = new Disjoint();
        if (text == null || text.isEmpty()) return d;
        List<String> t = PvfText.tokenize(text);
        boolean hasBase = false, hasPool = false, hasExtra = false;
        for (int i = 0; i < t.size(); ) {
            String tag = t.get(i++);
            if (tag.equals("[cube index]") && i + 1 < t.size() && t.get(i).equals("`[no element]`")) {
                i++;
                Long c = PvfText.toUInt(t.get(i++));
                if (c != null && c > 0) d.cubeItemId = c;
            } else if (tag.equals("[cube creation const]") && i + 6 < t.size()) {
                Long div = PvfText.toUInt(t.get(i++));
                if (div != null && div > 0) {
                    d.divisor = div;
                    for (int k = 0; k < 6; k++) d.factor[k] = floatOr(t.get(i++));
                    hasBase = true;
                }
            } else if (tag.equals("[additional result]")) {
                for (int k = 0; k < 6 && i < t.size(); k++) {
                    Long cnt = PvfText.toUInt(t.get(i++));
                    if (cnt == null || cnt > 100) break;
                    for (long n = 0; n < cnt && i < t.size(); n++) {
                        Long id = PvfText.toUInt(t.get(i++));
                        if (id != null && id > 0) d.additional[k].add(id);
                    }
                }
                hasPool = true;
            } else if (tag.equals("[additional result const]")) {
                for (int k = 0; k < 6 && i < t.size(); k++) {
                    float jd = floatOr(t.get(i++));
                    d.jackpotDivisor[k] = jd;
                    if (jd != 0f && i + 1 < t.size()) {
                        d.ordinaryDivisor[k] = floatOr(t.get(i++));
                        Long c = PvfText.toUInt(t.get(i++));
                        d.chance[k] = c == null ? 0 : c;
                    }
                }
                hasExtra = true;
            }
        }
        d.valid = d.cubeItemId > 0 && hasBase && hasPool && hasExtra;
        return d;
    }
}
