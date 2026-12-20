package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/** 地图定义（map/map.lst → .map），按 C# DungeonService.ParseMap 逐行解析。 */
@ScriptExposed
public final class MapDef {

    /** 地图编号。 */
    public final int id;
    /** 中文名（[map name]），可能为空串。 */
    public final String name;
    /** .map 路径（小写）。 */
    public final String path;
    /** 所在目录名（小写），无 [dungeon] 声明时据此归属副本。 */
    public final String folderKey;
    /** [dungeon] 显式声明所属的副本编号。 */
    public final List<Integer> dungeonIds;
    /** Boss 地图（[type] 含 [boss] 或有 [boss] 怪物）。 */
    public final boolean isBossMap;
    /** 起点候选（文件名以 s 开头）。 */
    public final boolean isStartCandidate;
    /** 任务/特殊地图（编号 ≥ 60000、hell_ 开头或文件名以 q+数字结尾），不参与随机选图。 */
    public final boolean isQuestOrSpecialMap;
    /** [greed] 首字母 - 'A' 得到的可开门掩码（缺省 0x0F 全开）。 */
    public final int capableGateMask;
    /** [monster] 刷怪点。 */
    public final List<MapMonster> monsters;
    /** [NPC] 编号列表。 */
    public final List<Integer> npcs;
    /** [passive object] 可破坏物/装饰物。 */
    public final List<MapObject> passiveObjects;

    MapDef(int id, String name, String path, String folderKey, List<Integer> dungeonIds, boolean isBossMap, boolean isStart,
           boolean isSpecial, int gateMask, List<MapMonster> monsters, List<Integer> npcs, List<MapObject> objects) {
        this.id = id;
        this.name = name;
        this.path = path;
        this.folderKey = folderKey;
        this.dungeonIds = List.copyOf(dungeonIds);
        this.isBossMap = isBossMap;
        this.isStartCandidate = isStart;
        this.isQuestOrSpecialMap = isSpecial;
        this.capableGateMask = gateMask;
        this.monsters = List.copyOf(monsters);
        this.npcs = List.copyOf(npcs);
        this.passiveObjects = List.copyOf(objects);
    }

    /** 地图刷怪点（C# MapMonsterSpawn）。 */
    @ScriptExposed
    public static final class MapMonster {
        /** [monster] 块内的行序号（含无法解析的行），即客户端 spawnIdx。 */
        public final int spawnIndex;
        /** 怪物编号。 */
        public final int monsterId;
        /** 出现的最低难度（第 2 列为 0 且第 3 列为 1..3 时取第 3 列，否则 0）。 */
        public final int minDifficulty;
        /** X 坐标。 */
        public final int x;
        /** Y 坐标。 */
        public final int y;
        /** 角色：0 普通、1 精英、2 超级精英、3 Boss（按行内 [boss]/[super champion]/[champion]）。 */
        public final int role;

        MapMonster(int spawnIndex, int monsterId, int minDifficulty, int x, int y, int role) {
            this.spawnIndex = spawnIndex;
            this.monsterId = monsterId;
            this.minDifficulty = minDifficulty;
            this.x = x;
            this.y = y;
            this.role = role;
        }
    }

    /** [passive object] 一项：对象编号与坐标（passiveobject.lst 编号）。 */
    @ScriptExposed
    public static final class MapObject {
        /** 在 [passive object] 块中的序号。 */
        public final int index;
        /** passiveobject 编号。 */
        public final int objectId;
        /** X。 */
        public final int x;
        /** Y。 */
        public final int y;
        /** Z。 */
        public final int z;

        MapObject(int index, int objectId, int x, int y, int z) {
            this.index = index;
            this.objectId = objectId;
            this.x = x;
            this.y = y;
            this.z = z;
        }
    }
}
