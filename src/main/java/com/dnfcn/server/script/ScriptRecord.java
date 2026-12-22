package com.dnfcn.server.script;

/**
 * 一个脚本（协议处理器 / 公共库 / 事件）。
 *
 * @param kind     PROTOCOL / LIBRARY / EVENT
 * @param scope    协议来源 CHANNEL / BRIDGE / UDP（库与事件为空串）
 * @param cls      协议帧类型（频道上行一般为 1）
 * @param packetId 协议号
 * @param name     协议常量名 / 库名（require 用）/ 事件名
 * @param title    中文名称
 * @param clientVersion 所属客户端版本代号（client_versions.code）
 */
public record ScriptRecord(long id, String kind, String scope, int cls, int packetId, String name, String title,
                           String description, String category, boolean enabled, String content, int version,
                           String builtinHash, String updatedBy, long updatedAt, String clientVersion) {

    public static final String PROTOCOL = "PROTOCOL";
    public static final String LIBRARY = "LIBRARY";
    public static final String EVENT = "EVENT";

    public String protocolKey() { return protocolKey(scope, cls, packetId); }

    public static String protocolKey(String scope, int cls, int id) { return scope + ":" + cls + ":" + id; }

    /** 用于日志与错误定位的源文件名。 */
    public String sourceName() {
        return switch (kind) {
            case PROTOCOL -> scope.toLowerCase() + "/" + cls + "_" + packetId + "_" + name + ".js";
            case LIBRARY -> "lib/" + name + ".js";
            default -> "event/" + name + ".js";
        };
    }
}
