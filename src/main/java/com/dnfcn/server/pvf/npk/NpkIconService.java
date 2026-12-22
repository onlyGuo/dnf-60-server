package com.dnfcn.server.pvf.npk;

import com.dnfcn.server.config.DnfProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * 客户端 ImagePacks2/*.NPK 图像解码（物品 / 技能图标等），输出 PNG。
 * <p>
 * NPK：16 字节 "NeoplePack_Bill\0"、u32 数量、每项 (u32 偏移, u32 长度, 256 字节名称 XOR 密钥)。
 * IMG（版本 2 为主，兼容版本 4 调色板）：32 字节头 "Neople Img File\0" + u32 索引表长度 + u32 0 + u32 版本 + u32 帧数，
 * 每帧索引 (u32 类型；类型 0x11 为引用帧，后跟 u32 目标帧；否则 u32 压缩(5 无/6 zlib)、宽、高、数据长度、keyX、keyY、画布宽、画布高)，
 * 数据区紧随索引表，非引用帧按顺序存放。像素格式：0x0E ARGB1555、0x0F ARGB4444、0x10 ARGB8888（内存序 BGRA）。
 * <p>
 * 首次请求时扫描全部 NPK 建立「img 路径 → NPK 文件」索引；解码结果按 (img, frame) 做内存 LRU 缓存。线程安全。
 */
@Service
public class NpkIconService {

    private static final Logger log = LoggerFactory.getLogger(NpkIconService.class);
    private static final byte[] NAME_KEY = buildKey();
    private static final int CACHE_SIZE = 3000;
    private static final byte[] MISSING = new byte[0];

    private volatile Path packDir;
    private volatile Map<String, Ref> index;
    private final Map<String, byte[]> cache = new LinkedHashMap<>(512, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> e) {
            return size() > CACHE_SIZE;
        }
    };

    /** NPK 内一个 img 条目。 */
    private record Ref(Path file, long offset, int size) {}

    @Autowired
    public NpkIconService(DnfProperties props) {
        this(Path.of(props.getPaths().getGameRoot(), "ImagePacks2"));
    }

    public NpkIconService(Path packDir) {
        this.packDir = packDir.toAbsolutePath().normalize();
    }

    /** 切换激活的客户端版本：改用该版本的 ImagePacks2 目录，清空索引与缓存（下次访问时重建）。 */
    public void setPackDir(Path dir) {
        synchronized (this) {
            this.packDir = dir.toAbsolutePath().normalize();
            this.index = null;
        }
        synchronized (cache) {
            cache.clear();
        }
    }

    private static byte[] buildKey() {
        StringBuilder sb = new StringBuilder("puchikon@neople dungeon and fighter ");
        while (sb.length() < 255) sb.append("DNF");
        sb.setLength(255);
        byte[] k = new byte[256];
        System.arraycopy(sb.toString().getBytes(StandardCharsets.US_ASCII), 0, k, 0, 255);
        return k;
    }

    /** 统一 img 路径：小写、正斜杠，缺 "sprite/" 前缀时补上。 */
    public static String normalizeImg(String img) {
        String s = img == null ? "" : img.trim().replace('\\', '/').toLowerCase(Locale.ROOT);
        while (s.startsWith("/")) s = s.substring(1);
        if (!s.startsWith("sprite/")) s = "sprite/" + s;
        return s;
    }

    private Map<String, Ref> index() {
        Map<String, Ref> i = index;
        if (i != null) return i;
        synchronized (this) {
            if (index == null) index = buildIndex();
            return index;
        }
    }

    private Map<String, Ref> buildIndex() {
        long t = System.currentTimeMillis();
        Map<String, Ref> out = new HashMap<>();
        if (!Files.isDirectory(packDir)) {
            log.warn("ImagePacks2 目录不存在: {}", packDir);
            return out;
        }
        int files = 0;
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(packDir, "*.{NPK,npk}")) {
            for (Path f : ds) {
                files++;
                try (RandomAccessFile raf = new RandomAccessFile(f.toFile(), "r")) {
                    byte[] head = new byte[20];
                    raf.readFully(head);
                    if (!new String(head, 0, 15, StandardCharsets.US_ASCII).equals("NeoplePack_Bill")) continue;
                    int count = ByteBuffer.wrap(head, 16, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                    if (count <= 0 || count > 1_000_000) continue;
                    byte[] table = new byte[count * 264];
                    raf.readFully(table);
                    ByteBuffer b = ByteBuffer.wrap(table).order(ByteOrder.LITTLE_ENDIAN);
                    for (int i = 0; i < count; i++) {
                        int base = i * 264;
                        long off = Integer.toUnsignedLong(b.getInt(base));
                        int size = b.getInt(base + 4);
                        int len = 0;
                        byte[] name = new byte[256];
                        for (int k = 0; k < 256; k++) {
                            byte c = (byte) (table[base + 8 + k] ^ NAME_KEY[k]);
                            if (c == 0) break;
                            name[len++] = c;
                        }
                        String n = new String(name, 0, len, StandardCharsets.US_ASCII).replace('\\', '/').toLowerCase(Locale.ROOT);
                        out.putIfAbsent(n, new Ref(f, off, size));
                    }
                } catch (IOException | RuntimeException e) {
                    log.debug("跳过 NPK {}: {}", f.getFileName(), e.toString());
                }
            }
        } catch (IOException e) {
            log.warn("扫描 ImagePacks2 失败: {}", e.toString());
        }
        log.info("NPK 索引完成：{} 个文件、{} 个 img，用时 {}ms", files, out.size(), System.currentTimeMillis() - t);
        return out;
    }

    /** img 是否存在于某个 NPK 中。 */
    public boolean exists(String img) {
        return index().containsKey(normalizeImg(img));
    }

    /** 已索引的 img 数量。 */
    public int indexedCount() {
        return index().size();
    }

    /** 解码 img 的第 frame 帧为 PNG；不存在或无法解码返回 null。 */
    public byte[] png(String img, int frame) {
        String key = normalizeImg(img) + "#" + frame;
        synchronized (cache) {
            byte[] c = cache.get(key);
            if (c != null) return c == MISSING ? null : c;
        }
        byte[] out = null;
        try {
            BufferedImage im = decode(normalizeImg(img), frame);
            if (im != null) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                ImageIO.write(im, "png", bos);
                out = bos.toByteArray();
            }
        } catch (IOException | RuntimeException | DataFormatException e) {
            log.debug("解码 {} 失败: {}", key, e.toString());
        }
        synchronized (cache) {
            cache.put(key, out == null ? MISSING : out);
        }
        return out;
    }

    /** 解码为图像（不缓存）；失败返回 null。 */
    public BufferedImage decode(String img, int frame) throws IOException, DataFormatException {
        Ref ref = index().get(normalizeImg(img));
        if (ref == null || frame < 0) return null;
        try (RandomAccessFile raf = new RandomAccessFile(ref.file().toFile(), "r")) {
            byte[] head = new byte[32];
            raf.seek(ref.offset());
            raf.readFully(head);
            String magic = new String(head, 0, 15, StandardCharsets.US_ASCII);
            if (magic.startsWith("Neople Image Fi")) return decodeV1(raf, ref, head, frame);
            if (!magic.equals("Neople Img File")) return null;
            ByteBuffer hb = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN);
            int indexSize = hb.getInt(16);
            int version = hb.getInt(24);
            int count = hb.getInt(28);
            if (count <= 0 || frame >= count || indexSize <= 0 || indexSize > ref.size()) return null;
            long pos = ref.offset() + 32;
            int[] palette = null;
            if (version == 4) {
                byte[] pc = new byte[4];
                raf.seek(pos);
                raf.readFully(pc);
                int n = ByteBuffer.wrap(pc).order(ByteOrder.LITTLE_ENDIAN).getInt();
                if (n < 0 || n > 4096) return null;
                byte[] pal = new byte[n * 4];
                raf.readFully(pal);
                palette = new int[n];
                for (int i = 0; i < n; i++) {
                    int r = pal[i * 4] & 0xFF, g = pal[i * 4 + 1] & 0xFF, b = pal[i * 4 + 2] & 0xFF, a = pal[i * 4 + 3] & 0xFF;
                    palette[i] = (a << 24) | (r << 16) | (g << 8) | b;
                }
                pos += 4 + n * 4L;
            } else if (version != 2) {
                return null;
            }
            byte[] idx = new byte[indexSize];
            raf.seek(pos);
            raf.readFully(idx);
            ByteBuffer ib = ByteBuffer.wrap(idx).order(ByteOrder.LITTLE_ENDIAN);
            int[][] frames = new int[count][];
            int p = 0;
            for (int i = 0; i < count; i++) {
                if (p + 4 > indexSize) return null;
                int type = ib.getInt(p);
                if (type == 0x11) {
                    frames[i] = new int[]{type, ib.getInt(p + 4)};
                    p += 8;
                } else {
                    if (p + 36 > indexSize) return null;
                    frames[i] = new int[]{type, ib.getInt(p + 4), ib.getInt(p + 8), ib.getInt(p + 12), ib.getInt(p + 16)};
                    p += 36;
                }
            }
            int target = frame;
            for (int guard = 0; guard < 16 && frames[target][0] == 0x11; guard++) {
                target = frames[target][1];
                if (target < 0 || target >= count) return null;
            }
            if (frames[target][0] == 0x11) return null;
            long dataPos = pos + indexSize;
            for (int i = 0; i < target; i++) if (frames[i][0] != 0x11) dataPos += Integer.toUnsignedLong(frames[i][4]);
            int[] f = frames[target];
            int type = f[0], compress = f[1], w = f[2], h = f[3], size = f[4];
            if (w <= 0 || h <= 0 || w > 4096 || h > 4096 || size < 0 || size > 64 * 1024 * 1024) return null;
            byte[] raw = new byte[size];
            raf.seek(dataPos);
            raf.readFully(raw);
            return render(type, compress, w, h, raw, palette);
        }
    }

    /**
     * IMG 版本 1（"Neople Image File"）：没有集中索引表，每帧为 36 字节帧头（引用帧 8 字节）后紧跟像素数据。
     */
    private BufferedImage decodeV1(RandomAccessFile raf, Ref ref, byte[] head, int frame) throws IOException, DataFormatException {
        ByteBuffer hb = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN);
        int count = hb.getInt(28);
        if (count <= 0 || frame >= count) return null;
        long pos = ref.offset() + 32, end = ref.offset() + ref.size();
        long[][] frames = new long[count][];
        int want = frame;
        byte[] fh = new byte[36];
        for (int i = 0; i < count && pos + 8 <= end; i++) {
            raf.seek(pos);
            raf.readFully(fh, 0, 8);
            ByteBuffer b = ByteBuffer.wrap(fh).order(ByteOrder.LITTLE_ENDIAN);
            int type = b.getInt(0);
            if (type == 0x11) {
                frames[i] = new long[]{type, b.getInt(4)};
                pos += 8;
            } else {
                if (pos + 36 > end) return null;
                raf.readFully(fh, 8, 28);
                b = ByteBuffer.wrap(fh).order(ByteOrder.LITTLE_ENDIAN);
                int size = b.getInt(16);
                if (size < 0) return null;
                frames[i] = new long[]{type, b.getInt(4), b.getInt(8), b.getInt(12), size, pos + 36};
                pos += 36 + Integer.toUnsignedLong(size);
            }
            for (int guard = 0; guard < 16 && want <= i && frames[want] != null && frames[want][0] == 0x11; guard++) {
                int t = (int) frames[want][1];
                if (t < 0 || t >= count) return null;
                want = t;
            }
            if (want <= i && frames[want] != null && frames[want][0] != 0x11) {
                long[] f = frames[want];
                int w = (int) f[2], h = (int) f[3], size = (int) f[4];
                if (w <= 0 || h <= 0 || w > 4096 || h > 4096 || size > 64 * 1024 * 1024) return null;
                byte[] raw = new byte[size];
                raf.seek(f[5]);
                raf.readFully(raw);
                return render((int) f[0], (int) f[1], w, h, raw, null);
            }
        }
        return null;
    }

    /** 像素数据 → 图像（压缩 6 = zlib；类型 0x0E ARGB1555 / 0x0F ARGB4444 / 0x10 ARGB8888；有调色板时 0x0E 为 8 位索引）。 */
    private static BufferedImage render(int type, int compress, int w, int h, byte[] raw, int[] palette) throws DataFormatException {
        {
            int bpp = type == 0x10 ? 4 : 2;
            byte[] px;
            if (compress == 0x06) {
                int expect = palette != null && type == 0x0E ? w * h : w * h * bpp;
                px = inflate(raw, Math.max(expect, w * h * bpp));
            } else {
                px = raw;
            }
            BufferedImage im = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
            if (palette != null && type == 0x0E && px.length >= w * h && px.length < w * h * 2) {
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        int ci = px[y * w + x] & 0xFF;
                        im.setRGB(x, y, ci < palette.length ? palette[ci] : 0);
                    }
                }
                return im;
            }
            if (px.length < w * h * bpp) return null;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int o = (y * w + x) * bpp;
                    int argb;
                    if (type == 0x10) {
                        int b = px[o] & 0xFF, g = px[o + 1] & 0xFF, r = px[o + 2] & 0xFF, a = px[o + 3] & 0xFF;
                        argb = (a << 24) | (r << 16) | (g << 8) | b;
                    } else {
                        int v = (px[o] & 0xFF) | ((px[o + 1] & 0xFF) << 8);
                        if (type == 0x0F) {
                            int a = (v >> 12) & 0xF, r = (v >> 8) & 0xF, g = (v >> 4) & 0xF, b = v & 0xF;
                            argb = (a * 17 << 24) | (r * 17 << 16) | (g * 17 << 8) | (b * 17);
                        } else {
                            int a = (v >> 15) & 1, r = (v >> 10) & 0x1F, g = (v >> 5) & 0x1F, b = v & 0x1F;
                            argb = ((a == 1 ? 255 : 0) << 24) | ((r << 3 | r >> 2) << 16) | ((g << 3 | g >> 2) << 8) | (b << 3 | b >> 2);
                        }
                    }
                    im.setRGB(x, y, argb);
                }
            }
            return im;
        }
    }

    private static byte[] inflate(byte[] in, int expected) throws DataFormatException {
        Inflater inf = new Inflater();
        try {
            inf.setInput(in);
            byte[] out = new byte[Math.max(16, expected)];
            int n = 0;
            while (!inf.finished()) {
                if (n == out.length) out = java.util.Arrays.copyOf(out, out.length * 2);
                int r = inf.inflate(out, n, out.length - n);
                if (r == 0 && (inf.needsInput() || inf.needsDictionary())) break;
                n += r;
            }
            return n == out.length ? out : java.util.Arrays.copyOf(out, n);
        } finally {
            inf.end();
        }
    }
}
