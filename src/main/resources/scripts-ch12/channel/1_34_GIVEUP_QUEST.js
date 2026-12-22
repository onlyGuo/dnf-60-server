// @kind protocol
// @scope channel
// @cls 1
// @id 34
// @name GIVEUP_QUEST
// @title 放弃任务
// @category 任务
// @desc 请求（DNF.exe 0x5A4DD1）：u16 cmd(34) + u16 任务。删除进行中记录，回 1:34：u8 1 + u16 任务（C# HandleQuestAbandon），再差量刷新 0:21。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.remaining() < 4) return;
  const cmd = pkt.u16();
  if (cmd !== P.C2S.GIVEUP_QUEST) return;
  const questId = pkt.u16();
  if (questId) require('quests').abandon(s, questId);
  s.reply(P.C2S.GIVEUP_QUEST, writer().u8(1).u16(questId));
  require('quests').sendQuestList(s);
}
