// @kind protocol
// @scope channel
// @cls 1
// @id 17
// @name CHAT
// @title 聊天
// @category 社交
// @desc 请求（C#）：u8 类型 + u16 角色 + u32 标志 + u32 长度 + GBK 文本（1..240 字节）。回 1:17 {1}，并按 C# SC_CHAT 格式 0:12（u8 类型 + u16 发送者 actor + u32 长度 + 文本）发给自己与同城镇同区域玩家（A12 同区域广播；A12 0:12 多一个服务器组字节，以 C# 为准）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  // 私聊、喇叭、公会/师徒/决斗房聊天与 !gm 文本命令由 social 库处理（返回 true 表示已处理）
  if (require('social').handleChat(s, pkt)) return;
  pkt.seek(0);
  const P = require('proto');
  if (!s.ch || pkt.length() < 11) return;
  const type = pkt.u8();
  pkt.skip(6);
  const len = pkt.u32();
  if (len === 0 || len > 240 || pkt.remaining() < len) return;
  const text = pkt.bytes(len);
  s.reply(P.C2S.CHAT, writer().u8(1));
  const body = writer().u8(type).u16(P.actorId(s.ch.id)).u8(1).u32(len).bytes(text);
  if (type === 2) {
    const party = require('party').of(s);
    if (party) {
      for (const m of party.members) {
        if (!m) continue;
        const peer = server.session(m.sid);
        if (peer && !peer.closed) peer.notify(P.S2C.CHAT, body);
      }
    } else {
      s.notify(P.S2C.CHAT, body);
    }
    return;
  }
  require('town').sendToArea(s, P.S2C.CHAT, body, true);
}
