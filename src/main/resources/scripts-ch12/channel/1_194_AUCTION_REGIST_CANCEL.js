// @kind protocol
// @scope channel
// @cls 1
// @id 194
// @name AUCTION_REGIST_CANCEL
// @title 取消拍卖
// @category 拍卖
// @desc 请求（A12，8 字节）：u64 拍卖 id（读低 32 位）。只能取消自己的、未到期的；物品经系统邮件退回（押金不退，A12），当前最高出价退给出价者。成功 1:194 {1}，失败 {0, 151}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const id = pkt.u32();
  const high = pkt.u32();
  if (high) { s.reply(194, writer().u8(0).u8(151)); return; }
  require('auction').cancel(s, id);
}
