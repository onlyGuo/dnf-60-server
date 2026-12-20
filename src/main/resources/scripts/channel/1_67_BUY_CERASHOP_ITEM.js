// @kind protocol
// @scope channel
// @cls 1
// @id 67
// @name BUY_CERASHOP_ITEM
// @title 点券商城购买
// @category 商业
// @desc A12 Handle_BUY_CERASHOP_ITEM（C# 无）：u8 0 + u8 件数 + N×(u8 付款方式 + u8 选项 + u8 期限 + u32 商品编号 + u8 选项数 + … + u8 礼包选择数 + …)。商品表 etc/newcashshop.etc；扣账号点券 s.account.cera（问题 #3）与金币，时装按 [avatar type select] 取价格与期限（期限到期自动删除）。支持：时装、复活币、道具/宠物、仓库扩充；礼包、会员、代金券付款、勋章计价未实现（{0,1}）。每件回一条 1:67（cashshop.reply），成功后发 0:14 与 0:53 点券余额。失败码：21 无商品、1 不支持/限购、11 点券不足、10 金币不足、4 背包满。

function handle(s, pkt) {
  if (!s.ch) return;
  const cs = require('cashshop');
  const inv = require('inventory');
  const list = cs.readPurchases(pkt);
  if (!list) { s.reply(67, cs.reply(false, 1, 0xFFFFFFFF, 0, 1, 1)); return; }
  let any = false;
  list.forEach((sel, i) => {
    const r = cs.purchase(s, sel);
    if (r.ok) {
      any = true;
      inv.sendChanged(s, r.rows, r.gold > 0);
    }
    s.reply(67, cs.reply(r.ok, r.error, r.category, sel.goods, i + 1, list.length));
  });
  if (any) cs.sendCera(s);
}