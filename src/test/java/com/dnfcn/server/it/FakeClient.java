package com.dnfcn.server.it;

import com.dnfcn.server.net.GameCrypto;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

/**
 * 模拟 DNF_test.exe 的 TCP 客户端。
 * <ul>
 *   <li>网关：11 字节头 [u8 0][u8 id][u32 total][u32 0][u8 1] + 明文体（上下行相同）。</li>
 *   <li>频道上行：13 字节头 [u8 cls][u16 id][u32 total][u32 crc][u16 seq] + AES-128-ECB（key "0214799992158780"）密文，
 *       crc = GameCrypto.checksum([seq:2] + 补零后的明文)（C# GameCrypto.BuildPacket）。</li>
 *   <li>频道下行：7 字节头 [u8 cls][u16 id][u32 total] + 混淆体；体以 78 9C 开头时为 zlib(混淆体)（C# SendCharacList）。</li>
 * </ul>
 * 读线程把收到的包放进队列，测试按顺序取出断言。
 */
public final class FakeClient implements Closeable {

    public static final Charset GBK = Charset.forName("GBK");
    private static final byte[] KEY = "0214799992158780".getBytes(StandardCharsets.US_ASCII);

    /** 收到的一帧（body 已解混淆/解压；cls=0 帧尾部含服务端补的 4 字节 0）。 */
    public record Frame(int cls, int id, byte[] body, boolean zlib) {
        public Reader reader() { return new Reader(body); }
        @Override public String toString() { return cls + ":" + id + "(" + body.length + (zlib ? ",z" : "") + ")"; }
    }

    private final Socket socket;
    private final OutputStream out;
    private final boolean bridge;
    private final LinkedBlockingQueue<Object> queue = new LinkedBlockingQueue<>();
    private final Thread readerThread;
    private int seq = 1;

    private FakeClient(String host, int port, boolean bridge) throws IOException {
        this.socket = new Socket();
        socket.connect(new InetSocketAddress(host, port), 5000);
        socket.setTcpNoDelay(true);
        this.out = socket.getOutputStream();
        this.bridge = bridge;
        this.readerThread = Thread.ofVirtual().name("fake-client-" + port).start(this::readLoop);
    }

    public static FakeClient bridge(int port) throws IOException { return new FakeClient("127.0.0.1", port, true); }

    public static FakeClient channel(int port) throws IOException { return new FakeClient("127.0.0.1", port, false); }

    private void readLoop() {
        try {
            DataInputStream in = new DataInputStream(socket.getInputStream());
            while (!socket.isClosed()) {
                if (bridge) {
                    byte[] head = new byte[11];
                    in.readFully(head);
                    int id = head[1] & 0xFF;
                    int total = ByteBuffer.wrap(head, 2, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                    byte[] body = new byte[total - 11];
                    in.readFully(body);
                    queue.add(new Frame(0, id, body, false));
                } else {
                    byte[] head = new byte[7];
                    in.readFully(head);
                    int cls = head[0] & 0xFF;
                    int id = (head[1] & 0xFF) | (head[2] & 0xFF) << 8;
                    int total = ByteBuffer.wrap(head, 3, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                    byte[] body = new byte[total - 7];
                    in.readFully(body);
                    boolean z = body.length >= 2 && (body[0] & 0xFF) == 0x78 && (body[1] & 0xFF) == 0x9C;
                    if (z) body = GameCrypto.zlibDecompress(body);
                    GameCrypto.deobfuscate(body, 0, body.length);
                    queue.add(new Frame(cls, id, body, z));
                }
            }
        } catch (IOException e) {
            queue.add("EOF");
        }
    }

    // ---------------- 发送 ----------------

    /** 网关帧。 */
    public void sendBridge(int id, byte[] body) throws IOException {
        byte[] b = body == null ? new byte[0] : body;
        ByteBuffer bb = ByteBuffer.allocate(11 + b.length).order(ByteOrder.LITTLE_ENDIAN);
        bb.put((byte) 0).put((byte) id).putInt(11 + b.length).putInt(0).put((byte) 1).put(b);
        write(bb.array());
    }

    /** 频道上行（cls=1）。 */
    public void send(int id, byte[] payload) throws IOException {
        byte[] plain = GameCrypto.pad16(payload == null ? new byte[0] : payload);
        byte[] tail = new byte[2 + plain.length];
        tail[0] = (byte) seq;
        tail[1] = (byte) (seq >> 8);
        System.arraycopy(plain, 0, tail, 2, plain.length);
        int crc = GameCrypto.checksum(tail, 0, tail.length);
        byte[] enc = GameCrypto.aesEncrypt(plain, KEY);
        ByteBuffer bb = ByteBuffer.allocate(13 + enc.length).order(ByteOrder.LITTLE_ENDIAN);
        bb.put((byte) 1).putShort((short) id).putInt(13 + enc.length).putInt(crc).putShort((short) seq).put(enc);
        seq++;
        write(bb.array());
    }

    private synchronized void write(byte[] data) throws IOException {
        // 模拟客户端分两次 send（先头后体），验证服务端按长度拼包
        int split = bridge ? 11 : 13;
        out.write(data, 0, Math.min(split, data.length));
        out.flush();
        if (data.length > split) {
            out.write(data, split, data.length - split);
            out.flush();
        }
    }

    // ---------------- 接收 ----------------

    /** 取下一帧（超时抛错）。 */
    public Frame next(long timeoutMs) throws InterruptedException {
        Object o = queue.poll(timeoutMs, TimeUnit.MILLISECONDS);
        if (o == null) throw new AssertionError("等待回包超时（" + timeoutMs + "ms）");
        if (o instanceof String) throw new AssertionError("连接已断开");
        return (Frame) o;
    }

    /** 取下一帧并断言协议号。 */
    public Frame expect(int cls, int id) throws InterruptedException {
        Frame f = next(10_000);
        if (f.cls() != cls || f.id() != id) throw new AssertionError("期望 " + cls + ":" + id + "，实际 " + f);
        return f;
    }

    /** 丢弃帧直到满足条件（返回该帧），被丢弃的帧记入 skipped。 */
    public Frame until(Predicate<Frame> p, List<Frame> skipped, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (true) {
            long left = deadline - System.currentTimeMillis();
            if (left <= 0) throw new AssertionError("等待指定回包超时，已收到 " + skipped);
            Frame f = next(left);
            if (p.test(f)) return f;
            if (skipped != null) skipped.add(f);
        }
    }

    /** 等待 ms 毫秒内收到的全部帧。 */
    public List<Frame> drain(long ms) throws InterruptedException {
        List<Frame> l = new ArrayList<>();
        long deadline = System.currentTimeMillis() + ms;
        while (true) {
            long left = deadline - System.currentTimeMillis();
            if (left <= 0) return l;
            Object o = queue.poll(left, TimeUnit.MILLISECONDS);
            if (o == null) return l;
            if (o instanceof Frame f) l.add(f);
        }
    }

    public boolean isClosed() { return socket.isClosed(); }

    @Override
    public void close() throws IOException {
        socket.close();
        readerThread.interrupt();
    }

    // ---------------- 小工具 ----------------

    /** 小端载荷构造器。 */
    public static final class Payload {
        private final ByteArrayOutputStream bos = new ByteArrayOutputStream();
        public Payload u8(int v) { bos.write(v); return this; }
        public Payload u16(int v) { bos.write(v); bos.write(v >> 8); return this; }
        public Payload u32(long v) { for (int i = 0; i < 4; i++) bos.write((int) (v >> (8 * i))); return this; }
        public Payload bytes(byte[] b) { bos.writeBytes(b); return this; }
        public Payload lenStr(String s, Charset cs) { byte[] b = s.getBytes(cs); u32(b.length); return bytes(b); }
        public byte[] build() { return bos.toByteArray(); }
    }

    /** 小端读取器。 */
    public static final class Reader {
        private final ByteBuffer bb;
        public Reader(byte[] b) { bb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN); }
        public int u8() { return bb.get() & 0xFF; }
        public int u16() { return bb.getShort() & 0xFFFF; }
        public long u32() { return bb.getInt() & 0xFFFFFFFFL; }
        public int i16() { return bb.getShort(); }
        public byte[] bytes(int n) { byte[] b = new byte[n]; bb.get(b); return b; }
        public String lenStr(Charset cs) { int n = (int) u32(); return new String(bytes(n), cs); }
        public String fixedStr(int n) {
            byte[] b = bytes(n);
            int len = 0;
            while (len < b.length && b[len] != 0) len++;
            return new String(b, 0, len, StandardCharsets.US_ASCII);
        }
        public Reader skip(int n) { bb.position(bb.position() + n); return this; }
        public int remaining() { return bb.remaining(); }
        public int position() { return bb.position(); }
    }
}
