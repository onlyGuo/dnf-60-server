// @kind protocol
// @scope channel
// @cls 1
// @id 85
// @name BUY_PRIVATE_STORE_ITEM
// @title 摊位购买
// @category 个人商店
// @desc A12 PrivateStores::Buy：u16 摊位格 + u32 数量（店主为最近一次 86 浏览的摊位）。买家先扣金币托管，post 到店主线程扣物品加金币（店主收到 0:83 {u16 格, u32 剩余} 与 0:82 售出通知），再 post 回买家发货：1:85 {1, u32 金币, u32 决斗胜点, u32 点券, u16 槽位, u32 物品, u32 数量, u8 强化, u16 耐久, u32 附魔, u8 增幅类型, u16 增幅数值} + 0:14。失败 {0, 57 失效 / 10 金币不足 / 4 背包满}，已扣金币自动退回（离线则邮件退回）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16(), count = pkt.u32();
  const err = require('privatestore').buy(s, slot, count);
  if (err) s.reply(85, writer().u8(0).u8(err));
}
