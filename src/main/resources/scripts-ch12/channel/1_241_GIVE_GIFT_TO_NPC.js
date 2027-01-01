// @kind protocol
// @scope channel
// @cls 1
// @id 241
// @name GIVE_GIFT_TO_NPC
// @title NPC 送礼
// @category NPC
// @desc A12 Handle_GIVE_GIFT_TO_NPC（C# 无）：u16 NPC + u8 空间(0) + u16 槽位 + u32 物品 + u32 数量。好感度持久化在 ch.kv npcFavor（规则简化，见 npcgift 库）。成功回 1:241（A12 格式，见 npcgift.give），再发 0:14 与 0:208 好感度列表；失败 {0, 17 / 19}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const npc = pkt.u16(), wire = pkt.u8(), slot = pkt.u16(), item = pkt.u32(), count = pkt.u32();
  const g = require('npcgift');
  const r = g.give(s, npc, wire, slot, item, count);
  if (!r.ok) { s.reply(241, writer().u8(0).u8(r.error)); return; }
  s.reply(241, r.reply);
  require('fatigue').apEvent(s,11,npc);
  require('inventory').sendChanged(s, r.rows);
  g.sendFavor(s);
}
