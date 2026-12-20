package com.dnfcn.server.data;

import org.graalvm.polyglot.Value;
import org.graalvm.polyglot.proxy.ProxyArray;
import org.graalvm.polyglot.proxy.ProxyObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 账号存档：accounts 行 + 客户端设置 + 扩展 kv。脚本中为 {@code s.account}。
 * 点券（cera）属于账号，所有角色共享。
 */
public final class AccountData implements ProxyObject {

    private static final Set<String> SPECIAL = Set.of("settings", "kv", "isGm", "isAdmin");
    private static final Set<String> READONLY = Set.of("id", "username", "passwordHash", "role", "status");

    private final TrackedRow row;
    private final TrackedRow settings;
    private final KvStore kv;

    public AccountData(TrackedRow row, TrackedRow settings, KvStore kv) {
        this.row = row;
        this.settings = settings;
        this.kv = kv;
    }

    public long id() { return row.getLong("id"); }
    public String username() { return row.getString("username"); }
    public int role() { return row.getInt("role"); }
    public boolean isGm() { return role() >= 1; }
    public TrackedRow row() { return row; }
    public TrackedRow settings() { return settings; }
    public KvStore kv() { return kv; }

    public boolean isDirty() { return row.isDirty() || settings.isDirty() || kv.isDirty(); }

    @Override
    public Object getMember(String key) {
        return switch (key) {
            case "settings" -> settings;
            case "kv" -> kv;
            case "isGm" -> isGm();
            case "isAdmin" -> role() >= 2;
            case "passwordHash" -> null;
            default -> row.getMember(key);
        };
    }

    @Override
    public Object getMemberKeys() {
        List<Object> keys = new ArrayList<>(row.meta().camelNames());
        keys.remove("passwordHash");
        keys.addAll(SPECIAL);
        return ProxyArray.fromList(keys);
    }

    @Override
    public boolean hasMember(String key) {
        return SPECIAL.contains(key) || row.hasMember(key);
    }

    @Override
    public void putMember(String key, Value value) {
        if (SPECIAL.contains(key) || READONLY.contains(key))
            throw new UnsupportedOperationException("脚本不能修改账号字段 " + key + "（请在控制台操作）");
        row.putMember(key, value);
    }
}
