package com.dnfcn.server.web.admin;

import com.dnfcn.server.log.CrashReportService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 控制台：客户端崩溃与诊断日志查询、详情、删除、清空。
 */
@RestController
@RequestMapping("/api/admin/crashes")
@RequireRole(1)
public class CrashAdminController {

    private final CrashReportService crashes;
    private final ApiSupport api;

    public CrashAdminController(CrashReportService crashes, ApiSupport api) {
        this.crashes = crashes;
        this.api = api;
    }

    @GetMapping
    public Map<String, Object> list(@RequestParam(defaultValue = "1") int page,
                                    @RequestParam(defaultValue = "50") int size,
                                    @RequestParam(required = false) String q) {
        return crashes.list(page, size, q);
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) {
        return crashes.get(id);
    }

    @RequireRole(2)
    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable long id, HttpServletRequest req) {
        crashes.delete(id);
        api.audit(req, "删除崩溃日志", "#" + id, null);
        return Map.of("ok", true);
    }

    @RequireRole(2)
    @PostMapping("/clear")
    public Map<String, Object> clear(HttpServletRequest req) {
        int removed = crashes.clear();
        api.audit(req, "清空崩溃日志", "client_crash_reports", "共删除 " + removed + " 条");
        return Map.of("ok", true, "removed", removed);
    }
}
