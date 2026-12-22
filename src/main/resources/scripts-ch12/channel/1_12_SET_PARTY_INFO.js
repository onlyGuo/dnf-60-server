// @kind protocol
// @scope channel
// @cls 1
// @id 12
// @name SET_PARTY_INFO
// @title 设置队伍
// @category 组队
// @desc 请求：u8 标题（0..6；0 时后跟 u32 长度 + 队名）+ u8 人数上限 1..4 + 2 字节。没有队伍时创建（0:9 模式 0），队长修改（模式 1）。回 1:12 {1} 或 {0, 错误码}（A12 Handle_SET_PARTY_INFO）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const err = require('party').setInfo(s, pkt);
  s.reply(12, err ? writer().u8(0).u8(err) : writer().u8(1));
}
