package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.catalog.SkillDef;
import com.dnfcn.server.pvf.catalog.SkillLevel;
import com.dnfcn.server.pvf.catalog.TownCatalog;
import com.dnfcn.server.script.ScriptRuntime;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 端到端协议流程：模拟客户端走 网关握手 → 频道登录 → 角色列表 → 创建 → 选角进游戏 → 切区域/移动 → 接任务 → GM 发 SP 书 → 用书 → 学技能
 * → 断线 → 重新登录校验进展已持久化 → GM 完成任务。使用测试端口，结束后删除测试账号。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=17001",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=17101",
        "dnf.channel.list[0].name=测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class ProtocolFlowIT {

    static final int BRIDGE_PORT = 17001;
    static final int CHANNEL_PORT = 17101;

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;
    @Autowired PvfCatalogs catalogs;

    long accountId;
    final List<String> log = new ArrayList<>();

    @AfterEach
    void cleanup() {
        if (accountId > 0) jdbc.update("DELETE FROM accounts WHERE id = ?", accountId);
        System.out.println("===== 协议流程 =====");
        log.forEach(System.out::println);
    }

    private void step(String s) {
        log.add(log.size() + 1 + ". " + s);
    }

    @Test
    void fullFlow() throws Exception {
        String user = "it_" + Long.toString(System.currentTimeMillis() % 100000000L, 36);
        String pass = "secret123";
        accountId = auth.register(user, pass, AuthService.ROLE_GM);
        String charName = "测试" + ThreadLocalRandom.current().nextInt(1000, 9999);
        step("注册测试账号 " + user + " id=" + accountId + "（GM）");

        // ---------------- 网关 ----------------
        try (FakeClient b = FakeClient.bridge(BRIDGE_PORT)) {
            b.sendBridge(0x0B, new byte[0]);
            FakeClient.Frame f = b.expect(0, 0x0C);
            assertEquals(36, f.body().length);
            assertEquals(0, f.reader().u32());
            step("网关 0x0B → 0x0C（状态 0 + 32 字节密钥）");

            b.sendBridge(0x05, new byte[0]);
            f = b.expect(0, 0x06);
            byte[] st = GameCrypto.aesDecrypt(f.body(), 0, f.body().length, new byte[16]);
            assertEquals(32, st.length);
            assertEquals(0, new FakeClient.Reader(st).u32());
            step("网关 0x05 → 0x06（AES 状态块 32 字节，状态 0）");

            b.sendBridge(0x09, new byte[0]);
            f = b.expect(0, 0x0A);
            byte[] zz = GameCrypto.zlibDecompress(f.body());
            String script = new String(GameCrypto.aesDecrypt(zz, 0, zz.length, new byte[16]), FakeClient.GBK);
            assertTrue(script.contains("<4::channel_info_cname_11>"), script);
            assertTrue(script.contains("[server]"));
            step("网关 0x09 → 0x0A（频道映射脚本含 <4::channel_info_cname_11>）");

            b.sendBridge(0x11, new byte[0]);
            f = b.expect(0, 0x12);
            zz = GameCrypto.zlibDecompress(f.body());
            FakeClient.Reader r = new FakeClient.Reader(GameCrypto.aesDecrypt(zz, 0, zz.length, new byte[16]));
            assertEquals(1, r.u32());
            assertEquals("Channel 11", r.fixedStr(20));
            r.u32();
            r.u32();
            assertEquals("127.0.0.1", r.fixedStr(16));
            assertEquals(CHANNEL_PORT, r.u32());
            step("网关 0x11 → 0x12（1 个频道 \"Channel 11\" 127.0.0.1:" + CHANNEL_PORT + "）");
        }

        long charId;
        int learnedSkill;
        int expectSp;
        int acceptedQuest;
        int area;
        // ---------------- 第一次进游戏 ----------------
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            FakeClient.Frame f = c.expect(0, 1);
            assertEquals(11, f.reader().u32());
            step("连接频道收到 0:1（频道号 11）");

            login(c, user, pass);
            step("LOGIN → 1:1（结果 1，账号 id 正确）");

            c.send(8, new FakeClient.Payload().u16(0).u8(2).build());
            f = c.expect(0, 2);
            assertTrue(f.zlib());
            FakeClient.Reader r = f.reader();
            assertEquals(2, r.u8());
            assertEquals(0, r.u16());
            step("GET_USERINFO → 0:2 mode 2（zlib，0 个角色）");

            c.send(5, new FakeClient.Payload().u8(0).lenStr(charName, FakeClient.GBK).build());
            f = c.expect(1, 5);
            assertEquals(1, f.reader().u8());
            f = c.expect(0, 2);
            r = f.reader();
            assertEquals(2, r.u8());
            assertEquals(1, r.u16());
            r.u16();
            assertEquals(charName, r.lenStr(FakeClient.GBK));
            step("CREATE_CHARACTER → 1:5 {1} + 0:2 列表（1 个角色 " + charName + "）");

            charId = jdbc.queryForObject("SELECT id FROM characters WHERE account_id = ? AND deleted = 0", Long.class, accountId);
            Integer back = jdbc.queryForObject("SELECT COUNT(*) FROM character_skills WHERE character_id = ? AND skill_id = 169", Integer.class, charId);
            assertEquals(1, back, "新角色应自带后跳 169");
            Integer q1016 = jdbc.queryForObject("SELECT COUNT(*) FROM character_quests WHERE character_id = ? AND quest_id = 1016 AND state = 1", Integer.class, charId);
            assertEquals(1, q1016, "新角色应有任务 1016");

            List<Integer> avail = select(c, charId, null);
            step("SELECT_CHARACTER → 完整进游戏序列 1:4,0:24,0:2z,0:2,0:13,0:270,1:21,0:19,0:5,0:36,0:33,0:21,0:21,0:136,0:252");

            // 切区域：城镇 1 的非赛丽亚房间区域
            TownCatalog.TownDef town = catalogs.towns().get(1);
            int gate = catalogs.towns().gateArea(1).area;
            area = town.areas.stream().mapToInt(a -> a.areaId).filter(a -> a != gate).findFirst().orElse(gate);
            c.send(38, new FakeClient.Payload().u8(1).u8(area).u16(500).u16(250).u8(1).build());
            // 进游戏序列之后还会收到仓库/金库 0:13 等模块包，跳过直到 0:24
            f = c.until(x -> x.cls() == 0 && x.id() == 24, new java.util.ArrayList<>(), 5000);
            r = f.reader();
            assertEquals(1, r.u8());
            assertEquals(area, r.u8());
            assertTrue(r.u16() >= 1);
            assertEquals((int) (charId & 0xFFFF), r.u16());
            assertEquals(500, r.i16());
            assertEquals(250, r.i16());
            step("SET_USER_AREA(1," + area + ",500,250) → 0:24（自己在列表首位）");

            c.send(37, new FakeClient.Payload().u16(520).u16(260).u8(2).build());
            step("SET_USER_POSITION(520,260)");

            // 接任务
            acceptedQuest = avail.stream().filter(q -> q != 1016).findFirst().orElseThrow();
            c.send(33, new FakeClient.Payload().u16(acceptedQuest).build());
            f = c.until(x -> x.cls() == 1 && x.id() == 33, new ArrayList<>(), 10_000);
            r = f.reader();
            assertEquals(1, r.u8());
            assertEquals(acceptedQuest, r.u16());
            assertTrue(r.u32() != 0, "接取时 trigger 不能为 0");
            step("ACCEPT_QUEST(" + acceptedQuest + ") → 1:33（成功，trigger≠0）");

            // GM 发 SP 书（在线 → 0:14）
            int book = catalogs.items().get(1038) != null ? 1038 : 1031;
            int perBook = book == 1038 ? 20 : 5;
            GameSession gs = sessions.byCharacter(charId);
            assertNotNull(gs);
            Object res = runtime.callLibrary(gs, "gm", "giveItem", charId, Map.of("itemId", book, "count", 2)).get(10, TimeUnit.SECONDS);
            step("gm.giveItem(" + book + "×2) → " + res);
            List<FakeClient.Frame> skipped = new ArrayList<>();
            f = c.until(x -> x.cls() == 0 && x.id() == 14, skipped, 10_000);
            r = f.reader();
            r.u8();
            int n = r.u16();
            int bookSlot = -1;
            for (int i = 0; i < n; i++) {
                int slot = r.u16();
                long item = r.u32();
                long cnt = r.u32();
                r.skip(11);
                if (item == book) { bookSlot = slot; assertEquals(2, cnt); }
            }
            assertTrue(bookSlot > 0, "0:14 应包含 SP 书");
            step("收到 0:14（SP 书在槽位 " + bookSlot + "）");

            int sp = 0;
            for (int i = 0; i < 2; i++) {
                c.send(32, new FakeClient.Payload().u16(bookSlot).build());
                f = c.expect(1, 32);
                r = f.reader();
                assertEquals(1, r.u8());
                assertEquals(bookSlot, r.u16());
                assertEquals(0, r.u8());
                assertEquals(perBook, r.u32());
                sp += perBook;
            }
            step("USE_ETC_ITEM ×2 → 1:32（SP +" + sp + "）");

            // 学技能：选一个 1 级可学、无前置、非默认的技能
            Set<Integer> defaults = new HashSet<>();
            for (SkillLevel d : catalogs.jobs().defaultSkills(0, 0)) defaults.add(d.skillId);
            final int spNow = sp;
            List<SkillDef> cands = catalogs.jobs().skillsFor(0, 0).stream()
                    .filter(d -> d.id < 200 && !defaults.contains(d.id) && d.preRequired.isEmpty() && d.canLearn(0, 1, 0, spNow))
                    .toList();
            // 优先选需要 SP 的主动技能，验证扣 SP 与技能栏分配
            SkillDef skill = cands.stream().filter(d -> d.isActive && d.spCost(0) > 0).findFirst()
                    .or(() -> cands.stream().filter(d -> d.spCost(0) > 0).findFirst())
                    .or(() -> cands.stream().findFirst()).orElse(null);
            assertNotNull(skill, "应有 1 级可学技能");
            learnedSkill = skill.id;
            c.send(31, new FakeClient.Payload().u8(learnedSkill).build());
            f = c.expect(1, 31);
            r = f.reader();
            assertEquals(1, r.u8());
            expectSp = sp - skill.spCost(0);
            assertEquals(expectSp, r.u16());
            int slot = r.u8();
            assertEquals(learnedSkill, r.u8());
            assertEquals(1, r.u8());
            step("BUY_SKILL(" + learnedSkill + " " + skill.name + ") → 1:31（SP " + expectSp + "，槽位 " + slot + "，1 级）");
        }

        // ---------------- 断线后检查落库 ----------------
        waitOffline(charId);
        Map<String, Object> row = jdbc.queryForMap("SELECT level, sp, village, area, pos_x, pos_y FROM characters WHERE id = ?", charId);
        assertEquals(1, ((Number) row.get("level")).intValue());
        assertEquals(expectSp, ((Number) row.get("sp")).intValue());
        assertEquals(1, ((Number) row.get("village")).intValue());
        assertEquals(area, ((Number) row.get("area")).intValue());
        assertEquals(520, ((Number) row.get("pos_x")).intValue());
        assertEquals(260, ((Number) row.get("pos_y")).intValue());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM character_skills WHERE character_id = ? AND skill_id = ? AND level = 1", Integer.class, charId, learnedSkill));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM character_quests WHERE character_id = ? AND quest_id = ? AND state = 1", Integer.class, charId, acceptedQuest));
        step("断线后数据库：level=1 sp=" + expectSp + " 城镇1 区域" + area + " 坐标(520,260) 技能" + learnedSkill + " 任务" + acceptedQuest + " 均已落库");

        // ---------------- 重新登录 ----------------
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass);
            c.send(8, new FakeClient.Payload().u16(0).u8(2).build());
            FakeClient.Frame f = c.expect(0, 2);
            FakeClient.Reader r = f.reader();
            r.u8();
            assertEquals(1, r.u16());
            r.u16();
            assertEquals(charName, r.lenStr(FakeClient.GBK));
            r.u8();
            assertEquals(0, r.u8());
            r.u8();
            assertEquals(1, r.u8(), "列表等级");
            step("重新登录 → 0:2 列表（" + charName + " Lv1）");

            select(c, charId, new int[]{acceptedQuest, learnedSkill, expectSp});
            step("重新 SELECT：1:4 进行中任务含 " + acceptedQuest + "，0:19 SP=" + expectSp + " 含技能 " + learnedSkill + "，城镇 1");

            // GM 完成任务（问题 #14）
            GameSession gs = sessions.byCharacter(charId);
            Object res = runtime.callLibrary(gs, "gm", "completeQuest", charId, Map.of("questId", acceptedQuest)).get(10, TimeUnit.SECONDS);
            f = c.until(x -> x.cls() == 1 && x.id() == 36, new ArrayList<>(), 10_000);
            r = f.reader();
            assertEquals(1, r.u8());
            assertEquals(acceptedQuest, r.u16());
            List<FakeClient.Frame> rest = c.drain(800);
            assertTrue(rest.stream().anyMatch(x -> x.cls() == 0 && x.id() == 21), "完成后应强制刷新 0:21：" + rest);
            Thread.sleep(300);
            assertEquals(2, jdbc.queryForObject("SELECT state FROM character_quests WHERE character_id = ? AND quest_id = ?", Integer.class, charId, acceptedQuest));
            step("gm.completeQuest → " + res + "；收到 1:36 与 0:21，任务状态=2");
        }
        waitOffline(charId);
        step("断线，测试结束后删除测试账号");
    }

    private void login(FakeClient c, String user, String pass) throws Exception {
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr(pass, StandardCharsets.US_ASCII).build());
        FakeClient.Frame f = c.expect(1, 1);
        FakeClient.Reader r = f.reader();
        assertEquals(1, r.u8());
        r.u8();
        assertEquals(4, r.u8());
        r.u8();
        assertEquals(accountId, r.u32());
    }

    /**
     * 选角并按顺序校验进游戏包序列，返回可接任务列表。verify = {任务, 技能, SP} 时额外校验持久化结果。
     */
    private List<Integer> select(FakeClient c, long charId, int[] verify) throws Exception {
        c.send(4, new FakeClient.Payload().u8(0).build());
        FakeClient.Frame f = c.expect(1, 4);
        FakeClient.Reader r = f.reader();
        assertEquals(1, r.u8());
        assertEquals(charId, r.u32());
        r.u32();
        assertEquals((int) (charId & 0xFFFF), r.u16());
        r.u16();
        assertEquals(156, r.u16());
        r.u16();
        assertEquals(0, r.u8());
        r.u32();
        List<Integer> activeQuests = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int q = r.u16();
            r.u32();
            if (q != 0xFFFF) activeQuests.add(q);
        }
        if (verify != null) assertTrue(activeQuests.contains(verify[0]), "选角包进行中任务应含 " + verify[0] + "：" + activeQuests);
        else assertTrue(activeQuests.contains(1016), "新角色应有 1016");

        f = c.expect(0, 24);
        assertEquals(1, f.reader().u8());
        f = c.expect(0, 2);
        assertTrue(f.zlib());
        assertEquals(0, f.reader().u8());
        f = c.expect(0, 2);
        assertFalse(f.zlib());
        r = f.reader();
        assertEquals(1, r.u8());
        r.u16();
        r.u16();
        r.u32();
        assertEquals(87, r.u32());
        c.expect(0, 13);
        f = c.expect(0, 13); // 时装栏（tab 1）全量
        assertEquals(1, f.reader().u8());
        c.expect(0, 270);
        c.expect(1, 21);
        f = c.expect(0, 19);
        r = f.reader();
        int sp = r.u16();
        int n = r.u8();
        Set<Integer> skills = new HashSet<>();
        for (int i = 0; i < n; i++) {
            int slot = r.u8();
            int id = r.u8();
            r.u8();
            skills.add(id);
            if (id == 169) assertTrue(slot >= 174 && slot < 204, "后跳应在分类 4 面板（不在快捷栏、不能是 255）：" + slot);
            assertTrue(slot < 204, "技能 " + id + " 的格子无效（客户端会丢弃）：" + slot);
        }
        assertTrue(skills.contains(169), "技能列表应含后跳");
        if (verify != null) {
            assertTrue(skills.contains(verify[1]), "技能列表应含 " + verify[1]);
            assertEquals(verify[2], sp);
        }
        c.expect(0, 5);
        c.expect(0, 36);
        f = c.expect(0, 33);
        assertEquals(100, f.reader().u8());
        f = c.expect(0, 21);
        r = f.reader();
        r.u8();
        assertEquals(0, r.u16());
        f = c.expect(0, 21);
        r = f.reader();
        r.u8();
        int cnt = r.u16();
        List<Integer> avail = new ArrayList<>();
        for (int i = 0; i < cnt; i++) avail.add(r.u16());
        if (verify == null) assertFalse(avail.isEmpty(), "可接任务列表不应为空");
        else assertFalse(avail.contains(verify[0]), "已接任务不应再出现在可接列表");
        c.expect(0, 136);
        f = c.expect(0, 252);
        r = f.reader();
        assertEquals(1, r.u8());
        assertEquals(accountId, r.u32());
        assertEquals(charId, r.u32());
        String token = new String(r.bytes(32), StandardCharsets.US_ASCII);
        assertTrue(token.matches("[0-9a-f]{32}"), "GM 令牌：" + token);
        return avail;
    }

    private void waitOffline(long charId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (sessions.byCharacter(charId) != null && System.currentTimeMillis() < deadline) Thread.sleep(50);
        assertTrue(sessions.byCharacter(charId) == null, "断线后会话应清理");
        Thread.sleep(200);
    }
}
