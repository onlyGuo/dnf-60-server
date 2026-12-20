package com.dnfcn.server.net;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.security.GeneralSecurityException;
import java.util.zip.DataFormatException;
import java.util.zip.Deflater;
import java.util.zip.Inflater;

/**
 * 客户端通信用到的全部加解密 / 压缩 / 校验算法。
 * <ul>
 *   <li>网关（Bridge）：AES-128-ECB 无填充（16 字节对齐补零）+ zlib</li>
 *   <li>频道上行：13 字节头 + AES-128-ECB 密文，CRC 为 8 基表异或 CRC32</li>
 *   <li>频道下行：7 字节头 + 每字节 rotl8(b ^ 0xB5, 2) 混淆</li>
 * </ul>
 */
public final class GameCrypto {

    private GameCrypto() {}

    private static final int[] CRC_BASIS = {
            0x7F11230A, 0x65536447, 0x51D7EADD, 0x38DEF7E9,
            0x71BDEFD2, 0x780AFDF7, 0x6B64D9BD, 0x4DB89129
    };
    private static final int[] CRC_TABLE = new int[256];

    static {
        for (int i = 0; i < 256; i++) {
            int r = 0;
            for (int b = 0; b < 8; b++) if ((i & (1 << b)) != 0) r ^= CRC_BASIS[b];
            CRC_TABLE[i] = r;
        }
    }

    /** 频道上行帧校验（对 [seq:2][明文填充后载荷] 计算）。 */
    public static int checksum(byte[] data, int off, int len) {
        if (len <= 0) return 0;
        int crc = 0xFFFFFFFF;
        for (int i = 0; i < len; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ data[off + i]) & 0xFF];
        return ~crc;
    }

    /** 16 字节对齐补零（空输入补成 16 字节）。 */
    public static byte[] pad16(byte[] plain) {
        int n = plain.length == 0 ? 16 : (plain.length + 15) / 16 * 16;
        byte[] out = new byte[n];
        System.arraycopy(plain, 0, out, 0, plain.length);
        return out;
    }

    public static byte[] aesEncrypt(byte[] data, byte[] key) {
        return aes(Cipher.ENCRYPT_MODE, data, 0, data.length, key);
    }

    public static byte[] aesDecrypt(byte[] data, int off, int len, byte[] key) {
        return aes(Cipher.DECRYPT_MODE, data, off, len, key);
    }

    private static byte[] aes(int mode, byte[] data, int off, int len, byte[] key) {
        if (len == 0) return new byte[0];
        if (len % 16 != 0) throw new IllegalArgumentException("AES 数据长度必须为 16 的倍数: " + len);
        try {
            Cipher c = Cipher.getInstance("AES/ECB/NoPadding");
            c.init(mode, new SecretKeySpec(key, 0, 16, "AES"));
            return c.doFinal(data, off, len);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** 下行混淆：rotl8(b ^ 0xB5, 2)。 */
    public static void obfuscate(byte[] buf, int off, int len) {
        for (int i = off; i < off + len; i++) {
            int x = (buf[i] ^ 0xB5) & 0xFF;
            buf[i] = (byte) (((x << 2) | (x >>> 6)) & 0xFF);
        }
    }

    /** 下行混淆的逆运算：rotr8(b, 2) ^ 0xB5。 */
    public static void deobfuscate(byte[] buf, int off, int len) {
        for (int i = off; i < off + len; i++) {
            int x = buf[i] & 0xFF;
            buf[i] = (byte) ((((x >>> 2) | (x << 6)) & 0xFF) ^ 0xB5);
        }
    }

    /** zlib（带 78 9C 头与 adler32）压缩。 */
    public static byte[] zlibCompress(byte[] raw) {
        Deflater d = new Deflater(Deflater.BEST_COMPRESSION);
        try {
            d.setInput(raw);
            d.finish();
            ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.max(64, raw.length / 2));
            byte[] buf = new byte[8192];
            while (!d.finished()) bos.write(buf, 0, d.deflate(buf));
            return bos.toByteArray();
        } finally {
            d.end();
        }
    }

    public static byte[] zlibDecompress(byte[] data) {
        Inflater inf = new Inflater();
        try {
            inf.setInput(data);
            ByteArrayOutputStream bos = new ByteArrayOutputStream(data.length * 3);
            byte[] buf = new byte[8192];
            while (!inf.finished()) {
                int n = inf.inflate(buf);
                if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break;
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (DataFormatException e) {
            throw new IllegalArgumentException(e);
        } finally {
            inf.end();
        }
    }

    public static String hex(byte[] b, int max) {
        if (b == null) return "";
        int n = Math.min(b.length, max);
        StringBuilder sb = new StringBuilder(n * 3 + 8);
        for (int i = 0; i < n; i++) {
            if (i > 0) sb.append(' ');
            sb.append(Character.toUpperCase(Character.forDigit((b[i] >> 4) & 0xF, 16)));
            sb.append(Character.toUpperCase(Character.forDigit(b[i] & 0xF, 16)));
        }
        if (b.length > n) sb.append(" …(").append(b.length).append(')');
        return sb.toString();
    }
}
