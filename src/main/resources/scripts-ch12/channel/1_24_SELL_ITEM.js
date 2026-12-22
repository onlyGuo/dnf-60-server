// @kind protocol
// @scope channel
// @cls 1
// @id 24
// @name SELL_ITEM
// @title 出售物品给 NPC
// @category 商业
// @desc 请求（A12 Handle_SELL_ITEM）：u8 空间(0) + u16 槽位 + u16 数量 + u32 校验(空间+槽位+数量)。C# 把偏移 3 读成 u32 数量（会把校验值算进数量再截断成整格），这里校验值吻合时按 A12 读 u16，否则按 C# 读 u32。锁定物品、任务物品、槽位 <3 不能卖。价格见 shop.sell。成功回 1:24（C# SC_SELL_ITEM 0x414111）：u8 1 + u32 金币 + u8 空间 + u16 槽位 + u16 数量；失败 {0,1} / {0,23}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch) return;
  const wire = pkt.u8();
  const slot = pkt.u16();
  const c16 = pkt.u16();
  const check = pkt.u32();
  let count = c16;
  if (check !== ((wire + slot + c16) >>> 0)) count = (c16 + (check & 0xFFFF) * 65536) >>> 0; // C# u32 读法
  const r = require('shop').sell(s, wire, slot, count);
  if (!r.ok) { s.reply(P.C2S.SELL_ITEM, writer().u8(0).u8(r.error)); return; }
  s.reply(P.C2S.SELL_ITEM, writer().u8(1).u32(require('inventory').gold(s)).u8(wire).u16(slot).u16(Math.min(65535, r.count)));
  log.info('出售', r.itemId, 'x' + r.count, '获得', r.gain, '余额', s.ch.gold);
}