// @kind protocol
// @scope channel
// @cls 1
// @id 288
// @name REQUEST_ITEM_UNLOCK_CANCEL
// @title 取消解锁
// @category 物品
// @desc 请求：u8 空间 + u16 槽位。C#：重新置为锁定。成功回 1:288 {1, 空间, u16 槽位} 并发 0:270；失败 {0, 19/21}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('itemlock').handle(s, pkt, 2);
}