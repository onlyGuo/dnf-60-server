// @kind protocol
// @scope channel
// @cls 1
// @id 14
// @name WALKOUT_PARTY
// @title 踢出队员
// @category 组队
// @desc 请求：u8 座位。只有队长能踢（8）；全队收到 0:10 {座位, 0}，随后 0:9 模式 2。回 1:14 {1} 或 {0, 错误码}（A12 ControlMember）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const err = require('party').control(s, pkt.u8(), true);
  s.reply(14, err ? writer().u8(0).u8(err) : writer().u8(1));
}
