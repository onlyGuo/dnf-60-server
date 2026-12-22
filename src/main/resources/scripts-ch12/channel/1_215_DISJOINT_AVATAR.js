// @kind protocol
// @scope channel
// @cls 1
// @id 215
// @name DISJOINT_AVATAR
// @title 分解时装
// @category 时装
// @desc A12 Handle_DISJOINT_AVATAR（C# 无）：u16 时装槽 + u32 时装编号。产物按 ItemDef.rollDisjoint（A12 时装分解表未移植），镶嵌的徽章退回。成功回 1:215：u8 1 + u16 槽位 + u16 产物数 + N×(u8 槽位 + u32 物品 + u32 数量)，再发 0:14；失败 {0, 17 / 23 / 4}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16(), key = pkt.u32();
  const r = require('avatar').disjointAvatar(s, slot, key);
  if (!r.ok) { s.reply(215, writer().u8(0).u8(r.error)); return; }
  const w = writer().u8(1).u16(slot).u16(r.yields.length);
  for (const y of r.yields) w.u8(y.slot & 0xFF).u32(y.itemId).u32(y.count);
  s.reply(215, w);
  require('inventory').sendChanged(s, r.yields.map(y => y.row).concat([{ slot, itemId: 0, count: 0, space: r.space }]));
}