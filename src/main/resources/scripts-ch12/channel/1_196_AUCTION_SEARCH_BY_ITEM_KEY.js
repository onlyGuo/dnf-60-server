// @kind protocol
// @scope channel
// @cls 1
// @id 196
// @name AUCTION_SEARCH_BY_ITEM_KEY
// @title 拍卖按物品搜索
// @category 拍卖
// @desc 请求（A12）：u8 业务 + u32 偏移 + u8 最低强化 + u8 最高强化 + u8 物品数(1..20) + u16 分类 + N×u32 物品编号。回 1:196 {1, 0, u32 总数, u16 本页数, 行…}（每页 60，行格式见 lib/auction.rowsBody）；参数非法 {0, 151, 0}。按 A12 原生物品索引过滤分类。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  // A12 普通拍卖为 0。金币寄售使用独立窗口，不能复用普通拍卖订单。
  const market = pkt.remaining() ? pkt.u8() : -1;
  if (market !== 0 || pkt.remaining() < 9) {
    s.reply(196, writer().u8(0).u8(151).u8(market === 1 ? 1 : 0));
    return;
  }
  const offset = pkt.u32(), minUp = pkt.u8(), maxUp = pkt.u8(), n = pkt.u8();
  const category = pkt.u16();
  if (!n || n > 20 || pkt.remaining() < n * 4 || minUp > maxUp || maxUp > 31) { s.reply(196, writer().u8(0).u8(151).u8(0)); return; }
  const items = [];
  for (let i = 0; i < n; i++) items.push(pkt.u32());
  require('auction').search(s, { offset, category, minUp, maxUp, items });
}
