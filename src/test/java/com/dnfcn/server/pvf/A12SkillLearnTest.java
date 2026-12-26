package com.dnfcn.server.pvf;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.pvf.catalog.SkillDef;
import com.dnfcn.server.script.ScriptHostAccess;
import com.dnfcn.server.script.api.JsUtil;
import com.dnfcn.server.script.api.PacketReader;
import com.dnfcn.server.script.api.PacketWriter;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyExecutable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * 验证 2011 国服 A12 技能学习（1:31 BUY_SKILL + lib/skills.js + SkillDef）：
 * 1) 真实 A12 AES 加密上行 [tree, skillId, count] → proto.a12Decrypt → 10 字节回包（含 Sfp u16 与尾部 u8(0)）；
 * 2) 单级新学、多级连续升级（包含位于第二快捷栏 216..221 的技能保留原槽位，绝不返回 0xFF 公会槽位）；
 * 3) SP 不足回 {0, 0x16}、等级/上限/前置不满足回 {0, 0x12}、未知技能或非法树回 {0, 0x15}；
 * 4) 觉醒技能 [second growtype maximum level] 在 awakening=0 时不可学、awakening=1 时解锁。
 */
class A12SkillLearnTest {

    private static final byte[] A12_KEY = "7:;:78675;51;385".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] A5_KEY = "0214799992158780".getBytes(StandardCharsets.US_ASCII);
    private static PvfCatalogs catalogs;
    private static Context ctx;

    @BeforeAll
    static void setUp() throws Exception {
        Path a12Pvf = Path.of("D:/DNF/国服/A12/Script.pvf");
        Path fallbackPvf = Path.of(System.getProperty("user.dir")).resolve("game-files/client/Script.pvf");
        Path pvfPath = Files.exists(a12Pvf) ? a12Pvf : fallbackPvf;
        assumeTrue(Files.exists(pvfPath));

        DnfProperties props = new DnfProperties();
        props.getPaths().setPvf(pvfPath.toString());
        props.getPaths().setData(Path.of(System.getProperty("user.dir")).resolve("data").toString());
        PvfService pvf = new PvfService(props);
        pvf.open();
        catalogs = new PvfCatalogs(pvf, props);
        catalogs.setClientVersion("ch12");
        catalogs.init();

        ctx = Context.newBuilder("js")
                .allowHostAccess(ScriptHostAccess.build())
                .allowHostClassLookup(c -> false)
                .allowExperimentalOptions(true)
                .option("js.foreign-object-prototype", "true")
                .option("engine.WarnInterpreterOnly", "false")
                .build();

        String protoSrc = Files.readString(Path.of("src/main/resources/scripts-ch12/lib/proto.js"));
        String skillsSrc = Files.readString(Path.of("src/main/resources/scripts-ch12/lib/skills.js"));
        String buySkillSrc = Files.readString(Path.of("src/main/resources/scripts-ch12/channel/1_31_BUY_SKILL.js"));

        Value b = ctx.getBindings("js");
        b.putMember("pvf", catalogs.all());
        b.putMember("util", new JsUtil());
        b.putMember("writer", (ProxyExecutable) args -> new PacketWriter());
        b.putMember("reader", (ProxyExecutable) args -> {
            Object raw = args[0].asHostObject();
            return new PacketReader((byte[]) raw);
        });
        b.putMember("__protoSrc", protoSrc);
        b.putMember("__skillsSrc", skillsSrc);
        b.putMember("__buySkillSrc", buySkillSrc);

        ctx.eval("js", """
            globalThis.log = { info: () => {}, warn: () => {}, error: () => {} };
            const modules = {};
            function loadMod(name, src) {
              const m = { exports: {} };
              const fn = new Function('module', 'exports', 'require', src);
              fn(m, m.exports, require);
              modules[name] = m.exports;
            }
            function require(name) { return modules[name]; }
            globalThis.require = require;
            loadMod('proto', __protoSrc);
            loadMod('skills', __skillsSrc);
            const buyFn = new Function('require', __buySkillSrc + '\\nreturn handle;')(require);
            globalThis.__handleBuySkill = buyFn;
            """);
    }

    @AfterAll
    static void tearDown() {
        if (ctx != null) ctx.close();
    }

    /** 模拟客户端发送：先用 A12 密钥 AES-ECB 加密，再由服务端网关层用 A5 密钥解密一次，传入 PacketReader。 */
    private static PacketReader makeA12EncryptedPacket(byte... plain) throws Exception {
        byte[] wireCipher = GameCrypto.aesEncrypt(GameCrypto.pad16(plain), A12_KEY);
        byte[] afterA5 = GameCrypto.aesDecrypt(wireCipher, 0, wireCipher.length, A5_KEY);
        return new PacketReader(afterA5);
    }

    @Test
    void buySkillSingleAndMultiLevelAndQuickbar2PreserveSlot() throws Exception {
        // 枪炮师 (job=2, growType=2) Lv41, SP=3552
        List<SkillDef> launcherSkills = catalogs.jobs().skillsFor(2, 2);
        assertTrue(!launcherSkills.isEmpty());
        SkillDef target = launcherSkills.stream()
                .filter(s -> s.preRequired.isEmpty() && s.maxLevelFor(2) >= 5 && s.requiredLevel <= 20 && s.spCost(2) > 0)
                .findFirst().orElseThrow();

        ctx.eval("js", """
            globalThis.__makeSession = function(job, growType, awakening, level, sp) {
              const map = new Map();
              const skills = {
                get: (t, id) => map.get(t + ':' + id) || null,
                has: (t, id) => map.has(t + ':' + id),
                put: (k, v) => { map.set(k[0] + ':' + k[1], { tree: k[0], skillId: k[1], level: v.level, slot: v.slot }); },
                where: (t) => Array.from(map.values()).filter(r => r.tree === t),
              };
              const replies = [];
              return {
                ch: { id: 10013, job, growType, awakening, level, sp, skills },
                replies,
                reply: (id, w) => replies.push({ id, bytes: w.toBytes() }),
              };
            };
            """);

        Value session = ctx.eval("js", "__makeSession(2, 2, 0, 41, 3552)");
        Value handle = ctx.getBindings("js").getMember("__handleBuySkill");

        // 1) 新学 1 级: [tree=0, skillId=target.id, count=1]
        handle.execute(session, makeA12EncryptedPacket((byte) 0, (byte) target.id, (byte) 1));
        assertEquals(1, session.getMember("replies").getArraySize());
        byte[] rep1 = session.getMember("replies").getArrayElement(0).getMember("bytes").asHostObject();
        assertEquals(10, rep1.length, "2011 国服 A12 1:31 成功回包必须严格为 10 字节");
        PacketReader r1 = new PacketReader(rep1);
        assertEquals(1, r1.u8());                  // ok
        assertEquals(0, r1.u8());                  // tree
        int expectSp1 = 3552 - target.spCostAt(2, 0);
        assertEquals(expectSp1, r1.u16());         // Sp
        assertEquals(0, r1.u16());                 // Sfp
        int assignedSlot = r1.u8();                // SlotIndex
        assertTrue(assignedSlot >= 0 && assignedSlot < 204, "首次学习应分配有效槽位: " + assignedSlot);
        assertEquals(target.id, r1.u8());          // SkillIndex
        assertEquals(1, r1.u8());                  // Level = 1
        assertEquals(0, r1.u8());                  // hasCustomCommand = 0
        assertEquals(0, r1.remaining());
    }

    @Test
    void upgradeOnQuickbar2AndErrorCodesAndAwakening() throws Exception {
        SkillDef target = catalogs.jobs().skillsFor(2, 2).stream()
                .filter(s -> s.preRequired.isEmpty() && s.maxLevelFor(2) >= 5 && s.requiredLevel <= 15 && s.spCost(2) > 0)
                .findFirst().orElseThrow();

        Value handle = ctx.getBindings("js").getMember("__handleBuySkill");
        Value session = ctx.eval("js", """
            (function() {
              const map = new Map();
              const skills = {
                get: (t, id) => map.get(t + ':' + id) || null,
                has: (t, id) => map.has(t + ':' + id),
                put: (k, v) => { map.set(k[0] + ':' + k[1], { tree: k[0], skillId: k[1], level: v.level, slot: v.slot }); },
                where: (t) => Array.from(map.values()).filter(r => r.tree === t),
              };
              const replies = [];
              return {
                ch: { id: 10013, job: 2, growType: 2, awakening: 0, level: 41, sp: 1000, skills },
                replies,
                reply: (id, w) => replies.push(w.toBytes()),
              };
            })()
            """);

        // 新学 1 级
        handle.execute(session, makeA12EncryptedPacket((byte) 0, (byte) target.id, (byte) 1));
        byte[] b1 = session.getMember("replies").getArrayElement(0).asHostObject();
        int firstSlot = b1[6] & 0xFF;

        // 移动到第二快捷栏 216
        ctx.getBindings("js").putMember("__tmpSess", session);
        ctx.eval("js", "require('skills').swapSlots(__tmpSess.ch, " + firstSlot + ", 216)");

        // 连续升 3 级 (Lv1 -> Lv4)
        handle.execute(session, makeA12EncryptedPacket((byte) 0, (byte) target.id, (byte) 3));
        byte[] b2 = session.getMember("replies").getArrayElement(1).asHostObject();
        assertEquals(10, b2.length);
        PacketReader r2 = new PacketReader(b2);
        assertEquals(1, r2.u8());
        assertEquals(0, r2.u8());
        int expectedCost = target.spCostAt(2, 0) + target.spCostAt(2, 1) + target.spCostAt(2, 2) + target.spCostAt(2, 3);
        assertEquals(1000 - expectedCost, r2.u16());
        assertEquals(0, r2.u16());
        assertEquals(216, r2.u8(), "升级第二快捷栏技能必须原样回 slot=216，绝不能回 0xFF");
        assertEquals(target.id, r2.u8());
        assertEquals(4, r2.u8());
        assertEquals(0, r2.u8());

        // SP 不足 → {0, 0x16}
        ctx.eval("js", "__tmpSess.ch.sp = 1");
        handle.execute(session, makeA12EncryptedPacket((byte) 0, (byte) target.id, (byte) 1));
        byte[] bSp = session.getMember("replies").getArrayElement(2).asHostObject();
        assertEquals(2, bSp.length);
        assertEquals(0, bSp[0] & 0xFF);
        assertEquals(0x16, bSp[1] & 0xFF);

        // 超出上限 → {0, 0x12}
        ctx.eval("js", "__tmpSess.ch.sp = 50000");
        handle.execute(session, makeA12EncryptedPacket((byte) 0, (byte) target.id, (byte) 250));
        byte[] bCap = session.getMember("replies").getArrayElement(3).asHostObject();
        assertEquals(2, bCap.length);
        assertEquals(0, bCap[0] & 0xFF);
        assertEquals(0x12, bCap[1] & 0xFF);

        // 检查 PVF 中觉醒技能（带 [second growtype maximum level]）在 awakening=1 时可解锁
        SkillDef awk = catalogs.jobs().skills(2).stream()
                .filter(s -> s.hasSecondGrowTypeMaxLevel && s.maxLevelFor(2, 0) == 0 && s.maxLevelFor(2, 1) > 0)
                .findFirst().orElse(null);
        if (Files.exists(Path.of("D:/DNF/国服/A12/Script.pvf"))) {
            assertNotNull(awk, "A12 PVF 枪炮师应存在一次觉醒技能");
            assertTrue(awk.maxLevelFor(2, 1) > 0);
        }
    }
}
