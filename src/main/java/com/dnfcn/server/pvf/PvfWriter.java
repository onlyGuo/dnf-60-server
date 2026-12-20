package com.dnfcn.server.pvf;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.function.Consumer;

/**
 * PVF 回写：基于当前归档 + 变更集（路径 → 新明文字节，null 表示删除）写出新的 Script.pvf。
 * <ul>
 *   <li>目录项按原顺序保留（文件号、原始路径字节不变），新增文件追加在末尾，文件号 = 现有最大值 + 1 起递增。</li>
 *   <li>文件体按原偏移顺序依次排列（每个补齐到 4 字节）；未修改的文件直接拷贝磁盘上的密文（连续区间合并拷贝），
 *       修改/新增的文件重新计算文件校验并加密。</li>
 *   <li>不做任何修改时输出与原文件逐字节相同（原文件布局本身是紧凑连续的前提下）。</li>
 *   <li>流式写出：只在内存中保留目录与被修改文件的内容，85MB 级别的 PVF 也只需很少内存。</li>
 * </ul>
 * 写完后用 {@link PvfArchive} 重新打开输出文件，校验目录 CRC、全部变更文件内容与文件校验，并抽样比对未修改文件。
 */
public final class PvfWriter {

    private static final int COPY_BUF = 1 << 20;

    /** 写出结果。 */
    public record Result(Path file, long size, int entries, int modified, int added, int deleted, int verified) {}

    private PvfWriter() {}

    /** 一个待写出的目录项。 */
    private static final class Item {
        final int number;
        final byte[] rawPath;
        final String path;
        final PvfArchive.Entry source; // 未修改时的原条目（拷贝密文）
        final byte[] content;          // 修改/新增时的新明文
        final long srcOrder;           // 体区排序键：原偏移；新增文件排在最后
        int length;
        int key;
        int offset;

        Item(int number, byte[] rawPath, String path, PvfArchive.Entry source, byte[] content, long srcOrder) {
            this.number = number;
            this.rawPath = rawPath;
            this.path = path;
            this.source = source;
            this.content = content;
            this.srcOrder = srcOrder;
        }

        int padded() { return (length + 3) & ~3; }
    }

    /**
     * 写出新 PVF。
     *
     * @param src     当前归档
     * @param changes 规范化路径（{@link PvfArchive#normalize}）→ 新明文，值为 null 表示删除
     * @param out     输出文件（会被覆盖）
     * @param progress 进度日志回调，可为 null
     */
    public static Result write(PvfArchive src, Map<String, byte[]> changes, Path out, Consumer<String> progress) throws IOException {
        if (src.isLegacyXor()) throw new IOException("当前 PVF 使用旧的异或变体加密，不支持回写");
        Consumer<String> log = progress == null ? s -> { } : progress;
        Map<String, byte[]> ch = new LinkedHashMap<>();
        for (Map.Entry<String, byte[]> e : changes.entrySet()) ch.put(PvfArchive.normalize(e.getKey()), e.getValue());

        // ---------- 1. 目录项 ----------
        List<PvfArchive.Entry> srcEntries = src.entries();
        List<Item> items = new ArrayList<>(srcEntries.size() + 16);
        int maxNumber = -1;
        int modified = 0, deleted = 0, added = 0;
        Map<String, Boolean> seen = new HashMap<>();
        for (PvfArchive.Entry e : srcEntries) {
            maxNumber = Math.max(maxNumber, e.number());
            String np = PvfArchive.normalize(e.path());
            // 同名重复项：变更只作用于 find() 命中的那一项（最后一项）
            boolean target = src.find(np) == e;
            if (target && ch.containsKey(np)) {
                seen.put(np, true);
                byte[] c = ch.get(np);
                if (c == null) {
                    deleted++;
                    continue;
                }
                modified++;
                items.add(new Item(e.number(), e.rawPath(), e.path(), null, c, Integer.toUnsignedLong(e.offset())));
            } else {
                items.add(new Item(e.number(), e.rawPath(), e.path(), e, null, Integer.toUnsignedLong(e.offset())));
            }
        }
        long order = order0();
        for (Map.Entry<String, byte[]> e : ch.entrySet()) {
            if (seen.containsKey(e.getKey())) continue;
            if (e.getValue() == null) continue; // 删除不存在的文件：忽略
            byte[] raw = encodePath(e.getKey());
            items.add(new Item(++maxNumber, raw, e.getKey(), null, e.getValue(), order++));
            added++;
        }
        if (items.isEmpty()) throw new IOException("PVF 不能没有任何文件");

        // ---------- 2. 体区布局 ----------
        // 非空文件按原偏移顺序紧凑排列；长度为 0 的文件不占空间，其偏移按「原偏移 → 新偏移」映射保留
        // （真实 PVF 中空文件与相邻文件共用偏移），这样无修改时目录与原文件逐字节一致。
        for (Item it : items) {
            if (it.source != null) {
                it.length = it.source.length();
                it.key = it.source.key();
            } else {
                it.length = it.content.length;
                it.key = PvfArchive.fileChecksum(it.content, it.number);
            }
        }
        List<Item> layout = new ArrayList<>(items.size());
        for (Item it : items) if (it.length > 0) layout.add(it);
        layout.sort(Comparator.comparingLong(i -> i.srcOrder)); // 稳定排序：同偏移保持目录顺序
        java.util.TreeMap<Long, Long> remap = new java.util.TreeMap<>();
        long cursor = 0;
        for (Item it : layout) {
            if (cursor > 0xFFFFFFFFL) throw new IOException("PVF 体区超过 4GB");
            it.offset = (int) cursor;
            if (it.srcOrder < order0()) remap.putIfAbsent(it.srcOrder, cursor);
            cursor += it.padded();
        }
        long bodyEnd = cursor;
        long oldBodyEnd = src.fileSize() - src.bodyBase();
        for (Item it : items) {
            if (it.length > 0) continue;
            long o = it.srcOrder;
            long mapped;
            if (o >= order0()) {
                mapped = bodyEnd;
            } else if (remap.containsKey(o)) {
                mapped = remap.get(o);
            } else if (o >= oldBodyEnd) {
                mapped = bodyEnd + (o - oldBodyEnd);
            } else {
                Map.Entry<Long, Long> fl = remap.floorEntry(o);
                mapped = fl == null ? 0 : Math.min(bodyEnd, fl.getValue() + (o - fl.getKey()));
            }
            it.offset = (int) mapped;
        }

        // ---------- 3. 目录明文 ----------
        int treeLen = 0;
        for (Item it : items) treeLen += 20 + it.rawPath.length;
        treeLen = (treeLen + 3) & ~3;
        byte[] tree = new byte[treeLen];
        ByteBuffer tb = ByteBuffer.wrap(tree).order(ByteOrder.LITTLE_ENDIAN);
        for (Item it : items) {
            tb.putInt(it.number).putInt(it.rawPath.length).put(it.rawPath).putInt(it.length).putInt(it.key).putInt(it.offset);
        }
        int fileCount = items.size();
        int treeKey = PvfArchive.crc32(tree, 0, tree.length, fileCount);
        PvfArchive.encrypt(tree, tree.length, treeKey);
        log.accept("目录：" + fileCount + " 项（修改 " + modified + "，新增 " + added + "，删除 " + deleted + "），体区 " + cursor + " 字节");

        // ---------- 4. 写出 ----------
        byte[] guid = src.guid();
        try (OutputStream os = new BufferedOutputStream(Files.newOutputStream(out,
                StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE), COPY_BUF)) {
            ByteBuffer h = ByteBuffer.allocate(4 + guid.length + 16).order(ByteOrder.LITTLE_ENDIAN);
            h.putInt(guid.length).put(guid).putInt(src.version()).putInt(treeLen).putInt(treeKey).putInt(fileCount);
            os.write(h.array());
            os.write(tree);
            byte[] buf = new byte[COPY_BUF];
            int i = 0;
            int done = 0;
            while (i < layout.size()) {
                Item it = layout.get(i);
                if (it.source == null) {
                    byte[] p = Arrays.copyOf(it.content, it.padded());
                    PvfArchive.encrypt(p, p.length, it.key);
                    os.write(p);
                    i++;
                } else {
                    // 合并磁盘上连续的未修改文件，一次性区间拷贝
                    long start = src.bodyBase() + Integer.toUnsignedLong(it.source.offset());
                    long end = start + it.source.paddedLength();
                    int j = i + 1;
                    while (j < layout.size()) {
                        Item nx = layout.get(j);
                        if (nx.source == null) break;
                        long ns = src.bodyBase() + Integer.toUnsignedLong(nx.source.offset());
                        if (ns != end) break;
                        end = ns + nx.source.paddedLength();
                        j++;
                    }
                    if (end > src.fileSize()) throw new IOException("源 PVF 文件体越界: " + it.path);
                    copyRange(src, start, end - start, os, buf);
                    i = j;
                }
                if (++done % 20000 == 0) log.accept("已写出 " + i + "/" + layout.size() + " 个文件");
            }
        }

        // ---------- 5. 校验 ----------
        int verified = verify(src, ch, out, log);
        long size = Files.size(out);
        log.accept("新 PVF 写出并校验完成：" + size + " 字节，校验 " + verified + " 个文件");
        return new Result(out, size, fileCount, modified, added, deleted, verified);
    }

    /**
     * 用 src 替换 target（同一目录内）。优先原子替换；Windows 上 target 仍被打开（旧归档在读）时会拒绝替换，
     * 此时先把 target 改名到旁边（允许，因为读取方以共享删除方式打开），再把 src 移入，最后删除旁边的旧文件
     * （删除同样被允许，句柄关闭后真正释放）。移入失败时把旧文件改名回来。
     */
    public static void replaceFile(Path src, Path target) throws IOException {
        try {
            Files.move(src, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
            return;
        } catch (java.nio.file.FileSystemException e) {
            if (!Files.exists(target)) throw e;
        }
        Path aside = target.resolveSibling(target.getFileName() + ".old-" + System.nanoTime() + ".tmp");
        Files.move(target, aside, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        try {
            Files.move(src, target, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            Files.move(aside, target, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
            throw e;
        }
        try {
            Files.delete(aside);
        } catch (IOException e) {
            aside.toFile().deleteOnExit();
        }
    }

    private static long order0() { return Long.MAX_VALUE / 2; }

    private static void copyRange(PvfArchive src, long pos, long len, OutputStream os, byte[] buf) throws IOException {
        long left = len;
        long p = pos;
        while (left > 0) {
            int n = (int) Math.min(buf.length, left);
            src.readAbsolute(p, buf, 0, n);
            os.write(buf, 0, n);
            p += n;
            left -= n;
        }
    }

    /** 路径按 CP949 编码，含无法表示的字符时报错。 */
    public static byte[] encodePath(String path) throws IOException {
        try {
            ByteBuffer bb = PvfArchive.CP949.newEncoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .encode(java.nio.CharBuffer.wrap(path));
            byte[] b = new byte[bb.remaining()];
            bb.get(b);
            return b;
        } catch (CharacterCodingException e) {
            throw new IOException("PVF 路径含 CP949 无法表示的字符: " + path);
        }
    }

    /**
     * 重新打开输出文件校验：目录 CRC（打开时检查，失败即为旧变体 → 视为错误）、每个变更文件的内容与文件校验、
     * 删除的文件已不存在、抽样（最多 300 个）未修改文件内容与原文件一致。
     */
    private static int verify(PvfArchive src, Map<String, byte[]> ch, Path out, Consumer<String> log) throws IOException {
        int n = 0;
        try (PvfArchive a = new PvfArchive(out)) {
            if (a.isLegacyXor()) throw new IOException("新 PVF 目录 CRC 校验失败");
            int expected = 0;
            for (PvfArchive.Entry e : src.entries()) {
                String np = PvfArchive.normalize(e.path());
                if (!(src.find(np) == e && ch.containsKey(np) && ch.get(np) == null)) expected++;
            }
            for (Map.Entry<String, byte[]> e : ch.entrySet()) {
                if (e.getValue() != null && !src.exists(e.getKey())) expected++;
            }
            if (a.size() != expected) throw new IOException("新 PVF 条目数不符：期望 " + expected + "，实际 " + a.size());
            for (Map.Entry<String, byte[]> e : ch.entrySet()) {
                PvfArchive.Entry ne = a.find(e.getKey());
                if (e.getValue() == null) {
                    if (ne != null) throw new IOException("已删除的文件仍存在: " + e.getKey());
                    continue;
                }
                if (ne == null) throw new IOException("新 PVF 缺少文件: " + e.getKey());
                byte[] got = a.read(ne);
                if (!Arrays.equals(got, e.getValue())) throw new IOException("新 PVF 文件内容不一致: " + e.getKey());
                if (PvfArchive.fileChecksum(got, ne.number()) != ne.key()) throw new IOException("新 PVF 文件校验不一致: " + e.getKey());
                n++;
            }
            List<PvfArchive.Entry> all = src.entries();
            Random rnd = new Random(all.size());
            int samples = Math.min(300, all.size());
            for (int k = 0; k < samples; k++) {
                PvfArchive.Entry e = k == 0 ? all.get(0) : k == 1 ? all.get(all.size() - 1) : all.get(rnd.nextInt(all.size()));
                String np = PvfArchive.normalize(e.path());
                if (ch.containsKey(np) || src.find(np) != e) continue;
                PvfArchive.Entry ne = a.find(np);
                if (ne == null) throw new IOException("新 PVF 丢失未修改的文件: " + np);
                if (ne.key() != e.key() || ne.number() != e.number() || !Arrays.equals(a.read(ne), src.read(e))) {
                    throw new IOException("新 PVF 中未修改的文件内容发生变化: " + np);
                }
                n++;
            }
        }
        log.accept("校验通过：变更与抽样文件共 " + n + " 个");
        return n;
    }
}
