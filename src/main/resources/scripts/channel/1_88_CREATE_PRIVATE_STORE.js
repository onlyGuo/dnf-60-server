// @kind protocol
// @scope channel
// @cls 1
// @id 88
// @name CREATE_PRIVATE_STORE
// @title 开始摆摊
// @category 个人商店
// @desc A12 PrivateStores::Create（C# 无）：进入摆摊设置（城镇、不在副本）。成功回 1:88 {1}；失败 {0,3}。请求体未解析。

function handle(s, pkt) {
  const err = require('privatestore').create(s);
  s.reply(88, err ? writer().u8(0).u8(err) : writer().u8(1));
}
