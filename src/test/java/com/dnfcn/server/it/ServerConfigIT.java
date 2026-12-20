package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.update.GameFileService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * 服务器设置（持久化、DDNS 解析）、频道运行时启停（端口真实监听/释放、在线玩家落库断开、网关 0x11 只列运行中频道且 IP 正确）、
 * 补丁下载（zip 内容与地址来自服务器设置）。网关 57001、频道 57101~57104。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=57001",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=57101",
        "dnf.channel.list[0].name=配置测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.server-name=配置测试服",
        "dnf.config-init=overwrite",
})
class ServerConfigIT {

    static final int BRIDGE = 57001, CH11 = 57101, CH12 = 57102, BUSY = 57103;

    @Value("${local.server.port}") int webPort;
    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired ServerConfigService config;
    @Autowired NettyServers netty;
    @Autowired SessionManager sessions;
    @Autowired GameFileService files;

    ItSupport it;
    final List<Long> accounts = new ArrayList<>();

    @BeforeEach
    void setUp() {
        it = new ItSupport(auth, webPort);
        accounts.add(it.adminId);
    }

    @AfterEach
    void cleanup() throws Exception {
        if (config.channel(12) != null) {
            netty.stopChannel(12, "测试清理");
            config.deleteChannel(12);
            netty.syncChannel(12);
        }
        config.updateSettings("配置测试服", "fixed", "127.0.0.1", 8080, "", "test");
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
    }

    // ------------------------------------------------------------------

    @Test
    void settingsPersistAndDdns() throws Exception {
        JsonNode s = it.ok("GET", "/api/admin/server/settings", null);
        assertEquals("配置测试服", s.get("serverName").asString());
        assertEquals("fixed", s.get("publicHostMode").asString());
        assertEquals("127.0.0.1", s.get("publicIp").asString());
        assertEquals(57001, s.get("readonly").get("bridgePorts").get(0).asInt());

        // 域名模式：localhost → 127.0.0.1；Web 地址留空时 = http://域名:端口
        s = it.ok("PUT", "/api/admin/server/settings", Map.of("serverName", "DDNS 测试服", "publicHostMode", "ddns",
                "publicHostValue", "localhost", "webPort", 8090, "webUrl", ""));
        assertEquals("ddns", s.get("publicHostMode").asString());
        assertEquals("127.0.0.1", s.get("publicIp").asString());
        assertEquals("http://localhost:8090", s.get("effectiveWebUrl").asString());
        assertNotNull(s.get("ddns").get("resolvedAt"));
        JsonNode r = it.ok("POST", "/api/admin/server/settings/resolve", null);
        assertEquals("127.0.0.1", r.get("ip").asString());

        // 持久化：数据库行 + 重新加载后一致
        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM server_settings WHERE id = 1");
        assertEquals("DDNS 测试服", row.get("server_name"));
        assertEquals("ddns", row.get("host_mode"));
        assertEquals("localhost", row.get("host_value"));
        assertEquals(8090, ((Number) row.get("web_port")).intValue());
        assertEquals(it.adminName, row.get("updated_by"));
        config.reload();
        assertEquals("DDNS 测试服", config.serverName());
        assertEquals("http://localhost:8090", config.webUrl());

        // 登录器配置与启动参数用解析后的 IP
        JsonNode lc = it.ok("GET", "/api/launcher/config", null);
        assertEquals("127.0.0.1", lc.get("host").asString());
        assertEquals("DDNS 测试服", lc.get("serverName").asString());
        assertEquals(57001, lc.get("bridgePort").asInt());

        // 解析失败：没有历史结果时 IP 为空并返回错误
        ServerConfigService.Resolution bad = config.resolve("no-such-host.invalid");
        assertNull(bad.ip());
        assertTrue(bad.error().contains("解析失败"), bad.error());

        // 解析失败保留上次结果：先成功解析为 10.9.8.7，之后 DNS 故障，publicIp 仍为 10.9.8.7
        try {
            config.setLookup(h -> new java.net.InetAddress[]{java.net.InetAddress.getByAddress(h, new byte[]{10, 9, 8, 7})});
            it.ok("PUT", "/api/admin/server/settings", Map.of("publicHostMode", "ddns", "publicHostValue", "dnf-test.example.com"));
            assertEquals("10.9.8.7", config.publicIp());
            config.setLookup(h -> { throw new java.net.UnknownHostException("模拟 DNS 故障"); });
            JsonNode rr = it.ok("POST", "/api/admin/server/settings/resolve", null);
            assertEquals("10.9.8.7", rr.get("ip").asString(), rr.toString());
            assertTrue(rr.get("error").asString().contains("模拟 DNS 故障"), rr.toString());
            assertEquals("10.9.8.7", it.ok("GET", "/api/admin/server/settings", null).get("publicIp").asString());
        } finally {
            config.setLookup(null);
        }
        it.ok("PUT", "/api/admin/server/settings", Map.of("publicHostMode", "ddns", "publicHostValue", "localhost"));

        // 自定义 Web 地址
        s = it.ok("PUT", "/api/admin/server/settings", Map.of("webUrl", "https://dnf.example.com/"));
        assertEquals("https://dnf.example.com", s.get("effectiveWebUrl").asString());

        // 校验：固定 IP 模式必须是 IPv4
        ItSupport.Resp bad2 = it.call("PUT", "/api/admin/server/settings", Map.of("publicHostMode", "fixed", "publicHostValue", "abc"));
        assertEquals(400, bad2.status());
        assertTrue(bad2.json().get("error").asString().contains("IPv4"), bad2.text());

        Integer audits = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action = '修改服务器设置'", Integer.class, it.adminName);
        assertEquals(4, audits);
    }

    // ------------------------------------------------------------------

    @Test
    void channelRuntimeStartStop() throws Exception {
        JsonNode list = it.ok("GET", "/api/admin/server/channels", null);
        assertEquals(1, list.size());
        assertTrue(list.get(0).get("running").asBoolean());
        assertEquals("127.0.0.1", list.get(0).get("host").asString());

        // 新建频道 12（地址覆盖为固定 IP）→ 立即监听
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("id", 12);
        body.put("port", CH12);
        body.put("name", "配置测试二");
        body.put("type", "pvp");
        body.put("maxUsers", 200);
        body.put("hostMode", "fixed");
        body.put("hostValue", "10.1.2.3");
        JsonNode c = it.ok("POST", "/api/admin/server/channels", body);
        assertTrue(c.get("running").asBoolean(), c.toString());
        assertEquals("10.1.2.3", c.get("host").asString());
        assertTrue(canConnect(CH12), "新建频道应立即监听");

        Map<String, String[]> ch = bridgeChannels();
        assertEquals(2, ch.size());
        assertArrayEquals(new String[]{"127.0.0.1", String.valueOf(CH11)}, ch.get("Channel 11"));
        assertArrayEquals(new String[]{"10.1.2.3", String.valueOf(CH12)}, ch.get("Channel 12"));
        assertTrue(bridgeScript().contains("12 <4::channel_info_cname_12>"));

        // 玩家进入频道 12，内存中改金币（未落库），停止频道 → 先落库再断开
        ItSupport.Player p = ItSupport.enter(auth, accounts, CH12, "itcfg_");
        GameSession gs = sessions.byCharacter(p.charId());
        assertNotNull(gs);
        assertEquals(12, gs.channelDef().getId());
        gs.lane().submit(() -> { gs.character().row().set("gold", 424242L); return null; }).get();
        JsonNode st = it.ok("POST", "/api/admin/server/channels/12/stop", null);
        assertFalse(st.get("running").asBoolean());
        assertEquals(1, st.get("kicked").asInt());
        assertTrue(ItSupport.waitClosed(p.c(), 5000), "在线玩家应被断开");
        assertNull(sessions.byCharacter(p.charId()));
        assertEquals(424242L, jdbc.queryForObject("SELECT gold FROM characters WHERE id = ?", Long.class, p.charId()), "断开前应落库");
        assertFalse(canConnect(CH12), "停止后端口应释放");
        ch = bridgeChannels();
        assertEquals(1, ch.size(), "网关 0x11 只列出运行中的频道");
        assertNotNull(ch.get("Channel 11"));
        assertFalse(bridgeScript().contains("channel_info_cname_12"));

        // 启动 / 重启
        st = it.ok("POST", "/api/admin/server/channels/12/start", null);
        assertTrue(st.get("running").asBoolean());
        assertTrue(canConnect(CH12));
        st = it.ok("POST", "/api/admin/server/channels/12/restart", null);
        assertTrue(st.get("running").asBoolean());

        // 端口被占用：修改保存成功但给出警告，状态里显示错误；手动启动返回 409 与明确原因
        try (ServerSocket busy = new ServerSocket()) {
            busy.bind(new InetSocketAddress("0.0.0.0", BUSY));
            JsonNode u = it.ok("PUT", "/api/admin/server/channels/12", Map.of("port", BUSY));
            assertFalse(u.get("running").asBoolean());
            assertTrue(u.get("warning").asString().contains("监听失败"), u.toString());
            assertTrue(u.get("error").asString().contains(String.valueOf(BUSY)), u.toString());
            ItSupport.Resp sr = it.call("POST", "/api/admin/server/channels/12/start", null);
            assertEquals(409, sr.status());
            assertTrue(sr.json().get("error").asString().contains("监听失败"), sr.text());
            assertFalse(canConnect(CH12), "旧端口应已释放");
        }
        JsonNode u = it.ok("PUT", "/api/admin/server/channels/12", Map.of("port", CH12, "name", "改名", "hostMode", "inherit"));
        assertTrue(u.get("running").asBoolean(), u.toString());
        assertEquals("127.0.0.1", u.get("host").asString());
        assertEquals("改名", u.get("name").asString());
        assertNull(u.get("error").isNull() ? null : u.get("error").asString());

        // 停用（enabled=false）→ 停止监听；再启用 → 监听
        u = it.ok("PUT", "/api/admin/server/channels/12", Map.of("enabled", false));
        assertFalse(u.get("running").asBoolean());
        u = it.ok("PUT", "/api/admin/server/channels/12", Map.of("enabled", true));
        assertTrue(u.get("running").asBoolean());

        // 校验：端口与网关冲突、频道号重复
        ItSupport.Resp bad = it.call("POST", "/api/admin/server/channels", Map.of("id", 13, "port", BRIDGE, "name", "x"));
        assertEquals(400, bad.status());
        assertTrue(bad.json().get("error").asString().contains("网关"), bad.text());
        bad = it.call("POST", "/api/admin/server/channels", Map.of("id", 12, "port", 57104, "name", "x"));
        assertEquals(400, bad.status());

        // 持久化
        assertEquals("改名", jdbc.queryForObject("SELECT name FROM server_channels WHERE id = 12", String.class));

        // 删除
        JsonNode d = it.ok("DELETE", "/api/admin/server/channels/12", null);
        assertTrue(d.get("ok").asBoolean());
        assertFalse(canConnect(CH12));
        assertEquals(1, bridgeChannels().size());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM server_channels WHERE id = 12", Integer.class));

        Integer audits = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action IN ('新建频道','停止频道','启动频道','重启频道','修改频道','删除频道')",
                Integer.class, it.adminName);
        assertTrue(audits >= 9, "频道修改应写审计日志：" + audits);
    }

    // ------------------------------------------------------------------

    @Test
    void patchDownloadsUseConfiguredAddress() throws Exception {
        Path inst = Path.of(System.getProperty("user.dir"), "launcher/dist/DNFPatchInstaller.exe");
        Path launcher = Path.of(System.getProperty("user.dir"), "launcher/dist/DNFLauncher.exe");
        assumeTrue(Files.exists(inst) && Files.exists(launcher), "缺少 launcher/dist 产物");
        config.updateSettings("补丁测试服", "ddns", "localhost", 8088, "http://dnf.example.com:8088", "test");

        JsonNode info = it.ok("GET", "/api/patch/info", null);
        assertEquals("补丁测试服", info.get("serverName").asString());
        assertEquals("http://dnf.example.com:8088", info.get("serverUrl").asString());
        assertEquals("127.0.0.1", info.get("host").asString());
        assertEquals(57001, info.get("bridgePort").asInt());
        assertEquals(Files.size(launcher), info.get("launcher").get("size").asLong());
        assertEquals(GameFileService.sha256(launcher), info.get("launcher").get("sha256").asString());
        assertTrue(info.get("files").isArray());
        for (JsonNode f : info.get("files")) assertNotNull(f.get("sha256"));

        // 原样分发
        ItSupport.Resp r = it.call("GET", "/download/installer.exe", null);
        assertEquals(200, r.status());
        assertArrayEquals(Files.readAllBytes(inst), r.body(), "安装器必须原样分发");
        r = it.call("GET", "/download/launcher.exe", null);
        assertArrayEquals(Files.readAllBytes(launcher), r.body(), "登录器必须原样分发");

        // patch.zip：原样安装器 + server.ini（UTF-16LE BOM）+ 安装说明（GBK）
        r = it.call("GET", "/download/patch.zip", null);
        assertEquals(200, r.status(), r.text());
        Map<String, byte[]> z = unzip(r.body());
        assertEquals(3, z.size(), z.keySet().toString());
        assertArrayEquals(Files.readAllBytes(inst), z.get("DNF60怀旧服补丁安装器.exe"));
        String ini = utf16(z.get("server.ini"));
        assertTrue(ini.contains("[server]") && ini.contains("name=补丁测试服") && ini.contains("url=http://dnf.example.com:8088")
                && ini.contains("host=127.0.0.1"), ini);
        assertFalse(ini.contains("127.0.0.1:" + webPort), "地址不能取自请求 Host");
        String guide = new String(z.get("安装说明.txt"), Charset.forName("GBK"));
        assertTrue(guide.contains("杀毒软件") && guide.contains("server.ini"), guide);

        // patch-full.zip：修复文件 + 登录器 + launcher.ini
        r = it.call("GET", "/download/patch-full.zip", null);
        assertEquals(200, r.status());
        z = unzip(r.body());
        assertArrayEquals(Files.readAllBytes(launcher), z.get("DNFLauncher.exe"));
        String li = utf16(z.get("launcher.ini"));
        assertTrue(li.contains("url=http://dnf.example.com:8088") && li.contains("[game]") && li.contains("exe=DNF_test.exe"), li);
        for (JsonNode f : info.get("files")) assertNotNull(z.get(f.get("path").asString()), "离线补丁应包含 " + f.get("path"));

        // 旧地址 302
        r = it.call("GET", "/download/patch.exe", null);
        assertEquals(302, r.status());
        assertEquals("/download/patch.zip", r.raw().headers().firstValue("Location").orElse(""));

        JsonNode ps = it.ok("GET", "/api/portal/status", null);
        assertTrue(ps.get("patchAvailable").asBoolean());
        assertEquals("补丁测试服", ps.get("serverName").asString());
    }

    // ------------------------------------------------------------------

    private static boolean canConnect(int port) {
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress("127.0.0.1", port), 1000);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** 网关 0x11 → 0x12：频道名 → {IP, 端口}。 */
    private static Map<String, String[]> bridgeChannels() throws Exception {
        try (FakeClient b = FakeClient.bridge(BRIDGE)) {
            b.sendBridge(0x11, new byte[0]);
            FakeClient.Frame f = b.expect(0, 0x12);
            byte[] zz = GameCrypto.zlibDecompress(f.body());
            FakeClient.Reader r = new FakeClient.Reader(GameCrypto.aesDecrypt(zz, 0, zz.length, new byte[16]));
            long n = r.u32();
            Map<String, String[]> m = new LinkedHashMap<>();
            for (int i = 0; i < n; i++) {
                String name = r.fixedStr(20);
                r.u32();
                r.u32();
                String ip = r.fixedStr(16);
                long port = r.u32();
                m.put(name, new String[]{ip, String.valueOf(port)});
            }
            return m;
        }
    }

    private static String bridgeScript() throws Exception {
        try (FakeClient b = FakeClient.bridge(BRIDGE)) {
            b.sendBridge(0x09, new byte[0]);
            FakeClient.Frame f = b.expect(0, 0x0A);
            byte[] zz = GameCrypto.zlibDecompress(f.body());
            return new String(GameCrypto.aesDecrypt(zz, 0, zz.length, new byte[16]), FakeClient.GBK);
        }
    }

    private static Map<String, byte[]> unzip(byte[] zip) throws IOException {
        Map<String, byte[]> m = new LinkedHashMap<>();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zip), StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) m.put(e.getName(), zis.readAllBytes());
        }
        return m;
    }

    private static String utf16(byte[] b) {
        assertNotNull(b);
        assertTrue(b.length >= 2 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xFE, "ini 应为 UTF-16LE 带 BOM");
        return new String(Arrays.copyOfRange(b, 2, b.length), StandardCharsets.UTF_16LE);
    }
}
