package com.dnfcn.server.mcp;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * MCP 会话（Mcp-Session-Id）：initialize 时创建并绑定令牌，之后每个请求都要带上。
 * 只在内存中保存，服务端重启后客户端收到 404 会自动重新 initialize。空闲 24 小时过期，最多保留 2000 个。
 */
@Component
public class McpSessions {

    private static final long IDLE_TTL_MS = 24 * 3600_000L;
    private static final int MAX_SESSIONS = 2000;

    private final SecureRandom random = new SecureRandom();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();

    public static final class Session {
        final String id;
        final long tokenId;
        final String protocolVersion;
        final String clientName;
        final long createdAt = System.currentTimeMillis();
        volatile long lastSeen = createdAt;
        volatile boolean initialized;

        Session(String id, long tokenId, String protocolVersion, String clientName) {
            this.id = id;
            this.tokenId = tokenId;
            this.protocolVersion = protocolVersion;
            this.clientName = clientName;
        }

        public String id() { return id; }
        public long tokenId() { return tokenId; }
        public String protocolVersion() { return protocolVersion; }
        public String clientName() { return clientName; }
        public boolean initialized() { return initialized; }
    }

    public Session create(long tokenId, String protocolVersion, String clientName) {
        evict();
        byte[] b = new byte[16];
        random.nextBytes(b);
        Session s = new Session(HexFormat.of().formatHex(b), tokenId, protocolVersion, clientName);
        sessions.put(s.id, s);
        return s;
    }

    /** 取会话并刷新活跃时间；不存在或已过期返回 null。 */
    public Session get(String id) {
        if (id == null) return null;
        Session s = sessions.get(id.trim());
        if (s == null) return null;
        long now = System.currentTimeMillis();
        if (now - s.lastSeen > IDLE_TTL_MS) {
            sessions.remove(s.id);
            return null;
        }
        s.lastSeen = now;
        return s;
    }

    public void markInitialized(Session s) { s.initialized = true; }

    public boolean remove(String id) {
        return id != null && sessions.remove(id.trim()) != null;
    }

    public int count() { return sessions.size(); }

    private void evict() {
        long now = System.currentTimeMillis();
        sessions.values().removeIf(s -> now - s.lastSeen > IDLE_TTL_MS);
        while (sessions.size() >= MAX_SESSIONS) {
            sessions.values().stream().min(Comparator.comparingLong(s -> s.lastSeen)).ifPresent(s -> sessions.remove(s.id));
        }
    }
}
