// @kind protocol
// @scope channel
// @cls 1
// @id 199
// @name AUCTION_MY_BIDDING_INFO
// @title 我的竞拍
// @category 拍卖
// @desc 请求：u8 业务。先领取拍卖行系统邮件，再回 1:199 {1, 0, u16 数, 行…}（行 = u64 id + u32 当前价 + u32 一口价 + 13 字节卖家 + u32 最高价 + u32 0 + u8 剩余小时 + 物品块）。只列我是最高出价者且未结束的拍卖。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0) {
    s.reply(199, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  require('auction').myBids(s);
}
