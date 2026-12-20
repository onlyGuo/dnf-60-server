// @kind protocol
// @scope channel
// @cls 1
// @id 13
// @name LEAVE_PARTY
// @title 离开队伍
// @category 组队
// @desc 请求：空。剩余成员收到 0:9 模式 2（队长离开时顺延），最后一人离开时解散（模式 3）。副本中回 {0, 19}。回 1:13 {1} 或 {0, 错误码}（A12）。

function handle(s, pkt) {
  const err = require('party').leave(s);
  s.reply(13, err ? writer().u8(0).u8(err) : writer().u8(1));
}
