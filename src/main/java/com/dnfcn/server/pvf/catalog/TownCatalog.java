package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * 城镇目录 {@code pvf.towns}：town/town.lst → .twn 的区域、赛丽亚房间（gate 区域）出生点、
 * 地下城返回点，以及 etc/serverparameter.etc [stamina recovery cost]。
 * <p>
 * 逐行移植自 C# Pvf/TownService.cs（ParseTwnFile、ComputeDungeonReturnFromMap、NormalizeVillage、
 * GetGateArea、GetSafeDungeonReturnPos、GetStaminaRecoveryCost）。首次访问时解析全部城镇并缓存。
 */
@ScriptExposed
public final class TownCatalog {

    private final PvfService pvf;
    private volatile Map<Integer, TownDef> towns;
    private volatile List<Integer> staminaCosts;

    public TownCatalog(PvfService pvf) {
        this.pvf = pvf;
    }

    private Map<Integer, TownDef> towns() {
        Map<Integer, TownDef> t = towns;
        if (t != null) return t;
        synchronized (this) {
            if (towns == null) towns = load();
            return towns;
        }
    }

    private Map<Integer, TownDef> load() {
        Map<Integer, TownDef> out = new TreeMap<>();
        for (var e : pvf.lst("town/town.lst").entrySet()) {
            long k = e.getKey();
            if (k <= 0 || k > 255) continue;
            String text = PvfText.read(pvf, e.getValue());
            if (text == null) continue;
            out.put((int) k, parse((int) k, e.getValue(), text));
        }
        return Collections.unmodifiableMap(out);
    }

    private TownDef parse(int village, String path, String text) {
        List<TownArea> areas = new ArrayList<>();
        int gateArea = 1, gateX = 474, gateY = 234, mustClear = -1;
        String name = "";
        boolean inArea = false, inMinimap = false;
        int stage = 0;
        AreaParse cur = null;
        List<String> lines = PvfText.lines(text);
        for (int i = 0; i < lines.size(); i++) {
            String line = PvfText.strip(lines.get(i));
            if (line.isEmpty()) continue;
            if (line.equalsIgnoreCase("[area]")) {
                inArea = true;
                inMinimap = false;
                stage = 0;
                cur = new AreaParse();
                continue;
            }
            if (line.equalsIgnoreCase("[/area]")) {
                if (inArea && cur != null) {
                    if ("gate".equalsIgnoreCase(cur.type)) {
                        gateArea = cur.id;
                        gateX = cur.gateX;
                        gateY = cur.gateY;
                    }
                    if (!cur.map.isEmpty()) computeReturn(cur);
                    final int cid = cur.id;
                    areas.removeIf(a -> a.areaId == cid);
                    areas.add(cur.build());
                }
                inArea = false;
                inMinimap = false;
                cur = null;
                continue;
            }
            if (!inArea || cur == null) {
                if (PvfText.startsWithIgnoreCase(line, "[name]") && name.isEmpty()) {
                    String rest = line.substring(6).trim();
                    if (rest.isEmpty() && i + 1 < lines.size()) rest = PvfText.strip(lines.get(i + 1));
                    name = PvfText.resolve(pvf, PvfText.firstToken(rest));
                } else if (PvfText.startsWithIgnoreCase(line, "[dungeon what must be cleared]")) {
                    mustClear = PvfText.toInt(PvfText.firstToken(line.substring(30)), -1);
                }
                continue;
            }
            if (PvfText.indexOfIgnoreCase(line, "[minimap rect]") >= 0) { inMinimap = true; continue; }
            if (PvfText.indexOfIgnoreCase(line, "[/minimap rect]") >= 0) { inMinimap = false; continue; }
            if (inMinimap) continue;
            if (stage == 0) {
                Integer aid = PvfText.toInt(line);
                if (aid != null && aid >= 0 && aid <= 255) { cur.id = aid; stage = 1; }
            } else if (stage == 1) {
                String mp = trimChars(line, "`\"'").trim();
                if (!mp.isEmpty()) { cur.map = mp; stage = 2; }
            } else if (stage == 2) {
                cur.type = trimChars(line, "`\"'[]").trim().toLowerCase(Locale.ROOT);
                stage = 3;
            } else {
                String[] nums = PvfText.split(line);
                for (String n : nums) { Integer v = PvfText.toInt(n); if (v != null) cur.data.add(v); }
                if ("gate".equalsIgnoreCase(cur.type) && nums.length >= 2) {
                    Integer gx = PvfText.toInt(nums[0]), gy = PvfText.toInt(nums[1]);
                    if (gx != null && gy != null) { cur.gateX = (short) (int) gx; cur.gateY = (short) (int) gy; }
                }
            }
        }
        areas.sort((a, b) -> Integer.compare(a.areaId, b.areaId));
        return new TownDef(village, name, path, gateArea, gateX, gateY, mustClear, areas);
    }

    private static String trimChars(String s, String chars) {
        int a = 0, b = s.length();
        while (a < b && chars.indexOf(s.charAt(a)) >= 0) a++;
        while (b > a && chars.indexOf(s.charAt(b - 1)) >= 0) b--;
        return s.substring(a, b);
    }

    /** C# ComputeDungeonReturnFromMap：根据 [town movable area] 中的地下城入口（tv=ta=-1）与可行走区域计算返回点。 */
    private void computeReturn(AreaParse area) {
        String rel = area.map.replace('\\', '/');
        while (rel.startsWith("/")) rel = rel.substring(1);
        String full = rel.toLowerCase(Locale.ROOT).startsWith("map/") ? rel : "map/" + rel;
        String text = PvfText.read(pvf, full);
        if (text == null) return;
        boolean inTown = false, inVirtual = false, foundPortal = false, foundWalk = false;
        int px = 0, py = 0, pw = 0, ph = 0;
        int minX = Integer.MAX_VALUE, maxX = Integer.MIN_VALUE, minY = Integer.MAX_VALUE, maxY = Integer.MIN_VALUE;
        for (String raw : PvfText.lines(text)) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (line.equalsIgnoreCase("[town movable area]")) { inTown = true; continue; }
            if (line.equalsIgnoreCase("[/town movable area]")) { inTown = false; continue; }
            if (line.equalsIgnoreCase("[virtual movable area]")) { inVirtual = true; continue; }
            if (line.equalsIgnoreCase("[/virtual movable area]")) { inVirtual = false; continue; }
            String[] p = PvfText.split(line);
            if (inTown) {
                if (p.length >= 6) {
                    Integer x = PvfText.toInt(p[0]), y = PvfText.toInt(p[1]), w = PvfText.toInt(p[2]), h = PvfText.toInt(p[3]),
                            tv = PvfText.toInt(p[4]), ta = PvfText.toInt(p[5]);
                    if (x != null && y != null && w != null && h != null && tv != null && ta != null && tv == -1 && ta == -1) {
                        foundPortal = true;
                        px = x; py = y; pw = w; ph = h;
                    }
                }
            } else if (inVirtual) {
                if (p.length >= 4) {
                    Integer x = PvfText.toInt(p[0]), y = PvfText.toInt(p[1]), w = PvfText.toInt(p[2]), h = PvfText.toInt(p[3]);
                    if (x != null && y != null && w != null && h != null) {
                        foundWalk = true;
                        minX = Math.min(minX, x);
                        maxX = Math.max(maxX, x + w);
                        minY = Math.min(minY, y);
                        maxY = Math.max(maxY, y + h);
                    }
                }
            }
        }
        if (foundPortal && foundWalk) {
            int midX = (minX + maxX) / 2;
            int portalMid = px + pw / 2;
            int rx = portalMid >= midX ? px - 75 : px + pw + 75;
            int ry = py + ph / 2;
            if (rx < minX + 40) rx = minX + 40;
            if (rx > maxX - 40) rx = maxX - 40;
            if (ry < minY + 20) ry = minY + 20;
            if (ry > maxY - 20) ry = maxY - 20;
            area.hasReturn = true;
            area.returnX = (short) rx;
            area.returnY = (short) ry;
        }
    }

    // ------------------------------------------------------------------ 公开 API

    /** 城镇定义，不存在返回 null。 */
    public TownDef get(int village) { return towns().get(village); }

    /** 全部城镇。 */
    public List<TownDef> all() { return List.copyOf(towns().values()); }

    /** 规范化村庄编号（C# NormalizeVillage，对应客户端 0x41178C）：7/8（势力战/公会）→ 2，存在则原样，否则 1。 */
    public int normalizeVillage(int village) {
        if (village == 7 || village == 8) return 2;
        return towns().containsKey(village) ? village : 1;
    }

    /** 赛丽亚房间（gate 区域）与出生点（C# GetGateArea），未知城镇返回 {area:1, x:474, y:234}。 */
    public GatePos gateArea(int village) {
        TownDef t = towns().get(normalizeVillage(village));
        if (t != null) return new GatePos(t.gateAreaId, t.gateX, t.gateY);
        return new GatePos(1, 474, 234);
    }

    /**
     * 从副本返回城镇时的安全坐标（C# GetSafeDungeonReturnPos）：该区域地图算出了返回点则用之，
     * 否则 fallback 坐标大于 80 时用 fallback，不然用 (320, 230)。
     */
    public Point safeReturn(int village, int area, int fallbackX, int fallbackY) {
        TownDef t = towns().get(normalizeVillage(village));
        TownArea a = t == null ? null : t.area(area);
        if (a != null && a.hasDungeonReturnPos) return new Point(a.dungeonReturnX, a.dungeonReturnY);
        return new Point(fallbackX > 80 ? fallbackX : 320, fallbackY > 80 ? fallbackY : 230);
    }

    /** serverparameter.etc [stamina recovery cost]：下标 = 等级-1 的解除虚弱基础费用。 */
    public List<Integer> staminaRecoveryCosts() {
        List<Integer> c = staminaCosts;
        if (c != null) return c;
        List<Integer> list = new ArrayList<>();
        boolean in = false;
        for (String raw : PvfText.lines(PvfText.read(pvf, "etc/serverparameter.etc"))) {
            String line = PvfText.strip(raw);
            if (line.isEmpty()) continue;
            if (PvfText.indexOfIgnoreCase(line, "[stamina recovery cost]") >= 0) { in = true; continue; }
            if (PvfText.indexOfIgnoreCase(line, "[/stamina recovery cost]") >= 0) break;
            if (in) { Integer v = PvfText.toInt(line); if (v != null) list.add(v); }
        }
        staminaCosts = c = List.copyOf(list);
        return c;
    }

    /** 解除虚弱费用（C# GetStaminaRecoveryCost，对应客户端 sub_9B9690）：table[等级-1] × (100 - 体力) / 90；体力 ≥ 100 为 0。 */
    public long staminaRecoveryCost(int level, int stamina) {
        if (stamina >= 100) return 0;
        List<Integer> t = staminaRecoveryCosts();
        if (t.isEmpty()) return 0;
        int lv = Math.max(1, Math.min(level, t.size()));
        return (long) t.get(lv - 1) * (100 - stamina) / 90;
    }

    private static final class AreaParse {
        int id;
        String map = "", type = "";
        int gateX = 474, gateY = 234, returnX = 320, returnY = 240;
        boolean hasReturn;
        final List<Integer> data = new ArrayList<>();

        TownArea build() {
            return new TownArea(id, map, type, gateX, gateY, hasReturn, returnX, returnY, data);
        }
    }

    /** 城镇定义。 */
    @ScriptExposed
    public static final class TownDef {
        /** 村庄编号（town.lst）。 */
        public final int village;
        /** 中文名。 */
        public final String name;
        /** .twn 路径。 */
        public final String path;
        /** gate（赛丽亚房间）区域编号，缺省 1。 */
        public final int gateAreaId;
        /** gate 区域出生 X（缺省 474）。 */
        public final int gateX;
        /** gate 区域出生 Y（缺省 234）。 */
        public final int gateY;
        /** [dungeon what must be cleared] 进入前需通关的副本，-1 无。 */
        public final int dungeonMustBeCleared;
        /** 区域列表（按编号）。 */
        public final List<TownArea> areas;

        TownDef(int village, String name, String path, int gateAreaId, int gateX, int gateY, int mustClear, List<TownArea> areas) {
            this.village = village;
            this.name = name;
            this.path = path;
            this.gateAreaId = gateAreaId;
            this.gateX = gateX;
            this.gateY = gateY;
            this.dungeonMustBeCleared = mustClear;
            this.areas = List.copyOf(areas);
        }

        /** 区域，不存在返回 null。 */
        public TownArea area(int areaId) {
            for (TownArea a : areas) if (a.areaId == areaId) return a;
            return null;
        }
    }

    /** 城镇区域（C# TownAreaInfo）。 */
    @ScriptExposed
    public static final class TownArea {
        /** 区域编号。 */
        public final int areaId;
        /** 地图脚本路径（相对 map/，原样）。 */
        public final String mapPath;
        /** 区域类型（小写去括号）：normal、gate、dungeon gate、pub、fishing place …。 */
        public final String areaType;
        /** gate 区域出生 X。 */
        public final int gateSpawnX;
        /** gate 区域出生 Y。 */
        public final int gateSpawnY;
        /** 是否算出了地下城返回点。 */
        public final boolean hasDungeonReturnPos;
        /** 地下城返回 X（缺省 320）。 */
        public final int dungeonReturnX;
        /** 地下城返回 Y（缺省 240）。 */
        public final int dungeonReturnY;
        /** 类型后的整数资料（gate 为出生坐标，dungeon gate 为地下城区域编号等）。 */
        public final List<Integer> typeData;

        TownArea(int areaId, String mapPath, String areaType, int gx, int gy, boolean hasReturn, int rx, int ry, List<Integer> data) {
            this.areaId = areaId;
            this.mapPath = mapPath;
            this.areaType = areaType;
            this.gateSpawnX = gx;
            this.gateSpawnY = gy;
            this.hasDungeonReturnPos = hasReturn;
            this.dungeonReturnX = rx;
            this.dungeonReturnY = ry;
            this.typeData = List.copyOf(data);
        }
    }

    /** gate 区域与出生点。 */
    @ScriptExposed
    public static final class GatePos {
        /** 区域编号。 */
        public final int area;
        /** X。 */
        public final int x;
        /** Y。 */
        public final int y;

        GatePos(int area, int x, int y) {
            this.area = area;
            this.x = x;
            this.y = y;
        }
    }

    /** 坐标。 */
    @ScriptExposed
    public static final class Point {
        /** X。 */
        public final int x;
        /** Y。 */
        public final int y;

        Point(int x, int y) {
            this.x = x;
            this.y = y;
        }
    }
}
