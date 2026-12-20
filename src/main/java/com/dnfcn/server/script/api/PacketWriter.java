package com.dnfcn.server.script.api;

import com.dnfcn.server.data.JsValues;
import com.dnfcn.server.net.GameCrypto;
import org.graalvm.polyglot.Value;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * 下行包构造器（小端序），所有写方法返回自身以便链式调用：
 * <pre>
 * const w = writer().u8(1).u32(s.ch.id).fixedStr(s.ch.name, 20);
 * s.reply(4, w);
 * </pre>
 */
public final class PacketWriter {

    private static final Charset GBK = Charset.forName("GBK");

    private byte[] buf = new byte[64];
    private int len;

    private void ensure(int n) {
        if (len + n > buf.length) buf = Arrays.copyOf(buf, Math.max(buf.length * 2, len + n));
    }

    public PacketWriter u8(long v) {
        ensure(1);
        buf[len++] = (byte) v;
        return this;
    }

    public PacketWriter i8(long v) { return u8(v); }

    public PacketWriter u16(long v) {
        ensure(2);
        buf[len++] = (byte) v;
        buf[len++] = (byte) (v >> 8);
        return this;
    }

    public PacketWriter i16(long v) { return u16(v); }

    public PacketWriter u32(long v) {
        ensure(4);
        buf[len++] = (byte) v;
        buf[len++] = (byte) (v >> 8);
        buf[len++] = (byte) (v >> 16);
        buf[len++] = (byte) (v >> 24);
        return this;
    }

    public PacketWriter i32(long v) { return u32(v); }

    public PacketWriter i64(long v) {
        u32(v);
        return u32(v >>> 32);
    }

    public PacketWriter f32(double v) { return u32(Float.floatToIntBits((float) v)); }

    /** 布尔写成 1 字节 0/1。 */
    public PacketWriter bool(boolean v) { return u8(v ? 1 : 0); }

    /** 写入原始字节：byte[]、Uint8Array、数字数组或另一个 writer。 */
    public PacketWriter bytes(Value data) {
        Object o = JsValues.toJava(data);
        byte[] b = toBytes(o);
        return raw(b);
    }

    public PacketWriter raw(byte[] b) {
        ensure(b.length);
        System.arraycopy(b, 0, buf, len, b.length);
        len += b.length;
        return this;
    }

    /** 写入 n 个 0 字节。 */
    public PacketWriter zero(int n) {
        ensure(n);
        len += Math.max(0, n);
        return this;
    }

    /** 固定长度字符串，超长截断（保留结尾 \0），不足补 0，默认 GBK。 */
    public PacketWriter fixedStr(String s, int width) { return fixedStr(s, width, "GBK"); }

    public PacketWriter fixedStr(String s, int width, String charset) {
        byte[] b = s == null ? new byte[0] : s.getBytes(cs(charset));
        int n = Math.min(b.length, Math.max(0, width - 1));
        ensure(width);
        System.arraycopy(b, 0, buf, len, n);
        len += width;
        return this;
    }

    /** u32 长度 + 字符串字节（不含 \0），默认 GBK。 */
    public PacketWriter lenStr(String s) { return lenStr(s, "GBK"); }

    public PacketWriter lenStr(String s, String charset) {
        byte[] b = s == null ? new byte[0] : s.getBytes(cs(charset));
        u32(b.length);
        return raw(b);
    }

    /** u16 长度 + 字符串字节。 */
    public PacketWriter shortStr(String s) {
        byte[] b = s == null ? new byte[0] : s.getBytes(GBK);
        u16(b.length);
        return raw(b);
    }

    /** 字符串 + \0。 */
    public PacketWriter cstr(String s) {
        byte[] b = s == null ? new byte[0] : s.getBytes(GBK);
        raw(b);
        return u8(0);
    }

    /** 在指定位置回填 u8/u16/u32（用于先写占位再填数量）。 */
    public PacketWriter setU8(int offset, long v) {
        buf[offset] = (byte) v;
        return this;
    }

    public PacketWriter setU16(int offset, long v) {
        buf[offset] = (byte) v;
        buf[offset + 1] = (byte) (v >> 8);
        return this;
    }

    public PacketWriter setU32(int offset, long v) {
        buf[offset] = (byte) v;
        buf[offset + 1] = (byte) (v >> 8);
        buf[offset + 2] = (byte) (v >> 16);
        buf[offset + 3] = (byte) (v >> 24);
        return this;
    }

    /** 当前已写入长度（也是下一个写入位置）。 */
    public int length() { return len; }

    public byte[] toBytes() { return Arrays.copyOf(buf, len); }

    public String hex() { return GameCrypto.hex(toBytes(), 512); }

    @Override
    public String toString() { return "Writer[" + len + " bytes]"; }

    /** 把脚本传入的各种数据形态统一转成 byte[]。 */
    public static byte[] toBytes(Object o) {
        if (o == null) return new byte[0];
        if (o instanceof byte[] b) return b;
        if (o instanceof PacketWriter w) return w.toBytes();
        if (o instanceof java.util.List<?> l) {
            byte[] b = new byte[l.size()];
            for (int i = 0; i < b.length; i++) b[i] = ((Number) l.get(i)).byteValue();
            return b;
        }
        if (o instanceof String s) return s.getBytes(GBK);
        throw new IllegalArgumentException("无法转换为字节: " + o.getClass().getSimpleName());
    }

    private static Charset cs(String name) {
        if (name == null || name.isEmpty() || "GBK".equalsIgnoreCase(name)) return GBK;
        if ("UTF-8".equalsIgnoreCase(name) || "UTF8".equalsIgnoreCase(name)) return StandardCharsets.UTF_8;
        if ("ASCII".equalsIgnoreCase(name)) return StandardCharsets.US_ASCII;
        return Charset.forName(name);
    }
}
