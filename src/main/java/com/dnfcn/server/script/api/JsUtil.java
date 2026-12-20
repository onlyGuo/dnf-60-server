package com.dnfcn.server.script.api;

import com.dnfcn.server.net.GameCrypto;

import java.nio.charset.Charset;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 全局对象 {@code util}：随机数、编码转换、十六进制、压缩等工具。
 */
public final class JsUtil extends ApiObject {

    private static final Charset GBK = Charset.forName("GBK");

    public JsUtil() {
        // 随机数：[min, max] 闭区间整数
        fn("random", a -> {
            long min = num(a, 0, 0), max = num(a, 1, 100);
            if (max < min) { long t = min; min = max; max = t; }
            return ThreadLocalRandom.current().nextLong(min, max + 1);
        });
        fn("randomFloat", a -> ThreadLocalRandom.current().nextDouble());
        // 按千分比概率判定：chance(300) 有 30% 返回 true
        fn("chance", a -> ThreadLocalRandom.current().nextLong(1000) < num(a, 0, 0));
        fn("gbk", a -> str(a, 0, "").getBytes(GBK));
        fn("fromGbk", a -> new String(bytes(a, 0), GBK));
        fn("utf8", a -> str(a, 0, "").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        fn("hex", a -> GameCrypto.hex(bytes(a, 0), (int) num(a, 1, 4096)));
        fn("fromHex", a -> {
            String h = str(a, 0, "").replaceAll("[^0-9A-Fa-f]", "");
            return java.util.HexFormat.of().parseHex(h.length() % 2 == 0 ? h : "0" + h);
        });
        fn("zlib", a -> GameCrypto.zlibCompress(bytes(a, 0)));
        fn("unzlib", a -> GameCrypto.zlibDecompress(bytes(a, 0)));
        fn("aesEncrypt", a -> GameCrypto.aesEncrypt(GameCrypto.pad16(bytes(a, 0)), keyOf(a, 1)));
        fn("aesDecrypt", a -> {
            byte[] d = bytes(a, 0);
            return GameCrypto.aesDecrypt(d, 0, d.length, keyOf(a, 1));
        });
        fn("bytes", a -> new byte[(int) num(a, 0, 0)]);
        fn("concat", a -> {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            for (int i = 0; i < a.length; i++) bos.writeBytes(bytes(a, i));
            return bos.toByteArray();
        });
        fn("clamp", a -> Math.max(num(a, 1), Math.min(num(a, 2), num(a, 0))));
        fn("unixNow", a -> System.currentTimeMillis() / 1000);
        fn("now", a -> System.currentTimeMillis());
    }

    private static byte[] keyOf(org.graalvm.polyglot.Value[] a, int i) {
        if (!has(a, i)) return new byte[16];
        if (a[i].isString()) return a[i].asString().getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        byte[] k = bytes(a, i);
        return k.length >= 16 ? k : java.util.Arrays.copyOf(k, 16);
    }
}
