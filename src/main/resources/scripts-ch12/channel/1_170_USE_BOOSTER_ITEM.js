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
  // Empty slot deltas with itemId=0 can leave the booster icon stuck (or flash a coin)
  // in A12, whether opened from the quickbar or the bag. Omit the emptied slot from 0:14
  // and refresh tab 0 with 0:13 + 0:270 whenever the source slot is depleted.
  const currentSlot = inv.liveRow(s, inv.SPACE.BAG, slot);
  if (currentSlot) rows.push(currentSlot);
  inv.sendChanged(s, rows, r.entries.some(e => e.itemId === 0));
  if (r.remaining === 0 || !currentSlot) {
    // Success has already been settled. Refresh only tab 0. Do not run the
    // expiry/normalization side effects of sendFull or retry the grant.
    try {
      const current = inv.toClientRows(s).map(row =>
        row.slot <= inv.SLOTS.WIN_POINT ? row : s.ch.items.get(inv.SPACE.BAG, row.slot)
      ).filter(row => row && !inv.isExpired(row)).sort((a,b) => a.slot-b.slot);
      const list = writer().u8(inv.WIRE.BAG).u16(current.length);
      for (const row of current) inv.writeRow(list,row);
      s.notify(require('proto').S2C.ITEM_LIST,list);
      inv.sendLockList(s);
    } catch (e) {
      log.error('Booster bag refresh failed after completed opening',e);
    }
  }
}
