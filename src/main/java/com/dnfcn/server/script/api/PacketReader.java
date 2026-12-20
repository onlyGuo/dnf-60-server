package com.dnfcn.server.script.api;

import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.net.Packet;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/**
 * 上行包读取器（小端序）。读越界时返回 0 / 空，不抛异常，可用 {@link #remaining()} 判断。
 * 脚本中作为协议处理函数的第二个参数 {@code pkt}。
 */
public final class PacketReader {

    private static final Charset GBK = Charset.forName("GBK");

    private final byte[] buf;
    private int pos;
    private final int cls;
    private final int id;
    private final int seq;
    private final String scope;

    public PacketReader(byte[] buf) {
        this(new Packet(Packet.CHANNEL, 1, 0, 0, buf));
    }

    public PacketReader(Packet p) {
        this.buf = p.payload() == null ? new byte[0] : p.payload();
        this.cls = p.cls();
        this.id = p.id();
        this.seq = p.seq();
        this.scope = p.scope();
    }

    /** 帧类型（频道上行一般为 1）。 */
    public int cls() { return cls; }
    /** 协议号。 */
    public int id() { return id; }
    /** 上行序列号。 */
    public int seq() { return seq; }
    /** 来源：CHANNEL / BRIDGE / UDP。 */
    public String scope() { return scope; }
    /** 载荷总长度。 */
    public int length() { return buf.length; }
    /** 当前读取位置。 */
    public int offset() { return pos; }
    /** 剩余可读字节数。 */
    public int remaining() { return Math.max(0, buf.length - pos); }

    /** 跳转到指定位置。 */
    public PacketReader seek(int offset) {
        pos = Math.max(0, Math.min(buf.length, offset));
        return this;
    }

    /** 跳过 n 字节。 */
    public PacketReader skip(int n) {
        pos = Math.min(buf.length, pos + Math.max(0, n));
        return this;
    }

    public int u8() { return pos < buf.length ? buf[pos++] & 0xFF : 0; }

    public int i8() { return pos < buf.length ? buf[pos++] : 0; }

    public int u16() {
        if (pos + 2 > buf.length) { pos = buf.length; return 0; }
        int v = (buf[pos] & 0xFF) | (buf[pos + 1] & 0xFF) << 8;
        pos += 2;
        return v;
    }

    public int i16() { return (short) u16(); }

    /** 无符号 32 位（返回 JS number）。 */
    public long u32() { return i32() & 0xFFFFFFFFL; }

    public int i32() {
        if (pos + 4 > buf.length) { pos = buf.length; return 0; }
        int v = (buf[pos] & 0xFF) | (buf[pos + 1] & 0xFF) << 8 | (buf[pos + 2] & 0xFF) << 16 | (buf[pos + 3] & 0xFF) << 24;
        pos += 4;
        return v;
    }

    public long i64() {
        long lo = u32();
        long hi = u32();
        return lo | (hi << 32);
    }

    public float f32() { return Float.intBitsToFloat(i32()); }

    /** 读取 n 个原始字节。 */
    public byte[] bytes(int n) {
        int len = Math.max(0, Math.min(n, remaining()));
        byte[] out = new byte[len];
        System.arraycopy(buf, pos, out, 0, len);
        pos += len;
        return out;
    }

    /** 读取剩余全部字节。 */
    public byte[] rest() { return bytes(remaining()); }

    /** 固定长度字符串（遇 \0 截断），默认 GBK。 */
    public String fixedStr(int n) { return fixedStr(n, "GBK"); }

    public String fixedStr(int n, String charset) {
        byte[] b = bytes(n);
        int len = 0;
        while (len < b.length && b[len] != 0) len++;
        return new String(b, 0, len, cs(charset));
    }

    /** u32 长度前缀字符串，默认 GBK。 */
    public String lenStr() { return lenStr("GBK"); }

    public String lenStr(String charset) {
        long n = u32();
        if (n > remaining()) n = remaining();
        byte[] b = bytes((int) n);
        int len = b.length;
        while (len > 0 && b[len - 1] == 0) len--;
        return new String(b, 0, len, cs(charset));
    }

    /** u16 长度前缀字符串。 */
    public String shortStr() {
        int n = Math.min(u16(), remaining());
        return new String(bytes(n), GBK);
    }

    /** 以 \0 结尾的字符串。 */
    public String cstr() {
        int start = pos;
        while (pos < buf.length && buf[pos] != 0) pos++;
        String s = new String(buf, start, pos - start, GBK);
        if (pos < buf.length) pos++;
        return s;
    }

    /** 不移动位置地查看 offset 处的字节。 */
    public int peek(int offset) {
        return offset >= 0 && offset < buf.length ? buf[offset] & 0xFF : 0;
    }

    /** 原始载荷副本。 */
    public byte[] raw() { return buf.clone(); }

    /** 十六进制预览。 */
    public String hex() { return GameCrypto.hex(buf, 512); }

    private static Charset cs(String name) {
        if (name == null || name.isEmpty() || "GBK".equalsIgnoreCase(name)) return GBK;
        if ("UTF-8".equalsIgnoreCase(name) || "UTF8".equalsIgnoreCase(name)) return StandardCharsets.UTF_8;
        if ("ASCII".equalsIgnoreCase(name)) return StandardCharsets.US_ASCII;
        return Charset.forName(name);
    }

    @Override
    public String toString() {
        return "Packet[" + scope + " cls=" + cls + " id=" + id + " len=" + buf.length + "]";
    }
}
