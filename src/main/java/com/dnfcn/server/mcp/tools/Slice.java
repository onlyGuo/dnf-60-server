package com.dnfcn.server.mcp.tools;

import java.util.LinkedHashMap;
import java.util.Map;

/** 长文本分段返回：content 只保留 [offset, offset+maxChars)，并给出 totalChars / nextOffset。 */
final class Slice {

    private Slice() {}

    static Map<String, Object> text(Map<String, Object> src, String key, int offset, int maxChars) {
        Map<String, Object> m = new LinkedHashMap<>(src);
        Object v = src.get(key);
        if (!(v instanceof String s)) return m;
        int from = Math.min(Math.max(0, offset), s.length());
        int to = Math.min(s.length(), from + Math.max(1, maxChars));
        m.put(key, s.substring(from, to));
        m.put("totalChars", s.length());
        m.put("offset", from);
        m.put("truncated", from > 0 || to < s.length());
        m.put("nextOffset", to < s.length() ? to : null);
        return m;
    }
}
