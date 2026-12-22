// @kind protocol
// @scope channel
// @cls 1
// @id 163
// @name REQUEST_GUILD_SECEDE
// @title 退出/开除公会
// @category 公会
// @desc 请求：u32 长度 + 名字（长度 0 = 自己退出，否则开除该成员）。成功 1:163 {1, 1 退出/2 开除, 公会名, 名字}，全体收到 0:59 {u32 公会, u32 角色, u8 1/2, 公会名, 名字}；失败 {0, 错误}（A12 ChangeGuildMember）。本服扩展：会长且只剩自己时解散公会。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const name = require('proto').readLenStr(pkt, 29);
  if (name === null) { s.reply(163, writer().u8(0).u8(3)); return; }
  require('guild').changeMember(s, name ? 'expel' : 'leave', name, 0, 163);
}
