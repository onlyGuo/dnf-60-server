// @kind protocol
// @scope channel
// @cls 1
// @id 270
// @name LEARN_EXPERT_RECIPE
// @title 学习副职配方
// @category 副职业
// @desc A12 Handle_EXPERT_RECIPE（C# 无）：u32 配方编号 + u16 槽位。有副职业且配方未学过时扣掉配方书并记入 ch.kv expert.recipes；城镇共享特效道具（[shared effect] 1）同样走这里，扣 1 个并向同区域发 0:233 {u16 actor, u32 物品}。成功回 1:270 {1, u16 槽位}，再发 0:14 与 0:219；失败 {0, 1}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const recipeId = pkt.u32(), slot = pkt.u16();
  const ex = require('expert');
  const r = ex.learn(s, recipeId, slot);
  if (!r.ok) { s.reply(270, writer().u8(0).u8(1)); return; }
  s.reply(270, writer().u8(1).u16(slot));
  const inv = require('inventory');
  inv.sendChanged(s, [inv.liveRow(s, inv.SPACE.BAG, slot) || { slot, itemId: 0, count: 0 }]);
  if (!r.effect) ex.sendInfo(s);
}
