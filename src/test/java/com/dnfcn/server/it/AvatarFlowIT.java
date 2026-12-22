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

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 时装栏：时装（PVF avatar，space=1）必须放进时装栏（character_items space 4，客户端 tab 1），不能落在主背包装备区。
 * 覆盖：GM 发放、点券商城购买（60 版客户端的 14 字节请求布局，抓包得到）、穿戴/卸下（时装栏 ↔ 穿戴栏）、
 * 旧存档里误放在主背包的时装在选角/整理时迁移到时装栏、整理时装栏。使用端口 57041/57141。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=57041",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=57141",
        "dnf.channel.list[0].name=时装测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
        "dnf.patch.sync=off",
})
class AvatarFlowIT {

    static final int CHANNEL_PORT = 57141;
    /** 抓包得到的商品 240347 → 物品 2686855（时装，期限 3）；测试用的是“本职业能穿”的第一件商城时装，下面在运行时挑。 */
    int GOODS;
    int AVATAR_ITEM;
    int PERIOD;

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;

    final List<Long> accounts = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
    }

    private Object lib(GameSession gs, String lib, String fn, Object... args) throws Exception {
        return runtime.callLibrary(gs, lib, fn, args).get(10, TimeUnit.SECONDS);
    }

    private String eval(GameSession gs, String code) throws Exception {
        String r = runtime.evalSnippet(code, gs.id()).get(10, TimeUnit.SECONDS);
        assertFalse(r.startsWith("错误"), r);
        return r.trim();
    }

    /** 某空间里某物品的槽位，没有返回 -1。 */
    private int slotOf(GameSession gs, int space, int itemId) throws Exception {
        return Integer.parseInt(eval(gs, "String((s.ch.items.where(" + space + ").find(x => x.itemId === " + itemId + ") || {slot: -1}).slot)"));
    }

    private int count(GameSession gs, int space, int itemId) throws Exception {
        return Integer.parseInt(eval(gs, "String(s.ch.items.where(" + space + ").filter(x => x.itemId === " + itemId + ").length)"));
    }

    /** 读一帧 0:13 / 0:14 的 tab 字节与行数。 */
    private static int[] tabAndCount(FakeClient.Frame f) {
        FakeClient.Reader r = f.reader();
        int tab = r.u8();
        return new int[]{tab, r.u16()};
    }

    @Test
    void avatarGoesToAvatarTab() throws Exception {
        ItSupport.Player p = ItSupport.enter(auth, accounts, CHANNEL_PORT, "ava_");
        FakeClient c = p.c();
        try {
            GameSession gs = sessions.byCharacter(p.charId());
            assertNotNull(gs);
            // 挑一件本职业能穿的商城时装（装备 usableJobs 不含角色职业会穿不上）
            String pick = eval(gs, "const cs = require('cashshop').goods(); let out = 'none'; for (const id of Object.keys(cs)) { const g = cs[id]; if (g.category !== 0) continue; const d = pvf.items.get(g.item); if (d && d.isEquipment() && d.space === 1 && d.usableBy(s.ch.job) && Number(s.ch.level) >= Number(d.minLevel || 1) && d.wearSlot >= 0 && d.wearSlot <= 8 && require('cashshop').avatarPrice(g.item, g.period)) { out = id + ',' + g.item + ',' + g.period; break; } } out");
            assertFalse("none".equals(pick), "找不到可买的时装");
            String[] pk = pick.split(",");
            GOODS = Integer.parseInt(pk[0]); AVATAR_ITEM = Integer.parseInt(pk[1]); PERIOD = Integer.parseInt(pk[2]);
            // 前提：物品是时装（space 1），有穿戴栏位
            assertEquals("true", eval(gs, "String(pvf.items.get(" + AVATAR_ITEM + ").space === 1)"));
            int wear = Integer.parseInt(eval(gs, "String(pvf.items.get(" + AVATAR_ITEM + ").wearSlot)"));
            assertTrue(wear >= 0 && wear <= 8, "时装栏位 " + wear);

            // ---------- 1. GM 发放（MCP give_item 同一条路径）----------
            c.drain(200);
            lib(gs, "gm", "giveItem", p.charId(), Map.of("itemId", AVATAR_ITEM, "count", 1));
            FakeClient.Frame f = c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int[] tc = tabAndCount(f);
            assertEquals(1, tc[0], "时装应通过 0:14 tab 1 下发");
            assertEquals(1, tc[1]);
            assertEquals(1, count(gs, 4, AVATAR_ITEM), "时装应在 space 4");
            assertEquals(0, count(gs, 0, AVATAR_ITEM), "主背包里不应有时装");
            int slot = slotOf(gs, 4, AVATAR_ITEM);
            assertTrue(slot >= 0 && slot <= 104);

            // ---------- 2. 点券商城购买（60 版客户端 14 字节布局）----------
            eval(gs, "s.account.cera = 100000; s.ch.gold = 5000000; 'ok'");
            c.drain(200);
            c.send(67, new FakeClient.Payload().u8(0).u8(1).u8(0).u8(PERIOD).u32(GOODS).u32(0).u32(0).build()); // 与抓包同形：末尾 8 字节全 0
            List<FakeClient.Frame> skipped = new ArrayList<>();
            FakeClient.Reader r = c.until(x -> x.cls() == 1 && x.id() == 67, skipped, 10_000).reader();
            int ok = r.u8();
            if (ok != 1) throw new AssertionError("商城购买失败，错误码 " + r.u8() + "（21=商品编号错误）");
            assertEquals(2, count(gs, 4, AVATAR_ITEM), "买到的时装也应在时装栏");
            assertEquals(0, count(gs, 0, AVATAR_ITEM));
            assertTrue(skipped.stream().anyMatch(x -> x.cls() == 0 && x.id() == 14 && x.reader().u8() == 1), "购买应发 0:14 tab 1");

            // ---------- 3. 穿戴：时装栏 → 穿戴栏 ----------
            slot = slotOf(gs, 4, AVATAR_ITEM);
            assertEquals("0", eval(gs, "String(require('equip').wearError(s.ch, " + AVATAR_ITEM + ", " + wear + "))"), "wearError（1 栏位不符 2 职业 3 等级）");
            c.drain(200);
            c.send(19, new FakeClient.Payload().u8(1).u16(slot).u32(AVATAR_ITEM).u32(1).u8(3).u16(wear).u32(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8(), "穿戴应成功");
            assertEquals(1, r.u8(), "回包源空间 = 时装栏");
            assertEquals(slot, r.u16());
            r.u32();
            assertEquals(3, r.u8());
            assertEquals(wear, r.u16());
            assertEquals(AVATAR_ITEM, Integer.parseInt(eval(gs, "String(s.ch.items.get(3, " + wear + ").itemId)")));
            assertEquals(1, count(gs, 4, AVATAR_ITEM));

            // ---------- 4. 卸下：客户端拖到背包页签时也回时装栏 ----------
            c.drain(300);
            c.send(19, new FakeClient.Payload().u8(3).u16(wear).u32(AVATAR_ITEM).u32(1).u8(0).u16(30).u32(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8(), "卸下应成功");
            assertEquals(2, count(gs, 4, AVATAR_ITEM), "卸下的时装应回到时装栏");
            assertEquals(0, count(gs, 0, AVATAR_ITEM));
            assertEquals("none", eval(gs, "String(s.ch.items.get(3, " + wear + ") ? 'x' : 'none')"), "穿戴栏应空");

            // ---------- 5. 时装栏不能拖进背包 / 背包里的时装不能拖进时装栏之外 ----------
            slot = slotOf(gs, 4, AVATAR_ITEM);
            assertEquals("0", eval(gs, "String(require('equip').wearError(s.ch, " + AVATAR_ITEM + ", " + wear + "))"), "wearError（1 栏位不符 2 职业 3 等级）");
            c.drain(200);
            c.send(19, new FakeClient.Payload().u8(1).u16(slot).u32(AVATAR_ITEM).u32(1).u8(0).u16(30).u32(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(0, r.u8(), "时装不能直接拖进主背包");

            // ---------- 6. 旧存档：误放在主背包的时装，下发背包时迁移到时装栏 ----------
            eval(gs, "s.ch.items.put([0, 12], {itemId: " + AVATAR_ITEM + ", count: 1, durability: 30, grade: 4}); 'ok'");
            assertEquals(1, count(gs, 0, AVATAR_ITEM));
            c.drain(200);
            lib(gs, "inventory", "sendFull");
            List<FakeClient.Frame> frames = new ArrayList<>();
            c.until(x -> x.cls() == 0 && x.id() == 13 && x.reader().u8() == 1, frames, 10_000);
            assertEquals(0, count(gs, 0, AVATAR_ITEM), "旧的时装应迁到时装栏");
            assertEquals(3, count(gs, 4, AVATAR_ITEM));

            // ---------- 7. 整理时装栏 ----------
            c.drain(200);
            c.send(20, new FakeClient.Payload().u8(1).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 20, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(1, r.u8());
            assertEquals("true", eval(gs, "String(s.ch.items.where(4).map(x => x.slot).sort((a,b)=>a-b).join() === '0,1,2')"));

            // ---------- 8. 同时兼容 A12 布局的购买请求（付款 + 选项 + 期限 + 商品 + 选项数 + 选择数，末尾补零到 16 字节）----------
            eval(gs, "s.account.kv.set('cashLimit', {}); 'ok'"); // 清掉限购记录
            c.drain(200);
            c.send(67, new FakeClient.Payload().u8(0).u8(1).u8(0).u8(255).u8(PERIOD).u32(GOODS).u8(0).u8(0).u32(0).u8(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 67, null, 10_000).reader();
            int okA12 = r.u8();
            if (okA12 != 1) throw new AssertionError("A12 布局的购买请求应成功，错误码 " + r.u8());
            assertEquals(4, count(gs, 4, AVATAR_ITEM));
            // 恰好 14 字节的 A12 请求（带 1 个选项）不能被误当成 60 版布局：商品编号要读对（这里选项不支持，回 1 而不是 21 商品编号错误）
            c.drain(200);
            c.send(67, new FakeClient.Payload().u8(0).u8(1).u8(0).u8(255).u8(PERIOD).u32(GOODS).u8(1).u8(0).u32(0).u8(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 67, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(1, r.u8(), "应回“不支持”(1)，不是“商品编号错误”(21)");

            // ---------- 9. 全部落库 ----------
            lib(gs, "inventory", "sendFull");
            Thread.sleep(300);
        } finally {
            c.close();
        }
        // 下线后存档里是 space 4
        long deadline = System.currentTimeMillis() + 10_000;
        while (sessions.byCharacter(p.charId()) != null && System.currentTimeMillis() < deadline) Thread.sleep(50);
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM character_items WHERE character_id = ? AND space = 4 AND item_id = ?", Integer.class, p.charId(), AVATAR_ITEM);
        assertEquals(4, n);
        Integer bad = jdbc.queryForObject("SELECT COUNT(*) FROM character_items WHERE character_id = ? AND space = 0 AND item_id = ?", Integer.class, p.charId(), AVATAR_ITEM);
        assertEquals(0, bad);
    }
}
