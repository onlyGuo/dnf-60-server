// @kind protocol
// @scope channel
// @cls 1
// @id 153
// @name CHANGE_TUTORIAL_FLAG
// @title 新手引导标志
// @category 新手
// @desc 请求：u32 标志编号 + u8 值。值非 0 且编号 ≤250 时写入 ch.flags 'tutorial'（去重），新增时差量刷新 0:21。回 1:153 {1, 0}（u8 1 + u8 奖励数 0）。标志 31（教程结束）：回到赛丽亚房间、1016 可交付等，见 tutorial.finish（C# HandleChangeTutorialFlag）。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.ch) return;
  pkt = P.a12Decrypt(pkt);
  const flagId = pkt.u32();
  const val = pkt.remaining() > 0 ? pkt.u8() : 1;
  const tut = require('tutorial');
  const added = val !== 0 && tut.setFlag(s.ch, flagId);
  log.info('A12 CHANGE_TUTORIAL_FLAG flag=' + flagId + ' val=' + val + ' added=' + added + ' inDungeon=' + !!s.data.inDungeon);
  if (added) require('quests').sendQuestList(s);
  s.reply(P.C2S.CHANGE_TUTORIAL_FLAG, writer().u8(1).u8(0));
  if (flagId === tut.FLAG_FINISH && val !== 0 && s.data.inDungeon) tut.finish(s);
}
