package com.dnfcn.server.pvf;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.pvf.catalog.DropRoll;
import com.dnfcn.server.pvf.catalog.DungeonCatalog;
import com.dnfcn.server.pvf.catalog.DungeonDef;
import com.dnfcn.server.pvf.catalog.DungeonInstance;
import com.dnfcn.server.pvf.catalog.ItemCatalog;
import com.dnfcn.server.pvf.catalog.ItemDef;
import com.dnfcn.server.pvf.catalog.JobCatalog;
import com.dnfcn.server.pvf.catalog.JobStats;
import com.dnfcn.server.pvf.catalog.MonsterCatalog;
import com.dnfcn.server.pvf.catalog.QuestCatalog;
import com.dnfcn.server.pvf.catalog.QuestDef;
import com.dnfcn.server.pvf.catalog.RulesCatalog;
import com.dnfcn.server.pvf.catalog.SkillDef;
import com.dnfcn.server.pvf.catalog.SkillLevel;
import com.dnfcn.server.pvf.catalog.TownCatalog;
import com.dnfcn.server.pvf.catalog.UpgradeQuote;
import com.dnfcn.server.pvf.npk.NpkIconService;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * 直接打开真实 Script.pvf（game-files/client）验证各目录，不依赖 Spring 与数据库。
 * PVF 不存在时整个测试类跳过。
 */
class PvfCatalogsTest {

    static final Path ROOT = Path.of(System.getProperty("user.dir"));
    static final Path GAME = ROOT.resolve("game-files/client");
    static PvfService pvf;
    static PvfCatalogs catalogs;
    static long initMs;

    @BeforeAll
    static void open() throws Exception {
        assumeTrue(Files.exists(GAME.resolve("Script.pvf")), "缺少 game-files/client/Script.pvf");
        DnfProperties props = new DnfProperties();
        props.getPaths().setGameRoot(GAME.toString());
        props.getPaths().setData(ROOT.resolve("data").toString());
        long t = System.currentTimeMillis();
        pvf = new PvfService(props);
        pvf.open();
        catalogs = new PvfCatalogs(pvf, props);
        catalogs.init();
        initMs = System.currentTimeMillis() - t;
    }

    @Test
    void registeredCatalogs() {
        for (String n : List.of("items", "jobs", "quests", "dungeons", "monsters", "towns", "rules", "npcs", "etc")) {
            assertNotNull(catalogs.get(n), n);
        }
        assertTrue(initMs < 10_000, "打开 PVF + 注册目录应在 10 秒内: " + initMs);
    }

    @Test
    void items() {
        ItemCatalog items = catalogs.items();
        long t = System.currentTimeMillis();
        int size = items.size();
        long ms = System.currentTimeMillis() - t;
        System.out.println("物品数 " + size + "，首次构建 " + ms + "ms");
        assertTrue(size > 10000, "物品数 " + size);
        assertTrue(ms < 10_000, "物品构建用时 " + ms);

        ItemDef coat = items.get(10000);
        assertNotNull(coat);
        assertFalse(coat.name.isEmpty());
        assertEquals("equipment", coat.kind);
        assertEquals("[coat]", coat.equipType);
        assertEquals("armor", coat.category);
        assertEquals(11, coat.wearSlot);
        assertEquals(9, coat.slotStart);
        assertEquals(40, coat.slotEnd);
        assertEquals(28, coat.durability);
        assertEquals(400, coat.price);
        assertEquals(320, coat.value);
        assertEquals(1, coat.minLevel);
        assertEquals("Item/IconArmor.img", coat.iconImg);
        assertEquals(16, coat.iconFrame);
        assertTrue(coat.usableJobs.contains("all"));
        assertEquals(320L * items.sellRatePermille() / 1000, coat.sellPrice());
        assertTrue(coat.canDisjoint());
        assertTrue(coat.repairCost(10) >= 0);

        ItemDef potion = items.get(1016);
        assertNotNull(potion);
        assertEquals("stackable", potion.kind);
        assertEquals(41, potion.slotStart);
        assertEquals(72, potion.slotEnd);
        assertEquals(-1, potion.wearSlot);
        assertEquals(1000, potion.stackLimit);

        ItemDef cube = items.get(3037);
        assertNotNull(cube);
        assertEquals(73, cube.slotStart);
        assertEquals(104, cube.slotEnd);

        boolean quest = false, expert = false;
        for (ItemDef d : items.all()) {
            assertNotNull(d.name);
            if (d.isEquipment()) {
                assertEquals(9, d.slotStart);
                assertEquals(40, d.slotEnd);
            }
            if (d.isQuestItem) { quest = true; assertEquals(137, d.slotStart); assertEquals(168, d.slotEnd); }
            if ("expertMaterial".equals(d.category)) { expert = true; assertEquals(105, d.slotStart); assertEquals(136, d.slotEnd); }
        }
        assertTrue(quest, "应有任务物品");
        assertTrue(expert, "应有副职材料");

        List<ItemDef> hits = items.search("10000", null, null, null, null, 0, 20);
        assertTrue(hits.stream().anyMatch(d -> d.id == 10000));
        assertTrue(items.count(null, "weapon", -1, -1, -1) > 100);
        assertEquals(items.search(null, "armor", 10, 20, 0, 0, 1000).size(),
                Math.min(1000, items.count(null, "armor", 10, 20, 0)));
        assertNotNull(items.randomEquipment(1, 10, 0));
        assertFalse(items.categories().isEmpty());

        // 强化：武器 +0 → +1 有报价
        ItemDef weapon = null;
        for (ItemDef d : items.all()) if (d.wearSlot == 9 && d.grade > 0) { weapon = d; break; }
        assertNotNull(weapon);
        assertTrue(items.upgradeAvailable());
        UpgradeQuote q = weapon.upgradeRule(0);
        assertNotNull(q);
        assertTrue(q.gold > 0);
        assertEquals(3171, q.material);
        assertTrue(items.disjointAvailable());
        assertFalse(coat.rollDisjoint(false).isEmpty());
    }

    @Test
    void jobs() {
        JobCatalog jobs = catalogs.jobs();
        assertTrue(jobs.all().size() >= 5);
        assertEquals("swordman", jobs.get(0).tag);
        assertFalse(jobs.get(0).name.isEmpty());
        JobStats s = jobs.stats(0, 0, 1);
        assertEquals(180.0, s.hpMax, 1e-6);
        assertEquals(140.0, s.mpMax, 1e-6);
        assertEquals(1800, s.hpMax10);
        assertEquals(70, s.strength10);
        assertEquals(8500, s.moveSpeed10);
        assertEquals(680000, s.weight10);
        assertEquals(87, s.statBlob(100).length);
        JobStats s10 = jobs.stats(0, 0, 10);
        assertEquals(180 + 9 * 45.0, s10.hpMax, 1e-3);

        assertTrue(jobs.expTable().size() > 60);
        assertEquals(0, jobs.expForLevel(1));
        assertEquals(1000, jobs.expForLevel(2));
        assertEquals(2, jobs.levelForExp(1000));
        assertEquals(1, jobs.levelForExp(999));
        assertEquals(60, jobs.maxLevel());
        assertEquals(2, jobs.normalizeLevel(1, 1000));

        List<SkillLevel> def = jobs.defaultSkills(0, 0);
        List<Integer> ids = new ArrayList<>();
        for (SkillLevel l : def) ids.add(l.skillId);
        System.out.println("鬼剑士默认技能 " + def);
        assertTrue(ids.contains(169), "必须自带后跳 169");
        assertTrue(ids.contains(5));
        assertEquals(255, def.stream().filter(l -> l.skillId == 169).findFirst().orElseThrow().slot);
        assertFalse(jobs.growTypeSkills(0, 1).isEmpty());
        assertTrue(jobs.growTypeSkills(0, 0).isEmpty());

        SkillDef hard = jobs.skill(0, 5);
        assertNotNull(hard);
        assertTrue(hard.isActive);
        assertEquals(20, hard.maxLevelFor(1));
        assertEquals(25, hard.spCost(0));
        assertFalse(jobs.skills(0).isEmpty());
        SkillDef s34 = jobs.skill(0, 34);
        if (s34 != null) {
            assertTrue(s34.maxLevelFor(3) > 0);
            assertEquals(0, s34.maxLevelFor(1));
        }
        assertEquals(0, jobs.assignLearnSlot(0, 5, List.of()));
    }

    @Test
    void quests() {
        QuestCatalog quests = catalogs.quests();
        assertTrue(quests.size() > 1000, "任务数 " + quests.size());
        QuestDef q = quests.get(1016);
        assertNotNull(q);
        assertEquals(2, q.npcIndex);
        assertEquals("[meet npc]", q.questType);
        assertEquals(1, q.minLevel);
        assertEquals(99, q.maxLevel);
        assertFalse(q.rewardItems.isEmpty());
        assertEquals(1, quests.initialTrigger(q));
        assertEquals(0, quests.applyProgressFlag(1, 0));
        assertTrue(quests.mappingCount() > 1000);

        List<QuestDef> avail = quests.available(0, 0, 1, List.of(), List.of());
        assertFalse(avail.isEmpty());
        for (QuestDef a : avail) {
            assertFalse(a.isUnused);
            assertTrue(a.minLevel <= 1);
        }
        assertTrue(quests.expReward(q, 1) >= 0);
        List<Number> cleared = new ArrayList<>(quests.mappedQuests().subList(0, 3));
        assertFalse(quests.clearedBuckets(cleared).isEmpty());
        assertEquals(64, quests.clearedBuckets(cleared).get(0).mask.length);
    }

    @Test
    void dungeons() {
        DungeonCatalog d = catalogs.dungeons();
        DungeonDef lorien = d.get(1);
        assertNotNull(lorien);
        assertEquals(2, lorien.gridWidth);
        assertEquals(3, lorien.gridHeight);
        assertEquals(2, lorien.startPositions.size());
        assertTrue(lorien.hasBossRoom);
        assertEquals('J' - 'A', lorien.gateMask(0, 0));
        assertNotNull(d.map(1));
        long t = System.currentTimeMillis();
        DungeonInstance inst = d.buildInstance(1, 0);
        System.out.println("buildInstance(1) 首次 " + (System.currentTimeMillis() - t) + "ms，地图 " + d.allMaps().size());
        assertNotNull(inst);
        assertFalse(inst.rooms.isEmpty());
        assertNotNull(inst.startRoom());
        DungeonInstance.Room boss = inst.bossRoom();
        assertNotNull(boss);
        assertTrue(boss.bossAlive());
        DungeonInstance.Monster m = boss.aliveMonsters.get(0);
        assertTrue(m.objId >= 100);
        int before = boss.aliveCount();
        assertNotNull(boss.killMonster(m.objId));
        assertEquals(before - 1, boss.aliveCount());
        boss.destroyObject(5);
        assertTrue(boss.isObjectDestroyed(5));
        assertTrue(d.monsterExp(5, 0, 0, 1.0, 5) > 0);
        DungeonCatalog.ClearExp ce = d.clearExp(5, 0, 1.0, 85);
        assertTrue(ce.base > 0 && ce.rank > 0);
        assertNull(d.buildInstance(-12345, 0));
    }

    @Test
    void monsters() {
        MonsterCatalog m = catalogs.monsters();
        assertTrue(m.get(1).exists);
        assertEquals(1, m.get(1).minLevel);
        assertEquals(6, m.get(1).maxLevel);
        assertEquals(3, m.level(1, 3));
        int total = 0;
        for (int i = 0; i < 200; i++) {
            List<DropRoll> r = m.rollDrops(1, 5, 3, 0);
            total += r.size();
        }
        assertTrue(total > 0, "Boss 掉落应有结果");
        assertEquals(100, m.goldCardCost(1));
        assertNotNull(m.rollClearCard(5, 0, true));
    }

    @Test
    void towns() {
        TownCatalog t = catalogs.towns();
        TownCatalog.GatePos g = t.gateArea(1);
        assertEquals(1, g.area);
        assertEquals(474, g.x);
        assertEquals(234, g.y);
        assertEquals(2, t.normalizeVillage(7));
        assertEquals(1, t.normalizeVillage(99));
        assertNotNull(t.get(1));
        assertFalse(t.get(1).areas.isEmpty());
        assertFalse(t.staminaRecoveryCosts().isEmpty());
        TownCatalog.Point p = t.safeReturn(1, 2, 0, 0);
        assertNotNull(p);
    }

    @Test
    void rules() {
        RulesCatalog r = catalogs.rules();
        assertEquals(55, r.spForLevel(2));
        assertEquals(85, r.spForLevel(11));
        long th = catalogs.jobs().expForLevel(2);
        assertEquals(55, r.spGainForExpDelta(0, th));
        assertEquals(27, r.spGainForExpDelta(0, th / 2));
        assertEquals(0, r.spGainForExpDelta(100, 50));
        assertTrue(r.disjointAlwaysJackpot);
        RulesCatalog.StaminaResult s = r.staminaRecover(50, 1000, 1000 + 120);
        assertEquals(70, s.stamina);
        assertEquals(1120, s.ts);
        assertEquals(100, r.staminaRecover(95, 1000, 1000 + 60).stamina);
        assertEquals(1.12, r.expPenalty(10, 12), 1e-9);
        assertFalse(r.dailyItems().isEmpty());
        assertFalse(r.openSchedules().isEmpty());
        assertFalse(r.pvpChannels().isEmpty());
    }

    @Test
    void npcsAndEtc() {
        assertTrue(catalogs.npcs().get(3).shopId > 0);
        assertNotNull(catalogs.npcs().shopOfNpc(3));
        assertFalse(catalogs.npcs().shopOfNpc(3).items.isEmpty());
        assertTrue(catalogs.etc().tutorialDungeonId() > 0);
    }

    @Test
    void npkIcon() {
        NpkIconService npk = new NpkIconService(GAME.resolve("ImagePacks2"));
        long t = System.currentTimeMillis();
        byte[] png = npk.png("Item/IconArmor.img", 16);
        System.out.println("NPK 索引 " + npk.indexedCount() + " 个 img，首个图标 " + (System.currentTimeMillis() - t) + "ms");
        assertNotNull(png, "应能解出 IconArmor.img#16");
        assertTrue(png.length > 8 && (png[0] & 0xFF) == 0x89 && png[1] == 'P' && png[2] == 'N' && png[3] == 'G');
        ItemDef potion = catalogs.items().get(1016);
        assertNotNull(npk.png(potion.iconImg, potion.iconFrame));
        assertNull(npk.png("Item/NoSuchFile.img", 0));
    }
}
