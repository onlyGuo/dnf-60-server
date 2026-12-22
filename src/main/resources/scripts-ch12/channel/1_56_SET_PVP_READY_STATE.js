// @kind protocol
// @scope channel
// @cls 1
// @id 56
// @name SET_PVP_READY_STATE
// @title 决斗准备/开战
// @category 决斗
// @desc 请求：u8 准备（0/1）。非房主：0:44 {座位, 准备} 发给房间成员。房主准备 = 开战（A12 Ready）：其余参战者都已准备（否则 22）、至少 2 人且双方有人（14）、团队赛人数相等（14）；开战发 0:44、0:45 {u8 地图, u8 模式}、0:42 房间状态。失败 1:56 {0, 错误}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const ready = pkt.u8();
  const code = ready > 1 ? 19 : require('pvp').request(s, 'ready', { ready: ready === 1 }, 56);
  if (code > 0) s.reply(56, writer().u8(0).u8(code));
}
