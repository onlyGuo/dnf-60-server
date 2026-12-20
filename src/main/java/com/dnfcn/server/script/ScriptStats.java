package com.dnfcn.server.script;

import java.util.concurrent.atomic.AtomicLong;

/** 单个脚本的运行统计（控制台展示）。 */
public final class ScriptStats {
    public final AtomicLong calls = new AtomicLong();
    public final AtomicLong errors = new AtomicLong();
    public final AtomicLong totalNanos = new AtomicLong();
    public volatile long lastCallAt;
    public volatile long lastErrorAt;
    public volatile String lastError;

    public void record(long nanos) {
        calls.incrementAndGet();
        totalNanos.addAndGet(nanos);
        lastCallAt = System.currentTimeMillis();
    }

    public void error(String msg) {
        errors.incrementAndGet();
        lastError = msg;
        lastErrorAt = System.currentTimeMillis();
    }

    public double avgMicros() {
        long c = calls.get();
        return c == 0 ? 0 : totalNanos.get() / 1000.0 / c;
    }
}
