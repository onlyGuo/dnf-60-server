// @kind protocol
// @scope channel
// @cls 1
// @id 165
// @name GUILD_MASTER_DELEGATE
// @title 转让会长
// @category 公会
// @desc 请求：u32 长度 + 名字（必须是副会长，否则 86）。成功 1:165 {1}，全体 0:161 {名字}，新会长 0:162，原会长降为职位 3（A12 ChangeGuildMember Delegate）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const name = require('proto').readLenStr(pkt, 29);
  if (!name) { s.reply(165, writer().u8(0).u8(3)); return; }
  require('guild').changeMember(s, 'delegate', name, 1, 165);
}
