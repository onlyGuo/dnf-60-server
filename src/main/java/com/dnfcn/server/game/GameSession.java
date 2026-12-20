package com.dnfcn.server.game;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.data.AccountData;
import com.dnfcn.server.data.CharacterData;
import com.dnfcn.server.net.GameCrypto;
import com.dnfcn.server.net.Packet;
import io.netty.buffer.ByteBuf;
import io.netty.channel.Channel;
import org.graalvm.polyglot.Value;

import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 一条客户端 TCP 连接的会话状态（网关或频道）。
 * 只能在所属 {@link Lane} 线程里修改账号/角色存档；发送方法线程安全。
 */
public final class GameSession {

    private static final AtomicLong IDS = new AtomicLong();

    private final long id = IDS.incrementAndGet();
    private final String scope;
    private final int port;
    private final DnfProperties.ChannelDef channelDef;
    private final Channel channel;
    private final Lane lane;
    private final int notifyPadding;
    private final long connectedAt = System.currentTimeMillis();
    private final AtomicLong rxPackets = new AtomicLong();
    private final AtomicLong txPackets = new AtomicLong();
    private final AtomicInteger timerSeq = new AtomicInteger();
    private final Map<Integer, ScheduledFuture<?>> timers = new ConcurrentHashMap<>();
    private final Map<String, Object> attrs = new ConcurrentHashMap<>();

    private volatile AccountData account;
    private volatile CharacterData character;
    /** 脚本侧的会话临时状态对象（仅在本会话 lane 的 JS 上下文内有效）。 */
    private Value jsState;
    private volatile long lastActiveAt = connectedAt;
    private volatile boolean closed;
    private volatile String closeReason;
    private PacketSink sink;

    /** 发送监听（协议日志）。 */
    public interface PacketSink {
        void onSend(GameSession s, int cls, int id, byte[] payload);
    }

    public GameSession(String scope, int port, DnfProperties.ChannelDef channelDef, Channel channel, Lane lane, int notifyPadding) {
        this.scope = scope;
        this.port = port;
        this.channelDef = channelDef;
        this.channel = channel;
        this.lane = lane;
        this.notifyPadding = notifyPadding;
    }

    public long id() { return id; }
    public String scope() { return scope; }
    public int port() { return port; }
    public DnfProperties.ChannelDef channelDef() { return channelDef; }
    public Channel channel() { return channel; }
    public Lane lane() { return lane; }
    public long connectedAt() { return connectedAt; }
    public long lastActiveAt() { return lastActiveAt; }
    public void touch() { lastActiveAt = System.currentTimeMillis(); rxPackets.incrementAndGet(); }
    public long rxPackets() { return rxPackets.get(); }
    public long txPackets() { return txPackets.get(); }
    public Map<String, Object> attrs() { return attrs; }
    public void sink(PacketSink sink) { this.sink = sink; }

    public String remoteIp() {
        if (channel.remoteAddress() instanceof InetSocketAddress a) return a.getAddress().getHostAddress();
        return String.valueOf(channel.remoteAddress());
    }

    public AccountData account() { return account; }
    public void account(AccountData a) { this.account = a; }
    public CharacterData character() { return character; }
    public void character(CharacterData c) { this.character = c; }
    public Value jsState() { return jsState; }
    public void jsState(Value v) { this.jsState = v; }
    public boolean isClosed() { return closed || !channel.isActive(); }
    public String closeReason() { return closeReason; }

    public void markClosed() { closed = true; }

    /** 会话的简短描述（日志用）。 */
    public String label() {
        StringBuilder sb = new StringBuilder();
        sb.append('#').append(id).append(' ').append(scope.charAt(0)).append(port);
        if (account != null) sb.append(' ').append(account.username());
        if (character != null) sb.append('/').append(character.name());
        return sb.toString();
    }

    // ---------------- 发送 ----------------

    /**
     * 发送一帧。频道：7 字节头 + 混淆体（cls=0 时尾部补零防客户端下溢）；网关：11 字节头。
     */
    public void send(int cls, int pktId, byte[] payload) {
        if (isClosed()) return;
        byte[] body = payload == null ? new byte[0] : payload;
        ByteBuf out;
        if (Packet.BRIDGE.equals(scope)) {
            int total = 11 + body.length;
            out = channel.alloc().buffer(total);
            out.writeByte(0);
            out.writeByte(pktId);
            out.writeIntLE(total);
            out.writeIntLE(0);
            out.writeByte(1);
            out.writeBytes(body);
        } else {
            int pad = cls == 0 ? notifyPadding : 0;
            byte[] b = new byte[body.length + pad];
            System.arraycopy(body, 0, b, 0, body.length);
            GameCrypto.obfuscate(b, 0, b.length);
            int total = 7 + b.length;
            out = channel.alloc().buffer(total);
            out.writeByte(cls);
            out.writeShortLE(pktId);
            out.writeIntLE(total);
            out.writeBytes(b);
        }
        txPackets.incrementAndGet();
        if (sink != null) sink.onSend(this, cls, pktId, body);
        channel.writeAndFlush(out);
    }

    /** 发送原始字节（不加帧头）。 */
    public void sendRaw(byte[] data) {
        if (isClosed()) return;
        channel.writeAndFlush(channel.alloc().buffer(data.length).writeBytes(data));
    }

    public void close(String reason) {
        closeReason = reason;
        closed = true;
        channel.close();
    }

    // ---------------- 定时器 ----------------

    public int addTimer(ScheduledFuture<?> f) {
        int tid = timerSeq.incrementAndGet();
        timers.put(tid, f);
        return tid;
    }

    public void removeTimer(int tid) {
        ScheduledFuture<?> f = timers.remove(tid);
        if (f != null) f.cancel(false);
    }

    public void clearTimers() {
        for (ScheduledFuture<?> f : timers.values()) f.cancel(false);
        timers.clear();
    }

    public int timerCount() { return timers.size(); }
}
