// @kind protocol
// @scope channel
// @cls 1
// @id 71
// @name CALL_GUILD_CREATE_RIGHT
// @title 创建公会
// @category 公会
// @desc 请求：空（名称/地址先经 166/167 查重）。费用 etc/guild.etc [guild create cost]（300000）。成功 1:71 {1}、0:71 {u32 公会, 名字}、0:14 金币、0:139/0:70/1:70；失败 {0, 错误}（109 未查名称、113 未查地址、32 已在公会、31 金币不足、33 名称冲突）（A12 CreateGuild）。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').create(s);
}
