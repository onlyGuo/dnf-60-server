// @kind protocol
// @scope channel
// @cls 1
// @id 64
// @name REMOVE_FRIEND
// @title 删除好友
// @category 社交
// @desc 请求：u32 长度 + 角色名。成功 1:64 {1, 名字} 并刷新好友状态；失败 {0, 错误}（1 名字非法、21 不是好友）（A12 friends.cpp）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('friends').removeFriend(s, require('proto').readLenStr(pkt, 29) || '');
}
