// @kind protocol
// @scope channel
// @cls 1
// @id 167
// @name CHECK_GUILD_ADDRESS_DOUBLE
// @title 公会地址查重
// @category 公会
// @desc 请求：u32 长度 + 地址（1..12 字节 [A-Za-z0-9_]，不以 _ 开头）。可用回 1:167 {1}；否则 {0, 112 非法 / 111 已存在}（A12）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('guild').checkIdentity(s, require('proto').readLenStr(pkt, 12) || '', true);
}
