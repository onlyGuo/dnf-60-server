package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.catalog.DungeonDef;
import com.dnfcn.server.pvf.catalog.MapDef;
import com.dnfcn.server.pvf.catalog.QuestDef;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 副本 / 战斗 / 组队协议的端到端测试（DNF_test.exe 字节格式以 C# 服务端为准）。
 * <p>
 * 单人：登录 → 建角 → 进游戏 → 15 选择 → 16 进入副本 1 → 40 → 击杀（0:29 的 objId）→ 掉落 / 经验 → 拾取 → 可破坏物（换房回来不复活）
 * → 48 换房直到 Boss 房 → 0:31 → 49 评分 → 0:35 → 72/73/74 翻牌 → 75 选择其他地下城（问题 #8）→ 142 回城；
 * 断线检查经验、金币、物品、疲劳、副本进度、任务击杀计数入库；重登后再验证角色死亡 + 复活币、放弃副本虚弱。
 * 组队：两个客户端组队，队长进副本，队员同步进入并击杀，队长收到 0:38。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=37001",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=37101",
        "dnf.channel.list[0].name=副本测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class DungeonFlowIT {

    static final int CHANNEL_PORT = 37101;
    static final int DUNGEON = 1;

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired PvfCatalogs catalogs;

    final List<Long> accounts = new ArrayList<>();
    final List<String> log = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
        System.out.println("===== 副本流程 =====");
        log.forEach(System.out::println);
    }

    private void step(String s) {
        log.add(log.size() + 1 + ". " + s);
    }

    /** 房间内怪物（0:29 解析结果）。 */
    record Mob(int objId, int monsterId, int level, int role) {}

    /** 一个房间（0:29）。 */
    record Room(int x, int y, int mode, int mapId, List<Mob> mobs) {}

    /** 运行中统计。 */
    static final class Stats {
        long gold;
        final List<Integer> items = new ArrayList<>();
        final List<Integer> killedMonsters = new ArrayList<>();
        int drops;
        int expPackets;
    }

    // =====================================================================
    // 单人完整流程
    // =====================================================================

    @Test
    void soloDungeonFlow() throws Exception {
        String user = "dg_" + Long.toString(System.currentTimeMillis() % 100000000L, 36);
        String pass = "secret123";
        long accountId = auth.register(user, pass, AuthService.ROLE_PLAYER);
        accounts.add(accountId);
        String charName = "副本" + ThreadLocalRandom.current().nextInt(1000, 9999);
        step("注册测试账号 " + user + " id=" + accountId);

        long charId;
        long exp0;
        int hunt = 0;
        long huntInitial = 0;
        Stats st = new Stats();
        int destroyedTpl = 0x1234;
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass, accountId);
            c.send(5, new FakeClient.Payload().u8(0).lenStr(charName, FakeClient.GBK).build());
            c.expect(1, 5);
            c.expect(0, 2);
            charId = jdbc.queryForObject("SELECT id FROM characters WHERE account_id = ? AND deleted = 0", Long.class, accountId);
            // 已完成教程的 8 级角色（放弃副本虚弱惩罚要求 6 级以上）
            exp0 = catalogs.jobs().expForLevel(8);
            jdbc.update("UPDATE characters SET tutorial_done = 1, level = 8, exp = ?, gold = 1000 WHERE id = ?", exp0, charId);
            // 准备一个 [hunt monster] 任务（问题 #12/#16）
            QuestDef hq = findHuntQuest();
            if (hq != null) {
                hunt = hq.id;
                huntInitial = catalogs.quests().initialTrigger(hq);
                jdbc.update("INSERT INTO character_quests (character_id, quest_id, state, progress) VALUES (?, ?, 1, ?)", charId, hunt, huntInitial);
                step("插入击杀任务 " + hunt + " " + hq.name + " intData=" + hq.intData + " trigger=" + huntInitial + "（副本 " + huntDungeon + "）");
            }
            select(c);
            step("建角 " + charName + "（Lv8，已完成教程）并进入游戏");

            // ---------------- 15 地下城选择 ----------------
            c.send(15, new byte[0]);
            FakeClient.Frame f = c.expect(1, 15);
            assertEquals(0, f.reader().u8());
            assertEquals(0x15, f.body()[1] & 0xFF);
            c.expect(0, 9);
            f = c.expect(0, 26);
            assertEquals(0, f.reader().u8());
            f = c.expect(0, 27);
            FakeClient.Reader r = f.reader();
            r.u32();
            assertEquals(1, r.u8());
            r.u8();
            assertEquals(1, r.u8());
            assertEquals((int) (charId & 0xFFFF), r.u16());
            step("START_GAME → 1:15 {0,0x15}, 0:9, 0:26 {0}, 0:27（1 人）");

            // ---------------- 16 进入副本 1 ----------------
            c.send(16, new FakeClient.Payload().u16(DUNGEON).u8(0).u8(0).build());
            List<FakeClient.Frame> seq = collectUntil(c, 0, 29);
            assertSubsequence(seq, "1:16", "0:9", "0:26", "0:27", "0:28", "0:29");
            FakeClient.Frame f28 = seq.stream().filter(x -> x.cls() == 0 && x.id() == 28).findFirst().orElseThrow();
            r = f28.reader();
            assertEquals(DUNGEON, r.u16());
            assertEquals(0, r.u8());
            r.u8();
            int bossX = r.u8(), bossY = r.u8();
            assertTrue(seq.stream().anyMatch(x -> x.cls() == 0 && x.id() == 36), "首个房间应扣疲劳并发 0:36：" + seq);
            Room room = parseRoom(seq.get(seq.size() - 1));
            List<FakeClient.Frame> after = c.drain(400);
            assertTrue(after.stream().anyMatch(x -> x.cls() == 0 && x.id() == 2), "进副本后应发属性 0:2：" + after);
            step("SELECT_DUNGEON(1) → " + seq + "，Boss(" + bossX + "," + bossY + ")，起点(" + room.x + "," + room.y + ") 地图 " + room.mapId + " 怪物 " + room.mobs.size());

            c.send(40, new byte[0]);
            c.expect(1, 40);
            c.expect(0, 30);
            step("FINISH_LOADING → 1:40, 0:30");

            // ---------------- 起点房：击杀、拾取、可破坏物 ----------------
            clearRoom(c, room, st, bossX, bossY);
            // 服务端已计数的击杀，客户端随后同样上报的 35 号递减应被抵消
            c.send(42, passiveObjectBody(destroyedTpl));
            c.expect(1, 42);
            f = c.until(x -> x.cls() == 0 && x.id() == 38, null, 5000);
            assertEquals(destroyedTpl, f.reader().u16());
            step("可破坏物 " + destroyedTpl + " 被打掉 → 1:42 + 0:38");

            // ---------------- 换房到 Boss 房 ----------------
            List<int[]> path = bfs(catalogs.dungeons().get(DUNGEON), room.x, room.y, bossX, bossY);
            assertNotNull(path, "找不到起点到 Boss 房的路径");
            step("路径 " + pathString(path));
            int startX = room.x, startY = room.y;
            // 先进下一个房间再回来，验证可破坏物不复活（问题 #10）
            if (path.size() > 1) {
                int[] next = path.get(1);
                Room r1 = move(c, next[0], next[1]);
                Room back = moveExpectReplay(c, startX, startY, destroyedTpl);
                assertEquals(2, back.mode, "已清理的房间 mode 应为 2");
                step("进入 (" + r1.x + "," + r1.y + ") 再回到起点：0:29 mode=2，可破坏物 0:38 重放，0:225 开门");
            }
            for (int i = 1; i < path.size(); i++) {
                int[] p = path.get(i);
                room = move(c, p[0], p[1]);
                c.send(40, new byte[0]);
                c.expect(1, 40);
                c.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
                clearRoom(c, room, st, bossX, bossY);
            }
            step("到达 Boss 房并清空，收到 0:31，击杀 " + st.killedMonsters.size() + " 只，掉落 " + st.drops + " 个，拾取金币 " + st.gold + " 物品 " + st.items);

            // ---------------- 49 评分 → 0:35 ----------------
            c.send(49, playResultBody(5000, 85));
            seq = collectUntil(c, 0, 35);
            assertTrue(seq.stream().anyMatch(x -> x.cls() == 1 && x.id() == 49), "应回 1:49：" + seq);
            assertTrue(seq.stream().anyMatch(x -> x.cls() == 0 && x.id() == 37), "通关经验应发 0:37：" + seq);
            r = seq.get(seq.size() - 1).reader();
            assertEquals(85, r.u8());
            assertEquals(5000, r.u32());
            long clearBase = r.u32();
            assertTrue(clearBase > 0, "通关经验 > 0");
            r.u32(); r.u32(); r.u8();
            r.skip(28);
            assertEquals(1, r.u8());
            int freeSlot = r.u16();
            long freeItem = r.u32();
            List<FakeClient.Frame> rest = c.drain(500);
            assertTrue(rest.stream().anyMatch(x -> x.cls() == 0 && x.id() == 5), "普通难度通关应解锁冒险级并发 0:5：" + rest);
            step("SET_PLAY_RESULT(S 5000) → 1:49, 0:37, 0:35（评分 85，通关经验 " + clearBase + "，免费卡 " + freeItem + " 槽位 " + freeSlot + "），0:5");

            c.send(72, new byte[0]);
            assertEquals(1, c.until(x -> x.cls() == 1 && x.id() == 72, null, 5000).reader().u8());
            c.send(73, new byte[0]);
            f = c.until(x -> x.cls() == 1 && x.id() == 73, null, 5000);
            r = f.reader();
            assertEquals(1, r.u8());
            assertEquals(1, r.u16());
            c.send(74, new FakeClient.Payload().u8(0).u8(2).build());
            f = c.until(x -> x.cls() == 1 && x.id() == 74, null, 5000);
            r = f.reader();
            assertEquals(1, r.u8());
            r.skip(6); // 座位 0、1：各 (免费归属, 黄金归属, 记录数 0)
            assertEquals(0, r.u8(), "座位 2 免费卡归属 0");
            step("72 → 1:72；73 → 1:73；74(免费, 2) → 1:74 座位 2 翻开");

            // ---------------- 75 选择其他地下城（问题 #8） ----------------
            c.send(75, new FakeClient.Payload().u8(1).u8(1).build());
            f = c.until(x -> x.cls() == 1 && x.id() == 75, null, 5000);
            assertEquals(1, f.body()[0]);
            assertEquals(1, f.body()[1]);
            assertEquals(1, f.body()[2]);
            seq = collectUntil(c, 0, 27);
            assertSubsequence(seq, "1:15", "0:9", "0:26", "0:27");
            step("EPLP_COMMAND(确认, 选择其他地下城) → 1:75，750ms 后进入地下城选择 " + seq);

            c.send(142, new byte[0]);
            seq = collectUntil(c, 0, 136);
            assertSubsequence(seq, "0:9", "0:24", "0:2", "0:33", "0:36", "0:19", "0:13", "0:21", "0:136");
            step("LEAVE_DUNGEON_SELECT → 回城 " + seq);
        }

        // ---------------- 断线后检查落库 ----------------
        waitOffline(charId);
        Map<String, Object> row = jdbc.queryForMap("SELECT level, exp, gold, fatigue_used, stamina FROM characters WHERE id = ?", charId);
        long exp1 = ((Number) row.get("exp")).longValue();
        long gold1 = ((Number) row.get("gold")).longValue();
        int fatigue1 = ((Number) row.get("fatigue_used")).intValue();
        assertTrue(exp1 > exp0, "经验应增加：" + exp0 + " → " + exp1);
        assertTrue(gold1 > 1000 + st.gold - 1, "金币应包含拾取与翻牌奖励：" + gold1);
        assertTrue(fatigue1 >= 2, "疲劳应按房间扣除：" + fatigue1);
        for (int item : st.items) {
            Integer cnt = jdbc.queryForObject("SELECT COUNT(*) FROM character_items WHERE character_id = ? AND item_id = ?", Integer.class, charId, item);
            assertTrue(cnt > 0, "拾取的物品 " + item + " 应在背包");
        }
        Map<String, Object> dg = jdbc.queryForMap("SELECT max_difficulty, clear_count, best_rank, best_time_ms FROM character_dungeons WHERE character_id = ? AND dungeon_id = ?", charId, DUNGEON);
        assertEquals(1, ((Number) dg.get("max_difficulty")).intValue());
        assertEquals(1, ((Number) dg.get("clear_count")).intValue());
        assertEquals(85, ((Number) dg.get("best_rank")).intValue());
        assertTrue(((Number) dg.get("best_time_ms")).intValue() >= 5000);
        step("落库：exp " + exp0 + "→" + exp1 + "，gold 1000→" + gold1 + "，疲劳 " + fatigue1 + "，副本 1 " + dg);
        // ---------------- 重登：进度保持 + 死亡/复活币 + 放弃虚弱 ----------------
        int expectStamina;
        long huntAfter = huntInitial;
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass, accountId);
            c.send(8, new FakeClient.Payload().u16(0).u8(2).build());
            c.expect(0, 2);
            Map<Integer, Integer> diffs = select(c);
            assertEquals(1, diffs.get(DUNGEON), "重登后 0:5 应含副本 1 冒险级");
            step("重登：0:5 副本 1 最高难度 1，疲劳 " + fatigue1 + " 保持");

            // ---------------- 击杀任务计数（问题 #12/#16）----------------
            if (hunt > 0) {
                Stats hs = new Stats();
                c.send(15, new byte[0]);
                collectUntil(c, 0, 27);
                c.send(16, new FakeClient.Payload().u16(huntDungeon).u8(0).u8(0).build());
                List<FakeClient.Frame> hseq = collectUntil(c, 0, 29);
                FakeClient.Reader hr = hseq.stream().filter(x -> x.cls() == 0 && x.id() == 28).findFirst().orElseThrow().reader();
                hr.u16(); hr.u8(); hr.u8();
                int hbx = hr.u8(), hby = hr.u8();
                Room hroom = parseRoom(hseq.get(hseq.size() - 1));
                c.drain(300);
                c.send(40, new byte[0]);
                c.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
                List<int[]> hpath = bfs(catalogs.dungeons().get(huntDungeon), hroom.x, hroom.y, hbx, hby);
                clearRoom(c, hroom, hs, hbx, hby);
                for (int i = 1; hpath != null && i < hpath.size() - 1; i++) {
                    hroom = move(c, hpath.get(i)[0], hpath.get(i)[1]);
                    c.send(40, new byte[0]);
                    c.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
                    clearRoom(c, hroom, hs, hbx, hby);
                }
                long killedTargets = hs.killedMonsters.stream().filter(this::isHuntTarget).count();
                long afterKill = huntInitial;
                if (killedTargets > 0) {
                    // 客户端随后为同一击杀上报 35（flag 16），服务端已计数，应抵消而不是再扣一次
                    afterKill = jdbcProgress(charId, hunt, c);
                    assertEquals(huntInitial - killedTargets, afterKill, "服务端计数后 35 号上报不应重复扣减");
                }
                c.send(45, new byte[0]);
                List<FakeClient.Frame> back = collectUntil(c, 0, 136);
                FakeClient.Frame b33 = back.stream().filter(x -> x.cls() == 0 && x.id() == 33).findFirst().orElseThrow();
                assertEquals(100, b33.reader().u8(), "当前房间已清空时放弃副本不应虚弱");
                step("击杀任务：副本 " + huntDungeon + " 击杀目标 " + killedTargets + " 只，trigger " + huntInitial + " → " + afterKill
                        + "（35 号同一击杀被抵消）；清空房间后放弃 → 0:33 健康度 100");
                huntAfter = afterKill;
            }

            c.send(15, new byte[0]);
            collectUntil(c, 0, 27);
            c.send(16, new FakeClient.Payload().u16(DUNGEON).u8(3).u8(0).build());
            List<FakeClient.Frame> seq = collectUntil(c, 0, 29);
            FakeClient.Frame f28 = seq.stream().filter(x -> x.cls() == 0 && x.id() == 28).findFirst().orElseThrow();
            FakeClient.Reader r = f28.reader();
            r.u16();
            assertEquals(1, r.u8(), "请求王者级应降为已解锁的冒险级");
            r.u8();
            int bossX2 = r.u8(), bossY2 = r.u8();
            Room start2 = parseRoom(seq.get(seq.size() - 1));
            c.drain(300);
            c.send(40, new byte[0]);
            c.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
            step("再次进入副本 1（请求难度 3 → 降级为 1）");
            // 放弃惩罚要求当前房间有怪物：起点房没有怪时沿路径找一个有怪的房间
            Room weakRoom = start2;
            if (start2.mobs.isEmpty()) {
                List<int[]> p2 = bfs(catalogs.dungeons().get(DUNGEON), start2.x, start2.y, bossX2, bossY2);
                for (int i = 1; p2 != null && i < p2.size() && weakRoom.mobs.isEmpty(); i++) {
                    weakRoom = move(c, p2.get(i)[0], p2.get(i)[1]);
                    c.drain(200);
                }
            }

            // 角色死亡 → 复活币
            c.send(43, new FakeClient.Payload().u16(300).u16(200).build());
            assertEquals(1, c.expect(1, 43).reader().u8());
            FakeClient.Frame f = c.expect(0, 32);
            r = f.reader();
            assertEquals((int) (charId & 0xFFFF), r.u16());
            assertEquals(0, r.u8());
            c.send(44, new FakeClient.Payload().u16((int) (charId & 0xFFFF)).build());
            f = c.expect(1, 44);
            r = f.reader();
            assertEquals(1, r.u8());
            assertEquals((int) (charId & 0xFFFF), r.u16());
            f = c.expect(0, 14);
            r = f.reader();
            r.u8();
            assertEquals(1, r.u16());
            assertEquals(1, r.u16());
            assertEquals(1, r.u32());
            assertEquals(9, r.u32(), "复活币剩余 9");
            c.send(44, new FakeClient.Payload().u16((int) (charId & 0xFFFF)).build());
            f = c.expect(1, 44);
            assertEquals(0, f.reader().u8(), "未死亡时不能用复活币");
            step("DIE_CHARACTER → 1:43, 0:32；USE_COIN → 1:44 {1, actor}, 0:14 复活币 9；活着再用 → {0, 19}");

            // 放弃副本（起点房还有怪物）→ 虚弱 10
            c.send(45, new byte[0]);
            seq = collectUntil(c, 0, 136);
            assertSubsequence(seq, "1:45", "0:9", "0:24", "0:33", "0:136");
            FakeClient.Frame f33 = seq.stream().filter(x -> x.cls() == 0 && x.id() == 33).findFirst().orElseThrow();
            expectStamina = weakRoom.mobs.isEmpty() ? 100 : 10;
            assertEquals(expectStamina, f33.reader().u8());
            step("GIVEUP_GAME → 1:45 + 回城，0:33 虚弱 " + expectStamina + (weakRoom.mobs.isEmpty() ? "（没有找到有怪的房间，不惩罚）" : ""));
        }
        waitOffline(charId);
        Map<String, Object> row2 = jdbc.queryForMap("SELECT stamina FROM characters WHERE id = ?", charId);
        if (hunt > 0) {
            long p = jdbc.queryForObject("SELECT progress FROM character_quests WHERE character_id = ? AND quest_id = ?", Long.class, charId, hunt);
            assertEquals(huntAfter, p, "任务击杀计数应持久化");
            step("落库：任务 " + hunt + " progress=" + p);
        }
        if (expectStamina == 10) assertTrue(((Number) row2.get("stamina")).intValue() <= 20, "放弃副本的虚弱应落库：" + row2);
        Integer coins = jdbc.queryForObject("SELECT count FROM character_items WHERE character_id = ? AND space = 0 AND slot = 1", Integer.class, charId);
        assertEquals(9, coins);
        step("落库：stamina=10，复活币=9；测试结束删除测试账号");
    }

    // =====================================================================
    // 组队：队长进副本，队员同步
    // =====================================================================

    @Test
    void partyDungeonFlow() throws Exception {
        String suffix = Long.toString(System.currentTimeMillis() % 100000000L, 36);
        String pass = "secret123";
        long accA = auth.register("pa_" + suffix, pass, AuthService.ROLE_PLAYER);
        long accB = auth.register("pb_" + suffix, pass, AuthService.ROLE_PLAYER);
        accounts.add(accA);
        accounts.add(accB);
        try (FakeClient a = FakeClient.channel(CHANNEL_PORT); FakeClient b = FakeClient.channel(CHANNEL_PORT)) {
            long charA = enterGame(a, "pa_" + suffix, pass, accA, "队长" + ThreadLocalRandom.current().nextInt(1000, 9999));
            long charB = enterGame(b, "pb_" + suffix, pass, accB, "队员" + ThreadLocalRandom.current().nextInt(1000, 9999));
            int actorA = (int) (charA & 0xFFFF), actorB = (int) (charB & 0xFFFF);
            a.drain(500);
            b.drain(500);
            step("两名角色进入同一频道");

            // A 邀请 B
            a.send(10, new FakeClient.Payload().u16(actorB).u8(0).u32(0).build());
            assertEquals(1, a.until(x -> x.cls() == 1 && x.id() == 10, new ArrayList<>(), 5000).reader().u8());
            FakeClient.Frame f = b.until(x -> x.cls() == 0 && x.id() == 7, new ArrayList<>(), 5000);
            assertEquals(actorA, f.reader().u16());
            b.send(11, new FakeClient.Payload().u16(actorA).u8(0).u32(0).u8(0).build());
            List<FakeClient.Frame> bSkipped = new ArrayList<>();
            f = b.until(x -> x.cls() == 1 && x.id() == 11, bSkipped, 5000);
            assertEquals(1, f.reader().u8());
            a.until(x -> x.cls() == 0 && x.id() == 8, new ArrayList<>(), 5000);
            FakeClient.Frame pa = a.until(x -> x.cls() == 0 && x.id() == 9, null, 5000);
            // 队伍信息在 1:11 应答之前发出（accept 内 publish），先在已跳过的帧里找
            FakeClient.Frame pb = bSkipped.stream().filter(x -> x.cls() == 0 && x.id() == 9).reduce((x, y) -> y)
                    .orElseGet(() -> { try { return b.until(x -> x.cls() == 0 && x.id() == 9, null, 5000); } catch (InterruptedException e) { throw new RuntimeException(e); } });
            assertTrue(partyMembers(pa).contains(actorA) && partyMembers(pa).contains(actorB), "队伍应包含两人");
            assertTrue(partyMembers(pb).contains(actorB));
            step("REQ_PEER → 0:7；RES_PEER → 1:11、0:8、双方 0:9（成员 " + partyMembers(pa) + "）");

            // 队长打开选择，全队收到 0:27
            a.send(15, new byte[0]);
            a.until(x -> x.cls() == 0 && x.id() == 27, null, 5000);
            f = b.until(x -> x.cls() == 0 && x.id() == 27, null, 5000);
            FakeClient.Reader r = f.reader();
            r.u32(); r.u8(); r.u8();
            assertEquals(2, r.u8(), "选择界面人数 2");
            step("队长 START_GAME → 双方 0:27（2 人）");

            // 队员不能选副本；队长进入，队员同步
            a.send(16, new FakeClient.Payload().u16(DUNGEON).u8(0).u8(0).build());
            List<FakeClient.Frame> seqA = collectUntil(a, 0, 29);
            assertSubsequence(seqA, "1:16", "0:9", "0:26", "0:27", "0:28", "0:29");
            List<FakeClient.Frame> seqB = collectUntil(b, 0, 29);
            assertSubsequence(seqB, "1:16", "0:26", "0:27", "0:28", "0:29");
            Room room = parseRoom(seqB.get(seqB.size() - 1));
            step("队长 SELECT_DUNGEON → 队长 " + seqA + "；队员 " + seqB);
            a.send(40, new byte[0]);
            b.send(40, new byte[0]);
            a.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
            b.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
            if (!room.mobs.isEmpty()) {
                Mob m = room.mobs.get(0);
                b.send(42, new FakeClient.Payload().u16(m.objId).u16(actorB).bytes(new byte[28]).build());
                b.until(x -> x.cls() == 1 && x.id() == 42, null, 5000);
                FakeClient.Frame da = a.until(x -> x.cls() == 0 && x.id() == 38, null, 5000);
                FakeClient.Frame db = b.until(x -> x.cls() == 0 && x.id() == 38, null, 5000);
                assertEquals(m.objId, da.reader().u16());
                assertEquals(m.objId, db.reader().u16());
                b.until(x -> x.cls() == 0 && x.id() == 37, null, 5000);
                step("队员击杀 " + m.objId + " → 队长线程处理，双方 0:38，队员 0:37 经验");
            }
            // 队员离队被拒（副本中）
            b.send(13, new byte[0]);
            f = b.until(x -> x.cls() == 1 && x.id() == 13, null, 5000);
            assertEquals(0, f.reader().u8());
            // 队长放弃 → 队员一起回城
            a.send(45, new byte[0]);
            collectUntil(a, 0, 136);
            collectUntil(b, 0, 136);
            step("副本中离队 → {0,19}；队长放弃 → 双方回城");
            b.send(13, new byte[0]);
            f = b.until(x -> x.cls() == 1 && x.id() == 13, null, 5000);
            assertEquals(1, f.reader().u8());
            step("回城后队员离队 → 1:13 {1}");
        }
    }

    // =====================================================================
    // 新手教程副本 10000（与 lib/tutorial 配合）
    // =====================================================================

    @Test
    void tutorialDungeonFlow() throws Exception {
        String user = "dt_" + Long.toString(System.currentTimeMillis() % 100000000L, 36);
        String pass = "secret123";
        long accountId = auth.register(user, pass, AuthService.ROLE_PLAYER);
        accounts.add(accountId);
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass, accountId);
            c.send(5, new FakeClient.Payload().u8(0).lenStr("教程" + ThreadLocalRandom.current().nextInt(1000, 9999), FakeClient.GBK).build());
            c.expect(1, 5);
            c.expect(0, 2);
            long charId = jdbc.queryForObject("SELECT id FROM characters WHERE account_id = ? AND deleted = 0", Long.class, accountId);
            select(c);
            int tut = catalogs.etc().tutorialDungeonId();
            // 新手角色按 15 只回 1:15，不进入选择界面
            c.send(15, new byte[0]);
            c.expect(1, 15);
            assertTrue(c.drain(300).stream().noneMatch(x -> x.id() == 27), "未完成教程不应进入选择界面");
            c.send(16, new FakeClient.Payload().u16(tut).u8(0).u8(0).build());
            List<FakeClient.Frame> seq = collectUntil(c, 0, 29);
            assertSubsequence(seq, "1:16", "0:9", "0:26", "0:27", "0:28", "0:29");
            assertTrue(seq.stream().noneMatch(x -> x.id() == 36), "教程副本不扣疲劳");
            Room room = parseRoom(seq.get(seq.size() - 1));
            c.drain(300);
            c.send(40, new byte[0]);
            c.until(x -> x.cls() == 0 && x.id() == 30, null, 5000);
            Stats st = new Stats();
            for (Mob m : room.mobs) {
                c.send(42, new FakeClient.Payload().u16(m.objId).u16(0xFFFF).bytes(new byte[28]).build());
                FakeClient.Frame d38 = c.until(x -> x.cls() == 0 && x.id() == 38, null, 5000);
                FakeClient.Reader r = d38.reader();
                r.u16();
                assertEquals(0, r.u8(), "教程副本不掉落");
                List<FakeClient.Frame> more = c.drain(250);
                assertTrue(more.stream().noneMatch(x -> x.id() == 31), "教程副本清空不发 0:31");
            }
            Integer fatigue = jdbc.queryForObject("SELECT fatigue_used FROM characters WHERE id = ?", Integer.class, charId);
            step("教程副本 " + tut + "：1:16→0:29（" + room.mobs.size() + " 只怪，无疲劳、无掉落、无 0:31）");
            // flag 31 结束教程 → 回赛丽亚房间
            c.send(153, new FakeClient.Payload().u32(31).u8(1).build());
            seq = collectUntil(c, 0, 136);
            assertSubsequence(seq, "1:153", "0:176", "0:34", "0:24", "0:136");
            c.send(15, new byte[0]);
            seq = collectUntil(c, 0, 27);
            assertSubsequence(seq, "1:15", "0:9", "0:26", "0:27");
            step("CHANGE_TUTORIAL_FLAG(31) → 回赛丽亚房间；之后 15 进入选择界面");
            assertEquals(0, fatigue == null ? 0 : fatigue);
        }
    }

    // =====================================================================
    // 工具
    // =====================================================================

    private void login(FakeClient c, String user, String pass, long accountId) throws Exception {
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr(pass, StandardCharsets.US_ASCII).build());
        FakeClient.Frame f = c.expect(1, 1);
        FakeClient.Reader r = f.reader();
        assertEquals(1, r.u8());
        r.u8();
        r.u8();
        r.u8();
        assertEquals(accountId, r.u32());
    }

    private long enterGame(FakeClient c, String user, String pass, long accountId, String name) throws Exception {
        c.expect(0, 1);
        login(c, user, pass, accountId);
        c.send(5, new FakeClient.Payload().u8(0).lenStr(name, FakeClient.GBK).build());
        c.expect(1, 5);
        c.expect(0, 2);
        long charId = jdbc.queryForObject("SELECT id FROM characters WHERE account_id = ? AND deleted = 0", Long.class, accountId);
        jdbc.update("UPDATE characters SET tutorial_done = 1, level = 8, exp = ? WHERE id = ?", catalogs.jobs().expForLevel(8), charId);
        select(c);
        return charId;
    }

    /** 选角并读到 0:252，返回 0:5 的副本难度表。 */
    private Map<Integer, Integer> select(FakeClient c) throws Exception {
        c.send(4, new FakeClient.Payload().u8(0).build());
        c.expect(1, 4);
        Map<Integer, Integer> diffs = new HashMap<>();
        FakeClient.Frame f = c.until(x -> x.cls() == 0 && x.id() == 5, null, 10_000);
        FakeClient.Reader r = f.reader();
        int n = r.u16();
        for (int i = 0; i < n; i++) diffs.put(r.u16(), r.u8());
        c.until(x -> x.cls() == 0 && x.id() == 252, null, 10_000);
        c.drain(300);
        return diffs;
    }

    private static List<FakeClient.Frame> collectUntil(FakeClient c, int cls, int id) throws InterruptedException {
        List<FakeClient.Frame> got = new ArrayList<>();
        FakeClient.Frame f = c.until(x -> x.cls() == cls && x.id() == id, got, 10_000);
        got.add(f);
        return got;
    }

    private static void assertSubsequence(List<FakeClient.Frame> frames, String... expected) {
        int i = 0;
        for (FakeClient.Frame f : frames) {
            if (i < expected.length && (f.cls() + ":" + f.id()).equals(expected[i])) i++;
        }
        assertEquals(expected.length, i, "包序列应按顺序包含 " + String.join(",", expected) + "，实际 " + frames);
    }

    private static Room parseRoom(FakeClient.Frame f) {
        FakeClient.Reader r = f.reader();
        int x = r.u8(), y = r.u8();
        r.u32();
        r.u8();
        int mode = r.u8();
        int map = r.u16();
        int n = r.u8();
        List<Mob> mobs = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            r.u16();
            r.u8();
            r.u8();
            int obj = r.u16();
            int mon = r.u16();
            int lv = r.u8();
            int role = r.u8();
            r.u8();
            r.u8();
            mobs.add(new Mob(obj, mon, lv, role));
        }
        return new Room(x, y, mode, map, mobs);
    }

    /** 击杀房间内全部怪物并拾取掉落；Boss 房最后应收到 0:31，普通房收到 0:225。 */
    private void clearRoom(FakeClient c, Room room, Stats st, int bossX, int bossY) throws Exception {
        boolean boss = room.x == bossX && room.y == bossY;
        if (room.mobs.isEmpty()) return;
        boolean bossCleared = false;
        Set<Integer> dead = new HashSet<>();
        for (Mob m : room.mobs) {
            if (dead.contains(m.objId)) continue;
            c.send(42, new FakeClient.Payload().u16(m.objId).u16(0xFFFF).bytes(new byte[28]).build());
            List<FakeClient.Frame> got = new ArrayList<>();
            FakeClient.Frame ack = c.until(x -> x.cls() == 1 && x.id() == 42, got, 5000);
            assertEquals(1, ack.reader().u8());
            FakeClient.Frame f = c.until(x -> x.cls() == 0 && x.id() == 38, got, 5000);
            FakeClient.Reader r = f.reader();
            assertEquals(m.objId, r.u16());
            dead.add(m.objId);
            st.killedMonsters.add(m.monsterId);
            int n = r.u8();
            List<long[]> drops = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                int obj = r.u16();
                long item = r.u32();
                long cnt = r.u32();
                r.u16(); r.u8(); r.u16(); r.u16();
                drops.add(new long[]{obj, item, cnt});
            }
            st.drops += n;
            List<FakeClient.Frame> more = c.drain(250);
            for (FakeClient.Frame x : more) {
                if (x.cls() == 0 && x.id() == 37) st.expPackets++;
                if (x.cls() == 0 && x.id() == 31) bossCleared = true;
                if (x.cls() == 0 && x.id() == 38) dead.add(x.reader().u16()); // Boss 清屏
            }
            assertTrue(more.stream().anyMatch(x -> x.cls() == 0 && x.id() == 37) || got.stream().anyMatch(x -> x.id() == 37),
                    "击杀应发经验 0:37：" + more);
            for (long[] d : drops) pickup(c, (int) d[0], (int) d[1], d[2], st);
        }
        if (boss) assertTrue(bossCleared, "Boss 房清空应收到 0:31");
    }

    private void pickup(FakeClient c, int obj, int item, long count, Stats st) throws Exception {
        c.send(46, new FakeClient.Payload().u16(obj).bytes(new byte[12]).build());
        List<FakeClient.Frame> got = new ArrayList<>();
        FakeClient.Frame ack = c.until(x -> x.cls() == 1 && x.id() == 46, got, 5000);
        if (ack.reader().u8() != 1) return; // 背包满
        FakeClient.Frame f39 = got.stream().filter(x -> x.cls() == 0 && x.id() == 39).findFirst().orElse(null);
        assertNotNull(f39, "拾取应先发 0:39：" + got);
        assertEquals(obj, f39.reader().u16());
        if (item == 0 || item == 1199) st.gold += count;
        else {
            assertTrue(got.stream().anyMatch(x -> x.cls() == 0 && x.id() == 14), "拾取物品应发 0:14：" + got);
            st.items.add(item);
        }
    }

    private Room move(FakeClient c, int x, int y) throws Exception {
        c.send(48, new FakeClient.Payload().u8(x).u8(y).build());
        List<FakeClient.Frame> seq = collectUntil(c, 0, 29);
        assertSubsequence(seq, "0:26", "1:48", "0:29");
        FakeClient.Frame ack = seq.stream().filter(f -> f.cls() == 1 && f.id() == 48).findFirst().orElseThrow();
        assertEquals(1, ack.reader().u8());
        Room r = parseRoom(seq.get(seq.size() - 1));
        assertEquals(x, r.x);
        assertEquals(y, r.y);
        return r;
    }

    private Room moveExpectReplay(FakeClient c, int x, int y, int tpl) throws Exception {
        Room r = move(c, x, y);
        List<FakeClient.Frame> after = c.drain(400);
        assertTrue(after.stream().anyMatch(f -> f.cls() == 0 && f.id() == 38 && f.reader().u16() == tpl),
                "回到房间应重放已破坏的可破坏物 0:38（问题 #10）：" + after);
        assertTrue(after.stream().anyMatch(f -> f.cls() == 0 && f.id() == 225), "已清理的房间应发 0:225：" + after);
        return r;
    }

    /** 可破坏物上报：body[20]=0，标志 body[26]=1。 */
    private static byte[] passiveObjectBody(int tpl) {
        byte[] b = new byte[32];
        b[0] = (byte) tpl;
        b[1] = (byte) (tpl >> 8);
        b[26] = 1;
        return b;
    }

    /** 49 载荷：偏移 12 队伍分、20 评分码、24 个人分。 */
    private static byte[] playResultBody(int score, int grade) {
        byte[] b = new byte[28];
        for (int i = 0; i < 4; i++) b[12 + i] = (byte) (score >> (8 * i));
        b[20] = (byte) grade;
        for (int i = 0; i < 4; i++) b[24 + i] = (byte) (score >> (8 * i));
        return b;
    }

    private static List<int[]> bfs(DungeonDef def, int sx, int sy, int tx, int ty) {
        int w = def.gridWidth, h = def.gridHeight;
        Map<Integer, Integer> prev = new LinkedHashMap<>();
        ArrayDeque<Integer> q = new ArrayDeque<>();
        int start = sy * 256 + sx;
        prev.put(start, -1);
        q.add(start);
        int[][] dirs = {{1, 0, 0, 2}, {0, -1, 1, 3}, {-1, 0, 2, 0}, {0, 1, 3, 1}};
        while (!q.isEmpty()) {
            int cur = q.poll();
            int cx = cur % 256, cy = cur / 256;
            if (cx == tx && cy == ty) {
                List<int[]> path = new ArrayList<>();
                for (int k = cur; k != -1; k = prev.get(k)) path.add(0, new int[]{k % 256, k / 256});
                return path;
            }
            for (int[] d : dirs) {
                int nx = cx + d[0], ny = cy + d[1];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                boolean gate = (def.gateMask(cx, cy) & (1 << d[2])) != 0 || (def.gateMask(nx, ny) & (1 << d[3])) != 0;
                if (!gate || def.gateMask(nx, ny) == 0) continue;
                int key = ny * 256 + nx;
                if (prev.containsKey(key)) continue;
                prev.put(key, cur);
                q.add(key);
            }
        }
        return null;
    }

    private static String pathString(List<int[]> path) {
        StringBuilder sb = new StringBuilder();
        for (int[] p : path) sb.append('(').append(p[0]).append(',').append(p[1]).append(')');
        return sb.toString();
    }

    private static List<Integer> partyMembers(FakeClient.Frame f) {
        FakeClient.Reader r = f.reader();
        r.u16();
        r.u16();
        int mode = r.u8();
        if (mode <= 1) { r.u8(); r.u8(); }
        List<Integer> out = new ArrayList<>();
        if (mode == 0 || mode == 2) for (int i = 0; i < 4; i++) { int a = r.u16(); r.u8(); if (a != 0xFFFF) out.add(a); }
        return out;
    }

    private Set<Integer> huntTargets = new HashSet<>();

    private boolean isHuntTarget(int monsterId) {
        return huntTargets.contains(monsterId);
    }

    /** [hunt monster] 任务所在副本（findHuntQuest 设置）。 */
    private int huntDungeon;

    /** 找一个鬼剑士 8 级可接、目标副本 8 级可进、目标怪物出现在该副本地图里的 [hunt monster] 任务。 */
    private QuestDef findHuntQuest() {
        for (QuestDef q : catalogs.quests().all()) {
            if (q.isUnused || !q.questType.toLowerCase().contains("hunt monster") || q.intData.size() < 4 || q.minLevel > 8) continue;
            if (!catalogs.quests().matchesJob(q, 0, 0)) continue;
            int dg = q.intData.get(0), diff = q.intData.get(1), mon = q.intData.get(2);
            if (dg <= 0 || diff > 0 || q.intData.size() != 4) continue;
            DungeonDef def = catalogs.dungeons().get(dg);
            if (def == null || def.minLevel > 8 || def.isTower || def.isAltar) continue;
            Set<Integer> mobs = new HashSet<>();
            for (MapDef m : catalogs.dungeons().mapPool(dg)) for (MapDef.MapMonster mm : m.monsters) mobs.add(mm.monsterId);
            if (!mobs.contains(mon)) continue;
            huntTargets = Set.of(mon);
            huntDungeon = dg;
            return q;
        }
        return null;
    }
    /** 模拟客户端为击杀上报 35（flag 16），服务端应抵消而不重复扣减；返回当前 trigger。 */
    private long jdbcProgress(long charId, int quest, FakeClient c) throws Exception {
        c.send(35, new FakeClient.Payload().u16(quest).u8(16).build());
        FakeClient.Frame f = c.until(x -> x.cls() == 1 && x.id() == 35, null, 5000);
        FakeClient.Reader r = f.reader();
        r.u8();
        assertEquals(quest, r.u16());
        return r.u32();
    }

    private void waitOffline(long charId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (sessions.byCharacter(charId) != null && System.currentTimeMillis() < deadline) Thread.sleep(50);
        assertFalse(sessions.byCharacter(charId) != null, "断线后会话应清理");
        Thread.sleep(300);
    }
}
