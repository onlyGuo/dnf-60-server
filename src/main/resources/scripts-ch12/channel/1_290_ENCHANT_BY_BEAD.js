// @kind protocol
// @scope channel
// @cls 1
// @id 290
// @name ENCHANT_BY_BEAD
// @title 宝珠附魔
// @category 强化
// @desc A12 Handle_ENCHANT_BY_BEAD（C# 无）：u8 0 + u16 宝珠槽 + u8 0 + u16 装备槽（两个槽都 ≥3 且不同）。宝珠 [stackable type] `[enchant waste]` 的 [monster card id] 卡片，卡片 [string data] 需包含装备的 [equipment type]。装备写入 enchantCard（背包记录 u32 附魔卡片字段），宝珠扣 1。先发 0:14（宝珠、装备），再回 1:290 {1}；失败 {0, 17 / 23 部位不符 / 199 锁定}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  pkt.u8();
  const beadSlot = pkt.u16();
  pkt.u8();
  const equipSlot = pkt.u16();
  const r = require('upgrade').beadEnchant(s, beadSlot, equipSlot);
  if (!r.ok) { s.reply(290, writer().u8(0).u8(r.error)); return; }
  require('inventory').sendChanged(s, r.rows);
  s.reply(290, writer().u8(1));
}