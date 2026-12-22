// @kind protocol
// @scope channel
// @cls 1
// @id 59
// @name PVP_TIME_OUT
// @title 决斗超时
// @category 决斗
// @desc A12 不处理 59 号（只靠服务端计时）。本服：战斗中收到则按存活情况判定（多方存活为平局）并发 0:49 请求成绩。请求载荷未知，不读取。未在 DNF_test.exe 实测，不回包。

function handle(s, pkt) {
  if (!s.ch) return;
  require('pvp').request(s, 'timeout', {}, 59);
}
