// @kind protocol
// @scope channel
// @cls 1
// @id 60
// @name END_PVP_RESULT
// @title 决斗结算确认
// @category 决斗
// @desc 请求：空。结算（0:47）后各成员确认，全部确认后房间回到等待：胜者当房主、0:44 取消准备、0:43、0:42（A12 EndResult / ResetBattle）。失败 1:60 {0, 19}。

function handle(s, pkt) {
  if (!s.ch) return;
  const code = require('pvp').request(s, 'end', {}, 60);
  if (code > 0) s.reply(60, writer().u8(0).u8(code));
}
