// @kind protocol
// @scope channel
// @cls 1
// @id 192
// @name AUCTION_ASK_AVERAGE_PRICE
// @title 拍卖均价
// @category 拍卖
// @desc 请求（A12，5 字节）：u32 物品 + u8 强化。回 1:192 {1, u32 近 30 天成交单价均值}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const itemId = pkt.u32();
  require('auction').askAverage(s, itemId, pkt.u8());
}
