package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.mcp.McpArgs;
import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.web.admin.NewsAdminController;
import org.springframework.stereotype.Component;

/** 门户公告工具：直接调用 {@link NewsAdminController}。 */
@Component
public class PortalTools implements McpToolProvider {

    private final NewsAdminController news;

    public PortalTools(NewsAdminController news) {
        this.news = news;
    }

    @Override
    public int order() { return 70; }

    @Override
    public void register(McpToolRegistry r) {
        r.tool("list_news").title("门户公告列表")
                .desc("门户公告（含未发布的），置顶在前、按创建时间倒序：id、标题、内容、分类、置顶、是否发布、作者、时间。")
                .read().handler((a, c) -> Page.wrap(news.list()));

        r.tool("create_news").title("发布门户公告")
                .desc("新建门户公告（门户首页可见）。published=false 时保存为草稿。")
                .schema(Schema.obj()
                        .str("title", "标题（≤128 字）", true, 128)
                        .str("content", "正文（可含换行）", false)
                        .str("category", "分类，默认「公告」（如 公告 / 活动 / 更新）", false, 16)
                        .bool("pinned", "置顶", false, false)
                        .bool("published", "立即发布", false, true))
                .write().handler((a, c) -> news.create(req(a), c.req()));

        r.tool("update_news").title("修改门户公告")
                .desc("修改公告，省略的字段不改。")
                .schema(Schema.obj()
                        .integer("id", "公告 id", true)
                        .str("title", "标题", false, 128)
                        .str("content", "正文", false)
                        .str("category", "分类", false, 16)
                        .bool("pinned", "置顶", false)
                        .bool("published", "发布 / 撤回为草稿", false))
                .write().idempotent().handler((a, c) -> news.update(a.reqLong("id"), req(a), c.req()));

        r.tool("delete_news").title("删除门户公告")
                .desc("永久删除公告。只想下线请用 update_news published=false。")
                .schema(Schema.obj().integer("id", "公告 id", true))
                .destructive().idempotent().handler((a, c) -> news.delete(a.reqLong("id"), c.req()));
    }

    private static NewsAdminController.NewsReq req(McpArgs a) {
        return new NewsAdminController.NewsReq(a.str("title"), a.str("content"), a.str("category"), a.bool("pinned"), a.bool("published"));
    }
}
