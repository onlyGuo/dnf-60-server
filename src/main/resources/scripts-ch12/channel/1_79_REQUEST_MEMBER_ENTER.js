// @kind protocol
// @scope channel
// @cls 1
// @id 79
// @name REQUEST_MEMBER_ENTER
// @title 邀请师徒
// @category 组队
// @desc 请求：u32 长度 + 角色名。对方收到 0:73 {u16 等级, 名字}；回 1:79 {1, 名字} 或 {0, 名字, 错误码 49/41}（A12 MentorRegistry::Request，简化）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('mentor').request(s, pkt);
}
