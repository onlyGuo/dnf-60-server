// @kind protocol
// @scope channel
// @cls 1
// @id 19
// @name MOVE_ITEMSPACE
// @title 移动物品（背包/穿戴/仓库/金库）
// @category 物品
// @desc 请求（C# HandleMoveItem ≥14 字节分支 = A12 22 字节）：u8 源空间 + u16 源槽 + u32 源物品 + u32 数量 + u8 目标空间 + u16 目标槽 + u32 目标物品。空间：0 背包、3 穿戴栏、2 个人仓库（A12 cargo）、12 账号金库（未确认）、4 交易栏（交给 trade 库）。规则见 cargo.move（交换/拆分/合并/穿戴校验）。成功回 1:19：u8 1 + u8 源空间 + u16 源槽 + u32 数量 + u8 目标空间 + u16 目标槽（穿戴/卸下固定写成 (0,背包槽)↔(3,穿戴槽)，C# 0x413140）；失败 {0, 0x15, 源空间, 目标空间}（A12）。涉及穿戴栏时按 C# 下发 0:2 mode 0 外观 + 0:2 mode 1 属性 + 城镇 0:33，并把外观推给同频道玩家。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch) return;
  // 交易栏（space 4）由社交脚本 trade 库处理（A12 Handle_TRADE_MOVE）；库不存在时忽略
  let trade = null;
  try { trade = require('trade'); } catch (e) { trade = null; }
  if (trade && typeof trade.handleMove === 'function' && trade.handleMove(s, pkt)) return;
  pkt.seek(0);
  const cargo = require('cargo');
  const m = cargo.readMove(pkt);
  const r = cargo.move(s, m);
  if (!r.ok) {
    s.reply(P.C2S.MOVE_ITEMSPACE, writer().u8(0).u8(0x15).u8(m.srcWire).u8(m.dstWire));
    return;
  }
  s.reply(P.C2S.MOVE_ITEMSPACE, writer().u8(1).u8(r.srcWire).u16(r.srcSlot).u32(Math.max(1, r.count))
    .u8(r.dstWire).u16(r.dstSlot));
  if (r.worn) require('equip').refresh(s);
}