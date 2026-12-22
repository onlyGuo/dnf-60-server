// @kind protocol
// @scope channel
// @cls 1
// @id 55
// @name SET_PVP_SEAT_STATE
// @title 决斗房座位
// @category 决斗
// @desc 请求（A12 SetSeat）：u8 座位 + u8 状态（0..2 队伍、3/4、254 离开/踢出、255 关闭空座）。成功不回包，0:43 座位发给本频道；离开者回城（0:24）。失败 1:55 {0, 错误}（8 无权限、19 非法）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const seat = pkt.u8();
  const state = pkt.u8();
  const code = require('pvp').request(s, 'seat', { seat, state }, 55);
  if (code > 0) s.reply(55, writer().u8(0).u8(code));
}
