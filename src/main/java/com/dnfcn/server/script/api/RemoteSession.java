package com.dnfcn.server.script.api;

import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.script.ScriptRuntime;

/**
 * 其他会话的受限视图（{@code server.sessions()} 等返回）。可以发包、读取基础信息，
 * 但不能直接修改对方存档——需要改时用 {@code post(库名, 函数名, ...参数)} 投递到对方线程执行。
 */
public final class RemoteSession extends ApiObject {

    public RemoteSession(GameSession s, ScriptRuntime rt) {
        prop("id", s::id);
        prop("scope", s::scope);
        prop("channelId", () -> s.channelDef() == null ? 0 : s.channelDef().getId());
        prop("accountId", () -> s.account() == null ? 0 : s.account().id());
        prop("username", () -> s.account() == null ? null : s.account().username());
        prop("characterId", () -> s.character() == null ? 0 : s.character().id());
        prop("characterName", () -> s.character() == null ? null : s.character().name());
        prop("level", () -> s.character() == null ? 0 : s.character().row().getLong("level"));
        prop("job", () -> s.character() == null ? 0 : s.character().row().getLong("job"));
        prop("village", () -> s.character() == null ? 0 : s.character().row().getLong("village"));
        prop("area", () -> s.character() == null ? 0 : s.character().row().getLong("area"));
        prop("posX", () -> s.character() == null ? 0 : s.character().row().getLong("pos_x"));
        prop("posY", () -> s.character() == null ? 0 : s.character().row().getLong("pos_y"));
        prop("closed", s::isClosed);
        fn("send", a -> { s.send((int) num(a, 0), (int) num(a, 1), bytes(a, 2)); return null; });
        fn("notify", a -> { s.send(0, (int) num(a, 0), bytes(a, 1)); return null; });
        fn("reply", a -> { s.send(1, (int) num(a, 0), bytes(a, 1)); return null; });
        // 发送已自行组帧的原始字节（如选角列表 0:2 的 zlib 帧，需要跨会话推送给同城玩家）
        fn("raw", a -> { s.sendRaw(bytes(a, 0)); return null; });
        fn("post", a -> {
            rt.post(s, str(a, 0), str(a, 1), javaArgs(a, 2));
            return null;
        });
        fn("kick", a -> { s.close(str(a, 0, "kick")); return null; });
        fn("toString", a -> s.label());
    }
}
