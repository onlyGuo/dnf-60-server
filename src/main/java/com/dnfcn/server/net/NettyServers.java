package com.dnfcn.server.net;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.script.ScriptRuntime;
import io.netty.bootstrap.Bootstrap;
import io.netty.bootstrap.ServerBootstrap;
import io.netty.buffer.ByteBuf;
import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelOption;
import io.netty.channel.EventLoopGroup;
import io.netty.channel.MultiThreadIoEventLoopGroup;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.channel.nio.NioIoHandler;
import io.netty.channel.socket.DatagramPacket;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioDatagramChannel;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import io.netty.handler.timeout.IdleStateEvent;
import io.netty.handler.timeout.IdleStateHandler;
import io.netty.util.AttributeKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * Netty 监听：网关 7000~7004、各频道端口、UDP。只负责拆包解密与会话生命周期，
 * 协议逻辑全部交给 {@link ScriptRuntime}。
 * <p>
 * 频道端口来自 {@link ServerConfigService}（数据库 server_channels），支持运行时单独启动/停止/重启；
 * 停止时先把该频道的在线玩家落库再断开。网关与 UDP 端口来自 application.yml，修改需重启。
 * PVF 一键应用期间可 {@link #pauseChannels(boolean) 暂停}频道接受新连接。
 */
@Component
public class NettyServers {

    private static final Logger log = LoggerFactory.getLogger(NettyServers.class);
    private static final AttributeKey<GameSession> SESSION = AttributeKey.valueOf("dnf.session");
    private static final long KICK_WAIT_MS = 15_000;

    private final DnfProperties props;
    private final ServerConfigService config;
    private final SessionManager sessions;
    private final ScriptRuntime runtime;
    private final LogHub logs;
    private final List<Channel> fixedListeners = new ArrayList<>();
    private final List<Listener> fixedStatus = new ArrayList<>();
    private final Map<Integer, ChannelListener> channels = new ConcurrentHashMap<>();
    private EventLoopGroup boss;
    private EventLoopGroup workers;
    private Channel udp;
    private TcpRelay tcpRelay;
    private byte[] aesKey;
    private volatile boolean channelsPaused;

    /** 监听状态（控制台首页展示）。 */
    public record Listener(String scope, int port, boolean up, String error) {}

    /** 频道运行状态。 */
    public record ChannelStatus(int id, int port, boolean running, boolean paused, String error, long startedAt,
                                int connections, int online) {}

    /** 一个频道的监听器。def 对象在频道生命周期内复用，修改名称/类型/人数时原地更新，已连接会话立即可见。 */
    private static final class ChannelListener {
        final int id;
        final DnfProperties.ChannelDef def = new DnfProperties.ChannelDef();
        volatile Channel server;
        /** 当前有效的监听代次标记：连接建立时若与所属监听的标记不同（已停止/已重启），立即关闭。 */
        volatile Object token;
        volatile int boundPort;
        volatile String error;
        volatile long startedAt;

        ChannelListener(int id) {
            this.id = id;
            def.setId(id);
        }

        boolean running() {
            Channel c = server;
            return c != null && c.isActive();
        }
    }

    public NettyServers(DnfProperties props, ServerConfigService config, SessionManager sessions, ScriptRuntime runtime, LogHub logs) {
        this.props = props;
        this.config = config;
        this.sessions = sessions;
        this.runtime = runtime;
        this.logs = logs;
    }

    public synchronized void start() {
        if (boss != null) return;
        boss = new MultiThreadIoEventLoopGroup(1, NioIoHandler.newFactory());
        workers = new MultiThreadIoEventLoopGroup(0, NioIoHandler.newFactory());
        aesKey = props.getChannel().getAesKey().getBytes(StandardCharsets.US_ASCII);
        tcpRelay = new TcpRelay(sessions, logs);
        for (int port : props.getBridge().getPorts()) {
            try {
                Channel c = bind(Packet.BRIDGE, port, null, null);
                fixedListeners.add(c);
                fixedStatus.add(new Listener(Packet.BRIDGE, port, true, null));
                log.info("监听 {} {}:{}", Packet.BRIDGE, props.getBindHost(), port);
            } catch (Exception e) {
                fixedStatus.add(new Listener(Packet.BRIDGE, port, false, bindError(port, e)));
                log.error("网关端口 {} 监听失败: {}", port, e.getMessage());
            }
        }
        for (ServerConfigService.ChannelConfig c : config.channels()) {
            if (c.enabled()) syncChannel(c.id());
        }
        if (props.getUdp().isEnabled()) bindUdp(props.getUdp().getPort());
        if (props.getRelay().isEnabled()) bindRelay(props.getRelay().getPort());
    }

    private void bindRelay(int port) {
        ServerBootstrap b = new ServerBootstrap()
                .group(boss, workers)
                .channel(NioServerSocketChannel.class)
                .option(ChannelOption.SO_BACKLOG, 256)
                .childOption(ChannelOption.TCP_NODELAY, true)
                .childOption(ChannelOption.SO_KEEPALIVE, true)
                .childHandler(new ChannelInitializer<SocketChannel>() {
                    @Override
                    protected void initChannel(SocketChannel ch) {
                        ch.pipeline().addLast("idle", new IdleStateHandler(TcpRelay.IDLE_SECONDS, 0, 0, TimeUnit.SECONDS));
                        ch.pipeline().addLast("relayDecoder", new TcpRelay.Decoder());
                        ch.pipeline().addLast("relayHandler", new TcpRelay.Handler(tcpRelay));
                    }
                });
        try {
            Channel c = b.bind(props.getBindHost(), port).sync().channel();
            fixedListeners.add(c);
            fixedStatus.add(new Listener("TCP_RELAY", port, true, null));
            log.info("监听 TCP_RELAY {}:{}", props.getBindHost(), port);
        } catch (Exception e) {
            fixedStatus.add(new Listener("TCP_RELAY", port, false, bindError(port, e)));
            log.error("TCP_RELAY {} 监听失败: {}", port, e.getMessage());
        }
    }

    private Channel bind(String scope, int port, ChannelListener cl, Object token) throws InterruptedException {
        ServerBootstrap b = new ServerBootstrap()
                .group(boss, workers)
                .channel(NioServerSocketChannel.class)
                .option(ChannelOption.SO_BACKLOG, 256)
                .childOption(ChannelOption.TCP_NODELAY, true)
                .childOption(ChannelOption.SO_KEEPALIVE, true)
                .childHandler(new ChannelInitializer<SocketChannel>() {
                    @Override
                    protected void initChannel(SocketChannel ch) {
                        ch.pipeline().addLast("idle", new IdleStateHandler(30, 0, 0, TimeUnit.MINUTES));
                        ch.pipeline().addLast(Packet.BRIDGE.equals(scope) ? new FrameDecoders.Bridge()
                                : new FrameDecoders.Channel(aesKey, props.getChannel().isVerifyChecksum()));
                        ch.pipeline().addLast(new GameHandler(scope, port, cl, token));
                    }
                });
        return b.bind(props.getBindHost(), port).sync().channel();
    }

    private static String bindError(int port, Throwable e) {
        String m = e.getMessage() == null ? e.toString() : e.getMessage();
        if (e instanceof java.net.BindException || m.toLowerCase().contains("address already in use") || m.contains("bind")) {
            return "端口 " + port + " 监听失败（可能已被其他程序占用或无权限）：" + m;
        }
        return "端口 " + port + " 监听失败：" + m;
    }

    private void bindUdp(int port) {
        Bootstrap b = new Bootstrap().group(workers).channel(NioDatagramChannel.class)
                .handler(new SimpleChannelInboundHandler<DatagramPacket>() {
                    @Override
                    protected void channelRead0(ChannelHandlerContext ctx, DatagramPacket msg) {
                        ByteBuf c = msg.content();
                        byte[] data = new byte[c.readableBytes()];
                        c.readBytes(data);
                        runtime.fireEvent(null, "udp.packet", new UdpPeer(ctx.channel(), msg.sender()), data);
                    }
                });
        try {
            udp = b.bind(props.getBindHost(), port).sync().channel();
            fixedStatus.add(new Listener(Packet.UDP, port, true, null));
            log.info("监听 UDP {}:{}", props.getBindHost(), port);
        } catch (Exception e) {
            fixedStatus.add(new Listener(Packet.UDP, port, false, bindError(port, e)));
            log.error("UDP {} 监听失败: {}", port, e.getMessage());
        }
    }

    // =====================================================================
    // 频道启停
    // =====================================================================

    /**
     * 让频道的运行状态与配置一致：配置不存在或未启用 → 停止（并移除）；启用且未运行或端口变化 → （重新）监听；
     * 运行中且端口不变 → 原地更新名称/类型/人数。监听失败不抛异常，错误记录在状态里。
     */
    public synchronized ChannelStatus syncChannel(int id) {
        requireStarted();
        ServerConfigService.ChannelConfig cfg = config.channel(id);
        ChannelListener cl = channels.get(id);
        if (cfg == null) {
            if (cl != null) {
                stopListener(cl, "频道已删除");
                channels.remove(id);
            }
            return null;
        }
        if (cl == null) {
            cl = new ChannelListener(id);
            channels.put(id, cl);
        }
        applyDef(cl, cfg);
        if (!cfg.enabled()) {
            if (cl.running()) stopListener(cl, "频道已停用");
            cl.error = null;
            return status(cl);
        }
        if (cl.running() && cl.boundPort != cfg.port()) stopListener(cl, "频道端口变更，请重新连接");
        if (!cl.running()) bindChannel(cl, cfg);
        return status(cl);
    }

    /** 启动频道（不改变配置中的启用标记）；监听失败抛出带原因的异常。 */
    public synchronized ChannelStatus startChannel(int id) {
        requireStarted();
        ServerConfigService.ChannelConfig cfg = config.channel(id);
        if (cfg == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        ChannelListener cl = channels.computeIfAbsent(id, ChannelListener::new);
        applyDef(cl, cfg);
        if (cl.running()) return status(cl);
        if (!bindChannel(cl, cfg)) throw new IllegalStateException(cl.error);
        return status(cl);
    }

    /** 停止频道：关闭监听端口，在线玩家先落库再断开，返回被断开的连接数。 */
    public synchronized int stopChannel(int id, String reason) {
        requireStarted();
        ChannelListener cl = channels.get(id);
        if (cl == null) {
            if (config.channel(id) == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
            return 0;
        }
        return stopListener(cl, reason == null ? "频道已停止" : reason);
    }

    /** 重启频道（重新读取配置中的端口）。 */
    public synchronized ChannelStatus restartChannel(int id) {
        stopChannel(id, "频道重启，请重新连接");
        return startChannel(id);
    }

    private void applyDef(ChannelListener cl, ServerConfigService.ChannelConfig cfg) {
        cl.def.setName(cfg.name());
        cl.def.setType(cfg.type());
        cl.def.setMaxUsers(cfg.maxUsers());
        if (!cl.running()) cl.def.setPort(cfg.port());
    }

    private boolean bindChannel(ChannelListener cl, ServerConfigService.ChannelConfig cfg) {
        try {
            cl.def.setPort(cfg.port());
            Object token = new Object();
            cl.token = token;
            Channel c = bind(Packet.CHANNEL, cfg.port(), cl, token);
            cl.server = c;
            cl.boundPort = cfg.port();
            cl.error = null;
            cl.startedAt = System.currentTimeMillis();
            log.info("监听 CHANNEL {}:{}（频道 {} {}）", props.getBindHost(), cfg.port(), cfg.id(), cfg.name());
            logs.info("system", null, "频道 " + cfg.id() + "（" + cfg.name() + "）开始监听端口 " + cfg.port());
            return true;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            cl.server = null;
            cl.token = null;
            cl.error = bindError(cfg.port(), e);
            log.error("频道 {} {}", cfg.id(), cl.error);
            logs.error("system", null, "频道 " + cfg.id() + "（" + cfg.name() + "）" + cl.error);
            return false;
        }
    }

    private int stopListener(ChannelListener cl, String reason) {
        Channel srv = cl.server;
        cl.server = null;
        cl.token = null;
        cl.startedAt = 0;
        if (srv != null) {
            try {
                srv.close().syncUninterruptibly();
            } catch (Exception e) {
                log.warn("关闭频道 {} 监听出错: {}", cl.id, e.toString());
            }
            log.info("频道 {} 已停止监听端口 {}", cl.id, cl.boundPort);
            logs.info("system", null, "频道 " + cl.id + " 已停止监听端口 " + cl.boundPort + "（" + reason + "）");
        }
        List<GameSession> victims = new ArrayList<>();
        for (GameSession s : sessions.all()) if (Packet.CHANNEL.equals(s.scope()) && s.channelDef() == cl.def) victims.add(s);
        kick(victims, reason);
        return victims.size();
    }

    /** 先在会话线程落库再断开，等待全部会话完成断线流程（断线事件 + 卸载角色 + 注销）。 */
    private void kick(List<GameSession> victims, String reason) {
        for (GameSession s : victims) {
            s.lane().execute(() -> {
                runtime.flush(s);
                s.close(reason);
            });
        }
        long deadline = System.currentTimeMillis() + KICK_WAIT_MS;
        for (GameSession s : victims) {
            while (sessions.get(s.id()) != null && System.currentTimeMillis() < deadline) {
                try {
                    Thread.sleep(50);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
        int left = 0;
        for (GameSession s : victims) if (sessions.get(s.id()) != null) left++;
        if (left > 0) log.warn("{} 个会话在 {}ms 内未完成断线落库", left, KICK_WAIT_MS);
    }

    /**
     * 断开全部频道玩家（PVF 应用等维护操作）：可先发送全服提示，等待 noticeDelayMs 后逐个落库并断开。
     *
     * @return 被断开的会话数
     */
    public int kickAllChannelSessions(String reason, long noticeDelayMs) {
        if (noticeDelayMs > 0) {
            try {
                Thread.sleep(noticeDelayMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        List<GameSession> victims = new ArrayList<>();
        for (GameSession s : sessions.all()) if (Packet.CHANNEL.equals(s.scope())) victims.add(s);
        kick(victims, reason);
        return victims.size();
    }

    /** 暂停/恢复全部频道接受新连接（已监听的端口保持不变，新连接建立后立即关闭）。 */
    public void pauseChannels(boolean paused) {
        channelsPaused = paused;
        logs.info("system", null, paused ? "频道已暂停接受新连接" : "频道已恢复接受新连接");
    }

    public boolean channelsPaused() { return channelsPaused; }

    private void requireStarted() {
        if (boss == null) throw new IllegalStateException("网络服务尚未启动");
    }

    // =====================================================================
    // 状态
    // =====================================================================

    /** 全部监听状态（网关、频道、UDP）。 */
    public List<Listener> status() {
        List<Listener> l = new ArrayList<>(fixedStatus);
        for (ServerConfigService.ChannelConfig c : config.channels()) {
            ChannelListener cl = channels.get(c.id());
            boolean up = cl != null && cl.running();
            l.add(new Listener(Packet.CHANNEL, up ? cl.boundPort : c.port(), up, cl == null ? (c.enabled() ? "未启动" : "已停用") : cl.error));
        }
        return l;
    }

    /** 某频道的运行状态（未创建监听器时 running=false）。 */
    public ChannelStatus channelStatus(int id) {
        ChannelListener cl = channels.get(id);
        if (cl == null) {
            ServerConfigService.ChannelConfig c = config.channel(id);
            return new ChannelStatus(id, c == null ? 0 : c.port(), false, channelsPaused, null, 0, 0, 0);
        }
        return status(cl);
    }

    public boolean isChannelRunning(int id) {
        ChannelListener cl = channels.get(id);
        return cl != null && cl.running();
    }

    private ChannelStatus status(ChannelListener cl) {
        int conn = 0, online = 0;
        for (GameSession s : sessions.all()) {
            if (!Packet.CHANNEL.equals(s.scope()) || s.channelDef() != cl.def || s.isClosed()) continue;
            conn++;
            if (s.character() != null) online++;
        }
        boolean up = cl.running();
        return new ChannelStatus(cl.id, up ? cl.boundPort : cl.def.getPort(), up, channelsPaused, cl.error, cl.startedAt, conn, online);
    }

    public synchronized void stop() {
        if (boss == null) return;
        for (Channel c : fixedListeners) c.close();
        for (ChannelListener cl : channels.values()) {
            Channel c = cl.server;
            cl.server = null;
            if (c != null) c.close();
        }
        if (udp != null) udp.close();
        if (tcpRelay != null) tcpRelay.closeAll();
        for (GameSession s : sessions.all()) s.close("服务器关闭");
        try {
            // 等待各会话在业务线程中完成断线落库
            long deadline = System.currentTimeMillis() + 10_000;
            while (sessions.count() > 0 && System.currentTimeMillis() < deadline) Thread.sleep(100);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        boss.shutdownGracefully(0, 2, TimeUnit.SECONDS);
        workers.shutdownGracefully(0, 2, TimeUnit.SECONDS);
        boss = null;
        log.info("网络服务已停止，剩余会话 {}", sessions.count());
    }

    /** 单个 TCP 连接的入站处理。 */
    private final class GameHandler extends SimpleChannelInboundHandler<Packet> {
        private final String scope;
        private final int port;
        private final ChannelListener cl;
        private final Object token;

        GameHandler(String scope, int port, ChannelListener cl, Object token) {
            this.scope = scope;
            this.port = port;
            this.cl = cl;
            this.token = token;
        }

        @Override
        public void channelActive(ChannelHandlerContext ctx) {
            if (cl != null && (channelsPaused || cl.token != token)) {
                // 频道暂停（PVF 应用中）或该监听已停止：不建立会话
                ctx.close();
                return;
            }
            GameSession s = new GameSession(scope, port, cl == null ? null : cl.def, ctx.channel(), sessions.pickLane(), props.getChannel().getNotifyPadding());
            if (props.getChannel().isPacketLog()) {
                s.sink((ss, cls, id, payload) -> logs.info("packet", ss.label(),
                        "→ cls=" + cls + " id=" + id + " len=" + payload.length + " " + GameCrypto.hex(payload, 96)));
            }
            ctx.channel().attr(SESSION).set(s);
            sessions.register(s);
            logs.info("system", s.label(), "连接建立 " + s.remoteIp());
            runtime.fireEvent(s, Packet.BRIDGE.equals(scope) ? "bridge.connect" : "channel.connect");
        }

        @Override
        protected void channelRead0(ChannelHandlerContext ctx, Packet p) {
            GameSession s = ctx.channel().attr(SESSION).get();
            if (s == null) return;
            s.touch();
            if (props.getChannel().isPacketLog()) {
                logs.info("packet", s.label(), "← cls=" + p.cls() + " id=" + p.id() + " len=" + p.payload().length + " " + GameCrypto.hex(p.payload(), 96));
            }
            runtime.dispatch(s, p);
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx) {
            GameSession s = ctx.channel().attr(SESSION).getAndSet(null);
            if (s == null) return;
            s.markClosed();
            logs.info("system", s.label(), "连接断开" + (s.closeReason() == null ? "" : "（" + s.closeReason() + "）"));
            runtime.onDisconnect(s, Packet.BRIDGE.equals(scope) ? "bridge.disconnect" : "channel.disconnect");
        }

        @Override
        public void userEventTriggered(ChannelHandlerContext ctx, Object evt) {
            if (evt instanceof IdleStateEvent) {
                GameSession s = ctx.channel().attr(SESSION).get();
                if (s != null) s.close("长时间无数据");
                else ctx.close();
            }
        }

        @Override
        public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause) {
            GameSession s = ctx.channel().attr(SESSION).get();
            logs.warn("system", s == null ? null : s.label(), "连接异常: " + cause.getMessage());
            ctx.close();
        }
    }

    /** UDP 对端（脚本中 udp.packet 事件的第一个业务参数）。 */
    @com.dnfcn.server.script.ScriptExposed
    public static final class UdpPeer {
        private final Channel ch;
        private final InetSocketAddress addr;

        UdpPeer(Channel ch, InetSocketAddress addr) {
            this.ch = ch;
            this.addr = addr;
        }

        /** 对端 IP。 */
        public String ip() { return addr.getAddress().getHostAddress(); }

        /** 对端端口。 */
        public int port() { return addr.getPort(); }

        /** 回复数据。 */
        public void send(byte[] data) {
            ch.writeAndFlush(new DatagramPacket(ch.alloc().buffer(data.length).writeBytes(data), addr));
        }

        /** 发送到任意地址。 */
        public void sendTo(String ip, int port, byte[] data) {
            ch.writeAndFlush(new DatagramPacket(ch.alloc().buffer(data.length).writeBytes(data), new InetSocketAddress(ip, port)));
        }
    }
}
