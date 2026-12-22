// @kind protocol
// @scope channel
// @cls 1
// @id 286
// @name REQUEST_ITEM_LOCK
// @title 物品上锁
// @category 物品
// @desc 请求（C# HandleItemLockCommand）：u8 空间 + u16 槽位。规则见 itemlock.change（A12：只能锁装备、不在副本）。成功回 1:286 {1, 空间, u16 槽位} 并发 0:270；失败 {0, 19} / 无物品 {0, 21}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('itemlock').handle(s, pkt, 0);
}