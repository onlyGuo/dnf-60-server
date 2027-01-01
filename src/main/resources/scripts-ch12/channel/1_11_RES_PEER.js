// @kind protocol
// @scope channel
// @cls 1
// @id 11
// @name RES_PEER
// @title 应答邀请（组队）
// @category 组队
// @desc 请求：u16 邀请方 actor + u8 类型 + 4 字节 + u8 标志（0x83 = 拒绝）。类型 0 接受：加入队伍，回 1:11 {1, u16 actor, u8 类型}，邀请方收到 0:8，全队 0:9；拒绝：邀请方收到 1:11 {0, 0x83, 0}，自己回 {0, 0, 类型}；失败 {0, 错误码, 类型}（A12 Handle_PEER）。类型 1（交易）交给 lib/trade.handlePeer；类型 2（决斗）暂回 {0, 19, 2}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (pkt.peek(2) === 1 && delegateTrade(s, pkt)) return;
  const source = pkt.u16();
  const type = pkt.u8();
  pkt.seek(7);
  const rejected = pkt.u8() === 0x83;
  const party = require('party');
  let err = 19;
  if (type === 0) err = rejected ? party.reject(s, source) : party.accept(s, source);
  if (err) s.reply(11, writer().u8(0).u8(err).u8(type));
  else if (rejected) s.reply(11, writer().u8(0).u8(0).u8(type));
  else s.reply(11, writer().u8(1).u16(source).u8(type));
}

/** 交易应答由交易模块处理（库不存在时按无效处理）。 */
function delegateTrade(s, pkt) {
  let trade = null;
  try { trade = require('trade'); } catch (e) { return false; }
  return !!(trade && typeof trade.handlePeer === 'function' && trade.handlePeer(s, pkt, 11));
}
