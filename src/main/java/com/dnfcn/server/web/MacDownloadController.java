package com.dnfcn.server.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * macOS 客户端（DMG，含登录器、A12 补丁与 Wine 运行环境）公开下载接口。
 * 独立于 Windows 补丁与安装器接口，不影响原有服务端配置与 Windows 客户端。
 */
@RestController
public class MacDownloadController {

    public static final String MAC_DMG = "DNF60-macOS.dmg";
    private static final MediaType DMG = MediaType.parseMediaType("application/x-apple-diskimage");

    private final Path launcherDir;
    private final Map<String, String> shaCache = new ConcurrentHashMap<>();

    public MacDownloadController(@Value("${dnf.paths.launcher:launcher/dist}") String launcherDir) {
        this.launcherDir = Path.of(launcherDir).toAbsolutePath().normalize();
    }

    public Path macDmgPath() {
        return launcherDir.resolve(MAC_DMG);
    }

    @GetMapping("/api/patch/mac")
    public Map<String, Object> macInfo() {
        Path p = macDmgPath();
        Map<String, Object> m = new LinkedHashMap<>();
        boolean exists = Files.isRegularFile(p);
        m.put("available", exists);
        m.put("filename", MAC_DMG);
        m.put("url", "/download/mac.dmg");
        if (exists) {
            try {
                long size = Files.size(p);
                long mtime = Files.getLastModifiedTime(p).toMillis();
                String stamp = size + ":" + mtime;
                String sha = shaCache.get(stamp);
                if (sha == null) {
                    sha = sha256(p);
                    shaCache.clear();
                    shaCache.put(stamp, sha);
                }
                m.put("size", size);
                m.put("sha256", sha);
            } catch (IOException ignored) {
            }
        }
        return m;
    }

    @GetMapping({"/download/mac.dmg", "/download/DNF60-macOS.dmg"})
    public ResponseEntity<FileSystemResource> download() {
        Path p = macDmgPath();
        if (!Files.isRegularFile(p)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "服务器暂未提供 macOS 客户端安装包");
        }
        return ResponseEntity.ok()
                .contentType(DMG)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(MAC_DMG, StandardCharsets.UTF_8).build().toString())
                .body(new FileSystemResource(p));
    }

    private static String sha256(Path p) throws IOException {
        try (InputStream in = Files.newInputStream(p)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) md.update(buf, 0, n);
            return HexFormat.of().formatHex(md.digest());
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException(e);
        }
    }
}
