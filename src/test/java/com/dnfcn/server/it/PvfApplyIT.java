package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.pvf.edit.PvfApplyService;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.GameFileService;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * PVF 编辑 → 保存（未应用）→ 一键应用闭环：临时游戏目录（复制真实 Script.pvf，绝不修改 game-files/client）+ 测试频道 57111。
 * 覆盖：待应用变更的保存/撤销/差异/编码校验、应用时断线落库、重新加载（Java 与 JS 都读到新内容）、清单版本变化、
 * 失败回滚、从备份恢复、冲突检测。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=57011",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=57111",
        "dnf.channel.list[0].name=PVF测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class PvfApplyIT {

    static final int CHANNEL = 57111;
    static final Path PROJECT = Path.of(System.getProperty("user.dir"));
    static Path tmpRoot;

    @DynamicPropertySource
    static void dirs(DynamicPropertyRegistry reg) throws Exception {
        tmpRoot = Files.createTempDirectory("dnf-pvf-apply-it");
        Path game = Files.createDirectories(tmpRoot.resolve("game"));
        Files.copy(PROJECT.resolve("game-files/client/Script.pvf"), game.resolve("Script.pvf"));
        Path data = Files.createDirectories(tmpRoot.resolve("data"));
        try (Stream<Path> s = Files.walk(PROJECT.resolve("data"))) {
            for (Path p : s.toList()) {
                Path rel = PROJECT.resolve("data").relativize(p);
                if (rel.toString().startsWith("patch") || rel.toString().startsWith("pvf-backups")) continue;
                Path t = data.resolve(rel.toString());
                if (Files.isDirectory(p)) Files.createDirectories(t);
                else Files.copy(p, t, StandardCopyOption.REPLACE_EXISTING);
            }
        }
        reg.add("dnf.paths.game-root", game::toString);
        reg.add("dnf.paths.data", data::toString);
    }

    @AfterAll
    static void removeTmp() {
        if (tmpRoot == null) return;
        try (Stream<Path> s = Files.walk(tmpRoot)) {
            s.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (Exception ignored) {
            // 尽力清理
        }
    }

    @Value("${local.server.port}") int webPort;
    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired PvfService pvf;
    @Autowired PvfApplyService apply;
    @Autowired GameFileService files;
    @Autowired SessionManager sessions;
    @Autowired ScriptRuntime runtime;
    @Autowired ScriptStore store;
    @Autowired NettyServers netty;

    ItSupport it;
    final List<Long> accounts = new ArrayList<>();

    @BeforeEach
    void setUp() throws Exception {
        it = new ItSupport(auth, webPort);
        accounts.add(it.adminId);
        pvf.setRetireDelayMs(0);
        apply.setNoticeDelayMs(300);
        apply.setFaultInjector(null);
        jdbc.update("DELETE FROM pvf_pending_edits");
        long deadline = System.currentTimeMillis() + 60_000;
        while ((files.isScanning() || files.lastScanAt() == 0) && System.currentTimeMillis() < deadline) Thread.sleep(100);
    }

    @AfterEach
    void cleanup() {
        apply.setFaultInjector(null);
        jdbc.update("DELETE FROM pvf_pending_edits");
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
    }

    private JsonNode waitTask(String id) throws Exception {
        long deadline = System.currentTimeMillis() + 180_000;
        while (System.currentTimeMillis() < deadline) {
            JsonNode s = it.ok("GET", "/api/admin/pvf/apply/status?id=" + id, null);
            JsonNode t = s.get("task");
            if (!"running".equals(t.get("status").asString())) return t;
            Thread.sleep(200);
        }
        throw new AssertionError("任务超时");
    }

    private static String q(String s) {
        return java.net.URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    @Test
    void editApplyRollbackRestore() throws Exception {
        Path game = tmpRoot.resolve("game");
        byte[] original = Files.readAllBytes(game.resolve("Script.pvf"));
        String origManifest = files.manifestVersion();
        assertNotNull(files.entry("Script.pvf"), "临时游戏目录的 Script.pvf 应已进入清单");

        // ---------- 选定测试文件 ----------
        String txtPath = "character/swordman/swordman.chr";
        assertTrue(pvf.exists(txtPath));
        String chnPath = null;
        for (PvfArchive.Entry e : pvf.archive().entries()) {
            String p = PvfArchive.normalize(e.path());
            if (p.contains(".chn.") && e.length() > 0 && e.length() < 200_000) { chnPath = p; break; }
        }
        assertNotNull(chnPath, "PVF 中应有 *.chn.* 文件");
        String delPath = "passiveobject/character/gunner/animation/g1/sdfsdfsdf";
        assertTrue(pvf.exists(delPath));
        String newPath = "test/apply_it.txt";
        String txtOrig = pvf.text(txtPath);

        // ---------- 读取（CP949 / GBK 自动选择）----------
        JsonNode f = it.ok("GET", "/api/admin/pvf/file?path=" + q(txtPath), null);
        assertEquals("CP949", f.get("charset").asString());
        assertEquals(txtOrig, f.get("content").asString());
        assertFalse(f.get("hasPending").asBoolean());
        f = it.ok("GET", "/api/admin/pvf/file?path=" + q(chnPath), null);
        assertEquals("GBK", f.get("charset").asString());
        String chnOrig = f.get("content").asString();

        // ---------- 保存为待应用变更 ----------
        String txtNew = txtOrig + "\r\n// apply-it 테스트\r\n";
        JsonNode sv = it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtNew, "note", "第一次"));
        assertFalse(sv.get("unchanged").asBoolean());
        // 多次保存覆盖
        txtNew = txtOrig + "\r\n// apply-it 테스트 2\r\n";
        it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtNew, "note", "第二次"));
        String chnNew = chnOrig + "\r\napply_it_key>集成测试中文";
        it.ok("PUT", "/api/admin/pvf/file", Map.of("path", chnPath, "content", chnNew));
        ItSupport.Resp up = it.upload("/api/admin/pvf/file/upload", "file", "apply_it.txt", "新增文件 apply-it".getBytes(StandardCharsets.UTF_8),
                "path", newPath, "note", "上传");
        assertEquals(200, up.status(), up.text());
        it.ok("DELETE", "/api/admin/pvf/file?path=" + q(delPath), null);

        // 与原文件相同 → 自动撤销该路径的变更；浏览器丢掉 \r 时按原文件还原 CRLF
        sv = it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtOrig));
        assertTrue(sv.get("unchanged").asBoolean());
        assertEquals(3, sv.get("pendingCount").asInt());
        if (txtOrig.contains("\r\n")) {
            sv = it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtOrig.replace("\r\n", "\n")));
            assertTrue(sv.get("unchanged").asBoolean(), "LF 内容应还原为原文件的 CRLF");
        }
        it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtNew));
        // CP949 无法表示的字符 → 400
        ItSupport.Resp bad = it.call("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtOrig + "测试"));
        assertEquals(400, bad.status());
        assertTrue(bad.json().get("error").asString().contains("CP949"), bad.text());
        // 二进制扩展名不允许文本编辑
        bad = it.call("PUT", "/api/admin/pvf/file", Map.of("path", "test/x.img", "content", "abc"));
        assertEquals(400, bad.status());

        // 列表 / 待应用版本 / 差异
        JsonNode pend = it.ok("GET", "/api/admin/pvf/pending", null);
        assertEquals(4, pend.get("count").asInt(), pend.toString());
        f = it.ok("GET", "/api/admin/pvf/file?path=" + q(txtPath) + "&pending=true", null);
        assertEquals("pending", f.get("source").asString());
        assertEquals(txtNew, f.get("content").asString());
        f = it.ok("GET", "/api/admin/pvf/file?path=" + q(txtPath), null);
        assertEquals(txtOrig, f.get("content").asString(), "未应用前 PVF 不变");
        assertTrue(f.get("hasPending").asBoolean());
        f = it.ok("GET", "/api/admin/pvf/file?path=" + q(delPath) + "&pending=true", null);
        assertTrue(f.get("deleted").asBoolean());
        JsonNode diff = it.ok("GET", "/api/admin/pvf/pending/diff?path=" + q(txtPath), null);
        assertTrue(diff.get("unified").asString().contains("+// apply-it 테스트 2"), diff.get("unified").asString());
        assertEquals("modify", diff.get("kind").asString());
        diff = it.ok("GET", "/api/admin/pvf/pending/diff?path=" + q(chnPath), null);
        assertTrue(diff.get("unified").asString().contains("+apply_it_key>集成测试中文"));
        JsonNode list = it.ok("GET", "/api/admin/pvf/list?dir=test", null);
        assertTrue(list.get("files").toString().contains("apply_it.txt"), list.toString());

        // 撤销单个再重新保存
        it.ok("DELETE", "/api/admin/pvf/pending?path=" + q(chnPath), null);
        assertEquals(3, it.ok("GET", "/api/admin/pvf/pending", null).get("count").asInt());
        it.ok("PUT", "/api/admin/pvf/file", Map.of("path", chnPath, "content", chnNew));
        assertTrue(Files.mismatch(game.resolve("Script.pvf"), PROJECT.resolve("game-files/client/Script.pvf")) == -1, "保存不改动 PVF");

        // ---------- 在线玩家 ----------
        ItSupport.Player p = ItSupport.enter(auth, accounts, CHANNEL, "itpvf_");
        GameSession gs = sessions.byCharacter(p.charId());
        assertNotNull(gs);
        gs.lane().submit(() -> { gs.character().row().set("gold", 777777L); return null; }).get();
        long gen = store.generation();

        // ---------- 一键应用 ----------
        JsonNode start = it.ok("POST", "/api/admin/pvf/apply", Map.of());
        String taskId = start.get("taskId").asString();
        JsonNode task = waitTask(taskId);
        assertEquals("success", task.get("status").asString(), task.toString());
        assertEquals(1, task.get("result").get("kicked").asInt(), task.toString());
        assertTrue(ItSupport.waitClosed(p.c(), 5000), "应用时在线玩家应被断开");
        assertNull(sessions.byCharacter(p.charId()));
        assertEquals(777777L, jdbc.queryForObject("SELECT gold FROM characters WHERE id = ?", Long.class, p.charId()), "断开前落库");
        assertFalse(netty.channelsPaused(), "应用结束后频道恢复");

        assertEquals(txtNew, pvf.text(txtPath), "重新加载后读到新内容");
        assertEquals(chnNew, pvf.text(chnPath));
        assertArrayEquals("新增文件 apply-it".getBytes(StandardCharsets.UTF_8), pvf.read(newPath));
        assertFalse(pvf.exists(delPath));
        assertTrue(store.generation() > gen, "脚本代次应 +1");
        String js = runtime.evalSnippet("pvf.text('" + newPath + "') + '|' + pvf.exists('" + delPath + "')", null).get(10, TimeUnit.SECONDS);
        assertTrue(js.contains("apply-it") && js.contains("false"), js);
        String applied1Manifest = files.manifestVersion();
        assertNotEquals(origManifest, applied1Manifest, "清单版本应变化");
        assertEquals(GameFileService.sha256(game.resolve("Script.pvf")), files.entry("Script.pvf").sha256());
        assertEquals(0, it.ok("GET", "/api/admin/pvf/pending", null).get("count").asInt(), "已应用的变更应清空");
        JsonNode backups = it.ok("GET", "/api/admin/pvf/backups", null).get("items");
        assertEquals(1, backups.size());
        String origBackup = backups.get(0).get("name").asString();
        assertArrayEquals(original, Files.readAllBytes(tmpRoot.resolve("data/pvf-backups").resolve(origBackup)), "备份应为应用前的原文件");
        // 新文件可被独立打开并通过 CRC 校验
        try (PvfArchive a = new PvfArchive(game.resolve("Script.pvf"))) {
            assertFalse(a.isLegacyXor());
        }
        // 频道可以重新进入
        ItSupport.Player p2 = ItSupport.enter(auth, accounts, CHANNEL, "itpvf2_");
        p2.c().close();

        // ---------- 失败回滚 ----------
        byte[] afterApply1 = Files.readAllBytes(game.resolve("Script.pvf"));
        it.ok("PUT", "/api/admin/pvf/file", Map.of("path", txtPath, "content", txtOrig + "\r\n// rollback\r\n"));
        apply.setFaultInjector(step -> {
            if ("manifest".equals(step)) throw new IllegalStateException("模拟刷新清单失败");
        });
        task = waitTask(it.ok("POST", "/api/admin/pvf/apply", null).get("taskId").asString());
        assertEquals("failed", task.get("status").asString());
        assertTrue(task.get("rolledBack").asBoolean(), task.toString());
        assertTrue(task.get("error").asString().contains("模拟刷新清单失败"));
        apply.setFaultInjector(null);
        assertArrayEquals(afterApply1, Files.readAllBytes(game.resolve("Script.pvf")), "回滚后文件恢复为应用前");
        assertEquals(txtNew, pvf.text(txtPath), "回滚后内存中的 PVF 也恢复");
        assertEquals(applied1Manifest, files.manifestVersion(), "回滚后清单版本恢复");
        assertEquals(1, it.ok("GET", "/api/admin/pvf/pending", null).get("count").asInt(), "失败时待应用变更保留");
        assertFalse(netty.channelsPaused());

        // ---------- 从备份恢复到最初的 PVF ----------
        backups = it.ok("GET", "/api/admin/pvf/backups", null).get("items");
        assertTrue(backups.size() >= 2, backups.toString());
        task = waitTask(it.ok("POST", "/api/admin/pvf/backups/restore", Map.of("name", origBackup)).get("taskId").asString());
        assertEquals("success", task.get("status").asString(), task.toString());
        assertArrayEquals(original, Files.readAllBytes(game.resolve("Script.pvf")));
        assertEquals(txtOrig, pvf.text(txtPath));
        assertTrue(pvf.exists(delPath));
        assertFalse(pvf.exists(newPath));
        assertEquals(origManifest, files.manifestVersion(), "恢复原文件后清单版本回到最初");

        // ---------- 冲突检测：保存时的原文件已变化 ----------
        JsonNode pl = it.ok("GET", "/api/admin/pvf/pending", null);
        assertEquals(1, pl.get("conflicts").asInt(), pl.toString());
        task = waitTask(it.ok("POST", "/api/admin/pvf/apply", null).get("taskId").asString());
        assertEquals("failed", task.get("status").asString());
        assertFalse(task.get("rolledBack").asBoolean());
        assertTrue(task.get("error").asString().contains("已发生变化"), task.toString());
        assertArrayEquals(original, Files.readAllBytes(game.resolve("Script.pvf")), "冲突时不替换");

        // 没有变更时不能应用
        it.ok("DELETE", "/api/admin/pvf/pending?path=" + q(txtPath), null);
        assertEquals(400, it.call("POST", "/api/admin/pvf/apply", null).status());

        Integer audits = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action LIKE 'PVF%'", Integer.class, it.adminName);
        assertTrue(audits >= 10, "PVF 操作应写审计日志：" + audits);

    }
}
