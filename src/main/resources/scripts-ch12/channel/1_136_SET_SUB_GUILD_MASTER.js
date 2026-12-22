// @kind protocol
// @scope channel
// @cls 1
// @id 136
// @name SET_SUB_GUILD_MASTER
// @title 公会职位
// @category 公会
// @desc 请求（A12 Handle_GUILD_MANAGEMENT）：u32 长度 + 名字 + u8 职位（0 会员、2 副会长、3、4）。成功 1:136 {1, 0, 名字, u8 职位}，目标收到 0:152 {职位}；失败 {0, 错误}（34/36/3/87/85/88/101/102/89）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const name = require('proto').readLenStr(pkt, 29);
  const grade = pkt.u8();
  if (!name) { s.reply(136, writer().u8(0).u8(3)); return; }
  require('guild').changeMember(s, 'grade', name, grade, 136);
}
