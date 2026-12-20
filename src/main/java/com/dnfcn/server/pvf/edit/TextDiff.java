package com.dnfcn.server.pvf.edit;

import java.util.ArrayList;
import java.util.List;

/**
 * 简单的按行 unified diff（去掉公共前后缀后对中间部分做 LCS；中间部分过大时整体视为替换）。
 * 只用于控制台展示待应用变更，不用于合并。
 */
public final class TextDiff {

    /** LCS 表格上限（行数乘积），超过时不做精细比对。 */
    private static final long MAX_CELLS = 4_000_000L;

    private TextDiff() {}

    /** 统计结果。 */
    public record Result(String unified, int added, int removed) {}

    public static Result diff(String a, String b, String nameA, String nameB) {
        List<String> x = lines(a), y = lines(b);
        int pre = 0;
        while (pre < x.size() && pre < y.size() && x.get(pre).equals(y.get(pre))) pre++;
        int suf = 0;
        while (suf < x.size() - pre && suf < y.size() - pre && x.get(x.size() - 1 - suf).equals(y.get(y.size() - 1 - suf))) suf++;
        List<String> mx = x.subList(pre, x.size() - suf), my = y.subList(pre, y.size() - suf);

        // 操作序列：' ' 相同、'-' 删除、'+' 新增（以 x/y 的绝对行号记录）
        List<int[]> ops = new ArrayList<>(); // {type, xIndex, yIndex}
        for (int i = 0; i < pre; i++) ops.add(new int[]{' ', i, i});
        if ((long) mx.size() * my.size() <= MAX_CELLS) {
            int n = mx.size(), m = my.size();
            int[][] dp = new int[n + 1][m + 1];
            for (int i = n - 1; i >= 0; i--) {
                for (int j = m - 1; j >= 0; j--) {
                    dp[i][j] = mx.get(i).equals(my.get(j)) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
                }
            }
            int i = 0, j = 0;
            while (i < n || j < m) {
                if (i < n && j < m && mx.get(i).equals(my.get(j))) {
                    ops.add(new int[]{' ', pre + i, pre + j});
                    i++;
                    j++;
                } else if (j < m && (i == n || dp[i][j + 1] >= dp[i + 1][j])) {
                    ops.add(new int[]{'+', pre + i, pre + j});
                    j++;
                } else {
                    ops.add(new int[]{'-', pre + i, pre + j});
                    i++;
                }
            }
        } else {
            for (int i = 0; i < mx.size(); i++) ops.add(new int[]{'-', pre + i, pre});
            for (int j = 0; j < my.size(); j++) ops.add(new int[]{'+', pre + mx.size(), pre + j});
        }
        for (int k = 0; k < suf; k++) ops.add(new int[]{' ', x.size() - suf + k, y.size() - suf + k});

        StringBuilder sb = new StringBuilder();
        sb.append("--- ").append(nameA).append('\n').append("+++ ").append(nameB).append('\n');
        int added = 0, removed = 0;
        int ctx = 3;
        int k = 0;
        while (k < ops.size()) {
            if (ops.get(k)[0] == ' ') {
                k++;
                continue;
            }
            int start = Math.max(0, k - ctx);
            int end = k;
            // 扩展到下一个距离超过 2*ctx 的相同段
            int lastChange = k;
            while (end < ops.size()) {
                if (ops.get(end)[0] != ' ') lastChange = end;
                else if (end - lastChange > 2 * ctx) break;
                end++;
            }
            end = Math.min(ops.size(), lastChange + ctx + 1);
            int xs = ops.get(start)[1], ys = ops.get(start)[2];
            int xl = 0, yl = 0;
            for (int t = start; t < end; t++) {
                int ty = ops.get(t)[0];
                if (ty != '+') xl++;
                if (ty != '-') yl++;
            }
            sb.append("@@ -").append(xs + 1).append(',').append(xl).append(" +").append(ys + 1).append(',').append(yl).append(" @@\n");
            for (int t = start; t < end; t++) {
                int[] op = ops.get(t);
                if (op[0] == ' ') sb.append(' ').append(x.get(op[1]));
                else if (op[0] == '-') {
                    sb.append('-').append(x.get(op[1]));
                    removed++;
                } else {
                    sb.append('+').append(y.get(op[2]));
                    added++;
                }
                sb.append('\n');
            }
            k = end;
        }
        return new Result(sb.toString(), added, removed);
    }

    private static List<String> lines(String s) {
        List<String> l = new ArrayList<>();
        if (s == null || s.isEmpty()) return l;
        for (String line : s.split("\r\n|\n|\r", -1)) l.add(line);
        if (!l.isEmpty() && l.get(l.size() - 1).isEmpty()) l.remove(l.size() - 1);
        return l;
    }
}
