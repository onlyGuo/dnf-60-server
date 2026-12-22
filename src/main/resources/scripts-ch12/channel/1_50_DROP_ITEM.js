// @kind protocol
// @scope channel
// @cls 1
// @id 50
// @name DROP_ITEM
// @title 副本内丢弃物品
// @category 副本
// @desc 请求：i16 x + i16 y + u8 页签 + u16 槽位 + u32 数量（0 视为 1）+ u8 标志。从背包扣除，回 1:50 {1, 页签, u16 槽位, u32 数量}；载荷不足/不可丢回 {0, 0}（C# HandleDropItemInDungeon）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('drops').dropItem(s, pkt);
}
