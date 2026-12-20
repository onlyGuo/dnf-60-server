package com.dnfcn.server.net;

/**
 * 已解码的上行数据包。
 *
 * @param scope   来源：BRIDGE（网关 7000~7004）/ CHANNEL（频道）/ UDP
 * @param cls     帧类型：频道上行一般为 1（命令）；网关固定 0
 * @param id      协议号
 * @param seq     上行序列号（仅频道帧）
 * @param payload 明文载荷
 */
public record Packet(String scope, int cls, int id, int seq, byte[] payload) {
    public static final String BRIDGE = "BRIDGE";
    public static final String CHANNEL = "CHANNEL";
    public static final String UDP = "UDP";
}
