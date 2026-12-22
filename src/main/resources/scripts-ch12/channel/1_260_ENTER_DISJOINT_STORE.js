// @kind protocol
// @scope channel
// @cls 1
// @id 260
// @name ENTER_DISJOINT_STORE
// @title 进入分解店
// @category 副职业
// @desc A12：u16 店主 actor。回 1:260 {1, u8 分解机等级, u32 手续费, u32 耐久}；店不存在 {0, 19}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const w = require('expert').enterStore(pkt.u16());
  s.reply(260, w || writer().u8(0).u8(19));
}
