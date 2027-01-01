// @kind protocol
// @scope channel
// @cls 1
// @id 10
// @name REQ_PEER
// @title 邀请（组队）
// @category 组队
// @desc 请求：u16 目标 actor + u8 类型（0 组队、1 交易、2 决斗）+ u32 参数。类型 0：目标收到 0:7 {u16 actor, u8 0, u32 参数, u16 疲劳, u16 健康度}，回 1:10 {1}；失败 {0, 错误码, 类型}（A12 3 不在线、4 满员、18 已有队伍、19 无效）。类型 1（交易）交给 lib/trade.handlePeer（交易模块提供）；类型 2（决斗）暂回 {0, 19, 2}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (pkt.peek(2) === 1 && delegateTrade(s, pkt)) return;
  const target = pkt.u16();
  const type = pkt.u8();
  const arg = pkt.u32();
  let err = 19;
  if (type === 0) err = require('party').invite(s, target, arg);
  s.reply(10, err ? writer().u8(0).u8(err).u8(type) : writer().u8(1));
}

/** 交易邀请由交易模块处理（库不存在时按无效处理）。 */
function delegateTrade(s, pkt) {
  let trade = null;
  try { trade = require('trade'); } catch (e) { return false; }
  return !!(trade && typeof trade.handlePeer === 'function' && trade.handlePeer(s, pkt, 10));
}
