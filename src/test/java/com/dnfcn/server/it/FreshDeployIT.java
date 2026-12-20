package com.dnfcn.server.it;

import com.dnfcn.server.update.ClientPatchService;
import com.dnfcn.server.update.GameFileService;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 全新部署：游戏目录是空的，只有仓库里的 client-patch/。启动后必须自动得到正确的补丁文件，
 * 并且 /api/patch/info 与 /download/patch-full.zip 分发出去的都是 manifest.json 记录的版本（修复版 DNF_test.exe）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=57031",
        "dnf.channel.list[0].id=31",
        "dnf.channel.list[0].port=57131",
        "dnf.channel.list[0].name=补丁测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.config-init=overwrite",
        "dnf.patch.sync=overwrite",
})
class FreshDeployIT {

    static final Path PROJECT = Path.of(System.getProperty("user.dir"));
    static final Path PATCH_DIR = PROJECT.resolve("client-patch");
    static final JsonMapper JSON = JsonMapper.builder().build();
    static Path tmpRoot;

    @DynamicPropertySource
    static void dirs(DynamicPropertyRegistry reg) throws Exception {
        tmpRoot = Files.createTempDirectory("dnf-fresh-deploy-it");
        Path game = Files.createDirectories(tmpRoot.resolve("game"));
        // 旧版补丁残留：废弃的 netfix.dll，以及被改坏的 DNF_test.exe
        Files.createDirectories(game.resolve("plugins"));
        Files.writeString(game.resolve("plugins/netfix.dll"), "old netfix");
        Files.writeString(game.resolve("DNF_test.exe"), "not the real exe");
        Path data = Files.createDirectories(tmpRoot.resolve("data"));
        reg.add("dnf.paths.game-root", game::toString);
        reg.add("dnf.paths.data", data::toString);
        reg.add("dnf.patch.dir", PATCH_DIR::toString);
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
    @Value("${dnf.paths.game-root}") String gameRoot;
    @Autowired ClientPatchService patch;
    @Autowired GameFileService files;

    final HttpClient http = HttpClient.newHttpClient();

    static String sha(byte[] b) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
    }

    Map<String, String> manifest() throws Exception {
        JsonNode root = JSON.readTree(Files.readString(PATCH_DIR.resolve("manifest.json")));
        Map<String, String> m = new HashMap<>();
        for (JsonNode f : root.path("files")) m.put(f.path("path").asString(), f.path("sha256").asString());
        return m;
    }

    byte[] get(String path) throws Exception {
        HttpResponse<byte[]> r = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + path)).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, r.statusCode(), path);
        return r.body();
    }

    @Test
    void emptyGameRootGetsCorrectPatch() throws Exception {
        long deadline = System.currentTimeMillis() + 60_000;
        while ((files.isScanning() || files.lastScanAt() == 0) && System.currentTimeMillis() < deadline) Thread.sleep(100);
        Map<String, String> mf = manifest();
        assertEquals(11, mf.size());
        Path root = Path.of(gameRoot);

        // 1) 游戏目录里的文件与清单一致，废弃文件被清理
        for (var e : mf.entrySet()) {
            Path f = root.resolve(e.getKey());
            assertTrue(Files.isRegularFile(f), "缺少 " + e.getKey());
            assertEquals(e.getValue(), sha(Files.readAllBytes(f)), e.getKey());
        }
        assertFalse(Files.exists(root.resolve("plugins/netfix.dll")), "netfix.dll 应被清理");
        assertTrue(patch.lastResult().problems().isEmpty(), patch.lastResult().problems().toString());

        // 2) 补丁清单接口
        JsonNode info = JSON.readTree(get("/api/patch/info"));
        Map<String, String> served = new HashMap<>();
        for (JsonNode f : info.path("files")) served.put(f.path("path").asString(), f.path("sha256").asString());
        assertEquals(mf, served, "/api/patch/info 的补丁文件应与 manifest.json 一致");

        // 3) 离线完整补丁包
        Map<String, String> inZip = new HashMap<>();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(get("/download/patch-full.zip")))) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                if (mf.containsKey(e.getName())) inZip.put(e.getName(), sha(z.readAllBytes()));
            }
        }
        assertEquals(mf, inZip, "patch-full.zip 里的补丁文件应与 manifest.json 一致");

        // 4) 再次同步：不改动文件；被改坏的文件会被修复
        ClientPatchService.Result again = patch.sync();
        assertTrue(again.copied().isEmpty(), again.copied().toString());
        Files.writeString(root.resolve("DNF_test.exe"), "tampered");
        ClientPatchService.Result fixed = patch.sync();
        assertEquals(java.util.List.of("DNF_test.exe"), fixed.copied());
        assertEquals(mf.get("DNF_test.exe"), sha(Files.readAllBytes(root.resolve("DNF_test.exe"))));
    }
}
