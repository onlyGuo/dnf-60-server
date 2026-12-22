package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.version.ClientVersionService;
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
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 客户端版本管理：内置版本、新建版本（脚本副本 + 独立目录）、协议 / PVF / 文件按版本隔离、激活切换运行时、删除。
 * 临时游戏目录（复制真实 Script.pvf，绝不修改 game-files/client）。测试结束时恢复 ch5 为激活版本。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=57061",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=57161",
        "dnf.channel.list[0].name=版本测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
})
class ClientVersionIT {

    static final Path PROJECT = Path.of(System.getProperty("user.dir"));
    static final String CODE = "itv";
    static Path tmpRoot;

    @DynamicPropertySource
    static void dirs(DynamicPropertyRegistry reg) throws Exception {
        tmpRoot = Files.createTempDirectory("dnf-version-it");
        Path game = Files.createDirectories(tmpRoot.resolve("client"));
        Files.copy(PROJECT.resolve("game-files/client/Script.pvf"), game.resolve("Script.pvf"));
        Path ch12 = Files.createDirectories(tmpRoot.resolve("ch12"));
        Files.copy(PROJECT.resolve("game-files/client/Script.pvf"), ch12.resolve("Script.pvf"));
        Path data = Files.createDirectories(tmpRoot.resolve("data"));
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
    @Autowired ClientVersionService versions;
    @Autowired ScriptStore store;
    @Autowired PvfService pvf;
    @Autowired GameFileService files;

    ItSupport it;

    @BeforeEach
    void setUp() {
        it = new ItSupport(auth, webPort);
        pvf.setRetireDelayMs(0);
        versions.setNoticeDelayMs(0);
        cleanupVersion();
    }

    @AfterEach
    void tearDown() {
        if (!"ch12".equals(versions.activeCode()) && Files.isRegularFile(tmpRoot.resolve("ch12/Script.pvf"))) versions.activate("ch12", "it");
        cleanupVersion();
        jdbc.update("DELETE FROM accounts WHERE id = ?", it.adminId);
    }

    private void cleanupVersion() {
        if (versions.get(CODE) != null) versions.delete(CODE, "it");
        jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version IN ('ch5', ?)", CODE);
    }

    private static String q(String s) {
        return java.net.URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static Map<String, JsonNode> byCode(JsonNode list) {
        Map<String, JsonNode> m = new HashMap<>();
        for (JsonNode v : list.get("items")) m.put(v.get("code").asString(), v);
        return m;
    }

    private static boolean hasScript(JsonNode list, String name) {
        for (JsonNode s : list) if (name.equals(s.get("name").asString())) return true;
        return false;
    }

    @Test
    void versionsAreIsolatedAndActivatable() throws Exception {
        // ---------- 内置版本 ----------
        JsonNode list = it.ok("GET", "/api/admin/versions", null);
        assertEquals("ch12", list.get("active").asString());
        Map<String, JsonNode> vs = byCode(list);
        assertEquals("第五章：进化之光", vs.get("ch5").get("name").asString());
        assertEquals("第十二章：天界玫瑰", vs.get("ch12").get("name").asString());
        assertTrue(vs.get("ch5").get("builtin").asBoolean());
        assertTrue(vs.get("ch12").get("builtin").asBoolean());
        assertTrue(vs.get("ch12").get("active").asBoolean());
        assertTrue(vs.get("ch5").get("scripts").asInt() > 0, "ch5 应已导入内置脚本");
        assertTrue(vs.get("ch12").get("scripts").asInt() > 0, "ch12 应已导入内置脚本");
        assertEquals(tmpRoot.resolve("ch12").toAbsolutePath().normalize().toString(), vs.get("ch12").get("gameRoot").asString(),
                "ch12 默认目录 = game-root 同级目录/ch12");
        assertEquals(400, it.call("DELETE", "/api/admin/versions/ch5", null).status(), "内置版本不能删除");
        // 切回 ch5 再测后续隔离与切换（保持原有测试断言）
        Files.createDirectories(tmpRoot.resolve("ch12"));
        if (!Files.exists(tmpRoot.resolve("ch12/Script.pvf"))) Files.copy(tmpRoot.resolve("client/Script.pvf"), tmpRoot.resolve("ch12/Script.pvf"));
        it.ok("POST", "/api/admin/versions/ch5/activate", null);
        assertEquals("ch5", versions.activeCode());

        // ---------- 新建：复制 ch5 的脚本，独立目录 ----------
        int ch5Scripts = store.count("ch5");
        JsonNode created = it.ok("POST", "/api/admin/versions", Map.of("code", CODE, "name", "集成测试版本", "copyFrom", "ch5"));
        assertEquals(ch5Scripts, created.get("scripts").asInt(), "新版本应复制 ch5 的全部脚本");
        Path itvRoot = tmpRoot.resolve(CODE);
        assertTrue(Files.isDirectory(itvRoot), "新版本游戏目录应已创建");
        assertFalse(created.get("pvfExists").asBoolean());
        assertEquals(400, it.call("POST", "/api/admin/versions", Map.of("code", CODE, "name", "重复")).status());
        assertEquals(400, it.call("POST", "/api/admin/versions", Map.of("code", "Bad Code", "name", "x")).status());

        // ---------- 协议脚本隔离 ----------
        String lib = "itv_only_lib";
        it.ok("POST", "/api/admin/scripts?cv=" + CODE, Map.of("kind", "LIBRARY", "name", lib, "content", "exports.x = 1;"));
        assertTrue(hasScript(it.ok("GET", "/api/admin/scripts?cv=" + CODE, null), lib));
        assertFalse(hasScript(it.ok("GET", "/api/admin/scripts", null), lib), "激活版本（ch5）不应看到 itv 的脚本");
        assertFalse(hasScript(it.ok("GET", "/api/admin/scripts?cv=ch12", null), lib));
        assertEquals(400, it.call("GET", "/api/admin/scripts?cv=nope", null).status(), "不存在的版本");

        // ---------- 文件隔离 ----------
        it.upload("/api/admin/files/upload?cv=" + CODE, "files", "itv_marker.ini", "a=1".getBytes(StandardCharsets.UTF_8));
        assertTrue(Files.isRegularFile(itvRoot.resolve("itv_marker.ini")));
        assertFalse(Files.exists(tmpRoot.resolve("client/itv_marker.ini")));
        JsonNode st = it.ok("GET", "/api/admin/files/status?cv=" + CODE, null);
        assertEquals(CODE, st.get("clientVersion").asString());
        assertEquals(itvRoot.toAbsolutePath().normalize().toString(), st.get("root").asString());
        assertFalse(st.get("active").asBoolean());

        // ---------- 一次上传 150 个文件（300 个 multipart 字段，超过 Tomcat 默认的 10 个 part） ----------
        String boundary = "----many" + System.nanoTime();
        java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
        for (int i = 0; i < 150; i++) {
            body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"files\"; filename=\"f" + i + ".txt\"\r\nContent-Type: text/plain\r\n\r\nx" + i + "\r\n").getBytes(StandardCharsets.UTF_8));
            body.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"paths\"\r\n\r\nmany/sub/f" + i + ".txt\r\n").getBytes(StandardCharsets.UTF_8));
        }
        body.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        java.net.http.HttpResponse<byte[]> many = it.http.send(java.net.http.HttpRequest.newBuilder(
                        java.net.URI.create("http://127.0.0.1:" + webPort + "/api/admin/files/upload?cv=" + CODE))
                .header("Authorization", "Bearer " + it.token).header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(), java.net.http.HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, many.statusCode(), new String(many.body(), StandardCharsets.UTF_8));
        assertTrue(Files.isRegularFile(itvRoot.resolve("many/sub/f149.txt")));

        // ---------- 清空全部文件：激活版本拒绝；未激活版本要输入代号确认，目录保留、清单清空 ----------
        assertEquals(409, it.call("POST", "/api/admin/files/clear", Map.of("confirm", "ch5")).status(), "激活版本不能清空");
        assertEquals(400, it.call("POST", "/api/admin/files/clear?cv=" + CODE, Map.of("confirm", "wrong")).status(), "确认代号不符");
        assertTrue(Files.isRegularFile(itvRoot.resolve("many/sub/f0.txt")));
        JsonNode cleared = it.ok("POST", "/api/admin/files/clear?cv=" + CODE, Map.of("confirm", CODE));
        assertTrue(cleared.get("deleted").asInt() >= 151, "应删除 151 个以上文件，实际 " + cleared.get("deleted").asInt());
        assertTrue(Files.isDirectory(itvRoot), "游戏目录本身保留");
        try (Stream<Path> s = Files.list(itvRoot)) { assertEquals(0, s.count()); }
        assertEquals(0, it.ok("GET", "/api/admin/files/status?cv=" + CODE, null).get("fileCount").asInt());
        assertTrue(Files.isRegularFile(tmpRoot.resolve("client/Script.pvf")), "ch5 的文件不受影响");

        // ---------- PVF：没有 Script.pvf 时不可浏览、不可激活 ----------
        assertEquals(409, it.call("GET", "/api/admin/pvf/list?cv=" + CODE, null).status());
        assertEquals(409, it.call("POST", "/api/admin/versions/" + CODE + "/activate", null).status());
        assertEquals("ch5", versions.activeCode());

        // 放入 Script.pvf 后，未激活版本也能浏览和保存待应用变更，互不影响
        Files.copy(tmpRoot.resolve("client/Script.pvf"), itvRoot.resolve("Script.pvf"));
        JsonNode root = it.ok("GET", "/api/admin/pvf/list?cv=" + CODE, null);
        assertTrue(root.get("dirs").size() > 0);
        String path = "character/swordman/swordman.chr";
        String orig = it.ok("GET", "/api/admin/pvf/file?cv=" + CODE + "&path=" + q(path), null).get("content").asString();
        it.ok("PUT", "/api/admin/pvf/file?cv=" + CODE, Map.of("path", path, "content", orig + "\r\n// itv\r\n"));
        assertEquals(1, it.ok("GET", "/api/admin/pvf/pending?cv=" + CODE, null).get("count").asInt());
        assertEquals(0, it.ok("GET", "/api/admin/pvf/pending", null).get("count").asInt(), "ch5 不应看到 itv 的待应用变更");

        // ---------- 激活：运行时切换到 itv ----------
        Path ch5Pvf = pvf.pvfPath();
        JsonNode act = it.ok("POST", "/api/admin/versions/" + CODE + "/activate", null);
        assertEquals(CODE, act.get("active").asString());
        assertEquals(CODE, versions.activeCode());
        assertEquals(CODE, store.activeVersion());
        assertEquals(itvRoot.resolve("Script.pvf").toAbsolutePath().normalize(), pvf.pvfPath());
        assertTrue(pvf.isLoaded());
        assertEquals(itvRoot.toAbsolutePath().normalize(), files.root());
        assertNotNull(store.library(lib), "运行时应使用 itv 的脚本集");
        assertEquals(CODE, it.ok("GET", "/api/admin/versions", null).get("active").asString());
        // 不带版本参数 = 激活版本
        assertEquals(1, it.ok("GET", "/api/admin/pvf/pending", null).get("count").asInt());
        assertTrue(hasScript(it.ok("GET", "/api/admin/scripts", null), lib));
        assertEquals(409, it.call("PUT", "/api/admin/versions/" + CODE, Map.of("gameRoot", tmpRoot.resolve("other").toString())).status(),
                "激活版本不能修改目录");
        assertEquals(409, it.call("DELETE", "/api/admin/versions/" + CODE, null).status(), "激活版本不能删除");

        // ---------- 切回 ch5 ----------
        it.ok("POST", "/api/admin/versions/ch5/activate", null);
        assertEquals("ch5", store.activeVersion());
        assertEquals(ch5Pvf, pvf.pvfPath());
        assertEquals(null, store.library(lib));

        // ---------- 删除：脚本与待应用变更一并删除，目录保留 ----------
        it.ok("DELETE", "/api/admin/versions/" + CODE, null);
        assertEquals(null, versions.get(CODE));
        assertEquals(0, store.count(CODE));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM pvf_pending_edits WHERE client_version = ?", Integer.class, CODE));
        assertTrue(Files.isDirectory(itvRoot), "删除版本不删除磁盘目录");
    }
}
