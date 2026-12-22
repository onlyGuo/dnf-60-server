// @kind protocol
// @scope channel
// @cls 1
// @id 129
// @name DELETE_TO_BLACKLIST
// @title 移出黑名单
// @category 社交
// @desc 请求：u32 长度 + 角色名。成功 1:129 {1, 名字}；失败 {0, 错误}（76 名字非法、75 不在黑名单）（A12 blacklist.cpp）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('friends').removeBlack(s, require('proto').readLenStr(pkt, 29) || '');
}
