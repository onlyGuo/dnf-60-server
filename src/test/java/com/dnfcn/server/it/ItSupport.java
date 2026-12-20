package com.dnfcn.server.it;

import com.dnfcn.server.auth.AuthService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 集成测试公共工具：超级管理员令牌 + REST 调用、模拟玩家进入频道。 */
final class ItSupport {

    static final JsonMapper JSON = JsonMapper.builder().build();

    final int webPort;
    final String token;
    final long adminId;
    final String adminName;
    final HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(5)).build();

    ItSupport(AuthService auth, int webPort) {
        this.webPort = webPort;
        this.adminName = "itadm_" + Long.toString(System.nanoTime() % 1000000000L, 36);
        this.adminId = auth.register(adminName, "secret123", AuthService.ROLE_ADMIN);
        this.token = auth.issueToken(auth.find(adminId)).value();
    }

    record Resp(int status, byte[] body, HttpResponse<byte[]> raw) {
        JsonNode json() {
            return JSON.readTree(body);
        }

        String text() { return new String(body, StandardCharsets.UTF_8); }
    }

    Resp call(String method, String path, Object body) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + path))
                .timeout(Duration.ofSeconds(120))
                .header("Authorization", "Bearer " + token);
        if (body != null) {
            b.header("Content-Type", "application/json");
            b.method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body), StandardCharsets.UTF_8));
        } else {
            b.method(method, HttpRequest.BodyPublishers.noBody());
        }
        HttpResponse<byte[]> r = http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
        return new Resp(r.statusCode(), r.body(), r);
    }

    JsonNode ok(String method, String path, Object body) throws Exception {
        Resp r = call(method, path, body);
        assertEquals(200, r.status(), method + " " + path + " → " + r.text());
        return r.json();
    }

    /** multipart 上传单个文件。 */
    Resp upload(String path, String field, String fileName, byte[] content, String... params) throws Exception {
        String boundary = "----it" + System.nanoTime();
        List<byte[]> parts = new ArrayList<>();
        for (int i = 0; i + 1 < params.length; i += 2) {
            parts.add(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + params[i] + "\"\r\n\r\n" + params[i + 1] + "\r\n").getBytes(StandardCharsets.UTF_8));
        }
        parts.add(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field + "\"; filename=\"" + fileName
                + "\"\r\nContent-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        parts.add(content);
        parts.add(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + webPort + path))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArrays(parts)).build();
        HttpResponse<byte[]> r = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
        return new Resp(r.statusCode(), r.body(), r);
    }

    /** 已进入游戏的模拟玩家。 */
    record Player(FakeClient c, long accountId, long charId) {}

    /** 注册账号 → 连接频道 → 登录 → 建角 → 选角，直到收到 0:252（进入城镇前的最后一帧）。 */
    static Player enter(AuthService auth, List<Long> accounts, int channelPort, String prefix) throws Exception {
        String user = prefix + Long.toString(System.nanoTime() % 1000000000L, 36);
        long acc = auth.register(user, "secret123", AuthService.ROLE_PLAYER);
        accounts.add(acc);
        FakeClient c = FakeClient.channel(channelPort);
        c.expect(0, 1);
        c.send(1, new FakeClient.Payload().lenStr(user, StandardCharsets.US_ASCII).lenStr("secret123", StandardCharsets.US_ASCII).build());
        assertEquals(1, c.expect(1, 1).reader().u8());
        c.send(5, new FakeClient.Payload().u8(1).lenStr("配置" + ThreadLocalRandom.current().nextInt(10000, 99999), FakeClient.GBK).build());
        assertEquals(1, c.expect(1, 5).reader().u8());
        c.expect(0, 2);
        c.send(4, new FakeClient.Payload().u8(0).build());
        FakeClient.Frame f = c.expect(1, 4);
        FakeClient.Reader r = f.reader();
        r.u8();
        long charId = r.u32();
        c.until(x -> x.cls() == 0 && x.id() == 252, new ArrayList<>(), 10_000);
        return new Player(c, acc, charId);
    }

    /** 等待连接被服务端关闭。 */
    static boolean waitClosed(FakeClient c, long ms) throws InterruptedException {
        long deadline = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < deadline) {
            try {
                c.next(Math.max(1, deadline - System.currentTimeMillis()));
            } catch (AssertionError e) {
                if (e.getMessage() != null && e.getMessage().contains("连接已断开")) return true;
                return false;
            }
        }
        return false;
    }
}
