package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 职业目录 {@code pvf.jobs}：职业 .chr、经验表 character/exptable.tbl、各职业技能列表。
 * <p>
 * 移植自 C# Pvf/CharacterService.cs、Domain/SkillRules.cs、ChannelServerHandler.BuildPvfStatBlob，
 * 以及 A12 experience_levels.h（等级上限 60、ExperienceLevel、CappedExperienceGain）。
 */
@ScriptExposed
public final class JobCatalog {

    /** A12 / C# 角色等级上限。 */
    public static final int LEVEL_LIMIT = 60;

    private static final String[] STAT_TAGS = {"[HP MAX]", "[MP MAX]", "[physical attack]", "[physical defense]",
            "[magical attack]", "[magical defense]", "[fire resistance]", "[water resistance]", "[dark resistance]",
            "[light resistance]", "[inventory limit]", "[HP regen speed]", "[MP regen speed]", "[move speed]",
            "[attack speed]", "[cast speed]", "[hit recovery]", "[jump power]", "[weight]"};
    /** C# BuildPvfStatBlob 的初值回退。 */
    private static final float[] INIT_DEFAULT = {180f, 140f, 20f, 20f, 15f, 15f, 0f, 0f, 0f, 0f, 40000f, 0f, 50f,
            850f, 850f, 700f, 600f, 430f, 68000f};
    /** C# BuildPvfStatBlob 的成长回退（只对按等级成长的项有意义）。 */
    private static final float[] GROW_DEFAULT = {45f, 25f, 2f, 2f, 1.5f, 1.5f, 0f, 0f, 0f, 0f, 300f, 0f, 2.5f,
            0f, 0f, 0f, 1.5f, 0f, 0f};
    private static final String[] FALLBACK_CHR = {"character/swordman/swordman.chr", "character/fighter/fighter.chr",
            "character/gunner/gunner.chr", "character/mage/mage.chr", "character/priest/priest.chr"};
    private static final String[] FALLBACK_SKILL = {"skill/swordmanskill.lst", "skill/fighterskill.lst",
            "skill/gunnerskill.lst", "skill/mageskill.lst", "skill/priestskill.lst"};

    private final PvfService pvf;
    private volatile Map<Integer, JobDef> jobs;
    private volatile List<Long> thresholds;
    private final Map<Integer, Map<Integer, SkillDef>> skillCache = new ConcurrentHashMap<>();
    private final Map<String, JobStats> statCache = new ConcurrentHashMap<>();
    private final Map<String, List<SkillLevel>> defaultCache = new ConcurrentHashMap<>();
    private final Map<Integer, String> chrText = new ConcurrentHashMap<>();

    public JobCatalog(PvfService pvf) {
        this.pvf = pvf;
    }

    // ------------------------------------------------------------------ 职业

    private Map<Integer, JobDef> jobs() {
        Map<Integer, JobDef> j = jobs;
        if (j != null) return j;
        synchronized (this) {
            if (jobs == null) jobs = loadJobs();
            return jobs;
        }
    }

    private Map<Integer, JobDef> loadJobs() {
        Map<Integer, String> paths = new TreeMap<>();
        pvf.lst("character/character.lst").forEach((k, v) -> { if (v.endsWith(".chr")) paths.put(k.intValue(), v); });
        if (paths.isEmpty()) for (int i = 0; i < FALLBACK_CHR.length; i++) paths.put(i, FALLBACK_CHR[i]);
        Map<Integer, JobDef> out = new LinkedHashMap<>();
        for (var e : paths.entrySet()) {
            int job = e.getKey();
            String text = PvfText.read(pvf, e.getValue());
            if (text == null) continue;
            List<String> t = PvfText.tokenize(text);
            String tag = "";
            List<String> names = new ArrayList<>();
            for (int i = 0; i < t.size(); i++) {
                String k = t.get(i).toLowerCase(Locale.ROOT);
                if (k.equals("[job]") && i + 1 < t.size() && tag.isEmpty()) {
                    String v = PvfText.unquote(t.get(i + 1));
                    tag = v.startsWith("[") && v.endsWith("]") ? v.substring(1, v.length() - 1) : v;
                } else if (k.equals("[growtype name]") && names.isEmpty()) {
                    for (int j = i + 1; j < t.size() && t.get(j).startsWith("<"); j++) names.add(PvfText.resolve(pvf, t.get(j)));
                }
            }
            String skl = job < FALLBACK_SKILL.length ? FALLBACK_SKILL[job] : "skill/" + tag.replace(" ", "") + "skill.lst";
            if (!pvf.exists(skl)) skl = "skill/" + tag.replace(" ", "") + "skill.lst";
            out.put(job, new JobDef(job, tag, names.isEmpty() ? tag : names.get(0), e.getValue(), names, skl));
        }
        return Collections.unmodifiableMap(out);
    }

    /** 职业定义，不存在返回 null。 */
    public JobDef get(int job) { return jobs().get(job); }

    /** 全部职业（按编号）。 */
    public List<JobDef> all() { return List.copyOf(jobs().values()); }

    /** .chr 原文（CP949）；未知职业用鬼剑士（C# GetJobChrPath 默认）。 */
    private String chr(int job) {
        return chrText.computeIfAbsent(job, j -> {
            JobDef d = get(j);
            String p = d != null ? d.path : FALLBACK_CHR[0];
            String t = PvfText.read(pvf, p);
            return t == null ? "" : t;
        });
    }

    // ------------------------------------------------------------------ 属性

    /**
     * 基础属性（C# BuildPvfStatBlob）：[initial value] 切片（到第一个 "[growtype " 为止）的初值
     * + (level-1) × "[growtype growType+1]" 切片（到下一个 "[growtype " 为止）的成长值。结果缓存。
     */
    public JobStats stats(int job, int growType, int level) {
        String key = job + ":" + growType + ":" + level;
        return statCache.computeIfAbsent(key, k -> buildStats(job, growType, level));
    }

    private JobStats buildStats(int job, int growType, int level) {
        String txt = chr(job);
        int initIdx = PvfText.indexOfIgnoreCase(txt, "[initial value]");
        int firstGrow = PvfText.indexOfIgnoreCase(txt, "[growtype ");
        String init = txt;
        if (initIdx >= 0) init = firstGrow > initIdx ? txt.substring(initIdx, firstGrow) : txt.substring(initIdx);
        else if (firstGrow > 0) init = txt.substring(0, firstGrow);
        String growTag = "[growtype " + (growType + 1) + "]";
        int gi = PvfText.indexOfIgnoreCase(txt, growTag);
        String grow = gi >= 0 ? txt.substring(gi) : "";
        int next = grow.length() > growTag.length() ? PvfText.indexOfIgnoreCase(grow, "[growtype ", growTag.length()) : -1;
        if (next > 0) grow = grow.substring(0, next);
        float[] iv = new float[STAT_TAGS.length], gv = new float[STAT_TAGS.length];
        for (int i = 0; i < STAT_TAGS.length; i++) {
            iv[i] = chrTag(init, STAT_TAGS[i], INIT_DEFAULT[i]);
            gv[i] = chrTag(grow, STAT_TAGS[i], GROW_DEFAULT[i]);
        }
        float jumpSpeed = chrTag(init, "[jump speed]", 0f);
        return new JobStats(job, growType, level, iv, gv, jumpSpeed);
    }

    /** C# ParseChrTag：第一次出现的标签到行尾整体按浮点解析，失败用回退值。 */
    private static float chrTag(String txt, String tag, float fallback) {
        int idx = PvfText.indexOfIgnoreCase(txt, tag);
        if (idx < 0) return fallback;
        int start = idx + tag.length();
        int end = start;
        while (end < txt.length() && txt.charAt(end) != '\r' && txt.charAt(end) != '\n') end++;
        Float v = PvfText.toFloat(txt.substring(start, end).trim());
        return v == null ? fallback : v;
    }

    // ------------------------------------------------------------------ 经验

    private List<Long> thresholds() {
        List<Long> t = thresholds;
        if (t != null) return t;
        synchronized (this) {
            if (thresholds == null) {
                List<Long> list = new ArrayList<>();
                for (String raw : PvfText.lines(PvfText.read(pvf, "character/exptable.tbl"))) {
                    Long v = PvfText.toLong(PvfText.strip(raw));
                    if (v != null && v >= 0 && v <= 0xFFFFFFFFL) list.add(v);
                }
                if (list.isEmpty()) list.addAll(List.of(1000L, 2653L, 5543L, 10575L));
                thresholds = List.copyOf(list);
            }
            return thresholds;
        }
    }

    /** exptable.tbl 原始阈值（C# GetExpTable）：第 i 项 = 升到 i+2 级所需的累计经验。 */
    public List<Long> expThresholds() { return thresholds(); }

    /** 累计经验表，下标 = 等级：[0]=0、[1]=0、[n]=达到 n 级所需累计经验（n ≥ 2）。 */
    public List<Long> expTable() {
        List<Long> t = thresholds();
        List<Long> out = new ArrayList<>(t.size() + 2);
        out.add(0L);
        out.add(0L);
        out.addAll(t);
        return out;
    }

    /** 达到 level 级所需累计经验（1 级为 0；超出表返回最后一项）。 */
    public long expForLevel(int level) {
        if (level <= 1) return 0;
        List<Long> t = thresholds();
        int i = Math.min(level - 2, t.size() - 1);
        return t.get(i);
    }

    /** 累计经验对应等级（A12 ExperienceLevel：1 + 不大于 exp 的阈值个数，上限 60）。 */
    public int levelForExp(long exp) {
        int n = 0;
        for (long v : thresholds()) { if (v <= exp) n++; else break; }
        return Math.min(LEVEL_LIMIT, 1 + n);
    }

    /** C# CharacterService.NormalizeLevel：从当前等级按经验连续升级，返回新等级（上限 60）。 */
    public int normalizeLevel(int level, long exp) {
        List<Long> t = thresholds();
        int lv = Math.max(1, level);
        while (lv - 1 < t.size() && lv < LEVEL_LIMIT && exp >= t.get(lv - 1)) lv++;
        return lv;
    }

    /** 等级上限（60）。 */
    public int maxLevel() { return LEVEL_LIMIT; }

    /** A12 CappedExperienceGain：满级不再获得经验，最后一级的溢出经验丢弃。 */
    public long cappedExpGain(int level, long current, long requested) {
        if (level >= LEVEL_LIMIT) return 0;
        List<Long> t = thresholds();
        if (t.size() < LEVEL_LIMIT - 1) return requested;
        long cap = t.get(LEVEL_LIMIT - 2);
        return current >= cap ? 0 : Math.min(requested, cap - current);
    }

    // ------------------------------------------------------------------ 技能

    private Map<Integer, SkillDef> skillMap(int job) {
        return skillCache.computeIfAbsent(job, this::loadSkills);
    }

    private Map<Integer, SkillDef> loadSkills(int job) {
        JobDef d = get(job);
        String lst = d != null ? d.skillListPath : FALLBACK_SKILL[0];
        Map<Integer, SkillDef> out = new TreeMap<>();
        for (var e : pvf.lst(lst).entrySet()) {
            long id = e.getKey();
            if (id < 0 || id > 255) continue;
            SkillDef s = parseSkill((int) id, job, e.getValue());
            if (s != null) out.put((int) id, s);
        }
        return Collections.unmodifiableMap(out);
    }

    private SkillDef parseSkill(int id, int job, String path) {
        String text = PvfText.read(pvf, path);
        if (text == null) return null;
        List<String> t = PvfText.tokenize(text);
        String name = "", type = "", iconImg = "";
        int skillClass = 0, reqLv = 1, step = 0, maxLv = 20, purchase = 0, consume = 20, iconFrame = -1;
        boolean hasGrow = false, growLast = false, hasSecondGrow = false;
        List<Integer> growMax = new ArrayList<>(List.of(1, 1, 1, 1, 1));
        List<Integer> secondGrowMax = new ArrayList<>(Collections.nCopies(10, 0));
        List<Integer> fitness = new ArrayList<>(List.of(0, 0, 0, 0, 0));
        List<Integer> purchaseCosts = new ArrayList<>();
        List<SkillLevel> pre = new ArrayList<>();
        for (int i = 0; i < t.size(); i++) {
            String k = t.get(i).toLowerCase(Locale.ROOT);
            if (!k.startsWith("[")) continue;
            String next = i + 1 < t.size() ? t.get(i + 1) : null;
            Integer v = PvfText.toInt(next);
            switch (k) {
                case "[name]" -> { if (next != null && name.isEmpty()) name = PvfText.resolve(pvf, next); }
                case "[type]" -> { if (next != null && type.isEmpty()) type = PvfText.unquote(next); }
                case "[skill class]" -> { if (v != null) skillClass = Math.max(0, Math.min(4, v)); }
                case "[required level]" -> { if (v != null) reqLv = Math.max(1, v); }
                case "[required level range]" -> { if (v != null) step = Math.max(0, v); }
                case "[purchase cost]" -> {
                    if (v != null && v >= 0) {
                        purchase = v;
                        consume = v;
                        purchaseCosts.clear();
                        for (int c = i + 1; c < t.size(); c++) {
                            String cs = t.get(c);
                            if (cs.startsWith("[")) break;
                            Integer cv = PvfText.toInt(cs);
                            if (cv != null && cv >= 0) purchaseCosts.add(cv);
                        }
                    }
                }
                case "[consume sp]" -> { if (v != null && v >= 0) consume = v; }
                case "[maximum level]" -> { if (v != null && v >= 1) { maxLv = v; growLast = false; } }
                case "[growtype maximum level]" -> {
                    hasGrow = true;
                    growLast = true;
                    for (int g = 0; g < 5 && i + 1 + g < t.size(); g++) {
                        String s = t.get(i + 1 + g);
                        if (s.startsWith("[")) break;
                        Integer gv = PvfText.toInt(s);
                        growMax.set(g, gv == null ? 0 : gv);
                    }
                }
                case "[second growtype maximum level]" -> {
                    hasSecondGrow = true;
                    for (int g = 0; g < 10 && i + 1 + g < t.size(); g++) {
                        String s = t.get(i + 1 + g);
                        if (s.startsWith("[")) break;
                        Integer gv = PvfText.toInt(s);
                        secondGrowMax.set(g, gv == null ? 0 : gv);
                    }
                }
                case "[growtype fitness]" -> {
                    for (int g = 0; g < 5 && i + 1 + g < t.size(); g++) {
                        String s = t.get(i + 1 + g);
                        if (s.startsWith("[")) break;
                        Integer gv = PvfText.toInt(s);
                        if (gv != null) fitness.set(g, gv);
                    }
                }
                case "[pre required skill]" -> {
                    for (int j = i + 1; j + 1 < t.size(); j += 2) {
                        if (t.get(j).startsWith("[") || t.get(j + 1).startsWith("[")) break;
                        Integer pid = PvfText.toInt(t.get(j)), plv = PvfText.toInt(t.get(j + 1));
                        if (pid != null && plv != null && pid > 0 && pid <= 255 && plv > 0 && plv <= 255) pre.add(new SkillLevel(pid, plv));
                    }
                }
                case "[icon]" -> {
                    if (iconImg.isEmpty() && next != null && next.startsWith("`") && i + 2 < t.size()) {
                        Integer f = PvfText.toInt(t.get(i + 2));
                        if (f != null) { iconImg = PvfText.unquote(next); iconFrame = f; }
                    }
                }
                default -> { }
            }
        }
        return new SkillDef(id, job, name, path, type, skillClass, reqLv, step, maxLv, hasGrow, growMax,
                hasSecondGrow, secondGrowMax, fitness, purchase, purchaseCosts, consume, pre, iconImg, iconFrame, growLast);
    }

    /** C# SkillMeta.MaxLevel（GetSkillMeta 的转职最大等级，不含 SkillRules 的二次限制）。 */
    private static int metaMaxLevel(SkillDef s, int growType) {
        if (s.hasGrowTypeMaxLevel && s.growMaxLast) {
            return growType >= 0 && growType < 5 ? s.growTypeMaxLevels.get(growType) : 0;
        }
        return s.maxLevel;
    }

    /** 职业全部技能（按编号）。 */
    public List<SkillDef> skills(int job) { return List.copyOf(skillMap(job).values()); }

    /** 职业某转职可学习的技能（maxLevelFor(growType) &gt; 0）。 */
    public List<SkillDef> skillsFor(int job, int growType) {
        List<SkillDef> out = new ArrayList<>();
        for (SkillDef s : skillMap(job).values()) if (s.availableFor(growType)) out.add(s);
        return out;
    }

    /** 技能定义，不在该职业技能列表中返回 null（C# meta.Exists = false）。 */
    public SkillDef skill(int job, int skillId) { return skillMap(job).get(skillId); }

    /** .chr [initial value] 中 [skill] 块的原始列表（未过滤）。 */
    public List<SkillLevel> initialSkills(int job) {
        List<SkillLevel> out = new ArrayList<>();
        boolean inInit = false, inSkill = false;
        for (String raw : PvfText.lines(chr(job))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.equalsIgnoreCase("[initial value]")) { inInit = true; continue; }
            if (!inInit) continue;
            if (PvfText.startsWithIgnoreCase(line, "[growtype ")) break;
            if (line.equalsIgnoreCase("[skill]")) { inSkill = true; continue; }
            if (line.equalsIgnoreCase("[/skill]")) { inSkill = false; continue; }
            if (inSkill) {
                String[] p = PvfText.split(line);
                Integer sid = p.length >= 2 ? PvfText.toInt(p[0]) : null, slv = p.length >= 2 ? PvfText.toInt(p[1]) : null;
                if (sid != null && slv != null && sid >= 0 && sid <= 255 && slv >= 0 && slv <= 255) out.add(new SkillLevel(sid, slv));
            }
        }
        return out;
    }

    /**
     * 新建角色自带技能（C# CharacterService.GetDefaultSkills + SqliteDb.GetCharacSkills 槽位规则）：
     * [initial value] 的 [skill] 中等级 &gt; 0、非 169、主动、该转职最大等级 &gt; 0、需求等级 ≤ 1 的技能以 1 级加入；
     * 最后保证包含后跳 169（命令技能，不占快捷栏）。slot：列表前 6 项且非 169 为下标，否则 255。
     */
    public List<SkillLevel> defaultSkills(int job, int growType) {
        return defaultCache.computeIfAbsent("d:" + job + ":" + growType, k -> {
            List<Integer> ids = new ArrayList<>();
            for (SkillLevel s : initialSkills(job)) {
                if (s.level <= 0 || s.skillId == 169) continue;
                SkillDef meta = skill(job, s.skillId);
                if (meta != null && meta.isActive && metaMaxLevel(meta, growType) > 0 && meta.requiredLevel <= 1) ids.add(s.skillId);
            }
            if (!ids.contains(169)) ids.add(169);
            List<SkillLevel> out = new ArrayList<>();
            for (int i = 0; i < ids.size(); i++) {
                int sid = ids.get(i);
                out.add(new SkillLevel(sid, 1, sid != 169 && i < 6 ? i : 255));
            }
            return List.copyOf(out);
        });
    }

    /**
     * 转职获得的技能（C# GetGrowTypeSkills）：.chr "[growtype growType+1]" 段内 [skill] 块中等级 &gt; 0 的项；
     * growType 0 返回空列表。
     */
    public List<SkillLevel> growTypeSkills(int job, int growType) {
        return defaultCache.computeIfAbsent("g:" + job + ":" + growType, k -> {
            List<SkillLevel> out = new ArrayList<>();
            if (growType == 0) return List.of();
            String target = "[growtype " + (growType + 1) + "]";
            boolean inGrow = false, inSkill = false;
            for (String raw : PvfText.lines(chr(job))) {
                String line = PvfText.strip(raw);
                if (line.isEmpty()) continue;
                if (line.equalsIgnoreCase(target)) { inGrow = true; continue; }
                if (!inGrow) continue;
                if (PvfText.startsWithIgnoreCase(line, "[growtype ")) break;
                if (line.equalsIgnoreCase("[skill]")) { inSkill = true; continue; }
                if (line.equalsIgnoreCase("[/skill]")) break;
                if (inSkill) {
                    String[] p = PvfText.split(line);
                    Integer sid = p.length >= 2 ? PvfText.toInt(p[0]) : null, slv = p.length >= 2 ? PvfText.toInt(p[1]) : null;
                    if (sid != null && slv != null && sid >= 0 && sid <= 255 && slv > 0 && slv <= 255) out.add(new SkillLevel(sid, slv));
                }
            }
            return List.copyOf(out);
        });
    }

    /**
     * 学习新技能时分配的快捷栏槽位（C# HandleLearnSkillEnhanced）：主动技能且非 169、编号 &lt; 200 时，
     * 先找 0..5 中空闲槽，再按 [skill class] 找调色板槽（{@link #paletteSlot}）；其余返回 255（不入栏）。
     * occupied 为已占用的槽位列表。
     */
    public int assignLearnSlot(int job, int skillId, List<Integer> occupied) {
        SkillDef s = skill(job, skillId);
        if (s == null || !s.isActive || skillId == 169 || skillId >= 200) return 255;
        Set<Integer> used = toSet(occupied);
        for (int i = 0; i < 6; i++) if (!used.contains(i)) return i;
        return paletteSlot(s.skillClass, occupied);
    }

    /**
     * 转职 / 任务奖励发放技能时的槽位（C# HandleQuestComplete 转职分支）：主动、非 169、编号 &lt; 200 时取 0..11 中第一个空闲槽，
     * 否则 255。
     */
    public int assignGrantSlot(int job, int skillId, List<Integer> occupied) {
        SkillDef s = skill(job, skillId);
        if (s == null || !s.isActive || skillId == 169 || skillId >= 200) return 255;
        Set<Integer> used = toSet(occupied);
        for (int i = 0; i < 12; i++) if (!used.contains(i)) return i;
        return 255;
    }

    /** C# SkillRules.FindPaletteSlot：分组 cls 的调色板区间 [6 + cls×42, 48 + cls×42)（cls=4 到 204），返回第一个空闲槽或 255。 */
    public int paletteSlot(int skillClass, List<Integer> occupied) {
        int cls = Math.max(0, Math.min(4, skillClass));
        int start = 6 + cls * 42;
        int end = cls == 4 ? 204 : 48 + cls * 42;
        Set<Integer> used = toSet(occupied);
        for (int s = start; s < end; s++) if (!used.contains(s)) return s;
        return 255;
    }

    private static Set<Integer> toSet(List<Integer> l) {
        Set<Integer> s = new HashSet<>();
        if (l != null) for (Integer i : l) if (i != null) s.add(i);
        return s;
    }
}
