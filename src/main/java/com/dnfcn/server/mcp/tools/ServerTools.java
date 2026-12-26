package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.log.CrashReportService;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.web.admin.DashboardController;
import com.dnfcn.server.web.admin.ServerAdminController;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 服务器状态（仪表盘、会话、公告、日志、审计）与服务器设置 / 频道管理工具。
 * 全部直接调用 {@link DashboardController} / {@link ServerAdminController}，校验与审计与控制台一致。
 */
@Component
public class ServerTools implements McpToolProvider {

    private final DashboardController dashboard;
    private final ServerAdminController server;
    private final LogHub logs;
    private final CrashReportService crashes;

    public ServerTools(DashboardController dashboard, ServerAdminController server, LogHub logs, CrashReportService crashes) {
        this.dashboard = dashboard;
        this.server = server;
        this.logs = logs;
        this.crashes = crashes;
    }

    @Override
    public int order() { return 10; }

    @Override
    public void register(McpToolRegistry r) {
        // ------------------------------------------------------------ 状态
        r.tool("server_status").title("服务器状态")
                .desc("仪表盘全部信息：运行时长、内存、TCP 会话数、在线角色数、账号/角色总数、网关与频道监听状态、业务线程、脚本统计（总数/代次/调用/错误）、"
                        + "PVF 加载状态、客户端文件清单版本、服务器配置（名称、对外 IP、Web 地址、频道运行状态、UDP 端口）。排查任何问题前先看这里。")
                .read().handler((a, c) -> dashboard.dashboard());

        r.tool("list_sessions").title("在线会话列表")
                .desc("列出当前 TCP 会话（网关 BRIDGE 与频道 CHANNEL）：会话 id、来源、端口、频道号、IP、连接/活跃时间、收发包数、业务线程、账号、角色、等级、职业。"
                        + "支持按来源、频道、关键字过滤与分页。会话 id 可用于 kick_session 与 eval_js 的 sessionId。")
                .schema(Schema.obj()
                        .enumStr("scope", "来源过滤", false, "CHANNEL", "BRIDGE")
                        .integer("channelId", "频道号过滤", false)
                        .str("q", "关键字：匹配账号名、角色名或 IP（包含即可）", false)
                        .bool("playingOnly", "只列出已选角色（在游戏中）的会话", false, false)
                        .integer("offset", "跳过条数", 0, 1_000_000, 0)
                        .integer("limit", "返回条数", 1, 500, 100))
                .read().handler((a, c) -> {
                    String scope = a.str("scope");
                    Integer ch = a.integer("channelId");
                    String q = a.str("q") == null ? null : a.str("q").toLowerCase(Locale.ROOT);
                    boolean playing = a.bool("playingOnly", false);
                    List<Map<String, Object>> all = dashboard.sessions();
                    List<Map<String, Object>> f = new ArrayList<>();
                    for (Map<String, Object> m : all) {
                        if (scope != null && !scope.equals(m.get("scope"))) continue;
                        if (ch != null && !ch.equals(m.get("channelId"))) continue;
                        if (playing && m.get("characterId") == null) continue;
                        if (q != null && !(contains(m.get("username"), q) || contains(m.get("characterName"), q) || contains(m.get("remoteIp"), q))) continue;
                        f.add(m);
                    }
                    return Page.of(f, a.integer("offset", 0), a.integer("limit", 100));
                });

        r.tool("kick_session").title("踢下线会话")
                .desc("按会话 id 断开一个 TCP 连接（角色存档会先自动落库）。会话 id 来自 list_sessions。会影响玩家，操作前请确认。")
                .schema(Schema.obj().integer("sessionId", "会话 id", true))
                .destructive().handler((a, c) -> dashboard.kick(a.reqLong("sessionId"), c.req()));

        r.tool("broadcast_message").title("全服公告")
                .desc("向所有在线角色发送系统公告（调用公共库 gm.broadcast(null, message)），返回脚本结果。所有在线玩家都会看到，请注意措辞。")
                .schema(Schema.obj().str("message", "公告内容（建议 100 字以内）", true, 500))
                .write().handler((a, c) -> dashboard.broadcast(new DashboardController.Broadcast(a.reqStr("message")), c.req()));

        r.tool("get_logs").title("实时日志")
                .desc("读取内存中的运行日志（最近 5000 条）：协议收发 packet、脚本输出与错误 script、系统 system、GM/MCP 操作 gm。"
                        + "after 传上次返回的 lastSeq 可增量读取；level/category/keyword 过滤；返回最新的 limit 条。未实现协议的警告关键字为「未实现协议」。")
                .schema(Schema.obj()
                        .integer("after", "只返回序号大于此值的日志（上次结果的 lastSeq），0 表示全部", 0, Long.MAX_VALUE, 0)
                        .integer("limit", "最多返回条数（取过滤后最新的）", 1, 1000, 200)
                        .enumStr("level", "最低级别：DEBUG < INFO < WARN < ERROR", false, "DEBUG", "INFO", "WARN", "ERROR")
                        .enumStr("category", "分类", false, "packet", "script", "system", "gm")
                        .str("keyword", "关键字（匹配消息或会话描述，不区分大小写）", false)
                        .integer("maxMessageChars", "单条消息最大字符数（十六进制载荷很长时截断）", 100, 20000, 2000))
                .read().handler((a, c) -> {
                    long after = a.lng("after") == null ? 0 : a.lng("after");
                    int limit = a.integer("limit", 200);
                    int minLevel = levelRank(a.str("level", "DEBUG"));
                    String cat = a.str("category");
                    String kw = a.str("keyword") == null ? null : a.str("keyword").toLowerCase(Locale.ROOT);
                    int maxChars = a.integer("maxMessageChars", 2000);
                    List<LogHub.Entry> src = logs.since(after, 5000);
                    List<Map<String, Object>> hit = new ArrayList<>();
                    long lastSeq = after;
                    for (LogHub.Entry e : src) {
                        lastSeq = Math.max(lastSeq, e.seq());
                        if (levelRank(e.level()) < minLevel) continue;
                        if (cat != null && !cat.equals(e.category())) continue;
                        if (kw != null && !(contains(e.message(), kw) || contains(e.session(), kw))) continue;
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("seq", e.seq());
                        m.put("time", e.time());
                        m.put("level", e.level());
                        m.put("category", e.category());
                        m.put("session", e.session());
                        String msg = e.message() == null ? "" : e.message();
                        m.put("message", msg.length() > maxChars ? msg.substring(0, maxChars) + "…（共 " + msg.length() + " 字符）" : msg);
                        hit.add(m);
                    }
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("matched", hit.size());
                    out.put("truncated", hit.size() > limit);
                    out.put("lastSeq", lastSeq);
                    out.put("items", hit.size() > limit ? hit.subList(hit.size() - limit, hit.size()) : hit);
                    return out;
                });

        r.tool("get_audit_log").title("审计日志")
                .desc("后台操作审计（控制台与 MCP 的写操作都会记录，MCP 操作人为 mcp:<令牌名>）。按时间倒序分页；q 匹配操作人、动作或对象。")
                .schema(Schema.obj()
                        .integer("page", "页码，从 1 开始", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 50)
                        .str("q", "关键字（操作人 / 动作 / 对象，模糊匹配）", false))
                .read().handler((a, c) -> dashboard.audit(a.integer("page", 1), a.integer("size", 50), a.str("q")));

        // ------------------------------------------------------------ 服务器设置
        r.tool("get_server_settings").title("服务器设置")
                .desc("服务器名称、对外地址模式（fixed 固定 IPv4 / ddns 域名）与值、对外 Web 端口与地址、解析后的对外 IP、DDNS 解析状态、"
                        + "以及只能在 application.yml 修改（需重启）的网关端口、UDP 端口、监听地址、HTTP 端口。")
                .read().handler((a, c) -> server.settings());

        r.tool("update_server_settings").title("修改服务器设置")
                .desc("修改服务器名称 / 对外地址 / 对外 Web 端口 / 对外 Web 地址，立即生效（网关下发的频道 IP、登录器 host、补丁 ini 都会使用新值）。"
                        + "省略的字段不改。publicHostMode=fixed 时 publicHostValue 必须是 IPv4，ddns 时必须是合法域名（保存后立即解析一次）。"
                        + "webUrl 为空串表示用 http://对外地址:webPort。修改对外地址会影响玩家连接，请先确认。")
                .schema(Schema.obj()
                        .str("serverName", "服务器名称（≤64 字）", false, 64)
                        .enumStr("publicHostMode", "对外地址模式", false, "fixed", "ddns")
                        .str("publicHostValue", "对外地址：IPv4 或域名", false, 253)
                        .integer("webPort", "对外 Web 端口（只用于拼接默认对外 Web 地址，不改实际监听端口）", false, 1, 65535)
                        .str("webUrl", "对外 Web 地址，如 https://dnf.example.com；空串表示自动拼接", false, 255))
                .write().handler((a, c) -> server.saveSettings(new ServerAdminController.SettingsReq(a.str("serverName"), a.str("publicHostMode"),
                        a.str("publicHostValue"), a.integer("webPort"), a.str("webUrl")), c.req()));

        r.tool("resolve_ddns").title("立即解析 DDNS")
                .desc("立即解析服务器与各频道用到的全部 DDNS 域名，返回服务器对外 IP、错误与每个域名的解析结果。更换域名解析后用它让新 IP 立即生效。")
                .write().idempotent().handler((a, c) -> server.resolve(c.req()));

        // ------------------------------------------------------------ 频道
        r.tool("list_channels").title("频道列表")
                .desc("全部频道的配置与运行状态：id、端口、名称、类型（normal/pvp）、最大人数、地址覆盖、最终对外 IP、启用、排序、备注、"
                        + "running（是否在监听）、paused（PVF 应用中暂停接受连接）、error（最近一次监听失败原因）、connections（TCP 会话数）、online（在游戏中的角色数）。")
                .read().handler((a, c) -> Page.wrap(server.channels()));

        Schema channelFields = Schema.obj()
                .integer("port", "监听端口（1~65535，不能与网关、Web、其他频道冲突）", false, 1, 65535)
                .str("name", "频道显示名（≤32 字）", false, 32)
                .enumStr("type", "频道类型：normal 普通 / pvp 决斗", false, "normal", "pvp")
                .integer("maxUsers", "最大人数（下发给客户端显示负载）", false, 1, 100000)
                .enumStr("hostMode", "地址覆盖：inherit 继承服务器（默认）/ fixed 固定 IPv4 / ddns 域名", false, "inherit", "fixed", "ddns")
                .str("hostValue", "覆盖地址值（inherit 时忽略）", false, 253)
                .bool("enabled", "是否启用：启用立即监听，停用立即停止监听并断开该频道玩家", false)
                .integer("sortOrder", "排序（小在前），决定网关下发频道的顺序", false)
                .str("remark", "备注（≤255 字）", false, 255);

        r.tool("create_channel").title("新建频道")
                .desc("新建频道并（启用时）立即监听。id 为频道号 1~255（客户端以 Channel N 匹配 channel_info 映射），创建后不可修改。"
                        + "监听失败（端口被占用）时配置仍会保存，返回带 warning。")
                .schema(Schema.obj()
                        .integer("id", "频道号 1~255", true, 1, 255)
                        .integer("port", "监听端口", true, 1, 65535)
                        .str("name", "频道显示名（≤32 字），缺省为「频道 N」", false, 32)
                        .enumStr("type", "normal 普通 / pvp 决斗，默认 normal", false, "normal", "pvp")
                        .integer("maxUsers", "最大人数，默认 1000", false, 1, 100000)
                        .enumStr("hostMode", "地址覆盖，默认 inherit", false, "inherit", "fixed", "ddns")
                        .str("hostValue", "覆盖地址值", false, 253)
                        .bool("enabled", "是否启用，默认 true", false, true)
                        .integer("sortOrder", "排序，默认排最后", false)
                        .str("remark", "备注", false, 255))
                .write().handler((a, c) -> server.create(channelReq(a, a.integer("id")), c.req()));

        r.tool("update_channel").title("修改频道")
                .desc("修改频道配置，省略的字段不改，频道号不可改。改端口会关闭旧端口（玩家先落库再断开）并监听新端口；改名称/类型/人数原地生效；"
                        + "enabled=false 立即停止监听并断开玩家。改端口或停用会踢人，请先确认。")
                .schema(channelFields.integer("id", "要修改的频道号", true, 1, 255))
                .write().handler((a, c) -> server.update(a.reqInt("id"), channelReq(a, null), c.req()));

        r.tool("delete_channel").title("删除频道")
                .desc("停止监听、断开该频道所有玩家（先落库）并删除配置。返回断开的连接数。不可撤销（可重新新建）。")
                .schema(Schema.obj().integer("id", "频道号", true, 1, 255).confirm("会断开该频道所有在线玩家并删除频道配置"))
                .destructive().handler((a, c) -> server.delete(a.reqInt("id"), c.req()));

        r.tool("start_channel").title("启动频道")
                .desc("开始监听频道端口（只改变本次运行状态，不改 enabled）。端口被占用时返回失败原因。")
                .schema(Schema.obj().integer("id", "频道号", true, 1, 255))
                .write().idempotent().handler((a, c) -> server.start(a.reqInt("id"), c.req()));

        r.tool("stop_channel").title("停止频道")
                .desc("关闭频道监听端口，该频道所有玩家先落库再断开（最多等 15 秒）。只改变本次运行状态，不改 enabled，服务端重启后按 enabled 恢复。返回 kicked 断开数。")
                .schema(Schema.obj().integer("id", "频道号", true, 1, 255).confirm("会断开该频道所有在线玩家"))
                .destructive().handler((a, c) -> server.stop(a.reqInt("id"), c.req()));

        r.tool("restart_channel").title("重启频道")
                .desc("停止后重新监听频道（断开该频道所有玩家，先落库）。用于端口变更未生效（restartPending）或频道异常时。")
                .schema(Schema.obj().integer("id", "频道号", true, 1, 255).confirm("会断开该频道所有在线玩家"))
                .destructive().handler((a, c) -> server.restart(a.reqInt("id"), c.req()));

        // ------------------------------------------------------------ 客户端崩溃日志
        r.tool("list_crash_reports").title("客户端崩溃日志列表")
                .desc("查询玩家客户端自动或手动上报的崩溃/诊断日志列表（不含大文本正文）：id、版本、触发方式、账号、IP、退出码、崩溃模块偏移、系统、游戏目录、摘要、上报时间。")
                .schema(Schema.obj()
                        .str("q", "关键字过滤（匹配账号、IP、崩溃位置、退出码、摘要、目录）", false)
                        .integer("page", "页码（从 1 开始）", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 50))
                .read().handler((a, c) -> crashes.list(a.integer("page", 1), a.integer("size", 50), a.str("q")));

        r.tool("get_crash_report").title("客户端崩溃日志详情")
                .desc("按 id 获取单条客户端崩溃/诊断日志完整内容，包括关键补丁文件完整性校验、plugins/plugins.log、解码后的 DNF.trc、launcher.log 与补充堆栈信息。")
                .schema(Schema.obj().integer("id", "崩溃日志 id", true))
                .read().handler((a, c) -> crashes.get(a.reqLong("id")));
    }

    private static ServerAdminController.ChannelReq channelReq(com.dnfcn.server.mcp.McpArgs a, Integer id) {
        return new ServerAdminController.ChannelReq(id, a.integer("port"), a.str("name"), a.str("type"), a.integer("maxUsers"),
                a.str("hostMode"), a.str("hostValue"), a.bool("enabled"), a.integer("sortOrder"), a.str("remark"));
    }

    static boolean contains(Object v, String lowerKeyword) {
        return v != null && String.valueOf(v).toLowerCase(Locale.ROOT).contains(lowerKeyword);
    }

    private static int levelRank(String level) {
        return switch (level == null ? "" : level.toUpperCase(Locale.ROOT)) {
            case "ERROR" -> 3;
            case "WARN" -> 2;
            case "INFO" -> 1;
            default -> 0;
        };
    }
}
