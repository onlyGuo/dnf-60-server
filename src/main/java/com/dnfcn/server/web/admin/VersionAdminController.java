package com.dnfcn.server.web.admin;

import com.dnfcn.server.version.ClientVersion;
import com.dnfcn.server.version.ClientVersionService;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 客户端版本管理：列表、新建（生成协议脚本副本 + 独立游戏目录）、修改、删除、激活。
 * 列表对管理员开放（协议 / PVF / 文件管理页面的版本标签用），写操作需要超级管理员。
 */
@RestController
@RequestMapping("/api/admin/versions")
@RequireRole(1)
public class VersionAdminController {

    private final ClientVersionService versions;
    private final ApiSupport api;

    public VersionAdminController(ClientVersionService versions, ApiSupport api) {
        this.versions = versions;
        this.api = api;
    }

    @GetMapping
    public Map<String, Object> list() {
        List<Map<String, Object>> items = new ArrayList<>();
        for (ClientVersion v : versions.list()) items.add(versions.view(v));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("active", versions.activeCode());
        m.put("items", items);
        return m;
    }

    @GetMapping("/{code}")
    public Map<String, Object> get(@PathVariable String code) {
        return versions.view(versions.require(code));
    }

    @RequireRole(2)
    @PostMapping
    public Map<String, Object> create(@RequestBody ClientVersionService.SaveReq r, HttpServletRequest req) {
        ClientVersion v = versions.create(r, ApiSupport.operator(req));
        String from = r.copyFrom() == null ? "激活版本" : r.copyFrom().isBlank() || "builtin".equals(r.copyFrom()) ? "内置脚本" : r.copyFrom();
        api.audit(req, "新建客户端版本", v.code(), v.name() + "，脚本副本来源：" + from + "，游戏目录 " + v.gameRoot());
        return versions.view(v);
    }

    @RequireRole(2)
    @PutMapping("/{code}")
    public Map<String, Object> update(@PathVariable String code, @RequestBody ClientVersionService.SaveReq r, HttpServletRequest req) {
        ClientVersion v = versions.update(code, r, ApiSupport.operator(req));
        api.audit(req, "修改客户端版本", code, v.name() + "，游戏目录 " + v.gameRoot() + "，PVF " + v.pvfPath());
        return versions.view(v);
    }

    @RequireRole(2)
    @DeleteMapping("/{code}")
    public Map<String, Object> delete(@PathVariable String code, HttpServletRequest req) {
        String name = versions.require(code).name();
        Path root = versions.delete(code, ApiSupport.operator(req));
        api.audit(req, "删除客户端版本", code, name + "（游戏目录 " + root + " 保留在磁盘上）");
        return Map.of("ok", true, "gameRoot", root.toString());
    }

    /** 激活版本：会断开全部在线玩家，运行时切换到该版本的 PVF 与协议脚本。 */
    @RequireRole(2)
    @PostMapping("/{code}/activate")
    public Map<String, Object> activate(@PathVariable String code, HttpServletRequest req) {
        String from = versions.activeCode();
        Map<String, Object> r = versions.activate(code, ApiSupport.operator(req));
        api.audit(req, "激活客户端版本", code, from + " → " + code + "，断开 " + r.get("kicked") + " 个连接");
        return r;
    }
}
