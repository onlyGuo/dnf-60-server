// @kind protocol
// @scope channel
// @cls 1
// @id 297
// @name A12_COMMAND_297
// @title 加载确认
// @category 系统
// @desc 客户端加载确认（C# LOADING_ACK_297），回 1:297 {1}。

function handle(s, pkt) {
  s.reply(297, writer().u8(1));
}
