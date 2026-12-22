package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import java.util.regex.Pattern;

/**
 * 副本与地图目录 {@code pvf.dungeons}：dungeon/dungeon.lst、map/map.lst、etc/serverparameter.etc 经验参数。
 * <p>
 * 逐行移植自 C# Pvf/DungeonService.cs（ParseDungeon、ParseMap、BuildDungeonInstance、PickBestMap、
 * CreateRoomInstance、ComputeMonsterExp、ComputeClearExp）与 Domain/DungeonRules.cs；入场规则来自 A12 dungeon_entry.h。
 * 副本/地图按需解析并缓存；第一次 buildInstance 时并行解析全部地图以建立选图池（C# EnsureAllMapsParsed）。
 */
@ScriptExposed
public final class DungeonCatalog {

    private static final Pattern QUEST_MAP = Pattern.compile(".*q\\d+$", Pattern.CASE_INSENSITIVE);

    private final PvfService pvf;
    private final MonsterCatalog monsters;
    private final String clientVersion;
    private final Map<Integer, DungeonDef> dungeonCache = new ConcurrentHashMap<>();
    private final Map<Integer, MapDef> mapCache = new ConcurrentHashMap<>();
    private volatile Map<Long, String> dungeonPaths;
    private volatile Map<Long, String> mapPaths;
    private volatile List<MapDef> allMaps;
    private volatile ExpParams expParams;

    /** serverparameter.etc 经验参数（C# EnsureExpParamsLoaded）。 */
    private static final class ExpParams {
        float clearRate = 1.0f, monsterRate = 1.0f;
        float[] diffRates = {1.0f, 1.4f, 1.8f, 2.2f};
        float[] rankRates = {0.05f, 0.10f, 0.15f, 0.20f, 0.30f};
        float[] partyRates = {1.0f, 1.5f, 2.0f, 2.5f};
    }

    public DungeonCatalog(PvfService pvf, MonsterCatalog monsters) {
        this(pvf, monsters, "ch5");
    }

    public DungeonCatalog(PvfService pvf, MonsterCatalog monsters, String clientVersion) {
        this.pvf = pvf;
        this.monsters = monsters;
        this.clientVersion = clientVersion == null || clientVersion.isBlank() ? "ch5" : clientVersion;
    }

    private boolean isA12() {
        return "ch12".equals(clientVersion);
    }

    private Map<Long, String> dungeonPaths() {
        Map<Long, String> m = dungeonPaths;
        if (m == null) dungeonPaths = m = pvf.lst("dungeon/dungeon.lst");
        return m;
    }

    private Map<Long, String> mapPaths() {
        Map<Long, String> m = mapPaths;
        if (m == null) mapPaths = m = pvf.lst("map/map.lst");
        return m;
    }

    // ------------------------------------------------------------------ 副本

    /** 副本定义，不存在返回 null。 */
    public DungeonDef get(int id) {
        if (!dungeonPaths().containsKey((long) id)) return null;
        return dungeonCache.computeIfAbsent(id, this::parseDungeon);
    }

    /** 是否存在。 */
    public boolean exists(int id) {
        return get(id) != null;
    }

    /** 全部副本（按编号；首次调用会解析全部 .dgn）。 */
    public List<DungeonDef> all() {
        List<DungeonDef> out = new ArrayList<>();
        for (Long id : dungeonPaths().keySet()) {
            if (id < 0 || id > Integer.MAX_VALUE) continue;
            DungeonDef d = get(id.intValue());
            if (d != null) out.add(d);
        }
        return out;
    }

    /** dungeon.lst 中的全部编号。 */
    public List<Integer> ids() {
        List<Integer> out = new ArrayList<>();
        for (Long id : dungeonPaths().keySet()) out.add(id.intValue());
        return out;
    }

    /** 按路径（如 "tutorial/tutorial.dgn"，相对 dungeon/）查编号，找不到返回 -1。 */
    public int idByPath(String relPath) {
        String want = "dungeon/" + PvfText.norm(relPath);
        for (var e : dungeonPaths().entrySet()) if (e.getValue().equals(want)) return e.getKey().intValue();
        return -1;
    }

    private DungeonDef parseDungeon(int id) {
        String path = dungeonPaths().get((long) id);
        String text = PvfText.read(pvf, path);
        DungeonDef.Parse d = new DungeonDef.Parse();
        d.id = id;
        d.path = path;
        d.folderKey = baseName(path);
        if (text == null) text = "";
        List<String> lines = PvfText.lines(text);
        List<String> greed = new ArrayList<>();
        boolean inGreed = false, inStart = false, inBoss = false;
        for (int i = 0; i < lines.size(); i++) {
            String line = PvfText.strip(lines.get(i));
            if (line.isEmpty()) continue;
            if (inGreed) {
                String letters = upper(line);
                if (!letters.isEmpty()) greed.add(letters);
                int bt = backticks(line);
                if (bt >= 1 && !line.startsWith("[")) {
                    if (!line.startsWith("`") || bt >= 2) inGreed = false;
                }
                continue;
            }
            if (PvfText.startsWithIgnoreCase(line, "[/start map]")) { inStart = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/boss map]")) { inBoss = false; continue; }
            if (inStart) {
                if (line.startsWith("[")) { inStart = false; i--; continue; }
                int[] p = pair(line);
                if (p != null && p[0] >= 0 && p[1] >= 0) d.starts.add(new DungeonDef.GridPos(p[0] & 0xFF, p[1] & 0xFF));
                continue;
            }
            if (inBoss) {
                if (line.startsWith("[")) { inBoss = false; i--; continue; }
                int[] p = pair(line);
                if (p != null) {
                    if (p[0] < 0 || p[1] < 0) d.hasBoss = false;
                    else d.bosses.add(new DungeonDef.GridPos(p[0] & 0xFF, p[1] & 0xFF));
                }
                continue;
            }
            if (PvfText.startsWithIgnoreCase(line, "[minimum required level]")) {
                Integer v = inlineOrNext(lines, i, line, "[minimum required level]");
                if (v != null && v > 0) d.minLevel = v;
                if (line.substring(24).trim().isEmpty()) i++;
            } else if (PvfText.startsWithIgnoreCase(line, "[basis level]")) {
                Integer v = inlineOrNext(lines, i, line, "[basis level]");
                if (v != null && v > 0) d.basisLevel = v;
                if (line.substring(13).trim().isEmpty()) i++;
            } else if (PvfText.startsWithIgnoreCase(line, "[experience increasing point]")) {
                String rest = line.substring(29).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(++i));
                Float ep = PvfText.toFloat(rest);
                if (ep != null && ep > 0f) d.expPoint = ep;
            } else if (PvfText.startsWithIgnoreCase(line, "[size]")) {
                String rest = line.substring(6).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(++i));
                int[] p = pair(rest);
                if (p != null && p[0] > 0 && p[1] > 0) { d.width = p[0]; d.height = p[1]; }
            } else if (PvfText.startsWithIgnoreCase(line, "[greed]")) {
                String rest = line.substring(7).trim();
                if (!rest.isEmpty()) {
                    String letters = upper(rest);
                    if (!letters.isEmpty()) greed.add(letters);
                    if (backticks(rest) == 1) inGreed = true;
                } else inGreed = true;
            } else if (PvfText.startsWithIgnoreCase(line, "[start map]")) inStart = true;
            else if (PvfText.startsWithIgnoreCase(line, "[boss map]")) inBoss = true;
            else if (PvfText.startsWithIgnoreCase(line, "[name]") && d.name.isEmpty()) {
                String rest = line.substring(6).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(i + 1));
                d.name = PvfText.resolve(pvf, PvfText.firstToken(rest));
            }
        }
        if (id == 10000 && !isA12()) {
            d.width = 1;
            d.height = 1;
            d.hasBoss = false;
        }
        int w = Math.max(1, d.width), h = Math.max(1, d.height);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int mask = 0;
                if (y < d.height && y < greed.size() && x < d.width) {
                    String row = greed.get(y);
                    char c = 'A';
                    if (row.length() >= d.width * 2) c = row.charAt(x * 2);
                    else if (x < row.length()) c = row.charAt(x);
                    mask = c - 'A';
                    if (mask < 0 || mask > 15) mask = 0;
                }
                d.masks.add(mask);
            }
        }
        d.width = w;
        d.height = h;
        if (d.starts.isEmpty()) d.starts.add(new DungeonDef.GridPos(0, 0));
        parseEntryRules(d, text);
        return new DungeonDef(d);
    }

    /** A12 ReadDungeonEntryRequirement / ReadHellEntry 中与副本脚本相关的字段。 */
    private static void parseEntryRules(DungeonDef.Parse d, String text) {
        Map<String, List<String>> f = fields(text);
        List<Long> req = nums(f.get("[required item]"));
        if (req.size() == 3 && req.get(0) > 0 && req.get(1) > 0) {
            d.reqItem = req.get(0);
            d.reqCount = req.get(1);
            d.reqConsume = req.get(2) != 0;
        }
        List<Long> ev = nums(f.get("[event required item]"));
        if (ev.size() == 3 && ev.get(0) > 0 && ev.get(1) > 0) {
            d.evItem = ev.get(0);
            d.evCount = ev.get(1);
        }
        List<Long> party = nums(f.get("[necessary party]"));
        if (!party.isEmpty() && party.get(0) >= 0 && party.get(0) <= 4) d.party = party.get(0).intValue();
        List<Long> dim = nums(f.get("[dimension dungeon]"));
        if (dim.size() == 2) {
            d.dimension = dim.get(0).intValue();
            d.dailyLimit = dim.get(1).intValue();
        }
        List<String> type = f.get("[dungeon type]");
        if (type != null && !type.isEmpty()) d.type = PvfText.unquote(type.get(0));
        d.tower = d.type.equals("tower of death");
        List<Long> blood = nums(f.get("[blood dungeon]"));
        d.altar = !blood.isEmpty() && blood.get(0) == 1;
        List<Long> anc = nums(f.get("[ancient dungeon]"));
        d.ancient = !anc.isEmpty() && anc.get(0) != 0;
        List<Long> evd = nums(f.get("[event dungeon]"));
        d.event = !evd.isEmpty() && evd.get(0) != 0;
        List<Long> cof = nums(f.get("[event dungeon cof]"));
        if (d.event && !cof.isEmpty()) d.usesCof = cof.get(0) != 0;
        List<Long> hell = nums(f.get("[hell dungeon]"));
        d.hell = !hell.isEmpty() && hell.get(0) == 1;
    }

    /** A12 ReadQuestFields 的简化版：标签 → 其后到下一个标签前的 token（同名标签只取第一次）。 */
    static Map<String, List<String>> fields(String text) {
        Map<String, List<String>> out = new LinkedHashMap<>();
        List<String> cur = null;
        for (String t : PvfText.tokenize(text)) {
            if (t.startsWith("[")) {
                String k = t.toLowerCase(Locale.ROOT);
                if (k.startsWith("[/")) { cur = null; continue; }
                if (out.containsKey(k)) { cur = null; continue; }
                cur = new ArrayList<>();
                out.put(k, cur);
            } else if (cur != null) cur.add(t);
        }
        return out;
    }

    private static List<Long> nums(List<String> l) {
        List<Long> out = new ArrayList<>();
        if (l == null) return out;
        for (String s : l) {
            Long v = PvfText.toLong(s);
            if (v == null) break;
            out.add(v);
        }
        return out;
    }

    // ------------------------------------------------------------------ 地图

    /** 地图定义，不存在返回 null。 */
    public MapDef map(int id) {
        if (!mapPaths().containsKey((long) id)) return null;
        MapDef m = mapCache.get(id);
        if (m != null) return m;
        m = parseMap(id, mapPaths().get((long) id));
        if (m != null) mapCache.put(id, m);
        return m;
    }

    /** 全部地图（首次调用并行解析全部 .map）。 */
    public List<MapDef> allMaps() {
        List<MapDef> a = allMaps;
        if (a != null) return a;
        synchronized (this) {
            if (allMaps == null) {
                List<Long> ids = new ArrayList<>(mapPaths().keySet());
                List<MapDef> parsed = ids.parallelStream()
                        .filter(id -> id >= 0 && id <= 65535)
                        .map(id -> map(id.intValue()))
                        .filter(java.util.Objects::nonNull)
                        .toList();
                allMaps = List.copyOf(parsed);
            }
            return allMaps;
        }
    }

    private MapDef parseMap(int mapId, String path) {
        String text = PvfText.read(pvf, path);
        if (text == null) return null;
        String fileName = baseName(path);
        boolean special = mapId >= 60000 || fileName.startsWith("hell_") || QUEST_MAP.matcher(fileName).matches();
        boolean isStart = fileName.startsWith("s");
        List<Integer> dungeons = new ArrayList<>(), npcs = new ArrayList<>();
        List<MapDef.MapMonster> mobs = new ArrayList<>();
        List<MapDef.MapObject> objs = new ArrayList<>();
        boolean boss = false, inDungeon = false, inMonster = false, inNpc = false, inObj = false, hasGreed = false;
        int gate = 0x0F, monsterLine = 0, objIndex = 0;
        String name = "";
        List<String> lines = PvfText.lines(text);
        for (int i = 0; i < lines.size(); i++) {
            String line = PvfText.strip(lines.get(i));
            if (line.isEmpty()) continue;
            if (PvfText.startsWithIgnoreCase(line, "[/dungeon]")) { inDungeon = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/monster]")) { inMonster = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/NPC]")) { inNpc = false; continue; }
            if (PvfText.startsWithIgnoreCase(line, "[/passive object]")) { inObj = false; continue; }
            if (inDungeon) {
                if (line.startsWith("[")) { inDungeon = false; i--; continue; }
                for (String p : PvfText.split(line)) { Long v = PvfText.toUInt(p); if (v != null) dungeons.add(v.intValue()); }
                continue;
            }
            if (inMonster) {
                if (line.startsWith("[")) { inMonster = false; i--; continue; }
                String[] p = PvfText.split(line);
                Integer mob = p.length >= 5 ? PvfText.toInt(p[0]) : null;
                if (mob != null && mob >= 0 && mob <= 65535) {
                    int team = PvfText.toInt(p[1], 0), minDiff = PvfText.toInt(p[2], 0);
                    Integer mx = PvfText.toInt(p[3]), my = PvfText.toInt(p[4]);
                    int role = 0;
                    String ll = line.toLowerCase(Locale.ROOT);
                    if (ll.contains("[boss]")) { role = 3; boss = true; }
                    else if (ll.contains("[super champion]")) role = 2;
                    else if (ll.contains("[champion]")) role = 1;
                    mobs.add(new MapDef.MapMonster(monsterLine, mob, team == 0 && minDiff > 0 && minDiff <= 3 ? minDiff : 0,
                            mx == null ? 0 : (short) (int) mx, my == null ? 0 : (short) (int) my, role));
                }
                monsterLine++;
                continue;
            }
            if (inNpc) {
                if (line.startsWith("[")) { inNpc = false; i--; continue; }
                String[] p = PvfText.split(line);
                Integer npc = p.length >= 1 ? PvfText.toInt(p[0]) : null;
                if (npc != null) npcs.add(npc);
                continue;
            }
            if (inObj) {
                if (line.startsWith("[")) { inObj = false; i--; continue; }
                String[] p = PvfText.split(line);
                if (p.length >= 3) {
                    Integer oid = PvfText.toInt(p[0]), ox = PvfText.toInt(p[1]), oy = PvfText.toInt(p[2]);
                    Integer oz = p.length >= 4 ? PvfText.toInt(p[3]) : Integer.valueOf(0);
                    if (oid != null && ox != null && oy != null) objs.add(new MapDef.MapObject(objIndex, oid, ox, oy, oz == null ? 0 : oz));
                }
                objIndex++;
                continue;
            }
            if (line.equalsIgnoreCase("[dungeon]")) inDungeon = true;
            else if (PvfText.startsWithIgnoreCase(line, "[type]")) {
                String rest = line.substring(6).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(++i));
                if (PvfText.indexOfIgnoreCase(rest, "[boss]") >= 0) boss = true;
            } else if (PvfText.startsWithIgnoreCase(line, "[greed]")) {
                String rest = line.substring(7).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(++i));
                String letters = upper(rest);
                if (!letters.isEmpty()) {
                    int m = letters.charAt(0) - 'A';
                    if (m >= 0 && m <= 15) { gate = m; hasGreed = true; }
                }
            } else if (line.equalsIgnoreCase("[monster]")) inMonster = true;
            else if (line.equalsIgnoreCase("[NPC]")) inNpc = true;
            else if (line.equalsIgnoreCase("[passive object]")) inObj = true;
            else if (PvfText.startsWithIgnoreCase(line, "[map name]") && name.isEmpty()) {
                String rest = line.substring(10).trim();
                if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(i + 1));
                name = PvfText.resolve(pvf, PvfText.firstToken(rest));
            }
        }
        if (!hasGreed) gate = 0x0F;
        return new MapDef(mapId, name, path, folderOf(path), dungeons, boss, isStart, special, gate, mobs, npcs, objs);
    }

    // ------------------------------------------------------------------ 实例

    /**
     * 生成副本实例（C# BuildDungeonInstance）：随机选起点（Boss 房与起点同下标配对，重合时换一个），
     * 每个门掩码非 0 的格子从「显式声明或同目录、非任务地图」的池中按门匹配程度挑地图（5 档回退），
     * 并按地图 [monster] 生成怪物（objId 从 100 起；非 Boss 房的 Boss 降为精英；Boss 房保证至少一只 Boss）。
     * 副本 10000（教程）固定为单房间地图 61000。不存在返回 null。
     */
    public DungeonInstance buildInstance(int dungeonId, int difficulty) {
        DungeonDef dgn = get(dungeonId);
        if (dgn == null) return null;
        ThreadLocalRandom rng = ThreadLocalRandom.current();
        if (dungeonId == 10000) {
            if (isA12()) {
                return buildA12TutorialInstance(dgn);
            }
            MapDef tut = map(61000);
            List<DungeonInstance.Room> rooms = new ArrayList<>();
            rooms.add(createRoom(0, 0, tut, 61000, 0, true, false, 1, 0));
            return new DungeonInstance(10000, 0, 1, dgn.expIncreasingPoint, 1, 1, 0, 0, 0xFF, 0xFF, false, rooms);
        }
        List<MapDef> maps = allMaps();
        int startChoice = rng.nextInt(dgn.startPositions.size());
        DungeonDef.GridPos start = dgn.startPositions.get(startChoice);
        boolean hasBoss = dgn.hasBossRoom && !dgn.bossPositions.isEmpty();
        DungeonDef.GridPos bossPos = null;
        if (hasBoss) {
            bossPos = dgn.bossPositions.get(startChoice < dgn.bossPositions.size() ? startChoice : rng.nextInt(dgn.bossPositions.size()));
            if (bossPos.x == start.x && bossPos.y == start.y && dgn.bossPositions.size() > 1) {
                for (DungeonDef.GridPos p : dgn.bossPositions) {
                    if (p.x != start.x || p.y != start.y) { bossPos = p; break; }
                }
            }
        }
        List<MapDef> normal = new ArrayList<>(), bossPool = new ArrayList<>();
        for (MapDef m : maps) {
            boolean belongs = m.dungeonIds.contains(dungeonId);
            if (!belongs && m.dungeonIds.isEmpty() && !dgn.folderKey.isEmpty() && m.folderKey.equalsIgnoreCase(dgn.folderKey)) belongs = true;
            if (!belongs || m.isQuestOrSpecialMap) continue;
            (m.isBossMap ? bossPool : normal).add(m);
        }
        int bx = hasBoss ? bossPos.x : 0xFF, by = hasBoss ? bossPos.y : 0xFF;
        int basis = Math.max(1, dgn.basisLevel);
        List<DungeonInstance.Room> rooms = new ArrayList<>();
        Set<Integer> used = new HashSet<>();
        for (int y = 0; y < dgn.gridHeight; y++) {
            for (int x = 0; x < dgn.gridWidth; x++) {
                int gate = dgn.gateMask(x, y);
                boolean isStart = x == start.x && y == start.y;
                boolean isBoss = hasBoss && x == bx && y == by;
                if (gate == 0 && !isStart && !isBoss) continue;
                MapDef chosen = pickMap(isBoss ? bossPool : normal, gate, isStart, isBoss, used, rng);
                if (chosen == null && isBoss) chosen = pickMap(normal, gate, false, true, used, rng);
                if (chosen != null) used.add(chosen.id);
                rooms.add(createRoom(x, y, chosen, chosen != null ? chosen.id : 1, gate, isStart, isBoss, basis, difficulty));
            }
        }
        return new DungeonInstance(dungeonId, difficulty, basis, dgn.expIncreasingPoint, dgn.gridWidth, dgn.gridHeight,
                start.x, start.y, bx, by, hasBoss, rooms);
    }

    /** 2011 国服 A12 新手引导（tutorial.dgn）：5x3 七房间布局（起点 0,1；Boss 3,0；地图 61000..61006）。 */
    private DungeonInstance buildA12TutorialInstance(DungeonDef dgn) {
        int[][] specs = {
                {0, 1, 61000, 1,  1, 0},
                {1, 1, 61001, 5,  0, 0},
                {2, 1, 61002, 5,  0, 0},
                {3, 1, 61003, 15, 0, 0},
                {3, 2, 61004, 2,  0, 0},
                {4, 1, 61005, 4,  0, 0},
                {3, 0, 61006, 8,  0, 1},
        };
        List<DungeonInstance.Room> rooms = new ArrayList<>();
        for (int[] sp : specs) {
            MapDef md = map(sp[2]);
            rooms.add(createRoom(sp[0], sp[1], md, sp[2], sp[3], sp[4] != 0, sp[5] != 0, 1, 0));
        }
        return new DungeonInstance(10000, 0, 1, dgn.expIncreasingPoint, 5, 3, 0, 1, 3, 0, true, rooms);
    }

    /** C# PickBestMap 的 5 档回退。 */
    private static MapDef pickMap(List<MapDef> pool, int req, boolean preferStart, boolean requireMonsters, Set<Integer> used,
                                  ThreadLocalRandom rng) {
        if (pool == null || pool.isEmpty()) return null;
        for (int tier = 0; tier < 5; tier++) {
            List<MapDef> cand = new ArrayList<>();
            for (MapDef m : pool) {
                if (requireMonsters && m.monsters.isEmpty() && tier < 4) continue;
                boolean unused = !used.contains(m.id);
                boolean exact = m.capableGateMask == req;
                boolean sup = (m.capableGateMask & req) == req;
                switch (tier) {
                    case 0 -> { if (unused && sup && (!preferStart || m.isStartCandidate) && (exact || preferStart)) cand.add(m); }
                    case 1 -> { if (unused && exact) cand.add(m); }
                    case 2 -> { if (unused && sup) cand.add(m); }
                    case 3 -> { if (sup) cand.add(m); }
                    default -> cand.add(m);
                }
            }
            if (!cand.isEmpty()) return cand.get(rng.nextInt(cand.size()));
        }
        return pool.get(0);
    }

    /** C# CreateRoomInstance。 */
    private DungeonInstance.Room createRoom(int x, int y, MapDef map, int fallbackMapId, int gate, boolean isStart, boolean isBoss,
                                            int basis, int difficulty) {
        DungeonInstance.Room room = new DungeonInstance.Room(x, y, map != null ? map.id : fallbackMapId, gate, isStart, isBoss);
        int next = 100;
        boolean hasBossMob = false;
        if (map != null) {
            for (MapDef.MapMonster sp : map.monsters) {
                if (sp.minDifficulty > difficulty) continue;
                int lv = monsters.level(sp.monsterId, basis + difficulty);
                int role = sp.role;
                if (!isBoss && role == 3) role = 1;
                if (role == 3) hasBossMob = true;
                room.aliveMonsters.add(new DungeonInstance.Monster(next++, sp.spawnIndex, sp.monsterId,
                        Math.max(1, Math.min(99, lv)), role, sp.x, sp.y));
            }
        }
        if (isBoss) {
            if (room.aliveMonsters.isEmpty()) {
                room.aliveMonsters.add(new DungeonInstance.Monster(next, 0, 2, Math.max(1, basis + difficulty), 3, 900, 260));
            } else if (!hasBossMob) {
                DungeonInstance.Monster best = null;
                for (DungeonInstance.Monster m : room.aliveMonsters) if (best == null || m.monsterId >= best.monsterId) best = m;
                if (best != null) best.role = 3;
            }
        }
        if (room.aliveMonsters.isEmpty() && !isBoss) room.cleared = true;
        return room;
    }

    /** 某副本的选图池（显式声明或同目录、非任务地图），用于调试。 */
    public List<MapDef> mapPool(int dungeonId) {
        DungeonDef dgn = get(dungeonId);
        List<MapDef> out = new ArrayList<>();
        if (dgn == null) return out;
        for (MapDef m : allMaps()) {
            boolean belongs = m.dungeonIds.contains(dungeonId)
                    || (m.dungeonIds.isEmpty() && !dgn.folderKey.isEmpty() && m.folderKey.equalsIgnoreCase(dgn.folderKey));
            if (belongs && !m.isQuestOrSpecialMap) out.add(m);
        }
        return out;
    }

    // ------------------------------------------------------------------ 经验

    private ExpParams exp() {
        ExpParams e = expParams;
        if (e != null) return e;
        e = new ExpParams();
        for (String raw : PvfText.lines(PvfText.read(pvf, "etc/serverparameter.etc"))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (PvfText.startsWithIgnoreCase(line, "[clear exp bonusrate]")) {
                Float v = PvfText.toFloat(line.substring(21)); if (v != null && v > 0f) e.clearRate = v;
            } else if (PvfText.startsWithIgnoreCase(line, "[monster exp bonusrate]")) {
                Float v = PvfText.toFloat(line.substring(23)); if (v != null && v > 0f) e.monsterRate = v;
            } else if (PvfText.startsWithIgnoreCase(line, "[dungeon difficulty exp bonusrate]")) {
                float[] a = floats(line.substring(34), 4); if (a != null) e.diffRates = a;
            } else if (PvfText.startsWithIgnoreCase(line, "[clear rank exp bonusrate]")) {
                float[] a = floats(line.substring(26), 5); if (a != null) e.rankRates = a;
            } else if (PvfText.startsWithIgnoreCase(line, "[party user number exp bonusrate]")) {
                float[] a = floats(line.substring(33), 4); if (a != null) e.partyRates = a;
            }
        }
        expParams = e;
        return e;
    }

    private static float[] floats(String s, int n) {
        String[] p = PvfText.split(s);
        if (p.length < n) return null;
        float[] a = new float[n];
        for (int i = 0; i < n; i++) {
            Float v = PvfText.toFloat(p[i]);
            if (v == null) return null;
            a[i] = v;
        }
        return a;
    }

    /**
     * 击杀经验（C# ComputeMonsterExp）：(18 + lv×14 + lv²×0.45) × 角色倍率（Boss 3、超级精英 2、精英 1.5）
     * × 难度倍率（serverparameter [dungeon difficulty exp bonusrate]）× [monster exp bonusrate] × 副本经验倍率
     * × 等级差惩罚（角色高 ≥12 级 0.25、≥7 级 0.65），四舍五入，至少 1。
     */
    public long monsterExp(int mobLv, int role, int diff, double expMult, int charLv) {
        ExpParams e = exp();
        int lv = Math.max(1, mobLv);
        float diffRate = diff >= 0 && diff < e.diffRates.length ? e.diffRates[diff] : 1.0f;
        float roleMult = role == 3 ? 3.0f : role == 2 ? 2.0f : role == 1 ? 1.5f : 1.0f;
        int lvDiff = charLv - lv;
        float pen = lvDiff >= 12 ? 0.25f : lvDiff >= 7 ? 0.65f : 1.0f;
        float mult = expMult > 0 ? (float) expMult : 1.0f;
        double raw = (18.0 + lv * 14.0 + lv * lv * 0.45) * roleMult * diffRate * e.monsterRate * mult * pen;
        return Math.max(1, (int) Math.round(raw));
    }

    /**
     * 通关经验（C# ComputeClearExp）：base = (100 + lv×95 + lv²×3.5) × 难度倍率 × [clear exp bonusrate] × 副本经验倍率（至少 50）；
     * rank = base × 评分加成（rankGrade 为客户端评分码：≥105 SSS、≥95 SS、≥85 S、≥70 A、≥55 B，对应
     * [clear rank exp bonusrate] 的 5 项）。
     */
    public ClearExp clearExp(int basisLv, int diff, double expMult, int rankGrade) {
        ExpParams e = exp();
        int lv = Math.max(1, basisLv);
        float diffRate = diff >= 0 && diff < e.diffRates.length ? e.diffRates[diff] : 1.0f;
        float mult = expMult > 0 ? (float) expMult : 1.0f;
        double b = (100.0 + lv * 95.0 + lv * lv * 3.5) * diffRate * e.clearRate * mult;
        long base = Math.max(50, (int) Math.round(b));
        float rate = 0f;
        if (rankGrade >= 105) rate = e.rankRates[4];
        else if (rankGrade >= 95) rate = e.rankRates[3];
        else if (rankGrade >= 85) rate = e.rankRates[2];
        else if (rankGrade >= 70) rate = e.rankRates[1];
        else if (rankGrade >= 55) rate = e.rankRates[0];
        long rank = Math.max(0, (int) Math.round(base * rate));
        return new ClearExp(base, rank);
    }

    /** serverparameter.etc [dungeon difficulty exp bonusrate]（4 项）。 */
    public List<Double> difficultyExpRates() { return toList(exp().diffRates); }

    /** serverparameter.etc [clear rank exp bonusrate]（B、A、S、SS、SSS）。 */
    public List<Double> rankExpRates() { return toList(exp().rankRates); }

    /** serverparameter.etc [party user number exp bonusrate]（1..4 人）。 */
    public List<Double> partyExpRates() { return toList(exp().partyRates); }

    private static List<Double> toList(float[] a) {
        List<Double> l = new ArrayList<>();
        for (float f : a) l.add((double) f);
        return l;
    }

    // ------------------------------------------------------------------ DungeonRules

    /** 评分等级 → 加成下标（C# DungeonRules.RankBonusIndexFromGrade）：0=F..B、1=A、2=S、3=SS、4=SSS（rankGrade 0..8）。 */
    public int rankBonusIndexFromGrade(int rankGrade) {
        if (rankGrade >= 8) return 4;
        if (rankGrade == 7) return 3;
        if (rankGrade == 6) return 2;
        if (rankGrade == 5) return 1;
        return 0;
    }

    /** 通关后解锁的难度（C# UnlockedDifficulty）：普通→冒险、冒险→勇士、勇士且评分下标 ≥2（S 以上）→王者，否则不变。 */
    public int unlockedDifficulty(int currentDiff, int rankBonusIndex) {
        if (currentDiff == 0) return 1;
        if (currentDiff == 1) return 2;
        if (currentDiff == 2 && rankBonusIndex >= 2) return 3;
        return currentDiff;
    }

    /**
     * 判断上行包是否为被动对象（可破坏物）被破坏（C# DungeonRules.IsPassiveObjectDestruction）：
     * 标志位偏移 = 26 + 10 × body[20]，标志为 1 时返回对象模板编号（body[0..1] 小端），否则 -1。
     */
    public int passiveObjectTemplate(byte[] body) {
        if (body == null || body.length <= 26) return -1;
        int off = 26 + 10 * (body[20] & 0xFF);
        if (off >= body.length) return -1;
        if (body[off] == 1) return (body[0] & 0xFF) | ((body[1] & 0xFF) << 8);
        return -1;
    }

    // ------------------------------------------------------------------ 工具

    private static String baseName(String path) {
        String p = path == null ? "" : path;
        int s = p.lastIndexOf('/');
        String f = s >= 0 ? p.substring(s + 1) : p;
        int dot = f.lastIndexOf('.');
        return (dot > 0 ? f.substring(0, dot) : f).toLowerCase(Locale.ROOT);
    }

    /** C# ExtractFolderKey：dungeon/ 下取文件名，其它取所在目录名。 */
    private static String folderOf(String path) {
        String p = path == null ? "" : path;
        if (p.startsWith("dungeon/")) return baseName(p);
        int s = p.lastIndexOf('/');
        String dir = s >= 0 ? p.substring(0, s) : "";
        int s2 = dir.lastIndexOf('/');
        return (s2 >= 0 ? dir.substring(s2 + 1) : dir).toLowerCase(Locale.ROOT);
    }

    private static String upper(String s) {
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) if (c >= 'A' && c <= 'Z') sb.append(c);
        return sb.toString();
    }

    private static int backticks(String s) {
        int n = 0;
        for (char c : s.toCharArray()) if (c == '`') n++;
        return n;
    }

    private static int[] pair(String s) {
        String[] p = PvfText.split(s);
        if (p.length < 2) return null;
        Integer a = PvfText.toInt(p[0]), b = PvfText.toInt(p[1]);
        return a == null || b == null ? null : new int[]{a, b};
    }

    private static Integer inlineOrNext(List<String> lines, int idx, String line, String tag) {
        String rest = line.substring(tag.length()).trim();
        if (rest.isEmpty() && idx + 1 < lines.size()) rest = PvfText.strip(lines.get(idx + 1));
        return PvfText.toInt(PvfText.firstToken(rest));
    }

    /** 通关经验结果。 */
    @ScriptExposed
    public static final class ClearExp {
        /** 基础通关经验。 */
        public final long base;
        /** 评分加成经验。 */
        public final long rank;
        /** 合计。 */
        public final long total;

        ClearExp(long base, long rank) {
            this.base = base;
            this.rank = rank;
            this.total = base + rank;
        }
    }

    /** 统计（管理接口用）。 */
    Map<String, Object> stats() {
        Map<String, Object> m = new HashMap<>();
        m.put("dungeons", dungeonPaths().size());
        m.put("maps", mapPaths().size());
        return m;
    }

}
