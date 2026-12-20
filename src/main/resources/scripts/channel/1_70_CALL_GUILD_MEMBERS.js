// @kind protocol
// @scope channel
// @cls 1
// @id 70
// @name CALL_GUILD_MEMBERS
// @title 公会在线成员
// @category 公会
// @desc 请求：空。回 1:70 {1, u32 公会, 名字, u32 积分, u16 总人数, u8 数, 在线成员…}（超过 96 人续 1:149）；无公会 {0}（A12 syncGuildMembers）。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').sendMembers(s, false);
}
