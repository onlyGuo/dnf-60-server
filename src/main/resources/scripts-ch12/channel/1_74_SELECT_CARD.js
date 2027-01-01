// @kind protocol
// @scope channel
// @cls 1
// @id 74
// @name SELECT_CARD
// @title 翻牌
// @category 副本
// @desc 请求：u8 类型（0 免费、1 黄金）+ u8 下标 0..3。回 1:74 {1 + 4×(免费归属, 黄金归属, 选中的黄金卡 u8 2 + 两条记录 [0, 金币] [物品, 数量])}；黄金卡扣费并入包（0:13）。两张都翻开后启动 60s 自动回城（C# HandleSelectRewardCard）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (pkt.remaining() < 2) {
    s.reply(74, writer().u8(0).u8(19));
    return;
  }
  const type = pkt.u8();
  const idx = pkt.u8();
  require('settlement').selectCard(s, type, idx);
}
