package com.dnfcn.server.web;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.DnfProperties;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** 门户 / 控制台登录、注册、个人信息。 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;
    private final DnfProperties props;
    private final JdbcTemplate jdbc;
    private final ApiSupport api;
    /** 简单的按 IP 限流：注册每小时 10 次，登录失败每 10 分钟 20 次。 */
    private final Map<String, long[]> registerHits = new ConcurrentHashMap<>();
    private final Map<String, long[]> loginFails = new ConcurrentHashMap<>();

    public AuthController(AuthService auth, DnfProperties props, JdbcTemplate jdbc, ApiSupport api) {
        this.auth = auth;
        this.props = props;
        this.jdbc = jdbc;
        this.api = api;
    }

    public record Credentials(String username, String password) {}

    public record PasswordChange(String oldPassword, String newPassword) {}

    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody Credentials c, HttpServletRequest req) {
        String ip = ApiSupport.clientIp(req);
        if (limited(loginFails, ip, 20, 600_000L)) throw new IllegalArgumentException("登录失败次数过多，请 10 分钟后再试");
        AuthService.Account a;
        try {
            a = auth.verify(c.username(), c.password());
        } catch (IllegalArgumentException e) {
            hit(loginFails, ip, 600_000L);
            throw e;
        }
        AuthService.Token t = auth.issueToken(a);
        auth.touchLogin(a.id(), ip);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("token", t.value());
        m.put("id", a.id());
        m.put("username", a.username());
        m.put("role", a.role());
        m.put("expiresAt", t.expiresAt());
        return m;
    }

    @PostMapping("/register")
    public Map<String, Object> register(@RequestBody Credentials c, HttpServletRequest req) {
        if (!props.getAuth().isAllowRegister()) throw new IllegalArgumentException("当前未开放注册");
        String ip = ApiSupport.clientIp(req);
        if (limited(registerHits, ip, 10, 3600_000L)) throw new IllegalArgumentException("注册过于频繁，请稍后再试");
        long id = auth.register(c.username(), c.password(), AuthService.ROLE_PLAYER);
        hit(registerHits, ip, 3600_000L);
        return Map.of("ok", true, "id", id);
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(HttpServletRequest req) {
        AuthService.Token t = ApiSupport.token(req);
        if (t != null) auth.revokeToken(t.value());
        return Map.of("ok", true);
    }

    @RequireRole(0)
    @GetMapping("/me")
    public Map<String, Object> me(HttpServletRequest req) {
        AuthService.Token t = ApiSupport.require(req);
        Map<String, Object> acc = jdbc.queryForMap(
                "SELECT id, username, role, status, cera, cera_point, created_at, last_login_at FROM accounts WHERE id = ?", t.accountId());
        List<Map<String, Object>> chars = jdbc.queryForList(
                "SELECT id, name, job, grow_type, level, gold, village, created_at, last_login_at FROM characters WHERE account_id = ? AND deleted = 0 ORDER BY display_order, slot, id", t.accountId());
        Map<String, Object> m = new LinkedHashMap<>(acc);
        m.put("characters", chars);
        return m;
    }

    @RequireRole(0)
    @PostMapping("/password")
    public Map<String, Object> password(@RequestBody PasswordChange p, HttpServletRequest req) {
        AuthService.Token t = ApiSupport.require(req);
        auth.verify(t.username(), p.oldPassword());
        auth.setPassword(t.accountId(), p.newPassword());
        auth.revokeAll(t.accountId());
        api.audit(req, "修改密码", t.username(), null);
        return Map.of("ok", true);
    }

    private static boolean limited(Map<String, long[]> m, String ip, int max, long windowMs) {
        long[] v = m.get(ip);
        if (v == null) return false;
        if (System.currentTimeMillis() - v[1] > windowMs) {
            m.remove(ip);
            return false;
        }
        return v[0] >= max;
    }

    private static void hit(Map<String, long[]> m, String ip, long windowMs) {
        m.compute(ip, (k, v) -> {
            long now = System.currentTimeMillis();
            if (v == null || now - v[1] > windowMs) return new long[]{1, now};
            v[0]++;
            return v;
        });
    }
}
