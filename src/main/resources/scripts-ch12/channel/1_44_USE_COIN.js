// @kind protocol
// @scope channel
// @cls 1
// @id 44
// @name USE_COIN
// @title 使用复活币
// @category 副本
// @desc 请求：u16 目标 actor（A12）。扣主背包槽位 1 的复活币，成功回 1:44 {1, u16 actor}（C#）并发 0:14 复活币行（A12）；没有复活币 {0, 2}；不在副本或未死亡 {0, 19}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('combat').useCoin(s, pkt.u16());
}
