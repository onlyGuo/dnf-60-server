// @kind protocol
// @scope channel
// @cls 1
// @id 257
// @name COMPOUND_ITEM_BY_EXPERT_JOB
// @title 副职制作
// @category 副职业
// @desc A12 Handle_EXPERT_RECIPE 制作分支（C# 无）：u32 配方编号 + u8 次数。按设计图 [int data] 扣材料与金币、给产物（附魔师按专业表判定，其他职业维持原逻辑）。成功回 1:257：u8 1 + u8 产物数 + N×(u32 物品 + u32 数量) + u32 成功次数 + u32 失败次数 + u8 消耗数 + N×(u8 空间 + u16 槽位 + u32 数量) + u8 0，再发 0:14；失败 {0, 21 / 10 / 4}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch || s.closed) return;
  const enchanter = Number(s.ch.expertJob) === 1;
  if (enchanter && ![16,5].includes(pkt.remaining())) {
    s.reply(257,writer().u8(0).u8(21)); return;
  }
  const recipeId = pkt.u32();
  const rawCount = pkt.u8(), count = enchanter ? rawCount : (rawCount || 1);
  if (enchanter) {
    while (pkt.remaining()) if (pkt.u8() !== 0) { s.reply(257,writer().u8(0).u8(21)); return; }
  }
  const inv = require('inventory');
  const r = require('expert').produce(s, recipeId, count);
  if (!r.ok) { s.reply(257, writer().u8(0).u8(r.error)); return; }
  const w = writer().u8(1).u8(r.products.length);
  for (const p of r.products) w.u32(p.itemId).u32(p.count);
  w.u32(r.successes).u32(r.failures).u8(r.consumed.length);
  for (const c of r.consumed) w.u8(c.space).u16(c.slot).u32(c.count);
  w.u8(0);
  s.reply(257, w);
  if (r.successes>0 && [2,4].includes(Number(s.ch.expertJob))) require('fatigue').apEvent(s,Number(s.ch.expertJob)===2?29:30);
  const rows = r.delivered.map(d => d.row);
  for (const c of r.consumed) rows.push(inv.liveRow(s, inv.SPACE.BAG, c.slot) || { slot: c.slot, itemId: 0, count: 0 });
  inv.sendChanged(s, rows, true);
  if (r.enchanter) {
    require('expert').sendInfo(s);
    require('charlist').send(s, 0);
    require('skills').sendSkillList(s);
    require('quests').sendQuestList(s, true);
  }
}
