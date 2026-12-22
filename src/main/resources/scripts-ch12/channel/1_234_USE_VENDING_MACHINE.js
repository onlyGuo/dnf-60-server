// @kind protocol
// @scope channel
// @cls 1
// @id 234
// @name USE_VENDING_MACHINE
// @title 自动售货机
// @category 商业
// @desc A12 Handle_USE_VENDING_MACHINE（C# 无）：u32 售货机编号（etc/vendingmachine.lst）+ u32 分组 + u16 材料槽。成功回 1:234：u8 1 + u16 槽位 + u32 材料剩余 + u32 奖励物品 + u32 奖励数量 + u32 0xFFFFFFFF + u32 0 + u16 变化数 + N×(u8 空间 + 21 字节背包记录)；失败 {0, 17 / 22 材料不足 / 4 背包满}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const inv = require('inventory');
  const machine = pkt.u32(), group = pkt.u32(), slot = pkt.u16();
  const r = require('lottery').vend(s, machine, group, slot);
  if (!r.ok) { s.reply(234, writer().u8(0).u8(r.error)); return; }
  const updates = r.entries.map(e => e.slot === 0 ? inv.goldRow(s) : e.row).filter(Boolean);
  const w = writer().u8(1).u16(slot).u32(r.remaining).u32(r.reward.itemId).u32(r.reward.count).u32(0xFFFFFFFF).u32(0)
    .u16(updates.length);
  for (const row of updates) { w.u8(0); inv.writeRow(w, row); }
  s.reply(234, w);
}