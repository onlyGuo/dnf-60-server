// @kind protocol
// @scope channel
// @cls 1
// @id 36
// @name FINISH_QUEST
// @title 完成任务
// @category 任务
// @desc 请求（DNF_test.exe sub_55D590）：u16 任务 + i16 选择奖励下标（0xFFFF=-1）+ u16 重复次数（≥1，仅可重复任务）。见 quests.complete：标记完成、扣 [seeking] 道具、经验/金币/物品/选择奖励/转职，回 1:36 后发 0:37、升级时属性/虚弱/技能、金币变化 0:13，最后强制刷新 0:21（问题 #11）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch || pkt.remaining() < 2) return;
  const questId = pkt.u16();
  const sel = pkt.remaining() >= 2 ? pkt.i16() : -1;
  const rep = pkt.remaining() >= 2 ? pkt.u16() : 1;
  if (!questId) return;
  require('quests').complete(s, questId, sel, rep || 1);
}
