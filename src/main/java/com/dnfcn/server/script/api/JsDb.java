package com.dnfcn.server.script.api;

import com.dnfcn.server.data.GameRepository;
import com.dnfcn.server.data.JsValues;
import com.dnfcn.server.data.TrackedRow;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.time.temporal.TemporalAccessor;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 全局对象 {@code db}：角色列表/创建/删除等跨角色操作，以及直接 SQL（参数化）。
 * 当前角色存档请用 {@code s.ch}，它会自动落库。
 */
public final class JsDb extends ApiObject {

    public JsDb(GameRepository repo) {
        fn("characters", a -> ProxyArray.fromList(new ArrayList<>(repo.listCharacters(num(a, 0)))));
        fn("items", a -> ProxyArray.fromList(new ArrayList<>(repo.listItems(num(a, 0), (int) num(a, 1, 0)))));
        fn("nameExists", a -> repo.characterNameExists(str(a, 0)));
        fn("createCharacter", a -> repo.createCharacter(num(a, 0), JsValues.toMap(arg(a, 1))));
        fn("deleteCharacter", a -> { repo.softDeleteCharacter(num(a, 0)); return null; });
        fn("character", a -> {
            Map<String, Object> m = repo.characterSummary(num(a, 0));
            return m.isEmpty() ? null : rowProxy(m);
        });
        fn("query", a -> {
            List<Object> out = new ArrayList<>();
            for (Map<String, Object> r : repo.jdbc().queryForList(str(a, 0), javaArgs(a, 1))) out.add(rowProxy(r));
            return ProxyArray.fromList(out);
        });
        fn("queryOne", a -> {
            List<Map<String, Object>> l = repo.jdbc().queryForList(str(a, 0), javaArgs(a, 1));
            return l.isEmpty() ? null : rowProxy(l.get(0));
        });
        fn("exec", a -> repo.jdbc().update(str(a, 0), javaArgs(a, 1)));
        // 插入并返回自增主键
        fn("insert", a -> {
            String sql = str(a, 0);
            Object[] params = javaArgs(a, 1);
            org.springframework.jdbc.support.GeneratedKeyHolder kh = new org.springframework.jdbc.support.GeneratedKeyHolder();
            repo.jdbc().update(con -> {
                java.sql.PreparedStatement ps = con.prepareStatement(sql, java.sql.Statement.RETURN_GENERATED_KEYS);
                for (int i = 0; i < params.length; i++) ps.setObject(i + 1, params[i]);
                return ps;
            }, kh);
            Number k = kh.getKeyList().isEmpty() ? null : kh.getKey();
            return k == null ? 0L : k.longValue();
        });
        // 事务：回调内的 db.exec/insert/query 要么全部成功，要么在抛错时全部回滚
        fn("tx", a -> {
            org.graalvm.polyglot.Value cb = arg(a, 0);
            if (cb == null || !cb.canExecute()) throw new IllegalArgumentException("db.tx 需要一个函数参数");
            return repo.tx().execute(st -> {
                org.graalvm.polyglot.Value r = cb.execute();
                return r == null || r.isNull() ? null : com.dnfcn.server.data.JsValues.toJava(r);
            });
        });
    }

    private static ProxyObject rowProxy(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : r.entrySet()) {
            Object v = e.getValue();
            if (v instanceof TemporalAccessor || v instanceof java.util.Date) v = v.toString();
            if (v instanceof java.math.BigInteger bi) v = bi.longValue();
            if (v instanceof java.math.BigDecimal bd) v = bd.doubleValue();
            if (v instanceof Boolean b) v = b ? 1 : 0;
            m.put(e.getKey(), v);
        }
        return ProxyObject.fromMap(m);
    }

    /** 保留：TrackedRow 也可直接作为对象返回给脚本。 */
    static Object row(TrackedRow r) { return r; }
}
