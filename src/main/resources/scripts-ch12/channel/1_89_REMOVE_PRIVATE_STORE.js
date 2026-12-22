// @kind protocol
// @scope channel
// @cls 1
// @id 89
// @name REMOVE_PRIVATE_STORE
// @title 收摊
// @category 个人商店
// @desc A12 PrivateStores::Close：空请求。注销摊位并向同区域发 0:81（标题长度 0）。回 1:89 {1}；没有摊位 {0,3}。

function handle(s, pkt) {
  s.reply(89, require('privatestore').close(s) ? writer().u8(1) : writer().u8(0).u8(3));
}
