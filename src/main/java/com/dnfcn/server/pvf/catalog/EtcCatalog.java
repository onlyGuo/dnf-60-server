package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.List;

/**
 * 杂项 PVF 规则目录 {@code pvf.etc}：教程副本、教程奖励（etc/serverparameter.etc [escalade tutorial reward]）、
 * 经验参数（serverparameter.etc，A12 experience_parameters.h）。
 */
@ScriptExposed
public final class EtcCatalog {

    /** C# 使用的教程副本编号（ChannelServerHandler 硬编码 10000）。 */
    public static final int CS_TUTORIAL_DUNGEON = 10000;
    /** C# 使用的教程地图编号（61000 = Tutorial/tutorial.map）。 */
    public static final int CS_TUTORIAL_MAP = 61000;

    private final PvfService pvf;
    private final DungeonCatalog dungeons;
    private volatile List<TutorialReward> tutorialRewards;
    private volatile ExpParameters expParameters;

    public EtcCatalog(PvfService pvf, DungeonCatalog dungeons) {
        this.pvf = pvf;
        this.dungeons = dungeons;
    }

    /** A12 LoadTutorialDungeon：dungeon.lst 中 Tutorial/Tutorial.dgn 的编号，找不到返回 C# 的 10000。 */
    public int tutorialDungeonId() {
        int id = dungeons.idByPath("tutorial/tutorial.dgn");
        return id >= 0 ? id : CS_TUTORIAL_DUNGEON;
    }

    /** A12 ParseTutorialRewards：[escalade tutorial reward] 每行 "教程序号 物品编号 数量"（物品 0 = 金币）。 */
    public List<TutorialReward> tutorialRewards() {
        List<TutorialReward> r = tutorialRewards;
        if (r != null) return r;
        List<TutorialReward> out = new ArrayList<>();
        String text = PvfText.read(pvf, "etc/serverparameter.etc");
        if (text != null) {
            int b = text.indexOf("[escalade tutorial reward]");
            int e = b < 0 ? -1 : text.indexOf("[/escalade tutorial reward]", b);
            if (b >= 0 && e > b) {
                for (String raw : PvfText.lines(text.substring(b + "[escalade tutorial reward]".length(), e))) {
                    String[] p = PvfText.split(PvfText.strip(raw));
                    if (p.length < 3) continue;
                    Long t = PvfText.toLong(p[0]), i = PvfText.toLong(p[1]), c = PvfText.toLong(p[2]);
                    if (t != null && i != null && c != null) out.add(new TutorialReward(t.intValue(), i, c));
                }
            }
        }
        tutorialRewards = r = List.copyOf(out);
        return r;
    }

    /** A12 ParseExperienceParameters：serverparameter.etc 中的经验与 COF 参数。 */
    public ExpParameters expParameters() {
        ExpParameters p = expParameters;
        if (p != null) return p;
        p = new ExpParameters(DungeonCatalog.fields(PvfText.read(pvf, "etc/serverparameter.etc")));
        expParameters = p;
        return p;
    }

    /** 教程奖励。 */
    @ScriptExposed
    public static final class TutorialReward {
        /** 教程序号。 */
        public final int tutorialIndex;
        /** 物品编号，0 = 金币。 */
        public final long itemId;
        /** 数量。 */
        public final long count;

        TutorialReward(int tutorialIndex, long itemId, long count) {
            this.tutorialIndex = tutorialIndex;
            this.itemId = itemId;
            this.count = count;
        }
    }

    /** serverparameter.etc 经验参数（A12 ExperienceParameters）。 */
    @ScriptExposed
    public static final class ExpParameters {
        /** [clear exp bonusrate]。 */
        public final double clear;
        /** [monster exp bonusrate]。 */
        public final double monster;
        /** [party user number exp bonusrate]（1..4 人）。 */
        public final List<Double> party;
        /** [dungeon difficulty exp bonusrate]（普通..王者）。 */
        public final List<Double> difficulty;
        /** [clear rank exp bonusrate]（B、A、S、SS、SSS）。 */
        public final List<Double> rank;
        /** [drop bonusrate of monster kind]（4 项，可能为空）。 */
        public final List<Double> monsterKind;
        /** [increase abuse point]。 */
        public final long cofIncrease;
        /** [decrease abuse point]。 */
        public final long cofDecrease;
        /** [abuse point penalty]（COF 阈值）。 */
        public final long cofThreshold;
        /** [decrease experience point]。 */
        public final long cofExpDecrease;

        ExpParameters(java.util.Map<String, List<String>> f) {
            this.clear = first(f.get("[clear exp bonusrate]"), 1.0);
            this.monster = first(f.get("[monster exp bonusrate]"), 1.0);
            this.party = list(f.get("[party user number exp bonusrate]"), 4);
            this.difficulty = list(f.get("[dungeon difficulty exp bonusrate]"), 4);
            this.rank = list(f.get("[clear rank exp bonusrate]"), 5);
            this.monsterKind = list(f.get("[drop bonusrate of monster kind]"), 4);
            this.cofIncrease = (long) first(f.get("[increase abuse point]"), 0);
            this.cofDecrease = (long) first(f.get("[decrease abuse point]"), 0);
            this.cofThreshold = (long) first(f.get("[abuse point penalty]"), 0);
            this.cofExpDecrease = (long) first(f.get("[decrease experience point]"), 0);
        }

        private static double first(List<String> l, double def) {
            if (l == null || l.isEmpty()) return def;
            Float v = PvfText.toFloat(l.get(0));
            return v == null ? def : Double.parseDouble(l.get(0));
        }

        private static List<Double> list(List<String> l, int n) {
            List<Double> out = new ArrayList<>();
            if (l == null) return out;
            for (int i = 0; i < l.size() && out.size() < n; i++) {
                Float v = PvfText.toFloat(l.get(i));
                if (v == null) break;
                out.add(Double.parseDouble(l.get(i)));
            }
            return out;
        }
    }
}
