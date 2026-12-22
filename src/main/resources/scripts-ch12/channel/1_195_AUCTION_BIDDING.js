// @kind protocol
// @scope channel
// @cls 1
// @id 195
// @name AUCTION_BIDDING
// @title 拍卖出价
// @category 拍卖
// @desc 请求（A12，12 字节）：u32 出价 + u64 拍卖 id。成功 1:195 {1} + 0:14 金币（一口价立即成交）；失败 {0, 错误}（145 金币不足、154 已结束、153 自己的、155 出价不合规、150 非法）。原最高出价经系统邮件退回。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const amount = pkt.u32();
  const id = pkt.u32();
  const high = pkt.u32();
  if (high) { s.reply(195, writer().u8(0).u8(154)); return; }
  require('auction').bid(s, amount, id);
}
