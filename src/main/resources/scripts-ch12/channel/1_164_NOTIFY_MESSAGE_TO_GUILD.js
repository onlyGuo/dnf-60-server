// @kind protocol
// @scope channel
// @cls 1
// @id 164
// @name NOTIFY_MESSAGE_TO_GUILD
// @title 公会公告
// @category 公会
// @desc 请求：u32 长度 + 公告（≤100 字节）。会长/副会长；成功 1:164 {1}，全体收到 0:153 {公告}；失败 {0, 错误}（108 非法、34、36）（A12 SetGuildMessage）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const msg = require('proto').readLenStr(pkt, 100);
  require('guild').setMessage(s, msg);
}
