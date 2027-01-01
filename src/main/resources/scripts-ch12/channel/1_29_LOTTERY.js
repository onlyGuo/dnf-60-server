// @kind protocol
// @scope channel
// @cls 1
// @id 29
// @name LOTTERY
// @title 打开礼盒
// @category 物品
// @desc 请求：u16 主背包槽位。礼盒（[stackable type] [legacy]/[stackable legacy]/[upgradable legacy]）按 A12 lottery.openLottery 抽取并扣 1 个；成功回 1:29（A12）：u8 1 + u16 礼盒槽 + u16 结果槽 + u32 物品 + u32 数量(装备为品级种子；金币奖励时物品 0、数量 = 金币余额) + u16 耐久 + u8 强化 + u8 增幅类型 + u16 增幅数值，再发 0:14，原格为空时同步 0:13 与锁定标记。失败 {0, 14 等级 / 17 / 4 背包满}。与 C# 的冲突：C# 把 29 当作“删除物品”（HandleDeleteItem：删除该格并回 {1, u16 槽位}）；这里只有该格不是礼盒且可丢弃、未锁定时才按 C# 删除。

// A12 普通成功回包在增幅数值后还有一个 u32 期限字段，共 23 字节。
function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const inv = require('inventory');
  const slot = pkt.u16();
  const r = require('lottery').openLottery(s, slot);
  if (r.ok) {
    const x = r.result;
    require('fatigue').apSpecial(s,'jar',r.source);
    s.reply(29, writer().u8(1).u16(slot).u16(x.slot).u32(x.itemId).u32(x.itemId ? inv.wireCount(x) : x.count)
      .u16(x.durability || 0).u8(x.upgrade || 0).u8(x.amplifyType || 0).u16(x.amplifyValue || 0)
      .u32(0)); // A12 period，与普通背包行一致，当前奖励无期限。
    const rows = r.entries.filter(e => e.row && e.slot !== 1).map(e => e.row);
    // Empty slot deltas with id 0 can render a coin until the next bag snapshot.
    const currentSlot = inv.liveRow(s, inv.SPACE.BAG, slot);
    if (currentSlot) rows.push(currentSlot);
    const coin = r.entries.find(e => e.slot === 1);
    if (coin) rows.push(coin.row);
    inv.sendChanged(s, rows, r.entries.some(e => e.itemId === 0));
    if (!currentSlot) {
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
        log.error('Lottery bag refresh failed after completed opening',e);
      }
    }
    log.info('打开礼盒', r.source, '→', x.itemId, 'x' + x.count);
    return;
  }
  if (r.error === 0) {
    // C# HandleDeleteItem 兼容：非礼盒、未锁定、可丢弃时删除并回 {1, 槽位}
    const row = inv.liveRow(s, inv.SPACE.BAG, slot);
    const def = row && inv.itemDef(row.itemId);
    if (row && slot >= 3 && !inv.isLocked(row) && def && def.canDestroy()) {
      s.ch.items.remove(inv.SPACE.BAG, slot);
      s.reply(29, writer().u8(1).u16(slot));
      return;
    }
    s.reply(29, writer().u8(0).u8(17));
    return;
  }
  s.reply(29, writer().u8(0).u8(r.error));
}