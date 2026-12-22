// @kind protocol
// @scope channel
// @cls 1
// @id 84
// @name MOD_ITEM_ATTR
// @title 修改装备属性（重新封装 / 万花筒）
// @category 强化
// @desc A12 Handle_MOD_ITEM_ATTR（C# 无）：u16 装备槽 + u32 装备编号 + u16 道具槽。道具为 cash/candle_goldwax.stk（金蜡烛）时给未封装的 [sealing] 装备重新封装，消耗按 etc/reseal.etc；为 cash/box_kaleido.stk（万花筒）时随机重置品级（0..4，问题 #4），消耗 1。成功回 1:84：u8 1 + u16 道具槽 + u32 道具剩余 + u16 操作(1 封装 / 2 万花筒)，再发 0:14（装备与道具）；失败 {0, 19 / 199 锁定}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16(), key = pkt.u32(), waxSlot = pkt.u16();
  const inv = require('inventory');
  const r = require('upgrade').modAttr(s, slot, key, waxSlot);
  if (!r.ok) { s.reply(84, writer().u8(0).u8(r.error)); return; }
  s.reply(84, writer().u8(1).u16(r.waxSlot).u32(r.remaining).u16(r.operation));
  inv.sendChanged(s, [r.row, inv.liveRow(s, inv.SPACE.BAG, waxSlot) || { slot: waxSlot, itemId: 0, count: 0 }]);
}