// @kind protocol
// @scope channel
// @cls 1
// @id 162
// @name REPLY_GUILD_INVITE
// @title 答复公会邀请
// @category 公会
// @desc 请求：u8 1 接受 / 0 拒绝。邀请人收到 0:160 {u8 结果, [接受时名字]}；加入成功回 1:162 {1} 并刷新全体成员，拒绝不回包；失败 {0, 错误}（103 无邀请/过期，其他同 161）（A12 GuildRegistry::Reply）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('guild').reply(s, pkt.u8());
}
