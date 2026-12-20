package com.dnfcn.server.log;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 运行日志中心：协议收发、脚本输出、脚本错误都汇总到这里，供 Web 控制台实时查看（SSE）。
 * 只在内存保留最近 {@value #CAPACITY} 条，同时写入 slf4j。
 */
@Component
public class LogHub {

    private static final Logger log = LoggerFactory.getLogger("game");
    private static final int CAPACITY = 5000;

    /**
     * @param category packet / script / system / gm
     * @param level    DEBUG / INFO / WARN / ERROR
     * @param session  会话描述（可空）
     */
    public record Entry(long seq, long time, String level, String category, String session, String message) {}

    private final ArrayDeque<Entry> ring = new ArrayDeque<>(CAPACITY);
    private final AtomicLong seq = new AtomicLong();
    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    public void info(String category, String session, String message) { publish("INFO", category, session, message); }
    public void warn(String category, String session, String message) { publish("WARN", category, session, message); }
    public void error(String category, String session, String message) { publish("ERROR", category, session, message); }
    public void debug(String category, String session, String message) { publish("DEBUG", category, session, message); }

    public void publish(String level, String category, String session, String message) {
        Entry e = new Entry(seq.incrementAndGet(), System.currentTimeMillis(), level, category, session, message);
        synchronized (ring) {
            if (ring.size() >= CAPACITY) ring.pollFirst();
            ring.addLast(e);
        }
        String line = session == null ? "[" + category + "] " + message : "[" + category + "][" + session + "] " + message;
        switch (level) {
            case "ERROR" -> log.error(line);
            case "WARN" -> log.warn(line);
            case "DEBUG" -> log.debug(line);
            default -> {
                if (!"packet".equals(category)) log.info(line); else log.debug(line);
            }
        }
        for (SseEmitter em : emitters) {
            try {
                em.send(SseEmitter.event().name("log").data(e));
            } catch (IOException | IllegalStateException ex) {
                emitters.remove(em);
            }
        }
    }

    /** 读取 seq 之后的日志（afterSeq=0 取全部）。 */
    public List<Entry> since(long afterSeq, int limit) {
        List<Entry> out = new ArrayList<>();
        synchronized (ring) {
            for (Entry e : ring) if (e.seq() > afterSeq) out.add(e);
        }
        if (out.size() > limit) return new ArrayList<>(out.subList(out.size() - limit, out.size()));
        return out;
    }

    public SseEmitter subscribe() {
        SseEmitter em = new SseEmitter(0L);
        emitters.add(em);
        em.onCompletion(() -> emitters.remove(em));
        em.onTimeout(() -> emitters.remove(em));
        em.onError(t -> emitters.remove(em));
        // 立即发送一条握手事件，让浏览器 EventSource 马上收到响应头并进入「已连接」状态
        try {
            em.send(SseEmitter.event().name("hello").data(Map.of("seq", seq.get(), "time", System.currentTimeMillis())));
        } catch (IOException | IllegalStateException e) {
            emitters.remove(em);
        }
        return em;
    }

    public void clear() {
        synchronized (ring) {
            ring.clear();
        }
    }
}
