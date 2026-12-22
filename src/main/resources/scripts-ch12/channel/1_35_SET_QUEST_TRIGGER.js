// @kind protocol
// @scope channel
// @cls 1
// @id 35
// @name SET_QUEST_TRIGGER
// @title 任务进度
// @category 任务
// @desc 请求（DNF.exe 0x5A4EC4 / 0x5A4FD1）：u16 cmd(35) + u16 任务 + u8 进度标志（0/16/32/64/1）。pvf.quests.applyProgressFlag 推进 trigger 并持久化（C# HandleQuestProgress），回 1:35：u8 1 + u16 任务 + u32 新 trigger，并差量刷新 0:21。已完成的非重复任务静默忽略。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch || pkt.remaining() < 5) return;
  const cmd = pkt.u16();
  if (cmd !== P.C2S.SET_QUEST_TRIGGER) return;
  const questId = pkt.u16();
  const flag = pkt.u8();
  let next = 0;
  if (questId) {
    next = require('quests').progress(s, questId, flag);
    if (next < 0) return;
    require('quests').sendQuestList(s);
  }
  s.reply(P.C2S.SET_QUEST_TRIGGER, writer().u8(1).u16(questId).u32(next));
}
