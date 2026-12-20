// @kind protocol
// @scope channel
// @cls 1
// @id 198
// @name AUCTION_MY_REGISTED_ITEM_INFO
// @title 我的拍卖
// @category 拍卖
// @desc 请求：空。先领取拍卖行系统邮件（结算/退回的物品与金币），再回 1:198 {1, u8 数, 行…}（行 = u64 id + u32 当前价 + u32 一口价 + 13 字节卖家 + u8 剩余小时 + 物品块，A12 BuildAuctionRows）。

function handle(s, pkt) {
  if (!s.ch) return;
  require('auction').mine(s);
}
