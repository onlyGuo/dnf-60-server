// @kind protocol
// @scope channel
// @cls 1
// @id 170
// @name USE_BOOSTER_ITEM
// @title 使用增益礼包
// @category 物品
// @desc A12 Handle_USE_BOOSTER_ITEM（C# 无）：u16 主背包槽位。物品脚本 [booster info] 各分组按权重抽若干次（lottery.openBooster），城镇中使用，需满足 [minimum level]。成功回 1:170：u8 1 + u16 槽位 + u32 剩余 + u16 奖励数 + N×(u32 物品 + u32 数量)，再发 0:14；失败 {0, 17 / 4 背包满}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const inv = require('inventory');
  const slot = pkt.u16();
  const r = require('lottery').openBooster(s, slot);
  if (!r.ok) { s.reply(170, writer().u8(0).u8(r.error)); return; }
  const w = writer().u8(1).u16(slot).u32(r.remaining).u16(r.rewards.length);
  for (const x of r.rewards) w.u32(x.itemId).u32(x.count);
  s.reply(170, w);
  const rows = r.entries.filter(e => e.row).map(e => e.row);
  rows.push(inv.liveRow(s, inv.SPACE.BAG, slot) || { slot, itemId: 0, count: 0 });
  inv.sendChanged(s, rows, r.entries.some(e => e.itemId === 0));
}