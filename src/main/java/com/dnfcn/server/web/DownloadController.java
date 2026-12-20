package com.dnfcn.server.web;

import com.dnfcn.server.mcp.McpContent;
import com.dnfcn.server.update.PatchService;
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
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/**
 * 补丁下载（门户「下载」页，公开）。安装器与登录器原样分发；ini 地址来自服务器设置。见 {@link PatchService}。
 */
@RestController
public class DownloadController {

    private static final MediaType ZIP = MediaType.parseMediaType("application/zip");

    private final PatchService patch;
    private final McpContent mcpContent;

    public DownloadController(PatchService patch, McpContent mcpContent) {
        this.patch = patch;
        this.mcpContent = mcpContent;
    }

    /** AI Agent 技能包（agent-skill/dnf60-server-admin，解压到 ~/.claude/skills/ 等目录使用），公开下载。 */
    @GetMapping("/download/agent-skill.zip")
    public ResponseEntity<StreamingResponseBody> agentSkill() {
        if (mcpContent.skillFiles().isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "服务端没有打包 Agent Skill");
        return attachment(mcpContent::writeSkillZip, McpContent.SKILL_NAME + ".zip");
    }

    /** 补丁信息：服务器名称/地址、登录器与安装器的大小和 SHA-256、补丁文件清单。 */
    @GetMapping("/api/patch/info")
    public Map<String, Object> info() {
        return patch.info();
    }

    @GetMapping("/download/launcher.exe")
    public ResponseEntity<FileSystemResource> launcher() {
        return exe(patch.launcherPath(), PatchService.LAUNCHER, "登录器");
    }

    @GetMapping("/download/installer.exe")
    public ResponseEntity<FileSystemResource> installer() {
        return exe(patch.installerPath(), PatchService.INSTALLER, "补丁安装器");
    }

    /** 主推下载：安装器（原样）+ server.ini + 安装说明。 */
    @GetMapping("/download/patch.zip")
    public ResponseEntity<StreamingResponseBody> zip() {
        if (!patch.installerAvailable()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "服务器缺少补丁安装器，请联系管理员构建 launcher 工程");
        return attachment(patch::writeInstallerZip, "DNF60怀旧服补丁.zip");
    }

    /** 离线完整补丁：修复文件 + 登录器 + launcher.ini + 说明。 */
    @GetMapping("/download/patch-full.zip")
    public ResponseEntity<StreamingResponseBody> fullZip() {
        return attachment(patch::writeFullZip, "DNF60怀旧服离线完整补丁.zip");
    }

    /** 旧地址：跳转到 patch.zip（不再提供自解压 exe）。 */
    @GetMapping("/download/patch.exe")
    public ResponseEntity<Void> legacyExe() {
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create("/download/patch.zip")).build();
    }

    private static ResponseEntity<FileSystemResource> exe(Path p, String name, String what) {
        if (!Files.isRegularFile(p)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "服务器缺少" + what + " " + name + "，请联系管理员构建 launcher 工程");
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .body(new FileSystemResource(p));
    }

    private static ResponseEntity<StreamingResponseBody> attachment(StreamingResponseBody body, String name) {
        return ResponseEntity.ok()
                .contentType(ZIP)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .body(body);
    }
}
