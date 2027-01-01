// @kind protocol
// @scope channel
// @cls 1
// @id 27
// @name COMPOUND
// @title 设计图制作
// @category 商业
// @desc A12 Handle_COMPOUND（C# 无）：u32 来源（mode 0 = 设计图槽位，mode 1 = 设计图编号）+ u8 mode + u16 次数（A12 客户端后面还有不透明尾部，忽略）。规则 compound.make。成功回 1:27：u8 1 + u8 消耗条数 + [有金币时 (u8 0, u16 0, u32 金币)] + N×(u8 空间, u16 槽位, u32 扣除数) + u8 产物条数 + N×(u16 槽位, u32 物品, u32 本次数量, u8 增幅类型, u16 增幅数值, u8 0, u16 0)，再发 0:14；失败 {0, 17 / 10 / 4}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const inv = require('inventory');
  const source = pkt.u32(), mode = pkt.u8(), count = pkt.u16();
  const r = require('compound').make(s, source, mode, count);
  if (!r.ok) { s.reply(27, writer().u8(0).u8(r.error)); return; }
  const w = writer().u8(1).u8(r.consumed.length + (r.cost ? 1 : 0));
  if (r.cost) w.u8(0).u16(0).u32(r.cost);
  for (const c of r.consumed) w.u8(c.space).u16(c.slot).u32(c.count);
  w.u8(r.delivered.length);
  for (const d of r.delivered) w.u16(d.slot).u32(d.itemId).u32(d.count).u8(d.row.amplifyType || 0).u16(d.row.amplifyValue || 0).u8(0).u16(0);
  s.reply(27, w);
  if (mode===1) require('fatigue').apSpecial(s,'recipe',source);
  const rows = r.delivered.map(d => d.row);
  for (const c of r.consumed) rows.push(inv.liveRow(s, inv.SPACE.BAG, c.slot) || { slot: c.slot, itemId: 0, count: 0 });
  inv.sendChanged(s, rows, r.cost > 0);
}