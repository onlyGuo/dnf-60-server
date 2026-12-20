package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.web.admin.PvfAdminController;
import com.dnfcn.server.web.admin.PvfCatalogController;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * PVF 工具：直接调用 {@link PvfAdminController}（浏览、待应用变更、一键应用、备份恢复）与
 * {@link PvfCatalogController}（物品 / 任务 / 副本 / 职业静态目录）。流程说明见 docs/PVF_EDITING.md。
 */
@Component
public class PvfTools implements McpToolProvider {

    private final PvfAdminController pvfAdmin;
    private final PvfCatalogController catalog;
    private final PvfService pvf;

    public PvfTools(PvfAdminController pvfAdmin, PvfCatalogController catalog, PvfService pvf) {
        this.pvfAdmin = pvfAdmin;
        this.catalog = catalog;
        this.pvf = pvf;
    }

    @Override
    public int order() { return 60; }

    private void needLoaded() {
        if (!pvf.isLoaded()) throw new IllegalStateException("Script.pvf 尚未加载（检查 dnf.paths.game-root 与启动日志）");
    }

    @Override
    public void register(McpToolRegistry r) {
        // ------------------------------------------------------------ 浏览
        r.tool("pvf_list").title("列出 PVF 目录")
                .desc("列出 Script.pvf 某目录下的子目录与文件（路径小写、正斜杠）。文件带 pending（待应用操作 upsert/delete），只存在于待应用变更中的新文件带 added=true。"
                        + "dir 为空表示根目录，如 equipment/character/swordman。")
                .schema(Schema.obj()
                        .str("dir", "PVF 内目录", false)
                        .str("q", "文件名包含的关键字", false)
                        .integer("offset", "文件列表跳过条数", 0, 1_000_000, 0)
                        .integer("limit", "文件列表返回条数", 1, 2000, 500))
                .read().handler((a, c) -> {
                    needLoaded();
                    Map<String, Object> m = pvfAdmin.list(a.str("dir", ""));
                    @SuppressWarnings("unchecked")
                    List<Map<String, Object>> files = (List<Map<String, Object>>) m.get("files");
                    String q = a.str("q") == null ? null : a.str("q").toLowerCase(Locale.ROOT);
                    List<Map<String, Object>> f = new ArrayList<>();
                    for (Map<String, Object> e : files) if (q == null || ServerTools.contains(e.get("name"), q)) f.add(e);
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("dir", m.get("dir"));
                    out.put("dirs", m.get("dirs"));
                    out.put("files", Page.of(f, a.integer("offset", 0), a.integer("limit", 500)));
                    return out;
                });

        r.tool("pvf_search").title("搜索 PVF 路径")
                .desc("按路径子串搜索 PVF 文件（不区分大小写），返回 [{path, size}]。按内容查物品/任务请用 pvf_search_items / pvf_search_quests。")
                .schema(Schema.obj().str("q", "路径关键字，如 .chr 或 swordman", true).integer("limit", "最多返回条数", 1, 2000, 200))
                .read().handler((a, c) -> {
                    needLoaded();
                    return Page.wrap(pvfAdmin.search(a.reqStr("q"), a.integer("limit", 200)));
                });

        r.tool("pvf_read").title("读取 PVF 文件")
                .desc("读取 PVF 内文件文本。普通脚本按 CP949 解码，路径含 .chn. 的中文字符串文件（*.chn.str）按 GBK。pending=true 且有待应用变更时返回待应用版本"
                        + "（只存在于待应用新增中的文件必须加 pending=true）。二进制文件 content 为 null。大文件用 offset/maxChars 分段读取。")
                .schema(Schema.obj()
                        .str("path", "PVF 内路径，如 character/swordman/swordman.chr", true)
                        .bool("pending", "读取待应用版本", false, false)
                        .enumStr("charset", "指定编码（缺省按文件类型）", false, "CP949", "GBK")
                        .integer("offset", "起始字符位置", 0, Integer.MAX_VALUE, 0)
                        .integer("maxChars", "最多返回字符数", 1, 90_000, 50_000))
                .read().handler((a, c) -> {
                    needLoaded();
                    Map<String, Object> m = pvfAdmin.file(a.reqStr("path"), a.bool("pending", false), a.str("charset"));
                    return Slice.text(m, "content", a.integer("offset", 0), a.integer("maxChars", 50_000));
                });

        r.tool("pvf_resolve_string").title("解析 PVF 字符串链接")
                .desc("把 PVF 中的字符串链接（如 <3::name_xxx> 形式）解析为文本。")
                .schema(Schema.obj().str("link", "字符串链接", true))
                .read().handler((a, c) -> pvfAdmin.string(a.reqStr("link")));

        // ------------------------------------------------------------ 编辑（待应用变更）
        r.tool("pvf_write").title("保存 PVF 修改（待应用）")
                .desc("把文本修改保存为待应用变更（Script.pvf 不动，玩家无感知）；同一路径多次保存覆盖，与原文件相同时自动撤销（unchanged=true）。"
                        + "content 必须是完整文件内容（先 pvf_read 读出再改）。CP949 脚本中不能写简体中文（会返回 400 并指出行号），中文应写进 *.chn.str。"
                        + "保存后用 pvf_pending_diff 核对，再由用户决定何时 pvf_apply。")
                .schema(Schema.obj()
                        .str("path", "PVF 内路径（新文件会新增）", true, 512)
                        .str("content", "完整文件内容", true)
                        .enumStr("charset", "编码（缺省按文件类型）", false, "CP949", "GBK")
                        .str("note", "备注", false, 255))
                .write().idempotent().handler((a, c) -> pvfAdmin.save(new PvfAdminController.SaveReq(a.reqStr("path"), a.reqStr("content"),
                        a.str("charset"), a.str("note")), c.req()));

        r.tool("pvf_delete").title("标记删除 PVF 文件（待应用）")
                .desc("把文件标记为删除（应用时从 PVF 移除）。对只存在于待应用新增中的文件等于撤销新增。")
                .schema(Schema.obj().str("path", "PVF 内路径", true, 512).str("note", "备注", false, 255))
                .write().idempotent().handler((a, c) -> pvfAdmin.delete(a.reqStr("path"), a.str("note"), c.req()));

        r.tool("pvf_pending_list").title("待应用变更列表")
                .desc("全部待应用变更：count、conflicts（原文件在保存后又变了的数量）、applying（是否正在应用），items[path, op, charset, size, sha256, origSha256, note, updatedBy, updatedAt, existsInPvf, conflict]。")
                .read().handler((a, c) -> pvfAdmin.pending());

        r.tool("pvf_pending_diff").title("待应用变更差异")
                .desc("某个待应用变更与原文件的差异：kind modify/add/delete、行数增减、unified 统一差异文本。includeFull=true 时额外返回 original/modified 全文。")
                .schema(Schema.obj()
                        .str("path", "PVF 内路径", true, 512)
                        .bool("includeFull", "返回原文与新文全文", false, false)
                        .integer("maxChars", "unified 最多返回字符数", 1, 90_000, 50_000))
                .read().handler((a, c) -> {
                    Map<String, Object> m = new LinkedHashMap<>(pvfAdmin.diff(a.reqStr("path")));
                    if (!a.bool("includeFull", false)) {
                        m.remove("original");
                        m.remove("modified");
                    }
                    return Slice.text(m, "unified", 0, a.integer("maxChars", 50_000));
                });

        r.tool("pvf_pending_discard").title("撤销待应用变更")
                .desc("撤销单个文件的待应用变更（不影响 PVF）。")
                .schema(Schema.obj().str("path", "PVF 内路径", true, 512))
                .write().handler((a, c) -> pvfAdmin.discard(a.reqStr("path"), c.req()));

        // ------------------------------------------------------------ 应用 / 备份
        r.tool("pvf_apply").title("一键应用 PVF")
                .desc("后台任务：生成新 PVF 并校验 → 频道暂停接受连接 → 全服提示后断开所有在线玩家（先落库）→ 备份当前 PVF → 原子替换 → 重新加载 PVF 与目录、脚本代次 +1 → "
                        + "刷新客户端清单（登录器下次启动会下载约 85MB 新 PVF）→ 恢复频道 → 清空已应用的变更。失败自动回滚。"
                        + "立即返回 taskId，用 pvf_apply_status 每秒轮询到 status 不是 running。有冲突时失败，除非 force=true。"
                        + "会踢下线所有玩家：必须先告知用户并取得同意，避开高峰期。")
                .schema(Schema.obj()
                        .bool("force", "忽略冲突（原文件在保存后被改过）强制应用", false, false)
                        .confirm("会断开所有频道的在线玩家并替换 Script.pvf"))
                .destructive().handler((a, c) -> pvfAdmin.apply(new PvfAdminController.ApplyReq(a.bool("force", false)), c.req()));

        r.tool("pvf_apply_status").title("PVF 任务状态")
                .desc("PVF 应用/恢复任务状态：status running/success/failed、step 当前步骤、progress 0~100、error、rolledBack、backup 备份文件名、result（变更数、断开人数、新清单版本）、logs 步骤日志。id 省略时返回最近一个任务。")
                .schema(Schema.obj().str("id", "任务 id（pvf_apply / pvf_restore_backup 返回的 taskId）", false))
                .read().handler((a, c) -> pvfAdmin.status(a.str("id")));

        r.tool("pvf_backups").title("PVF 备份列表")
                .desc("data/pvf-backups 下的 PVF 备份（每次应用前自动备份，最多保留 5 份，新的在前）：name、size、createdAt。")
                .read().handler((a, c) -> pvfAdmin.backups());

        r.tool("pvf_restore_backup").title("从备份恢复 PVF")
                .desc("用备份替换当前 Script.pvf，流程同一键应用（断开所有玩家、先备份当前文件所以可撤销、替换、重载、刷新清单）。待应用变更不清空，恢复后多半显示冲突。"
                        + "返回 taskId，用 pvf_apply_status 轮询。会踢下线所有玩家，必须先取得用户同意。")
                .schema(Schema.obj().str("name", "备份文件名，如 Script-20250101-120000.pvf（来自 pvf_backups）", true).confirm("会断开所有在线玩家并替换 Script.pvf"))
                .destructive().handler((a, c) -> pvfAdmin.restore(new PvfAdminController.RestoreReq(a.reqStr("name")), c.req()));

        r.tool("pvf_reload").title("重新加载 PVF")
                .desc("从磁盘重新加载 Script.pvf 与静态目录并让脚本代次 +1，不断开玩家。只用于手动替换了磁盘上的 PVF 之后；正常修改请走 pvf_write + pvf_apply。")
                .write().idempotent().handler((a, c) -> pvfAdmin.reload(c.req()));

        // ------------------------------------------------------------ 静态目录
        r.tool("pvf_search_items").title("搜索物品")
                .desc("在 PVF 物品目录中搜索：q 匹配名称或编号；可按分类、等级、稀有度过滤。返回 id、名称、分类、装备类型、需求等级、稀有度、穿戴槽、耐久、堆叠上限。物品详情用 pvf_get_item。")
                .schema(Schema.obj()
                        .str("q", "名称关键字或物品编号", false)
                        .str("category", "分类 key（见 pvf_item_categories）", false)
                        .integer("minLevel", "最低需求等级", false, 0, 200)
                        .integer("maxLevel", "最高需求等级", false, 0, 200)
                        .integer("rarity", "稀有度：PVF [rarity] 值 0~10（通常 0 普通、1 高级、2 稀有、3 神器、4 史诗）", false, 0, 10)
                        .integer("page", "页码", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 30))
                .read().handler((a, c) -> catalog.items(a.str("q"), a.str("category"), a.integer("minLevel"), a.integer("maxLevel"), a.integer("rarity"),
                        a.integer("page", 1), a.integer("size", 30)));

        r.tool("pvf_item_categories").title("物品分类")
                .desc("物品目录的分类列表：key、中文名、数量。用于 pvf_search_items 的 category 参数。")
                .read().handler((a, c) -> Page.wrap(catalog.categories()));

        r.tool("pvf_get_item").title("物品详情")
                .desc("物品完整定义：名称、说明、PVF 路径、种类、分类、装备类型、背包页签与槽位范围、任务物品、品级、价格、售价、可用职业、交易属性、能否分解/销毁等。"
                        + "要改物品属性时，用 path 字段 pvf_read 读取源文件。")
                .schema(Schema.obj().integer("id", "物品编号", true))
                .read().handler((a, c) -> catalog.item(a.reqLong("id")));

        r.tool("pvf_search_quests").title("搜索任务")
                .desc("在 PVF 任务目录中搜索：q 匹配名称或编号。返回等级范围、职业、NPC、前置任务、奖励物品与经验等。")
                .schema(Schema.obj()
                        .str("q", "名称关键字或任务编号", false)
                        .integer("page", "页码", 1, 100000, 1)
                        .integer("size", "每页条数", 1, 200, 30))
                .read().handler((a, c) -> catalog.quests(a.str("q"), a.integer("page", 1), a.integer("size", 30)));

        r.tool("pvf_list_dungeons").title("副本列表")
                .desc("PVF 副本目录：id、名称、路径、最低/基准等级、地图尺寸、是否有 Boss 房、门票物品、类型、远古/地狱/活动标记。q 匹配名称或编号。")
                .schema(Schema.obj()
                        .str("q", "名称关键字或副本编号", false)
                        .integer("offset", "跳过条数", 0, 100000, 0)
                        .integer("limit", "返回条数", 1, 500, 100))
                .read().handler((a, c) -> {
                    String q = a.str("q") == null ? null : a.str("q").toLowerCase(Locale.ROOT);
                    List<Map<String, Object>> f = new ArrayList<>();
                    for (Map<String, Object> d : catalog.dungeons()) {
                        if (q == null || ServerTools.contains(d.get("name"), q) || String.valueOf(d.get("id")).equals(q)) f.add(d);
                    }
                    return Page.of(f, a.integer("offset", 0), a.integer("limit", 100));
                });

        r.tool("pvf_list_jobs").title("职业与技能")
                .desc("PVF 职业目录：职业编号 job、标签、名称、转职名称、默认技能。includeSkills=true（或指定 job）时返回该职业全部技能（编号、名称、需求等级、上限、SP 消耗、前置）。")
                .schema(Schema.obj()
                        .integer("job", "只看某个职业", false, 0, 255)
                        .bool("includeSkills", "返回技能列表（默认：指定 job 时 true，否则 false）", false))
                .read().handler((a, c) -> {
                    Integer job = a.integer("job");
                    boolean skills = a.bool("includeSkills", job != null);
                    List<Map<String, Object>> out = new ArrayList<>();
                    for (Map<String, Object> j : catalog.jobs()) {
                        if (job != null && !job.equals(((Number) j.get("job")).intValue())) continue;
                        Map<String, Object> m = new LinkedHashMap<>(j);
                        if (!skills) {
                            Object s = m.remove("skills");
                            m.put("skillCount", s instanceof List<?> l ? l.size() : 0);
                        }
                        out.add(m);
                    }
                    return Page.wrap(out);
                });
    }
}
