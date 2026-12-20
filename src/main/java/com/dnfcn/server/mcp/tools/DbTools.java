package com.dnfcn.server.mcp.tools;

import com.dnfcn.server.mcp.McpToolProvider;
import com.dnfcn.server.mcp.McpToolRegistry;
import com.dnfcn.server.mcp.Schema;
import com.dnfcn.server.web.admin.DbAdminController;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 数据库工具：直接调用 {@link DbAdminController}。
 * db_query 只接受只读语句，并在只读事务中执行（readonly 令牌可用）；db_execute 执行任意单条 SQL 并写审计日志。
 */
@Component
public class DbTools implements McpToolProvider {

    private final DbAdminController db;

    public DbTools(DbAdminController db) {
        this.db = db;
    }

    @Override
    public int order() { return 40; }

    @Override
    public void register(McpToolRegistry r) {
        r.tool("db_list_tables").title("数据表列表")
                .desc("当前库的全部表：表名、估算行数 approxRows、占用字节、注释、更新时间。")
                .read().handler((a, c) -> Page.wrap(db.tables()));

        r.tool("db_describe_table").title("表结构")
                .desc("表的列定义（列名、类型、可空、键、默认值、extra、注释）与 CREATE TABLE 语句。")
                .schema(Schema.obj().str("table", "表名", true, 64))
                .read().handler((a, c) -> {
                    String t = a.reqStr("table");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("table", t);
                    m.put("columns", db.columns(t));
                    m.put("ddl", db.ddl(t).get("ddl"));
                    return m;
                });

        r.tool("db_browse_table").title("浏览表数据")
                .desc("分页浏览表数据：filters 为 {列名: 值} 等值筛选，search 对文本与整数列做 LIKE，orderBy/orderDir 排序。返回 total、columns、primaryKey、rows（二进制列为 0x 十六进制）。")
                .schema(Schema.obj()
                        .str("table", "表名", true, 64)
                        .object("filters", "等值筛选，如 {\"account_id\": 3}", false)
                        .str("search", "全文模糊搜索", false)
                        .str("orderBy", "排序列", false, 64)
                        .enumStr("orderDir", "排序方向", false, "asc", "desc")
                        .integer("page", "页码", 1, 1_000_000, 1)
                        .integer("size", "每页行数", 1, 500, 50))
                .read().handler((a, c) -> {
                    Map<String, Object> body = a.pick("filters", "search", "orderBy", "orderDir");
                    body.put("page", a.integer("page", 1));
                    body.put("size", a.integer("size", 50));
                    return db.rows(a.reqStr("table"), body);
                });

        r.tool("db_query").title("只读 SQL 查询")
                .desc("执行一条只读 SQL（SELECT / SHOW / DESCRIBE / DESC / EXPLAIN / WITH 开头），在只读事务中执行，任何写操作都会被数据库拒绝。"
                        + "返回 {type:resultset, columns, rows, truncated, elapsedMs}。执行 db_execute 前先用它预览受影响的行（如 SELECT COUNT(*) … WHERE 同样条件）。"
                        + "注意：在线玩家的存档在内存中，库里的值可能落后最多几秒。")
                .schema(Schema.obj()
                        .str("sql", "单条只读 SQL", true, 100_000)
                        .integer("maxRows", "最多返回行数", 1, 2000, 200))
                .read().handler((a, c) -> {
                    String sql = a.reqStr("sql");
                    if (!DbAdminController.isReadOnlySql(sql.trim())) {
                        throw new IllegalArgumentException("db_query 只允许 SELECT / SHOW / DESCRIBE / EXPLAIN / WITH 查询；写操作请用 db_execute（需要 full 权限）");
                    }
                    return db.runSql(sql, a.integer("maxRows", 200), true);
                });

        r.tool("db_execute").title("执行写 SQL")
                .desc("执行任意单条 SQL（INSERT / UPDATE / DELETE / DDL …），写审计日志，返回 {type:update, affected} 或结果集。"
                        + "执行前先用 db_query 预览影响行数，UPDATE/DELETE 务必带 WHERE。不要用它改在线角色的存档（会被内存存档下一次落库覆盖），请用角色工具。")
                .schema(Schema.obj()
                        .str("sql", "单条 SQL", true, 100_000)
                        .integer("maxRows", "语句返回结果集时最多返回行数", 1, 2000, 200)
                        .confirm("会直接修改数据库"))
                .destructive().handler((a, c) -> db.query(new DbAdminController.QueryReq(a.reqStr("sql"), a.integer("maxRows", 200)), c.req()));
    }
}
