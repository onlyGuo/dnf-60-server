package com.dnfcn.server.pvf;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.script.ScriptHostAccess;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Value;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** 以与 ScriptRuntime 相同的宿主访问策略在 GraalJS 中调用各目录，验证 JS 侧可用性（null 参数、数组参数、字段读写）。 */
class PvfCatalogsJsTest {

    static Context ctx;

    @BeforeAll
    static void setUp() throws Exception {
        Path root = Path.of(System.getProperty("user.dir"));
        Path game = root.resolve("game-files/client");
        assumeTrue(Files.exists(game.resolve("Script.pvf")));
        DnfProperties props = new DnfProperties();
        props.getPaths().setGameRoot(game.toString());
        props.getPaths().setData(root.resolve("data").toString());
        PvfService pvf = new PvfService(props);
        pvf.open();
        PvfCatalogs catalogs = new PvfCatalogs(pvf, props);
        catalogs.init();
        ctx = Context.newBuilder("js")
                .allowHostAccess(ScriptHostAccess.build())
                .allowHostClassLookup(c -> false)
                .allowExperimentalOptions(true)
                .option("js.foreign-object-prototype", "true")
                .option("engine.WarnInterpreterOnly", "false")
                .build();
        Value b = ctx.getBindings("js");
        catalogs.all().forEach(b::putMember);
    }

    @AfterAll
    static void tearDown() {
        if (ctx != null) ctx.close();
    }

    private Value js(String code) {
        return ctx.eval("js", code);
    }

    @Test
    void items() {
        assertTrue(js("items.get(10000).name.length > 0").asBoolean());
        assertEquals(11, js("items.get(10000).wearSlot").asInt());
        assertEquals(5, js("items.search(null, 'weapon', null, null, -1, 0, 5).length").asInt());
        assertTrue(js("items.search('', 'all', 1, 10, null, 0, 3).map(i => i.id).length === 3").asBoolean());
        assertTrue(js("items.get(10000).usableJobs.includes('all')").asBoolean());
        assertTrue(js("items.get(10000).sellPrice() > 0").asBoolean());
        assertTrue(js("items.get(999999999) === null").asBoolean());
    }

    @Test
    void jobsAndQuests() {
        assertEquals(1800, js("jobs.stats(0, 0, 1).hpMax10").asInt());
        assertEquals(2, js("jobs.assignLearnSlot(0, 5, [0, 1])").asInt());
        assertTrue(js("jobs.defaultSkills(0, 0).some(s => s.skillId === 169)").asBoolean());
        assertTrue(js("quests.available(0, 0, 1, [], []).length > 0").asBoolean());
        assertTrue(js("quests.available(0, 0, 1, [1016], [1]).every(q => q.id !== 1016)").asBoolean());
        assertEquals(64, js("quests.clearedBuckets(quests.mappedQuests().slice(0, 2))[0].mask.length").asInt());
    }

    @Test
    void dungeonInstanceMutable() {
        js("var inst = dungeons.buildInstance(1, 0); var r = inst.bossRoom(); r.visited = true; inst.killCount = 3;"
                + "var m = r.aliveMonsters[0]; r.killMonster(m.objId);");
        assertTrue(js("r.visited && inst.killCount === 3").asBoolean());
        assertTrue(js("r.killedMonsters.length === 1").asBoolean());
        assertTrue(js("monsters.rollDrops(1, 5, 3, 0).every(d => d.itemId >= 0)").asBoolean());
        assertEquals(234, js("towns.gateArea(1).y").asInt());
        assertTrue(js("rules.disjointAlwaysJackpot === true && rules.staminaRecover(50, 1000, 1120).stamina === 70").asBoolean());
    }
}
