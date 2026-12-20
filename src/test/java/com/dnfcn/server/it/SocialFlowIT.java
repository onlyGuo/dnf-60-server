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
import java.util.function.Predicate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 社交 / 交易 / 决斗 / 公会 / 拍卖 / GM 命令流程（两个玩家账号 + 一个 GM 账号，同城镇）。
 * 17 / 10 / 11 / 19 号协议不属于社交脚本，测试用 runtime.callLibrary 在会话线程直接调用 social / trade 库函数（与合并后的分发等价）。
 * 使用专用库 dnf_test_social；结束时删除测试账号（级联删除角色及其关系/物品/邮件等）和公会、拍卖、交易托管行。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=47001",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=47101",
        "dnf.channel.list[0].name=社交测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class SocialFlowIT {

    static final int CHANNEL_PORT = 47101;

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;

    final List<Long> accounts = new ArrayList<>();
    final List<Long> chars = new ArrayList<>();
    final List<String> log = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (long c : chars) {
            jdbc.update("DELETE FROM auctions WHERE seller_id = ? OR bidder_id = ?", c, c);
            jdbc.update("DELETE FROM trade_escrow WHERE from_id = ? OR to_id = ?", c, c);
            jdbc.update("DELETE FROM guilds WHERE master_id = ?", c);
        }
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
        System.out.println("===== 社交流程 =====");
        log.forEach(System.out::println);
    }

    private void step(String s) { log.add(log.size() + 1 + ". " + s); }

    record Player(FakeClient c, long accountId, long charId, int actor, String name, String user) {}

    private Player enter(String prefix, int role) throws Exception {
        String user = prefix + Long.toString(System.nanoTime() % 1000000000L, 36);
        long acc = auth.register(user, "secret123", role);
        accounts.add(acc);
        String name = "社" + prefix.charAt(0) + ThreadLocalRandom.current().nextInt(10000, 99999);
        FakeClient c = FakeClient.channel(CHANNEL_PORT);
        c.expect(0, 1);
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr("secret123", StandardCharsets.US_ASCII).build());
        assertEquals(1, c.expect(1, 1).reader().u8());
        c.send(5, new FakeClient.Payload().u8(1).lenStr(name, FakeClient.GBK).build());
        assertEquals(1, c.expect(1, 5).reader().u8());
        c.expect(0, 2);
        Player p = select(c, acc, name, user);
        chars.add(p.charId());
        return p;
    }

    private Player select(FakeClient c, long acc, String name, String user) throws Exception {
        c.send(4, new FakeClient.Payload().u8(0).build());
        FakeClient.Reader r = c.expect(1, 4).reader();
        r.u8();
        long charId = r.u32();
        c.until(x -> x.cls() == 0 && x.id() == 252, new ArrayList<>(), 10_000);
        // 进入城镇 1 区域 0（非私有区域）
        c.send(38, new FakeClient.Payload().u8(1).u8(0).u16(400).u16(200).u8(1).build());
        c.until(x -> x.cls() == 0 && x.id() == 24, new ArrayList<>(), 5000);
        return new Player(c, acc, charId, (int) (charId & 0xFFFF), name, user);
    }

    private Player relogin(Player p) throws Exception {
        p.c().close();
        Thread.sleep(800);
        FakeClient c = FakeClient.channel(CHANNEL_PORT);
        c.expect(0, 1);
        c.send(1, new FakeClient.Payload().lenStr(p.user(), StandardCharsets.US_ASCII).lenStr("secret123", StandardCharsets.US_ASCII).build());
        assertEquals(1, c.expect(1, 1).reader().u8());
        return select(c, p.accountId(), p.name(), p.user());
    }

    private GameSession gs(Player p) {
        GameSession g = sessions.byCharacter(p.charId());
        assertNotNull(g, "会话不存在 " + p.name());
        return g;
    }

    private Object call(Player p, String lib, String fn, Object... args) throws Exception {
        return runtime.callLibrary(p == null ? null : gs(p), lib, fn, args).get(15, TimeUnit.SECONDS);
    }

    private static int num(Object o) { return ((Number) o).intValue(); }

    private static FakeClient.Frame wait(Player p, int cls, int id) throws InterruptedException {
        return p.c().until(x -> x.cls() == cls && x.id() == id, new ArrayList<>(), 8000);
    }

    private static FakeClient.Frame wait(Player p, Predicate<FakeClient.Frame> pred) throws InterruptedException {
        return p.c().until(pred, new ArrayList<>(), 8000);
    }

    private static byte[] name(String s) {
        return new FakeClient.Payload().lenStr(s, FakeClient.GBK).build();
    }

    private static String gbkFixed(FakeClient.Reader r, int n) {
        byte[] b = r.bytes(n);
        int len = 0;
        while (len < b.length && b[len] != 0) len++;
        return new String(b, 0, len, FakeClient.GBK);
    }

    private long gold(Player p) {
        return jdbc.queryForObject("SELECT gold FROM characters WHERE id = ?", Long.class, p.charId());
    }

    private int count(Player p, int itemId) {
        Integer n = jdbc.queryForObject("SELECT COALESCE(SUM(count), 0) FROM character_items WHERE character_id = ? AND space = 0 AND item_id = ?",
                Integer.class, p.charId(), itemId);
        return n == null ? 0 : n;
    }

    private int slotOf(Player p, int itemId) {
        return jdbc.queryForObject("SELECT MIN(slot) FROM character_items WHERE character_id = ? AND space = 0 AND item_id = ?",
                Integer.class, p.charId(), itemId);
    }

    private void until(String what, java.util.function.BooleanSupplier cond) throws InterruptedException {
        long end = System.currentTimeMillis() + 8000;
        while (!cond.getAsBoolean()) {
            if (System.currentTimeMillis() > end) throw new AssertionError("等待超时：" + what);
            Thread.sleep(100);
        }
    }

    @Test
    void socialFlow() throws Exception {
        // 可交易的可堆叠物品与装备（PVF [attach type] free/trade/空）
        String pick = runtime.evalSnippet("(function(){ var ok = function(d){ var a = String(d.attachType||''); return (a===''||a==='[free]'||a==='[trade]') && d.name && !d.isQuestItem; };"
                + " var all = pvf.items.all(); var st = 0, eq = 0;"
                + " for (var i = 0; i < all.length && (!st || !eq); i++) { var d = all[i];"
                + "   if (!st && d.isStackable() && d.category === 'consumable' && d.stackableType === '[waste]' && ok(d) && d.id > 1000) st = d.id;"
                + "   if (!eq && d.isEquipment() && d.category === 'weapon' && d.minLevel <= 5 && ok(d)) eq = d.id; }"
                + " return st + ',' + eq; })()", null).get(60, TimeUnit.SECONDS);
        String[] ids = pick.replace("\"", "").split(",");
        int stack = Integer.parseInt(ids[0].trim()), equip = Integer.parseInt(ids[1].trim());
        assertTrue(stack > 0 && equip > 0, "PVF 中找不到可交易物品：" + pick);
        step("测试物品：可堆叠 " + stack + "、装备 " + equip);

        Player a = enter("soa_", AuthService.ROLE_PLAYER);
        Player b = enter("sob_", AuthService.ROLE_PLAYER);
        a.c().drain(500);
        b.c().drain(500);
        step("A=" + a.name() + " B=" + b.name() + " 进入城镇 1 区域 0");

        // ================= 好友 =================
        a.c().send(63, name(b.name()));
        FakeClient.Reader r = wait(a, 1, 63).reader();
        assertEquals(1, r.u8());
        assertEquals(b.name(), r.lenStr(FakeClient.GBK));
        r.u8(); r.u8(); r.u8();
        assertEquals(b.charId(), r.u32());
        assertEquals(11, r.u8(), "B 在线，频道 11");
        wait(a, 0, 54);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM character_relations WHERE character_id = ? AND kind = 1 AND target_id = ?", Integer.class, a.charId(), b.charId()));
        a.c().send(63, name(b.name()));
        r = wait(a, 1, 63).reader();
        assertEquals(0, r.u8());
        assertEquals(18, r.u8());
        a.c().send(64, name(b.name()));
        r = wait(a, 1, 64).reader();
        assertEquals(1, r.u8());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM character_relations WHERE character_id = ? AND kind = 1", Integer.class, a.charId()));
        a.c().send(63, name(b.name()));
        assertEquals(1, wait(a, 1, 63).reader().u8());
        step("A 加 B 好友 1:63 {1}（含 B 角色 id 与频道 11）、重复加 {0,18}、删除 1:64 {1}、再加回");

        call(b, "social", "onEnterGame");
        r = wait(a, 0, 54).reader();
        assertEquals(11, r.u8());
        assertEquals(b.name(), r.lenStr(FakeClient.GBK));
        r = wait(b, 0, 56).reader();
        assertEquals(0, r.u8(), "B 没有好友");
        call(a, "friends", "sendList");
        r = wait(a, 0, 56).reader();
        assertEquals(1, r.u8());
        assertEquals(11, r.u8());
        r.u8();
        assertEquals(1, r.u8(), "B 在线");
        step("模拟上线钩子 social.onEnterGame(B)：A 收到 0:54 上线提醒，B 收到 0:56；A 的 0:56 含在线的 B");

        // ================= 黑名单与私聊 =================
        b.c().send(128, name(a.name()));
        r = wait(b, 1, 128).reader();
        assertEquals(1, r.u8());
        assertEquals(a.name(), r.lenStr(FakeClient.GBK));
        b.c().send(130, new byte[0]);
        r = wait(b, 1, 130).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8(), "130 黑名单 1 人");
        assertEquals(a.name(), r.lenStr(FakeClient.GBK));
        Object res = call(a, "social", "privateChat", 1, b.name(), "被拉黑了吗", 0, 0);
        assertEquals(77, num(res));
        r = wait(a, 0, 65).reader();
        assertEquals(1, r.u8());
        assertEquals(77, r.u8());
        b.c().send(129, name(a.name()));
        assertEquals(1, wait(b, 1, 129).reader().u8());
        res = call(a, "social", "privateChat", 1, b.name(), "悄悄话", 0, 0);
        assertEquals(0, num(res));
        r = wait(b, 0, 65).reader();
        assertEquals(1, r.u8());
        assertEquals(0, r.u8());
        assertEquals(a.name(), r.lenStr(FakeClient.GBK));
        assertEquals("悄悄话", r.lenStr(FakeClient.GBK));
        res = call(a, "social", "privateChat", 1, "不存在的人", "x", 0, 0);
        assertEquals(1, num(res));
        step("B 拉黑 A（1:128、130 列表 1 人）→ A 私聊得 0:65 错误 77；B 移出黑名单 1:129 → 私聊送达 B 0:65「悄悄话」；收件人不在线错误 1");

        // ================= 面对面交易 =================
        call(a, "gm", "giveItem", a.charId(), Map.of("itemId", stack, "count", 5));
        call(a, "gm", "giveItem", a.charId(), Map.of("itemId", 0, "count", 1000));
        call(b, "gm", "giveItem", b.charId(), Map.of("itemId", equip, "count", 1));
        call(b, "gm", "giveItem", b.charId(), Map.of("itemId", 0, "count", 2000));
        a.c().drain(300);
        b.c().drain(300);
        long goldA0 = gold(a), goldB0 = gold(b);
        int stackSlot = slotOf(a, stack), equipSlot = slotOf(b, equip);
        assertEquals(0, num(call(a, "trade", "invite", b.actor(), 7)));
        r = wait(b, 0, 7).reader();
        assertEquals(a.actor(), r.u16());
        assertEquals(1, r.u8());
        assertEquals(0, num(call(b, "trade", "accept", a.actor(), 7)));
        r = wait(a, 0, 8).reader();
        assertEquals(b.actor(), r.u16());
        assertEquals(0, num(call(a, "trade", "offer", 0, stackSlot, stack, 2, 4, 0)));
        r = wait(a, 1, 19).reader();
        assertEquals(1, r.u8());
        r = wait(b, 0, 15).reader();
        assertEquals(3, r.u16(), "交易栏第一格 3");
        assertEquals(stack, r.u32());
        assertEquals(2, r.u32());
        assertEquals(0, num(call(a, "trade", "offer", 0, 0, 0, 300, 4, 0)));
        wait(a, 1, 19);
        r = wait(b, 0, 15).reader();
        assertEquals(0, r.u16());
        assertEquals(0, r.u32());
        assertEquals(300, r.u32());
        assertEquals(0, num(call(b, "trade", "offer", 0, equipSlot, equip, 1, 4, 0)));
        wait(b, 1, 19);
        wait(a, 0, 15);
        assertEquals(17, num(call(a, "trade", "offer", 0, 0, 0, 999999, 4, 0)), "金币不足 17");
        step("交易邀请 0:7 → 接受 0:8 → A 放入 " + stack + "×2 与 300 金币、B 放入装备 " + equip + "（对方 0:15）");

        a.c().send(26, new FakeClient.Payload().u8(1).build());
        assertEquals(1, wait(a, 1, 26).reader().u8());
        wait(b, 0, 17);
        b.c().send(26, new FakeClient.Payload().u8(1).build());
        assertEquals(1, wait(b, 1, 26).reader().u8());
        a.c().send(26, new FakeClient.Payload().u8(3).build());
        b.c().send(26, new FakeClient.Payload().u8(3).build());
        r = wait(a, 0, 18).reader();
        int mapA = r.u16();
        r = wait(b, 0, 18).reader();
        int mapB = r.u16();
        assertEquals(1, mapA, "A 收到 1 项（装备）");
        assertEquals(2, mapB, "B 收到 2 项（金币 + 物品）");
        until("交易落库", () -> count(a, equip) == 1 && count(b, stack) == 2 && gold(b) == goldB0 + 300);
        assertEquals(3, count(a, stack));
        assertEquals(0, count(b, equip));
        assertEquals(goldA0 - 300, gold(a));
        assertEquals(goldB0 + 300, gold(b));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM trade_escrow WHERE (from_id = ? OR from_id = ?) AND state <> 1", Integer.class, a.charId(), b.charId()));
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM trade_escrow WHERE from_id = ? OR from_id = ?", Integer.class, a.charId(), b.charId()) >= 3);
        step("双方准备 0:17、确认 → 两阶段提交：A 得装备、B 得 " + stack + "×2 + 300 金币，托管行全部 state=1");

        // 交易取消
        assertEquals(0, num(call(a, "trade", "invite", b.actor(), 1)));
        wait(b, 0, 7);
        assertEquals(0, num(call(b, "trade", "accept", a.actor(), 1)));
        wait(a, 0, 8);
        a.c().send(26, new FakeClient.Payload().u8(2).build());
        wait(a, 0, 16);
        assertEquals(1, wait(a, 1, 26).reader().u8());
        wait(b, 0, 16);
        assertEquals(23, num(call(a, "trade", "offer", 0, 0, 0, 1, 4, 0)), "交易已关闭 23");
        step("第二次交易 SET_TRADE_STATE 2 取消：双方 0:16");

        // ================= 决斗场 =================
        byte[] roomName = "测试房".getBytes(FakeClient.GBK);
        a.c().send(53, new FakeClient.Payload().u8(0).u32(roomName.length).bytes(roomName).u16(0).u8(0).u8(0).build());
        r = wait(a, 0, 41).reader();
        assertEquals(1, r.u16());
        int roomId = r.u16();
        wait(a, 0, 23);
        wait(b, 0, 41);
        b.c().send(54, new FakeClient.Payload().u16(roomId).u8(0).build());
        assertEquals(1, wait(b, 1, 54).reader().u8());
        wait(a, 0, 43);
        b.c().send(56, new FakeClient.Payload().u8(1).build());
        r = wait(a, 0, 44).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8());
        a.c().send(56, new FakeClient.Payload().u8(1).build());
        r = wait(a, 0, 45).reader();
        r.u8();
        assertEquals(1, r.u8(), "团队模式（线上 1）");
        wait(b, 0, 45);
        b.c().send(58, new FakeClient.Payload().u16(a.actor()).build());
        r = wait(a, 0, 46).reader();
        assertEquals(1, r.u8());
        assertEquals(0, r.u8());
        wait(a, 0, 49);
        wait(b, 0, 49);
        byte[] repA = new byte[66], repB = new byte[66];
        repA[22] = 100; repB[22] = 50;
        repA[58] = (byte) 0xE8; repA[59] = 0x03;
        repB[58] = (byte) 0xE8; repB[59] = 0x03;
        a.c().send(61, repA);
        b.c().send(61, repB);
        r = wait(a, 0, 47).reader();
        assertEquals(0, r.u8(), "胜者座位 0（A）");
        assertEquals(4, r.u32(), "A 胜点 4");
        r.u8();
        assertEquals(1000, r.u32(), "A 决斗经验 +1000");
        r = wait(b, 0, 47).reader();
        assertEquals(0, r.u8());
        assertEquals(1, r.u32(), "B 胜点 1");
        until("胜点入库", () -> jdbc.queryForObject("SELECT win_point FROM characters WHERE id = ?", Integer.class, a.charId()) == 4
                && jdbc.queryForObject("SELECT win_point FROM characters WHERE id = ?", Integer.class, b.charId()) == 1);
        assertEquals(1000, jdbc.queryForObject("SELECT pvp_point FROM characters WHERE id = ?", Integer.class, a.charId()));
        assertEquals(0, jdbc.queryForObject("SELECT pvp_grade FROM characters WHERE id = ?", Integer.class, a.charId()));
        assertEquals(1, jdbc.queryForObject("SELECT wins FROM character_pvp WHERE character_id = ?", Integer.class, a.charId()));
        assertEquals(1, jdbc.queryForObject("SELECT losses FROM character_pvp WHERE character_id = ?", Integer.class, b.charId()));
        a.c().send(60, new byte[0]);
        b.c().send(60, new byte[0]);
        wait(a, 0, 42);
        b.c().send(55, new FakeClient.Payload().u8(1).u8(254).build());
        wait(b, 0, 24);
        a.c().send(55, new FakeClient.Payload().u8(0).u8(254).build());
        wait(a, 0, 24);
        assertEquals(null, call(a, "pvp", "roomOfSession", gs(a).id()));
        step("决斗：A 建房 0:41（房间 " + roomId + "）→ B 进房 1:54 → 准备 0:44 → 开战 0:45 → B 阵亡 0:46 → 0:49 → 上报 61 → 结算 0:47："
                + "A 胜点 4、决斗经验 1000、段位 0，B 胜点 1，character_pvp 胜/负入库 → 60 重置 → 双方离开 0:24，房间解散");

        // ================= 公会 =================
        call(a, "gm", "giveItem", a.charId(), Map.of("itemId", 0, "count", 400000));
        a.c().drain(300);
        long goldBeforeGuild = gold(a);
        String gname = "社团" + ThreadLocalRandom.current().nextInt(1000, 9999);
        String gaddr = "soc" + ThreadLocalRandom.current().nextInt(100000, 999999);
        a.c().send(71, new byte[0]);
        r = wait(a, 1, 71).reader();
        assertEquals(0, r.u8());
        assertEquals(109, r.u8(), "未查重名称 109");
        a.c().send(166, name(gname));
        assertEquals(1, wait(a, 1, 166).reader().u8());
        a.c().send(167, name("_bad"));
        r = wait(a, 1, 167).reader();
        assertEquals(0, r.u8());
        assertEquals(112, r.u8());
        a.c().send(167, name(gaddr));
        assertEquals(1, wait(a, 1, 167).reader().u8());
        a.c().send(71, new byte[0]);
        assertEquals(1, wait(a, 1, 71).reader().u8());
        r = wait(a, 0, 71).reader();
        long guildId = r.u32();
        assertEquals(gname, r.lenStr(FakeClient.GBK));
        assertEquals(1, wait(a, x -> x.cls() == 0 && x.id() == 139 && x.body()[0] == 1).reader().u8(), "会长职位 1");
        wait(a, 0, 70);
        r = wait(a, 1, 70).reader();
        assertEquals(1, r.u8());
        assertEquals(guildId, r.u32());
        until("扣公会创建费", () -> gold(a) == goldBeforeGuild - 300000);
        a.c().send(161, name(b.name()));
        assertEquals(1, wait(a, 1, 161).reader().u8());
        r = wait(b, 0, 159).reader();
        assertEquals(gname, r.lenStr(FakeClient.GBK));
        assertEquals(a.name(), r.lenStr(FakeClient.GBK));
        b.c().send(162, new FakeClient.Payload().u8(1).build());
        assertEquals(1, wait(b, 1, 162).reader().u8());
        r = wait(a, 0, 160).reader();
        assertEquals(1, r.u8());
        assertEquals(b.name(), r.lenStr(FakeClient.GBK));
        assertEquals(0, wait(b, x -> x.cls() == 0 && x.id() == 139 && x.body()[0] == 0).reader().u8(), "B 会员职位 0");
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM guild_members WHERE guild_id = ?", Integer.class, guildId));
        a.c().send(164, name("今晚八点集合"));
        assertEquals(1, wait(a, 1, 164).reader().u8());
        assertEquals("今晚八点集合", wait(b, 0, 153).reader().lenStr(FakeClient.GBK));
        b.c().send(150, new byte[0]);
        r = wait(b, 1, 150).reader();
        assertEquals(1, r.u8());
        assertEquals(guildId, r.u32());
        r.lenStr(FakeClient.GBK);
        r.u32();
        assertEquals(2, r.u16(), "全部成员 2 人");
        b.c().send(163, new FakeClient.Payload().u32(0).build());
        r = wait(b, 1, 163).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8(), "1 = 退出");
        r = wait(a, 0, 59).reader();
        assertEquals(guildId, r.u32());
        assertEquals(b.charId(), r.u32());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM guild_members WHERE character_id = ?", Integer.class, b.charId()));
        step("公会：未查重 71 → 109；166/167 查重（_bad 112）；71 创建 0:71（公会 " + guildId + "）扣 300000 金币；161 邀请 B 0:159 → 162 接受（A 0:160）；"
                + "164 公告 0:153；150 全部成员 2 人；B 163 退出（A 0:59）");

        // ================= 拍卖 =================
        call(a, "gm", "giveItem", a.charId(), Map.of("itemId", stack, "count", 4));
        a.c().drain(300);
        int aStack0 = count(a, stack);
        int listSlot = slotOf(a, stack);
        long goldA1 = gold(a);
        a.c().send(193, new FakeClient.Payload().u8(0).u8(listSlot).u32(stack).u32(3).u32(1000).u32(5000).build());
        assertEquals(1, wait(a, 1, 193).reader().u8());
        until("上架扣物品与押金", () -> count(a, stack) == aStack0 - 3 && gold(a) == goldA1 - 10000);
        a.c().send(193, new FakeClient.Payload().u8(0).u8(slotOf(a, stack)).u32(stack).u32(1).u32(500).u32(400).build());
        r = wait(a, 1, 193).reader();
        assertEquals(0, r.u8());
        assertEquals(150, r.u8(), "起拍价高于一口价 150");
        b.c().send(196, new FakeClient.Payload().u32(0).u8(0).u8(31).u8(1).u16(0).u32(stack).build());
        r = wait(b, 1, 196).reader();
        assertEquals(1, r.u8());
        assertTrue(r.u32() >= 1);
        assertTrue(r.u16() >= 1);
        long auctionId = r.u32();
        r.u32();
        assertEquals(1000, r.u32(), "当前价 = 起拍价");
        long goldB1 = gold(b);
        b.c().send(195, new FakeClient.Payload().u32(900).u32(auctionId).u32(0).build());
        r = wait(b, 1, 195).reader();
        assertEquals(0, r.u8());
        assertEquals(155, r.u8(), "低于起拍价 155");
        b.c().send(195, new FakeClient.Payload().u32(1000).u32(auctionId).u32(0).build());
        assertEquals(1, wait(b, 1, 195).reader().u8());
        until("出价扣金币", () -> gold(b) == goldB1 - 1000);
        b.c().send(199, new byte[0]);
        r = wait(b, 1, 199).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u16(), "我的竞拍 1 条");
        a.c().send(198, new byte[0]);
        r = wait(a, 1, 198).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8(), "我的上架 1 条");
        // 第二件：无人出价 → 流拍退回
        a.c().send(193, new FakeClient.Payload().u8(0).u8(slotOf(a, stack)).u32(stack).u32(1).u32(100).u32(200).build());
        assertEquals(1, wait(a, 1, 193).reader().u8());
        long unsoldId = jdbc.queryForObject("SELECT MAX(id) FROM auctions WHERE seller_id = ?", Long.class, a.charId());
        until("第二件上架", () -> count(a, stack) == aStack0 - 4);
        long goldA2 = gold(a);
        int bStack0 = count(b, stack);
        jdbc.update("UPDATE auctions SET deadline = 1 WHERE id IN (?, ?)", auctionId, unsoldId);
        assertEquals(2, num(call(null, "auction", "settle")));
        until("结算邮件领取", () -> count(b, stack) == bStack0 + 3 && count(a, stack) == aStack0 - 3);
        until("卖家收款", () -> gold(a) == goldA2 + (1000 - 50 + 10000) + 10000);
        assertEquals(1, jdbc.queryForObject("SELECT state FROM auctions WHERE id = ?", Integer.class, auctionId));
        assertEquals(2, jdbc.queryForObject("SELECT state FROM auctions WHERE id = ?", Integer.class, unsoldId));
        until("系统邮件全部标记已领取", () -> jdbc.queryForObject("SELECT COUNT(*) FROM mails WHERE character_id IN (?, ?) AND claimed = 0", Integer.class, a.charId(), b.charId()) == 0);
        assertEquals(4, jdbc.queryForObject("SELECT COUNT(*) FROM mails WHERE character_id IN (?, ?) AND sender_name = '拍卖行'", Integer.class, a.charId(), b.charId()));
        // 第三件：保持在售，用于重登后检查
        a.c().send(193, new FakeClient.Payload().u8(0).u8(slotOf(a, stack)).u32(stack).u32(1).u32(100).u32(200).build());
        assertEquals(1, wait(a, 1, 193).reader().u8());
        step("拍卖：A 上架 " + stack + "×3（押金 10000）、非法价格 150；B 196 搜索 → 出价 900 得 155 → 出价 1000 成功；199/198 各 1 条；第二件无人出价；"
                + "settle 结算 2 条：B 收到物品、A 收到 1000-5%+押金 与流拍物品+押金（系统邮件自动领取）");

        // ================= GM 命令 =================
        Player g = enter("sog_", AuthService.ROLE_GM);
        g.c().drain(300);
        long goldG = gold(g);
        g.c().send(65, new FakeClient.Payload().u8(6).u32(0).u32(12345).build());
        r = wait(g, 1, 65).reader();
        assertEquals(1, r.u8());
        assertEquals(6, r.u8());
        until("GM 金币", () -> gold(g) == goldG + 12345);
        g.c().send(65, new FakeClient.Payload().u8(7).u8(10).build());
        assertEquals(1, wait(g, 1, 65).reader().u8());
        until("GM 等级", () -> jdbc.queryForObject("SELECT level FROM characters WHERE id = ?", Integer.class, g.charId()) == 10);
        g.c().send(65, new FakeClient.Payload().u8(100).u32(500).build());
        assertEquals(1, wait(g, 1, 65).reader().u8());
        g.c().send(65, new FakeClient.Payload().u8(6).u32(stack).u32(2).build());
        wait(g, 0, 14);
        assertEquals(1, wait(g, 1, 65).reader().u8());
        g.c().send(65, new FakeClient.Payload().u8(101).u8(1).u8(0).u16(300).u16(220).build());
        wait(g, 0, 24);
        assertEquals(1, wait(g, 1, 65).reader().u8());
        g.c().send(65, new FakeClient.Payload().u8(23).u32(a.name().getBytes(FakeClient.GBK).length).bytes(a.name().getBytes(FakeClient.GBK)).build());
        assertEquals(a.accountId(), wait(g, 0, 138).reader().u32());
        assertEquals(1, wait(g, 1, 65).reader().u8());
        long goldA3 = gold(a);
        a.c().send(65, new FakeClient.Payload().u8(6).u32(0).u32(100).build());
        r = wait(a, 1, 65).reader();
        assertEquals(0, r.u8(), "普通账号被拒绝");
        assertEquals(6, r.u8());
        Thread.sleep(300);
        assertEquals(goldA3, gold(a));
        g.c().send(65, new FakeClient.Payload().u8(6).u32(1120).u32(1).build());
        assertEquals(1, wait(g, 1, 65).reader().u8());
        until("GM 喇叭入库", () -> count(g, 1120) > 0);
        int hornSlot = slotOf(g, 1120);
        assertEquals(true, call(g, "social", "megaphone", 15, 0, hornSlot, "GM 喇叭测试"));
        r = wait(a, 0, 130).reader();
        assertEquals(15, r.u8());
        r.u8();
        assertEquals(g.actor(), r.u16());
        assertEquals(g.name(), r.lenStr(FakeClient.GBK));
        assertEquals("GM 喇叭测试", r.lenStr(FakeClient.GBK));
        assertEquals(false, call(a, "social", "megaphone", 15, 0, hornSlot, "x"));
        step("GM：65 金币 +12345、等级 10、经验 +500、物品、传送（0:24）、查账号 0:138；普通账号 1:65 {0,6} 金币不变；GM 喇叭 0:130 全服");

        // ================= 师徒（79/80/81 脚本由组队模块提供，调用 lib/mentor） =================
        g.c().send(65, new FakeClient.Payload().u8(7).u8(20).build());
        assertEquals(1, wait(g, x -> x.cls() == 1 && x.id() == 65 && x.body()[1] == 7).reader().u8());
        g.c().send(79, name(b.name()));
        r = wait(g, 1, 79).reader();
        assertEquals(1, r.u8());
        r = wait(b, 0, 73).reader();
        assertEquals(20, r.u16());
        assertEquals(g.name(), r.lenStr(FakeClient.GBK));
        b.c().send(80, new FakeClient.Payload().u8(1).build());
        r = wait(b, 1, 80).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8(), "对方是师父");
        r = wait(g, 0, 74).reader();
        assertEquals(1, r.u8());
        assertEquals(2, r.u8(), "对方是徒弟");
        r = wait(b, 1, 82).reader();
        assertEquals(1, r.u8());
        assertEquals(11, r.u8(), "师父在线频道 11");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM mentor_relations WHERE student_id = ? AND mentor_id = ?", Integer.class, b.charId(), g.charId()));
        assertEquals(2, num(call(g, "social", "groupChat", 8, "师徒频道")));
        r = wait(b, 0, 65).reader();
        assertEquals(8, r.u8());
        b.c().send(81, name(g.name()));
        assertEquals(1, wait(b, 1, 81).reader().u8());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM mentor_relations WHERE student_id = ?", Integer.class, b.charId()));
        step("师徒：GM 升到 20 级 → 79 申请 B（B 0:73）→ B 80 接受（G 0:74，双方 1:82）→ 师徒聊天 0:65 类型 8 → B 81 解除");

        // ================= 断线重登后数据仍在 =================
        Player a2 = relogin(a);
        a2.c().send(70, new byte[0]);
        r = wait(a2, 1, 70).reader();
        assertEquals(1, r.u8());
        assertEquals(guildId, r.u32());
        assertEquals(gname, r.lenStr(FakeClient.GBK));
        a2.c().send(198, new byte[0]);
        r = wait(a2, 1, 198).reader();
        assertEquals(1, r.u8());
        assertEquals(1, r.u8(), "重登后仍有 1 件在售");
        call(a2, "friends", "sendList");
        r = wait(a2, 0, 56).reader();
        assertEquals(1, r.u8(), "重登后好友仍在");
        r.u8(); r.u8(); r.u8();
        assertEquals(b.name(), gbkFixed(r, 30));
        assertEquals(4, jdbc.queryForObject("SELECT win_point FROM characters WHERE id = ?", Integer.class, a.charId()));
        step("A 断线重登：70 公会仍在、198 在售 1 件、好友 B 仍在、胜点 4");

        a2.c().close();
        b.c().close();
        g.c().close();
        Thread.sleep(500);
    }
}
