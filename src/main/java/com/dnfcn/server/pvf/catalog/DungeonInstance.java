package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.List;

/**
 * 一次副本运行的实例（C# DungeonService.DungeonInstance），由 {@link DungeonCatalog#buildInstance} 生成。
 * <p>
 * 可变对象：只应由创建它的会话线程读写，不做同步。JS 可直接修改 public 非 final 字段
 * （cleared、killCount、totalScore 等），房间与怪物见 {@link Room} / {@link Monster}。
 */
@ScriptExposed
public final class DungeonInstance {

    /** 副本编号。 */
    public final int dungeonId;
    /** 难度 0..3。 */
    public final int difficulty;
    /** 基准等级（≥1）。 */
    public final int basisLevel;
    /** 经验倍率（[experience increasing point]）。 */
    public final double expIncreasingPoint;
    /** 网格宽。 */
    public final int gridWidth;
    /** 网格高。 */
    public final int gridHeight;
    /** 起点 X。 */
    public final int startX;
    /** 起点 Y。 */
    public final int startY;
    /** Boss 房 X（无 Boss 房为 255）。 */
    public final int bossX;
    /** Boss 房 Y（无 Boss 房为 255）。 */
    public final int bossY;
    /** 是否有 Boss 房。 */
    public final boolean hasBossRoom;
    /** 全部房间（按 y、x 顺序）。 */
    public final List<Room> rooms;

    /** 副本是否已通关（脚本维护）。 */
    public boolean cleared;
    /** 开始时间（毫秒时间戳）。 */
    public long startTimeMs = System.currentTimeMillis();
    /** 击杀数（脚本维护）。 */
    public int killCount;
    /** 总评分（脚本维护）。 */
    public int totalScore;
    /** 当前所在房间 X（脚本维护，初始为起点）。 */
    public int currentX;
    /** 当前所在房间 Y（脚本维护，初始为起点）。 */
    public int currentY;

    DungeonInstance(int dungeonId, int difficulty, int basisLevel, double expPoint, int w, int h, int sx, int sy,
                    int bx, int by, boolean hasBoss, List<Room> rooms) {
        this.dungeonId = dungeonId;
        this.difficulty = difficulty;
        this.basisLevel = basisLevel;
        this.expIncreasingPoint = expPoint;
        this.gridWidth = w;
        this.gridHeight = h;
        this.startX = sx;
        this.startY = sy;
        this.bossX = bx;
        this.bossY = by;
        this.hasBossRoom = hasBoss;
        this.rooms = rooms;
        this.currentX = sx;
        this.currentY = sy;
    }

    /** 房间键：(y &lt;&lt; 8) | x（C# RoomKey）。 */
    public int roomKey(int x, int y) {
        return (y << 8) | x;
    }

    /** 坐标 (x, y) 的房间，不存在返回 null。 */
    public Room room(int x, int y) {
        for (Room r : rooms) if (r.x == x && r.y == y) return r;
        return null;
    }

    /** 起点房间。 */
    public Room startRoom() {
        return room(startX, startY);
    }

    /** Boss 房间，无则 null。 */
    public Room bossRoom() {
        return hasBossRoom ? room(bossX, bossY) : null;
    }

    /** 当前房间（currentX/currentY）。 */
    public Room currentRoom() {
        return room(currentX, currentY);
    }

    /** 在全部房间中查找存活怪物，不存在返回 null。 */
    public Monster findMonster(int objId) {
        for (Room r : rooms) {
            Monster m = r.monster(objId);
            if (m != null) return m;
        }
        return null;
    }

    /** 已通关的房间数。 */
    public int clearedRoomCount() {
        int n = 0;
        for (Room r : rooms) if (r.isCleared()) n++;
        return n;
    }

    /** 经过的秒数。 */
    public long elapsedSeconds() {
        return Math.max(0, (System.currentTimeMillis() - startTimeMs) / 1000);
    }

    /** 副本房间（C# DungeonRoomInstance）。 */
    @ScriptExposed
    public static final class Room {
        /** 列。 */
        public final int x;
        /** 行。 */
        public final int y;
        /** 地图编号。 */
        public final int mapId;
        /** 门掩码（bit0 右、bit1 上、bit2 左、bit3 下）。 */
        public final int gateMask;
        /** 是否起点房。 */
        public final boolean isStartRoom;
        /** 是否 Boss 房。 */
        public final boolean isBossRoom;
        /** 存活怪物（可增删）。 */
        public final List<Monster> aliveMonsters = new ArrayList<>();
        /** 已击杀怪物（killMonster 自动追加）。 */
        public final List<Monster> killedMonsters = new ArrayList<>();
        /** 已破坏的被动对象（可破坏物）编号，回到房间时需重放（问题 10）。 */
        public final List<Integer> destroyedObjects = new ArrayList<>();
        /** 是否已进入过。 */
        public boolean visited;
        /** 是否已清理。 */
        public boolean cleared;

        Room(int x, int y, int mapId, int gateMask, boolean start, boolean boss) {
            this.x = x;
            this.y = y;
            this.mapId = mapId;
            this.gateMask = gateMask;
            this.isStartRoom = start;
            this.isBossRoom = boss;
        }

        /** 查找存活怪物。 */
        public Monster monster(int objId) {
            for (Monster m : aliveMonsters) if (m.objId == objId) return m;
            return null;
        }

        /** 击杀怪物：从存活列表移除并加入 killedMonsters；房间无存活怪物时自动 cleared = true。返回被击杀的怪物或 null。 */
        public Monster killMonster(int objId) {
            for (int i = 0; i < aliveMonsters.size(); i++) {
                Monster m = aliveMonsters.get(i);
                if (m.objId == objId) {
                    aliveMonsters.remove(i);
                    killedMonsters.add(m);
                    if (aliveMonsters.isEmpty()) cleared = true;
                    return m;
                }
            }
            return null;
        }

        /** 追加一只怪物（如召唤/事件怪），objId 自动取当前最大值 + 1，返回新怪物。 */
        public Monster addMonster(int monsterId, int level, int role, int x, int y) {
            int next = 100;
            for (Monster m : aliveMonsters) next = Math.max(next, m.objId + 1);
            for (Monster m : killedMonsters) next = Math.max(next, m.objId + 1);
            Monster m = new Monster(next, 0, monsterId, level, role, x, y);
            aliveMonsters.add(m);
            cleared = false;
            return m;
        }

        /** 是否已清理（cleared 标志或没有存活怪物）。 */
        public boolean isCleared() {
            return cleared || aliveMonsters.isEmpty();
        }

        /** 存活怪物数。 */
        public int aliveCount() {
            return aliveMonsters.size();
        }

        /** 是否还有存活的 Boss（role = 3）。 */
        public boolean bossAlive() {
            for (Monster m : aliveMonsters) if (m.role == 3) return true;
            return false;
        }

        /** 记录被动对象被破坏（重复记录忽略）。 */
        public void destroyObject(int objectId) {
            if (!destroyedObjects.contains(objectId)) destroyedObjects.add(objectId);
        }

        /** 被动对象是否已被破坏。 */
        public boolean isObjectDestroyed(int objectId) {
            return destroyedObjects.contains(objectId);
        }

        /** 是否有通往 dir 的门：0 右、1 上、2 左、3 下。 */
        public boolean hasGate(int dir) {
            return dir >= 0 && dir < 4 && (gateMask & (1 << dir)) != 0;
        }
    }

    /** 房间内的怪物实例（C# RoomMonsterInstance）。 */
    @ScriptExposed
    public static final class Monster {
        /** 房间内对象编号（从 100 起分配）。 */
        public final int objId;
        /** 地图 [monster] 行序号。 */
        public final int spawnIndex;
        /** 怪物编号。 */
        public final int monsterId;
        /** 等级 1..99。 */
        public int level;
        /** 角色：0 普通、1 精英、2 超级精英、3 Boss。 */
        public int role;
        /** X。 */
        public final int x;
        /** Y。 */
        public final int y;

        Monster(int objId, int spawnIndex, int monsterId, int level, int role, int x, int y) {
            this.objId = objId;
            this.spawnIndex = spawnIndex;
            this.monsterId = monsterId;
            this.level = level;
            this.role = role;
            this.x = x;
            this.y = y;
        }

        /** 是否 Boss。 */
        public boolean isBoss() {
            return role == 3;
        }
    }
}
