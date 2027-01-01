package com.dnfcn.server.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.ArrayList;
import java.util.List;

/**
 * 服务端全部可调配置（application.yml 中 dnf.* 前缀）。
 */
@ConfigurationProperties(prefix = "dnf")
public class DnfProperties {

    /** 对外公布的主机地址（IPv4 或域名）。仅用于首次初始化数据库中的服务器设置，之后以控制台「服务器设置」为准。 */
    private String publicHost = "127.0.0.1";
    /** Netty 监听地址。 */
    private String bindHost = "0.0.0.0";
    /** Web 门户对外地址（补丁/登录器访问用），为空时 = http://对外地址:8080。仅用于首次初始化数据库中的服务器设置。 */
    private String publicWebUrl = "";
    /** 服务器名称（首次初始化数据库中的服务器设置用）。 */
    private String serverName = "DNF 60 怀旧服";
    /**
     * 服务器设置与频道表的初始化方式：
     * if-empty=数据库中没有时用本配置初始化（默认，之后以控制台修改为准）；
     * overwrite=每次启动都用本配置覆盖数据库（集成测试用）。
     */
    private String configInit = "if-empty";

    private final Bridge bridge = new Bridge();
    private final Channel channel = new Channel();
    private final Udp udp = new Udp();
    private final Relay relay = new Relay();
    private final Paths paths = new Paths();
    private final Script script = new Script();
    private final Auth auth = new Auth();
    private final Admin admin = new Admin();
    private final Patch patch = new Patch();

    public static class Bridge {
        /** 网关端口（客户端启动参数里的端口，默认 7001），列表内全部监听。 */
        private List<Integer> ports = new ArrayList<>(List.of(7000, 7001, 7002, 7003, 7004));

        public List<Integer> getPorts() { return ports; }
        public void setPorts(List<Integer> ports) { this.ports = ports; }
    }

    public static class ChannelDef {
        /** 频道号（客户端以 "Channel N" 匹配 channel_info 映射）。 */
        private int id;
        private int port;
        /** 频道显示名（GBK 发送）。 */
        private String name;
        private int maxUsers = 1000;
        /** 频道类型：normal=普通 pvp=决斗频道（影响决斗开放与胜点）。 */
        private String type = "normal";

        public String getType() { return type; }
        public void setType(String type) { this.type = type; }

        public int getId() { return id; }
        public void setId(int id) { this.id = id; }
        public int getPort() { return port; }
        public void setPort(int port) { this.port = port; }
        public String getName() { return name; }
        public void setName(String name) { this.name = name; }
        public int getMaxUsers() { return maxUsers; }
        public void setMaxUsers(int maxUsers) { this.maxUsers = maxUsers; }
    }

    public static class Channel {
        private int serverGroup = 1;
        /** 上行 AES-128-ECB 密钥（DNF_test.exe 经 core.dll 固定为 0214799992158780）。 */
        private String aesKey = "0214799992158780";
        /** 下行通知帧（cls=0）尾部补零字节数，防止客户端默认分支多读 4 字节导致下溢崩溃。 */
        private int notifyPadding = 4;
        /** 是否校验上行帧 CRC（客户端补丁后 CRC 可信时可开启）。 */
        private boolean verifyChecksum = false;
        /** 业务线程数（每个会话固定在一条线程上，保证同会话包有序）。 */
        private int workerLanes = 8;
        /** 是否记录每个收发包的十六进制内容到协议日志。 */
        private boolean packetLog = true;
        private List<ChannelDef> list = new ArrayList<>();

        public int getServerGroup() { return serverGroup; }
        public void setServerGroup(int serverGroup) { this.serverGroup = serverGroup; }
        public String getAesKey() { return aesKey; }
        public void setAesKey(String aesKey) { this.aesKey = aesKey; }
        public int getNotifyPadding() { return notifyPadding; }
        public void setNotifyPadding(int notifyPadding) { this.notifyPadding = notifyPadding; }
        public boolean isVerifyChecksum() { return verifyChecksum; }
        public void setVerifyChecksum(boolean verifyChecksum) { this.verifyChecksum = verifyChecksum; }
        public int getWorkerLanes() { return workerLanes; }
        public void setWorkerLanes(int workerLanes) { this.workerLanes = workerLanes; }
        public boolean isPacketLog() { return packetLog; }
        public void setPacketLog(boolean packetLog) { this.packetLog = packetLog; }
        public List<ChannelDef> getList() { return list; }
        public void setList(List<ChannelDef> list) { this.list = list; }
    }

    public static class Udp {
        private boolean enabled = true;
        private int port = 5063;

        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public int getPort() { return port; }
        public void setPort(int port) { this.port = port; }
    }

    public static class Relay {
        /** A12 原生 TCP P2P 中继端口（独立端口，避免与频道 0:1 握手冲突）。 */
        private boolean enabled = true;
        private int port = 5064;

        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public int getPort() { return port; }
        public void setPort(int port) { this.port = port; }
    }

    public static class Paths {
        /** 完整游戏客户端目录（PVF 读取与客户端更新的根目录）。 */
        private String gameRoot = "./game-files/client";
        /** Script.pvf 路径，为空时取 gameRoot/Script.pvf。 */
        private String pvf = "";
        /** 服务端数据目录（*.etc / *.ini 配置、补丁产物等）。 */
        private String data = "./data";
        /** 登录器 / 安装器二进制所在目录。 */
        private String launcher = "./launcher/dist";

        public String getGameRoot() { return gameRoot; }
        public void setGameRoot(String gameRoot) { this.gameRoot = gameRoot; }
        public String getPvf() { return pvf; }
        public void setPvf(String pvf) { this.pvf = pvf; }
        public String getData() { return data; }
        public void setData(String data) { this.data = data; }
        public String getLauncher() { return launcher; }
        public void setLauncher(String launcher) { this.launcher = launcher; }
    }

    public static class Script {
        /** 单次协议处理的最长执行时间（毫秒），超时强制中断脚本。 */
        private long timeoutMs = 5000;
        /** 启动时把 classpath:scripts 下缺失的内置脚本导入数据库。 */
        private boolean seedOnStartup = true;

        public long getTimeoutMs() { return timeoutMs; }
        public void setTimeoutMs(long timeoutMs) { this.timeoutMs = timeoutMs; }
        public boolean isSeedOnStartup() { return seedOnStartup; }
        public void setSeedOnStartup(boolean seedOnStartup) { this.seedOnStartup = seedOnStartup; }
    }

    public static class Auth {
        /** 门户是否开放注册。 */
        private boolean allowRegister = true;
        /** 登录器票据有效期（秒）。 */
        private int ticketTtlSeconds = 300;
        /** Web 令牌有效期（小时）。 */
        private int tokenTtlHours = 12;
        /** 新账号默认点券。 */
        private long initialCera = 0;

        public boolean isAllowRegister() { return allowRegister; }
        public void setAllowRegister(boolean allowRegister) { this.allowRegister = allowRegister; }
        public int getTicketTtlSeconds() { return ticketTtlSeconds; }
        public void setTicketTtlSeconds(int ticketTtlSeconds) { this.ticketTtlSeconds = ticketTtlSeconds; }
        public int getTokenTtlHours() { return tokenTtlHours; }
        public void setTokenTtlHours(int tokenTtlHours) { this.tokenTtlHours = tokenTtlHours; }
        public long getInitialCera() { return initialCera; }
        public void setInitialCera(long initialCera) { this.initialCera = initialCera; }
    }

    public static class Admin {
        /** 首次启动自动创建的超级管理员账号。 */
        private String username = "admin";
        /** 为空时随机生成并打印到日志。 */
        private String password = "";

        public String getUsername() { return username; }
        public void setUsername(String username) { this.username = username; }
        public String getPassword() { return password; }
        public void setPassword(String password) { this.password = password; }
    }

    public static class Patch {
        /** 补丁包包含的客户端修复文件（相对 gameRoot，支持 * 通配）。 */
        private List<String> include = new ArrayList<>(List.of(
                "DNF.exe", "DNF_test.exe", "DNF.exe.manifest", "version.dll", "d3d8.dll", "d3dx9_43.dll",
                "msvcr71.dll", "dbghelp.dll", "BugTrap.dll", "plugins/*.dll"));

        public List<String> getInclude() { return include; }
        public void setInclude(List<String> include) { this.include = include; }

        /** 客户端补丁文件集目录（含 manifest.json）；镜像内为 /app/client-patch。 */
        private String dir = "./client-patch";
        /** 启动时把补丁文件集同步到游戏目录：overwrite=缺失或哈希不同就覆盖（默认）/ missing=只补缺失 / off=不同步。 */
        private String sync = "overwrite";

        public String getDir() { return dir; }
        public void setDir(String dir) { this.dir = dir; }
        public String getSync() { return sync; }
        public void setSync(String sync) { this.sync = sync; }
    }

    public String getPublicHost() { return publicHost; }
    public void setPublicHost(String publicHost) { this.publicHost = publicHost; }
    public String getBindHost() { return bindHost; }
    public void setBindHost(String bindHost) { this.bindHost = bindHost; }
    public String getPublicWebUrl() { return publicWebUrl; }
    public void setPublicWebUrl(String publicWebUrl) { this.publicWebUrl = publicWebUrl; }
    public String getServerName() { return serverName; }
    public void setServerName(String serverName) { this.serverName = serverName; }
    public String getConfigInit() { return configInit; }
    public void setConfigInit(String configInit) { this.configInit = configInit; }
    public Bridge getBridge() { return bridge; }
    public Channel getChannel() { return channel; }
    public Udp getUdp() { return udp; }
    public Relay getRelay() { return relay; }
    public Paths getPaths() { return paths; }
    public Script getScript() { return script; }
    public Auth getAuth() { return auth; }
    public Admin getAdmin() { return admin; }
    public Patch getPatch() { return patch; }
}
