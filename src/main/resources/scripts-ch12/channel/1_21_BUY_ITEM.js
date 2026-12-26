// @kind protocol
// @scope channel
// @cls 1
// @id 21
// @name BUY_ITEM
// @title NPC 商店购买
// @category 商业
// @desc 请求（A12 Handle_BUY_ITEM）：u32 物品编号 + u32 数量（0 = 1，装备恒 1，最多 1000）+ u32 商店编号（PVF itemshop，林纳斯 = 2，夏洛克胜点商店 = 7）。支持金币 [price]、决斗胜点 [medal]、材料代币 [need material] 购买。成功回 1:21 并同步消耗的材料/决斗胜点（0:14 / 0:37）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.remaining() < 12) { s.reply(P.C2S.BUY_ITEM, writer().u8(0).u8(17)); return; }
  const itemId = pkt.u32();
  const count = pkt.u32();
  const shopId = pkt.u32();
  const shop = require('shop');
  const inv = require('inventory');
  const r = shop.buy(s, itemId, count, shopId);
  if (!r.ok) { s.reply(P.C2S.BUY_ITEM, writer().u8(0).u8(r.error || 17)); return; }
  for (const row of r.rows) s.reply(P.C2S.BUY_ITEM, shop.buyReply(s, row));
  const delta = [];
  if (r.matChanged && r.matChanged.length) {
    for (const c of r.matChanged) delta.push(c);
  }
  if (r.medalCost > 0) {
    delta.push(inv.winPointRow(s));
    require('exp').sendExpUp(s);
  }
  if (delta.length) inv.sendChanged(s, delta, false);
  log.info('购买', itemId, 'x' + r.count, '商店', shopId, '花费金币', r.cost, '胜点', r.medalCost || 0, '余额', s.ch.gold);
}
