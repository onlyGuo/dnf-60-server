// @kind protocol
// @scope channel
// @cls 1
// @id 58
// @name DIE_PVP_CHARACTER
// @title 决斗阵亡
// @category 决斗
// @desc 请求：u16 击杀者 actor（0xFFFF 无）。房间成员收到 0:46 {u8 阵亡座位, u8 击杀者座位/255}；只剩一方存活时发 0:49 请求成绩（A12 Die / CheckWinner）。失败 1:58 {0, 错误}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const code = require('pvp').request(s, 'die', { killer: pkt.u16() }, 58);
  if (code > 0) s.reply(58, writer().u8(0).u8(code));
}
