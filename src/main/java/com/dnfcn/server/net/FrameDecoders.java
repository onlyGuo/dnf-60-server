package com.dnfcn.server.net;

import io.netty.buffer.ByteBuf;
import io.netty.channel.ChannelHandlerContext;
import io.netty.handler.codec.ByteToMessageDecoder;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;

/**
 * 网关与频道的 TCP 拆包器。客户端会把头和体分两次 send，必须按长度字段拼包。
 */
public final class FrameDecoders {

    private static final Logger log = LoggerFactory.getLogger(FrameDecoders.class);
    private static final int MAX_FRAME = 4 * 1024 * 1024;

    private FrameDecoders() {}

    /**
     * 网关帧：[u8 0][u8 id][u32 total][u32 0][u8 1] + body，total 含 11 字节头。
     */
    public static final class Bridge extends ByteToMessageDecoder {
        @Override
        protected void decode(ChannelHandlerContext ctx, ByteBuf in, List<Object> out) {
            while (in.readableBytes() >= 11) {
                int start = in.readerIndex();
                int total = in.getIntLE(start + 2);
                if (total < 11 || total > MAX_FRAME) {
                    log.warn("网关帧长度非法 total={} 来自 {}，丢弃缓冲", total, ctx.channel().remoteAddress());
                    in.skipBytes(in.readableBytes());
                    return;
                }
                if (in.readableBytes() < total) return;
                int id = in.getUnsignedByte(start + 1);
                byte[] body = new byte[total - 11];
                in.getBytes(start + 11, body);
                in.skipBytes(total);
                out.add(new Packet(Packet.BRIDGE, 0, id, 0, body));
            }
        }
    }

    /**
     * 频道上行帧：[u8 cls][u16 id][u32 total][u32 crc][u16 seq] + AES 密文（16 对齐）。
     * 兼容少量 7 字节混淆头的上行帧（辅助工具 / 早期版本）。
     */
    public static final class Channel extends ByteToMessageDecoder {
        private final byte[] key;
        private final boolean verifyChecksum;

        public Channel(byte[] key, boolean verifyChecksum) {
            this.key = key;
            this.verifyChecksum = verifyChecksum;
        }

        @Override
        protected void decode(ChannelHandlerContext ctx, ByteBuf in, List<Object> out) {
            while (in.readableBytes() >= 7) {
                int start = in.readerIndex();
                int cls = in.getUnsignedByte(start);
                int id = in.getUnsignedShortLE(start + 1);
                int total = in.getIntLE(start + 3);
                if (total < 7 || total > MAX_FRAME) {
                    log.warn("频道帧长度非法 total={} 来自 {}，丢弃缓冲", total, ctx.channel().remoteAddress());
                    in.skipBytes(in.readableBytes());
                    return;
                }
                if (in.readableBytes() < total) return;
                boolean aesFrame = total >= 13 && (total - 13) % 16 == 0;
                if (aesFrame) {
                    int crc = in.getIntLE(start + 7);
                    int seq = in.getUnsignedShortLE(start + 11);
                    byte[] enc = new byte[total - 13];
                    in.getBytes(start + 13, enc);
                    in.skipBytes(total);
                    byte[] plain = GameCrypto.aesDecrypt(enc, 0, enc.length, key);
                    if (verifyChecksum) {
                        byte[] tail = new byte[2 + plain.length];
                        tail[0] = (byte) seq;
                        tail[1] = (byte) (seq >> 8);
                        System.arraycopy(plain, 0, tail, 2, plain.length);
                        int calc = GameCrypto.checksum(tail, 0, tail.length);
                        if (calc != crc) {
                            log.warn("频道帧 CRC 不符 id={} declared={} calc={}", id, Integer.toHexString(crc), Integer.toHexString(calc));
                            continue;
                        }
                    }
                    out.add(new Packet(Packet.CHANNEL, cls, id, seq, plain));
                } else {
                    byte[] body = new byte[total - 7];
                    in.getBytes(start + 7, body);
                    in.skipBytes(total);
                    GameCrypto.deobfuscate(body, 0, body.length);
                    out.add(new Packet(Packet.CHANNEL, cls, id, 0, body));
                }
            }
        }
    }
}
