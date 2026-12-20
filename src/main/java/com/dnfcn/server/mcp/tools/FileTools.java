package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.web.admin.FileAdminController;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 客户端文件（更新分发源 dnf.paths.game-root）工具：直接调用 {@link FileAdminController}。
 * 覆盖或新增文件即发布更新：清单版本改变，登录器下次启动按哈希下载。
 */
@Component
public class FileTools implements McpToolProvider {

    /** files_upload_base64 解码后的大小上限。 */
    static final int MAX_UPLOAD = 20 << 20;

    private final FileAdminController files;

    public FileTools(FileAdminController files) {
        this.files = files;
    }

    @Override
    public int order() { return 50; }

    @Override
    public void register(McpToolRegistry r) {
        r.tool("files_status").title("客户端文件状态")
                .desc("客户端文件根目录、是否正在扫描及进度、清单版本 version、最后扫描时间、文件数、总大小、补丁文件数（category=patch）。")
                .read().handler((a, c) -> files.status());

        r.tool("files_list").title("列出客户端目录")
                .desc("列出客户端目录内容（目录在前）：名称、路径、是否目录、子项数 / 大小、修改时间、SHA-256、分类（resource 普通资源 / patch 补丁修复文件 / ignore 不分发）、"
                        + "required（强制更新）、tracked（是否在清单中）。dir 为空表示根目录。ImagePacks2 等目录文件很多，请用 q 过滤或分页。")
                .schema(Schema.obj()
                        .str("dir", "相对目录，如 ImagePacks2；空 = 根目录", false)
                        .str("q", "名称包含的关键字（不区分大小写）", false)
                        .integer("offset", "跳过条数", 0, 1_000_000, 0)
                        .integer("limit", "返回条数", 1, 1000, 200))
                .read().handler((a, c) -> {
                    Map<String, Object> m = files.list(a.str("dir", ""));
                    @SuppressWarnings("unchecked")
                    List<Map<String, Object>> entries = (List<Map<String, Object>>) m.get("entries");
                    String q = a.str("q") == null ? null : a.str("q").toLowerCase(Locale.ROOT);
                    List<Map<String, Object>> f = new ArrayList<>();
                    for (Map<String, Object> e : entries) if (q == null || ServerTools.contains(e.get("name"), q)) f.add(e);
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("dir", m.get("dir"));
                    out.putAll(Page.of(f, a.integer("offset", 0), a.integer("limit", 200)));
                    return out;
                });

        r.tool("files_read_text").title("读取客户端文本文件")
                .desc("读取 ≤1MB 的文本文件（ini/cfg/txt/xml 等），默认按 GBK 解码。大文件用 offset/maxChars 分段读取。")
                .schema(Schema.obj()
                        .str("path", "相对路径，如 DNF_CHINA.cfg", true)
                        .enumStr("charset", "编码，默认 GBK", false, "GBK", "UTF-8", "UTF-16LE", "CP949", "ISO-8859-1")
                        .integer("offset", "起始字符位置", 0, Integer.MAX_VALUE, 0)
                        .integer("maxChars", "最多返回字符数", 1, 90_000, 50_000))
                .read().handler((a, c) -> {
                    Map<String, Object> m = files.text(a.reqStr("path"), a.str("charset", "GBK"));
                    return Slice.text(m, "content", a.integer("offset", 0), a.integer("maxChars", 50_000));
                });

        r.tool("files_write_text").title("写入客户端文本文件")
                .desc("用指定编码（默认 GBK）写入文本文件（不存在则创建，目录自动创建），并刷新清单——玩家登录器下次启动会下载新文件。覆盖前请先 files_read_text 读取原内容。")
                .schema(Schema.obj()
                        .str("path", "相对路径", true)
                        .str("content", "完整文件内容", true, 1 << 20)
                        .enumStr("charset", "编码，默认 GBK", false, "GBK", "UTF-8", "UTF-16LE", "CP949", "ISO-8859-1"))
                .write().idempotent().handler((a, c) -> files.saveText(new FileAdminController.TextReq(a.reqStr("path"), a.reqStr("content")),
                        a.str("charset", "GBK"), c.req()));

        r.tool("files_upload_base64").title("上传客户端文件（Base64）")
                .desc("上传一个文件（内容为 Base64，解码后 ≤20MB），写入 dir/name（同名覆盖，原子替换）并刷新清单 = 发布更新。更大的文件请在控制台上传。")
                .schema(Schema.obj()
                        .str("dir", "目标目录（相对路径），空 = 根目录", false)
                        .str("name", "文件名（可带子路径，如 sub/a.npk）", true, 255)
                        .str("contentBase64", "文件内容的 Base64（标准或 URL 安全字母表均可）", true))
                .write().idempotent().handler((a, c) -> {
                    String b64 = a.reqStr("contentBase64").replaceAll("\\s+", "");
                    if ((long) b64.length() * 3 / 4 > MAX_UPLOAD + 4) throw new IllegalArgumentException("文件超过 20MB 上限，请在控制台上传");
                    byte[] data;
                    try {
                        data = b64.contains("-") || b64.contains("_") ? Base64.getUrlDecoder().decode(b64) : Base64.getDecoder().decode(b64);
                    } catch (IllegalArgumentException e) {
                        throw new IllegalArgumentException("contentBase64 不是合法的 Base64：" + e.getMessage());
                    }
                    if (data.length > MAX_UPLOAD) throw new IllegalArgumentException("文件超过 20MB 上限，请在控制台上传");
                    return files.uploadBytes(a.str("dir", ""), a.reqStr("name"), data, c.req());
                });

        r.tool("files_delete").title("删除客户端文件")
                .desc("删除文件或整个目录（递归），并从清单移除。不可恢复；Script.pvf 等核心文件请勿删除。")
                .schema(Schema.obj().str("path", "相对路径（不能为空/根目录）", true).confirm("会永久删除文件或目录"))
                .destructive().handler((a, c) -> files.delete(a.reqStr("path"), c.req()));

        r.tool("files_rename").title("重命名 / 移动客户端文件")
                .desc("把文件或目录从 from 移到 to（目标不能已存在），并刷新两处清单。")
                .schema(Schema.obj().str("from", "源相对路径", true).str("to", "目标相对路径", true))
                .write().handler((a, c) -> files.rename(new FileAdminController.RenameReq(a.reqStr("from"), a.reqStr("to")), c.req()));

        r.tool("files_mkdir").title("新建客户端目录")
                .desc("创建目录（含中间目录）。")
                .schema(Schema.obj().str("path", "相对路径", true))
                .write().idempotent().handler((a, c) -> files.mkdir(new FileAdminController.PathReq(a.reqStr("path")), c.req()));

        r.tool("files_set_meta").title("设置文件分类")
                .desc("设置文件分类与强制更新标记：category=resource 普通资源 / patch 补丁修复文件（列入在线安装器下载并打进离线完整补丁）/ ignore 不分发；"
                        + "required=false 表示登录器不强制更新该文件。")
                .schema(Schema.obj()
                        .str("path", "相对路径", true)
                        .enumStr("category", "分类", false, "resource", "patch", "ignore")
                        .bool("required", "是否强制更新", false))
                .write().idempotent().handler((a, c) -> files.meta(new FileAdminController.MetaReq(a.reqStr("path"), a.str("category"), a.bool("required")), c.req()));

        r.tool("files_rescan").title("重新扫描客户端文件")
                .desc("后台重新扫描整个客户端目录并重算哈希（85MB 的 PVF 与大量 NPK，耗时较长），立即返回；用 files_status 查看进度。手动替换了磁盘文件后使用。")
                .write().idempotent().mcpAudit().handler((a, c) -> files.rescan());
    }
}
