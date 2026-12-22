// @kind protocol
// @scope channel
// @cls 1
// @id 7
// @name RETURN_SELECT_CHARACTER
// @title 返回选择角色
// @category 角色
// @desc 离开城镇（0:6 通知同频道）、停止虚弱定时器、吊销 GM 令牌、保存并卸载角色，回 1:7 {1}（C#；A12 为 {1,0}）并下发 0:2 选角列表。

function handle(s, pkt) {
  const P = require('proto');
  if (s.ch) {
    try { require('social').onLeaveGame(s); } catch (e) { log.error('社交下线钩子出错', e); }
    try { require('party').leave(s); } catch (e) { log.error('离队钩子出错', e); }
    require('town').leave(s);
    require('fatigue').stopTownTicker(s);
    require('gm').revokeAuth(s);
    s.clearTimers();
    s.data.inDungeon = false;
    s.unselectCharacter();
  }
  s.reply(P.C2S.RETURN_SELECT_CHARACTER, writer().u8(1).u8(0));
  require('charlist').send(s, 2);
}
