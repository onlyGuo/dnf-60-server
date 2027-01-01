// @kind protocol
// @scope channel
// @cls 1
// @id 195
// @name AUCTION_BIDDING
// @title 拍卖出价
// @category 拍卖
// @desc 请求（A12，13 字节）：u8 业务 + u32 出价 + u64 拍卖 id。成功 1:195 {1, 0} + 0:14 金币（一口价立即成交）；失败 {0, 错误, 0}（145 金币不足、154 已结束、153 自己的、155 出价不合规、150 非法）。原最高出价经系统邮件退回。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 12) {
    s.reply(195, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const amount = pkt.u32();
  const id = pkt.u32();
  const high = pkt.u32();
  if (high) { s.reply(195, writer().u8(0).u8(154).u8(0)); return; }
  require('auction').bid(s, amount, id);
}
