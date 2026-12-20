package com.dnfcn.server.pvf;

import java.io.EOFException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.AsynchronousFileChannel;
import java.nio.charset.Charset;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;

/**
 * Script.pvf 归档读取器。
 * <p>
 * 标准布局（已用真实文件验证，详见 docs/PVF_EDITING.md）：
 * <pre>
 * u32 guidLen, guid[guidLen], u32 version, u32 treeLen, u32 treeKey, u32 fileCount, tree[treeLen], 文件体区...
 * 目录明文每项：u32 文件号, u32 路径长, 路径字节(CP949), u32 文件长度, u32 文件校验, u32 相对偏移（相对文件体区起点）
 * 解密：每 4 字节小端 dword，v = rotr32(v ^ key, 6)；加密：v = rotl32(v, 6) ^ key
 * 目录 key = treeKey；文件 key = 该文件的「文件校验」
 * treeKey = CRC32(目录明文, 种子 = fileCount)；文件校验 = CRC32(文件明文补零到 4 字节倍数, 种子 = 文件号)
 * </pre>
 * 标准 CRC 校验不通过时回退到「额外异或 0x81A79011」的旧变体（只读兼容，不支持回写）。
 * <p>
 * 文件内容按需用 {@link AsynchronousFileChannel} 定位读取并解密：线程安全、不被线程中断关闭，
 * 并且（Windows 上）以允许删除的共享方式打开，使新 PVF 可以在旧归档仍被读取时原子替换同名文件。
 */
public final class PvfArchive implements AutoCloseable {

    public static final Charset CP949 = Charset.forName("x-windows-949");
    public static final Charset GBK = Charset.forName("GBK");
    private static final int LEGACY_XOR = 0x81A79011;

    /**
     * 目录项。
     *
     * @param number  文件号（按原值保留，不一定连续）
     * @param path    路径（CP949 解码、去掉尾部 0）
     * @param length  明文长度
     * @param key     文件校验（同时是该文件的加解密 key）
     * @param offset  相对文件体区起点的偏移
     * @param rawPath 目录中的原始路径字节（回写时原样保留）
     */
    public record Entry(int number, String path, int length, int key, int offset, byte[] rawPath) {
        /** 文件体在磁盘上占用的字节数（补齐到 4 的倍数）。 */
        public int paddedLength() { return (length + 3) & ~3; }
    }

    private final Path file;
    private final AsynchronousFileChannel ch;
    private final long fileSize;
    private final byte[] guid;
    private final int version;
    private final int treeLength;
    private final int treeKey;
    private final int fileCount;
    private final boolean legacyXor;
    private final long bodyBase;
    private final List<Entry> entries = new ArrayList<>();
    private final Map<String, Entry> byPath = new HashMap<>();
    private volatile boolean closed;

    public PvfArchive(Path file) throws IOException {
        this.file = file;
        this.ch = AsynchronousFileChannel.open(file, StandardOpenOption.READ);
        boolean ok = false;
        try {
            this.fileSize = ch.size();
            ByteBuffer head = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN);
            readFully(0, head.array(), 0, 4);
            int guidLen = head.getInt(0);
            if (guidLen <= 0 || guidLen > 256) throw new IOException("PVF guid 头无效: " + guidLen);
            this.guid = new byte[guidLen];
            readFully(4, guid, 0, guidLen);
            byte[] h = new byte[16];
            readFully(4L + guidLen, h, 0, 16);
            ByteBuffer hb = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN);
            this.version = hb.getInt(0);
            this.treeLength = hb.getInt(4);
            this.treeKey = hb.getInt(8);
            this.fileCount = hb.getInt(12);
            if (treeLength <= 0 || (treeLength & 3) != 0 || fileCount <= 0) throw new IOException("PVF 目录头无效");
            long treeOff = 4L + guidLen + 16;
            if (treeOff + treeLength > fileSize) throw new IOException("PVF 目录超出文件长度");
            byte[] tree = new byte[treeLength];
            readFully(treeOff, tree, 0, treeLength);
            this.bodyBase = treeOff + treeLength;

            byte[] plain = tree.clone();
            decrypt(plain, plain.length, treeKey);
            if (crc32(plain, 0, plain.length, fileCount) == treeKey) {
                this.legacyXor = false;
                parseTree(plain);
            } else {
                // 旧变体：额外异或常量，不做 CRC 校验（与历史实现一致）
                this.legacyXor = true;
                decryptLegacy(tree, tree.length, treeKey);
                parseTree(tree);
            }
            for (Entry e : entries) byPath.put(normalize(e.path()), e);
            ok = true;
        } finally {
            if (!ok) ch.close();
        }
    }

    private void parseTree(byte[] tree) throws IOException {
        ByteBuffer b = ByteBuffer.wrap(tree).order(ByteOrder.LITTLE_ENDIAN);
        int tc = 0;
        for (int i = 0; i < fileCount; i++) {
            if (tc + 8 > tree.length) throw new IOException("PVF 目录被截断（第 " + i + " 项）");
            int number = b.getInt(tc);
            int pathLen = b.getInt(tc + 4);
            tc += 8;
            if (pathLen <= 0 || pathLen > 4096 || tc + pathLen + 12 > tree.length) throw new IOException("PVF 条目路径无效（第 " + i + " 项）");
            byte[] raw = new byte[pathLen];
            System.arraycopy(tree, tc, raw, 0, pathLen);
            String p = new String(tree, tc, trimZero(tree, tc, pathLen), CP949);
            tc += pathLen;
            entries.add(new Entry(number, p, b.getInt(tc), b.getInt(tc + 4), b.getInt(tc + 8), raw));
            tc += 12;
        }
    }

    private static int trimZero(byte[] a, int off, int len) {
        int n = len;
        while (n > 0 && a[off + n - 1] == 0) n--;
        return n;
    }

    // =====================================================================
    // 加解密 / 校验（PvfWriter 共用）
    // =====================================================================

    /** 解密：每 4 字节 v = rotr32(v ^ key, 6)。len 之后不足 4 字节的尾巴不处理。 */
    public static void decrypt(byte[] buf, int len, int key) {
        for (int off = 0; off + 4 <= len; off += 4) {
            int v = getIntLE(buf, off);
            putIntLE(buf, off, Integer.rotateRight(v ^ key, 6));
        }
    }

    /** 加密：每 4 字节 v = rotl32(v, 6) ^ key。 */
    public static void encrypt(byte[] buf, int len, int key) {
        for (int off = 0; off + 4 <= len; off += 4) {
            int v = getIntLE(buf, off);
            putIntLE(buf, off, Integer.rotateLeft(v, 6) ^ key);
        }
    }

    private static void decryptLegacy(byte[] buf, int len, int key) {
        for (int off = 0; off + 4 <= len; off += 4) {
            int v = getIntLE(buf, off);
            putIntLE(buf, off, Integer.rotateRight(v ^ key ^ LEGACY_XOR, 6));
        }
    }

    /** 标准 CRC32（反射多项式 0xEDB88320），crc 从 ~seed 开始、结束取反。 */
    public static int crc32(byte[] data, int off, int len, int seed) {
        int crc = ~seed;
        for (int i = off; i < off + len; i++) {
            crc ^= data[i] & 0xFF;
            for (int k = 0; k < 8; k++) crc = (crc & 1) != 0 ? (crc >>> 1) ^ 0xEDB88320 : crc >>> 1;
        }
        return ~crc;
    }

    /** 文件校验：明文补零到 4 字节倍数后的 CRC32，种子为文件号。 */
    public static int fileChecksum(byte[] plain, int number) {
        int padded = (plain.length + 3) & ~3;
        if (padded == plain.length) return crc32(plain, 0, plain.length, number);
        byte[] p = new byte[padded];
        System.arraycopy(plain, 0, p, 0, plain.length);
        return crc32(p, 0, padded, number);
    }

    static int getIntLE(byte[] b, int off) {
        return (b[off] & 0xFF) | (b[off + 1] & 0xFF) << 8 | (b[off + 2] & 0xFF) << 16 | (b[off + 3] & 0xFF) << 24;
    }

    static void putIntLE(byte[] b, int off, int v) {
        b[off] = (byte) v;
        b[off + 1] = (byte) (v >>> 8);
        b[off + 2] = (byte) (v >>> 16);
        b[off + 3] = (byte) (v >>> 24);
    }

    // =====================================================================
    // 读取
    // =====================================================================

    /** 定位读取（不受线程中断影响：被中断时继续等待本次读取完成，结束后恢复中断标记）。 */
    void readFully(long pos, byte[] dst, int off, int len) throws IOException {
        if (closed) throw new IOException("PVF 归档已关闭: " + file);
        ByteBuffer bb = ByteBuffer.wrap(dst, off, len);
        boolean interrupted = false;
        try {
            while (bb.hasRemaining()) {
                Future<Integer> f = ch.read(bb, pos + (bb.position() - off));
                Integer n;
                while (true) {
                    try {
                        n = f.get();
                        break;
                    } catch (InterruptedException e) {
                        interrupted = true;
                    } catch (ExecutionException e) {
                        Throwable c = e.getCause();
                        if (c instanceof IOException io) throw io;
                        throw new IOException(c);
                    }
                }
                if (n == null || n < 0) throw new EOFException("PVF 文件被截断: " + file);
            }
        } finally {
            if (interrupted) Thread.currentThread().interrupt();
        }
    }

    /** 统一路径：小写、正斜杠、去掉前导斜杠。 */
    public static String normalize(String p) {
        String s = p.replace('\\', '/').toLowerCase(Locale.ROOT);
        while (s.startsWith("/")) s = s.substring(1);
        return s;
    }

    public boolean exists(String path) {
        return byPath.containsKey(normalize(path));
    }

    public Entry find(String path) {
        return byPath.get(normalize(path));
    }

    /** 读取并解密文件原始字节，不存在返回 null。 */
    public byte[] read(String path) {
        Entry e = find(path);
        return e == null ? null : read(e);
    }

    /** 读取并解密指定条目。 */
    public byte[] read(Entry e) {
        if (e.length() <= 0) return new byte[0];
        byte[] out = readRaw(e);
        if (out == null) return null;
        if (legacyXor) decryptLegacy(out, out.length, e.key());
        else decrypt(out, out.length, e.key());
        if (out.length == e.length()) return out;
        byte[] res = new byte[e.length()];
        System.arraycopy(out, 0, res, 0, e.length());
        return res;
    }

    /** 读取条目在磁盘上的加密字节（补齐到 4 字节），越界返回 null。 */
    public byte[] readRaw(Entry e) {
        int padded = e.paddedLength();
        long off = bodyBase + Integer.toUnsignedLong(e.offset());
        if (padded <= 0) return new byte[0];
        if (off + padded > fileSize) return null;
        byte[] out = new byte[padded];
        try {
            readFully(off, out, 0, padded);
        } catch (IOException ex) {
            throw new UncheckedIOException("读取 PVF 失败: " + e.path(), ex);
        }
        return out;
    }

    /** 读取文件中任意一段原始字节（PvfWriter 拷贝未修改文件用）。 */
    public void readAbsolute(long pos, byte[] dst, int off, int len) throws IOException {
        readFully(pos, dst, off, len);
    }

    /** 按 CP949（韩文脚本）解码读取文本。 */
    public String readText(String path) {
        return readText(path, CP949);
    }

    public String readText(String path, Charset cs) {
        byte[] raw = read(path);
        return raw == null ? null : new String(raw, cs);
    }

    public List<Entry> entries() {
        return Collections.unmodifiableList(entries);
    }

    public int size() {
        return entries.size();
    }

    /** 是否为旧的「额外异或」变体（只读，不支持回写）。 */
    public boolean isLegacyXor() { return legacyXor; }

    public byte[] guid() { return guid.clone(); }
    public int version() { return version; }
    public int treeLength() { return treeLength; }
    public int treeKey() { return treeKey; }
    public int fileCount() { return fileCount; }
    /** 文件体区在文件中的绝对起点。 */
    public long bodyBase() { return bodyBase; }
    public long fileSize() { return fileSize; }

    public Path file() {
        return file;
    }

    public boolean isClosed() { return closed; }

    @Override
    public void close() throws IOException {
        closed = true;
        ch.close();
    }
}
