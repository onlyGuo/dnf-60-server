package com.dnfcn.server;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.script.ScriptStore;
import com.dnfcn.server.update.ClientPatchService;
import com.dnfcn.server.update.GameFileService;
import com.dnfcn.server.version.ClientVersionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 启动顺序：客户端版本（运行时指向激活版本的目录）→ PVF → PVF 静态目录 → 管理员账号 → 服务器设置/频道表 → 脚本仓库 → JS 引擎 → 网络监听 → 客户端文件扫描。
 * 关闭时先停网络（触发全部会话断线落库），再停业务线程。
 */
@Component
public class GameBootstrap implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(GameBootstrap.class);

    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final AuthService auth;
    private final ScriptStore store;
    private final ScriptRuntime runtime;
    private final NettyServers netty;
    private final SessionManager sessions;
    private final GameFileService files;
    private final LogHub logs;
    private final ServerConfigService serverConfig;
    private final ClientPatchService clientPatch;
    private final ClientVersionService versions;
    private volatile boolean running;

    public GameBootstrap(PvfService pvf, PvfCatalogs catalogs, AuthService auth, ScriptStore store, ScriptRuntime runtime,
                         NettyServers netty, SessionManager sessions, GameFileService files, LogHub logs, ServerConfigService serverConfig,
                         ClientPatchService clientPatch, ClientVersionService versions) {
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.auth = auth;
        this.store = store;
        this.runtime = runtime;
        this.netty = netty;
        this.sessions = sessions;
        this.files = files;
        this.logs = logs;
        this.serverConfig = serverConfig;
        this.clientPatch = clientPatch;
        this.versions = versions;
    }

    @Override
    public void start() {
        versions.init();
        try {
            pvf.open();
            catalogs.init();
        } catch (Exception e) {
            log.error("PVF 加载失败，游戏功能将不可用: {}", e.getMessage(), e);
        }
        auth.ensureAdmin();
        serverConfig.init();
        store.init(versions.codes(), versions.activeCode());
        try {
            runtime.init();
        } catch (Exception e) {
            throw new IllegalStateException("JS 引擎初始化失败", e);
        }
        netty.start();
        // 先把仓库里的补丁文件集同步到游戏目录，再扫描：补丁包与登录器分发的补丁文件一定是正确版本
        clientPatch.sync();
        Thread.ofVirtual().name("game-files-scan").start(() -> {
            try {
                files.rescan();
                clientPatch.ensureCategories(files);
            } catch (Exception e) {
                log.error("客户端文件扫描失败: {}", e.getMessage(), e);
            }
        });
        runtime.fireEvent(null, "server.start");
        running = true;
        logs.info("system", null, "服务端启动完成");
    }

    @Override
    public void stop() {
        running = false;
        netty.stop();
    }

    @Override
    public boolean isRunning() { return running; }

    /** 越晚启动越早关闭：网络最后启动、最先关闭。 */
    @Override
    public int getPhase() { return Integer.MAX_VALUE - 100; }

    /** 每 30 秒把所有在线会话的脏数据写回（防止进程异常退出丢进展）。 */
    @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
    public void periodicFlush() {
        if (!running) return;
        for (GameSession s : sessions.all()) s.lane().execute(() -> runtime.flush(s));
    }

    /** 每分钟触发一次 server.minute 事件（每日重置、活动开关等可写在脚本里）。 */
    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    public void minuteTick() {
        if (running) runtime.fireEvent(null, "server.minute");
    }
}
