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
import java.util.HashMap;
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
 * 物品 / 商业协议端到端流程：登录 → 建两个角色 → 进游戏 → 买 / 卖 / 穿戴卸下（0:2 属性变化）/ 背包整理 / 丢弃 / 强化（GM 必成 + 多次尝试统计失败降级与破碎）
 * / 修理 / 分解 / 个人仓库 / 账号金库跨角色 / 点券购买 / 邮件（GM 附件、玩家互寄）/ 物品锁 → 断线 → 重新登录校验全部持久化。
 * 使用专属端口 27001/27101 与数据库 dnf_test_items，结束后删除测试账号。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=27001",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=27101",
        "dnf.channel.list[0].name=测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class ItemFlowIT {

    static final int CHANNEL_PORT = 27101;
    static final int COAT = 10000;        // 粗布衬衫：上衣 wearSlot 11，1 级，赛丽亚商店 15
    static final int POTION = 1150;       // 新手中毒解除药剂：消耗品，卡妮娜商店 1
    static final int WEAPON_LV3 = 27001;  // 生锈的铁剑：鬼剑士 3 级，林纳斯商店 2
    static final int WEAPON = 27000;      // 破损的铁剑：强化/分解用
    static final int UPGRADE_MAT = 3171;  // 炉岩炭（upgrade.etc 材料）
    static final int CUBE = 3037;         // 无色小晶块
    static final int KALEIDO = 15;        // 装备品级调整箱（点券商品 100018）

    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;

    long accountId;
    final List<String> log = new ArrayList<>();

    @AfterEach
    void cleanup() {
        try {
            jdbc.update("DELETE FROM server_kv WHERE k = 'mail.autoClaimGm'");
        } catch (Exception ignored) {
        }
        if (accountId > 0) jdbc.update("DELETE FROM accounts WHERE id = ?", accountId);
        System.out.println("===== 物品流程 =====");
        log.forEach(System.out::println);
    }

    private void step(String s) {
        log.add(log.size() + 1 + ". " + s);
    }

    @Test
    void itemFlow() throws Exception {
        String user = "iti_" + Long.toString(System.currentTimeMillis() % 100000000L, 36);
        String pass = "secret123";
        accountId = auth.register(user, pass, 0);
        String nameA = "物甲" + ThreadLocalRandom.current().nextInt(1000, 9999);
        String nameB = "物乙" + ThreadLocalRandom.current().nextInt(1000, 9999);
        step("注册测试账号 " + user + " id=" + accountId);

        long charA, charB;
        long goldAfter;
        int coatSlotBag;
        int cargoPotionCount;
        int lockedSlot;
        long ceraAfter;
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass);
            for (String n : List.of(nameA, nameB)) {
                c.send(5, new FakeClient.Payload().u8(0).lenStr(n, FakeClient.GBK).build());
                assertEquals(1, c.until(f -> f.cls() == 1 && f.id() == 5, null, 10_000).reader().u8());
                c.until(f -> f.cls() == 0 && f.id() == 2, null, 10_000);
            }
            charA = jdbc.queryForObject("SELECT id FROM characters WHERE name = ?", Long.class, nameA);
            charB = jdbc.queryForObject("SELECT id FROM characters WHERE name = ?", Long.class, nameB);
            step("创建角色 " + nameA + "(" + charA + ") 与 " + nameB + "(" + charB + ")");
            select(c, indexOf(c, nameA));
            GameSession gs = sessions.byCharacter(charA);
            assertNotNull(gs);
            eval(gs, "server.kvSet('mail.autoClaimGm', false); 'ok'");
            step("角色甲进入游戏");

            // ---------- 发金币 ----------
            lib(gs, "gm", "giveItem", charA, Map.of("itemId", 0, "count", 1_000_000));
            FakeClient.Frame f = c.until(x -> x.cls() == 0 && x.id() == 13, null, 10_000);
            FakeClient.Reader r = f.reader();
            r.u8();
            r.u16();
            assertEquals(0, r.u16());
            r.u32();
            assertEquals(1_000_000L, r.u32(), "0:13 slot 0 应携带金币");
            long gold = 1_000_000L;
            step("GM 发金币 1000000 → 0:13 金币行正确");

            // ---------- 购买 ----------
            c.send(21, new FakeClient.Payload().u32(COAT).u32(1).u32(15).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 21, null, 10_000).reader();
            assertEquals(1, r.u8());
            long g1 = r.u32();
            r.u32();
            r.u32();
            r.u32();
            coatSlotBag = r.u16();
            assertEquals(COAT, r.u32());
            assertEquals(999, r.u32(), "装备数量字段为最上级品级种子");
            assertTrue(g1 < gold, "购买扣金币");
            long coatPrice = gold - g1;
            gold = g1;
            assertTrue(coatSlotBag >= 9 && coatSlotBag <= 40);
            step("BUY_ITEM(" + COAT + ", 商店15) → 1:21 槽位 " + coatSlotBag + " 价格 " + coatPrice);

            c.send(21, new FakeClient.Payload().u32(POTION).u32(5).u32(1).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 21, null, 10_000).reader();
            assertEquals(1, r.u8());
            gold = r.u32();
            r.skip(12);
            int potionSlot = r.u16();
            assertEquals(POTION, r.u32());
            assertEquals(5, r.u32());
            step("BUY_ITEM(" + POTION + "×5, 商店1) → 槽位 " + potionSlot + "，金币 " + gold);

            c.send(21, new FakeClient.Payload().u32(POTION).u32(1).u32(2).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 21, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(1, r.u8());
            step("BUY_ITEM(不在该商店) → {0,1}");

            c.send(21, new FakeClient.Payload().u32(WEAPON_LV3).u32(1).u32(2).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 21, null, 10_000).reader();
            assertEquals(1, r.u8());
            gold = r.u32();
            r.skip(12);
            int lv3Slot = r.u16();
            step("BUY_ITEM(" + WEAPON_LV3 + " 3级武器) → 槽位 " + lv3Slot);

            // ---------- 出售 ----------
            c.send(24, new FakeClient.Payload().u8(0).u16(potionSlot).u16(2).u32(potionSlot + 2).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 24, null, 10_000).reader();
            assertEquals(1, r.u8());
            long g2 = r.u32();
            assertEquals(0, r.u8());
            assertEquals(potionSlot, r.u16());
            assertEquals(2, r.u16());
            assertTrue(g2 >= gold, "出售加金币");
            gold = g2;
            assertEquals(3, item(gs, 0, potionSlot).get("count"));
            step("SELL_ITEM(槽位 " + potionSlot + " ×2) → 1:24 金币 " + gold + "，剩 3 个");

            // ---------- 穿戴 / 卸下 ----------
            c.send(19, move(0, coatSlotBag, COAT, 1, 3, 11, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            assertEquals(coatSlotBag, r.u16());
            assertEquals(1, r.u32());
            assertEquals(3, r.u8());
            assertEquals(11, r.u16());
            List<FakeClient.Frame> skipped = new ArrayList<>();
            f = c.until(x -> x.cls() == 0 && x.id() == 2 && !x.zlib(), skipped, 10_000);
            assertTrue(skipped.stream().anyMatch(x -> x.id() == 2 && x.zlib()), "穿戴后应先发 0:2 mode 0 外观");
            List<Integer> worn = wornOf(f);
            assertEquals(List.of(COAT), worn, "0:2 mode 1 穿戴列表应含上衣");
            step("MOVE_ITEMSPACE 背包" + coatSlotBag + "→穿戴11 → 1:19 + 0:2 外观 + 0:2 属性（穿戴 " + worn + "）");

            c.send(19, move(3, 11, COAT, 1, 0, coatSlotBag, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8(), "卸下回包固定写成 (0,背包槽)");
            assertEquals(coatSlotBag, r.u16());
            r.u32();
            assertEquals(3, r.u8());
            assertEquals(11, r.u16());
            f = c.until(x -> x.cls() == 0 && x.id() == 2 && !x.zlib(), null, 10_000);
            assertEquals(List.of(), wornOf(f), "卸下后穿戴列表为空");
            step("MOVE_ITEMSPACE 穿戴11→背包 → 1:19 (0," + coatSlotBag + ")↔(3,11)，0:2 穿戴为空");

            c.send(19, move(0, lv3Slot, WEAPON_LV3, 1, 3, 9, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(0x15, r.u8());
            step("穿 3 级武器（角色 1 级）→ {0,0x15}");

            c.send(19, move(0, coatSlotBag, COAT, 1, 3, 11, 0));
            assertEquals(1, c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader().u8());
            c.until(x -> x.cls() == 0 && x.id() == 2 && !x.zlib(), null, 10_000);
            step("重新穿上上衣（用于持久化校验）");

            // ---------- 背包内移动 + 整理 ----------
            c.send(19, move(0, potionSlot, POTION, 3, 0, 50, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8());
            r.u8();
            assertEquals(potionSlot, r.u16());
            assertEquals(3, r.u32());
            r.u8();
            assertEquals(50, r.u16());
            c.send(20, new FakeClient.Payload().u8(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 20, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            c.until(x -> x.cls() == 0 && x.id() == 13, null, 10_000);
            c.until(x -> x.cls() == 0 && x.id() == 270, null, 10_000);
            assertEquals(POTION, item(gs, 0, 41).get("itemId"), "整理后消耗品压缩到 41");
            assertNull(item(gs, 0, 50));
            int lv3After = slotOf(gs, 0, WEAPON_LV3);
            assertEquals(9, lv3After, "整理后装备压缩到 9");
            step("背包移动 " + potionSlot + "→50，SORT_ITEM → 1:20 + 0:13 + 0:270，药剂在 41、武器在 9");

            // ---------- 丢弃 ----------
            c.send(18, new FakeClient.Payload().u8(0).u8(1).u16(1).u16(41).u32(POTION).u32(1).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 18, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            assertEquals(1, r.u8());
            assertEquals(41, r.u16());
            assertEquals(1, r.u32());
            assertEquals(2, item(gs, 0, 41).get("count"));
            c.send(18, new FakeClient.Payload().u8(0).u8(1).u16(1).u16(41).u32(POTION).u32(9).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 18, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(23, r.u8());
            step("DELETE_ITEM(41 ×1) → 1:18 成功剩 2；超量 → {0,23}");

            // ---------- 强化 ----------
            lib(gs, "gm", "giveItem", charA, Map.of("itemId", UPGRADE_MAT, "count", 900));
            c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int matSlot = slotOf(gs, 0, UPGRADE_MAT);
            int[] up = upgrade(c, 9, WEAPON_LV3, matSlot);
            assertEquals(0, up[0], "+0 强化必成");
            assertEquals(1, up[1]);
            assertEquals(1, item(gs, 0, 9).get("upgrade"));
            step("UPGRADE_ITEM(+0) → 结果 0，+1；随后 0:14 金币行");

            lib(gs, "gm", "giveItem", charA, Map.of("itemId", WEAPON, "count", 1, "upgrade", 9));
            c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int w9 = slotOf(gs, 0, WEAPON);
            lib(gs, "upgrade", "grantGuarantee", 1);
            up = upgrade(c, w9, WEAPON, matSlot);
            assertEquals(0, up[0], "GM 必成");
            assertEquals(10, up[1]);
            step("GM 必成（upgrade.grantGuarantee）+9 → +10");

            eval(gs, "s.ch.items.remove(0," + w9 + "); 'ok'");

            Set<Integer> results = new HashSet<>();
            int attempts = 0;
            while ((!results.contains(2) || !results.contains(3)) && attempts < 80) {
                int lv = results.contains(2) ? 9 : 5;
                lib(gs, "gm", "giveItem", charA, Map.of("itemId", WEAPON, "count", 1, "upgrade", lv));
                c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
                int ws = slotOfUpgrade(gs, WEAPON, lv);
                attempts++;
                int[] res = upgrade(c, ws, WEAPON, matSlot);
                results.add(res[0]);
                if (res[0] == 2) {
                    assertEquals(lv - 1, res[1], "+5 失败降 1 级");
                    assertEquals(lv - 1, item(gs, 0, ws).get("upgrade"));
                } else if (res[0] == 3) {
                    assertEquals(0, res[1]);
                    assertNull(item(gs, 0, ws), "破碎后装备删除");
                    assertTrue(res[2] > 0, "破碎给晶块");
                }
                if (item(gs, 0, ws) != null) eval(gs, "s.ch.items.remove(0," + ws + "); 'ok'");
            }
            assertTrue(results.contains(2) && results.contains(3), "多次尝试应出现降级与破碎：" + results);
            step("UPGRADE_ITEM 统计 " + attempts + " 次：结果集合 " + results + "（+5 失败降级、+9 失败破碎并给晶块）");

            // ---------- 修理 ----------
            eval(gs, "s.ch.items.get(3, 11).durability = 3; 'ok'");
            long goldBefore = gold(gs);
            c.send(25, new FakeClient.Payload().u8(3).u16(11).u16(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 25, null, 10_000).reader();
            assertEquals(1, r.u8());
            long g3 = r.u32();
            assertTrue(g3 < goldBefore, "修理扣金币");
            assertEquals(3, r.u8());
            assertEquals(11, r.u16());
            assertEquals(28, item(gs, 3, 11).get("durability"), "耐久修满");
            step("REPAIR_EQUIP(3:11) → 1:25 花费 " + (goldBefore - g3) + "，耐久 3→28");

            // ---------- 分解 ----------
            lib(gs, "gm", "giveItem", charA, Map.of("itemId", WEAPON, "count", 1));
            c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int dj = slotOfUpgrade(gs, WEAPON, 0);
            c.send(28, new FakeClient.Payload().u16(dj).u8(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 28, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(dj, r.u16());
            assertEquals(0, r.u8());
            int yn = r.u8();
            assertTrue(yn >= 1);
            r.u16();
            assertEquals(CUBE, r.u32());
            assertNull(item(gs, 0, dj));
            step("DISJOINT_ITEM(" + dj + ") → 1:28 产物 " + yn + " 种（含无色小晶块）");

            // ---------- 个人仓库 ----------
            c.send(19, move(0, 41, POTION, 2, 2, 0, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            assertEquals(41, r.u16());
            assertEquals(2, r.u32());
            assertEquals(2, r.u8());
            assertEquals(0, r.u16());
            assertEquals(POTION, item(gs, 1, 0).get("itemId"));
            cargoPotionCount = 2;
            step("MOVE_ITEMSPACE 背包41→仓库(space 2)0 → 1:19，存档 space 1 slot 0");

            // ---------- 账号金库 ----------
            int cubeSlot = slotOf(gs, 0, CUBE);
            int cubeCount = ((Number) item(gs, 0, cubeSlot).get("count")).intValue();
            c.send(19, move(0, cubeSlot, CUBE, 1, 12, 0, 0));
            r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8());
            r.skip(3);
            assertEquals(1, r.u32());
            assertEquals(12, r.u8());
            step("MOVE_ITEMSPACE 背包" + cubeSlot + "→账号金库(12)0 拆分 1 个（原 " + cubeCount + "）");

            // ---------- 点券 ----------
            eval(gs, "s.account.cera = 1000; 'ok'");
            c.send(67, new FakeClient.Payload().u8(0).u8(1).u8(0).u8(0).u32(100018).u32(0).u32(0).build());
            skipped.clear();
            r = c.until(x -> x.cls() == 1 && x.id() == 67, skipped, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            assertEquals(2, r.u32());
            assertEquals(100018, r.u32());
            assertTrue(skipped.stream().anyMatch(x -> x.cls() == 0 && x.id() == 14), "点券购买应发 0:14");
            r = c.until(x -> x.cls() == 0 && x.id() == 53, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(850, r.u32());
            ceraAfter = 850;
            int kal = slotOf(gs, 0, KALEIDO);
            c.send(67, new FakeClient.Payload().u8(0).u8(1).u8(0).u8(0).u32(100034).u32(0).u32(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 67, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(11, r.u8());
            step("BUY_CERASHOP_ITEM(100018, 150 点券) → 0:14 + 1:67 + 0:53 余额 850；点券不足 → {0,11}");

            c.send(84, new FakeClient.Payload().u16(coatSlotBag).u32(COAT).u16(kal).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 84, null, 10_000).reader();
            assertEquals(0, r.u8(), "上衣已穿在身上，背包槽为空应失败");
            lib(gs, "gm", "giveItem", charA, Map.of("itemId", COAT, "count", 1, "grade", 0));
            c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int coat2 = slotOf(gs, 0, COAT);
            c.send(84, new FakeClient.Payload().u16(coat2).u32(COAT).u16(kal).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 84, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(kal, r.u16());
            assertEquals(0, r.u32());
            assertEquals(2, r.u16());
            step("MOD_ITEM_ATTR(万花筒) → 1:84 操作 2（品级重置）");

            // ---------- GM 邮件 ----------
            eval(gs, "require('mail').sendGmMail(s.ch.id, {itemId: 1031, count: 3, gold: 500, title: '测试邮件'}); 'ok'");
            c.send(99, new byte[0]);
            f = c.until(x -> x.cls() == 0 && x.id() == 97, null, 10_000);
            r = f.reader();
            int att = r.u8();
            assertEquals(1, att, "邮箱应显示 GM 邮件附件");
            assertEquals(1, r.u8());
            long mailId = r.u32();
            r.u32();
            assertEquals("GM", r.lenStr(FakeClient.GBK));
            assertEquals(500, r.u32());
            assertEquals(1031, r.u32());
            r = c.until(x -> x.cls() == 1 && x.id() == 99, null, 10_000).reader();
            assertEquals(1, r.u8());
            long goldPreMail = gold(gs);
            c.send(98, new FakeClient.Payload().u32(mailId).build());
            skipped.clear();
            r = c.until(x -> x.cls() == 1 && x.id() == 98, skipped, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(mailId, r.u32());
            assertTrue(skipped.stream().anyMatch(x -> x.cls() == 0 && x.id() == 14));
            assertEquals(goldPreMail + 500, gold(gs));
            assertEquals(3, ((Number) item(gs, 0, slotOf(gs, 0, 1031)).get("count")).intValue());
            assertEquals(1, jdbc.queryForObject("SELECT claimed FROM mails WHERE id = ?", Integer.class, mailId));
            c.send(98, new FakeClient.Payload().u32(mailId).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 98, null, 10_000).reader();
            assertEquals(0, r.u8(), "重复领取失败");
            step("GM 邮件（自动领取关闭）→ MAILBOX_OPEN 0:97 显示附件 → EXTRACT 1:98 领取 SP 书×3 + 金币 500；重复领取 {0,17}");

            // ---------- 玩家邮件 甲 → 乙 ----------
            c.send(97, new FakeClient.Payload().lenStr(nameB, FakeClient.GBK).u32(100).u8(0).u16(0).u32(0).u32(0)
                    .lenStr("你好", FakeClient.GBK).u32(0).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 97, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM mails WHERE character_id = ? AND gold = 100 AND sender_id = ?", Integer.class, charB, charA));
            step("MAILBOX_SEND 甲→乙 金币 100 → 1:97 {1}");

            // ---------- 物品锁 ----------
            lockedSlot = 9;
            c.send(286, new FakeClient.Payload().u8(0).u16(lockedSlot).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 286, null, 10_000).reader();
            assertEquals(1, r.u8());
            assertEquals(0, r.u8());
            assertEquals(lockedSlot, r.u16());
            r = c.until(x -> x.cls() == 0 && x.id() == 270, null, 10_000).reader();
            assertEquals(1, r.u16());
            c.send(24, new FakeClient.Payload().u8(0).u16(lockedSlot).u16(1).u32(lockedSlot + 1).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 24, null, 10_000).reader();
            assertEquals(0, r.u8(), "锁定物品不能出售");
            up = upgradeRaw(c, lockedSlot, WEAPON_LV3, matSlot);
            assertEquals(199, up[0], "锁定物品强化 → 199");
            c.send(287, new FakeClient.Payload().u8(0).u16(lockedSlot).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 287, null, 10_000).reader();
            assertEquals(1, r.u8());
            r.skip(3);
            assertEquals(0, r.u32());
            r = c.until(x -> x.cls() == 0 && x.id() == 270, null, 10_000).reader();
            assertEquals(0, r.u16());
            c.send(286, new FakeClient.Payload().u8(0).u16(lockedSlot).build());
            assertEquals(1, c.until(x -> x.cls() == 1 && x.id() == 286, null, 10_000).reader().u8());
            step("物品锁：286 上锁 → 0:270 1 条；出售/强化被拒（199）；287 解锁 → 0:270 0 条；再次上锁");

            goldAfter = gold(gs);
            step("断线前金币 " + goldAfter);
        }

        // ---------- 断线后落库 ----------
        waitOffline(charA);
        assertEquals(goldAfter, jdbc.queryForObject("SELECT gold FROM characters WHERE id = ?", Long.class, charA));
        assertEquals(COAT, jdbc.queryForObject("SELECT item_id FROM character_items WHERE character_id = ? AND space = 3 AND slot = 11", Integer.class, charA));
        assertEquals(28, jdbc.queryForObject("SELECT durability FROM character_items WHERE character_id = ? AND space = 3 AND slot = 11", Integer.class, charA));
        assertEquals(cargoPotionCount, jdbc.queryForObject("SELECT count FROM character_items WHERE character_id = ? AND space = 1 AND slot = 0 AND item_id = ?", Integer.class, charA, POTION));
        assertEquals(1, jdbc.queryForObject("SELECT locked FROM character_items WHERE character_id = ? AND space = 0 AND slot = ?", Integer.class, charA, lockedSlot));
        assertEquals(1, jdbc.queryForObject("SELECT upgrade FROM character_items WHERE character_id = ? AND space = 0 AND slot = ?", Integer.class, charA, lockedSlot));
        assertEquals(ceraAfter, jdbc.queryForObject("SELECT cera FROM accounts WHERE id = ?", Long.class, accountId));
        String vault = jdbc.queryForObject("SELECT v FROM account_kv WHERE account_id = ? AND k = 'vault'", String.class, accountId);
        assertTrue(vault.contains("\"itemId\":" + CUBE), "账号金库落库：" + vault);
        step("断线后数据库：金币、穿戴上衣耐久 28、仓库药剂×2、锁定+1 武器、点券 850、账号金库 " + vault + " 均已落库");

        // ---------- 重新登录角色甲 ----------
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass);
            List<FakeClient.Frame> seq = select(c, indexOf(c, nameA));
            FakeClient.Frame inv = seq.stream().filter(x -> x.cls() == 0 && x.id() == 13).findFirst().orElseThrow();
            FakeClient.Reader r = inv.reader();
            r.u8();
            int n = r.u16();
            long gold0 = -1;
            boolean hasLocked = false;
            for (int i = 0; i < n; i++) {
                int slot = r.u16();
                long item = r.u32();
                long cnt = r.u32();
                int upg = r.u8();
                r.skip(10);
                if (slot == 0) gold0 = cnt;
                if (slot == lockedSlot && item == WEAPON_LV3 && upg == 1) hasLocked = true;
            }
            assertEquals(goldAfter, gold0);
            assertTrue(hasLocked);
            FakeClient.Frame locks = seq.stream().filter(x -> x.cls() == 0 && x.id() == 270).findFirst().orElseThrow();
            assertEquals(1, locks.reader().u16());
            FakeClient.Frame stats = seq.stream().filter(x -> x.cls() == 0 && x.id() == 2 && !x.zlib()).findFirst().orElseThrow();
            assertEquals(List.of(COAT), wornOf(stats));
            step("重新登录甲：0:13 金币 " + gold0 + "、+1 武器在 " + lockedSlot + "；0:270 锁 1 条；0:2 穿戴上衣");
        }
        waitOffline(charA);

        // ---------- 角色乙：金库跨角色 + 收邮件 ----------
        long goldB;
        try (FakeClient c = FakeClient.channel(CHANNEL_PORT)) {
            c.expect(0, 1);
            login(c, user, pass);
            select(c, indexOf(c, nameB));
            GameSession gs = sessions.byCharacter(charB);
            assertNotNull(gs);
            c.send(19, move(12, 0, CUBE, 1, 0, 80, 0));
            FakeClient.Reader r = c.until(x -> x.cls() == 1 && x.id() == 19, null, 10_000).reader();
            assertEquals(1, r.u8(), "乙从账号金库取出");
            assertEquals(CUBE, item(gs, 0, 80).get("itemId"));
            step("角色乙 MOVE_ITEMSPACE 金库(12)0→背包80 → 1:19，取到无色小晶块（跨角色共享）");

            c.send(99, new byte[0]);
            r = c.until(x -> x.cls() == 0 && x.id() == 97, null, 10_000).reader();
            assertEquals(1, r.u8());
            r.u8();
            long mid = r.u32();
            r.u32();
            assertEquals(nameA, r.lenStr(FakeClient.GBK));
            assertEquals(100, r.u32());
            c.until(x -> x.cls() == 1 && x.id() == 99, null, 10_000);
            long before = gold(gs);
            c.send(98, new FakeClient.Payload().u32(mid).build());
            assertEquals(1, c.until(x -> x.cls() == 1 && x.id() == 98, null, 10_000).reader().u8());
            assertEquals(before + 100, gold(gs));
            step("角色乙 MAILBOX_OPEN 看到甲的邮件 → 领取金币 100");

            // ---------- 边界：背包满、时限物品、金币上限 ----------
            eval(gs, "s.ch.gold = 100000; for (let i = 3; i <= 40; i++) if (!s.ch.items.has(0, i)) s.ch.items.put([0, i], {itemId: " + COAT + ", count: 1, durability: 28, grade: 4}); 'ok'");
            c.send(21, new FakeClient.Payload().u32(COAT).u32(1).u32(15).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 21, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(3, r.u8(), "背包满购买 → {0,3}");
            eval(gs, "require('mail').sendGmMail(s.ch.id, {itemId: " + WEAPON + ", count: 1, title: '满包'}); 'ok'");
            long fullMail = jdbc.queryForObject("SELECT MAX(id) FROM mails WHERE character_id = ?", Long.class, charB);
            c.send(98, new FakeClient.Payload().u32(fullMail).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 98, null, 10_000).reader();
            assertEquals(0, r.u8());
            assertEquals(4, r.u8(), "背包满领取 → {0,4}");
            assertEquals(0, jdbc.queryForObject("SELECT claimed FROM mails WHERE id = ?", Integer.class, fullMail), "背包满时邮件保留");
            eval(gs, "for (let i = 3; i <= 40; i++) s.ch.items.remove(0, i); 'ok'");
            step("背包满：购买 {0,3}，领取装备邮件 {0,4} 且邮件保留未领");

            eval(gs, "s.ch.items.put([0, 45], {itemId: " + POTION + ", count: 7, expireAt: server.unix - 10}); 'ok'");
            c.send(20, new FakeClient.Payload().u8(0).build());
            c.until(x -> x.cls() == 1 && x.id() == 20, null, 10_000);
            FakeClient.Reader full = c.until(x -> x.cls() == 0 && x.id() == 13, null, 10_000).reader();
            full.u8();
            int rows = full.u16();
            for (int i = 0; i < rows; i++) {
                full.u16();
                assertTrue(full.u32() != POTION, "到期的时限物品不应下发");
                full.skip(15);
            }
            assertNull(item(gs, 0, 45), "到期物品已删除");
            step("时限物品 expireAt 已过 → 整理时删除，0:13 不含");

            lib(gs, "gm", "giveItem", charB, Map.of("itemId", POTION, "count", 1));
            c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
            int ps = slotOf(gs, 0, POTION);
            eval(gs, "s.ch.gold = 2147483640; 'ok'");
            c.send(24, new FakeClient.Payload().u8(0).u16(ps).u16(1).u32(ps + 1).build());
            r = c.until(x -> x.cls() == 1 && x.id() == 24, null, 10_000).reader();
            assertEquals(1, r.u8());
            long capped = r.u32();
            assertTrue(capped <= 2147483647L && capped >= 2147483640L, "金币不超过 int32 上限：" + capped);
            goldB = gold(gs);
            step("金币上限：2147483640 出售后 " + capped + "（≤ 2147483647）");
        }
        waitOffline(charB);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM character_items WHERE character_id = ? AND space = 0 AND item_id = ?", Integer.class, charB, CUBE), "乙背包有晶块（整理后已压缩到 73）");
        assertEquals(goldB, jdbc.queryForObject("SELECT gold FROM characters WHERE id = ?", Long.class, charB));
        String vault2 = jdbc.queryForObject("SELECT v FROM account_kv WHERE account_id = ? AND k = 'vault'", String.class, accountId);
        assertFalse(vault2.contains("\"itemId\":" + CUBE), "取出后金库为空：" + vault2);
        step("断线后：乙背包有晶块、乙金币与内存一致、金库已清空；测试结束删除账号");
    }

    // ------------------------------------------------------------------ 工具

    private byte[] move(int src, int srcSlot, int srcItem, int count, int dst, int dstSlot, int dstItem) {
        return new FakeClient.Payload().u8(src).u16(srcSlot).u32(srcItem).u32(count).u8(dst).u16(dstSlot).u32(dstItem).u32(0).build();
    }

    /** 强化并返回 {结果, 强化后, 破碎产物数}，同时消费随后的 0:14。 */
    private int[] upgrade(FakeClient c, int slot, int item, int matSlot) throws Exception {
        c.send(83, new FakeClient.Payload().u8(0).u16(slot).u32(item).u16(matSlot).build());
        FakeClient.Reader r = c.until(x -> x.cls() == 1 && x.id() == 83, null, 10_000).reader();
        assertEquals(1, r.u8(), "强化应成功受理");
        r.u8();
        assertEquals(matSlot, r.u16());
        r.u32();
        r.u8();
        r.u8();
        int result = r.u8();
        int after = r.u8();
        assertEquals(slot, r.u16());
        int yields = result == 3 ? r.u8() : 0;
        c.until(x -> x.cls() == 0 && x.id() == 14, null, 10_000);
        return new int[]{result, after, yields};
    }

    /** 期望失败的强化，返回 {错误码}。 */
    private int[] upgradeRaw(FakeClient c, int slot, int item, int matSlot) throws Exception {
        c.send(83, new FakeClient.Payload().u8(0).u16(slot).u32(item).u16(matSlot).build());
        FakeClient.Reader r = c.until(x -> x.cls() == 1 && x.id() == 83, null, 10_000).reader();
        assertEquals(0, r.u8());
        return new int[]{r.u8()};
    }

    /** 0:2 mode 1 的穿戴物品编号列表。 */
    private List<Integer> wornOf(FakeClient.Frame f) {
        FakeClient.Reader r = f.reader();
        assertEquals(1, r.u8());
        r.u16();
        r.u16();
        r.u32();
        int len = (int) r.u32();
        r.skip(len);
        int n = r.u8();
        List<Integer> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            r.u8();
            out.add((int) r.u32());
            r.skip(18); // 23 字节记录：u8 槽 + u32 物品 + u32 数量 + u8 强化 + u16 耐久 + u32 -1 + u32 0 + u8 0 + u16 0
        }
        return out;
    }

    private Object lib(GameSession gs, String lib, String fn, Object... args) throws Exception {
        return runtime.callLibrary(gs, lib, fn, args).get(10, TimeUnit.SECONDS);
    }

    private String eval(GameSession gs, String code) throws Exception {
        String r = runtime.evalSnippet(code, gs.id()).get(10, TimeUnit.SECONDS);
        assertFalse(r.startsWith("错误"), r);
        return r;
    }

    private static final String[] ITEM_KEYS = {"itemId", "count", "upgrade", "durability", "locked", "grade"};

    /** 在线读取一格物品（字段值为 Integer），没有返回 null。 */
    private Map<String, Object> item(GameSession gs, int space, int slot) throws Exception {
        String r = eval(gs, "const r = s.ch.items.get(" + space + "," + slot + "); r ? [r.itemId, r.count, r.upgrade, r.durability, r.locked, r.grade].join(',') : 'null'").trim();
        if ("null".equals(r)) return null;
        String[] v = r.split(",");
        Map<String, Object> m = new HashMap<>();
        for (int i = 0; i < ITEM_KEYS.length; i++) m.put(ITEM_KEYS[i], Integer.parseInt(v[i].trim()));
        return m;
    }

    private int slotOf(GameSession gs, int space, int itemId) throws Exception {
        String r = eval(gs, "String((s.ch.items.where(" + space + ").find(x => x.itemId === " + itemId + ") || {slot: -1}).slot)");
        int slot = Integer.parseInt(r.trim());
        assertTrue(slot >= 0, "找不到物品 " + itemId);
        return slot;
    }

    private int slotOfUpgrade(GameSession gs, int itemId, int upgrade) throws Exception {
        String r = eval(gs, "String((s.ch.items.where(0).find(x => x.itemId === " + itemId + " && x.upgrade === " + upgrade + ") || {slot: -1}).slot)");
        int slot = Integer.parseInt(r.trim());
        assertTrue(slot >= 0, "找不到 +" + upgrade + " 的 " + itemId);
        return slot;
    }

    private long gold(GameSession gs) throws Exception {
        return Long.parseLong(eval(gs, "String(s.ch.gold)").trim());
    }

    private static void assertNull(Object o) {
        assertTrue(o == null, "应为空：" + o);
    }

    private static void assertNull(Object o, String msg) {
        assertTrue(o == null, msg + "：" + o);
    }

    private void login(FakeClient c, String user, String pass) throws Exception {
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr(pass, StandardCharsets.US_ASCII).build());
        FakeClient.Reader r = c.expect(1, 1).reader();
        assertEquals(1, r.u8());
    }

    /** 角色在选角列表中的下标（与 charlist.ordered 相同的排序：display_order, slot, id）。 */
    private int indexOf(FakeClient c, String name) {
        List<String> names = jdbc.queryForList("SELECT name FROM characters WHERE account_id = ? AND deleted = 0 ORDER BY display_order, slot, id", String.class, accountId);
        int i = names.indexOf(name);
        assertTrue(i >= 0, "列表中没有角色 " + name);
        return i;
    }

    /** 选角并收完整个进游戏序列（到 0:252 为止），返回收到的帧。 */
    private List<FakeClient.Frame> select(FakeClient c, int index) throws Exception {
        c.send(4, new FakeClient.Payload().u8(index).build());
        List<FakeClient.Frame> seq = new ArrayList<>();
        FakeClient.Frame f = c.until(x -> x.cls() == 1 && x.id() == 4, seq, 10_000);
        assertEquals(1, f.reader().u8());
        seq.add(f);
        c.until(x -> x.cls() == 0 && x.id() == 252, seq, 10_000);
        seq.addAll(c.drain(300));
        return seq;
    }

    private void waitOffline(long charId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (sessions.byCharacter(charId) != null && System.currentTimeMillis() < deadline) Thread.sleep(50);
        assertTrue(sessions.byCharacter(charId) == null, "断线后会话应清理");
        Thread.sleep(300);
    }
}
