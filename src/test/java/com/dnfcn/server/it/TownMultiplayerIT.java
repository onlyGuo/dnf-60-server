package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.script.ScriptRuntime;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 两个客户端的城镇多人同步（A12 town_presence）、聊天、查看他人、GM 公告/同步/邮件、教程结束流程。
 * 属性与 ProtocolFlowIT 相同以复用 Spring 上下文。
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
class TownMultiplayerIT {

    static final int CHANNEL_PORT = 17101;

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;

    final List<Long> accounts = new ArrayList<>();
    final List<String> log = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
        System.out.println("===== 多人流程 =====");
        log.forEach(System.out::println);
    }

    private void step(String s) { log.add(log.size() + 1 + ". " + s); }

    record Player(FakeClient c, long accountId, long charId, int actor) {}

    private Player enter(String prefix) throws Exception {
        String user = prefix + Long.toString(System.nanoTime() % 1000000000L, 36);
        long acc = auth.register(user, "secret123", AuthService.ROLE_PLAYER);
        accounts.add(acc);
        FakeClient c = FakeClient.channel(CHANNEL_PORT);
        c.expect(0, 1);
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr("secret123", StandardCharsets.US_ASCII).build());
        assertEquals(1, c.expect(1, 1).reader().u8());
        c.send(5, new FakeClient.Payload().u8(1).lenStr("多人" + ThreadLocalRandom.current().nextInt(10000, 99999), FakeClient.GBK).build());
        assertEquals(1, c.expect(1, 5).reader().u8());
        c.expect(0, 2);
        c.send(4, new FakeClient.Payload().u8(0).build());
        FakeClient.Frame f = c.expect(1, 4);
        FakeClient.Reader r = f.reader();
        r.u8();
        long charId = r.u32();
        c.until(x -> x.cls() == 0 && x.id() == 252, new ArrayList<>(), 10_000);
        return new Player(c, acc, charId, (int) (charId & 0xFFFF));
    }

    private static boolean has(List<FakeClient.Frame> l, int cls, int id) {
        return l.stream().anyMatch(x -> x.cls() == cls && x.id() == id);
    }

    @Test
    void townPresenceChatAndGm() throws Exception {
        Player a = enter("ita_");
        Player b = enter("itb_");
        List<FakeClient.Frame> got = a.c().drain(600);
        assertTrue(has(got, 0, 2) && has(got, 0, 3), "A 应收到 B 的外观 0:2 与状态 0:3：" + got);
        step("A、B 先后进游戏：A 收到 B 的 0:2(mode0)+0:3 " + got);
        got = b.c().drain(600);
        assertTrue(has(got, 0, 2) && has(got, 0, 3), "B 应收到 A 的外观：" + got);

        // 都进入城镇 1 区域 0（非私有）
        a.c().send(38, new FakeClient.Payload().u8(1).u8(0).u16(400).u16(200).u8(1).build());
        a.c().expect(0, 24);
        b.c().send(38, new FakeClient.Payload().u8(1).u8(0).u16(410).u16(210).u8(1).build());
        FakeClient.Frame f = b.c().expect(0, 24);
        FakeClient.Reader r = f.reader();
        r.u8();
        r.u8();
        assertEquals(2, r.u16(), "B 的 0:24 应含自己和 A");
        assertEquals(b.actor(), r.u16());
        f = a.c().until(x -> x.cls() == 0 && x.id() == 23, new ArrayList<>(), 5000);
        assertEquals(b.actor(), f.reader().u16());
        step("同区域：B 的 0:24 含 2 人，A 收到 B 的 0:23");

        b.c().send(37, new FakeClient.Payload().u16(430).u16(220).u8(0).build());
        f = a.c().until(x -> x.cls() == 0 && x.id() == 22, new ArrayList<>(), 5000);
        r = f.reader();
        assertEquals(b.actor(), r.u16());
        assertEquals(430, r.u16());
        step("B 移动 → A 收到 0:22（430,220）");

        byte[] msg = "你好".getBytes(FakeClient.GBK);
        b.c().send(17, new FakeClient.Payload().u8(1).u16(b.actor()).u32(0).u32(msg.length).bytes(msg).build());
        b.c().expect(1, 17);
        b.c().expect(0, 12);
        f = a.c().until(x -> x.cls() == 0 && x.id() == 12, new ArrayList<>(), 5000);
        r = f.reader();
        assertEquals(1, r.u8());
        assertEquals(b.actor(), r.u16());
        assertEquals("你好", r.lenStr(FakeClient.GBK));
        step("B 聊天 → B 收到 1:17+0:12，A 收到 0:12「你好」");

        a.c().send(8, new FakeClient.Payload().u16(b.actor()).u8(1).build());
        f = a.c().until(x -> x.cls() == 0 && x.id() == 2, new ArrayList<>(), 5000);
        r = f.reader();
        assertEquals(1, r.u8());
        r.u16();
        assertEquals(b.actor(), r.u16());
        step("A 查看 B（GET_USERINFO mode 1）→ 0:2 mode 1");

        Object n = runtime.callLibrary(null, "gm", "broadcast", "系统公告测试").get(10, TimeUnit.SECONDS);
        assertEquals(2L, ((Number) n).longValue());
        f = a.c().until(x -> x.cls() == 0 && x.id() == 12, new ArrayList<>(), 5000);
        assertEquals(0, f.reader().u8());
        step("gm.broadcast → 发送 " + n + " 人，A 收到 0:12 类型 0");

        GameSession gsB = sessions.byCharacter(b.charId());
        assertNotNull(gsB);
        Object res = runtime.callLibrary(gsB, "gm", "syncCharacter", List.of("gold", "level", "fatigueUsed", "stamina")).get(10, TimeUnit.SECONDS);
        got = b.c().drain(600);
        assertTrue(has(got, 0, 37) && has(got, 0, 13) && has(got, 0, 36) && has(got, 0, 33), "syncCharacter 推送：" + got);
        step("gm.syncCharacter → " + res);

        res = runtime.callLibrary(gsB, "gm", "syncAccount").get(10, TimeUnit.SECONDS);
        b.c().expect(1, 21);
        step("gm.syncAccount → " + res + "（1:21 点券）");

        jdbc.update("INSERT INTO mails (character_id, sender_name, title, item_id, item_count) VALUES (?, 'GM', 't', 1031, 3)", b.charId());
        res = runtime.callLibrary(gsB, "gm", "onMail").get(10, TimeUnit.SECONDS);
        f = b.c().until(x -> x.cls() == 0 && x.id() == 14, new ArrayList<>(), 5000);
        assertEquals(1, jdbc.queryForObject("SELECT claimed FROM mails WHERE character_id = ?", Integer.class, b.charId()));
        step("gm.onMail → " + res + "（0:14，邮件已领取）");

        // 教程结束 flag 31
        b.c().send(153, new FakeClient.Payload().u32(31).u8(1).build());
        b.c().expect(1, 153);
        got = b.c().drain(800);
        assertTrue(has(got, 0, 176) && has(got, 0, 34) && has(got, 0, 24) && has(got, 0, 136), "教程结束序列：" + got);
        assertEquals(1, jdbc.queryForObject("SELECT tutorial_done FROM characters WHERE id = ?", Integer.class, b.charId()));
        step("CHANGE_TUTORIAL_FLAG(31) → 1:153 + " + got + "，tutorial_done=1");

        b.c().close();
        f = a.c().until(x -> x.cls() == 0 && x.id() == 6, new ArrayList<>(), 5000);
        assertEquals(b.actor(), f.reader().u16());
        step("B 断线 → A 收到 0:6");

        res = runtime.callLibrary(null, "gm", "giveItem", b.charId(), Map.of("itemId", 1031, "count", 1)).get(10, TimeUnit.SECONDS);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM mails WHERE character_id = ? AND claimed = 0", Integer.class, b.charId()));
        step("离线 gm.giveItem → " + res);
        a.c().close();
        Thread.sleep(500);
    }
}
