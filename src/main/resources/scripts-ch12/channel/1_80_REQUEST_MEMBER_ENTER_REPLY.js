// @kind protocol
// @scope channel
// @cls 1
// @id 80
// @name REQUEST_MEMBER_ENTER_REPLY
// @title 应答师徒邀请
// @category 组队
// @desc 请求：u8 决定（0/1 接受、2..4 拒绝）。接受后双方写入 ch.kv 'mentor'；邀请方收到 0:74，自己收到 1:80 {1, 身份, 等级, 名字}；没有邀请回 {0}（A12 MentorRegistry::Reply，简化）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('mentor').reply(s, pkt.u8());
}
