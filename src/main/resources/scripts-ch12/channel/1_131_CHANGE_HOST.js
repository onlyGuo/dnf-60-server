// @kind protocol
// @scope channel
// @cls 1
// @id 131
// @name CHANGE_HOST
// @title 移交队长
// @category 组队
// @desc 请求：u8 座位。只有队长能操作（8）；全队收到 0:26 {座位}（房主），随后 0:9 模式 2。回 1:131 {1} 或 {0, 错误码}（A12 ControlMember）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const err = require('party').control(s, pkt.u8(), false);
  s.reply(131, err ? writer().u8(0).u8(err) : writer().u8(1));
}
