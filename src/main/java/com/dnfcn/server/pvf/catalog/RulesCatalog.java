package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * 服务端规则目录 {@code pvf.rules}：读取服务端数据目录（dnf.paths.data，默认 ./data）下的配置，
 * 加上与之配合的 PVF 表，提供 C# Core/ServerConfig.cs、TimeHelper.cs、Domain/SpAndExpRules.cs、
 * Domain/StaminaAndFatigue.cs 的全部规则，以及 A12 daily_reset.h / schedule_data.cpp 的每日道具与常开副本。
 * <p>
 * 配置在构造时读取，{@link #reload()} 重新读取；规则方法线程安全。
 */
@ScriptExposed
public final class RulesCatalog {

    /** 角色等级上限。 */
    public static final int CHARACTER_LEVEL_LIMIT = 60;
    /** COF 阈值。 */
    public static final int COF_THRESHOLD = 100;
    /** COF 每点惩罚（线上值单位：1/10000 %，1 点 = 0.001%）。 */
    public static final int COF_PENALTY_STEP = 10;

    private final PvfService pvf;
    private final JobCatalog jobs;
    private final Path dataDir;

    // ---- 配置（reload 时更新；JS 只读） ----
    /** data/disjoint.ini [Disjoint] AlwaysJackpot=1：分解总是给大奖额外产物。 */
    public volatile boolean disjointAlwaysJackpot;
    /** data/dungeon_tickets.ini Ancient=1：远古副本校验并消耗门票。 */
    public volatile boolean ticketCheckAncient;
    /** data/dungeon_tickets.ini Hell=1：深渊副本校验并消耗门票。 */
    public volatile boolean ticketCheckHell;
    /** 每日疲劳上限（C# MaxFatigue = 156）。 */
    public volatile int maxFatigue = 156;
    /** 体力（虚弱）自然恢复间隔（秒，C# 60）。 */
    public volatile int staminaRecoverIntervalSec = 60;
    /** 每次恢复的体力值（C# 10）。 */
    public volatile int staminaRecoverGain = 10;
    /** data/server.ini client_ip。 */
    public volatile String clientIp = "127.0.0.1";
    /** data/server.ini port（入口端口）。 */
    public volatile int entrancePort = 7001;
    /** data/server.ini nat_primary_port。 */
    public volatile int natPrimaryPort = 606;
    /** data/server.ini nat_secondary_port。 */
    public volatile int natSecondaryPort = 562;
    /** data/server.ini relay_tcp_port。 */
    public volatile int relayTcpPort = 5555;
    /** data/server.ini relay_udp_port。 */
    public volatile int relayUdpPort = 5555;
    /** data/seria_decoration.ini RedPaperBasisPoints（万分率，活动 76 期间每只怪独立掉落红纸 2680717）。 */
    public volatile int seriaRedPaperBasisPoints = 500;
    /** data/seria_decoration.ini FirecrackerBasisPoints（万分率，鞭炮 2680718）。 */
    public volatile int seriaFirecrackerBasisPoints = 500;
    /** data/village_siege.ini Enabled。 */
    public volatile boolean villageSiegeEnabled;
    /** data/village_siege.ini AlwaysOpen。 */
    public volatile boolean villageSiegeAlwaysOpen;
    /** data/village_siege.ini RewardResetAnchor（原样字符串）。 */
    public volatile String villageSiegeResetAnchor = "";
    /** data/village_siege.ini Windows（原样字符串：位掩码,开始分钟,结束分钟;...）。 */
    public volatile String villageSiegeWindows = "";

    private volatile List<Long> spPerLevel = List.of();
    private volatile List<DailyItemRule> dailyItems = List.of();
    private volatile List<OpenSchedule> openSchedules = List.of();
    private volatile List<PvpChannel> pvpChannels = List.of();
    private volatile List<Double> rankBonusRates;

    public RulesCatalog(PvfService pvf, JobCatalog jobs, Path dataDir) {
        this.pvf = pvf;
        this.jobs = jobs;
        this.dataDir = dataDir.toAbsolutePath().normalize();
        reload();
    }

    /** 数据目录绝对路径。 */
    public String dataDir() { return dataDir.toString(); }

    /** 重新读取全部配置文件。 */
    public synchronized void reload() {
        Map<String, String> srv = readIni("server.ini");
        clientIp = srv.getOrDefault("client_ip", clientIp);
        entrancePort = intOr(srv.get("port"), entrancePort);
        natPrimaryPort = intOr(srv.get("nat_primary_port"), natPrimaryPort);
        natSecondaryPort = intOr(srv.get("nat_secondary_port"), natSecondaryPort);
        relayTcpPort = intOr(srv.get("relay_tcp_port"), relayTcpPort);
        relayUdpPort = intOr(srv.get("relay_udp_port"), relayUdpPort);

        String j = readIni("disjoint.ini").get("alwaysjackpot");
        disjointAlwaysJackpot = j != null && (j.equals("1") || j.equalsIgnoreCase("true"));
        Map<String, String> tix = readIni("dungeon_tickets.ini");
        ticketCheckAncient = "1".equals(tix.get("ancient"));
        ticketCheckHell = "1".equals(tix.get("hell"));

        Map<String, String> seria = readIni("seria_decoration.ini");
        seriaRedPaperBasisPoints = intOr(seria.get("redpaperbasispoints"), 500);
        seriaFirecrackerBasisPoints = intOr(seria.get("firecrackerbasispoints"), 500);
        Map<String, String> siege = readIni("village_siege.ini");
        villageSiegeEnabled = "1".equals(siege.get("enabled"));
        villageSiegeAlwaysOpen = "1".equals(siege.get("alwaysopen"));
        villageSiegeResetAnchor = siege.getOrDefault("rewardresetanchor", "");
        villageSiegeWindows = siege.getOrDefault("windows", "");

        spPerLevel = loadSpTable();
        dailyItems = loadDailyItems();
        openSchedules = loadOpenSchedules();
        pvpChannels = loadPvpChannels();
        rankBonusRates = null;
    }

    private String readData(String name) {
        Path p = dataDir.resolve(name);
        if (!Files.isRegularFile(p)) return null;
        try {
            return Files.readString(p, StandardCharsets.UTF_8);
        } catch (IOException e) {
            try {
                return new String(Files.readAllBytes(p), StandardCharsets.ISO_8859_1);
            } catch (IOException ex) {
                return null;
            }
        }
    }

    /** C# ServerConfig.ReadIni：忽略 ; # [ 开头的行，key 不区分大小写（这里统一小写）。 */
    private Map<String, String> readIni(String name) {
        Map<String, String> m = new HashMap<>();
        for (String raw : PvfText.lines(readData(name))) {
            String line = raw.trim();
            if (line.isEmpty() || line.charAt(0) == ';' || line.charAt(0) == '#' || line.charAt(0) == '[') continue;
            int eq = line.indexOf('=');
            if (eq > 0) m.put(line.substring(0, eq).trim().toLowerCase(Locale.ROOT), line.substring(eq + 1).trim());
        }
        return m;
    }

    private static int intOr(String s, int def) {
        Integer v = PvfText.toInt(s);
        return v == null ? def : v;
    }

    // ------------------------------------------------------------------ SP

    /** C# LoadSpTable：[sp table] 内 "等级 点数"，下标 = 等级（[0] 占位 0）；少于 3 项时使用内置曲线。 */
    private List<Long> loadSpTable() {
        List<Long> out = new ArrayList<>();
        out.add(0L);
        boolean inside = false;
        for (String raw : PvfText.lines(readData("sp_table.etc"))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.equals("[sp table]")) { inside = true; continue; }
            if (line.equals("[/sp table]")) break;
            if (!inside) continue;
            String[] p = PvfText.split(line);
            if (p.length >= 2) {
                Long lv = PvfText.toLong(p[0]), pts = PvfText.toLong(p[1]);
                if (lv != null && pts != null && lv >= 0 && pts >= 0 && lv < 1000) {
                    while (out.size() < lv) out.add(0L);
                    if (out.size() == lv) out.add(pts);
                    else out.set(lv.intValue(), pts);
                }
            }
        }
        if (out.size() < 3) {
            out.clear();
            out.add(0L);
            out.add(0L);
            for (int lv = 2; lv <= 70; lv++) {
                out.add((long) (lv <= 10 ? 55 : lv <= 20 ? 85 : lv <= 30 ? 115 : lv <= 50 ? 145 : lv <= 60 ? 175 : 205));
            }
        }
        return List.copyOf(out);
    }

    /** sp_table.etc 原表（下标 = 等级，值 = 该等级分配的 SP 总量）。 */
    public List<Long> spTable() { return spPerLevel; }

    /** 等级 level 的 SP 桶大小（sp_table.etc），越界为 0。 */
    public long spForLevel(int level) {
        List<Long> t = spPerLevel;
        return level >= 0 && level < t.size() ? t.get(level) : 0;
    }

    /**
     * 累计经验 exp 对应的累计 SP（C# SkillPointsAtExperience，A12 skill_points.h）：
     * 第 i 段经验 [阈值(i-1), 阈值(i)) 均匀分配 sp_table[i+2] 点，按当前进度线性累加，上限 59 段。
     */
    public long skillPointsAtExp(long exp) {
        List<Long> th = jobs.expThresholds();
        List<Long> per = spPerLevel;
        if (th.isEmpty() || per.size() < 3) return 0;
        long total = 0, lower = 0;
        int maxIdx = Math.min(th.size(), CHARACTER_LEVEL_LIMIT - 1);
        for (int i = 0; i < maxIdx; i++) {
            long upper = th.get(i);
            if (upper <= lower) break;
            if (i + 2 >= per.size()) break;
            long progress = exp >= upper ? upper - lower : exp > lower ? exp - lower : 0;
            total += progress * per.get(i + 2) / (upper - lower);
            if (exp < upper) break;
            lower = upper;
        }
        return Math.min(total, 0xFFFFFFFFL);
    }

    /** 经验从 oldExp 增加到 newExp 时获得的 SP（C# ComputeSpGainForExpDelta），减少或不变为 0。 */
    public long spGainForExpDelta(long oldExp, long newExp) {
        if (newExp <= oldExp) return 0;
        long a = skillPointsAtExp(oldExp), b = skillPointsAtExp(newExp);
        return b > a ? b - a : 0;
    }

    // ------------------------------------------------------------------ 经验惩罚 / COF

    /** A66 BaseExperiencePenalty：怪物等级 - 角色等级的差值倍率（≤-7 或 ≥10 为 0.05，1..3 为 1.12 …）。 */
    public double expPenalty(int characterLevel, int monsterLevel) {
        int diff = monsterLevel - characterLevel;
        if (diff <= -7 || diff >= 10) return 0.05;
        return switch (diff) {
            case -6 -> 0.2;
            case -5 -> 0.5;
            case -4 -> 0.75;
            case 1, 2, 3 -> 1.12;
            case 6 -> 0.75;
            case 7 -> 0.7;
            case 8 -> 0.6;
            case 9 -> 0.5;
            default -> 1.0;
        };
    }

    /** COF 惩罚的线上百分比（cofPoints × 10，上限 1000000 = 100%）。 */
    public long cofWirePercent(long cofPoints) {
        long w = Math.max(0, cofPoints) * COF_PENALTY_STEP;
        return Math.min(w, 1000000L);
    }

    /** 扣除 COF 惩罚后的数值：amount × (1000000 - 惩罚) / 1000000。 */
    public long applyCofPenalty(long amount, long cofPoints) {
        long pen = cofWirePercent(cofPoints);
        return amount * (1000000L - pen) / 1000000L;
    }

    /**
     * 击杀经验最终值（C# ApplyMonsterKillExp）：满级或 rawExp=0 时为 0；rawExp × expPenalty（不足 1 按 1），再扣 COF。
     */
    public long applyMonsterKillExp(int charLevel, int mobLevel, long rawExp, long cofPoints) {
        if (charLevel >= CHARACTER_LEVEL_LIMIT || rawExp == 0) return 0;
        double scaled = rawExp * (double) (float) expPenalty(charLevel, mobLevel);
        if (Double.isNaN(scaled) || Double.isInfinite(scaled) || scaled < 1.0) scaled = 1.0;
        if (scaled > Integer.MAX_VALUE) scaled = Integer.MAX_VALUE;
        return applyCofPenalty((long) scaled, cofPoints);
    }

    /** C# LoadRankBonusRates：PVF etc/experienceparameter.etc [clear rank exp bonusrate]（缺失时 0, 0.05, 0.1, 0.15, 0.2）。 */
    public List<Double> rankBonusRates() {
        List<Double> r = rankBonusRates;
        if (r != null) return r;
        List<Double> def = List.of(0.0, 0.05, 0.1, 0.15, 0.2);
        r = def;
        String text = PvfText.read(pvf, "etc/experienceparameter.etc");
        if (text != null) {
            int idx = PvfText.indexOfIgnoreCase(text, "[clear rank exp bonusrate]");
            if (idx >= 0) {
                String sub = text.substring(idx + "[clear rank exp bonusrate]".length());
                int end = sub.indexOf('[');
                if (end > 0) sub = sub.substring(0, end);
                String[] p = sub.trim().split("\\s+");
                if (p.length >= 5) {
                    List<Double> l = new ArrayList<>();
                    for (int i = 0; i < 5; i++) {
                        Float v = PvfText.toFloat(p[i]);
                        if (v == null || v < 0) { l = null; break; }
                        l.add((double) v);
                    }
                    if (l != null) r = List.copyOf(l);
                }
            }
        }
        rankBonusRates = r;
        return r;
    }

    // ------------------------------------------------------------------ 体力（虚弱）

    /** 按配置的间隔与增量恢复体力（C# StaminaAndFatigue.RecoverStamina，A12 stamina.h）。 */
    public StaminaResult staminaRecover(int current, long lastTs, long now) {
        return staminaRecover(current, lastTs, now, staminaRecoverIntervalSec, staminaRecoverGain);
    }

    /**
     * 时间戳式体力恢复：当前 &gt; 100 截断为 100；lastTs ≤ 0 或已满时只把时间戳设为 now；
     * 每满 intervalSec 秒恢复 gain 点，恢复满时时间戳 = now，否则时间戳前进整数个间隔。
     */
    public StaminaResult staminaRecover(int current, long lastTs, long now, int intervalSec, int gain) {
        int cur = Math.max(0, Math.min(255, current));
        if (cur > 100) cur = 100;
        if (now <= 0 || intervalSec <= 0 || gain <= 0) return new StaminaResult(cur, lastTs);
        if (lastTs <= 0 || cur == 100) return new StaminaResult(cur, now);
        if (now <= lastTs) return new StaminaResult(cur, lastTs);
        long steps = (now - lastTs) / intervalSec;
        if (steps == 0) return new StaminaResult(cur, lastTs);
        long needed = (100 - cur + gain - 1) / gain;
        if (steps >= needed) return new StaminaResult(100, now);
        return new StaminaResult((int) (cur + steps * gain), lastTs + steps * intervalSec);
    }

    /** C# ComputeQuickRecoverCost：max(10, 缺失体力 × (等级 × 2 + 10))，满体力为 0。 */
    public long quickRecoverCost(int level, int stamina) {
        if (stamina >= 100) return 0;
        int missing = 100 - stamina;
        int lv = Math.max(1, level);
        return Math.max(10, (long) missing * (lv * 2 + 10));
    }

    // ------------------------------------------------------------------ 时间

    /** 当前 Unix 秒。 */
    public long unixNow() { return System.currentTimeMillis() / 1000L; }

    /** 游戏日序号（C# TimeHelper.GameDayAt / A12 daily_reset.h：每天 06:00 UTC+8 重置）。 */
    public long gameDayAt(long utcSeconds) {
        long shifted = utcSeconds + (8 - 6) * 3600L;
        return shifted >= 0 ? shifted / 86400L : (shifted - 86399L) / 86400L;
    }

    /** 当前游戏日。 */
    public long currentGameDay() { return gameDayAt(unixNow()); }

    // ------------------------------------------------------------------ 每日道具 / 常开副本 / PVP 频道

    /**
     * A12 ReadDailyItemRules：PVF etc/chn_server_limititemusageinfo.etc [refill item]（编号、数量、`到期时间`）
     * 与 data/daily_items.etc [refill]（编号、最低等级、目标数量）合并，后者覆盖前者。
     */
    private List<DailyItemRule> loadDailyItems() {
        Map<Long, DailyItemRule> m = new TreeMap<>();
        String pvfText = PvfText.read(pvf, "etc/chn_server_limititemusageinfo.etc");
        if (pvfText != null) {
            List<String> v = DungeonCatalog.fields(pvfText).get("[refill item]");
            if (v != null) {
                for (int i = 0; i + 2 < v.size(); i += 3) {
                    Long id = PvfText.toLong(v.get(i)), cnt = PvfText.toLong(v.get(i + 1));
                    String date = PvfText.unquote(v.get(i + 2));
                    if (id == null || cnt == null || id <= 0 || cnt < 0) continue;
                    long exp = Long.MAX_VALUE;
                    try {
                        exp = LocalDateTime.parse(date, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")).toEpochSecond(ZoneOffset.UTC) - 8 * 3600;
                    } catch (RuntimeException ignored) {
                        // 到期时间无效时视为永不到期
                    }
                    m.put(id, new DailyItemRule(id, 0, cnt, exp, true));
                }
            }
        }
        String data = readData("daily_items.etc");
        if (data != null) {
            List<String> v = DungeonCatalog.fields(data).get("[refill]");
            if (v != null) {
                for (int i = 0; i + 2 < v.size(); i += 3) {
                    Long id = PvfText.toLong(v.get(i)), lv = PvfText.toLong(v.get(i + 1)), cnt = PvfText.toLong(v.get(i + 2));
                    if (id == null || lv == null || cnt == null || id <= 0 || lv < 0 || lv > 255 || cnt <= 0) continue;
                    m.put(id, new DailyItemRule(id, lv.intValue(), cnt, Long.MAX_VALUE, false));
                }
            }
        }
        return List.copyOf(m.values());
    }

    /** 每日补充道具规则。 */
    public List<DailyItemRule> dailyItems() { return dailyItems; }

    /**
     * A12 OpenSchedules：data/open_schedules.etc [always open] 的 (类型, 编号) 对，类型 0 = 副本、1 = 任务；
     * knownInPvf 表示该编号是否出现在 PVF etc/chn_schedule.etc 对应节中（A12 要求存在，这里只标注不剔除）。
     */
    private List<OpenSchedule> loadOpenSchedules() {
        List<OpenSchedule> out = new ArrayList<>();
        String data = readData("open_schedules.etc");
        if (data == null) return out;
        List<String> rows = DungeonCatalog.fields(data).get("[always open]");
        if (rows == null) return out;
        Map<String, List<String>> sched = DungeonCatalog.fields(PvfText.read(pvf, "etc/chn_schedule.etc"));
        for (int i = 0; i + 1 < rows.size(); i += 2) {
            Integer type = PvfText.toInt(rows.get(i)), id = PvfText.toInt(rows.get(i + 1));
            if (type == null || id == null || type < 0 || type > 1 || id <= 0) continue;
            boolean known = false;
            List<String> list = sched.get(type == 0 ? "[dungeon]" : "[quest]");
            if (list != null) {
                for (int k = 0; k < list.size(); k += 12) if (String.valueOf(id).equals(list.get(k))) { known = true; break; }
            }
            OpenSchedule s = new OpenSchedule(type, id, known);
            boolean dup = false;
            for (OpenSchedule o : out) if (o.type == s.type && o.id == s.id) { dup = true; break; }
            if (!dup) out.add(s);
        }
        return List.copyOf(out);
    }

    /** 常开副本 / 任务。 */
    public List<OpenSchedule> openSchedules() { return openSchedules; }

    /** 副本是否被配置为常开。 */
    public boolean isAlwaysOpenDungeon(int dungeonId) {
        for (OpenSchedule s : openSchedules) if (s.type == 0 && s.id == dungeonId) return true;
        return false;
    }

    private List<PvpChannel> loadPvpChannels() {
        List<PvpChannel> out = new ArrayList<>();
        for (String raw : PvfText.lines(readData("pvp_channels.etc"))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty() || line.startsWith("[")) continue;
            String[] p = PvfText.split(line);
            if (p.length < 9) continue;
            int[] v = new int[9];
            boolean ok = true;
            for (int i = 0; i < 9; i++) { Integer x = PvfText.toInt(p[i]); if (x == null) { ok = false; break; } v[i] = x; }
            if (ok) out.add(new PvpChannel(v));
        }
        return List.copyOf(out);
    }

    /** data/pvp_channels.etc 决斗频道规则。 */
    public List<PvpChannel> pvpChannels() { return pvpChannels; }

    // ------------------------------------------------------------------ 结果类型

    /** 体力恢复结果。 */
    @ScriptExposed
    public static final class StaminaResult {
        /** 恢复后的体力 0..100。 */
        public final int stamina;
        /** 更新后的时间戳（Unix 秒）。 */
        public final long ts;

        StaminaResult(int stamina, long ts) {
            this.stamina = stamina;
            this.ts = ts;
        }
    }

    /** 每日补充道具规则（A12 DailyItemRule）。 */
    @ScriptExposed
    public static final class DailyItemRule {
        /** 物品编号。 */
        public final long itemId;
        /** 最低等级（PVF 规则为 0）。 */
        public final int minLevel;
        /** 每日补足到的数量。 */
        public final long targetCount;
        /** 到期时间（UTC 秒，Long.MAX_VALUE 表示永不到期）。 */
        public final long expiresUtc;
        /** true = 来自 PVF（替换数量），false = 来自 data/daily_items.etc。 */
        public final boolean replace;

        DailyItemRule(long itemId, int minLevel, long targetCount, long expiresUtc, boolean replace) {
            this.itemId = itemId;
            this.minLevel = minLevel;
            this.targetCount = targetCount;
            this.expiresUtc = expiresUtc;
            this.replace = replace;
        }
    }

    /** 常开日程。 */
    @ScriptExposed
    public static final class OpenSchedule {
        /** 0 = 副本，1 = 任务。 */
        public final int type;
        /** 副本或任务编号。 */
        public final int id;
        /** 是否出现在 PVF etc/chn_schedule.etc。 */
        public final boolean knownInPvf;

        OpenSchedule(int type, int id, boolean knownInPvf) {
            this.type = type;
            this.id = id;
            this.knownInPvf = knownInPvf;
        }
    }

    /** 决斗频道规则（data/pvp_channels.etc 一行）。 */
    @ScriptExposed
    public static final class PvpChannel {
        /** 频道号。 */
        public final int channel;
        /** 最低段位。 */
        public final int minRank;
        /** 最高段位。 */
        public final int maxRank;
        /** 类型。 */
        public final int type;
        /** 强化规则。 */
        public final int reinforcement;
        /** 最低等级。 */
        public final int minLevel;
        /** 最高等级。 */
        public final int maxLevel;
        /** 模式。 */
        public final int mode;
        /** 队伍人数。 */
        public final int teamSize;

        PvpChannel(int[] v) {
            this.channel = v[0];
            this.minRank = v[1];
            this.maxRank = v[2];
            this.type = v[3];
            this.reinforcement = v[4];
            this.minLevel = v[5];
            this.maxLevel = v[6];
            this.mode = v[7];
            this.teamSize = v[8];
        }
    }
}
