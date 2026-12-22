// @kind protocol
// @scope channel
// @cls 1
// @id 26
// @name SET_TRADE_STATE
// @title 交易状态
// @category 社交
// @desc 请求（A12 Handle_SET_TRADE_STATE）：u8 状态（0/1 准备、2 取消、3 确认、4 重置）。回 1:26 {1} 或 {0, 错误}（1 不在交易、7 状态不允许、19 对方离开、4 背包满）；双方都确认后进入两阶段提交，最后确认方的回包在提交完成后发出。状态变化 0:17、关闭 0:16、完成 0:18（见 lib/trade）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const code = require('trade').setState(s, pkt.u8());
  if (code < 0) return;
  s.reply(26, code ? writer().u8(0).u8(code) : writer().u8(1));
}
