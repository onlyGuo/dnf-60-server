// @kind protocol
// @scope channel
// @cls 1
// @id 33
// @name ACCEPT_QUEST
// @title 接受任务
// @category 任务
// @desc 请求（DNF.exe 0x5FE4D6）：u16 cmd(33) + u16 任务。见 quests.accept（C# HandleQuestAccept）：写入初始 trigger（非 0，接取时不会自动完成）、关联隐藏副本持久化解锁并推送 0:5（问题 #15）、发放 [depend give item]。回 1:33：u8 1 + u16 任务 + u32 trigger + u8 物品数 + N×(u16 槽位, u32 物品, u32 数量)；随后 0:21 差量刷新。已完成的非重复任务不回包只刷新列表（C#）。

function handle(s, pkt) {
  const P = require('proto');
  pkt = P.a12Decrypt(pkt);
  const quests = require('quests');
  if (!s.ch || pkt.remaining() < 4) return;
  const cmd = pkt.u16();
  if (cmd !== P.C2S.ACCEPT_QUEST) return;
  const questId = pkt.u16();
  if (!questId) return;
  const r = quests.accept(s, questId);
  if (!r.ok) {
    quests.sendQuestList(s);
    return;
  }
  if (r.dungeonUnlocked) quests.sendDungeonList(s);
  const given = r.given.slice(0, 250);
  const w = writer().u8(1).u16(questId).u32(r.trigger).u8(given.length);
  for (const g of given) w.u16(g.slot).u32(g.itemId).u32(g.count);
  s.reply(P.C2S.ACCEPT_QUEST, w);
  quests.sendQuestList(s);
}
