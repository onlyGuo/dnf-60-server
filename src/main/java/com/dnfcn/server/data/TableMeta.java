package com.dnfcn.server.data;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 表结构元数据（启动时从 information_schema 读取），用于把脚本写入的值转换成正确的列类型并补默认值。
 */
public final class TableMeta {

    public enum Kind { INTEGER, DECIMAL, STRING, BINARY, DATETIME, OTHER }

    public record Column(String name, String camel, Kind kind, Object defaultValue, boolean nullable, boolean autoIncrement) {}

    private final String table;
    private final Map<String, Column> columns = new LinkedHashMap<>();
    private final Map<String, Column> byCamel = new LinkedHashMap<>();
    private final List<String> keys;

    public TableMeta(String table, List<Column> cols, List<String> keys) {
        this.table = table;
        for (Column c : cols) {
            columns.put(c.name(), c);
            byCamel.put(c.camel(), c);
        }
        this.keys = List.copyOf(keys);
    }

    public String table() { return table; }
    public List<String> keys() { return keys; }
    public Map<String, Column> columns() { return Collections.unmodifiableMap(columns); }
    public Column column(String snake) { return columns.get(snake); }

    /** 接受 camelCase 或 snake_case 名称。 */
    public Column resolve(String name) {
        Column c = byCamel.get(name);
        return c != null ? c : columns.get(name);
    }

    public List<String> camelNames() { return new ArrayList<>(byCamel.keySet()); }

    public static String toCamel(String snake) {
        StringBuilder sb = new StringBuilder(snake.length());
        boolean up = false;
        for (char ch : snake.toCharArray()) {
            if (ch == '_') { up = true; continue; }
            sb.append(up ? Character.toUpperCase(ch) : ch);
            up = false;
        }
        return sb.toString();
    }

    public static Kind kindOf(String dataType) {
        return switch (dataType.toLowerCase()) {
            case "tinyint", "smallint", "mediumint", "int", "integer", "bigint", "bit", "year" -> Kind.INTEGER;
            case "decimal", "float", "double" -> Kind.DECIMAL;
            case "char", "varchar", "text", "tinytext", "mediumtext", "longtext", "enum", "set", "json" -> Kind.STRING;
            case "binary", "varbinary", "blob", "tinyblob", "mediumblob", "longblob" -> Kind.BINARY;
            case "datetime", "timestamp", "date", "time" -> Kind.DATETIME;
            default -> Kind.OTHER;
        };
    }

    /** 把任意 Java 值规范化为该列的存储类型（整数统一为 Long）。 */
    public static Object coerce(Column c, Object v) {
        if (v == null) return null;
        return switch (c.kind()) {
            case INTEGER -> {
                if (v instanceof Number n) yield n.longValue();
                if (v instanceof Boolean b) yield b ? 1L : 0L;
                yield Long.parseLong(v.toString().trim());
            }
            case DECIMAL -> v instanceof Number n ? n.doubleValue() : Double.parseDouble(v.toString());
            case STRING -> v.toString();
            case BINARY -> v instanceof byte[] ? v : v.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
            default -> v;
        };
    }
}
