package com.dnfcn.server.mcp;

import com.dnfcn.server.auth.AuthService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * MCP 访问令牌（表 mcp_tokens）：创建、列表、启停、删除、校验。
 * <p>
 * 令牌明文形如 {@code dnfmcp_<40 位十六进制>}，只在创建时返回一次；库中保存 SHA-256 与前 14 个字符（用于辨认）。
 * 每次 /mcp 请求都按哈希查库校验，所以停用、删除、过期立即生效。
 */
@Service
public class McpTokenService {

    public static final String READONLY = "readonly";
    public static final String FULL = "full";
    /** 令牌名称：字母、数字、汉字、下划线、点、横线，1~28 个字符（审计操作人 mcp:名称 不超过 32）。 */
    private static final Pattern NAME = Pattern.compile("^[\\p{L}\\p{N}_.\\-]{1,28}$");
    private static final String PREFIX = "dnfmcp_";
    /** 最后使用时间的更新间隔，避免每个请求都写库。 */
    private static final long TOUCH_INTERVAL_MS = 60_000;

    private final JdbcTemplate jdbc;
    private final SecureRandom random = new SecureRandom();
    private final Map<Long, Long> lastTouch = new ConcurrentHashMap<>();

    /** 已通过校验的 MCP 调用方。 */
    public record Principal(long tokenId, String name, String permission, String createdBy, long createdById, long expiresAt) {
        public boolean full() { return FULL.equals(permission); }

        /** 审计日志与「修改人」字段使用的操作人名称。 */
        public String operator() { return "mcp:" + name; }

        /**
         * 交给现有控制器使用的身份：用户名 mcp:名称；full 等同超级管理员（2），readonly 等同 GM（1）；
         * 账号 id 沿用创建人，使「不能修改/删除自己」等校验对令牌同样生效。
         */
        public AuthService.Token asWebToken() {
            return new AuthService.Token("mcp#" + tokenId, createdById, operator(), full() ? AuthService.ROLE_ADMIN : AuthService.ROLE_GM,
                    expiresAt == 0 ? Long.MAX_VALUE : expiresAt);
        }
    }

    public McpTokenService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // =====================================================================
    // 管理
    // =====================================================================

    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : jdbc.queryForList("SELECT * FROM mcp_tokens ORDER BY id DESC")) out.add(view(r));
        return out;
    }

    public Map<String, Object> get(long id) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM mcp_tokens WHERE id = ?", id);
        if (l.isEmpty()) throw new IllegalArgumentException("MCP 令牌不存在: " + id);
        return view(l.get(0));
    }

    /** 创建令牌，返回视图 + 明文 token（只此一次）。 */
    public Map<String, Object> create(String name, String permission, Integer expiresDays, AuthService.Token creator) {
        String n = name == null ? "" : name.trim();
        if (!NAME.matcher(n).matches()) throw new IllegalArgumentException("令牌名称需为 1~28 个字符，只能包含字母、数字、汉字、下划线、点、横线");
        String perm = permission == null || permission.isBlank() ? READONLY : permission.trim().toLowerCase();
        if (!READONLY.equals(perm) && !FULL.equals(perm)) throw new IllegalArgumentException("权限只能是 readonly（只读）或 full（完全）");
        if (expiresDays != null && (expiresDays < 1 || expiresDays > 3650)) throw new IllegalArgumentException("有效天数需为 1~3650，留空表示永不过期");
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM mcp_tokens WHERE name = ?", Integer.class, n);
        if (dup != null && dup > 0) throw new IllegalArgumentException("令牌名称已存在: " + n);
        byte[] b = new byte[20];
        random.nextBytes(b);
        String token = PREFIX + HexFormat.of().formatHex(b);
        Timestamp expires = expiresDays == null ? null : Timestamp.valueOf(LocalDateTime.now().plusDays(expiresDays));
        jdbc.update("""
                INSERT INTO mcp_tokens (name, token_hash, token_prefix, permission, created_by, created_by_id, expires_at, enabled)
                VALUES (?,?,?,?,?,?,?,1)""",
                n, sha256(token), token.substring(0, 14), perm, creator == null ? null : creator.username(),
                creator == null ? null : creator.accountId(), expires);
        Long id = jdbc.queryForObject("SELECT id FROM mcp_tokens WHERE name = ?", Long.class, n);
        Map<String, Object> m = get(id == null ? 0 : id);
        m.put("token", token);
        return m;
    }

    public Map<String, Object> setEnabled(long id, boolean enabled) {
        get(id);
        jdbc.update("UPDATE mcp_tokens SET enabled = ? WHERE id = ?", enabled ? 1 : 0, id);
        return get(id);
    }

    public Map<String, Object> delete(long id) {
        Map<String, Object> old = get(id);
        jdbc.update("DELETE FROM mcp_tokens WHERE id = ?", id);
        lastTouch.remove(id);
        return old;
    }

    private static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        long expires = millis(r.get("expires_at"));
        m.put("id", ((Number) r.get("id")).longValue());
        m.put("name", r.get("name"));
        m.put("prefix", r.get("token_prefix") + "…");
        m.put("permission", r.get("permission"));
        m.put("createdBy", r.get("created_by"));
        m.put("createdAt", nullIfZero(millis(r.get("created_at"))));
        m.put("lastUsedAt", nullIfZero(millis(r.get("last_used_at"))));
        m.put("lastUsedIp", r.get("last_used_ip"));
        m.put("expiresAt", nullIfZero(expires));
        m.put("expired", expires != 0 && expires < System.currentTimeMillis());
        m.put("enabled", ((Number) r.get("enabled")).intValue() != 0);
        return m;
    }

    // =====================================================================
    // 校验
    // =====================================================================

    /** 校验 Bearer 令牌：不存在、停用、过期都返回 null。成功时（节流）更新最后使用时间与 IP。 */
    public Principal verify(String token, String ip) {
        if (token == null || token.isBlank() || token.length() > 128) return null;
        List<Map<String, Object>> l = jdbc.queryForList("SELECT * FROM mcp_tokens WHERE token_hash = ?", sha256(token.trim()));
        if (l.isEmpty()) return null;
        Map<String, Object> r = l.get(0);
        if (((Number) r.get("enabled")).intValue() == 0) return null;
        long expires = millis(r.get("expires_at"));
        if (expires != 0 && expires < System.currentTimeMillis()) return null;
        long id = ((Number) r.get("id")).longValue();
        long now = System.currentTimeMillis();
        Long prev = lastTouch.get(id);
        if (prev == null || now - prev >= TOUCH_INTERVAL_MS) {
            lastTouch.put(id, now);
            jdbc.update("UPDATE mcp_tokens SET last_used_at = NOW(), last_used_ip = ? WHERE id = ?", ip, id);
        }
        Object cid = r.get("created_by_id");
        return new Principal(id, (String) r.get("name"), (String) r.get("permission"), (String) r.get("created_by"),
                cid == null ? 0 : ((Number) cid).longValue(), expires);
    }

    public static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static long millis(Object ts) {
        if (ts instanceof Timestamp t) return t.getTime();
        if (ts instanceof LocalDateTime ldt) return ldt.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        return 0;
    }

    private static Long nullIfZero(long v) {
        return v == 0 ? null : v;
    }
}
