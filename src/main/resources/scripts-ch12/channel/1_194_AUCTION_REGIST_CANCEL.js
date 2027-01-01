// @kind protocol
// @scope channel
// @cls 1
// @id 194
// @name AUCTION_REGIST_CANCEL
// @title 取消拍卖
// @category 拍卖
// @desc 请求（A12，9 字节）：u8 业务 + u64 拍卖 id（读低 32 位）。只能取消自己的、未到期的；物品经系统邮件退回（押金不退，A12），当前最高出价退给出价者。成功 1:194 {1, 0}，失败 {0, 151, 0}。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 8) {
    s.reply(194, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const id = pkt.u32();
  const high = pkt.u32();
  if (high) { s.reply(194, writer().u8(0).u8(151).u8(0)); return; }
  require('auction').cancel(s, id);
}
