// @kind protocol
// @scope channel
// @cls 1
// @id 102
// @name COMPOUND_AVATAR
// @title 时装合成
// @category 时装
// @desc A12 Handle_COMPOUND_AVATAR（C# 无）。未实现：合成表为各职业 etc/CompoundAvatar_*.etc，请求格式未移植。统一回 1:102 {0, 17}（客户端解除等待），并记录请求十六进制便于以后补全。回包成功格式（A12）：u8 1 + u8 消耗数 + N×(u8 空间 + u16 槽位 + u32 数量) + u16 结果槽 + u32 物品 + u32 剩余秒数 + u16 耐久 + u32 30 + 插槽。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  log.warn('时装合成未实现', pkt.hex());
  s.reply(102, writer().u8(0).u8(17));
}