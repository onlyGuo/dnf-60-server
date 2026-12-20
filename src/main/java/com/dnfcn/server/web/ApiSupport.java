package com.dnfcn.server.web;

import com.dnfcn.server.auth.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

/**
 * 控制器公共工具：当前操作者、审计日志、统一错误格式 {"error": "中文原因"}。
 */
@Component
@RestControllerAdvice
public class ApiSupport {

    private final JdbcTemplate jdbc;

    public ApiSupport(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public static AuthService.Token token(HttpServletRequest req) {
        Object t = req.getAttribute(WebConfig.ATTR_TOKEN);
        return t instanceof AuthService.Token tk ? tk : null;
    }

    public static AuthService.Token require(HttpServletRequest req) {
        AuthService.Token t = token(req);
        if (t == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        return t;
    }

    public static String clientIp(HttpServletRequest req) {
        String f = req.getHeader("X-Forwarded-For");
        if (f != null && !f.isBlank()) return f.split(",")[0].trim();
        return req.getRemoteAddr();
    }

    public void audit(HttpServletRequest req, String action, String target, String detail) {
        AuthService.Token t = token(req);
        audit(t == null ? "anonymous" : t.username(), clientIp(req), action, target, detail);
    }

    /** 不在请求线程中（后台任务）写审计日志。 */
    public void audit(String operator, String ip, String action, String target, String detail) {
        jdbc.update("INSERT INTO audit_log (operator, action, target, detail, ip) VALUES (?,?,?,?,?)",
                operator == null ? "anonymous" : operator, action, target,
                detail == null ? null : detail.length() > 4000 ? detail.substring(0, 4000) : detail, ip);
    }

    /** 当前操作者用户名（未登录为 anonymous）。 */
    public static String operator(HttpServletRequest req) {
        AuthService.Token t = token(req);
        return t == null ? "anonymous" : t.username();
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", String.valueOf(e.getMessage())));
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<Map<String, Object>> conflict(IllegalStateException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", String.valueOf(e.getMessage())));
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> status(ResponseStatusException e) {
        return ResponseEntity.status(e.getStatusCode()).body(Map.of("error", String.valueOf(e.getReason())));
    }

    @ExceptionHandler(org.springframework.dao.DataAccessException.class)
    public ResponseEntity<Map<String, Object>> db(org.springframework.dao.DataAccessException e) {
        Throwable root = e.getMostSpecificCause();
        return ResponseEntity.badRequest().body(Map.of("error", "数据库错误: " + root.getMessage()));
    }
}
