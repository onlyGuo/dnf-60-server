// @kind protocol
// @scope channel
// @cls 1
// @id 168
// @name OPEN_GUILD_CREATE_WINDOW
// @title 打开公会创建窗口
// @category 公会
// @desc 请求：空。清除 166/167 的查重结果，不回包（A12）。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').openCreateWindow(s);
}
