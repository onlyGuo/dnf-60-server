// @kind protocol
// @scope channel
// @cls 1
// @id 68
// @name A12_CASH_BUTTON_PROBE
// @title 点券商城按钮探测
// @category 商业
// @desc A12 Handle_A12_CASH_BUTTON_PROBE：客户端点“商城”按钮时发送空请求，回 1:68：u8 1 + u32 0 + u32 0（A12 原生网页商城应答），并补发 0:53 点券余额。DNF_test.exe 是否发送未确认。

function handle(s, pkt) {
  if (!s.ch) return;
  s.reply(68, writer().u8(1).u32(0).u32(0));
  require('cashshop').sendCera(s);
}