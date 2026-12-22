package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.mcp.McpArgs;
import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.web.admin.AccountAdminController;
import com.dnfcn.server.web.admin.CharacterAdminController;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.TreeSet;

/**
 * 账号与角色管理工具，直接调用 {@link AccountAdminController} / {@link CharacterAdminController}：
 * 在线玩家的修改同样在其会话线程里改内存存档、落库并调用 gm 公共库推送客户端。
 */
@Component
public class PlayerTools implements McpToolProvider {

    private final AccountAdminController accounts;
    private final CharacterAdminController characters;
    private final AuthService auth;

    public PlayerTools(AccountAdminController accounts, CharacterAdminController characters, AuthService auth) {
        this.accounts = accounts;
        this.characters = characters;
        this.auth = auth;
    }

    @Override
    public int order() { return 20; }

    @Override
    public void register(McpToolRegistry r) {
        // ------------------------------------------------------------ 账号
        r.tool("list_accounts").title("账号列表")
                .desc("分页查询账号：id、账号名、身份 role（0 玩家 / 1 GM / 2 超级管理员）、状态 status（0 正常 / 1 封禁）、封禁原因、点券 cera、代币券 ceraPoint、"
                        + "角色栏位、邮箱、注册与最后登录时间/IP、角色数、是否在线。q 匹配账号名、账号 id 或最后登录 IP。")
                .schema(Schema.obj()
                        .str("q", "关键字：账号名（模糊）、账号 id（精确）或最后登录 IP（模糊）", false)
                        .integer("role", "身份过滤：0 玩家 1 GM 2 超级管理员", false, 0, 2)
                        .integer("status", "状态过滤：0 正常 1 封禁", false, 0, 1)
                        .integer("page", "页码，从 1 开始", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 20))
                .read().handler((a, c) -> accounts.list(a.str("q"), a.integer("role"), a.integer("status"), a.integer("page", 1), a.integer("size", 20)));

        r.tool("get_account").title("账号详情")
                .desc("按账号 id 或账号名查询账号详情（含名下全部角色，包括已删除的，以及是否在线）。")
                .schema(Schema.obj()
                        .integer("id", "账号 id（与 username 二选一）", false)
                        .str("username", "账号名（与 id 二选一）", false))
                .read().handler((a, c) -> accounts.get(accountId(a)));

        r.tool("create_account").title("创建账号")
                .desc("创建账号。账号名 3~20 位字母/数字/下划线；密码 6~32 位可见 ASCII 且不含 ? 和 \"；role 默认 0 玩家。")
                .schema(Schema.obj()
                        .str("username", "账号名", true, 20)
                        .str("password", "密码", true, 32)
                        .integer("role", "身份：0 玩家（默认）1 GM 2 超级管理员", false, 0, 2))
                .write().handler((a, c) -> accounts.create(new AccountAdminController.CreateReq(a.reqStr("username"), a.reqStr("password"), a.integer("role")), c.req()));

        r.tool("update_account").title("修改账号")
                .desc("修改账号字段（只传要改的）：status 1 封禁（立即踢下线并吊销登录票据）/ 0 解封、banReason、cera 点券、ceraPoint 代币券、maxSlots 角色栏位 1~32、"
                        + "email、role 身份（不能改令牌创建人自己的身份）。玩家在线时在其会话线程修改内存存档并落库，再调用 gm.syncAccount 推送点券。")
                .schema(Schema.obj()
                        .integer("id", "账号 id", true)
                        .integer("status", "0 正常 / 1 封禁", false, 0, 1)
                        .str("banReason", "封禁原因", false, 255)
                        .integer("cera", "点券（设置为该值，不是增量）", false, 0, Long.MAX_VALUE)
                        .integer("ceraPoint", "代币券（设置为该值）", false, 0, Long.MAX_VALUE)
                        .integer("maxSlots", "角色栏位数", false, 1, 32)
                        .str("email", "邮箱", false, 128)
                        .integer("role", "身份：0 玩家 1 GM 2 超级管理员", false, 0, 2))
                .write().idempotent().handler((a, c) -> accounts.update(a.reqLong("id"),
                        a.pick("status", "banReason", "cera", "ceraPoint", "maxSlots", "email", "role"), c.req()));

        r.tool("reset_account_password").title("重置账号密码")
                .desc("重置账号密码并吊销其 Web 令牌与登录票据。不能重置同级或更高身份账号的密码（令牌创建人自己除外）。")
                .schema(Schema.obj().integer("id", "账号 id", true).str("password", "新密码（6~32 位可见 ASCII，不含 ? 和 \"）", true, 32))
                .write().idempotent().handler((a, c) -> accounts.password(a.reqLong("id"), new AccountAdminController.PasswordReq(a.reqStr("password")), c.req()));

        r.tool("kick_account").title("踢下线账号")
                .desc("断开该账号的所有游戏连接（存档先自动落库）。")
                .schema(Schema.obj().integer("id", "账号 id", true))
                .destructive().idempotent().handler((a, c) -> accounts.kick(a.reqLong("id"), c.req()));

        r.tool("delete_account").title("删除账号")
                .desc("永久删除账号（先断开其连接）。账号下的角色等数据按外键级联删除，不可恢复；只想禁止登录请用 update_account 封禁。")
                .schema(Schema.obj().integer("id", "账号 id", true).confirm("会永久删除账号及其角色数据，不可恢复"))
                .destructive().handler((a, c) -> accounts.delete(a.reqLong("id"), c.req()));

        // ------------------------------------------------------------ 角色
        r.tool("list_characters").title("角色列表")
                .desc("分页查询角色：id、账号、角色名、职业 job、转职 growType、等级、经验、金币、SP、城镇/区域、疲劳、创建/最后登录时间、游戏时长、是否在线。"
                        + "q 匹配角色名、角色 id 或账号名；deleted=true 查看已删除（可 restore_character 恢复）。")
                .schema(Schema.obj()
                        .str("q", "关键字：角色名（模糊）、角色 id（精确）或账号名（模糊）", false)
                        .integer("accountId", "账号 id", false)
                        .integer("job", "职业编号（见 pvf_list_jobs）", false)
                        .bool("online", "只看在线角色", false, false)
                        .bool("deleted", "查看已删除的角色", false, false)
                        .integer("page", "页码", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 20))
                .read().handler((a, c) -> characters.list(a.str("q"), a.lng("accountId"), a.integer("job"), a.bool("online", false),
                        a.bool("deleted", false), a.integer("page", 1), a.integer("size", 20)));

        r.tool("get_character").title("角色完整存档")
                .desc("角色完整存档：characters 行（camelCase 字段）、物品 items（space/slot/itemId/count/upgrade…，space 0 主背包 1 个人仓库 2 账号金库 3 穿戴栏 4 时装栏）、"
                        + "技能 skills、任务 quests（state 1 进行中 2 已完成）、副本 dungeons、flags、kv 扩展存储、账号点券、最近 50 封邮件、是否在线与会话 id。"
                        + "在线时读取内存中的最新数据。")
                .schema(Schema.obj().integer("id", "角色 id", true))
                .read().handler((a, c) -> characters.get(a.reqLong("id")));

        String editable = String.join(", ", new TreeSet<>(CharacterAdminController.EDITABLE));
        r.tool("update_character").title("修改角色字段")
                .desc("修改角色主表字段（fields 中只放要改的）。可改字段：" + editable + "。角色名 1~12 字且不能重名。"
                        + "单独修改 level 时会自动把 exp 同步为该等级起始经验，单独修改 exp 时会自动同步 level，同时修改时会校验区间防止经验条出现负数。"
                        + "在线时在会话线程改内存存档并落库，再调用 gm.syncCharacter 推送客户端；离线直接改库。物品/任务请用 give_item / complete_quest。")
                .schema(Schema.obj()
                        .integer("id", "角色 id", true)
                        .object("fields", "要修改的字段，如 {\"level\": 50, \"gold\": 1000000}", true))
                .write().idempotent().handler((a, c) -> {
                    Map<String, Object> f = a.map("fields");
                    if (f == null || f.isEmpty()) throw new IllegalArgumentException("fields 不能为空");
                    return characters.update(a.reqLong("id"), f, c.req());
                });

        r.tool("give_item").title("发放物品")
                .desc("给角色发物品（调用 gm.giveItem）：在线角色直接入包并推送；离线角色按脚本规则处理（默认写入 GM 邮件，上线后自动领取）。"
                        + "itemId 用 pvf_search_items 查；装备 count 恒为 1，grade 0~4（默认 4 最上级），upgrade 强化 0~31。")
                .schema(Schema.obj()
                        .integer("characterId", "角色 id", true)
                        .integer("itemId", "物品编号", true, 1, Integer.MAX_VALUE)
                        .integer("count", "数量（默认 1）", false, 1, 100000)
                        .integer("upgrade", "强化等级 0~31", false, 0, 31)
                        .integer("grade", "装备品级 0~4", false, 0, 4))
                .write().handler((a, c) -> characters.giveItem(a.reqLong("characterId"), a.pick("itemId", "count", "upgrade", "grade"), c.req()));

        r.tool("remove_item").title("删除物品")
                .desc("删除角色某个格子的物品（调用 gm.removeItem）。space/slot 来自 get_character 的 items：space 0 主背包、1 个人仓库、2 账号金库、3 穿戴栏、4 时装栏。")
                .schema(Schema.obj()
                        .integer("characterId", "角色 id", true)
                        .integer("space", "空间：0 主背包 1 个人仓库 2 账号金库 3 穿戴栏 4 时装栏", true, 0, 255)
                        .integer("slot", "槽位", true, 0, 65535))
                .destructive().handler((a, c) -> characters.removeItem(a.reqLong("characterId"), a.reqInt("space"), a.reqInt("slot"), c.req()));

        r.tool("complete_quest").title("完成任务")
                .desc("完成角色的任务并发放奖励（调用 gm.completeQuest）。questId 省略时完成全部进行中的任务。")
                .schema(Schema.obj()
                        .integer("characterId", "角色 id", true)
                        .integer("questId", "任务编号（省略 = 全部进行中的任务）", false))
                .write().handler((a, c) -> characters.completeQuest(a.reqLong("characterId"), a.pick("questId"), c.req()));

        r.tool("send_mail").title("发送 GM 邮件")
                .desc("给角色发 GM 邮件（可附金币与一个物品）。角色在线时调用 gm.onMail 立即领取，离线则选角时领取。")
                .schema(Schema.obj()
                        .integer("characterId", "角色 id", true)
                        .str("title", "标题", true, 64)
                        .str("body", "正文", false, 512)
                        .integer("gold", "附带金币", false, 0, Long.MAX_VALUE)
                        .integer("itemId", "附带物品编号", false, 0, Integer.MAX_VALUE)
                        .integer("count", "附带物品数量", false, 0, 100000)
                        .integer("upgrade", "附带物品强化等级", false, 0, 31))
                .write().handler((a, c) -> characters.mail(a.reqLong("characterId"), new CharacterAdminController.MailReq(a.reqStr("title"), a.str("body"),
                        a.lng("gold"), a.integer("itemId"), a.integer("count"), a.integer("upgrade")), c.req()));

        r.tool("gm_action").title("调用 GM 库函数")
                .desc("调用公共库 gm 导出的任意函数：gm.<action>(s|null, characterId, args)。在线角色在其会话线程执行（s 为该会话），离线时 s 为 null。"
                        + "内置导出有 giveItem、removeItem、completeQuest、syncCharacter、syncAccount、onMail、sendAuth、revokeAuth 等；"
                        + "可以先用 update_script 给 gm 库加新函数再调用。返回函数返回值。")
                .schema(Schema.obj()
                        .integer("characterId", "角色 id", true)
                        .str("action", "函数名（字母开头，字母数字下划线，≤41 字）", true, 41)
                        .object("args", "传给函数的第三个参数（JSON 对象），默认 {}", false))
                .destructive().handler((a, c) -> characters.action(a.reqLong("characterId"), a.reqStr("action"), a.map("args"), c.req()));

        r.tool("kick_character").title("踢下线角色")
                .desc("断开该角色所在的连接（存档先自动落库）。角色不在线时无操作。")
                .schema(Schema.obj().integer("id", "角色 id", true))
                .destructive().idempotent().handler((a, c) -> characters.kick(a.reqLong("id"), c.req()));

        r.tool("delete_character").title("删除角色")
                .desc("软删除角色（先断开其连接；角色名追加 #后缀，可用 restore_character 恢复）。")
                .schema(Schema.obj().integer("id", "角色 id", true).confirm("会断开该角色并删除（可恢复）"))
                .destructive().handler((a, c) -> characters.delete(a.reqLong("id"), c.req()));

        r.tool("restore_character").title("恢复角色")
                .desc("恢复已软删除的角色，尽量还原原角色名（重名时保留带 # 的名字）。")
                .schema(Schema.obj().integer("id", "角色 id", true))
                .write().handler((a, c) -> characters.restore(a.reqLong("id"), c.req()));
    }

    private long accountId(McpArgs a) {
        if (a.has("id")) return a.reqLong("id");
        String u = a.str("username");
        if (u == null || u.isBlank()) throw new IllegalArgumentException("请提供账号 id 或 username");
        AuthService.Account acc = auth.find(u.trim());
        if (acc == null) throw new IllegalArgumentException("账号不存在: " + u);
        return acc.id();
    }
}
