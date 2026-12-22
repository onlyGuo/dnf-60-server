// @kind protocol
// @scope channel
// @cls 1
// @id 63
// @name ADD_FRIEND
// @title 添加好友
// @category 社交
// @desc 请求（A12 Handle_FRIEND_CHANGE）：u32 长度 + 角色名（<30 字节）。成功 1:63 {1, 名字, u8 等级, u8 职业, u8 转职, u32 角色 id, u8 频道, u8 频道}，并逐条刷新好友状态 0:54/0:55；目标在自己黑名单中则移除并回 1:129。失败 {0, 错误}（1 不存在、90 GM、18 已是好友、4 已满 32）。存 character_relations kind 1。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  require('friends').addFriend(s, require('proto').readLenStr(pkt, 29) || '');
}
