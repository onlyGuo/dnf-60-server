// @kind protocol
// @scope channel
// @cls 1
// @id 193
// @name AUCTION_REGIST_ITEM
// @title 拍卖上架
// @category 拍卖
// @desc 请求（A12 ReadAuctionRegistration，19 字节）：u8 业务 + u8 空间 + u8 槽 + u32 物品 + u32 数量 + u32 起拍价 + u32 一口价。押金 10000、72 小时、每人最多 10 件。成功 1:193 {1, 0} + 0:14；失败 {0, 错误, 0}（150 价格、146 物品不符、144 数量、149 不可上架/已满、145 押金不足）。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 18) {
    s.reply(193, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const space = pkt.u8(), slot = pkt.u8();
  const itemId = pkt.u32(), count = pkt.u32(), bid = pkt.u32(), buyout = pkt.u32();
  if (require('auction').register(s, space, slot, itemId, count, bid, buyout) === 0) require('fatigue').apEvent(s,9);
}
