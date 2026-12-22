// @kind protocol
// @scope channel
// @cls 1
// @id 87
// @name EXIT_PRIVATE_STORE
// @title 离开摊位
// @category 个人商店
// @desc A12 LeaveBrowser：空请求，回 1:87 {1}。

function handle(s, pkt) {
  s.data.pstoreBrowse = null;
  s.reply(87, writer().u8(1));
}
