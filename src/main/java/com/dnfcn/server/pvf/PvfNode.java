package com.dnfcn.server.pvf;

import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.List;

/**
 * PVF 脚本中的一个标签段，例如 {@code [minimum level] 30} 或块状
 * {@code [usable job] `[fighter]` [/usable job]}。
 * <p>
 * values 为该标签后、下一个标签前的全部值（Long / Double / String），
 * 字符串引用 {@code <3::name_123>} 已解析为中文文本；块状标签的子标签在 children 中。
 */
@ScriptExposed
public final class PvfNode {

    /** 标签名（不含方括号，小写），如 "minimum level"。 */
    public final String name;
    /** 标签值。 */
    public final List<Object> values = new ArrayList<>();
    /** 子标签（仅块状标签）。 */
    public final List<PvfNode> children = new ArrayList<>();

    public PvfNode(String name) {
        this.name = name;
    }

    /** 值的个数。 */
    public int size() { return values.size(); }

    /** 第 i 个值转整数（不存在或非数字返回 def）。 */
    public long num(int i, long def) {
        if (i < 0 || i >= values.size()) return def;
        Object v = values.get(i);
        if (v instanceof Number n) return n.longValue();
        try {
            return Long.parseLong(v.toString().trim());
        } catch (NumberFormatException e) {
            return def;
        }
    }

    public long num(int i) { return num(i, 0); }

    /** 第 i 个值转浮点。 */
    public double dbl(int i, double def) {
        if (i < 0 || i >= values.size()) return def;
        Object v = values.get(i);
        if (v instanceof Number n) return n.doubleValue();
        try {
            return Double.parseDouble(v.toString().trim());
        } catch (NumberFormatException e) {
            return def;
        }
    }

    /** 第 i 个值转字符串。 */
    public String str(int i, String def) {
        if (i < 0 || i >= values.size()) return def;
        return String.valueOf(values.get(i));
    }

    public String str(int i) { return str(i, ""); }

    /** 全部数值（跳过非数字）。 */
    public List<Long> nums() {
        List<Long> out = new ArrayList<>();
        for (Object v : values) if (v instanceof Number n) out.add(n.longValue());
        return out;
    }

    /** 全部字符串值。 */
    public List<String> strs() {
        List<String> out = new ArrayList<>();
        for (Object v : values) out.add(String.valueOf(v));
        return out;
    }

    /** 第一个名为 child 的子标签。 */
    public PvfNode child(String child) {
        String n = PvfScript.norm(child);
        for (PvfNode c : children) if (c.name.equals(n)) return c;
        return null;
    }

    /** 全部名为 child 的子标签。 */
    public List<PvfNode> childrenOf(String child) {
        String n = PvfScript.norm(child);
        List<PvfNode> out = new ArrayList<>();
        for (PvfNode c : children) if (c.name.equals(n)) out.add(c);
        return out;
    }

    @Override
    public String toString() {
        return "[" + name + "] " + values + (children.isEmpty() ? "" : " {" + children.size() + " children}");
    }
}
