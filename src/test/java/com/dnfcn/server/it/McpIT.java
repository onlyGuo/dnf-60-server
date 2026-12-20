package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.net.NettyServers;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * MCP 服务（POST /mcp）：握手与会话、工具清单与 schema、full 令牌读写工具（频道增删启停、账号增改删、只读 SQL、脚本语法检查、PVF 读取、
 * 文件状态、日志）、readonly 令牌被拒、无效令牌 401、资源与提示词、批量请求、审计日志、Agent Skill 下载。网关 47011、频道 47111/47112。
 * 客户端文件根目录为临时目录，PVF 只读打开 game-files/client/Script.pvf，不修改 game-files/client 下任何文件。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "server.port=0",
        "spring.datasource.url=${dnf.test.db-url:jdbc:mysql://192.168.1.25:3306/dnf_test?useUnicode=true&characterEncoding=utf8&connectionCollation=utf8mb4_unicode_ci&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false}",
        "dnf.bridge.ports=47011",
        "dnf.channel.list[0].id=11",
        "dnf.channel.list[0].port=47111",
        "dnf.channel.list[0].name=MCP测试频道",
        "dnf.udp.enabled=false",
        "dnf.public-host=127.0.0.1",
        "dnf.server-name=MCP测试服",
        "dnf.config-init=overwrite",
})
class McpIT {

    static final int CH12 = 47112;
    static final Path PROJECT = Path.of(System.getProperty("user.dir"));
    static Path tmpGame;

    /** 客户端文件根目录用临时目录（文件工具只在这里读写），PVF 直接只读打开项目里的 Script.pvf。 */
    @DynamicPropertySource
    static void dirs(DynamicPropertyRegistry reg) throws Exception {
        tmpGame = Files.createTempDirectory("dnf-mcp-it");
        Files.writeString(tmpGame.resolve("readme.txt"), "MCP IT", StandardCharsets.UTF_8);
        reg.add("dnf.paths.game-root", tmpGame::toString);
        reg.add("dnf.paths.pvf", () -> PROJECT.resolve("game-files/client/Script.pvf").toString());
    }

    /** 需求中列出的全部工具。 */
    static final List<String> REQUIRED = List.of(
            "server_status", "list_sessions", "kick_session", "broadcast_message", "get_logs",
            "get_server_settings", "update_server_settings", "resolve_ddns", "list_channels", "create_channel", "update_channel", "delete_channel",
            "start_channel", "stop_channel", "restart_channel",
            "list_accounts", "get_account", "create_account", "update_account", "reset_account_password", "kick_account", "delete_account",
            "list_characters", "get_character", "update_character", "give_item", "remove_item", "complete_quest", "send_mail", "gm_action",
            "kick_character", "delete_character", "restore_character",
            "list_scripts", "get_script", "create_script", "update_script", "delete_script", "validate_script", "get_script_revisions",
            "get_script_revision", "reset_script_to_builtin", "reload_scripts", "eval_js", "get_script_typings",
            "db_list_tables", "db_describe_table", "db_query", "db_execute", "db_browse_table",
            "files_status", "files_list", "files_read_text", "files_write_text", "files_upload_base64", "files_delete", "files_rename",
            "files_mkdir", "files_set_meta", "files_rescan",
            "pvf_list", "pvf_search", "pvf_read", "pvf_write", "pvf_delete", "pvf_pending_list", "pvf_pending_diff", "pvf_pending_discard",
            "pvf_apply", "pvf_apply_status", "pvf_backups", "pvf_restore_backup", "pvf_resolve_string",
            "pvf_search_items", "pvf_get_item", "pvf_search_quests", "pvf_list_dungeons", "pvf_list_jobs",
            "list_news", "create_news", "update_news", "delete_news", "get_audit_log");

    @Value("${local.server.port}") int webPort;
    @Autowired AuthService auth;
    @Autowired JdbcTemplate jdbc;
    @Autowired McpToolRegistry registry;
    @Autowired ServerConfigService config;
    @Autowired NettyServers netty;

    ItSupport it;
    final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    final List<Long> accounts = new ArrayList<>();
    final List<Long> tokenIds = new ArrayList<>();
    final List<String> operators = new ArrayList<>();
    String fullName, roName, fullToken, roToken;
    long fullId, roId;
    int rpcId;

    @BeforeEach
    void setUp() throws Exception {
        it = new ItSupport(auth, webPort);
        accounts.add(it.adminId);
        operators.add(it.adminName);
        String sfx = Long.toString(System.nanoTime() % 1000000000L, 36);
        fullName = "itmcp_full_" + sfx;
        roName = "itmcp_ro_" + sfx;
        JsonNode f = it.ok("POST", "/api/admin/mcp/tokens", Map.of("name", fullName, "permission", "full"));
        fullToken = f.get("token").asString();
        fullId = f.get("id").asLong();
        JsonNode r = it.ok("POST", "/api/admin/mcp/tokens", Map.of("name", roName, "permission", "readonly", "expiresDays", 1));
        roToken = r.get("token").asString();
        roId = r.get("id").asLong();
        tokenIds.add(fullId);
        tokenIds.add(roId);
        operators.add("mcp:" + fullName);
        operators.add("mcp:" + roName);
    }

    @AfterEach
    void cleanup() throws Exception {
        if (config.channel(12) != null) {
            netty.stopChannel(12, "测试清理");
            config.deleteChannel(12);
            netty.syncChannel(12);
        }
        for (long id : tokenIds) jdbc.update("DELETE FROM mcp_tokens WHERE id = ?", id);
        for (long id : accounts) jdbc.update("DELETE FROM accounts WHERE id = ?", id);
        jdbc.update("DELETE FROM accounts WHERE username LIKE 'itmcpacc%'");
        jdbc.update("DELETE FROM scripts WHERE name LIKE 'itmcp\\_%'");
        for (String op : operators) jdbc.update("DELETE FROM audit_log WHERE operator = ?", op);
    }

    @AfterAll
    static void removeTmp() throws Exception {
        if (tmpGame == null) return;
        try (java.util.stream.Stream<Path> s = Files.walk(tmpGame)) {
            for (Path p : s.sorted(java.util.Comparator.reverseOrder()).toList()) Files.deleteIfExists(p);
        } catch (Exception ignored) {
            // 临时目录清理失败不影响结果
        }
    }

    // ------------------------------------------------------------------

    @Test
    void fullFlow() throws Exception {
        // ---------- 管理接口 ----------
        JsonNode list = it.ok("GET", "/api/admin/mcp/tokens", null);
        boolean found = false;
        for (JsonNode t : list) {
            if (t.get("id").asLong() == fullId) {
                found = true;
                assertEquals("full", t.get("permission").asString());
                assertTrue(t.get("prefix").asString().startsWith(fullToken.substring(0, 14)));
                assertTrue(t.get("token") == null, "列表不能返回明文令牌");
                assertTrue(t.get("enabled").asBoolean());
            }
        }
        assertTrue(found);
        assertEquals(64, jdbc.queryForObject("SELECT token_hash FROM mcp_tokens WHERE id = ?", String.class, fullId).length());
        assertEquals(400, it.call("POST", "/api/admin/mcp/tokens", Map.of("name", fullName, "permission", "full")).status(), "重名应拒绝");
        assertEquals(400, it.call("POST", "/api/admin/mcp/tokens", Map.of("name", "x" + fullName, "permission", "root")).status());

        JsonNode info = it.ok("GET", "/api/admin/mcp/info", null);
        assertTrue(info.get("endpoint").asString().endsWith("/mcp"), info.toString());
        assertEquals("2025-06-18", info.get("protocolVersion").asString());
        assertEquals(registry.all().size(), info.get("tools").size());
        assertEquals("/download/agent-skill.zip", info.get("skillDownload").asString());
        assertTrue(info.get("clientConfigExamples").get("claudeCode").asString().startsWith("claude mcp add --transport http dnf60 "));
        assertNotNull(info.get("clientConfigExamples").get("cursor"));
        assertNotNull(info.get("clientConfigExamples").get("generic"));

        // ---------- 鉴权 ----------
        assertEquals(401, post(null, null, Map.of("jsonrpc", "2.0", "id", 1, "method", "ping")).status());
        Resp bad = post("dnfmcp_0000000000000000000000000000000000000000", null, Map.of("jsonrpc", "2.0", "id", 1, "method", "ping"));
        assertEquals(401, bad.status());
        assertTrue(bad.headers().firstValue("WWW-Authenticate").orElse("").startsWith("Bearer"));

        // ---------- 握手 ----------
        String sid = initialize(fullToken);
        Resp noSession = post(fullToken, null, req("ping", Map.of()));
        assertEquals(400, noSession.status(), "缺少会话头应返回 400");
        assertEquals(404, post(fullToken, "nosuchsession", req("ping", Map.of())).status(), "未知会话应返回 404");
        Resp badVer = send(fullToken, sid, req("ping", Map.of()), "1999-01-01");
        assertEquals(400, badVer.status(), "不支持的协议版本头应返回 400");
        assertTrue(rpc(fullToken, sid, "ping", Map.of()).isObject());
        assertEquals(-32601, rpcRaw(fullToken, sid, "no/such", Map.of()).get("error").get("code").asInt());
        // 令牌与会话绑定：其他令牌不能使用该会话
        assertEquals(404, post(roToken, sid, req("ping", Map.of())).status());
        // Origin 校验（防 DNS 重绑定）
        assertEquals(403, withOrigin(fullToken, sid, "http://evil.example.com"), "外部 Origin 应拒绝");
        assertEquals(200, withOrigin(fullToken, sid, "http://localhost:6274"), "本机 Origin 应放行");

        // ---------- 工具清单与 schema ----------
        JsonNode tools = rpc(fullToken, sid, "tools/list", Map.of()).get("tools");
        assertEquals(registry.all().size(), tools.size());
        assertTrue(tools.size() >= REQUIRED.size(), "工具数量 " + tools.size());
        Set<String> names = new HashSet<>();
        for (JsonNode t : tools) {
            String n = t.get("name").asString();
            assertTrue(n.matches("[a-z][a-z0-9_]+"), n);
            assertTrue(names.add(n), "重复工具 " + n);
            assertFalse(t.get("description").asString().isBlank(), n);
            JsonNode s = t.get("inputSchema");
            assertEquals("object", s.get("type").asString(), n);
            assertTrue(s.get("properties").isObject(), n);
            if (s.get("required") != null) for (JsonNode r : s.get("required")) assertNotNull(s.get("properties").get(r.asString()), n + " required " + r);
            JsonNode ann = t.get("annotations");
            assertTrue(ann.get("readOnlyHint").isBoolean() && ann.get("destructiveHint").isBoolean() && ann.get("idempotentHint").isBoolean(), n);
        }
        for (String n : REQUIRED) assertTrue(names.contains(n), "缺少工具 " + n);
        assertTrue(annotation(tools, "db_query", "readOnlyHint"));
        assertTrue(annotation(tools, "pvf_apply", "destructiveHint"));
        assertTrue(annotation(tools, "db_execute", "destructiveHint"));
        assertFalse(annotation(tools, "create_account", "readOnlyHint"));

        // ---------- 只读工具 ----------
        JsonNode st = call(fullToken, sid, "server_status", Map.of());
        assertTrue(st.get("structuredContent").get("accounts").asLong() >= 1, st.toString());
        assertEquals("MCP测试服", st.get("structuredContent").get("config").get("serverName").asString());
        JsonNode ch = call(fullToken, sid, "list_channels", Map.of()).get("structuredContent");
        assertEquals(1, ch.get("total").asInt(), ch.toString());
        assertEquals(11, ch.get("items").get(0).get("id").asInt());
        assertTrue(ch.get("items").get(0).get("running").asBoolean());

        // ---------- 频道：新建 → 停止 → 启动 → 删除 ----------
        Map<String, Object> cc = new LinkedHashMap<>();
        cc.put("id", 12);
        cc.put("port", CH12);
        cc.put("name", "MCP测试二");
        JsonNode c12 = call(fullToken, sid, "create_channel", cc).get("structuredContent");
        assertTrue(c12.get("running").asBoolean(), c12.toString());
        // 高风险操作缺少 confirm → 参数错误
        JsonNode noConfirm = rpcRaw(fullToken, sid, "tools/call", Map.of("name", "stop_channel", "arguments", Map.of("id", 12)));
        assertEquals(-32602, noConfirm.get("error").get("code").asInt(), noConfirm.toString());
        assertTrue(noConfirm.get("error").get("message").asString().contains("confirm"));
        JsonNode stopped = call(fullToken, sid, "stop_channel", Map.of("id", 12, "confirm", true)).get("structuredContent");
        assertFalse(stopped.get("running").asBoolean());
        assertEquals(0, stopped.get("kicked").asInt());
        JsonNode started = call(fullToken, sid, "start_channel", Map.of("id", 12)).get("structuredContent");
        assertTrue(started.get("running").asBoolean());
        JsonNode upd = call(fullToken, sid, "update_channel", Map.of("id", 12, "name", "MCP改名", "maxUsers", 300)).get("structuredContent");
        assertEquals("MCP改名", upd.get("name").asString());
        assertEquals(300, upd.get("maxUsers").asInt());
        // 业务校验失败 → isError（端口与网关冲突）
        JsonNode conflict = callRaw(fullToken, sid, "update_channel", Map.of("id", 12, "port", 47011));
        assertTrue(conflict.get("isError").asBoolean(), conflict.toString());
        assertTrue(conflict.get("content").get(0).get("text").asString().contains("网关"), conflict.toString());
        assertTrue(call(fullToken, sid, "delete_channel", Map.of("id", 12, "confirm", true)).get("structuredContent").get("ok").asBoolean());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM server_channels WHERE id = 12", Integer.class));

        // ---------- 账号：创建 → 修改 → 查询 → 删除 ----------
        String user = "itmcpacc" + Long.toString(System.nanoTime() % 100000000L, 36);
        JsonNode created = call(fullToken, sid, "create_account", Map.of("username", user, "password", "secret123")).get("structuredContent");
        long accId = created.get("id").asLong();
        accounts.add(accId);
        call(fullToken, sid, "update_account", Map.of("id", accId, "cera", 1234, "status", 1, "banReason", "MCP 测试封禁"));
        JsonNode acc = call(fullToken, sid, "get_account", Map.of("username", user)).get("structuredContent");
        assertEquals(1234, acc.get("cera").asInt(), acc.toString());
        assertEquals(1, acc.get("status").asInt());
        assertEquals("MCP 测试封禁", acc.get("ban_reason").asString());
        JsonNode la = call(fullToken, sid, "list_accounts", Map.of("q", user)).get("structuredContent");
        assertEquals(1, la.get("total").asInt());
        JsonNode dupAcc = callRaw(fullToken, sid, "create_account", Map.of("username", user, "password", "secret123"));
        assertTrue(dupAcc.get("isError").asBoolean());
        assertTrue(dupAcc.get("content").get(0).get("text").asString().contains("已存在"));
        assertTrue(call(fullToken, sid, "delete_account", Map.of("id", accId, "confirm", true)).get("structuredContent").get("ok").asBoolean());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM accounts WHERE id = ?", Integer.class, accId));
        // 参数类型错误 → JSON-RPC -32602
        JsonNode badArg = rpcRaw(fullToken, sid, "tools/call", Map.of("name", "get_account", "arguments", Map.of("id", "abc")));
        assertEquals(-32602, badArg.get("error").get("code").asInt());
        JsonNode unknownArg = rpcRaw(fullToken, sid, "tools/call", Map.of("name", "server_status", "arguments", Map.of("foo", 1)));
        assertEquals(-32602, unknownArg.get("error").get("code").asInt());
        assertEquals(-32602, rpcRaw(fullToken, sid, "tools/call", Map.of("name", "no_such_tool")).get("error").get("code").asInt());

        // ---------- 数据库 ----------
        JsonNode q = call(fullToken, sid, "db_query", Map.of("sql", "SELECT COUNT(*) AS n FROM accounts")).get("structuredContent");
        assertEquals("resultset", q.get("type").asString());
        assertEquals("n", q.get("columns").get(0).asString());
        JsonNode w = callRaw(fullToken, sid, "db_query", Map.of("sql", "DELETE FROM accounts WHERE id = -1"));
        assertTrue(w.get("isError").asBoolean(), "db_query 不能执行写语句");
        JsonNode cte = callRaw(fullToken, sid, "db_query", Map.of("sql", "WITH x AS (SELECT -1 AS id) DELETE FROM news WHERE id IN (SELECT id FROM x)"));
        assertTrue(cte.get("isError").asBoolean(), "只读事务应拒绝 WITH … DELETE：" + cte);
        JsonNode desc = call(fullToken, sid, "db_describe_table", Map.of("table", "mcp_tokens")).get("structuredContent");
        assertTrue(desc.get("ddl").asString().contains("token_hash"));
        JsonNode exec = call(fullToken, sid, "db_execute", Map.of("sql", "UPDATE accounts SET email = email WHERE id = -1", "confirm", true)).get("structuredContent");
        assertEquals("update", exec.get("type").asString());
        assertEquals(0, exec.get("affected").asInt());

        // ---------- 协议脚本 ----------
        JsonNode okv = call(fullToken, sid, "validate_script", Map.of("content", "function handle(s, pkt) { s.reply(1, writer().u8(1)); }")).get("structuredContent");
        assertTrue(okv.get("ok").asBoolean(), okv.toString());
        JsonNode badv = call(fullToken, sid, "validate_script", Map.of("content", "function handle(s, pkt) { if ( }")).get("structuredContent");
        assertFalse(badv.get("ok").asBoolean());
        assertTrue(badv.get("diagnostics").get(0).get("message").asString().contains("语法"), badv.toString());
        JsonNode login = call(fullToken, sid, "get_script", Map.of("scope", "CHANNEL", "cls", 1, "packetId", 1)).get("structuredContent");
        assertTrue(login.get("content").asString().contains("handle"), login.toString());
        JsonNode rejected = callRaw(fullToken, sid, "create_script", Map.of("kind", "LIBRARY", "name", "itmcp_bad", "content", "module.exports = {"));
        assertTrue(rejected.get("isError").asBoolean(), "语法错误的脚本不能保存");
        assertEquals(null, jdbc.queryForList("SELECT id FROM scripts WHERE name = 'itmcp_bad'").stream().findFirst().orElse(null));
        // 新建公共库 → 修改（热更新）→ 历史 → 删除
        String libName = "itmcp_lib_" + Long.toString(System.nanoTime() % 100000000L, 36);
        JsonNode lib = call(fullToken, sid, "create_script", Map.of("kind", "LIBRARY", "name", libName, "content", "module.exports = { v: () => 1 };"))
                .get("structuredContent");
        long libId = lib.get("id").asLong();
        assertEquals("1", call(fullToken, sid, "eval_js", Map.of("code", "require('" + libName + "').v()")).get("structuredContent").get("result").asString());
        call(fullToken, sid, "update_script", Map.of("id", libId, "content", "module.exports = { v: () => 2 };", "note", "MCP 测试"));
        assertEquals("2", call(fullToken, sid, "eval_js", Map.of("code", "require('" + libName + "').v()")).get("structuredContent").get("result").asString(),
                "保存后应热更新");
        assertTrue(call(fullToken, sid, "get_script_revisions", Map.of("id", libId)).get("structuredContent").get("total").asInt() >= 1);
        assertTrue(callRaw(fullToken, sid, "update_script", Map.of("id", libId, "content", "module.exports = (")).get("isError").asBoolean());
        call(fullToken, sid, "delete_script", Map.of("id", libId));
        JsonNode ev = call(fullToken, sid, "eval_js", Map.of("code", "1 + 2"));
        assertEquals("3", ev.get("structuredContent").get("result").asString());

        // ---------- PVF ----------
        JsonNode found2 = call(fullToken, sid, "pvf_search", Map.of("q", ".chr", "limit", 1)).get("structuredContent");
        assertEquals(1, found2.get("total").asInt(), found2.toString());
        String chr = found2.get("items").get(0).get("path").asString();
        JsonNode pf = call(fullToken, sid, "pvf_read", Map.of("path", chr, "maxChars", 200)).get("structuredContent");
        assertEquals("pvf", pf.get("source").asString());
        assertFalse(pf.get("content").asString().isEmpty());
        assertTrue(pf.get("content").asString().length() <= 200);
        assertTrue(pf.get("totalChars").asInt() > 0);
        JsonNode items = call(fullToken, sid, "pvf_search_items", Map.of("size", 2)).get("structuredContent");
        assertTrue(items.get("total").asInt() > 0);
        JsonNode pend = call(fullToken, sid, "pvf_pending_list", Map.of()).get("structuredContent");
        assertNotNull(pend.get("count"));

        // ---------- 文件 / 日志 / 公告 ----------
        JsonNode fs = call(fullToken, sid, "files_status", Map.of()).get("structuredContent");
        assertEquals(tmpGame.toAbsolutePath().normalize().toString(), fs.get("root").asString());
        assertNotNull(fs.get("version"));
        call(fullToken, sid, "files_write_text", Map.of("path", "mcp/test.ini", "content", "[server]\r\nname=中文测试\r\n"));
        assertEquals("[server]\r\nname=中文测试\r\n", new String(Files.readAllBytes(tmpGame.resolve("mcp/test.ini")), "GBK"));
        JsonNode rt = call(fullToken, sid, "files_read_text", Map.of("path", "mcp/test.ini", "offset", 10, "maxChars", 4)).get("structuredContent");
        assertEquals("name", rt.get("content").asString());
        assertTrue(rt.get("truncated").asBoolean());
        byte[] bin = {0, 1, 2, (byte) 0xFF};
        JsonNode up = call(fullToken, sid, "files_upload_base64", Map.of("dir", "mcp", "name", "bin.dat",
                "contentBase64", java.util.Base64.getEncoder().encodeToString(bin))).get("structuredContent");
        assertEquals("mcp/bin.dat", up.get("saved").get(0).asString());
        assertArrayEquals(bin, Files.readAllBytes(tmpGame.resolve("mcp/bin.dat")));
        call(fullToken, sid, "files_rename", Map.of("from", "mcp/bin.dat", "to", "mcp/bin2.dat"));
        call(fullToken, sid, "files_set_meta", Map.of("path", "mcp/test.ini", "category", "patch"));
        JsonNode fl = call(fullToken, sid, "files_list", Map.of("dir", "mcp")).get("structuredContent");
        assertEquals(2, fl.get("total").asInt(), fl.toString());
        assertTrue(callRaw(fullToken, sid, "files_read_text", Map.of("path", "../outside.txt")).get("isError").asBoolean(), "不能越出根目录");
        call(fullToken, sid, "files_delete", Map.of("path", "mcp", "confirm", true));
        assertFalse(Files.exists(tmpGame.resolve("mcp")));
        JsonNode news = call(fullToken, sid, "create_news", Map.of("title", "MCP 测试公告", "published", false)).get("structuredContent");
        assertTrue(news.get("ok").asBoolean());
        Long newsId = jdbc.queryForObject("SELECT MAX(id) FROM news WHERE title = 'MCP 测试公告'", Long.class);
        call(fullToken, sid, "delete_news", Map.of("id", newsId));
        JsonNode logs = call(fullToken, sid, "get_logs", Map.of("keyword", "mcp:" + fullName, "category", "gm")).get("structuredContent");
        assertTrue(logs.get("matched").asInt() > 0, logs.toString());
        assertTrue(logs.get("lastSeq").asLong() > 0);

        // ---------- 资源 / 提示词 ----------
        JsonNode res = rpc(fullToken, sid, "resources/list", Map.of()).get("resources");
        Set<String> uris = new HashSet<>();
        for (JsonNode r : res) uris.add(r.get("uri").asString());
        assertTrue(uris.contains("dnf://scripts/dnf-api.d.ts"), uris.toString());
        assertTrue(uris.contains("dnf://server/overview"));
        assertTrue(uris.contains("dnf://docs/SCRIPTS.md"), uris.toString());
        assertTrue(uris.contains("dnf://docs/MCP.md"), uris.toString());
        JsonNode typ = rpc(fullToken, sid, "resources/read", Map.of("uri", "dnf://scripts/dnf-api.d.ts")).get("contents").get(0);
        assertTrue(typ.get("text").asString().contains("interface PacketReader"));
        assertTrue(typ.get("text").asString().contains("type DnfLibraryName ="));
        JsonNode ov = rpc(fullToken, sid, "resources/read", Map.of("uri", "dnf://server/overview")).get("contents").get(0);
        assertEquals("application/json", ov.get("mimeType").asString());
        assertEquals(-32002, rpcRaw(fullToken, sid, "resources/read", Map.of("uri", "dnf://docs/NOPE.md")).get("error").get("code").asInt());
        assertTrue(rpc(fullToken, sid, "resources/templates/list", Map.of()).get("resourceTemplates").size() >= 2);
        JsonNode pl = rpc(fullToken, sid, "prompts/list", Map.of()).get("prompts");
        assertTrue(pl.size() >= 2);
        JsonNode pg = rpc(fullToken, sid, "prompts/get", Map.of("name", "troubleshoot_login", "arguments", Map.of("username", "abc")));
        assertTrue(pg.get("messages").get(0).get("content").get("text").asString().contains("abc"));

        // ---------- 批量请求 ----------
        Resp batch = post(fullToken, sid, List.of(req("ping", Map.of()), req("tools/list", Map.of()),
                Map.of("jsonrpc", "2.0", "method", "notifications/cancelled", "params", Map.of("requestId", 1))));
        assertEquals(200, batch.status(), batch.text());
        JsonNode arr = batch.json();
        assertTrue(arr.isArray());
        assertEquals(2, arr.size(), "通知没有响应");

        // ---------- readonly 令牌 ----------
        String rsid = initialize(roToken);
        JsonNode roTools = rpc(roToken, rsid, "tools/list", Map.of()).get("tools");
        assertTrue(roTools.size() < tools.size());
        for (JsonNode t : roTools) assertTrue(t.get("annotations").get("readOnlyHint").asBoolean(), t.get("name").asString());
        JsonNode denied = callRaw(roToken, rsid, "create_account", Map.of("username", user + "r", "password", "secret123"));
        assertTrue(denied.get("isError").asBoolean());
        assertTrue(denied.get("content").get(0).get("text").asString().contains("只读"), denied.toString());
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM accounts WHERE username = ?", Integer.class, user + "r"));
        assertTrue(callRaw(roToken, rsid, "db_execute", Map.of("sql", "DELETE FROM news WHERE id = -1", "confirm", true)).get("isError").asBoolean());
        assertEquals("resultset", call(roToken, rsid, "db_query", Map.of("sql", "SELECT 1 AS x")).get("structuredContent").get("type").asString());
        assertTrue(call(roToken, rsid, "server_status", Map.of()).get("structuredContent").get("uptimeMs").asLong() > 0);

        // 停用令牌后立即 401
        it.ok("PUT", "/api/admin/mcp/tokens/" + roId, Map.of("enabled", false));
        assertEquals(401, post(roToken, rsid, req("ping", Map.of())).status());

        // ---------- 审计日志 ----------
        String op = "mcp:" + fullName;
        Integer audits = jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ?", Integer.class, op);
        assertTrue(audits >= 8, "MCP 写操作应写审计日志：" + audits);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action = '新建频道'", Integer.class, op));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action = '创建账号'", Integer.class, op));
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action = '执行 JS'", Integer.class, op) >= 1);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ?", Integer.class, "mcp:" + roName));
        JsonNode al = call(fullToken, sid, "get_audit_log", Map.of("q", op, "size", 5)).get("structuredContent");
        assertTrue(al.get("total").asInt() >= 8);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE operator = ? AND action = '创建 MCP 令牌' AND target = ?",
                Integer.class, it.adminName, fullName));
        assertNotNull(jdbc.queryForObject("SELECT last_used_at FROM mcp_tokens WHERE id = ?", Object.class, fullId));

        // ---------- 结束会话 ----------
        Resp del = send("DELETE", fullToken, sid, null, null);
        assertEquals(204, del.status(), del.text());
        assertEquals(404, post(fullToken, sid, req("ping", Map.of())).status());
        assertEquals(405, send("GET", fullToken, null, null, null).status());

        // ---------- 删除令牌 ----------
        it.ok("DELETE", "/api/admin/mcp/tokens/" + fullId, null);
        assertEquals(401, post(fullToken, null, Map.of("jsonrpc", "2.0", "id", 1, "method", "initialize", "params", Map.of())).status());
    }

    @Test
    void agentSkillDownload() throws Exception {
        HttpResponse<byte[]> r = http.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + "/download/agent-skill.zip")).GET().build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(200, r.statusCode());
        Map<String, String> files = new LinkedHashMap<>();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(r.body()), StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) files.put(e.getName(), new String(z.readAllBytes(), StandardCharsets.UTF_8));
        }
        String skill = files.get("dnf60-server-admin/SKILL.md");
        assertNotNull(skill, files.keySet().toString());
        assertTrue(skill.startsWith("---"), "SKILL.md 需要 YAML frontmatter");
        assertTrue(skill.contains("name: dnf60-server-admin"));
        for (String ref : List.of("mcp-tools.md", "script-api.md", "protocol-notes.md", "pvf-editing.md", "server-config.md", "troubleshooting.md")) {
            assertNotNull(files.get("dnf60-server-admin/references/" + ref), "缺少 references/" + ref);
        }
        // mcp-tools.md 覆盖全部工具
        String toolsDoc = files.get("dnf60-server-admin/references/mcp-tools.md");
        for (var t : registry.all()) assertTrue(toolsDoc.contains("`" + t.name() + "`"), "mcp-tools.md 缺少 " + t.name());
    }

    // ------------------------------------------------------------------ MCP 客户端

    record Resp(int status, byte[] body, java.net.http.HttpHeaders headers) {
        JsonNode json() { return ItSupport.JSON.readTree(body); }
        String text() { return new String(body, StandardCharsets.UTF_8); }
    }

    Map<String, Object> req(String method, Object params) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("jsonrpc", "2.0");
        m.put("id", ++rpcId);
        m.put("method", method);
        m.put("params", params);
        return m;
    }

    Resp post(String token, String session, Object body) throws Exception {
        return send(token, session, body, "2025-06-18");
    }

    Resp send(String token, String session, Object body, String version) throws Exception {
        return send("POST", token, session, body, version);
    }

    Resp send(String method, String token, String session, Object body, String version) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + "/mcp"))
                .timeout(Duration.ofSeconds(60))
                .header("Accept", "application/json, text/event-stream");
        if (token != null) b.header("Authorization", "Bearer " + token);
        if (session != null) b.header("Mcp-Session-Id", session);
        if (version != null) b.header("MCP-Protocol-Version", version);
        if (body != null) {
            b.header("Content-Type", "application/json");
            b.method(method, HttpRequest.BodyPublishers.ofString(ItSupport.JSON.writeValueAsString(body), StandardCharsets.UTF_8));
        } else {
            b.method(method, HttpRequest.BodyPublishers.noBody());
        }
        HttpResponse<byte[]> r = http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
        return new Resp(r.statusCode(), r.body(), r.headers());
    }

    int withOrigin(String token, String session, String origin) throws Exception {
        HttpRequest r = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + "/mcp"))
                .header("Authorization", "Bearer " + token).header("Mcp-Session-Id", session).header("Origin", origin)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(ItSupport.JSON.writeValueAsString(req("ping", Map.of())))).build();
        return http.send(r, HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /** initialize → notifications/initialized，返回会话 id。 */
    String initialize(String token) throws Exception {
        Map<String, Object> params = Map.of("protocolVersion", "2025-06-18", "capabilities", Map.of(),
                "clientInfo", Map.of("name", "McpIT", "version", "1.0"));
        Resp r = send(token, null, req("initialize", params), null);
        assertEquals(200, r.status(), r.text());
        String sid = r.headers().firstValue("Mcp-Session-Id").orElse(null);
        assertNotNull(sid, "initialize 应返回 Mcp-Session-Id");
        JsonNode res = r.json().get("result");
        assertEquals("2025-06-18", res.get("protocolVersion").asString());
        assertEquals("dnf60-server", res.get("serverInfo").get("name").asString());
        assertNotNull(res.get("serverInfo").get("version"));
        assertFalse(res.get("capabilities").get("tools").get("listChanged").asBoolean());
        assertTrue(res.get("capabilities").get("resources").isObject());
        assertTrue(res.get("capabilities").get("prompts").isObject());
        assertTrue(res.get("instructions").asString().contains("DNF"));
        Resp n = post(token, sid, Map.of("jsonrpc", "2.0", "method", "notifications/initialized"));
        assertEquals(202, n.status(), n.text());
        return sid;
    }

    JsonNode rpcRaw(String token, String sid, String method, Object params) throws Exception {
        Resp r = post(token, sid, req(method, params));
        assertEquals(200, r.status(), method + " → " + r.text());
        JsonNode j = r.json();
        assertEquals("2.0", j.get("jsonrpc").asString());
        return j;
    }

    JsonNode rpc(String token, String sid, String method, Object params) throws Exception {
        JsonNode j = rpcRaw(token, sid, method, params);
        assertTrue(j.get("error") == null, method + " → " + j);
        return j.get("result");
    }

    JsonNode callRaw(String token, String sid, String tool, Map<String, Object> args) throws Exception {
        JsonNode r = rpc(token, sid, "tools/call", Map.of("name", tool, "arguments", args));
        assertEquals("text", r.get("content").get(0).get("type").asString());
        return r;
    }

    /** 调用工具并断言成功。 */
    JsonNode call(String token, String sid, String tool, Map<String, Object> args) throws Exception {
        JsonNode r = callRaw(token, sid, tool, args);
        assertFalse(r.get("isError").asBoolean(), tool + " → " + r.get("content").get(0).get("text").asString());
        assertNotNull(r.get("structuredContent"), tool);
        return r;
    }

    static boolean annotation(JsonNode tools, String name, String key) {
        for (JsonNode t : tools) if (t.get("name").asString().equals(name)) return t.get("annotations").get(key).asBoolean();
        throw new AssertionError("没有工具 " + name);
    }
}
