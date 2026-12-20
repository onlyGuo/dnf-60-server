// @kind protocol
// @scope channel
// @cls 1
// @id 199
// @name AUCTION_MY_BIDDING_INFO
// @title 我的竞拍
// @category 拍卖
// @desc 请求：空。先领取拍卖行系统邮件，再回 1:199 {1, u16 数, 行…}（行 = u64 id + u32 当前价 + u32 一口价 + 13 字节卖家 + u32 最高价 + u32 0 + u8 剩余小时 + 物品块）。只列我是最高出价者且未结束的拍卖。

function handle(s, pkt) {
  if (!s.ch) return;
  require('auction').myBids(s);
}
