// @kind protocol
// @scope channel
// @cls 1
// @id 287
// @name REQUEST_ITEM_UNLOCK
// @title 物品解锁
// @category 物品
// @desc 请求：u8 空间 + u16 槽位。按 C# 立即解锁（A12 为 72 小时解锁等待，未采用）。成功回 1:287 {1, 空间, u16 槽位, u32 剩余秒数 0} 并发 0:270；失败 {0, 19/21, u32 0}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('itemlock').handle(s, pkt, 1);
}