// @kind protocol
// @scope channel
// @cls 1
// @id 57
// @name SET_PVP_TEAM_MODE
// @title 决斗模式
// @category 决斗
// @desc 请求：u8 模式（线上 0..4 = 服务端 1..5：个人/团队/接力/特殊）。房主才能改（8），重新分队并发 0:43。失败 1:57 {0, 错误}（A12 SetMode）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const mode = pkt.u8();
  const code = mode > 4 ? 19 : require('pvp').request(s, 'mode', { mode: mode + 1 }, 57);
  if (code > 0) s.reply(57, writer().u8(0).u8(code));
}
