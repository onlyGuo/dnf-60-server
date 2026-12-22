// @kind protocol
// @scope channel
// @cls 1
// @id 305
// @name SECRET_SHOP_BUY
// @title 神秘商店购买
// @category 商业
// @desc 副本通关后的神秘商店（A12 Handle_SECRET_SHOP_BUY）。商品由副本脚本调用 shop.setSecretShop(s, sales) 设置并下发 0:283（本 PVF 没有 etc/secretshop.etc）。请求：u32 物品 + u32 数量。成功回 1:305：u8 1 + u32 金币 + u16 槽位 + u32 物品 + u32 数量 + u8 增幅类型 + u16 增幅数值 + u32 材料编号(无为 0xFFFFFFFF) + u32 材料剩余 + u32 剩余限购，再发 0:14；失败 {0, 17 无效 / 95 限购 / 10 金币或材料不足 / 4 背包满}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const item = pkt.u32();
  const count = pkt.u32();
  const inv = require('inventory');
  const r = require('shop').secretBuy(s, item, count);
  if (!r.ok) { s.reply(305, writer().u8(0).u8(r.error)); return; }
  for (const row of r.rows) {
    s.reply(305, writer().u8(1).u32(inv.gold(s)).u16(row.slot).u32(row.itemId).u32(inv.wireCount(row))
      .u8(row.amplifyType || 0).u16(row.amplifyValue || 0).u32(r.materialKey >>> 0).u32(r.materialLeft).u32(r.remaining));
  }
  inv.sendChanged(s, r.changed.concat(r.rows), true);
}