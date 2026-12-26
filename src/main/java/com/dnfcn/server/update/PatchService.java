package com.dnfcn.server.update;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.script.ScriptStore;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * 补丁下载。
 * <p>
 * 安装器 DNFPatchInstaller.exe 与登录器 DNFLauncher.exe 一律<b>原样</b>分发，服务端绝不修改 exe
 * （以前把 zip 追加到安装器尾部做自解压，夹带 exe/dll 的 overlay 是杀软判毒的典型特征，已废弃）。
 * <ul>
 *   <li>patch.zip（主推）：原样安装器 + server.ini（UTF-16LE BOM，[server] name/url/host）+ 安装说明.txt（GBK）。
 *       在线安装器读取同目录 server.ini，从 /api/patch/info 列出的文件逐个下载。</li>
 *   <li>patch-full.zip（离线完整补丁）：修复文件（game_files 中分类为 patch 的文件）+ DNFLauncher.exe + launcher.ini + 说明。</li>
 * </ul>
 * ini 中的地址一律来自服务器设置（对外 Web 地址、解析后的对外 IP），不使用浏览器请求的 Host。
 * zip 在请求时流式生成，不在磁盘上缓存产物。
 */
@Service
public class PatchService {

    public static final String INSTALLER = "DNFPatchInstaller.exe";
    public static final String LAUNCHER = "DNFLauncher.exe";
    /** patch.zip 中安装器的文件名。 */
    public static final String INSTALLER_ZIP_NAME = "DNF60怀旧服补丁安装器.exe";
    private static final Charset GBK = Charset.forName("GBK");

    private final DnfProperties props;
    private final GameFileService files;
    private final ServerConfigService config;
    private final ScriptStore store;
    private final Map<Path, String[]> shaCache = new ConcurrentHashMap<>();

    public PatchService(DnfProperties props, GameFileService files, ServerConfigService config, ScriptStore store) {
        this.props = props;
        this.files = files;
        this.config = config;
        this.store = store;
    }

    private Path launcherDir() { return Path.of(props.getPaths().getLauncher()).toAbsolutePath().normalize(); }

    public Path launcherPath() { return launcherDir().resolve(LAUNCHER); }

    public Path installerPath() { return launcherDir().resolve(INSTALLER); }

    public boolean installerAvailable() { return Files.isRegularFile(installerPath()); }

    public boolean launcherAvailable() { return Files.isRegularFile(launcherPath()); }

    public List<GameFileService.FileEntry> patchFiles() {
        List<GameFileService.FileEntry> l = new ArrayList<>();
        for (GameFileService.FileEntry e : files.manifest()) if ("patch".equals(e.category())) l.add(e);
        return l;
    }

    /** {size, sha256}，文件不存在返回 null（按大小 + 修改时间缓存哈希）。 */
    public Map<String, Object> fileInfo(Path p) {
        try {
            if (!Files.isRegularFile(p)) return null;
            long size = Files.size(p);
            long mtime = Files.getLastModifiedTime(p).toMillis();
            String stamp = size + ":" + mtime;
            String[] c = shaCache.get(p);
            if (c == null || !c[0].equals(stamp)) {
                c = new String[]{stamp, GameFileService.sha256(p)};
                shaCache.put(p, c);
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("size", size);
            m.put("sha256", c[1]);
            return m;
        } catch (IOException e) {
            return null;
        }
    }

    /** /api/patch/info 的内容。 */
    public Map<String, Object> info() {
        List<Map<String, Object>> list = new ArrayList<>();
        long total = 0;
        for (GameFileService.FileEntry e : patchFiles()) {
            Map<String, Object> f = new LinkedHashMap<>();
            f.put("path", e.path());
            f.put("size", e.size());
            f.put("sha256", e.sha256());
            list.add(f);
            total += e.size();
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("serverName", config.serverName());
        m.put("serverUrl", config.webUrl());
        m.put("host", config.publicIp());
        m.put("bridgePort", config.bridgePort());
        m.put("launcher", fileInfo(launcherPath()));
        m.put("installer", fileInfo(installerPath()));
        m.put("installerAvailable", installerAvailable());
        m.put("launcherAvailable", launcherAvailable());
        m.put("files", list);
        m.put("size", total);
        m.put("manifestVersion", files.manifestVersion());
        return m;
    }

    // ---------------- ini / 说明 ----------------

    /** server.ini（在线安装器读取）：[server] name / url / host。 */
    public String serverIni() {
        return "[server]\r\n"
                + "name=" + config.serverName() + "\r\n"
                + "url=" + config.webUrl() + "\r\n"
                + "host=" + config.publicIp() + "\r\n";
    }

    /** launcher.ini（登录器读取，离线补丁包内）：[server] name / url / host，[game] exe。 */
    public String launcherIni() {
        return serverIni()
                + "[game]\r\n"
                + "exe=" + ScriptStore.defaultExeFor(store.activeVersion()) + "\r\n";
    }

    /** UTF-16LE 带 BOM（Windows GetPrivateProfileString 可正确读取中文）。 */
    public static byte[] utf16Bom(String s) {
        byte[] body = s.getBytes(StandardCharsets.UTF_16LE);
        byte[] out = new byte[body.length + 2];
        out[0] = (byte) 0xFF;
        out[1] = (byte) 0xFE;
        System.arraycopy(body, 0, out, 2, body.length);
        return out;
    }

    private String installGuide() {
        String n = config.serverName();
        return n + " 补丁安装说明\r\n"
                + "========================================\r\n\r\n"
                + "服务器地址：" + config.webUrl() + "\r\n\r\n"
                + "安装步骤：\r\n"
                + "1. 把压缩包里的全部文件解压到同一个文件夹（不要直接在压缩包里双击运行）。\r\n"
                + "   「" + INSTALLER_ZIP_NAME + "」必须和「server.ini」放在一起，安装器从 server.ini 读取服务器地址。\r\n"
                + "2. 双击运行「" + INSTALLER_ZIP_NAME + "」，选择 DNF 客户端所在目录（原版客户端目录或一个空目录）。\r\n"
                + "3. 安装器会从服务器在线下载补丁文件与登录器 DNFLauncher.exe，并写入登录器配置。\r\n"
                + "4. 安装完成后打开游戏目录里的「DNFLauncher.exe」登录，登录器会自动比对并下载缺失或变化的客户端文件。\r\n\r\n"
                + "关于杀毒软件：\r\n"
                + "- 安装器与登录器是未做数字签名的小程序，并且会修改游戏目录、下载 exe/dll 文件，部分杀毒软件可能误报或拦截。\r\n"
                + "- 本压缩包里的程序与服务器提供的原始文件完全一致（未经二次打包），可在门户下载页核对 SHA-256。\r\n"
                + "- 如被拦截，请把游戏目录与本安装器加入杀毒软件的信任区/白名单后重试。\r\n"
                + "- 不放心在线安装时，也可以在门户下载「离线完整补丁」手动解压到游戏目录。\r\n\r\n"
                + "常见问题：\r\n"
                + "- 提示无法连接服务器：检查 server.ini 中的 url 是否能在浏览器中打开。\r\n"
                + "- 安装到「Program Files」等目录失败：请以管理员身份运行，或把游戏放到其他目录。\r\n";
    }
    private String offlineGuide() {
        String exe = ScriptStore.defaultExeFor(store.activeVersion());
        return config.serverName() + " 离线完整补丁说明\r\n"
                + "========================================\r\n\r\n"
                + "服务器地址：" + config.webUrl() + "\r\n\r\n"
                + "1. 把压缩包内全部文件解压到 DNF 客户端目录（与 " + exe + " 同一目录），提示覆盖时选择「全部覆盖」。\r\n"
                + "2. 打开「DNFLauncher.exe」登录游戏；登录器读取同目录 launcher.ini 中的服务器地址。\r\n"
                + "3. 若杀毒软件拦截 " + exe + "、*.dll 或登录器，请把游戏目录加入信任区后重新解压。\r\n";
    }

    // ---------------- zip ----------------

    /** 关闭 zip 时不关闭底层（HTTP 响应）输出流。 */
    private static OutputStream nonClosing(OutputStream out) {
        return new java.io.FilterOutputStream(out) {
            @Override
            public void write(byte[] b, int off, int len) throws IOException {
                out.write(b, off, len);
            }

            @Override
            public void close() throws IOException {
                flush();
            }
        };
    }

    /** 写出 patch.zip：原样安装器 + server.ini + 安装说明.txt。 */
    public void writeInstallerZip(OutputStream out) throws IOException {
        Path inst = installerPath();
        if (!Files.isRegularFile(inst)) throw new IllegalStateException("缺少安装器程序 " + inst + "，请先构建 launcher 工程");
        try (ZipOutputStream zos = new ZipOutputStream(nonClosing(out), StandardCharsets.UTF_8)) {
            zos.putNextEntry(new ZipEntry(INSTALLER_ZIP_NAME));
            Files.copy(inst, zos);
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("server.ini"));
            zos.write(utf16Bom(serverIni()));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("安装说明.txt"));
            zos.write(installGuide().getBytes(GBK));
            zos.closeEntry();
        }
    }

    /** 写出 patch-full.zip：修复文件 + DNFLauncher.exe + launcher.ini + 说明。 */
    public void writeFullZip(OutputStream out) throws IOException {
        try (ZipOutputStream zos = new ZipOutputStream(nonClosing(out), StandardCharsets.UTF_8)) {
            for (GameFileService.FileEntry e : patchFiles()) {
                if (LAUNCHER.equalsIgnoreCase(e.path())) continue;
                Path f = files.resolve(e.path());
                if (!Files.isRegularFile(f)) continue;
                zos.putNextEntry(new ZipEntry(e.path()));
                Files.copy(f, zos);
                zos.closeEntry();
            }
            Path launcher = launcherPath();
            if (Files.isRegularFile(launcher)) {
                zos.putNextEntry(new ZipEntry(LAUNCHER));
                Files.copy(launcher, zos);
                zos.closeEntry();
            }
            zos.putNextEntry(new ZipEntry("launcher.ini"));
            zos.write(utf16Bom(launcherIni()));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("补丁说明.txt"));
            zos.write(offlineGuide().getBytes(GBK));
            zos.closeEntry();
        }
    }
}
