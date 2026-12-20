package com.dnfcn.server.mcp;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** MCP 提示词（prompts/list、prompts/get）：常用运维流程的引导。 */
@Component
public class McpPrompts {

    private record Arg(String name, String description, boolean required) {}

    private record Prompt(String name, String title, String description, List<Arg> args) {}

    private static final List<Prompt> PROMPTS = List.of(
            new Prompt("troubleshoot_login", "排查玩家无法登录", "按标准流程排查某个玩家登录器或游戏登录失败的原因",
                    List.of(new Arg("username", "玩家账号名", true), new Arg("symptom", "现象（如：登录器提示账号或密码错误 / 卡在频道选择 / 选角后掉线）", false))),
            new Prompt("add_protocol", "新增一个协议", "根据抓包或未实现协议日志，编写并热更新一个新的 JS 协议脚本",
                    List.of(new Arg("packetId", "协议号（频道上行 cls=1 的 id）", true),
                            new Arg("scope", "来源：CHANNEL（默认）/ BRIDGE / UDP", false),
                            new Arg("description", "协议用途、请求格式或抓包十六进制", false))),
            new Prompt("modify_pvf_item", "修改 PVF 物品并应用", "查找物品 → 修改 PVF 源文件 → 审阅差异 → 在用户确认后一键应用",
                    List.of(new Arg("item", "物品名称或编号", true), new Arg("change", "要做的修改（如：需求等级改为 30）", true))),
            new Prompt("handle_unhandled_packets", "处理未实现协议", "统计未实现协议日志，按影响排序并给出实现建议",
                    List.of()));

    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Prompt p : PROMPTS) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", p.name());
            m.put("title", p.title());
            m.put("description", p.description());
            List<Map<String, Object>> args = new ArrayList<>();
            for (Arg a : p.args()) args.add(Map.of("name", a.name(), "description", a.description(), "required", a.required()));
            m.put("arguments", args);
            out.add(m);
        }
        return out;
    }

    public Map<String, Object> get(String name, Map<String, Object> arguments) {
        Prompt p = PROMPTS.stream().filter(x -> x.name().equals(name)).findFirst()
                .orElseThrow(() -> McpException.invalidParams("提示词不存在: " + name));
        Map<String, Object> a = arguments == null ? Map.of() : arguments;
        for (Arg x : p.args()) {
            if (x.required() && (a.get(x.name()) == null || String.valueOf(a.get(x.name())).isBlank())) {
                throw McpException.invalidParams("提示词 " + name + " 缺少参数 " + x.name());
            }
        }
        String text = switch (name) {
            case "troubleshoot_login" -> troubleshoot(str(a, "username"), str(a, "symptom"));
            case "add_protocol" -> addProtocol(str(a, "packetId"), str(a, "scope"), str(a, "description"));
            case "modify_pvf_item" -> modifyItem(str(a, "item"), str(a, "change"));
            default -> unhandled();
        };
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("role", "user");
        msg.put("content", Map.of("type", "text", "text", text));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("description", p.description());
        out.put("messages", List.of(msg));
        return out;
    }

    private static String str(Map<String, Object> a, String k) {
        Object v = a.get(k);
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static String troubleshoot(String user, String symptom) {
        return """
                请排查玩家「%s」无法登录的问题。%s
                按以下顺序使用 dnf60 MCP 工具，只做读取，确认原因后再向我提出修复建议，未经我同意不要做任何修改：
                1. get_account（username=%s）：账号是否存在、status 是否为 1（封禁）及 banReason、role、是否在线、名下角色。
                2. server_status 与 list_channels：频道是否 running、paused（PVF 应用中）、error（端口监听失败）；对外 IP（config.publicHost）是否为空。
                3. get_server_settings：对外地址模式与值；ddns 模式时检查 ddns.error，必要时 resolve_ddns。对外 IP 与玩家实际可访问的地址是否一致。
                4. list_sessions q=%s：是否有残留会话（同账号重复登录会踢掉旧连接）。
                5. get_logs keyword=%s（以及 level=WARN、category=script level=ERROR）：登录协议（频道 cls=1 id=1 LOGIN）是否报错、票据校验失败、脚本异常。
                6. get_audit_log q=%s：最近是否有人封禁、改密码或删角色。
                最后给出：结论（原因）、证据（引用工具结果中的关键字段）、建议的修复步骤（标明哪些操作会影响玩家）。
                """.formatted(user, symptom.isEmpty() ? "" : "现象：" + symptom + "。", user, user, user, user);
    }

    private static String addProtocol(String id, String scope, String desc) {
        String sc = scope.isEmpty() ? "CHANNEL" : scope.toUpperCase();
        return """
                请为 DNF 60 服务端新增协议脚本：scope=%s，packetId=%s。%s
                步骤：
                1. get_script scope=%s cls=%s packetId=%s 确认还没有实现；get_unhandled_packets 与 get_logs keyword=未实现协议 查看该协议的出现次数与十六进制载荷。
                2. 读资源 dnf://scripts/dnf-api.d.ts（或 get_script_typings）和 dnf://docs/SCRIPTS.md，了解 handle(s, pkt) 约定、PacketReader/Writer、s.reply/s.notify、存档 s.ch。
                3. 用 list_scripts q=关键字 找相近的已实现协议，用 get_script 读取作为参考；业务逻辑尽量放进公共库（get_script kind=LIBRARY name=…）。
                4. 写出完整脚本（文件头注释 @kind protocol / @scope / @cls / @id / @name / @title / @category / @desc），先 validate_script，通过后把方案和源码给我确认。
                5. 我确认后再 create_script（保存即热更新，玩家不掉线），然后用 get_logs category=script level=ERROR 观察是否报错。
                注意：上行载荷按 16 字节补零，不能用 pkt.remaining() 判断字段是否存在；不要用 db.exec 改当前角色的表，改 s.ch。
                """.formatted(sc, id, desc.isEmpty() ? "" : "说明/抓包：" + desc, sc, "BRIDGE".equals(sc) ? "0" : "1", id);
    }

    private static String modifyItem(String item, String change) {
        return """
                请修改 PVF 中的物品「%s」：%s。
                步骤：
                1. pvf_search_items q=%s 找到物品编号，pvf_get_item 取得 path。
                2. pvf_read 读取该文件完整内容，按要求修改对应标签（保持原有格式与 CRLF，CP949 文件里不要写简体中文）。
                3. pvf_write 保存为待应用变更，再用 pvf_pending_diff 核对差异，把差异给我看。
                4. pvf_pending_list 检查是否有其他人的待应用变更或冲突。
                5. 只有在我明确同意后才调用 pvf_apply（会断开所有在线玩家，应避开高峰期；先用 server_status 看在线人数并告诉我），
                   然后用 pvf_apply_status 轮询直到完成，失败时报告 error 与 rolledBack。
                6. 应用成功后用 pvf_get_item 复核新值，并提醒玩家需要重启登录器下载新 PVF。
                """.formatted(item, change, item);
    }

    private static String unhandled() {
        return """
                请整理当前未实现的协议：
                1. get_unhandled_packets 获取按次数排序的统计；get_logs keyword=未实现协议 limit=200 获取十六进制载荷样本。
                2. 对出现次数最多的前 10 个，用 list_scripts 与 docs（dnf://docs/SCRIPTS.md、SCRIPTS_ITEMS.md、SCRIPTS_DUNGEON.md、SCRIPTS_SOCIAL.md）判断它属于哪个功能、是否只需「静默」处理（只收不回）。
                3. 输出表格：来源:cls:id、次数、推测功能、建议（静默 / 需要实现 / 可忽略）、依据。
                不要直接创建脚本；需要实现的协议请逐个和我确认后再按「新增一个协议」流程处理。
                """;
    }
}
