// @kind protocol
// @scope channel
// @cls 1
// @id 81
// @name MEMBER_SECEDE
// @title 解除师徒
// @category 组队
// @desc 请求：u32 长度 + 角色名。从 ch.kv 'mentor' 删除该关系（对方在线时同步删除），回 1:81 {结果, 名字}（回包格式未确认）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('mentor').secede(s, pkt);
}
