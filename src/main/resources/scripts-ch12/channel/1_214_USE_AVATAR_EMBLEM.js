// @kind protocol
// @scope channel
// @cls 1
// @id 214
// @name USE_AVATAR_EMBLEM
// @title 时装镶嵌徽章
// @category 时装
// @desc A12 Handle_USE_AVATAR_EMBLEM（C# 无）：u16 时装槽 + u32 时装编号 + u8 0 + u8 条数 N + N×(u16 徽章槽 + u32 徽章编号 + u8 插槽序号)。成功回 1:214：u8 1 + u8 N + N×(u16 徽章槽 + u32 剩余数量)（A12：客户端直接设置数量），再发 0:14；失败 {0,17}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16(), key = pkt.u32();
  pkt.u8();
  const n = Math.min(5, pkt.u8());
  const entries = [];
  for (let i = 0; i < n; i++) entries.push({ slot: pkt.u16(), emblem: pkt.u32(), socket: pkt.u8() });
  const r = require('avatar').useEmblem(s, slot, key, entries);
  if (!r.ok) { s.reply(214, writer().u8(0).u8(r.error)); return; }
  const w = writer().u8(1).u8(r.used.length);
  for (const u of r.used) w.u16(u.slot).u32(u.left);
  s.reply(214, w);
  require('inventory').sendChanged(s, r.rows);
}