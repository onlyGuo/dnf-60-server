// @kind protocol
// @scope channel
// @cls 1
// @id 128
// @name REGISTER_TO_BLACKLIST
// @title 加入黑名单
// @category 社交
// @desc 请求（A12 Handle_BLACKLIST_CHANGE）：u32 长度 + 角色名。成功 1:128 {1, 名字}，同时删除该好友（删除时回 1:64 {1, 名字}）；失败 {0, 错误}（76 不存在/自己、90 GM、74 已在黑名单、78 已满 10）。存 character_relations kind 2（130 号读取）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('friends').addBlack(s, require('proto').readLenStr(pkt, 29) || '');
}
