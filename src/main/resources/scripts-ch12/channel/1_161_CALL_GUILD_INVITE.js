// @kind protocol
// @scope channel
// @cls 1
// @id 161
// @name CALL_GUILD_INVITE
// @title 邀请加入公会
// @category 公会
// @desc 请求：u32 长度 + 名字（目标须在线）。成功 1:161 {1}，目标收到 0:159 {公会名, 邀请人}；失败 {0, 错误}（3 目标不在、35 已有邀请、34 不在公会、36 权限、38 满员 300、39 目标已有公会、77 黑名单）（A12 GuildRegistry::Invite）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const name = require('proto').readLenStr(pkt, 29);
  if (!name) { s.reply(161, writer().u8(0).u8(3)); return; }
  require('guild').invite(s, name);
}
