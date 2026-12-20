package com.dnfcn.server.script.api;

import com.dnfcn.server.auth.AuthService;
import com.dnfcn.server.data.AccountData;
import com.dnfcn.server.data.CharacterData;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.script.ScriptRuntime;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Value;

/**
 * 脚本中的会话对象 {@code s}（协议处理函数第一个参数）。只在会话所属线程中使用。
 */
public final class JsSession extends ApiObject {

    private final GameSession s;
    private final ScriptRuntime rt;

    public JsSession(GameSession session, ScriptRuntime runtime) {
        this.s = session;
        this.rt = runtime;

        prop("id", s::id);
        prop("scope", s::scope);
        prop("port", s::port);
        prop("channelId", () -> s.channelDef() == null ? 0 : s.channelDef().getId());
        prop("channelName", () -> s.channelDef() == null ? "" : s.channelDef().getName());
        prop("remoteIp", s::remoteIp);
        prop("connectedAt", s::connectedAt);
        prop("account", s::account);
        prop("accountId", () -> s.account() == null ? 0 : s.account().id());
        prop("ch", s::character);
        prop("isGm", () -> s.account() != null && s.account().isGm());
        prop("closed", s::isClosed);
        prop("data", () -> {
            Value v = s.jsState();
            if (v == null) {
                v = Context.getCurrent().eval("js", "({})");
                s.jsState(v);
            }
            return v;
        }, v -> s.jsState(v));

        // ---- 发送 ----
        fn("send", a -> { s.send((int) num(a, 0), (int) num(a, 1), bytes(a, 2)); return null; });
        fn("notify", a -> { s.send(0, (int) num(a, 0), bytes(a, 1)); return null; });
        fn("reply", a -> { s.send(1, (int) num(a, 0), bytes(a, 1)); return null; });
        fn("raw", a -> { s.sendRaw(bytes(a, 0)); return null; });
        fn("close", a -> { s.close(str(a, 0, "script")); return null; });

        // ---- 账号 / 角色 ----
        fn("login", a -> {
            long accountId = num(a, 0);
            boolean kickOthers = bool(a, 1, true);
            return rt.bindAccount(s, accountId, kickOthers);
        });
        fn("verifyLogin", a -> {
            AuthService.Account acc = rt.services().auth().verifyGameLogin(str(a, 0), str(a, 1, ""), s.remoteIp());
            return acc.id();
        });
        fn("selectCharacter", a -> rt.selectCharacter(s, num(a, 0)));
        fn("unselectCharacter", a -> { rt.unselectCharacter(s); return null; });
        fn("flush", a -> { rt.flush(s); return null; });

        // ---- 定时器（回调在本会话线程执行，结束后自动落库） ----
        fn("setTimeout", a -> rt.sessionTimer(s, arg(a, 0), num(a, 1, 0), 0));
        fn("setInterval", a -> rt.sessionTimer(s, arg(a, 0), num(a, 1, 1000), Math.max(50, num(a, 1, 1000))));
        fn("clearTimer", a -> { s.removeTimer((int) num(a, 0, 0)); return null; });
        fn("clearTimers", a -> { s.clearTimers(); return null; });

        // ---- 其他 ----
        fn("toString", a -> s.label());
    }

    public GameSession session() { return s; }

    /** 便于 Java 侧取当前账号 / 角色。 */
    public AccountData account() { return s.account(); }
    public CharacterData character() { return s.character(); }
}
