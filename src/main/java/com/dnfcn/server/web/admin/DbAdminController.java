package com.dnfcn.server.web.admin;

import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 数据库管理（仅超级管理员）：表结构浏览、分页查看/筛选、行编辑、任意 SQL 执行。所有写操作记入审计日志。
 * 注意：在线玩家的存档在内存中，直接改库可能被下一次落库覆盖，修改在线角色请用角色管理。
 */
@RestController
@RequestMapping("/api/admin/db")
@RequireRole(2)
public class DbAdminController {

    private static final Pattern IDENT = Pattern.compile("^[A-Za-z0-9_]{1,64}$");
    private static final Pattern READ_ONLY = Pattern.compile("(?is)^\\s*(select|show|describe|desc|explain|with)\\b.*");

    private final JdbcTemplate jdbc;
    private final ApiSupport api;

    public DbAdminController(JdbcTemplate jdbc, ApiSupport api) {
        this.jdbc = jdbc;
        this.api = api;
    }

    @GetMapping("/tables")
    public List<Map<String, Object>> tables() {
        return jdbc.queryForList("""
                SELECT table_name AS name, table_rows AS approxRows, data_length + index_length AS bytes, table_comment AS comment, update_time AS updatedAt
                FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name""");
    }

    @GetMapping("/tables/{table}/columns")
    public List<Map<String, Object>> columns(@PathVariable String table) {
        ident(table);
        return jdbc.queryForList("""
                SELECT column_name AS name, column_type AS type, is_nullable AS nullable, column_key AS `key`, column_default AS defaultValue,
                       extra, column_comment AS comment
                FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position""", table);
    }

    @GetMapping("/tables/{table}/ddl")
    public Map<String, Object> ddl(@PathVariable String table) {
        ident(table);
        Map<String, Object> r = jdbc.queryForMap("SHOW CREATE TABLE `" + table + "`");
        return Map.of("ddl", r.values().stream().skip(1).findFirst().orElse(""));
    }

    /**
     * 分页浏览：filters 为 列名=值 的等值筛选（JSON 对象），search 对全部文本列做 LIKE。
     */
    @PostMapping("/tables/{table}/rows")
    public Map<String, Object> rows(@PathVariable String table, @RequestBody Map<String, Object> body) {
        ident(table);
        List<Map<String, Object>> cols = columns(table);
        List<String> names = cols.stream().map(c -> String.valueOf(c.get("name"))).toList();
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        Object f = body.get("filters");
        if (f instanceof Map<?, ?> fm) {
            for (Map.Entry<?, ?> e : fm.entrySet()) {
                String c = String.valueOf(e.getKey());
                if (!names.contains(c)) throw new IllegalArgumentException("未知列: " + c);
                if (e.getValue() == null || String.valueOf(e.getValue()).isEmpty()) continue;
                where.append(" AND `").append(c).append("` = ?");
                args.add(e.getValue());
            }
        }
        String search = body.get("search") == null ? "" : String.valueOf(body.get("search")).trim();
        if (!search.isEmpty()) {
            List<String> textCols = cols.stream().filter(c -> String.valueOf(c.get("type")).matches("(?i).*(char|text|int).*"))
                    .map(c -> String.valueOf(c.get("name"))).toList();
            if (!textCols.isEmpty()) {
                where.append(" AND (");
                for (int i = 0; i < textCols.size(); i++) {
                    if (i > 0) where.append(" OR ");
                    where.append("CAST(`").append(textCols.get(i)).append("` AS CHAR) LIKE ?");
                    args.add("%" + search + "%");
                }
                where.append(")");
            }
        }
        String order = "";
        Object ob = body.get("orderBy");
        if (ob != null && names.contains(String.valueOf(ob))) {
            order = " ORDER BY `" + ob + "`" + ("desc".equalsIgnoreCase(String.valueOf(body.get("orderDir"))) ? " DESC" : " ASC");
        }
        int page = body.get("page") instanceof Number n ? Math.max(1, n.intValue()) : 1;
        int size = body.get("size") instanceof Number n ? Math.min(500, Math.max(1, n.intValue())) : 50;
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM `" + table + "`" + where, Long.class, args.toArray());
        List<Object> pa = new ArrayList<>(args);
        pa.add(size);
        pa.add((page - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM `" + table + "`" + where + order + " LIMIT ? OFFSET ?", pa.toArray());
        rows.forEach(DbAdminController::encodeBinary);
        List<String> keys = jdbc.queryForList("""
                SELECT column_name FROM information_schema.key_column_usage
                WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = 'PRIMARY' ORDER BY ordinal_position""", String.class, table);
        return Map.of("total", total == null ? 0 : total, "columns", cols, "primaryKey", keys, "rows", rows);
    }

    /** 按主键更新一行：{ key: {...}, values: {...} }。 */
    @PostMapping("/tables/{table}/update")
    public Map<String, Object> update(@PathVariable String table, @RequestBody Map<String, Map<String, Object>> body, HttpServletRequest req) {
        ident(table);
        Map<String, Object> key = body.get("key"), values = body.get("values");
        if (key == null || key.isEmpty() || values == null || values.isEmpty()) throw new IllegalArgumentException("需要 key 与 values");
        List<Object> args = new ArrayList<>();
        StringBuilder set = new StringBuilder();
        for (Map.Entry<String, Object> e : values.entrySet()) {
            ident(e.getKey());
            if (!set.isEmpty()) set.append(',');
            set.append('`').append(e.getKey()).append("`=?");
            args.add(decodeBinary(e.getValue()));
        }
        String where = whereKey(key, args);
        int n = jdbc.update("UPDATE `" + table + "` SET " + set + " WHERE " + where + " LIMIT 1", args.toArray());
        api.audit(req, "数据库更新", table, "key=" + key + " values=" + values);
        return Map.of("affected", n);
    }

    @PostMapping("/tables/{table}/insert")
    public Map<String, Object> insert(@PathVariable String table, @RequestBody Map<String, Object> values, HttpServletRequest req) {
        ident(table);
        if (values.isEmpty()) throw new IllegalArgumentException("没有字段");
        StringBuilder names = new StringBuilder(), marks = new StringBuilder();
        List<Object> args = new ArrayList<>();
        for (Map.Entry<String, Object> e : values.entrySet()) {
            ident(e.getKey());
            if (!names.isEmpty()) { names.append(','); marks.append(','); }
            names.append('`').append(e.getKey()).append('`');
            marks.append('?');
            args.add(decodeBinary(e.getValue()));
        }
        int n = jdbc.update("INSERT INTO `" + table + "` (" + names + ") VALUES (" + marks + ")", args.toArray());
        api.audit(req, "数据库插入", table, values.toString());
        return Map.of("affected", n);
    }

    @PostMapping("/tables/{table}/delete")
    public Map<String, Object> delete(@PathVariable String table, @RequestBody Map<String, Object> key, HttpServletRequest req) {
        ident(table);
        if (key.isEmpty()) throw new IllegalArgumentException("需要主键");
        List<Object> args = new ArrayList<>();
        String where = whereKey(key, args);
        int n = jdbc.update("DELETE FROM `" + table + "` WHERE " + where + " LIMIT 1", args.toArray());
        api.audit(req, "数据库删除", table, key.toString());
        return Map.of("affected", n);
    }

    public record QueryReq(String sql, Integer maxRows) {}

    /** 执行任意 SQL（单条）。查询返回结果集，其他返回影响行数。 */
    @PostMapping("/query")
    public Map<String, Object> query(@RequestBody QueryReq r, HttpServletRequest req) {
        String sql = r.sql() == null ? "" : r.sql().trim();
        if (sql.isEmpty()) throw new IllegalArgumentException("SQL 为空");
        if (sql.endsWith(";")) sql = sql.substring(0, sql.length() - 1);
        int max = r.maxRows() == null ? 1000 : Math.min(10000, Math.max(1, r.maxRows()));
        boolean readOnly = isReadOnlySql(sql);
        if (!readOnly) api.audit(req, "执行 SQL", null, sql);
        return runSql(sql, max, false);
    }

    /** 是否为只读语句（SELECT / SHOW / DESCRIBE / DESC / EXPLAIN / WITH 开头）；查询类语句不写审计日志。 */
    public static boolean isReadOnlySql(String sql) {
        return sql != null && READ_ONLY.matcher(sql).matches();
    }

    /**
     * 执行单条 SQL：查询返回 {type:resultset, columns, rows, truncated}，其他返回 {type:update, affected}，都带 elapsedMs。
     * readOnlyTx=true 时在只读事务中执行并回滚（MySQL 拒绝任何写表操作），供只读入口（MCP db_query）使用。
     */
    public Map<String, Object> runSql(String rawSql, int maxRows, boolean readOnlyTx) {
        String sql = rawSql == null ? "" : rawSql.trim();
        if (sql.endsWith(";")) sql = sql.substring(0, sql.length() - 1);
        if (sql.isEmpty()) throw new IllegalArgumentException("SQL 为空");
        final String fsql = sql;
        final int max = Math.min(10000, Math.max(1, maxRows));
        long t0 = System.currentTimeMillis();
        Map<String, Object> out = jdbc.execute((java.sql.Connection con) -> {
            boolean ro = con.isReadOnly(), ac = con.getAutoCommit();
            if (readOnlyTx) {
                con.setAutoCommit(false);
                con.setReadOnly(true);
            }
            try (Statement st = con.createStatement()) {
                return execute(st, fsql, max);
            } finally {
                if (readOnlyTx) {
                    con.rollback();
                    con.setReadOnly(ro);
                    con.setAutoCommit(ac);
                }
            }
        });
        if (out != null) out.put("elapsedMs", System.currentTimeMillis() - t0);
        return out;
    }

    private static Map<String, Object> execute(Statement st, String sql, int max) throws java.sql.SQLException {
        st.setMaxRows(max);
        boolean hasRs = st.execute(sql);
        Map<String, Object> m = new LinkedHashMap<>();
        if (hasRs) {
            try (ResultSet rs = st.getResultSet()) {
                ResultSetMetaData md = rs.getMetaData();
                List<String> cols = new ArrayList<>();
                for (int i = 1; i <= md.getColumnCount(); i++) cols.add(md.getColumnLabel(i));
                List<List<Object>> rows = new ArrayList<>();
                while (rs.next()) {
                    List<Object> row = new ArrayList<>(cols.size());
                    for (int i = 1; i <= cols.size(); i++) {
                        Object v = rs.getObject(i);
                        if (v instanceof byte[] b) v = "0x" + HexFormat.of().formatHex(b);
                        else if (v != null && !(v instanceof Number) && !(v instanceof Boolean)) v = v.toString();
                        row.add(v);
                    }
                    rows.add(row);
                }
                m.put("type", "resultset");
                m.put("columns", cols);
                m.put("rows", rows);
                m.put("truncated", rows.size() >= max);
            }
        } else {
            m.put("type", "update");
            m.put("affected", st.getUpdateCount());
        }
        return m;
    }

    private static String whereKey(Map<String, Object> key, List<Object> args) {
        StringBuilder w = new StringBuilder();
        for (Map.Entry<String, Object> e : key.entrySet()) {
            ident(e.getKey());
            if (!w.isEmpty()) w.append(" AND ");
            w.append('`').append(e.getKey()).append("`=?");
            args.add(decodeBinary(e.getValue()));
        }
        return w.toString();
    }

    private static void ident(String s) {
        if (s == null || !IDENT.matcher(s).matches()) throw new IllegalArgumentException("非法标识符: " + s);
    }

    /** 二进制列以 "0x..." 十六进制字符串传输。 */
    private static void encodeBinary(Map<String, Object> row) {
        for (Map.Entry<String, Object> e : row.entrySet()) {
            if (e.getValue() instanceof byte[] b) e.setValue("0x" + HexFormat.of().formatHex(b));
        }
    }

    private static Object decodeBinary(Object v) {
        if (v instanceof String s && s.startsWith("0x") && s.length() % 2 == 0 && s.substring(2).matches("[0-9A-Fa-f]*") && s.length() > 2) {
            return HexFormat.of().parseHex(s.substring(2));
        }
        return v;
    }
}
