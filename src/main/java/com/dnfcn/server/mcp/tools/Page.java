package com.dnfcn.server.mcp.tools;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 列表结果的分页包装：{ total, offset, limit, hasMore, items }。 */
final class Page {

    private Page() {}

    static Map<String, Object> of(List<?> all, int offset, int limit) {
        int from = Math.min(Math.max(0, offset), all.size());
        int to = Math.min(all.size(), from + Math.max(1, limit));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("total", all.size());
        m.put("offset", from);
        m.put("limit", limit);
        m.put("hasMore", to < all.size());
        m.put("items", all.subList(from, to));
        return m;
    }

    /** 不分页的列表（structuredContent 必须是对象）。 */
    static Map<String, Object> wrap(List<?> all) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("total", all.size());
        m.put("items", all);
        return m;
    }
}
