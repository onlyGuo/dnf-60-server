package com.dnfcn.server.game;

import com.dnfcn.server.config.DnfProperties;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 在线会话注册表 + 业务线程池。
 */
@Component
public class SessionManager {

    private final Lane[] lanes;
    private final Map<Long, GameSession> sessions = new ConcurrentHashMap<>();

    public SessionManager(DnfProperties props) {
        int n = Math.max(1, props.getChannel().getWorkerLanes());
        lanes = new Lane[n];
        for (int i = 0; i < n; i++) lanes[i] = new Lane(i);
    }

    /** 选一条当前会话最少的业务线程。 */
    public Lane pickLane() {
        Lane best = lanes[0];
        for (Lane l : lanes) if (l.sessions().get() < best.sessions().get()) best = l;
        return best;
    }

    public Lane lane(int i) { return lanes[Math.floorMod(i, lanes.length)]; }
    public Lane[] lanes() { return lanes; }

    public void register(GameSession s) {
        sessions.put(s.id(), s);
        s.lane().sessions().incrementAndGet();
    }

    public void unregister(GameSession s) {
        if (sessions.remove(s.id()) != null) s.lane().sessions().decrementAndGet();
    }

    public GameSession get(long id) { return sessions.get(id); }

    public List<GameSession> all() {
        List<GameSession> l = new ArrayList<>(sessions.values());
        l.sort(Comparator.comparingLong(GameSession::id));
        return l;
    }

    /** 已选择角色的频道会话。 */
    public List<GameSession> playing() {
        List<GameSession> l = new ArrayList<>();
        for (GameSession s : sessions.values()) if (s.character() != null && !s.isClosed()) l.add(s);
        l.sort(Comparator.comparingLong(GameSession::id));
        return l;
    }

    public GameSession byCharacter(long characterId) {
        for (GameSession s : sessions.values()) {
            if (s.character() != null && s.character().id() == characterId && !s.isClosed()) return s;
        }
        return null;
    }

    /** 某账号在频道上的会话（不含网关）。 */
    public List<GameSession> byAccount(long accountId) {
        List<GameSession> l = new ArrayList<>();
        for (GameSession s : sessions.values()) {
            if (s.account() != null && s.account().id() == accountId && !s.isClosed() && "CHANNEL".equals(s.scope())) l.add(s);
        }
        return l;
    }

    public int count() { return sessions.size(); }

    @PreDestroy
    public void shutdown() {
        for (Lane l : lanes) l.shutdown();
    }
}
