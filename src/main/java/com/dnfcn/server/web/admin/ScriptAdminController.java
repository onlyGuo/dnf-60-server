package com.dnfcn.server.web.admin;

import com.dnfcn.server.script.ScriptRecord;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStats;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.version.ClientVersionService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * 协议管理：JS 协议处理器 / 公共库 / 事件脚本的增删改查、语法检查、历史版本、恢复内置、在线执行代码。
 * 保存即热更新，玩家连接不断开。
 * <p>
 * 脚本按客户端版本隔离：请求头 X-Client-Version（或参数 cv）指定要查看 / 编辑的版本，缺省为激活版本；
 * 只有激活版本的脚本在运行时生效。在线执行代码始终在运行时（激活版本）中执行。
 */
@RestController
@RequestMapping("/api/admin/scripts")
@RequireRole(2)
public class ScriptAdminController {

    private static final Pattern NAME = Pattern.compile("^[A-Za-z_][A-Za-z0-9_.\\-]{0,63}$");

    private final ScriptStore store;
    private final ScriptRuntime runtime;
    private final ApiSupport api;
    private final ClientVersionService versions;

    public ScriptAdminController(ScriptStore store, ScriptRuntime runtime, ApiSupport api, ClientVersionService versions) {
        this.store = store;
        this.runtime = runtime;
        this.api = api;
        this.versions = versions;
    }

    @GetMapping
    public List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ScriptRecord s : store.all(versions.current())) out.add(summary(s));
        return out;
    }

    private Map<String, Object> summary(ScriptRecord s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.id());
        m.put("clientVersion", s.clientVersion());
        m.put("kind", s.kind());
        m.put("scope", s.scope());
        m.put("cls", s.cls());
        m.put("packetId", s.packetId());
        m.put("name", s.name());
        m.put("title", s.title());
        m.put("description", s.description());
        m.put("category", s.category());
        m.put("enabled", s.enabled());
        m.put("version", s.version());
        m.put("updatedBy", s.updatedBy());
        m.put("updatedAt", s.updatedAt());
        m.put("size", s.content().length());
        ScriptRecord b = store.builtinFor(s);
        m.put("builtin", b != null);
        m.put("modified", b != null && !ScriptStore.sha(s.content()).equals(b.builtinHash()));
        ScriptStats st = runtime.stats().get(s.id());
        if (st != null) {
            m.put("calls", st.calls.get());
            m.put("errors", st.errors.get());
            m.put("avgMicros", Math.round(st.avgMicros()));
            m.put("lastCallAt", st.lastCallAt);
            m.put("lastError", st.lastError);
            m.put("lastErrorAt", st.lastErrorAt);
        }
        return m;
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) {
        ScriptRecord s = store.byId(id);
        if (s == null) throw new IllegalArgumentException("脚本不存在");
        Map<String, Object> m = summary(s);
        m.put("content", s.content());
        return m;
    }

    public record SaveReq(String kind, String scope, Integer cls, Integer packetId, String name, String title, String description,
                          String category, Boolean enabled, String content, String note) {}

    @PostMapping
    public Map<String, Object> create(@RequestBody SaveReq r, HttpServletRequest req) {
        ScriptRecord rec = toRecord(0, r, null);
        checkDuplicate(rec, 0);
        ScriptRecord created = store.create(rec, ApiSupport.require(req).username());
        api.audit(req, "新建脚本", "[" + created.clientVersion() + "] " + created.sourceName(), null);
        return get(created.id());
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@PathVariable long id, @RequestBody SaveReq r, HttpServletRequest req) {
        ScriptRecord old = store.byId(id);
        if (old == null) throw new IllegalArgumentException("脚本不存在");
        ScriptRecord rec = toRecord(id, r, old);
        checkDuplicate(rec, id);
        ScriptRecord updated = store.update(id, rec, ApiSupport.require(req).username(), r.note());
        api.audit(req, "修改脚本", "[" + updated.clientVersion() + "] " + updated.sourceName(), "v" + old.version() + " → v" + updated.version() + (r.note() == null ? "" : " " + r.note()));
        return get(id);
    }

    private ScriptRecord toRecord(long id, SaveReq r, ScriptRecord old) {
        String kind = r.kind() != null ? r.kind().toUpperCase() : old != null ? old.kind() : "";
        if (!List.of(ScriptRecord.PROTOCOL, ScriptRecord.LIBRARY, ScriptRecord.EVENT).contains(kind)) throw new IllegalArgumentException("类型只能是 PROTOCOL / LIBRARY / EVENT");
        if (old != null && !old.kind().equals(kind)) throw new IllegalArgumentException("不能修改脚本类型");
        String name = r.name() != null ? r.name().trim() : old != null ? old.name() : "";
        if (!NAME.matcher(name).matches()) throw new IllegalArgumentException("名称只能包含字母、数字、下划线、点、横线，且以字母或下划线开头");
        boolean proto = ScriptRecord.PROTOCOL.equals(kind);
        String scope = proto ? (r.scope() != null ? r.scope().toUpperCase() : old != null ? old.scope() : "CHANNEL") : "";
        if (proto && !List.of("CHANNEL", "BRIDGE", "UDP").contains(scope)) throw new IllegalArgumentException("来源只能是 CHANNEL / BRIDGE / UDP");
        int cls = proto ? (r.cls() != null ? r.cls() : old != null ? old.cls() : 1) : 0;
        int pid = proto ? (r.packetId() != null ? r.packetId() : old != null ? old.packetId() : -1) : 0;
        if (proto && (pid < 0 || pid > 65535)) throw new IllegalArgumentException("协议号需为 0~65535");
        String content = r.content() != null ? r.content() : old != null ? old.content() : "";
        return new ScriptRecord(id, kind, scope, cls, pid, name,
                nz(r.title(), old == null ? name : old.title()), nz(r.description(), old == null ? "" : old.description()),
                nz(r.category(), old == null ? "" : old.category()),
                r.enabled() != null ? r.enabled() : old == null || old.enabled(), content,
                old == null ? 1 : old.version(), old == null ? null : old.builtinHash(), null, 0,
                old == null ? versions.current() : old.clientVersion());
    }

    private void checkDuplicate(ScriptRecord rec, long selfId) {
        ScriptRecord ex = switch (rec.kind()) {
            case ScriptRecord.PROTOCOL -> store.protocol(rec.clientVersion(), rec.scope(), rec.cls(), rec.packetId());
            case ScriptRecord.LIBRARY -> store.library(rec.clientVersion(), rec.name());
            default -> store.event(rec.clientVersion(), rec.name());
        };
        if (ex != null && ex.id() != selfId) throw new IllegalArgumentException("已存在相同的" + (ScriptRecord.PROTOCOL.equals(rec.kind())
                ? "协议 " + rec.scope() + " cls=" + rec.cls() + " id=" + rec.packetId() + "（" + ex.title() + "）" : "名称 " + rec.name()));
    }

    private static String nz(String v, String def) { return v == null ? def : v; }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable long id, HttpServletRequest req) {
        ScriptRecord s = store.byId(id);
        if (s == null) throw new IllegalArgumentException("脚本不存在");
        store.delete(id);
        api.audit(req, "删除脚本", "[" + s.clientVersion() + "] " + s.sourceName(), null);
        return Map.of("ok", true);
    }

    public record ValidateReq(String content, String kind) {}

    @PostMapping("/validate")
    public List<ScriptRuntime.Diagnostic> validate(@RequestBody ValidateReq r) {
        return runtime.validate(r.content() == null ? "" : r.content(), r.kind() == null ? ScriptRecord.PROTOCOL : r.kind().toUpperCase());
    }

    @GetMapping("/{id}/revisions")
    public List<Map<String, Object>> revisions(@PathVariable long id) {
        return store.revisions(id);
    }

    @GetMapping("/revisions/{revId}")
    public Map<String, Object> revision(@PathVariable long revId) {
        return Map.of("content", store.revisionContent(revId));
    }

    @GetMapping("/{id}/builtin")
    public Map<String, Object> builtin(@PathVariable long id) {
        ScriptRecord s = store.byId(id);
        ScriptRecord b = s == null ? null : store.builtinFor(s);
        if (b == null) throw new IllegalArgumentException("该脚本没有内置版本");
        return Map.of("content", b.content());
    }

    @PostMapping("/{id}/reset")
    public Map<String, Object> reset(@PathVariable long id, HttpServletRequest req) {
        ScriptRecord r = store.resetToBuiltin(id, ApiSupport.require(req).username());
        api.audit(req, "恢复内置脚本", "[" + r.clientVersion() + "] " + r.sourceName(), null);
        return get(id);
    }

    @PostMapping("/reload")
    public Map<String, Object> reload(HttpServletRequest req) {
        store.reloadAll();
        api.audit(req, "重新加载全部脚本", null, null);
        return Map.of("ok", true, "generation", store.generation());
    }

    public record EvalReq(String code, Long sessionId) {}

    /** 在服务端执行一段 JS（可选在指定会话线程中，变量 s 为该会话）。 */
    @PostMapping("/eval")
    public Map<String, Object> eval(@RequestBody EvalReq r, HttpServletRequest req) throws Exception {
        api.audit(req, "执行 JS", r.sessionId() == null ? null : "session#" + r.sessionId(), r.code());
        long t0 = System.currentTimeMillis();
        String res = runtime.evalSnippet(r.code() == null ? "" : r.code(), r.sessionId()).get(30, TimeUnit.SECONDS);
        return Map.of("result", res, "elapsedMs", System.currentTimeMillis() - t0);
    }

    /** 全部公共库源码（Monaco 以 file:///node_modules/<库名>/index.js 注入，使 require('库名') 获得真实类型与补全）。 */
    @GetMapping("/library-sources")
    public List<Map<String, Object>> librarySources() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ScriptRecord s : store.all(versions.current())) {
            if (!ScriptRecord.LIBRARY.equals(s.kind())) continue;
            out.add(Map.of("id", s.id(), "name", s.name(), "version", s.version(), "content", s.content()));
        }
        return out;
    }

    /** Monaco 编辑器类型声明（注入 API 的中文文档 + 当前公共库名称）。 */
    @GetMapping(value = "/typings", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<String> typings() throws IOException {
        String base = new String(new ClassPathResource("scripts/_typings/dnf-api.d.ts").getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        // 去掉静态声明，换成按数据库实际公共库生成的版本
        StringBuilder sb = new StringBuilder(base.replaceAll("(?s)\\btype DnfLibraryName\\s*=.*?;", ""));
        sb.append("\n\n// ---- 当前已存在的公共库（自动生成） ----\n");
        List<String> libs = store.libraryNames(versions.current());
        sb.append("type DnfLibraryName = ").append(libs.isEmpty() ? "string"
                : String.join(" | ", libs.stream().map(n -> "'" + n + "'").toList())).append(";\n");
        return ResponseEntity.ok().contentType(new MediaType("text", "plain", StandardCharsets.UTF_8)).body(sb.toString());
    }
}
