// @kind protocol
// @scope channel
// @cls 1
// @id 179
// @name TRY_ENCHANT
// @title 附魔师附魔
// @category 副职业
// @desc A12 Handle_TRY_ENCHANT（C# 无，附魔师副职）。未实现（A12 附魔配方与成功率规则未移植），统一回 1:179 {0, 17} 并记录请求。请求格式（A12 ReadTryEnchantRequest）：u8 模式(0..2) + [模式 0/1：u32 配方 + u8 条数 + N×(u8 空间 + u16 槽位)]。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  log.warn('附魔师附魔未实现', pkt.hex());
  s.reply(179, writer().u8(0).u8(17));
}
