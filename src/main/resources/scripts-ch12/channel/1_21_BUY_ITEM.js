// @kind protocol
// @scope channel
// @cls 1
// @id 21
// @name BUY_ITEM
// @title NPC 商店购买
// @category 商业
// @desc 请求（C# HandleBuyItem）：u32 物品编号 + u32 数量（0 = 1，装备恒 1，最多 1000）+ u32 商店编号（PVF itemshop，林纳斯 = 2）。校验：物品在该商店 [sell item] 中（A12 ShopContainsItem）、非点券/勋章计价、不在副本。价格 = PVF [price] × 数量。成功回 1:21（shop.buyReply：金币、决斗胜点（当前值，不清零）、点券、槽位、物品、该格数量/品级种子…），失败 {0,1} 无效 / {0,2} 金币不足 / {0,3} 背包满。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch) { s.reply(P.C2S.BUY_ITEM, writer().u8(0).u8(1)); return; }
  const itemId = pkt.u32();
  const count = pkt.u32();
  const shopId = pkt.u32();
  const shop = require('shop');
  const r = shop.buy(s, itemId, count, shopId);
  if (!r.ok) { s.reply(P.C2S.BUY_ITEM, writer().u8(0).u8(r.error)); return; }
  // A12：每个落入的格子一条回包（通常只有一条）
  for (const row of r.rows) s.reply(P.C2S.BUY_ITEM, shop.buyReply(s, row));
  log.info('购买', itemId, 'x' + r.count, '商店', shopId, '花费', r.cost, '余额', s.ch.gold);
}