package com.dnfcn.server.pvf;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * PVF 回写往返测试：真实 Script.pvf 复制到临时目录后操作（绝不修改 game-files/client 下的文件）。
 */
class PvfWriterTest {

    static final Path SRC = Path.of(System.getProperty("user.dir"), "game-files/client/Script.pvf");
    static Path dir;
    static Path copy;

    @BeforeAll
    static void setup() throws Exception {
        assumeTrue(Files.exists(SRC), "缺少 game-files/client/Script.pvf");
        dir = Files.createTempDirectory("pvf-writer-test");
        copy = dir.resolve("Script.pvf");
        Files.copy(SRC, copy, StandardCopyOption.REPLACE_EXISTING);
    }

    @AfterAll
    static void cleanup() {
        if (dir == null) return;
        try (Stream<Path> s = Files.walk(dir)) {
            s.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (Exception ignored) {
            // 尽力清理
        }
    }

    @Test
    void headerAndChecksums() throws Exception {
        try (PvfArchive a = new PvfArchive(copy)) {
            assertFalse(a.isLegacyXor(), "真实 PVF 应为标准加密");
            assertEquals(a.fileCount(), a.size());
            // 全部文件：文件校验 = CRC32(磁盘上补齐到 4 字节的解密数据, 文件号)。
            // 注意原文件的补齐字节不一定是 0（是打包时残留的数据），CRC 覆盖的是磁盘上的实际字节。
            for (PvfArchive.Entry e : a.entries()) {
                byte[] raw = a.readRaw(e);
                PvfArchive.decrypt(raw, raw.length, e.key());
                assertEquals(e.key(), PvfArchive.crc32(raw, 0, raw.length, e.number()), e.path());
            }
        }
    }

    @Test
    void rewriteWithoutChangesIsByteIdentical() throws Exception {
        Path out = dir.resolve("same.pvf");
        try (PvfArchive a = new PvfArchive(copy)) {
            long t = System.currentTimeMillis();
            PvfWriter.Result r = PvfWriter.write(a, Map.of(), out, System.out::println);
            System.out.println("无修改重写用时 " + (System.currentTimeMillis() - t) + "ms，" + r);
        }
        assertEquals(Files.size(copy), Files.size(out));
        assertEquals(-1L, Files.mismatch(copy, out), "无修改重写应与原文件逐字节相同");
    }

    @Test
    void modifyAddDelete() throws Exception {
        Path out = dir.resolve("edit.pvf");
        String modPath, delPath;
        byte[] oldMod;
        int oldNumber, maxNumber;
        try (PvfArchive a = new PvfArchive(copy)) {
            modPath = PvfArchive.normalize(a.find("character/swordman/swordman.chr") != null ? "character/swordman/swordman.chr" : a.entries().get(10).path());
            oldMod = a.read(modPath);
            oldNumber = a.find(modPath).number();
            delPath = PvfArchive.normalize(a.entries().get(a.size() - 1).path());
            maxNumber = a.entries().stream().mapToInt(PvfArchive.Entry::number).max().orElse(0);
            String txt = new String(oldMod, PvfArchive.CP949) + "\r\n// roundtrip 테스트\r\n";
            Map<String, byte[]> ch = new LinkedHashMap<>();
            ch.put(modPath, txt.getBytes(PvfArchive.CP949));
            ch.put("test/new_file.txt", "新文件".getBytes(PvfArchive.GBK));
            ch.put(delPath, null);
            PvfWriter.Result r = PvfWriter.write(a, ch, out, System.out::println);
            assertEquals(1, r.modified());
            assertEquals(1, r.added());
            assertEquals(1, r.deleted());
        }
        try (PvfArchive o = new PvfArchive(copy); PvfArchive n = new PvfArchive(out)) {
            assertFalse(n.isLegacyXor());
            assertEquals(o.size(), n.size());
            String got = new String(n.read(modPath), PvfArchive.CP949);
            assertTrue(got.endsWith("// roundtrip 테스트\r\n"), "修改后的文本应能读回");
            assertEquals(oldNumber, n.find(modPath).number(), "修改的文件保留原文件号");
            assertArrayEquals("新文件".getBytes(PvfArchive.GBK), n.read("test/new_file.txt"));
            assertEquals(maxNumber + 1, n.find("test/new_file.txt").number(), "新增文件号 = 最大值 + 1");
            assertNull(n.find(delPath));
            assertNotNull(o.find(delPath));
            // 其余文件内容与 key 不变
            int checked = 0;
            for (PvfArchive.Entry e : o.entries()) {
                String p = PvfArchive.normalize(e.path());
                if (p.equals(modPath) || p.equals(delPath)) continue;
                PvfArchive.Entry ne = n.find(p);
                assertNotNull(ne, p);
                assertEquals(e.key(), ne.key(), p);
                assertEquals(e.number(), ne.number(), p);
                if (checked++ % 7 == 0) assertTrue(Arrays.equals(o.read(e), n.read(ne)), p);
            }
        }
    }

    @Test
    void replaceWhileOpen() throws Exception {
        // 旧归档仍打开时原子替换同名文件（Windows 共享删除），旧归档继续可读
        Path target = dir.resolve("live.pvf");
        Files.copy(copy, target, StandardCopyOption.REPLACE_EXISTING);
        Path tmp = dir.resolve("live.pvf.tmp");
        try (PvfArchive old = new PvfArchive(target)) {
            String p = PvfArchive.normalize(old.entries().get(5).path());
            byte[] before = old.read(p);
            PvfWriter.write(old, Map.of(p, "changed".getBytes()), tmp, null);
            PvfWriter.replaceFile(tmp, target);
            assertArrayEquals(before, old.read(p), "旧归档在替换后仍读到旧内容");
            try (PvfArchive nw = new PvfArchive(target)) {
                assertArrayEquals("changed".getBytes(), nw.read(p));
            }
        }
    }

    @Test
    void interruptDoesNotCloseArchive() throws Exception {
        try (PvfArchive a = new PvfArchive(copy)) {
            PvfArchive.Entry e = a.entries().get(3);
            Thread.currentThread().interrupt();
            byte[] b1 = a.read(e);
            assertTrue(Thread.interrupted(), "中断标记应被保留");
            assertArrayEquals(b1, a.read(e));
        }
    }
}
