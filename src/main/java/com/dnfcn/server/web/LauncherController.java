package com.dnfcn.server.web;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.log.CrashReportService;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.GameFileService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 登录器接口：账号登录换票据、更新清单、差异比对、文件下载（支持 Range 断点续传）。
 */
@RestController
public class LauncherController {

    private final AuthService auth;
    private final ServerConfigService config;
    private final GameFileService files;
    private final ScriptStore store;
    private final CrashReportService crashes;

    public LauncherController(AuthService auth, ServerConfigService config, GameFileService files, ScriptStore store,
                              CrashReportService crashes) {
        this.auth = auth;
        this.config = config;
        this.files = files;
        this.store = store;
        this.crashes = crashes;
    }

    public record LoginReq(String username, String password) {}

    public record CheckReq(Map<String, String> files) {}

    @GetMapping("/api/launcher/config")
    public Map<String, Object> config() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("serverName", config.serverName());
        m.put("serverUrl", config.webUrl());
        // 对外 IP：域名模式下为定时解析的结果
        m.put("host", config.publicIp());
        m.put("bridgePort", config.bridgePort());
        m.put("manifestVersion", files.manifestVersion());
        m.put("exe", ScriptStore.defaultExeFor(store.activeVersion()));
        return m;
    }

    /**
     * 登录并签发启动票据。返回的 args 即客户端启动参数：99?host?port?账号?票据?0?...
     */
    @PostMapping("/api/launcher/login")
    public Map<String, Object> login(@RequestBody LoginReq r, HttpServletRequest req) {
        AuthService.Account a = auth.verify(r.username(), r.password());
        String ip = ApiSupport.clientIp(req);
        int port = config.bridgePort();
        String host = config.publicIp();
        if (host.isEmpty()) throw new IllegalStateException("服务器对外地址尚未解析成功，请稍后再试或联系管理员检查 DDNS 设置");
        AuthService.Ticket t = auth.issueTicket(a, ip);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("accountId", a.id());
        m.put("username", a.username());
        m.put("role", a.role());
        m.put("ticket", t.value());
        m.put("expiresAt", t.expiresAt());
        m.put("host", host);
        m.put("port", port);
        m.put("args", "99?" + host + "?" + port + "?" + a.username() + "?" + t.value() + "?0?0?0?0?0?0?0?0?0");
        return m;
    }

    @GetMapping("/api/update/manifest")
    public Map<String, Object> manifest() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (GameFileService.FileEntry e : files.manifest()) {
            Map<String, Object> f = new LinkedHashMap<>();
            f.put("path", e.path());
            f.put("size", e.size());
            f.put("sha256", e.sha256());
            f.put("required", e.required());
            list.add(f);
        }
        return Map.of("version", files.manifestVersion(), "scanning", files.isScanning(), "files", list);
    }

    /** 客户端提交本地文件哈希，返回需要下载的文件与地址。 */
    @PostMapping("/api/update/check")
    public Map<String, Object> check(@RequestBody CheckReq r) {
        List<Map<String, Object>> out = new ArrayList<>();
        long total = 0;
        for (GameFileService.Diff d : files.diff(r.files() == null ? Map.of() : r.files())) {
            Map<String, Object> f = new LinkedHashMap<>();
            f.put("path", d.path());
            f.put("size", d.size());
            f.put("sha256", d.sha256());
            f.put("reason", d.reason());
            f.put("url", "/api/update/file?path=" + URLEncoder.encode(d.path(), StandardCharsets.UTF_8));
            out.add(f);
            total += d.size();
        }
        return Map.of("version", files.manifestVersion(), "count", out.size(), "totalSize", total, "files", out);
    }

    /** 客户端崩溃或诊断日志上报（无需登录，按 IP 限流）。 */
    @PostMapping("/api/launcher/crash-report")
    public Map<String, Object> crashReport(@RequestBody CrashReportService.SubmitReq r, HttpServletRequest req) {
        return crashes.submit(r, ApiSupport.clientIp(req));
    }

    @GetMapping("/api/update/file")
    public ResponseEntity<FileSystemResource> file(@RequestParam String path) {
        String rel = GameFileService.normalize(path);
        if (GameFileService.ignored(rel) || files.entry(rel) == null) return ResponseEntity.notFound().build();
        Path p = files.resolve(rel);
        if (!Files.isRegularFile(p)) return ResponseEntity.notFound().build();
        GameFileService.FileEntry e = files.entry(rel);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.ETAG, "\"" + e.sha256() + "\"")
                .header("X-File-Sha256", e.sha256())
                .body(new FileSystemResource(p));
    }
}
