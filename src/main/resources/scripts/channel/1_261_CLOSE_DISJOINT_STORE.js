// @kind protocol
// @scope channel
// @cls 1
// @id 261
// @name CLOSE_DISJOINT_STORE
// @title 关闭分解店
// @category 副职业
// @desc A12：空请求。注销分解店并向同区域发 0:231 {u16 actor}，回 1:261 {1}；没有开店 {0,19}。

function handle(s, pkt) {
  if (!s.ch) return;
  s.reply(261, require('expert').closeStore(s) ? writer().u8(1) : writer().u8(0).u8(19));
}
