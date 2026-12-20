package com.dnfcn.server.script.api;

import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 全局对象 {@code pvf}：Script.pvf 原始访问 + 静态目录（{@code pvf.items}、{@code pvf.quests} …）。
 */
public final class JsPvf extends ApiObject {

    private final PvfCatalogs catalogs;

    public JsPvf(PvfService pvf, PvfCatalogs catalogs) {
        this.catalogs = catalogs;
        prop("loaded", pvf::isLoaded);
        prop("catalogNames", () -> ProxyArray.fromList(new ArrayList<>(catalogs.all().keySet())));
        fn("exists", a -> pvf.exists(str(a, 0)));
        fn("text", a -> pvf.text(str(a, 0)));
        fn("script", a -> pvf.script(str(a, 0)));
        fn("lst", a -> {
            Map<String, Object> m = new LinkedHashMap<>();
            pvf.lst(str(a, 0)).forEach((k, v) -> m.put(String.valueOf(k), v));
            return ProxyObject.fromMap(m);
        });
        fn("string", a -> pvf.string((int) num(a, 0), str(a, 1)));
        fn("resolve", a -> {
            String r = pvf.resolveLink(str(a, 0));
            return r == null ? str(a, 0) : r;
        });
    }

    @Override
    public Object getMember(String key) {
        Object c = catalogs.get(key);
        return c != null ? c : super.getMember(key);
    }

    @Override
    public boolean hasMember(String key) {
        return catalogs.get(key) != null || super.hasMember(key);
    }
}
