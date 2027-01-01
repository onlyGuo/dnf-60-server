// @kind protocol
// @scope channel
// @cls 1
// @id 179
// @name TRY_ENCHANT
// @title 附魔师附魔
// @category 副职业
// @desc A12 取消为无回包。当前 ch12 专业配方都有产物，适用 270 学习、257 制作、290 成品附魔。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  // ReadTryEnchantRequest allows a one-byte cancellation or a 16-byte zero-padded body.
  const len = pkt.remaining();
  if ((len === 1 || len === 16) && pkt.u8() === 2) {
    while (pkt.remaining()) if (pkt.u8() !== 0) { s.reply(179, writer().u8(0).u8(17)); return; }
    return;
  }
  // Mode 0 requires a zero-product recipe. Mode 1 has no verified trade implementation.
  s.reply(179, writer().u8(0).u8(17));
}
