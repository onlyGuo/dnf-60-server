// @kind protocol
// @scope channel
// @cls 1
// @id 219
// @name ADD_AVATAR_SOCKET
// @title 时装打孔
// @category 时装
// @desc A12 Handle_ADD_AVATAR_SOCKET（C# 无）：u16 时装槽 + u32 时装编号 + u16 道具槽。时装加一个插槽（最多 5，存物品行 extra），道具扣 1。成功回 1:219 {1, u16 时装槽, u16 道具槽}，再发 0:14；失败 {0, 17 / 23 已满}。插槽类型规则为简化实现。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16(), key = pkt.u32(), tool = pkt.u16();
  const r = require('avatar').addSocket(s, slot, key, tool);
  if (!r.ok) { s.reply(219, writer().u8(0).u8(r.error)); return; }
  s.reply(219, writer().u8(1).u16(slot).u16(tool));
  require('inventory').sendChanged(s, r.rows);
}