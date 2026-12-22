// @kind protocol
// @scope channel
// @cls 1
// @id 166
// @name CHECK_GUILD_NAME_DOUBLE
// @title 公会名查重
// @category 公会
// @desc 请求：u32 长度 + 公会名（1..22 字节，无空白/控制符）。可用回 1:166 {1} 并记住名称供 71 创建；否则 {0, 108 非法 / 107 已存在}（A12 Handle_GUILD_REGISTRATION）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('guild').checkIdentity(s, require('proto').readLenStr(pkt, 22) || '', false);
}
