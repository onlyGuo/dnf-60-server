package com.dnfcn.server.web.admin;

import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.pvf.edit.PvfApplyService;
import com.dnfcn.server.pvf.edit.PvfEditService;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;

/**
 * PVF 浏览与编辑：目录、文件文本、保存为待应用变更、差异、一键应用、备份恢复、重新加载。
 * 物品等目录检索见 PvfCatalogController。写操作需要超级管理员。流程说明见 docs/PVF_EDITING.md。
 */
@RestController
@RequestMapping("/api/admin/pvf")
@RequireRole(1)
public class PvfAdminController {

    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final PvfEditService edits;
    private final PvfApplyService apply;
    private final ScriptStore store;
    private final ApiSupport api;

    public PvfAdminController(PvfService pvf, PvfCatalogs catalogs, PvfEditService edits, PvfApplyService apply, ScriptStore store, ApiSupport api) {
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.edits = edits;
        this.apply = apply;
        this.store = store;
        this.api = api;
    }

    /** 列出某目录下的子目录与文件（dir 为空表示根）。文件带 pending（待应用操作 upsert/delete），待新增的文件也会列出。 */
    @GetMapping("/list")
    public Map<String, Object> list(@RequestParam(defaultValue = "") String dir) {
        String d = PvfArchive.normalize(dir);
        if (!d.isEmpty() && !d.endsWith("/")) d += "/";
        Map<String, String> pending = new HashMap<>();
        for (PvfEditService.Pending p : edits.list()) pending.put(p.path(), p.op());
        TreeSet<String> dirs = new TreeSet<>();
        List<Map<String, Object>> files = new ArrayList<>();
        for (PvfArchive.Entry e : pvf.archive().entries()) {
            String p = PvfArchive.normalize(e.path());
            if (!p.startsWith(d)) continue;
            String rest = p.substring(d.length());
            int slash = rest.indexOf('/');
            if (slash >= 0) dirs.add(rest.substring(0, slash));
            else if (files.size() <= 5000) files.add(fileItem(rest, p, e.length(), pending.remove(p), false));
        }
        // 只存在于待应用变更中的新文件
        for (Map.Entry<String, String> pe : pending.entrySet()) {
            String p = pe.getKey();
            if (!p.startsWith(d) || pvf.archive().exists(p)) continue;
            String rest = p.substring(d.length());
            int slash = rest.indexOf('/');
            if (slash >= 0) dirs.add(rest.substring(0, slash));
            else files.add(fileItem(rest, p, -1, pe.getValue(), true));
        }
        return Map.of("dir", d, "dirs", dirs, "files", files);
    }

    private static Map<String, Object> fileItem(String name, String path, int size, String pending, boolean added) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("path", path);
        m.put("size", size);
        m.put("pending", pending);
        if (added) m.put("added", true);
        return m;
    }

    @GetMapping("/search")
    public List<Map<String, Object>> search(@RequestParam String q, @RequestParam(defaultValue = "200") int limit) {
        String k = q.toLowerCase(Locale.ROOT);
        List<Map<String, Object>> out = new ArrayList<>();
        for (PvfArchive.Entry e : pvf.archive().entries()) {
            String p = PvfArchive.normalize(e.path());
            if (p.contains(k)) {
                out.add(Map.of("path", p, "size", e.length()));
                if (out.size() >= Math.min(2000, limit)) break;
            }
        }
        return out;
    }

    /**
     * 读取文件。pending=true 且有待应用变更时返回待应用版本（删除时 deleted=true、content=null）。
     * charset 可指定 CP949/GBK，缺省按文件类型。二进制文件 content 为 null。
     */
    @GetMapping("/file")
    public Map<String, Object> file(@RequestParam String path, @RequestParam(defaultValue = "false") boolean pending,
                                    @RequestParam(required = false) String charset) {
        String p = PvfEditService.normPath(path);
        PvfEditService.Pending pd = edits.pending(p);
        byte[] orig = pvf.read(p);
        boolean usePending = pending && pd != null;
        byte[] bytes = usePending ? edits.pendingContent(p) : orig;
        if (!usePending && orig == null) throw new IllegalArgumentException("PVF 中不存在: " + p + (pd != null ? "（有待应用的新增，请加 pending=true 查看）" : ""));
        Charset cs = PvfEditService.charsetFor(p, charset != null ? charset : usePending && pd.charset() != null ? pd.charset() : null);
        boolean deleted = usePending && PvfEditService.OP_DELETE.equals(pd.op());
        boolean binary = bytes != null && PvfEditService.isBinary(p, bytes);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("path", p);
        m.put("source", usePending ? "pending" : "pvf");
        m.put("exists", orig != null);
        m.put("deleted", deleted);
        m.put("binary", binary);
        m.put("charset", PvfEditService.charsetName(cs));
        m.put("size", bytes == null ? 0 : bytes.length);
        m.put("sha256", bytes == null ? null : PvfEditService.sha256(bytes));
        m.put("content", bytes == null || binary ? null : new String(bytes, cs));
        m.put("hasPending", pd != null);
        m.put("pendingOp", pd == null ? null : pd.op());
        m.put("pendingNote", pd == null ? null : pd.note());
        return m;
    }

    public record SaveReq(String path, String content, String charset, String note) {}

    /** 保存文本修改为待应用变更（可多次保存覆盖）。与原文件相同时自动撤销。 */
    @RequireRole(2)
    @PutMapping("/file")
    public Map<String, Object> save(@RequestBody SaveReq r, HttpServletRequest req) {
        PvfEditService.Pending p = edits.saveText(r.path(), r.content(), r.charset(), r.note(), ApiSupport.operator(req));
        String path = PvfEditService.normPath(r.path());
        api.audit(req, "PVF 保存待应用变更", path, p == null ? "与原文件相同，已撤销" : "文本 " + p.charset() + " " + p.size() + " 字节" + note(r.note()));
        return saved(path, p);
    }

    /** 上传文件（二进制或文本原样字节）替换/新增，path 缺省为上传文件名。 */
    @RequireRole(2)
    @PostMapping("/file/upload")
    public Map<String, Object> upload(@RequestParam(required = false) String path, @RequestParam("file") MultipartFile file,
                                      @RequestParam(required = false) String note, HttpServletRequest req) throws IOException {
        String target = path == null || path.isBlank() ? file.getOriginalFilename() : path;
        if (file.getSize() > PvfEditService.MAX_SIZE) throw new IllegalArgumentException("文件超过 " + (PvfEditService.MAX_SIZE >> 20) + "MB 上限");
        PvfEditService.Pending p = edits.saveBinary(target, file.getBytes(), note, ApiSupport.operator(req));
        String np = PvfEditService.normPath(target);
        api.audit(req, "PVF 上传待应用变更", np, p == null ? "与原文件相同，已撤销" : file.getSize() + " 字节" + note(note));
        return saved(np, p);
    }

    /** 标记删除（应用时从 PVF 中移除）。 */
    @RequireRole(2)
    @DeleteMapping("/file")
    public Map<String, Object> delete(@RequestParam String path, @RequestParam(required = false) String note, HttpServletRequest req) {
        PvfEditService.Pending p = edits.markDelete(path, note, ApiSupport.operator(req));
        String np = PvfEditService.normPath(path);
        api.audit(req, "PVF 标记删除", np, p == null ? "撤销未应用的新增" : note(note));
        return saved(np, p);
    }

    private Map<String, Object> saved(String path, PvfEditService.Pending p) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", true);
        m.put("path", path);
        m.put("unchanged", p == null);
        m.put("pending", p);
        m.put("pendingCount", edits.count());
        return m;
    }

    private static String note(String n) {
        return n == null || n.isBlank() ? "" : "，备注：" + n;
    }

    @GetMapping("/pending")
    public Map<String, Object> pending() {
        List<PvfEditService.Pending> l = edits.list();
        return Map.of("count", l.size(), "conflicts", l.stream().filter(PvfEditService.Pending::conflict).count(),
                "applying", apply.busy(), "items", l);
    }

    @RequireRole(2)
    @DeleteMapping("/pending")
    public Map<String, Object> discard(@RequestParam String path, HttpServletRequest req) {
        boolean ok = edits.discard(path);
        if (!ok) throw new IllegalArgumentException("该文件没有待应用变更: " + path);
        api.audit(req, "PVF 撤销待应用变更", PvfEditService.normPath(path), null);
        return Map.of("ok", true, "pendingCount", edits.count());
    }

    @GetMapping("/pending/diff")
    public Map<String, Object> diff(@RequestParam String path) {
        return edits.diff(path);
    }

    public record ApplyReq(Boolean force) {}

    /** 一键应用（任务式），返回任务 id，用 /apply/status 轮询。 */
    @RequireRole(2)
    @PostMapping("/apply")
    public Map<String, Object> apply(@RequestBody(required = false) ApplyReq r, HttpServletRequest req) {
        boolean force = r != null && Boolean.TRUE.equals(r.force());
        api.audit(req, "PVF 开始一键应用", "Script.pvf", edits.count() + " 个变更" + (force ? "（强制）" : ""));
        PvfApplyService.Task t = apply.startApply(ApiSupport.operator(req), ApiSupport.clientIp(req), force);
        return Map.of("taskId", t.id, "task", t.view());
    }

    /** 任务状态；id 为空时返回最近一个任务（没有任务时 task 为 null）。 */
    @GetMapping("/apply/status")
    public Map<String, Object> status(@RequestParam(required = false) String id) {
        PvfApplyService.Task t = apply.task(id);
        if (t == null && id != null && !id.isBlank()) throw new IllegalArgumentException("任务不存在: " + id);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("busy", apply.busy());
        m.put("task", t == null ? null : t.view());
        return m;
    }

    @GetMapping("/backups")
    public Map<String, Object> backups() throws IOException {
        return Map.of("dir", apply.backupDir().toString(), "items", apply.backups());
    }

    public record RestoreReq(String name) {}

    @RequireRole(2)
    @PostMapping("/backups/restore")
    public Map<String, Object> restore(@RequestBody RestoreReq r, HttpServletRequest req) {
        api.audit(req, "PVF 开始从备份恢复", "Script.pvf", r.name());
        PvfApplyService.Task t = apply.startRestore(r.name(), ApiSupport.operator(req), ApiSupport.clientIp(req));
        return Map.of("taskId", t.id, "task", t.view());
    }

    @GetMapping("/string")
    public Map<String, Object> string(@RequestParam String link) {
        String r = pvf.resolveLink(link);
        return Map.of("link", link, "text", r == null ? "" : r);
    }

    /** 从磁盘重新加载 PVF（不断开玩家；用于手动替换文件后），脚本代次 +1。 */
    @RequireRole(2)
    @PostMapping("/reload")
    public Map<String, Object> reload(HttpServletRequest req) throws Exception {
        if (apply.busy()) throw new IllegalStateException("PVF 任务执行中，请稍候");
        pvf.open();
        catalogs.init();
        store.bumpGeneration();
        api.audit(req, "PVF 重新加载", "Script.pvf", null);
        return Map.of("ok", true, "entries", pvf.archive().size(), "catalogs", catalogs.all().keySet());
    }
}
