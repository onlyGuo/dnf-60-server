package com.dnfcn.server.net;

import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.log.LogHub;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.handler.codec.ByteToMessageDecoder;
import io.netty.handler.timeout.IdleStateEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.InetSocketAddress;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongPredicate;

/**
 * A12 原生 TCP P2P 中继（独立端口，默认 5064；对应 A12 net/peer_relay.cpp 与 scripts-ch12/lib/relay.js）。
 * <p>
 * 帧格式（小端序）：{@code [u16 type][u16 length][u32 source][u32 target][payload: length - 12]}。
 * <ul>
 *   <li>{@code type = 0}（登记）：{@code length = 12}，验证 {@code source} 账号在线后绑定 {@code source → Channel}，无回包。</li>
 *   <li>{@code type = 1}（转发）：{@code 12 <= length <= 51199}，校验发送方已登记且目标在线，前两字节改为 {@code 3, 0} 后转发给目标。</li>
 * </ul>
 * 必须使用独立 TCP 端口：频道端口会在建连时主动下发 {@code 0:1 CHANNELINFO}，会导致中继客户端帧解析错位。
 */
public final class TcpRelay {

    private static final Logger log = LoggerFactory.getLogger(TcpRelay.class);

    public static final int HEADER_SIZE = 12;
    public static final int MAX_FRAME = 51199;
    public static final int TYPE_REGISTER = 0;
    public static final int TYPE_FORWARD = 1;
    public static final int TYPE_DELIVER = 3;
    public static final int IDLE_SECONDS = 60;

    private final LongPredicate accountOnline;
    private final LogHub logs;
    private final Map<Long, Channel> peers = new ConcurrentHashMap<>();

    public TcpRelay(SessionManager sessions, LogHub logs) {
        this(accountId -> !sessions.byAccount(accountId).isEmpty(), logs);
    }

    public TcpRelay(LongPredicate accountOnline, LogHub logs) {
        this.accountOnline = accountOnline;
        this.logs = logs;
    }

    public Channel peer(long accountId) {
        Channel ch = peers.get(accountId);
        return ch != null && ch.isActive() ? ch : null;
    }

    public int activeCount() {
        return peers.size();
    }

    public void closeAll() {
        for (Channel ch : peers.values()) {
            try {
                ch.close();
            } catch (Exception ignored) {
            }
        }
        peers.clear();
    }

    private boolean register(long accountId, Channel ch) {
        if (accountId <= 0 || !accountOnline.test(accountId)) return false;
        Channel prev = peers.put(accountId, ch);
        if (prev != null && prev != ch) {
            try {
                prev.close();
            } catch (Exception ignored) {
            }
        }
        return true;
    }

    private void unregister(long accountId, Channel ch) {
        if (accountId > 0) peers.remove(accountId, ch);
    }

    private boolean forward(long source, long target, byte[] frame) {
        if (source <= 0 || target <= 0 || target == source) return false;
        if (!accountOnline.test(target)) return false;
        Channel dst = peers.get(target);
        if (dst == null || !dst.isActive() || !dst.isWritable()) return false;
        frame[0] = (byte) TYPE_DELIVER;
        frame[1] = 0;
        dst.writeAndFlush(Unpooled.wrappedBuffer(frame));
        return true;
    }

    private void info(String msg) {
        log.info(msg);
        if (logs != null) logs.info("system", "[relay]", msg);
    }

    private void warn(String msg) {
        log.warn(msg);
        if (logs != null) logs.warn("system", "[relay]", msg);
    }

    private static String remote(Channel ch) {
        if (ch.remoteAddress() instanceof InetSocketAddress a && a.getAddress() != null) {
            return a.getAddress().getHostAddress() + ":" + a.getPort();
        }
        return String.valueOf(ch.remoteAddress());
    }

    /** TCP 中继拆包器。 */
    public static final class Decoder extends ByteToMessageDecoder {
        @Override
        protected void decode(ChannelHandlerContext ctx, ByteBuf in, List<Object> out) {
            while (in.readableBytes() >= 4) {
                int start = in.readerIndex();
                int type = in.getUnsignedShortLE(start);
                int length = in.getUnsignedShortLE(start + 2);
                if ((type != TYPE_REGISTER && type != TYPE_FORWARD) || length < HEADER_SIZE || length > MAX_FRAME) {
                    log.warn("TCP 中继帧非法 type={} len={} 来自 {}，关闭连接", type, length, remote(ctx.channel()));
                    in.skipBytes(in.readableBytes());
                    ctx.close();
                    return;
                }
                if (type == TYPE_REGISTER && length != HEADER_SIZE) {
                    log.warn("TCP 中继登记帧长度非法 len={} 来自 {}，关闭连接", length, remote(ctx.channel()));
                    in.skipBytes(in.readableBytes());
                    ctx.close();
                    return;
                }
                if (in.readableBytes() < length) return;
                byte[] frame = new byte[length];
                in.getBytes(start, frame);
                in.skipBytes(length);
                out.add(frame);
            }
        }
    }

    /** TCP 中继业务处理器。 */
    public static final class Handler extends SimpleChannelInboundHandler<byte[]> {
        private final TcpRelay relay;
        private long registeredAccount;
        private boolean loggedForward;

        public Handler(TcpRelay relay) {
            this.relay = relay;
        }

        @Override
        protected void channelRead0(ChannelHandlerContext ctx, byte[] frame) {
            int type = (frame[0] & 0xFF) | ((frame[1] & 0xFF) << 8);
            long source = u32le(frame, 4);
            long target = u32le(frame, 8);
            if (type == TYPE_REGISTER) {
                if (registeredAccount != 0 && registeredAccount != source) {
                    relay.warn("TCP 中继试图切换账号 " + registeredAccount + " -> " + source + " 来自 " + remote(ctx.channel()));
                    ctx.close();
                    return;
                }
                if (!relay.register(source, ctx.channel())) {
                    relay.warn("TCP 中继登记拒绝（账号不在线） account=" + source + " 来自 " + remote(ctx.channel()));
                    ctx.close();
                    return;
                }
                if (registeredAccount == 0) {
                    registeredAccount = source;
                    relay.info("TCP 中继已登记 account=" + source + " 来自 " + remote(ctx.channel()));
                }
                return;
            }
            if (registeredAccount == 0 || registeredAccount != source) {
                relay.warn("TCP 中继未登记转发 src=" + source + " reg=" + registeredAccount + " 来自 " + remote(ctx.channel()));
                ctx.close();
                return;
            }
            if (relay.forward(source, target, frame) && !loggedForward) {
                loggedForward = true;
                relay.info("TCP 中继开始转发 " + source + " -> " + target + "（len=" + frame.length + "）");
            }
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx) {
            if (registeredAccount != 0) {
                relay.unregister(registeredAccount, ctx.channel());
                relay.info("TCP 中继断开 account=" + registeredAccount + " 来自 " + remote(ctx.channel()));
                registeredAccount = 0;
            }
        }

        @Override
        public void userEventTriggered(ChannelHandlerContext ctx, Object evt) {
            if (evt instanceof IdleStateEvent) ctx.close();
        }

        @Override
        public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause) {
            relay.warn("TCP 中继连接异常 account=" + registeredAccount + ": " + cause.getMessage());
            ctx.close();
        }

        private static long u32le(byte[] b, int o) {
            return ((long) (b[o] & 0xFF))
                    | ((long) (b[o + 1] & 0xFF) << 8)
                    | ((long) (b[o + 2] & 0xFF) << 16)
                    | ((long) (b[o + 3] & 0xFF) << 24);
        }
    }
}
