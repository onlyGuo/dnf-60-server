package com.dnfcn.server.script;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.config.ServerConfigService;
import com.dnfcn.server.data.GameRepository;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.log.LogHub;
import com.dnfcn.server.net.NettyServers;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.PvfService;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

/** 脚本 API 依赖的服务集合。 */
@Component
public class ScriptServices {

    private final DnfProperties props;
    private final GameRepository repo;
    private final SessionManager sessions;
    private final LogHub logs;
    private final PvfService pvf;
    private final PvfCatalogs catalogs;
    private final AuthService auth;
    private final ServerConfigService config;
    private final NettyServers netty;

    public ScriptServices(DnfProperties props, GameRepository repo, SessionManager sessions, LogHub logs,
                          PvfService pvf, @Lazy PvfCatalogs catalogs, AuthService auth, ServerConfigService config,
                          @Lazy NettyServers netty) {
        this.props = props;
        this.repo = repo;
        this.sessions = sessions;
        this.logs = logs;
        this.pvf = pvf;
        this.catalogs = catalogs;
        this.auth = auth;
        this.config = config;
        this.netty = netty;
    }

    public DnfProperties props() { return props; }
    public GameRepository repo() { return repo; }
    public SessionManager sessions() { return sessions; }
    public LogHub logs() { return logs; }
    public PvfService pvf() { return pvf; }
    public PvfCatalogs catalogs() { return catalogs; }
    public AuthService auth() { return auth; }
    /** 服务器设置与频道配置。 */
    public ServerConfigService config() { return config; }
    /** 网络监听（频道运行状态）。 */
    public NettyServers netty() { return netty; }
}
