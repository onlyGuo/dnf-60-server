package com.dnfcn.server.game;

import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 业务线程（单线程）。一个会话的全部协议处理、定时器回调都固定在同一条线程，
 * 因此同一会话内无需加锁，且每条线程拥有独立的 JS 上下文。
 */
public final class Lane {

    private final int index;
    private final ScheduledExecutorService exec;
    private final AtomicInteger sessions = new AtomicInteger();
    private volatile Thread thread;

    public Lane(int index) {
        this.index = index;
        this.exec = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "lane-" + index);
            t.setDaemon(true);
            thread = t;
            return t;
        });
    }

    public int index() { return index; }
    public AtomicInteger sessions() { return sessions; }
    public boolean inLane() { return Thread.currentThread() == thread; }

    public void execute(Runnable r) { exec.execute(r); }

    public <T> CompletableFuture<T> submit(Callable<T> c) {
        CompletableFuture<T> f = new CompletableFuture<>();
        exec.execute(() -> {
            try {
                f.complete(c.call());
            } catch (Throwable t) {
                f.completeExceptionally(t);
            }
        });
        return f;
    }

    public ScheduledFuture<?> schedule(Runnable r, long delayMs) {
        return exec.schedule(r, delayMs, TimeUnit.MILLISECONDS);
    }

    public ScheduledFuture<?> scheduleRepeat(Runnable r, long delayMs, long periodMs) {
        return exec.scheduleAtFixedRate(r, delayMs, periodMs, TimeUnit.MILLISECONDS);
    }

    public void shutdown() {
        exec.shutdown();
        try {
            exec.awaitTermination(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
