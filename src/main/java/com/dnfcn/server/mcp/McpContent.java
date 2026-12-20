package com.dnfcn.server.mcp;

import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * 随服务端打包的静态内容：docs/*.md（MCP 资源）与 Agent Skill（agent-skill/dnf60-server-admin，供下载与 MCP 资源）。
 * <p>
 * 构建时 Maven 把项目根的 docs/ 复制到 classpath 的 mcp-docs/、agent-skill/ 复制到 agent-skill/（见 pom.xml 的 copy-mcp-content）；
 * 运行时优先读 classpath，classpath 中没有时（未重新构建）退回工作目录下的同名目录。
 */
@Component
public class McpContent {

    public static final String SKILL_NAME = "dnf60-server-admin";

    private final PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();

    /** docs 下的 Markdown 文档：文件名 → 内容（按文件名排序）。 */
    public Map<String, String> docs() {
        Map<String, String> out = new TreeMap<>();
        for (Map.Entry<String, byte[]> e : load("mcp-docs", Path.of("docs")).entrySet()) {
            if (!e.getKey().contains("/") && e.getKey().toLowerCase().endsWith(".md")) out.put(e.getKey(), new String(e.getValue(), StandardCharsets.UTF_8));
        }
        return out;
    }

    /** Agent Skill 目录下的全部文件：相对路径（如 references/mcp-tools.md）→ 字节。 */
    public Map<String, byte[]> skillFiles() {
        return load("agent-skill/" + SKILL_NAME, Path.of("agent-skill", SKILL_NAME));
    }

    /** 把 Agent Skill 打成 zip（根目录为 dnf60-server-admin/），写入输出流。 */
    public void writeSkillZip(OutputStream os) throws IOException {
        Map<String, byte[]> files = skillFiles();
        if (files.isEmpty()) throw new IllegalStateException("服务端没有打包 Agent Skill（agent-skill/" + SKILL_NAME + "）");
        ZipOutputStream zip = new ZipOutputStream(os, StandardCharsets.UTF_8);
        for (Map.Entry<String, byte[]> e : files.entrySet()) {
            ZipEntry ze = new ZipEntry(SKILL_NAME + "/" + e.getKey());
            zip.putNextEntry(ze);
            zip.write(e.getValue());
            zip.closeEntry();
        }
        zip.finish();
        zip.flush();
    }

    private Map<String, byte[]> load(String classpathDir, Path fsDir) {
        Map<String, byte[]> out = new TreeMap<>();
        try {
            for (Resource r : resolver.getResources("classpath*:" + classpathDir + "/**")) {
                String url = r.getURL().toString();
                if (url.endsWith("/")) continue;
                int i = url.lastIndexOf(classpathDir + "/");
                if (i < 0) continue;
                String rel = URLDecoder.decode(url.substring(i + classpathDir.length() + 1), StandardCharsets.UTF_8);
                if (rel.isEmpty() || out.containsKey(rel)) continue;
                try (InputStream in = r.getInputStream()) {
                    out.put(rel, in.readAllBytes());
                } catch (IOException ignored) {
                    // 目录等不可读条目
                }
            }
        } catch (IOException ignored) {
            // classpath 中没有该目录
        }
        if (!out.isEmpty()) return out;
        Path dir = fsDir.toAbsolutePath().normalize();
        if (!Files.isDirectory(dir)) return out;
        try (Stream<Path> s = Files.walk(dir)) {
            for (Path p : s.filter(Files::isRegularFile).toList()) {
                out.put(dir.relativize(p).toString().replace('\\', '/'), Files.readAllBytes(p));
            }
        } catch (IOException ignored) {
            // 读不到时返回已有内容
        }
        return out;
    }
}
