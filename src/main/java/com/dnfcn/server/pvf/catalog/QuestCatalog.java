package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * 任务目录 {@code pvf.quests}：quest/quest.lst 全部任务、quest/questparameter.etc 奖励参数、
 * quest/questmappingtable.tbl 完成位图映射。
 * <p>
 * 解析与规则逐行移植自 C# Pvf/QuestService.cs（ParseQuest、GetAvailableQuestIds、MatchesCharacterJob、
 * ComputeQuestExp/Gold、ComputeInitialTrigger、ApplyProgressFlag、BuildClearedQuestBuckets）。
 * 首次访问时并行解析并缓存，之后只读。
 */
@ScriptExposed
public final class QuestCatalog {

    /** 已完成任务位图分组基址（A5 客户端 0x00FA0EF4，10 组，每组 512 位）。 */
    private static final int[] BUCKET_BASES = {0, 512, 1024, 1536, 2048, 2560, 3072, 20480, 3584, 4096};
    /** 已完成任务位图分组基址（2011 国服 A12 客户端 dword_147631C，14 组，每组 512 位）。 */
    private static final int[] BUCKET_BASES_A12 = {0, 22016, 512, 1024, 1536, 2048, 2560, 3072, 20480, 3584, 20992, 4096, 21504, 22528};
    private static final String[] JOB_TOKENS = {"[swordman]", "[fighter]", "[gunner]", "[mage]", "[priest]", "[at gunner]", "[thief]"};

    private final PvfService pvf;
    private volatile Data data;

    private static final class Data {
        final Map<Integer, QuestDef> byId;
        final List<QuestDef> sorted;
        final Params params;
        final Map<Integer, Integer> mapping;

        Data(Map<Integer, QuestDef> byId, List<QuestDef> sorted, Params params, Map<Integer, Integer> mapping) {
            this.byId = byId;
            this.sorted = sorted;
            this.params = params;
            this.mapping = mapping;
        }
    }

    /** questparameter.etc。 */
    private static final class Params {
        final Map<Character, Integer> difficultyWeights = new HashMap<>();
        int greenLevelPenalty = 80;
        int greyLevelPenalty = 30;
        final List<Integer> expTable = new ArrayList<>();
        final List<Integer> goldTable = new ArrayList<>();
    }

    public QuestCatalog(PvfService pvf) {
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

    /** 预热。 */
    public void warmUp() { data(); }

    private Data load() {
        Map<String, String> strMap = loadQuestStrings();
        List<Map.Entry<Long, String>> entries = new ArrayList<>(pvf.lst("quest/quest.lst").entrySet());
        List<QuestDef> parsed = entries.parallelStream()
                .filter(e -> e.getKey() >= 0 && e.getKey() <= 65535)
                .map(e -> {
                    String text = PvfText.read(pvf, e.getValue());
                    return text == null ? null : parse(e.getKey().intValue(), e.getValue(), text, strMap);
                })
                .filter(java.util.Objects::nonNull)
                .toList();
        Map<Integer, QuestDef> byId = new TreeMap<>();
        for (QuestDef q : parsed) byId.put(q.id, q);
        return new Data(Collections.unmodifiableMap(byId), List.copyOf(byId.values()), loadParams(), loadMapping());
    }

    private Map<String, String> loadQuestStrings() {
        Map<String, String> m = new HashMap<>();
        String t = pvf.text("quest/quest.chn.str");
        for (String line : PvfText.lines(t)) {
            int gt = line.indexOf('>');
            if (gt > 0) m.put(line.substring(0, gt).trim().toLowerCase(Locale.ROOT), line.substring(gt + 1).trim());
        }
        return m;
    }

    // ------------------------------------------------------------------ 解析（C# ParseQuest 逐行移植）

    private QuestDef parse(int qid, String path, String text, Map<String, String> strMap) {
        QuestDef.Parse q = new QuestDef.Parse();
        q.id = qid;
        q.path = path;
        String block = null;
        boolean nextIsName = false, nextIsType = false;
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (nextIsName) {
                nextIsName = false;
                applyName(q, line, strMap);
                continue;
            }
            if (nextIsType) {
                nextIsType = false;
                q.questType = PvfText.backtick(line);
                if (q.questType.isEmpty()) q.questType = line;
                continue;
            }
            if (block != null) {
                if (PvfText.startsWithIgnoreCase(line, "[/" + block + "]")) {
                    block = null;
                    continue;
                }
                if (line.startsWith("[")) {
                    block = null;
                } else {
                    parseBlockLine(q, block, line);
                    continue;
                }
            }
            String l = line.toLowerCase(Locale.ROOT);
            if (l.equals("[pre required quest]")) {
                block = "pre required quest";
                q.preGroups.add(new ArrayList<>());
            } else if (l.equals("[collision quest]")) block = "collision quest";
            else if (l.equals("[reward int data]")) block = "reward int data";
            else if (l.equals("[reward selection int data]")) block = "reward selection int data";
            else if (l.equals("[depend give item]")) block = "depend give item";
            else if (l.equals("[monster reward item]")) block = "monster reward item";
            else if (l.equals("[clear reward item]")) block = "clear reward item";
            else if (l.equals("[int data]")) block = "int data";
            else if (l.equals("[target character]")) block = "target character";
            else if (l.equals("[exceptional grow type]")) block = "exceptional grow type";
            else if (l.startsWith("[int data]")) {
                for (String n : PvfText.split(line.substring(10))) { Integer v = PvfText.toInt(n); if (v != null) q.intData.add(v); }
            } else if (l.equals("[type]")) nextIsType = true;
            else if (l.startsWith("[type]")) {
                q.questType = PvfText.backtick(line);
                if (q.questType.isEmpty()) q.questType = line.substring(6).trim();
            } else if (l.startsWith("[sub type]")) {
                Integer v = PvfText.toInt(line.substring(10)); q.subType = v == null ? 0 : v;
            } else if (l.startsWith("[exposed by npc]")) {
                Integer v = PvfText.toInt(PvfText.firstToken(line.substring(16))); if (v != null) q.exposedByNpc = v != 0;
            } else if (l.startsWith("[first exposed by npc]")) {
                Integer v = PvfText.toInt(PvfText.firstToken(line.substring(22))); if (v != null) q.firstExposedByNpc = v != 0;
            } else if (l.startsWith("[creature kind]")) {
                Integer v = PvfText.toInt(PvfText.firstToken(line.substring(15))); if (v != null) q.requiredCreatureKind = v;
            } else if (l.startsWith("[pvp rank]")) {
                Integer v = PvfText.toInt(PvfText.firstToken(line.substring(10))); if (v != null) q.requiredPvpRank = v;
            } else if (l.startsWith("[event]")) {
                Integer v = PvfText.toInt(line.substring(7)); if (v != null) q.isEvent = v != 0;
            } else if (l.startsWith("[gold multiple]")) {
                Integer v = PvfText.toInt(line.substring(15)); q.goldMultiple = v == null ? 0 : v;
            } else if (l.startsWith("[difficulty]")) {
                String d = PvfText.backtick(line);
                if (d.isEmpty()) d = line.substring(12).trim();
                if (!d.isEmpty()) q.difficulty = Character.toUpperCase(d.charAt(0));
            } else if (l.startsWith("[ignore quest level 4 exp]")) {
                Integer v = PvfText.toInt(line.substring(26)); if (v != null) q.ignoreLevel = v != 0;
            } else if (l.startsWith("[reward type]")) {
                String rt = PvfText.backtick(line); if (!rt.isEmpty()) q.rewardType = rt;
            } else if (l.equals("[name]")) nextIsName = true;
            else if (l.startsWith("[name]")) applyName(q, line.substring(6).trim(), strMap);
            else if (l.startsWith("[grade]")) q.grade = PvfText.backtick(line);
            else if (l.startsWith("[job]")) q.job = PvfText.backtick(line);
            else if (l.startsWith("[npc index]")) {
                Integer v = PvfText.toInt(line.substring(11)); q.npcIndex = v == null ? 0 : v;
            } else if (l.startsWith("[complete npc index]")) {
                Integer v = PvfText.toInt(line.substring(20)); q.completeNpcIndex = v == null ? 0 : v;
            } else if (l.startsWith("[grow type]")) {
                Integer v = PvfText.toInt(line.substring(11)); q.growType = v == null ? 0 : v;
            } else if (l.startsWith("[level]")) {
                String[] parts = PvfText.split(line.substring(7));
                if (parts.length >= 1) { Integer v = PvfText.toInt(parts[0]); q.minLevel = v == null ? 0 : v; }
                if (parts.length >= 2) { Integer v = PvfText.toInt(parts[1]); q.maxLevel = v == null ? 0 : v; }
            }
        }
        return new QuestDef(q);
    }

    private static void parseBlockLine(QuestDef.Parse q, String block, String line) {
        String[] nums = PvfText.split(line);
        switch (block) {
            case "reward int data" -> {
                for (String n : nums) { Integer v = PvfText.toInt(n); if (v != null) q.rewardRaw.add(v); }
                for (int i = 0; i + 1 < nums.length; i += 2) {
                    Long id = PvfText.toUInt(nums[i]), cnt = PvfText.toUInt(nums[i + 1]);
                    if (id != null && cnt != null) q.reward.add(new ItemCount(id, cnt));
                }
            }
            case "reward selection int data" -> {
                for (int i = 0; i + 1 < nums.length; i += 2) {
                    Long id = PvfText.toUInt(nums[i]), cnt = PvfText.toUInt(nums[i + 1]);
                    if (id != null && cnt != null) q.select.add(new ItemCount(id, cnt));
                }
            }
            case "depend give item" -> {
                for (int i = 0; i + 1 < nums.length; i += 2) {
                    Long id = PvfText.toUInt(nums[i]), cnt = PvfText.toUInt(nums[i + 1]);
                    if (id != null && cnt != null && id > 0 && cnt > 0) q.depend.add(new ItemCount(id, cnt));
                }
            }
            case "monster reward item" -> {
                for (int i = 0; i + 6 < nums.length; i += 7) {
                    Integer mid = PvfText.toInt(nums[i]), did = PvfText.toInt(nums[i + 1]), df = PvfText.toInt(nums[i + 2]);
                    Long iid = PvfText.toUInt(nums[i + 3]), cnt = PvfText.toUInt(nums[i + 4]);
                    Integer prob = PvfText.toInt(nums[i + 5]);
                    Long maxc = PvfText.toUInt(nums[i + 6]);
                    if (mid != null && did != null && df != null && iid != null && cnt != null && prob != null && maxc != null) {
                        q.monsterDrops.add(new QuestDef.QuestMonsterDrop(mid, did, df, iid, cnt, prob, maxc));
                    }
                }
            }
            case "clear reward item" -> {
                for (int i = 0; i + 5 < nums.length; i += 6) {
                    Integer did = PvfText.toInt(nums[i]), df = PvfText.toInt(nums[i + 1]);
                    Long iid = PvfText.toUInt(nums[i + 2]), cnt = PvfText.toUInt(nums[i + 3]);
                    Integer prob = PvfText.toInt(nums[i + 4]);
                    Long maxc = PvfText.toUInt(nums[i + 5]);
                    if (did != null && df != null && iid != null && cnt != null && prob != null && maxc != null) {
                        q.clearDrops.add(new QuestDef.QuestClearDrop(did, df, iid, cnt, prob, maxc));
                    }
                }
            }
            case "int data" -> {
                for (String n : nums) { Integer v = PvfText.toInt(n); if (v != null) q.intData.add(v); }
            }
            case "target character" -> {
                String jobTok = PvfText.backtick(line);
                if (!jobTok.isEmpty()) {
                    int b2 = line.lastIndexOf('`');
                    String rest = b2 >= 0 && b2 + 1 < line.length() ? line.substring(b2 + 1).trim() : "";
                    String[] r = PvfText.split(rest);
                    int g1 = -1, g2 = -1;
                    if (r.length >= 1) { Integer v = PvfText.toInt(r[0]); g1 = v == null ? 0 : v; }
                    if (r.length >= 2) { Integer v = PvfText.toInt(r[1]); g2 = v == null ? 0 : v; }
                    q.targets.add(new QuestDef.QuestTarget(jobTok, g1, g2));
                }
            }
            case "exceptional grow type" -> {
                for (String n : nums) { Integer v = PvfText.toInt(n); if (v != null) q.exceptional.add(v); }
            }
            default -> {
                for (String n : nums) {
                    Integer v = PvfText.toInt(n);
                    if (v == null || v < 0 || v > 65535) continue;
                    if (block.equals("pre required quest")) {
                        q.pre.add(v);
                        if (!q.preGroups.isEmpty()) q.preGroups.get(q.preGroups.size() - 1).add(v);
                    } else if (block.equals("collision quest")) q.collision.add(v);
                }
            }
        }
    }

    private void applyName(QuestDef.Parse q, String token, Map<String, String> strMap) {
        int col = token.indexOf("::");
        int end = token.indexOf('>');
        String key = col >= 0 && end > col + 2 ? token.substring(col + 2, end).trim() : token.trim();
        String resolved = strMap.get(key.toLowerCase(Locale.ROOT));
        if (resolved != null) {
            q.name = resolved;
            if (resolved.isEmpty() || resolved.contains("不使用") || resolved.contains("(后续确认)")) q.isUnused = true;
        } else {
            // C# 只查 quest.chn.str；这里额外用引用的真实字符串表补全显示名（不影响 isUnused 判断）。
            String r = token.startsWith("<") ? pvf.resolveLink(token) : null;
            if (r != null) q.name = r;
        }
    }

    private Params loadParams() {
        Params p = new Params();
        String sec = null;
        for (String raw : PvfText.lines(PvfText.read(pvf, "quest/questparameter.etc"))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            String l = line.toLowerCase(Locale.ROOT);
            if (l.equals("[difficulty]")) { sec = "difficulty"; continue; }
            if (l.equals("[/difficulty]")) { sec = null; continue; }
            if (l.equals("[exp reward table]")) { sec = "exp"; continue; }
            if (l.equals("[gold reward table]")) { sec = "gold"; continue; }
            if (l.startsWith("[green level penalty]")) {
                sec = null;
                Integer v = PvfText.toInt(line.substring(21)); if (v != null) p.greenLevelPenalty = v;
                continue;
            }
            if (l.startsWith("[grey level penalty]")) {
                sec = null;
                Integer v = PvfText.toInt(line.substring(20)); if (v != null) p.greyLevelPenalty = v;
                continue;
            }
            if (line.startsWith("[")) { sec = null; continue; }
            if ("difficulty".equals(sec)) {
                String tok = PvfText.backtick(line);
                int b2 = line.lastIndexOf('`');
                String rest = b2 >= 0 ? line.substring(b2 + 1).trim() : line;
                Integer w = PvfText.toInt(rest);
                if (!tok.isEmpty() && w != null) p.difficultyWeights.put(Character.toUpperCase(tok.charAt(0)), w);
            } else if ("exp".equals(sec) || "gold".equals(sec)) {
                for (String n : PvfText.split(line)) {
                    Integer v = PvfText.toInt(n);
                    if (v != null) ("exp".equals(sec) ? p.expTable : p.goldTable).add(v);
                }
            }
        }
        return p;
    }

    private Map<Integer, Integer> loadMapping() {
        Map<Integer, Integer> map = new HashMap<>();
        String text = PvfText.read(pvf, "quest/questmappingtable.tbl");
        boolean inQ = false;
        int pending = -1;
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.startsWith("[")) {
                inQ = line.equalsIgnoreCase("[quest mapping table]");
                pending = -1;
                continue;
            }
            if (!inQ) continue;
            for (String tok : PvfText.split(line)) {
                Integer v = PvfText.toInt(tok);
                if (v == null) continue;
                if (pending < 0) pending = v;
                else {
                    if (pending <= 65535 && v >= 0) map.put(pending, v);
                    pending = -1;
                }
            }
        }
        return Collections.unmodifiableMap(map);
    }

    // ------------------------------------------------------------------ 查询

    /** 任务定义，不存在返回 null。 */
    public QuestDef get(int id) { return data().byId.get(id); }

    /** 是否存在。 */
    public boolean exists(int id) { return data().byId.containsKey(id); }

    /** 全部任务（按编号）。 */
    public List<QuestDef> all() { return data().sorted; }

    /** 任务总数。 */
    public int size() { return data().byId.size(); }

    /** 按名称或编号检索（名称忽略大小写包含，编号子串），offset/limit 分页。 */
    public List<QuestDef> search(String query, int offset, int limit) {
        List<QuestDef> out = new ArrayList<>();
        int off = Math.max(0, offset);
        int lim = limit <= 0 ? 50 : Math.min(1000, limit);
        for (QuestDef q : data().sorted) {
            if (!matchesQuery(q, query)) continue;
            if (off > 0) { off--; continue; }
            out.add(q);
            if (out.size() >= lim) break;
        }
        return out;
    }

    /** 与 search 相同条件的总数。 */
    public int count(String query) {
        int n = 0;
        for (QuestDef q : data().sorted) if (matchesQuery(q, query)) n++;
        return n;
    }

    private static boolean matchesQuery(QuestDef q, String query) {
        if (query == null || query.isBlank()) return true;
        String s = query.trim();
        return Integer.toString(q.id).contains(s) || q.name.toLowerCase(Locale.ROOT).contains(s.toLowerCase(Locale.ROOT));
    }

    /**
     * 可接任务（C# GetAvailableQuestIds，规则完全一致）：排除废弃、非 NPC 发布（[exposed by npc]/[first exposed by npc] 为 0）、
     * 需要宠物 / PVP 段位、已接或已完成、等级不符、职业/转职不符（{@link #matchesJob}）、前置未完成
     * （有分组时任意一组全部完成即可，否则全部前置完成）、互斥任务已接或已完成。结果按编号升序。
     */
    public List<QuestDef> available(int job, int growType, int level, List<Number> cleared, List<Number> active) {
        Set<Integer> c = toSet(cleared), a = toSet(active);
        List<QuestDef> out = new ArrayList<>();
        for (QuestDef q : data().sorted) {
            if (q.isUnused || !q.exposedByNpc || !q.firstExposedByNpc) continue;
            if (q.requiredCreatureKind >= 0) continue;
            if (q.requiredPvpRank > 0) continue;
            if (a.contains(q.id) || c.contains(q.id)) continue;
            if (level < q.minLevel || level > q.maxLevel) continue;
            if (!matchesJob(q, job, growType)) continue;
            boolean preOk = true;
            if (!q.preRequiredQuestGroups.isEmpty()) {
                boolean any = false;
                for (List<Integer> g : q.preRequiredQuestGroups) {
                    boolean ok = true;
                    for (int id : g) if (!c.contains(id)) { ok = false; break; }
                    if (ok) { any = true; break; }
                }
                preOk = any;
            } else {
                for (int id : q.preRequiredQuests) if (!c.contains(id)) { preOk = false; break; }
            }
            if (!preOk) continue;
            boolean col = false;
            for (int id : q.collisionQuests) if (c.contains(id) || a.contains(id)) { col = true; break; }
            if (col) continue;
            out.add(q);
        }
        return out;
    }

    /** available 的编号列表。 */
    public List<Integer> availableIds(int job, int growType, int level, List<Number> cleared, List<Number> active) {
        List<Integer> out = new ArrayList<>();
        for (QuestDef q : available(job, growType, level, cleared, active)) out.add(q.id);
        return out;
    }

    /**
     * 职业/转职匹配（C# MatchesCharacterJob）：先看 [exceptional grow type]；有 [target character] 时任意一条匹配即可
     * （职业相同且 growType 为 -1 或相等）；否则比较 [job]（"[all]" 或空串匹配全部）与 [grow type]。
     */
    public boolean matchesJob(QuestDef q, int job, int growType) {
        if (q == null) return false;
        if (!q.exceptionalGrowTypes.isEmpty() && q.exceptionalGrowTypes.contains(growType)) return false;
        if (!q.targetCharacters.isEmpty()) {
            for (QuestDef.QuestTarget r : q.targetCharacters) {
                if (matchesJobToken(r.job, job) && (r.growType < 0 || r.growType == growType)) return true;
            }
            return false;
        }
        if (!matchesJobToken(q.job, job)) return false;
        return q.growType < 0 || q.growType == growType;
    }

    private static boolean matchesJobToken(String token, int job) {
        if (token == null || token.isEmpty()) return true;
        String t = token.trim().toLowerCase(Locale.ROOT);
        if (t.equals("[all]")) return true;
        return job >= 0 && job < JOB_TOKENS.length && t.equals(JOB_TOKENS[job]);
    }

    // ------------------------------------------------------------------ 奖励计算

    /**
     * 任务经验（C# ComputeQuestExp）：expTable[等级-1] × 难度权重% × 等级惩罚%。
     * 等级取任务 [level] 下限（[ignore quest level 4 exp] 时取角色等级）；
     * 角色比任务高 ≥ 12 级用 grey 惩罚，≥ 7 级用 green 惩罚（ignore 时不惩罚）。表为空时返回 100。
     */
    public long expReward(QuestDef q, int level) {
        if (q == null) return 0;
        Params p = data().params;
        if (p.expTable.isEmpty()) return 100;
        int lv = Math.max(1, level), qLv = Math.max(1, q.minLevel);
        int penalty = penalty(p, q, lv, qLv);
        int weight = 100;
        if (!q.difficulty.isEmpty()) {
            Integer w = p.difficultyWeights.get(Character.toUpperCase(q.difficulty.charAt(0)));
            if (w != null) weight = w;
        }
        int tableLv = q.ignoreQuestLevelForExp ? lv : qLv;
        int idx = Math.max(0, Math.min(p.expTable.size() - 1, tableLv - 1));
        long base = p.expTable.get(idx);
        long result = (base * weight / 100L) * penalty / 100L;
        return Math.max(0, result);
    }

    /** 任务金币（explicitGold = 0）。 */
    public long goldReward(QuestDef q, int level) {
        return goldReward(q, level, 0);
    }

    /**
     * 任务金币（C# ComputeQuestGold，对应客户端 sub_55CE90）：[gold multiple] ≤ 0 或表为空时返回 explicitGold；
     * 否则 goldMultiple × (惩罚% × goldTable[等级-1] / 100) / 100，结果 ≤ 0 时返回 explicitGold。
     */
    public long goldReward(QuestDef q, int level, long explicitGold) {
        if (q == null || q.goldMultiple <= 0) return explicitGold;
        Params p = data().params;
        if (p.goldTable.isEmpty()) return explicitGold;
        int lv = Math.max(1, level), qLv = Math.max(1, q.minLevel);
        int penalty = penalty(p, q, lv, qLv);
        int tableLv = q.ignoreQuestLevelForExp ? lv : qLv;
        int idx = Math.max(0, Math.min(p.goldTable.size() - 1, tableLv - 1));
        long base = p.goldTable.get(idx);
        long scaled = (long) q.goldMultiple * (penalty * base / 100L) / 100L;
        return scaled > 0 ? scaled : explicitGold;
    }

    private static int penalty(Params p, QuestDef q, int lv, int qLv) {
        if (q.ignoreQuestLevelForExp) return 100;
        int diff = lv - qLv;
        if (diff >= 12) return p.greyLevelPenalty;
        if (diff >= 7) return p.greenLevelPenalty;
        return 100;
    }

    // ------------------------------------------------------------------ 进度 trigger

    /** 三个 9 位计数打包：c0 | c1 &lt;&lt; 9 | c2 &lt;&lt; 18（各截断到 0..511）。 */
    public long packTrigger(int c0, int c1, int c2) {
        long u0 = Math.max(0, Math.min(511, c0)), u1 = Math.max(0, Math.min(511, c1)), u2 = Math.max(0, Math.min(511, c2));
        return u0 | (u1 << 9) | (u2 << 18);
    }

    /** 拆分 trigger 为 [c0, c1, c2]。 */
    public List<Integer> unpackTrigger(long value) {
        return List.of((int) (value & 0x1FF), (int) ((value >> 9) & 0x1FF), (int) ((value >> 18) & 0x1FF));
    }

    /**
     * 接任务时的初始 trigger（C# ComputeInitialTrigger）：[hunt monster] 每 4 个 intData 一组取第 4 个为计数；
     * [custom]（或 intData 为 5 的倍数且不是 seeking/condition 类）每 5 个一组取第 5 个；其它类型计数 1。最多 3 组。
     */
    public long initialTrigger(QuestDef q) {
        if (q == null) return 1;
        String qt = q.questType.trim().toLowerCase(Locale.ROOT);
        List<Integer> d = q.intData;
        int c0 = 1, c1 = 0, c2 = 0;
        if (qt.contains("hunt monster") && d.size() >= 4) {
            int groups = Math.min(3, d.size() / 4);
            c0 = groups >= 1 ? Math.max(1, d.get(3)) : 1;
            c1 = groups >= 2 ? Math.max(1, d.get(7)) : 0;
            c2 = groups >= 3 ? Math.max(1, d.get(11)) : 0;
        } else if ((qt.contains("custom") || (d.size() >= 5 && d.size() % 5 == 0 && !qt.contains("seeking") && !qt.contains("condition")))
                && d.size() >= 5) {
            int groups = Math.min(3, d.size() / 5);
            c0 = groups >= 1 ? Math.max(1, d.get(4)) : 1;
            c1 = groups >= 2 ? Math.max(1, d.get(9)) : 0;
            c2 = groups >= 3 ? Math.max(1, d.get(14)) : 0;
        }
        long packed = packTrigger(c0, c1, c2);
        return packed != 0 ? packed : 1;
    }

    /**
     * 应用客户端进度标志（C# ApplyProgressFlag）：1 = 条件不再满足，c0 为 0 时恢复为 1；0/16 = c0 减 1；
     * 32 = c1 减 1；64 = c2 减 1；其它值按 c0→c1→c2 顺序减 1。
     */
    public long applyProgressFlag(long current, int flag) {
        int c0 = (int) (current & 0x1FF), c1 = (int) ((current >> 9) & 0x1FF), c2 = (int) ((current >> 18) & 0x1FF);
        if (flag == 1) {
            if (c0 == 0) c0 = 1;
        } else if (flag == 0 || flag == 16) {
            if (c0 > 0) c0--;
        } else if (flag == 32) {
            if (c1 > 0) c1--;
        } else if (flag == 64) {
            if (c2 > 0) c2--;
        } else {
            if (c0 > 0) c0--;
            else if (c1 > 0) c1--;
            else if (c2 > 0) c2--;
        }
        return packTrigger(c0, c1, c2);
    }

    /** trigger 是否全部计数归零（任务目标完成）。 */
    public boolean triggerDone(long trigger) {
        return (trigger & 0x7FFFFFF) == 0;
    }

    // ------------------------------------------------------------------ 完成位图

    /** questmappingtable.tbl：任务编号 → 位序号，未映射返回 -1。 */
    public int mapping(int questId) {
        Integer v = data().mapping.get(questId);
        return v == null ? -1 : v;
    }

    /** 映射条目数。 */
    public int mappingCount() { return data().mapping.size(); }

    /** 全部已映射的任务编号（升序）。 */
    public List<Integer> mappedQuests() {
        List<Integer> l = new ArrayList<>(data().mapping.keySet());
        Collections.sort(l);
        return l;
    }

    /**
     * 选角包里的已完成任务位图（C# BuildClearedQuestBuckets）：按映射表把已完成任务放入 10 个 512 位分组，
     * 返回非空分组（按分组号升序），每组 mask 为 64 字节。
     */
    public List<QuestBucket> clearedBuckets(List<Number> cleared) {
        return buildClearedBuckets(cleared, BUCKET_BASES);
    }

    /**
     * 选角包里的已完成任务位图（2011 国服 A12 客户端 dword_147631C，14 组 × 512 位）。
     */
    public List<QuestBucket> clearedBucketsA12(List<Number> cleared) {
        return buildClearedBuckets(cleared, BUCKET_BASES_A12);
    }

    private List<QuestBucket> buildClearedBuckets(List<Number> cleared, int[] bases) {
        List<QuestBucket> out = new ArrayList<>();
        if (cleared == null || cleared.isEmpty()) return out;
        Map<Integer, Integer> mapping = data().mapping;
        if (mapping.isEmpty()) return out;
        TreeMap<Integer, byte[]> buckets = new TreeMap<>();
        for (Number n : cleared) {
            if (n == null) continue;
            Integer bit = mapping.get(n.intValue());
            if (bit == null) continue;
            for (int b = 0; b < bases.length; b++) {
                int rel = bit - bases[b];
                if (rel >= 0 && rel < 512) {
                    byte[] mask = buckets.computeIfAbsent(b, k -> new byte[64]);
                    mask[rel >> 3] |= (byte) (1 << (rel & 7));
                    break;
                }
            }
        }
        buckets.forEach((k, v) -> out.add(new QuestBucket(k, v)));
        return out;
    }

    private static Set<Integer> toSet(List<Number> l) {
        Set<Integer> s = new HashSet<>();
        if (l != null) for (Number n : l) if (n != null) s.add(n.intValue());
        return s;
    }

    /** 已完成任务位图的一个分组。 */
    @ScriptExposed
    public static final class QuestBucket {
        /** 分组号 0..9。 */
        public final int index;
        /** 64 字节位图（可直接 writer.raw(mask)）。 */
        public final byte[] mask;

        QuestBucket(int index, byte[] mask) {
            this.index = index;
            this.mask = mask;
        }
    }
}
