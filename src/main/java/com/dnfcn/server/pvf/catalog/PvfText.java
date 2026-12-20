package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfService;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 目录解析共用的文本工具。
 * <p>
 * 多数解析逻辑按 C# 服务端（game-server/src/Logic）逐行或逐 token 移植，以保证与已在真实客户端验证过的行为一致，
 * 这里集中放置 C# 中反复出现的 StripComment / FirstToken / ExtractBacktick / ItemRules.Tokenize 等辅助函数。
 * 本类不对 JS 公开。
 */
final class PvfText {

    private PvfText() {}

    /** 以 CP949 读取 PVF 文本（C# 的 Encoding.GetEncoding(949)），不存在返回 null。 */
    static String read(PvfService pvf, String path) {
        if (path == null || path.isEmpty()) return null;
        return pvf.archive().readText(PvfArchive.normalize(path), PvfArchive.CP949);
    }

    /** 按 \r / \n 切行并去掉空行（C# Split(new[]{'\r','\n'}, RemoveEmptyEntries)）。 */
    static List<String> lines(String text) {
        List<String> out = new ArrayList<>();
        if (text == null) return out;
        int n = text.length(), start = 0;
        for (int i = 0; i <= n; i++) {
            if (i == n || text.charAt(i) == '\r' || text.charAt(i) == '\n') {
                if (i > start) out.add(text.substring(start, i));
                start = i + 1;
            }
        }
        return out;
    }

    /** 去掉 // 注释并 trim。 */
    static String strip(String raw) {
        int c = raw.indexOf("//");
        return (c >= 0 ? raw.substring(0, c) : raw).trim();
    }

    static boolean startsWithIgnoreCase(String s, String prefix) {
        return s.regionMatches(true, 0, prefix, 0, prefix.length());
    }

    static int indexOfIgnoreCase(String s, String needle) {
        return s.toLowerCase(Locale.ROOT).indexOf(needle.toLowerCase(Locale.ROOT));
    }

    static int indexOfIgnoreCase(String s, String needle, int from) {
        return s.toLowerCase(Locale.ROOT).indexOf(needle.toLowerCase(Locale.ROOT), from);
    }

    /** 按空白切分（去空项）。 */
    static String[] split(String s) {
        String t = s.trim();
        if (t.isEmpty()) return new String[0];
        return t.split("[ \t]+");
    }

    static String firstToken(String s) {
        String[] p = split(s == null ? "" : s);
        return p.length > 0 ? p[0] : "";
    }

    /** 第一对反引号之间的内容，没有返回空串。 */
    static String backtick(String line) {
        int a = line.indexOf('`');
        int b = a >= 0 ? line.indexOf('`', a + 1) : -1;
        return a >= 0 && b > a ? line.substring(a + 1, b) : "";
    }

    /** 去掉两端的反引号。 */
    static String unquote(String token) {
        if (token == null) return "";
        String t = token.trim();
        if (t.length() >= 2 && t.startsWith("`") && t.endsWith("`")) return t.substring(1, t.length() - 1);
        return t;
    }

    /** C# int.TryParse（允许前导 +/-），失败返回 null。 */
    static Integer toInt(String s) {
        if (s == null) return null;
        String t = s.trim();
        if (t.isEmpty()) return null;
        try {
            long v = Long.parseLong(t.startsWith("+") ? t.substring(1) : t);
            if (v < Integer.MIN_VALUE || v > Integer.MAX_VALUE) return null;
            return (int) v;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    static int toInt(String s, int def) {
        Integer v = toInt(s);
        return v == null ? def : v;
    }

    static Long toLong(String s) {
        if (s == null) return null;
        String t = s.trim();
        if (t.isEmpty()) return null;
        try {
            return Long.parseLong(t.startsWith("+") ? t.substring(1) : t);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** C# float.TryParse(InvariantCulture)，失败返回 null。 */
    static Float toFloat(String s) {
        if (s == null) return null;
        String t = s.trim();
        if (t.isEmpty()) return null;
        try {
            float f = Float.parseFloat(t);
            return Float.isNaN(f) ? null : f;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** C# ItemRules.TryParseUInt：非负且不超过 int.MaxValue。 */
    static Long toUInt(String s) {
        Long v = toLong(s);
        if (v == null || v < 0 || v > Integer.MAX_VALUE) return null;
        if (s.trim().startsWith("+") || s.trim().startsWith("-")) return null;
        return v;
    }

    /**
     * ItemRules.Tokenize / A12 ItemScriptTokens 的移植：标签 [..]、反引号字符串 `..` 各为一个 token，
     * 其余按空白切分；支持 // 与 /* *&#47; 注释。
     */
    static List<String> tokenize(String text) {
        List<String> tokens = new ArrayList<>();
        if (text == null || text.isEmpty()) return tokens;
        int n = text.length();
        for (int i = 0; i < n; ) {
            char ch = text.charAt(i);
            if (ch <= 32) { i++; continue; }
            if (i + 1 < n && ch == '/' && text.charAt(i + 1) == '*') {
                int end = text.indexOf("*/", i + 2);
                if (end < 0) break;
                i = end + 2;
                continue;
            }
            if (i + 1 < n && ch == '/' && text.charAt(i + 1) == '/') {
                int end = text.indexOf('\n', i + 2);
                if (end < 0) break;
                i = end + 1;
                continue;
            }
            if (ch == '`' || ch == '[') {
                char term = ch == '`' ? '`' : ']';
                int end = text.indexOf(term, i + 1);
                if (end < 0) break;
                tokens.add(text.substring(i, end + 1));
                i = end + 1;
            } else {
                int end = i;
                while (end < n && text.charAt(end) > 32
                        && !(end + 1 < n && text.charAt(end) == '/' && (text.charAt(end + 1) == '/' || text.charAt(end + 1) == '*'))) {
                    end++;
                }
                tokens.add(text.substring(i, end));
                i = end;
            }
        }
        return tokens;
    }

    /** 把 {@code <n::key>} 解析为文本；不是引用或解析失败时原样返回（去掉反引号）。 */
    static String resolve(PvfService pvf, String token) {
        if (token == null) return "";
        String t = token.trim();
        if (t.startsWith("<") && t.contains("::")) {
            String r = pvf.resolveLink(t);
            return r == null ? "" : r;
        }
        return unquote(t);
    }

    /** 路径小写、正斜杠、去前导斜杠。 */
    static String norm(String p) {
        return PvfArchive.normalize(p == null ? "" : p);
    }
}
