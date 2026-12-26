package com.dnfcn.server.update;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.log.LogHub;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.*;

/** 客户端补丁同步：逻辑测试 + 仓库内真实 client-patch/ 的完整性（防止旧版补丁被误提交）。 */
class ClientPatchServiceTest {

    private static final Path REPO_PATCH = Path.of(System.getProperty("user.dir"), "client-patch");
    private static final Path REPO_PATCH_CH12 = Path.of(System.getProperty("user.dir"), "client-patch-ch12");

    private static void writeManifest(Path dir, String... pathsAndContents) throws Exception {
        StringBuilder files = new StringBuilder();
        for (int i = 0; i < pathsAndContents.length; i += 2) {
            Path f = dir.resolve(pathsAndContents[i]);
            Files.createDirectories(f.getParent());
            byte[] b = pathsAndContents[i + 1].getBytes();
            Files.write(f, b);
            if (files.length() > 0) files.append(',');
            files.append("{\"path\":\"").append(pathsAndContents[i]).append("\",\"size\":").append(b.length)
                    .append(",\"sha256\":\"").append(GameFileService.sha256(f)).append("\"}");
        }
        Files.writeString(dir.resolve("manifest.json"), "{\"schema\":1,\"files\":[" + files + "],\"obsolete\":[\"plugins/old.dll\"]}");
    }

    private static ClientPatchService service(Path patch, Path root, Path data, String mode) {
        DnfProperties p = new DnfProperties();
        p.getPatch().setDir(patch.toString());
        p.getPatch().setSync(mode);
        p.getPaths().setGameRoot(root.toString());
        p.getPaths().setData(data.toString());
        return new ClientPatchService(p, new LogHub());
    }

    @Test
    void overwriteReplacesStaleFilesBacksUpAndRemovesObsolete(@TempDir Path tmp) throws Exception {
        Path patch = tmp.resolve("patch"), root = tmp.resolve("game"), data = tmp.resolve("data");
        writeManifest(patch, "DNF_test.exe", "FIXED-EXE", "plugins/core.dll", "CORE");
        Files.createDirectories(root.resolve("plugins"));
        Files.writeString(root.resolve("DNF_test.exe"), "OLD-EXE");               // 旧版补丁
        Files.writeString(root.resolve("plugins/core.dll"), "CORE");               // 已是最新
        Files.writeString(root.resolve("plugins/old.dll"), "obsolete");            // 废弃文件
        Files.writeString(root.resolve("Script.pvf"), "keep");                     // 非补丁文件不能动

        var r = service(patch, root, data, "overwrite").sync();
        assertTrue(r.problems().isEmpty(), r.problems().toString());
        assertEquals("FIXED-EXE", Files.readString(root.resolve("DNF_test.exe")));
        assertEquals(java.util.List.of("DNF_test.exe"), r.copied());
        assertEquals(java.util.List.of("plugins/old.dll"), r.removed());
        assertFalse(Files.exists(root.resolve("plugins/old.dll")));
        assertEquals("keep", Files.readString(root.resolve("Script.pvf")));
        try (var s = Files.walk(data.resolve("client-patch-backup"))) {
            assertTrue(s.anyMatch(x -> x.getFileName().toString().equals("DNF_test.exe") && uncheckedRead(x).equals("OLD-EXE")), "旧文件应备份");
        }
        // 再同步一次：没有任何变化
        r = service(patch, root, data, "overwrite").sync();
        assertFalse(r.changed(), r.toString());
    }

    private static String uncheckedRead(Path p) {
        try { return Files.readString(p); } catch (Exception e) { throw new RuntimeException(e); }
    }

    @Test
    void emptyGameDirectoryGetsAllPatchFiles(@TempDir Path tmp) throws Exception {
        Path patch = tmp.resolve("patch"), root = tmp.resolve("game");
        writeManifest(patch, "a.dll", "A", "plugins/b.dll", "B");
        var r = service(patch, root, tmp.resolve("data"), "overwrite").sync();
        assertEquals(2, r.copied().size());
        assertEquals("B", Files.readString(root.resolve("plugins/b.dll")));
    }

    @Test
    void missingModeKeepsExistingFiles(@TempDir Path tmp) throws Exception {
        Path patch = tmp.resolve("patch"), root = tmp.resolve("game");
        writeManifest(patch, "a.dll", "NEW", "b.dll", "B");
        Files.createDirectories(root);
        Files.writeString(root.resolve("a.dll"), "custom");
        var r = service(patch, root, tmp.resolve("data"), "missing").sync();
        assertEquals("custom", Files.readString(root.resolve("a.dll")));
        assertEquals(java.util.List.of("a.dll"), r.skipped());
        assertEquals("B", Files.readString(root.resolve("b.dll")));
    }

    @Test
    void offModeDoesNothing(@TempDir Path tmp) throws Exception {
        Path patch = tmp.resolve("patch"), root = tmp.resolve("game");
        writeManifest(patch, "a.dll", "A");
        service(patch, root, tmp.resolve("data"), "off").sync();
        assertFalse(Files.exists(root.resolve("a.dll")));
    }

    @Test
    void tamperedPatchFileIsRejected(@TempDir Path tmp) throws Exception {
        Path patch = tmp.resolve("patch"), root = tmp.resolve("game");
        writeManifest(patch, "a.dll", "A");
        Files.writeString(patch.resolve("a.dll"), "TAMPERED");   // 与 manifest 哈希不符
        var r = service(patch, root, tmp.resolve("data"), "overwrite").sync();
        assertFalse(r.problems().isEmpty());
        assertFalse(Files.exists(root.resolve("a.dll")));
    }

    // ---------------- 仓库里真实的补丁目录 ----------------

    @Test
    void repositoryPatchDirectoryIsConsistent() throws Exception {
        Path mf = REPO_PATCH.resolve("manifest.json");
        assertTrue(Files.isRegularFile(mf), "缺少 client-patch/manifest.json");
        JsonNode root = JsonMapper.builder().build().readTree(Files.readString(mf));
        assertTrue(root.path("files").size() >= 11, "补丁文件数量不对");
        for (JsonNode f : root.path("files")) {
            Path p = REPO_PATCH.resolve(f.path("path").asString());
            assertTrue(Files.isRegularFile(p), "缺少 " + p);
            assertEquals(f.path("size").asLong(), Files.size(p), p + " 大小与清单不符");
            assertEquals(f.path("sha256").asString(), GameFileService.sha256(p), p + " 哈希与清单不符，请运行 client-patch/make-manifest.ps1");
        }
        boolean hasNetfix = false;
        for (JsonNode f : root.path("files")) if (f.path("path").asString().contains("netfix")) hasNetfix = true;
        assertFalse(hasNetfix, "netfix.dll 已废弃，不应在补丁清单里");
    }

    @Test
    void repositoryCh12PatchDirectoryIsConsistent() throws Exception {
        Path mf = REPO_PATCH_CH12.resolve("manifest.json");
        assertTrue(Files.isRegularFile(mf), "缺少 client-patch-ch12/manifest.json");
        JsonNode root = JsonMapper.builder().build().readTree(Files.readString(mf));
        assertTrue(root.path("files").size() >= 9, "ch12 补丁文件数量不对");
        for (JsonNode f : root.path("files")) {
            Path p = REPO_PATCH_CH12.resolve(f.path("path").asString());
            assertTrue(Files.isRegularFile(p), "缺少 " + p);
            assertEquals(f.path("size").asLong(), Files.size(p), p + " 大小与清单不符");
            assertEquals(f.path("sha256").asString(), GameFileService.sha256(p), p + " 哈希与清单不符，请运行 client-patch-ch12/make-manifest.ps1");
        }
    }

    /** DNF_test.exe 必须去掉「强制 connect 到 127.0.0.1」的调试补丁，否则服务端不在本机时客户端连不上。 */
    @Test
    void clientExeNoLongerForcesLoopback() throws Exception {
        byte[] exe = Files.readAllBytes(REPO_PATCH.resolve("DNF_test.exe"));
        int off = 0x903F8E;
        for (int i = 0; i < 7; i++) assertEquals((byte) 0x90, exe[off + i], "偏移 0x" + Integer.toHexString(off + i) + " 应为 NOP");
        // 后面必须仍是 jmp [connect]（FF 25）
        assertEquals((byte) 0xFF, exe[off + 7]);
        assertEquals((byte) 0x25, exe[off + 8]);
        // 原来的强制改写指令不能再出现在该处
        byte[] force = {(byte) 0xC7, 0x40, 0x04, 0x7F, 0x00, 0x00, 0x01};
        for (int i = 0; i < 7; i++) if (exe[off + i] != force[i]) return;
        fail("DNF_test.exe 里仍有强制 127.0.0.1 的 mov 指令");
    }

    @SuppressWarnings("unused")
    private static String hex(byte[] b) { return HexFormat.of().formatHex(b); }
}