package com.dnfcn.server.pvf;

import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;

/**
 * 文本格式 PVF 脚本（.equ / .stk / .qst / .dgn / .map / .chr / .skl / .etc / .twn …）的解析结果。
 * <p>
 * 词法：{@code [tag]} / {@code [/tag]} 标签、反引号字符串、{@code <n::key>} 字符串引用、数字、
 * {@code //} 行注释。出现过 {@code [/tag]} 的标签按块处理，内部标签成为子节点。
 */
@ScriptExposed
public final class PvfScript {

    /** 源文件路径（小写）。 */
    public final String path;
    /** 顶层标签，按出现顺序。 */
    public final List<PvfNode> sections;

    private final Map<String, List<PvfNode>> index = new HashMap<>();

    PvfScript(String path, List<PvfNode> sections) {
        this.path = path;
        this.sections = sections;
        for (PvfNode n : sections) index.computeIfAbsent(n.name, k -> new ArrayList<>()).add(n);
    }

    static String norm(String tag) {
        String t = tag.trim();
        if (t.startsWith("[") && t.endsWith("]")) t = t.substring(1, t.length() - 1);
        return t.trim().toLowerCase(Locale.ROOT);
    }

    /** 是否包含顶层标签。 */
    public boolean has(String tag) { return index.containsKey(norm(tag)); }

    /** 第一个顶层标签，不存在返回 null。 */
    public PvfNode get(String tag) {
        List<PvfNode> l = index.get(norm(tag));
        return l == null ? null : l.get(0);
    }

    /** 全部同名顶层标签。 */
    public List<PvfNode> all(String tag) {
        List<PvfNode> l = index.get(norm(tag));
        return l == null ? new ArrayList<>() : new ArrayList<>(l);
    }

    /** 标签第 0 个值转整数。 */
    public long num(String tag, long def) {
        PvfNode n = get(tag);
        return n == null ? def : n.num(0, def);
    }

    public double dbl(String tag, double def) {
        PvfNode n = get(tag);
        return n == null ? def : n.dbl(0, def);
    }

    /** 标签第 0 个值转字符串。 */
    public String str(String tag, String def) {
        PvfNode n = get(tag);
        return n == null || n.values.isEmpty() ? def : n.str(0, def);
    }

    /** 标签全部值。 */
    public List<Object> values(String tag) {
        PvfNode n = get(tag);
        return n == null ? new ArrayList<>() : new ArrayList<>(n.values);
    }

    // ---------------- 解析 ----------------

    private enum T { OPEN, CLOSE, VALUE }

    private record Tok(T type, String tag, Object value) {}

    /**
     * @param resolver 解析 {@code <n::key>} 引用为文本的函数，可为 null
     */
    public static PvfScript parse(String path, String text, Function<String, String> resolver) {
        List<Tok> toks = tokenize(text, resolver);
        Map<String, Integer> closers = new HashMap<>();
        for (Tok t : toks) if (t.type == T.CLOSE) closers.merge(t.tag, 1, Integer::sum);

        List<PvfNode> root = new ArrayList<>();
        Deque<PvfNode> stack = new ArrayDeque<>();
        Map<String, Integer> openCount = new HashMap<>();
        PvfNode current = null;
        for (Tok t : toks) {
            switch (t.type) {
                case OPEN -> {
                    PvfNode n = new PvfNode(t.tag);
                    if (stack.isEmpty()) root.add(n); else stack.peek().children.add(n);
                    int remaining = closers.getOrDefault(t.tag, 0) - openCount.getOrDefault(t.tag, 0);
                    if (remaining > 0) {
                        stack.push(n);
                        openCount.merge(t.tag, 1, Integer::sum);
                    }
                    current = n;
                }
                case CLOSE -> {
                    // 弹栈直到对应标签（容忍不配对）
                    boolean found = false;
                    for (PvfNode n : stack) if (n.name.equals(t.tag)) { found = true; break; }
                    if (found) {
                        while (!stack.isEmpty()) {
                            PvfNode n = stack.pop();
                            openCount.merge(n.name, -1, Integer::sum);
                            closers.merge(n.name, -1, Integer::sum);
                            if (n.name.equals(t.tag)) break;
                        }
                    }
                    current = stack.peek();
                }
                case VALUE -> {
                    if (current != null) current.values.add(t.value);
                }
            }
        }
        return new PvfScript(path, root);
    }

    private static List<Tok> tokenize(String s, Function<String, String> resolver) {
        List<Tok> out = new ArrayList<>();
        int i = 0, n = s.length();
        while (i < n) {
            char c = s.charAt(i);
            if (Character.isWhitespace(c)) { i++; continue; }
            if (c == '/' && i + 1 < n && s.charAt(i + 1) == '/') {
                while (i < n && s.charAt(i) != '\n') i++;
                continue;
            }
            if (c == '`') {
                int j = s.indexOf('`', i + 1);
                if (j < 0) j = n;
                out.add(new Tok(T.VALUE, null, s.substring(i + 1, j)));
                i = j + 1;
                continue;
            }
            if (c == '[') {
                int j = s.indexOf(']', i + 1);
                int nl = s.indexOf('\n', i + 1);
                if (j > 0 && (nl < 0 || j < nl)) {
                    String inner = s.substring(i + 1, j).trim();
                    if (inner.startsWith("/")) out.add(new Tok(T.CLOSE, inner.substring(1).trim().toLowerCase(Locale.ROOT), null));
                    else out.add(new Tok(T.OPEN, inner.toLowerCase(Locale.ROOT), null));
                    i = j + 1;
                    continue;
                }
            }
            if (c == '<') {
                int j = s.indexOf('>', i + 1);
                int nl = s.indexOf('\n', i + 1);
                if (j > 0 && (nl < 0 || j < nl)) {
                    String raw = s.substring(i, j + 1);
                    String val = raw;
                    if (raw.contains("::") && resolver != null) {
                        String r = resolver.apply(raw);
                        if (r != null) val = r;
                    }
                    out.add(new Tok(T.VALUE, null, val));
                    i = j + 1;
                    continue;
                }
            }
            int j = i;
            while (j < n && !Character.isWhitespace(s.charAt(j)) && s.charAt(j) != '`' && s.charAt(j) != '[') {
                if (s.charAt(j) == '/' && j + 1 < n && s.charAt(j + 1) == '/') break;
                j++;
            }
            if (j == i) j = i + 1;
            String w = s.substring(i, j);
            out.add(new Tok(T.VALUE, null, number(w)));
            i = j;
        }
        return out;
    }

    private static Object number(String w) {
        try {
            if (w.matches("[-+]?\\d+")) return Long.parseLong(w);
            if (w.matches("[-+]?\\d*\\.\\d+([eE][-+]?\\d+)?|[-+]?\\d+\\.\\d*")) return Double.parseDouble(w);
        } catch (NumberFormatException ignored) {
            // fallthrough
        }
        return w;
    }
}
