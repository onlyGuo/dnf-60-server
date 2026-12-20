package com.dnfcn.server.web.admin;

import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** 门户公告管理。 */
@RestController
@RequestMapping("/api/admin/news")
@RequireRole(1)
public class NewsAdminController {

    private final JdbcTemplate jdbc;
    private final ApiSupport api;

    public NewsAdminController(JdbcTemplate jdbc, ApiSupport api) {
        this.jdbc = jdbc;
        this.api = api;
    }

    public record NewsReq(String title, String content, String category, Boolean pinned, Boolean published) {}

    @GetMapping
    public List<Map<String, Object>> list() {
        return jdbc.queryForList("SELECT * FROM news ORDER BY pinned DESC, created_at DESC");
    }

    @PostMapping
    public Map<String, Object> create(@RequestBody NewsReq r, HttpServletRequest req) {
        if (r.title() == null || r.title().isBlank()) throw new IllegalArgumentException("标题不能为空");
        jdbc.update("INSERT INTO news (title, content, category, pinned, published, author) VALUES (?,?,?,?,?,?)",
                r.title(), r.content() == null ? "" : r.content(), r.category() == null ? "公告" : r.category(),
                Boolean.TRUE.equals(r.pinned()) ? 1 : 0, Boolean.FALSE.equals(r.published()) ? 0 : 1, ApiSupport.require(req).username());
        api.audit(req, "发布公告", r.title(), null);
        return Map.of("ok", true);
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@PathVariable long id, @RequestBody NewsReq r, HttpServletRequest req) {
        jdbc.update("UPDATE news SET title=COALESCE(?,title), content=COALESCE(?,content), category=COALESCE(?,category), "
                        + "pinned=COALESCE(?,pinned), published=COALESCE(?,published) WHERE id=?",
                r.title(), r.content(), r.category(), r.pinned() == null ? null : r.pinned() ? 1 : 0,
                r.published() == null ? null : r.published() ? 1 : 0, id);
        api.audit(req, "修改公告", String.valueOf(id), null);
        return Map.of("ok", true);
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable long id, HttpServletRequest req) {
        jdbc.update("DELETE FROM news WHERE id = ?", id);
        api.audit(req, "删除公告", String.valueOf(id), null);
        return Map.of("ok", true);
    }
}
