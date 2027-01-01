// @kind protocol
// @scope channel
// @cls 1
// @id 192
// @name AUCTION_ASK_AVERAGE_PRICE
// @title 拍卖均价
// @category 拍卖
// @desc 请求（A12，6 字节）：u8 业务 + u32 物品 + u8 强化。回 1:192 {1, 0, u32 近 30 天成交单价均值}。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 5) {
    s.reply(192, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const itemId = pkt.u32();
  require('auction').askAverage(s, itemId, pkt.u8());
}
