// @kind protocol
// @scope channel
// @cls 1
// @id 197
// @name AUCTION_SEARCH_BY_NO_ITEM_KEY
// @title 拍卖按条件搜索
// @category 拍卖
// @desc 请求（A12，12 字节）：u8 业务 + u32 偏移 + u16 分类 + u8 稀有度(6 不限) + u8 最低强化 + u8 最高强化 + u8 最低等级 + u8 最高等级（都为 0 不限）。回包号为 1:196（A12），格式同 196。按 A12 原生物品索引过滤分类。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 11) {
    s.reply(196, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const offset = pkt.u32();
  const category = pkt.u16();
  const rarity = pkt.u8(), minUp = pkt.u8(), maxUp = pkt.u8(), minLevel = pkt.u8(), maxLevel = pkt.u8();
  require('auction').search(s, { offset, category, rarity, minUp, maxUp: maxUp || 31, minLevel, maxLevel });
}
