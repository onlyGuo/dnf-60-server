package com.dnfcn.server.config;

import com.dnfcn.server.log.LogHub;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * 服务器信息配置与频道配置（持久化在 server_settings / server_channels，控制台可改，运行时生效）。
 * <ul>
 *   <li>启动时数据库为空（或 dnf.config-init=overwrite）则用 application.yml 的 dnf.public-host、dnf.public-web-url、
 *       dnf.server-name、dnf.channel.list 初始化。</li>
 *   <li>对外地址为域名（ddns）时每 60 秒解析一次 IPv4 并缓存；解析失败保留上次结果并告警。
 *       客户端需要 IP 的地方（网关频道列表 char ip[16]、登录器启动参数 host）一律使用解析后的 IP。</li>
 * </ul>
 * 本类只管配置与地址解析；频道端口的实际启停由 {@link com.dnfcn.server.net.NettyServers#syncChannel(int)} 完成。
 */
@Service
public class ServerConfigService {

    private static final Logger log = LoggerFactory.getLogger(ServerConfigService.class);

    public static final String MODE_FIXED = "fixed";
    public static final String MODE_DDNS = "ddns";
    public static final String MODE_INHERIT = "inherit";

    private static final Pattern IPV4 = Pattern.compile("^((25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)$");
    private static final Pattern HOSTNAME = Pattern.compile(
            "^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\\.?$");

    /** 服务器设置。 */
    public record Settings(String serverName, String hostMode, String hostValue, int webPort, String webUrl,
                           String updatedBy, long updatedAt) {}

    /** 一个频道的配置。 */
    public record ChannelConfig(int id, int port, String name, String type, int maxUsers, String hostMode, String hostValue,
                                boolean enabled, int sortOrder, String remark) {
        public boolean pvp() { return "pvp".equals(type); }
    }

    /** 一个域名的解析状态。 */
    public record Resolution(String host, String ip, long resolvedAt, String error, long errorAt) {}

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final DnfProperties props;
    private final Environment env;
    private final LogHub logs;
    private volatile Settings settings;
    private volatile List<ChannelConfig> channels = List.of();
    private final Map<String, Resolution> dns = new ConcurrentHashMap<>();
    private volatile Lookup lookup = InetAddress::getAllByName;

    /** 域名解析函数（默认 InetAddress.getAllByName，测试可替换）。 */
    @FunctionalInterface
    public interface Lookup {
        InetAddress[] lookup(String host) throws UnknownHostException;
    }

    /** 测试用：替换域名解析方式，传 null 恢复默认。 */
    public void setLookup(Lookup l) { this.lookup = l == null ? InetAddress::getAllByName : l; }

    public ServerConfigService(JdbcTemplate jdbc, TransactionTemplate tx, DnfProperties props, Environment env, LogHub logs) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.props = props;
        this.env = env;
        this.logs = logs;
    }

    // =====================================================================
    // 启动 / 加载
    // =====================================================================

    /** 读取数据库；没有设置或要求覆盖时用 application.yml 初始化。可重复调用（重新从数据库加载）。 */
    public synchronized void init() {
        boolean overwrite = "overwrite".equalsIgnoreCase(props.getConfigInit());
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM server_settings WHERE id = 1", Integer.class);
        boolean first = n == null || n == 0;
        if (overwrite || first) seedSettings();
        // 频道只在首次启动（还没有服务器设置）时导入；之后即使管理员删光频道也不会被重新导入
        if (overwrite || first) seedChannels();
        reload();
        Settings s = settings;
        log.info("服务器设置：{}，对外地址 {}={}（IP {}），对外 Web {}，频道 {} 个", s.serverName(), s.hostMode(), s.hostValue(),
                publicIp(), webUrl(), channels.size());
    }

    private void seedSettings() {
        String host = blankTo(props.getPublicHost(), "127.0.0.1").trim();
        String mode = IPV4.matcher(host).matches() ? MODE_FIXED : MODE_DDNS;
        String url = blankTo(props.getPublicWebUrl(), "").trim().replaceAll("/+$", "");
        int webPort = env.getProperty("server.port", Integer.class, 8080);
        if (webPort <= 0) webPort = 8080;
        String name = blankTo(props.getServerName(), "DNF 60 怀旧服");
        jdbc.update("""
                INSERT INTO server_settings (id, server_name, host_mode, host_value, web_port, web_url, updated_by) VALUES (1,?,?,?,?,?, 'system')
                ON DUPLICATE KEY UPDATE server_name=VALUES(server_name), host_mode=VALUES(host_mode), host_value=VALUES(host_value),
                web_port=VALUES(web_port), web_url=VALUES(web_url), updated_by='system'""", name, mode, host, webPort, url);
        log.info("服务器设置已按 application.yml 初始化：{}={}", mode, host);
    }

    private void seedChannels() {
        tx.executeWithoutResult(st -> {
            jdbc.update("DELETE FROM server_channels");
            int order = 0;
            for (DnfProperties.ChannelDef d : props.getChannel().getList()) {
                jdbc.update("""
                        INSERT INTO server_channels (id, port, name, type, max_users, host_mode, host_value, enabled, sort_order, remark)
                        VALUES (?,?,?,?,?, 'inherit', '', 1, ?, '从 application.yml 导入')""",
                        d.getId(), d.getPort(), blankTo(d.getName(), "频道 " + d.getId()), normType(d.getType()), d.getMaxUsers(), order++);
            }
        });
        log.info("频道表已按 dnf.channel.list 导入 {} 个频道", props.getChannel().getList().size());
    }

    /** 从数据库重新加载到内存。 */
    public synchronized void reload() {
        Map<String, Object> r = jdbc.queryForMap("SELECT * FROM server_settings WHERE id = 1");
        settings = new Settings((String) r.get("server_name"), (String) r.get("host_mode"), (String) r.get("host_value"),
                ((Number) r.get("web_port")).intValue(), blankTo((String) r.get("web_url"), ""), (String) r.get("updated_by"), millis(r.get("updated_at")));
        List<ChannelConfig> l = new ArrayList<>();
        for (Map<String, Object> c : jdbc.queryForList("SELECT * FROM server_channels")) {
            l.add(new ChannelConfig(((Number) c.get("id")).intValue(), ((Number) c.get("port")).intValue(), (String) c.get("name"),
                    (String) c.get("type"), ((Number) c.get("max_users")).intValue(), (String) c.get("host_mode"),
                    blankTo((String) c.get("host_value"), ""), ((Number) c.get("enabled")).intValue() != 0,
                    ((Number) c.get("sort_order")).intValue(), blankTo((String) c.get("remark"), "")));
        }
        l.sort(Comparator.comparingInt(ChannelConfig::sortOrder).thenComparingInt(ChannelConfig::id));
        channels = List.copyOf(l);
    }

    private static long millis(Object ts) {
        if (ts instanceof Timestamp t) return t.getTime();
        if (ts instanceof java.time.LocalDateTime ldt) return ldt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli();
        return 0;
    }

    // =====================================================================
    // 查询
    // =====================================================================

    public Settings settings() {
        Settings s = settings;
        if (s == null) throw new IllegalStateException("服务器设置尚未加载");
        return s;
    }

    public boolean isLoaded() { return settings != null; }

    /** 全部频道配置（按排序、频道号）。 */
    public List<ChannelConfig> channels() { return channels; }

    public ChannelConfig channel(int id) {
        for (ChannelConfig c : channels) if (c.id() == id) return c;
        return null;
    }

    public String serverName() { return settings().serverName(); }

    /** 服务器对外 IPv4（ddns 时为解析结果，从未解析成功时为空串）。 */
    public String publicIp() {
        Settings s = settings();
        return resolveFor(s.hostMode(), s.hostValue());
    }

    /** 频道最终对外 IP：频道覆盖优先，否则继承服务器。 */
    public String channelHost(ChannelConfig c) {
        if (c == null || c.hostMode() == null || MODE_INHERIT.equals(c.hostMode()) || c.hostValue().isBlank()) return publicIp();
        return resolveFor(c.hostMode(), c.hostValue());
    }

    /** 对外 Web 地址（无尾斜杠）：配置值，留空时 = http://对外地址:Web端口（端口 80 省略）。 */
    public String webUrl() {
        Settings s = settings();
        if (s.webUrl() != null && !s.webUrl().isBlank()) return s.webUrl().trim().replaceAll("/+$", "");
        String host = s.hostValue().trim().replaceAll("\\.$", "");
        return "http://" + host + (s.webPort() == 80 ? "" : ":" + s.webPort());
    }

    /** 登录器/启动参数使用的网关端口：有 7001 用 7001，否则第一个。 */
    public int bridgePort() {
        List<Integer> ports = props.getBridge().getPorts();
        if (ports.isEmpty()) return 7001;
        return ports.contains(7001) ? 7001 : ports.get(0);
    }

    /** 域名解析状态（只含 ddns 用到的域名）。 */
    public Map<String, Resolution> resolutions() {
        Map<String, Resolution> m = new LinkedHashMap<>();
        for (String h : ddnsHosts()) {
            Resolution r = dns.get(key(h));
            if (r != null) m.put(h, r);
        }
        return m;
    }

    public Resolution resolution(String host) { return host == null ? null : dns.get(key(host)); }

    // =====================================================================
    // DDNS 解析
    // =====================================================================

    private String resolveFor(String mode, String value) {
        if (value == null) return "";
        String v = value.trim();
        if (!MODE_DDNS.equals(mode) || IPV4.matcher(v).matches()) return v;
        Resolution r = dns.get(key(v));
        if (r == null) r = resolve(v);
        return r.ip() == null ? "" : r.ip();
    }

    /** 立即解析一个域名（失败时保留上次成功的 IP 并告警）。 */
    public Resolution resolve(String host) {
        String h = host.trim();
        String k = key(h);
        Resolution prev = dns.get(k);
        try {
            String ip = null;
            for (InetAddress a : lookup.lookup(h.replaceAll("\\.$", ""))) {
                if (a instanceof Inet4Address) {
                    ip = a.getHostAddress();
                    break;
                }
            }
            if (ip == null) throw new UnknownHostException("没有 IPv4 地址（A 记录）");
            if (prev != null && prev.ip() != null && !prev.ip().equals(ip)) {
                logs.info("system", null, "DDNS " + h + " 的地址变化：" + prev.ip() + " → " + ip);
            }
            Resolution r = new Resolution(h, ip, System.currentTimeMillis(), null, 0);
            dns.put(k, r);
            return r;
        } catch (Exception e) {
            String msg = e.getMessage() == null ? e.toString() : e.getMessage();
            Resolution r = new Resolution(h, prev == null ? null : prev.ip(), prev == null ? 0 : prev.resolvedAt(), "解析失败：" + msg, System.currentTimeMillis());
            dns.put(k, r);
            // 持续失败只在第一次（或原因变化时）告警，避免每 60 秒刷屏
            if (prev == null || prev.error() == null || !prev.error().equals(r.error())) {
                logs.warn("system", null, "DDNS 域名 " + h + " 解析失败（" + msg + "）"
                        + (r.ip() == null ? "，尚无可用 IP，客户端将无法连接" : "，继续使用上次结果 " + r.ip()));
            }
            return r;
        }
    }

    /** 立即解析服务器与各频道用到的全部域名，返回服务器对外 IP。 */
    public String resolveAll() {
        for (String h : ddnsHosts()) resolve(h);
        return publicIp();
    }

    /** 定时刷新 DDNS（默认 60 秒，可用 dnf.ddns-refresh-ms 调整）。 */
    @Scheduled(fixedDelayString = "${dnf.ddns-refresh-ms:60000}", initialDelayString = "${dnf.ddns-refresh-ms:60000}")
    public void refreshDns() {
        if (settings == null) return;
        for (String h : ddnsHosts()) resolve(h);
    }

    private Set<String> ddnsHosts() {
        Set<String> s = new LinkedHashSet<>();
        Settings st = settings;
        if (st != null && MODE_DDNS.equals(st.hostMode()) && !IPV4.matcher(st.hostValue()).matches()) s.add(st.hostValue().trim());
        for (ChannelConfig c : channels) {
            if (MODE_DDNS.equals(c.hostMode()) && !c.hostValue().isBlank() && !IPV4.matcher(c.hostValue()).matches()) s.add(c.hostValue().trim());
        }
        return s;
    }

    private static String key(String host) { return host.trim().toLowerCase(Locale.ROOT).replaceAll("\\.$", ""); }

    // =====================================================================
    // 修改
    // =====================================================================

    /** 保存服务器设置（校验后写库并立即生效；新域名立即解析一次）。 */
    public synchronized Settings updateSettings(String serverName, String hostMode, String hostValue, Integer webPort, String webUrl, String operator) {
        Settings old = settings();
        String name = serverName == null ? old.serverName() : serverName.trim();
        String mode = hostMode == null ? old.hostMode() : hostMode.trim().toLowerCase(Locale.ROOT);
        String value = hostValue == null ? old.hostValue() : hostValue.trim();
        int port = webPort == null ? old.webPort() : webPort;
        String url = webUrl == null ? old.webUrl() : webUrl.trim().replaceAll("/+$", "");
        if (name.isEmpty() || name.length() > 64) throw new IllegalArgumentException("服务器名称不能为空且不超过 64 个字符");
        validateHost(mode, value, false, "对外地址");
        if (port < 1 || port > 65535) throw new IllegalArgumentException("Web 端口必须在 1~65535 之间");
        if (!url.isEmpty() && !url.matches("(?i)^https?://[^\\s/]+(/[^\\s]*)?$")) {
            throw new IllegalArgumentException("对外 Web 地址必须以 http:// 或 https:// 开头，例如 http://dnf.example.com:8080");
        }
        if (url.length() > 255) throw new IllegalArgumentException("对外 Web 地址过长");
        jdbc.update("UPDATE server_settings SET server_name=?, host_mode=?, host_value=?, web_port=?, web_url=?, updated_by=? WHERE id = 1",
                name, mode, value, port, url, operator);
        reload();
        if (MODE_DDNS.equals(mode) && !IPV4.matcher(value).matches()) resolve(value);
        return settings;
    }

    /** 新建频道。 */
    public synchronized ChannelConfig createChannel(ChannelConfig c) {
        ChannelConfig v = validateChannel(c, null);
        if (channel(v.id()) != null) throw new IllegalArgumentException("频道号 " + v.id() + " 已存在");
        jdbc.update("""
                INSERT INTO server_channels (id, port, name, type, max_users, host_mode, host_value, enabled, sort_order, remark)
                VALUES (?,?,?,?,?,?,?,?,?,?)""",
                v.id(), v.port(), v.name(), v.type(), v.maxUsers(), v.hostMode(), v.hostValue(), v.enabled() ? 1 : 0, v.sortOrder(), v.remark());
        reload();
        resolveIfDdns(v);
        return channel(v.id());
    }

    /** 修改频道（频道号不可改）。 */
    public synchronized ChannelConfig updateChannel(int id, ChannelConfig c) {
        ChannelConfig old = channel(id);
        if (old == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        ChannelConfig v = validateChannel(new ChannelConfig(id, c.port(), c.name(), c.type(), c.maxUsers(), c.hostMode(), c.hostValue(),
                c.enabled(), c.sortOrder(), c.remark()), old);
        jdbc.update("""
                UPDATE server_channels SET port=?, name=?, type=?, max_users=?, host_mode=?, host_value=?, enabled=?, sort_order=?, remark=?
                WHERE id = ?""",
                v.port(), v.name(), v.type(), v.maxUsers(), v.hostMode(), v.hostValue(), v.enabled() ? 1 : 0, v.sortOrder(), v.remark(), id);
        reload();
        resolveIfDdns(v);
        return channel(id);
    }

    public synchronized void deleteChannel(int id) {
        if (channel(id) == null) throw new IllegalArgumentException("频道 " + id + " 不存在");
        jdbc.update("DELETE FROM server_channels WHERE id = ?", id);
        reload();
    }

    private void resolveIfDdns(ChannelConfig v) {
        if (MODE_DDNS.equals(v.hostMode()) && !IPV4.matcher(v.hostValue()).matches()) resolve(v.hostValue());
    }

    /** 校验并规范化频道配置；old 为修改前的配置（新建时为 null，此时缺省字段取默认值）。 */
    private ChannelConfig validateChannel(ChannelConfig c, ChannelConfig old) {
        int id = c.id();
        if (id < 1 || id > 255) throw new IllegalArgumentException("频道号必须在 1~255 之间（客户端以 u8 传输）");
        int port = c.port() == 0 && old != null ? old.port() : c.port();
        if (port < 1 || port > 65535) throw new IllegalArgumentException("端口必须在 1~65535 之间");
        if (props.getBridge().getPorts().contains(port)) throw new IllegalArgumentException("端口 " + port + " 已被网关使用");
        int web = env.getProperty("server.port", Integer.class, 8080);
        if (web > 0 && web == port) throw new IllegalArgumentException("端口 " + port + " 已被 Web 服务使用");
        for (ChannelConfig o : channels) {
            if (o.id() != id && o.port() == port) throw new IllegalArgumentException("端口 " + port + " 已被频道 " + o.id() + "（" + o.name() + "）使用");
        }
        String name = c.name() == null ? (old == null ? "频道 " + id : old.name()) : c.name().trim();
        if (name.isEmpty() || name.length() > 32) throw new IllegalArgumentException("频道名称不能为空且不超过 32 个字符");
        String type = c.type() == null ? (old == null ? "normal" : old.type()) : c.type().trim().toLowerCase(Locale.ROOT);
        if (!type.equals("normal") && !type.equals("pvp")) throw new IllegalArgumentException("频道类型只能是 normal（普通）或 pvp（决斗）");
        int max = c.maxUsers() <= 0 ? (old == null ? 1000 : old.maxUsers()) : c.maxUsers();
        if (max > 100000) throw new IllegalArgumentException("最大人数不能超过 100000");
        String mode = c.hostMode() == null ? (old == null ? MODE_INHERIT : old.hostMode()) : c.hostMode().trim().toLowerCase(Locale.ROOT);
        String value = c.hostValue() == null ? (old == null ? "" : old.hostValue()) : c.hostValue().trim();
        if (MODE_INHERIT.equals(mode)) value = "";
        else validateHost(mode, value, true, "频道地址覆盖");
        String remark = c.remark() == null ? (old == null ? "" : old.remark()) : c.remark().trim();
        if (remark.length() > 255) throw new IllegalArgumentException("备注不能超过 255 个字符");
        return new ChannelConfig(id, port, name, type, max, mode, value, c.enabled(), c.sortOrder(), remark);
    }

    private static void validateHost(String mode, String value, boolean allowInherit, String what) {
        if (MODE_FIXED.equals(mode)) {
            if (!IPV4.matcher(value).matches()) throw new IllegalArgumentException(what + "为固定 IP 模式时必须是 IPv4 地址，例如 192.168.1.10");
        } else if (MODE_DDNS.equals(mode)) {
            if (value.length() > 253 || !HOSTNAME.matcher(value).matches()) throw new IllegalArgumentException(what + "为域名模式时必须是合法域名，例如 dnf.example.com");
        } else {
            throw new IllegalArgumentException(what + "模式只能是 fixed（固定 IP）或 ddns（域名）" + (allowInherit ? "或 inherit（继承服务器）" : ""));
        }
    }

    private static String normType(String t) {
        return "pvp".equalsIgnoreCase(t) ? "pvp" : "normal";
    }

    private static String blankTo(String s, String def) {
        return s == null || s.isBlank() ? def : s;
    }

    /** 是否为 IPv4 字面量。 */
    public static boolean isIpv4(String s) { return s != null && IPV4.matcher(s.trim()).matches(); }
}
