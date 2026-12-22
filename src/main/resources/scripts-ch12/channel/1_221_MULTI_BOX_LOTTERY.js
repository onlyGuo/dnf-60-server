// @kind protocol
// @scope channel
// @cls 1
// @id 221
// @name MULTI_BOX_LOTTERY
// @title 箱子+钥匙抽奖
// @category 物品
// @desc A12 Handle_MULTI_BOX_LOTTERY（C# 无）：u8 种类(0/3 普通、1、2) + u16 箱子槽 + u16 钥匙槽。规则 lottery.openMulti（[RANDOMBOX] 等段的 [int data] 分组与 [sealing removal item] 消耗）。成功回 1:221：u8 1 + u8 种类 + u16 箱子槽 + u16 钥匙槽 + u16 数量 + N×(u16 槽位 + u32 物品 + u32 数量 + u16 耐久 + u8 公告标志)，再发 0:14；失败 {0, 17 / 4}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const inv = require('inventory');
  const kind = pkt.u8(), boxSlot = pkt.u16(), keySlot = pkt.u16();
  const r = require('lottery').openMulti(s, kind, boxSlot, keySlot);
  if (!r.ok) { s.reply(221, writer().u8(0).u8(r.error)); return; }
  const list = r.entries.filter(e => e.itemId !== 0);
  const w = writer().u8(1).u8(kind).u16(boxSlot).u16(keySlot).u16(list.length);
  for (const e of list) {
    const notice = r.rewards.some(x => x.itemId === e.itemId && x.notice) ? 2 : 0;
    w.u16(e.slot).u32(e.itemId).u32(e.count).u16(e.row ? (e.row.durability || 0) : 0).u8(notice);
  }
  s.reply(221, w);
  const rows = r.entries.filter(e => e.row).map(e => e.row);
  for (const sl of [boxSlot, keySlot]) rows.push(inv.liveRow(s, inv.SPACE.BAG, sl) || { slot: sl, itemId: 0, count: 0 });
  inv.sendChanged(s, rows, r.entries.some(e => e.itemId === 0));
}