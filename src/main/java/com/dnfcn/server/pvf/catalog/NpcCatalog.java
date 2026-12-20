package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptExposed;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * NPC 与 NPC 商店目录 {@code pvf.npcs}：npc/npc.lst → .npc（名称、[role]）与 itemshop/itemshop.lst → .shp（出售列表）。
 * C# 购买逻辑（HandleBuyItem）按物品 [price] 扣金币，这里补充 PVF 商店清单，供脚本校验“该 NPC 是否出售此物品”。
 * 首次访问时解析并缓存。
 */
@ScriptExposed
public final class NpcCatalog {

    private final PvfService pvf;
    private volatile Map<Integer, NpcDef> npcs;
    private volatile Map<Integer, ShopDef> shops;

    public NpcCatalog(PvfService pvf) {
        this.pvf = pvf;
    }

    private Map<Integer, NpcDef> npcs() {
        Map<Integer, NpcDef> m = npcs;
        if (m != null) return m;
        synchronized (this) {
            if (npcs == null) {
                Map<Integer, NpcDef> out = new TreeMap<>();
                for (var e : pvf.lst("npc/npc.lst").entrySet()) {
                    String text = PvfText.read(pvf, e.getValue());
                    if (text == null) continue;
                    Map<String, List<String>> f = DungeonCatalog.fields(text);
                    String name = first(f.get("[name]"));
                    String field = first(f.get("[field name]"));
                    List<String> roles = new ArrayList<>();
                    int shop = -1;
                    List<String> r = f.get("[role]");
                    if (r != null) {
                        for (int i = 0; i < r.size(); i++) {
                            String t = PvfText.unquote(r.get(i));
                            if (!t.startsWith("[")) continue;
                            String role = t.substring(1, t.length() - 1);
                            roles.add(role);
                            if (role.equals("item shop") && i + 1 < r.size()) {
                                Integer v = PvfText.toInt(r.get(i + 1));
                                if (v != null) shop = v;
                            }
                        }
                    }
                    int id = e.getKey().intValue();
                    out.put(id, new NpcDef(id, name, field, e.getValue(), roles, shop));
                }
                npcs = Collections.unmodifiableMap(out);
            }
            return npcs;
        }
    }

    private String first(List<String> l) {
        return l == null || l.isEmpty() ? "" : PvfText.resolve(pvf, l.get(0));
    }

    private Map<Integer, ShopDef> shops() {
        Map<Integer, ShopDef> m = shops;
        if (m != null) return m;
        synchronized (this) {
            if (shops == null) {
                Map<Integer, ShopDef> out = new TreeMap<>();
                for (var e : pvf.lst("itemshop/itemshop.lst").entrySet()) {
                    String text = PvfText.read(pvf, e.getValue());
                    if (text == null) continue;
                    Map<String, List<String>> f = DungeonCatalog.fields(text);
                    Integer npc = f.containsKey("[npc]") && !f.get("[npc]").isEmpty() ? PvfText.toInt(f.get("[npc]").get(0)) : null;
                    String type = f.containsKey("[type]") && !f.get("[type]").isEmpty() ? PvfText.unquote(f.get("[type]").get(0)) : "";
                    List<Long> items = new ArrayList<>();
                    List<List<Long>> groups = new ArrayList<>();
                    List<Long> cur = new ArrayList<>();
                    List<String> sell = f.get("[sell item]");
                    if (sell != null) {
                        for (String s : sell) {
                            Long v = PvfText.toLong(s);
                            if (v == null) continue;
                            if (v < 0) {
                                if (!cur.isEmpty()) groups.add(List.copyOf(cur));
                                cur.clear();
                            } else {
                                items.add(v);
                                cur.add(v);
                            }
                        }
                    }
                    if (!cur.isEmpty()) groups.add(List.copyOf(cur));
                    int id = e.getKey().intValue();
                    out.put(id, new ShopDef(id, e.getValue(), npc == null ? -1 : npc, type.startsWith("[") ? type.substring(1, type.length() - 1) : type,
                            items, groups, first(f.get("[message]"))));
                }
                shops = Collections.unmodifiableMap(out);
            }
            return shops;
        }
    }

    /** NPC 定义，不存在返回 null。 */
    public NpcDef get(int id) { return npcs().get(id); }

    /** 全部 NPC。 */
    public List<NpcDef> all() { return List.copyOf(npcs().values()); }

    /** 商店定义（itemshop.lst 编号），不存在返回 null。 */
    public ShopDef shop(int shopId) { return shops().get(shopId); }

    /** 全部商店。 */
    public List<ShopDef> allShops() { return List.copyOf(shops().values()); }

    /** NPC 的商店（[role] `[item shop]` N），没有返回 null。 */
    public ShopDef shopOfNpc(int npcId) {
        NpcDef n = get(npcId);
        return n == null || n.shopId < 0 ? null : shop(n.shopId);
    }

    /** NPC 是否出售物品 itemId。 */
    public boolean npcSells(int npcId, long itemId) {
        ShopDef s = shopOfNpc(npcId);
        return s != null && s.items.contains(itemId);
    }

    /** NPC 定义。 */
    @ScriptExposed
    public static final class NpcDef {
        /** NPC 编号（npc.lst）。 */
        public final int id;
        /** 中文名。 */
        public final String name;
        /** 场景显示名（[field name]）。 */
        public final String fieldName;
        /** .npc 路径。 */
        public final String path;
        /** [role] 角色（去括号，如 "item shop"、"repair"）。 */
        public final List<String> roles;
        /** 商店编号（itemshop.lst），-1 无。 */
        public final int shopId;

        NpcDef(int id, String name, String fieldName, String path, List<String> roles, int shopId) {
            this.id = id;
            this.name = name;
            this.fieldName = fieldName;
            this.path = path;
            this.roles = List.copyOf(roles);
            this.shopId = shopId;
        }
    }

    /** NPC 商店（.shp）。 */
    @ScriptExposed
    public static final class ShopDef {
        /** 商店编号（itemshop.lst）。 */
        public final int id;
        /** .shp 路径。 */
        public final String path;
        /** [NPC] 所属 NPC 编号，-1 无。 */
        public final int npcId;
        /** [type]（去括号，如 "etc shop"、"weapon shop"）。 */
        public final String type;
        /** [sell item] 全部物品编号（去掉 -1 分隔符）。 */
        public final List<Long> items;
        /** 按 -1 分隔的分组（客户端商店页内的分段）。 */
        public final List<List<Long>> groups;
        /** [message] 商店消息。 */
        public final String message;

        ShopDef(int id, String path, int npcId, String type, List<Long> items, List<List<Long>> groups, String message) {
            this.id = id;
            this.path = path;
            this.npcId = npcId;
            this.type = type;
            this.items = List.copyOf(items);
            this.groups = List.copyOf(groups);
            this.message = message;
        }
    }
}
