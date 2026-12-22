// @kind protocol
// @scope channel
// @cls 1
// @id 144
// @name CHANGE_LETTER_STAT
// @title 修改邮件状态
// @category 邮件
// @desc A12（C# 无）：u32 邮件编号 + u16 操作（0 删除：附件已领或无附件；2 已读；3 保存）。成功回 1:144 {1, u32 编号, u16 操作}；失败 {0,17}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const id = pkt.u32();
  const action = pkt.u16();
  if (!require('mail').changeState(s, id, action)) { s.reply(144, writer().u8(0).u8(17)); return; }
  s.reply(144, writer().u8(1).u32(id).u16(action));
}