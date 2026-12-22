// @kind protocol
// @scope channel
// @cls 1
// @id 86
// @name ENTER_PRIVATE_STORE
// @title 浏览摊位
// @category 个人商店
// @desc A12 PrivateStores::Browse：u16 店主 actor。回 1:86 见 privatestore.browse（A12 格式在件数字节处写 0，这里写实际件数，未实测）；摊位不存在 {0,3}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const w = require('privatestore').browse(s, pkt.u16());
  s.reply(86, w || writer().u8(0).u8(3));
}
