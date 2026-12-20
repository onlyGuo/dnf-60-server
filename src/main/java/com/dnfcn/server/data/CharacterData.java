package com.dnfcn.server.data;

import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 一个角色的完整存档（主表 + 全部子表 + 扩展 kv），选择角色时整体载入。
 * <p>
 * 脚本中 {@code s.ch} 即本对象：
 * <ul>
 *   <li>{@code s.ch.gold}、{@code s.ch.level} … 直接读写 characters 表字段</li>
 *   <li>{@code s.ch.items} 物品（键 [space, slot]）</li>
 *   <li>{@code s.ch.skills} 技能（键 [tree, skillId]）</li>
 *   <li>{@code s.ch.quests} 任务（键 [questId]）</li>
 *   <li>{@code s.ch.flags} 标志位（键 [kind 编号, flagId]，kind 为字符串时用 flags 专用 API）</li>
 *   <li>{@code s.ch.dungeons} 副本进度（键 [dungeonId]）</li>
 *   <li>{@code s.ch.kv} 扩展 JSON 存储</li>
 * </ul>
 */
public final class CharacterData implements ProxyObject {

    private static final Set<String> SPECIAL = Set.of("items", "skills", "quests", "flags", "dungeons", "kv", "row");

    private final TrackedRow row;
    private final RowSet items;
    private final RowSet skills;
    private final RowSet quests;
    private final FlagSet flags;
    private final RowSet dungeons;
    private final KvStore kv;

    public CharacterData(TrackedRow row, RowSet items, RowSet skills, RowSet quests, FlagSet flags, RowSet dungeons, KvStore kv) {
        this.row = row;
        this.items = items;
        this.skills = skills;
        this.quests = quests;
        this.flags = flags;
        this.dungeons = dungeons;
        this.kv = kv;
    }

    public long id() { return row.getLong("id"); }
    public long accountId() { return row.getLong("account_id"); }
    public String name() { return row.getString("name"); }
    public TrackedRow row() { return row; }
    public RowSet items() { return items; }
    public RowSet skills() { return skills; }
    public RowSet quests() { return quests; }
    public FlagSet flags() { return flags; }
    public RowSet dungeons() { return dungeons; }
    public KvStore kv() { return kv; }

    public boolean isDirty() {
        return row.isDirty() || items.isDirty() || skills.isDirty() || quests.isDirty()
                || flags.rows().isDirty() || dungeons.isDirty() || kv.isDirty();
    }

    // ---------------- ProxyObject ----------------

    @Override
    public Object getMember(String key) {
        return switch (key) {
            case "items" -> items;
            case "skills" -> skills;
            case "quests" -> quests;
            case "flags" -> flags;
            case "dungeons" -> dungeons;
            case "kv" -> kv;
            case "row" -> row;
            default -> row.getMember(key);
        };
    }

    @Override
    public Object getMemberKeys() {
        List<Object> keys = new ArrayList<>(row.meta().camelNames());
        keys.addAll(SPECIAL);
        return ProxyArray.fromList(keys);
    }

    @Override
    public boolean hasMember(String key) {
        return SPECIAL.contains(key) || row.hasMember(key);
    }

    @Override
    public void putMember(String key, Value value) {
        if (SPECIAL.contains(key)) throw new UnsupportedOperationException("不能替换 " + key);
        if ("id".equals(key) || "accountId".equals(key)) throw new UnsupportedOperationException("不能修改主键字段 " + key);
        row.putMember(key, value);
    }

    @Override
    public String toString() {
        return "Character#" + id() + "(" + name() + ")";
    }
}
