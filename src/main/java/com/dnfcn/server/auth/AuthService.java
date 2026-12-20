package com.dnfcn.server.auth;

import com.dnfcn.server.config.DnfProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * 账号认证：注册、密码校验、Web 令牌、登录器票据。
 * <p>
 * 游戏客户端登录流程：登录器用账号密码调用 /api/launcher/login 换取一次性票据，
 * 以 {@code 99?host?port?账号?票据?...} 启动客户端；频道 LOGIN 包携带账号与票据，
 * 服务端在这里校验（同时兼容直接使用密码）。
 */
@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    /** 客户端启动参数用 ? 分隔，账号只允许字母数字下划线。 */
    public static final Pattern USERNAME = Pattern.compile("^[A-Za-z0-9_]{3,20}$");
    public static final int ROLE_PLAYER = 0, ROLE_GM = 1, ROLE_ADMIN = 2;

    private final JdbcTemplate jdbc;
    private final DnfProperties props;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(10);
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Token> tokens = new ConcurrentHashMap<>();
    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();

    /** Web 登录令牌。 */
    public record Token(String value, long accountId, String username, int role, long expiresAt) {}

    /** 登录器票据（一次性）。 */
    public record Ticket(String value, long accountId, String username, String ip, long expiresAt) {}

    public record Account(long id, String username, int role, int status, String banReason) {}

    public AuthService(JdbcTemplate jdbc, DnfProperties props) {
        this.jdbc = jdbc;
        this.props = props;
    }

    // ---------------- 账号 ----------------

    public Account find(String username) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT id, username, role, status, ban_reason FROM accounts WHERE username = ?", username);
        return l.isEmpty() ? null : toAccount(l.get(0));
    }

    public Account find(long id) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT id, username, role, status, ban_reason FROM accounts WHERE id = ?", id);
        return l.isEmpty() ? null : toAccount(l.get(0));
    }

    private static Account toAccount(Map<String, Object> r) {
        return new Account(((Number) r.get("id")).longValue(), (String) r.get("username"),
                ((Number) r.get("role")).intValue(), ((Number) r.get("status")).intValue(), (String) r.get("ban_reason"));
    }

    /** 注册账号，返回 id。 */
    public long register(String username, String password, int role) {
        if (username == null || !USERNAME.matcher(username).matches()) throw new IllegalArgumentException("账号需为 3~20 位字母、数字或下划线");
        validatePassword(password);
        if (find(username) != null) throw new IllegalArgumentException("账号已存在");
        jdbc.update("INSERT INTO accounts (username, password_hash, role, cera) VALUES (?, ?, ?, ?)",
                username, encoder.encode(password), role, props.getAuth().getInitialCera());
        Long id = jdbc.queryForObject("SELECT id FROM accounts WHERE username = ?", Long.class, username);
        return id == null ? 0 : id;
    }

    public static void validatePassword(String password) {
        if (password == null || password.length() < 6 || password.length() > 32) throw new IllegalArgumentException("密码长度需为 6~32 位");
        for (char c : password.toCharArray()) {
            if (c < 0x21 || c > 0x7E || c == '?' || c == '"') throw new IllegalArgumentException("密码只能包含可见 ASCII 字符，且不能含 ? 和 \"");
        }
    }

    public void setPassword(long accountId, String password) {
        validatePassword(password);
        jdbc.update("UPDATE accounts SET password_hash = ? WHERE id = ?", encoder.encode(password), accountId);
    }

    /** 校验账号密码，成功返回账号，失败抛出带中文原因的异常。 */
    public Account verify(String username, String password) {
        List<Map<String, Object>> l = jdbc.queryForList("SELECT id, username, role, status, ban_reason, password_hash FROM accounts WHERE username = ?", username);
        if (l.isEmpty() || password == null || !encoder.matches(password, (String) l.get(0).get("password_hash"))) {
            throw new IllegalArgumentException("账号或密码错误");
        }
        Account a = toAccount(l.get(0));
        if (a.status() != 0) throw new IllegalArgumentException("账号已被封禁" + (a.banReason() == null ? "" : "：" + a.banReason()));
        return a;
    }

    public void touchLogin(long accountId, String ip) {
        jdbc.update("UPDATE accounts SET last_login_at = NOW(), last_login_ip = ? WHERE id = ?", ip, accountId);
    }

    /** 首次启动时确保存在超级管理员。 */
    public void ensureAdmin() {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM accounts WHERE role >= 2", Integer.class);
        if (n != null && n > 0) return;
        String user = props.getAdmin().getUsername();
        String pass = props.getAdmin().getPassword();
        boolean generated = pass == null || pass.isBlank();
        if (generated) pass = randomHex(6);
        Account existing = find(user);
        if (existing != null) {
            jdbc.update("UPDATE accounts SET role = 2 WHERE id = ?", existing.id());
            setPassword(existing.id(), pass);
        } else {
            register(user, pass, ROLE_ADMIN);
        }
        log.warn("================================================================");
        log.warn(" 已创建超级管理员账号: {}  密码: {}{}", user, pass, generated ? "（随机生成，请登录后修改）" : "");
        log.warn("================================================================");
    }

    // ---------------- Web 令牌 ----------------

    public Token issueToken(Account a) {
        String v = randomHex(24);
        Token t = new Token(v, a.id(), a.username(), a.role(), System.currentTimeMillis() + props.getAuth().getTokenTtlHours() * 3600_000L);
        tokens.put(v, t);
        return t;
    }

    public Token token(String value) {
        if (value == null) return null;
        Token t = tokens.get(value);
        if (t == null) return null;
        if (t.expiresAt() < System.currentTimeMillis()) {
            tokens.remove(value);
            return null;
        }
        return t;
    }

    public void revokeToken(String value) {
        if (value != null) tokens.remove(value);
    }

    /** 角色或状态变化后让该账号的令牌失效。 */
    public void revokeAll(long accountId) {
        tokens.values().removeIf(t -> t.accountId() == accountId);
        tickets.values().removeIf(t -> t.accountId() == accountId);
    }

    // ---------------- 登录器票据 ----------------

    /** 签发游戏登录票据（16 位十六进制，可直接放进客户端启动参数的密码位）。 */
    public Ticket issueTicket(Account a, String ip) {
        tickets.values().removeIf(t -> t.expiresAt() < System.currentTimeMillis() || t.accountId() == a.id());
        String v = randomHex(8);
        Ticket t = new Ticket(v, a.id(), a.username(), ip, System.currentTimeMillis() + props.getAuth().getTicketTtlSeconds() * 1000L);
        tickets.put(v, t);
        return t;
    }

    /**
     * 频道登录校验：secret 可以是票据或账号密码。成功返回账号。
     * 票据可在有效期内重复用于同一账号（客户端切换频道会重新登录）。
     */
    public Account verifyGameLogin(String username, String secret, String ip) {
        Ticket t = secret == null ? null : tickets.get(secret);
        if (t != null && t.expiresAt() >= System.currentTimeMillis() && t.username().equalsIgnoreCase(username)) {
            Account a = find(t.accountId());
            if (a == null) throw new IllegalArgumentException("账号不存在");
            if (a.status() != 0) throw new IllegalArgumentException("账号已被封禁");
            // 延长有效期，支持换频道重连
            tickets.put(t.value(), new Ticket(t.value(), t.accountId(), t.username(), ip, System.currentTimeMillis() + props.getAuth().getTicketTtlSeconds() * 1000L));
            return a;
        }
        return verify(username, secret);
    }

    private String randomHex(int bytes) {
        byte[] b = new byte[bytes];
        random.nextBytes(b);
        return HexFormat.of().formatHex(b);
    }
}
