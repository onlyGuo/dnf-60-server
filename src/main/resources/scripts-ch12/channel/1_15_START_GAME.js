// @kind protocol
// @scope channel
// @cls 1
// @id 15
// @name START_GAME
// @title 进入地下城选择
// @category 副本
// @desc 请求：空。记录进图前城镇位置（回城点），回 1:15 {0, 0x15}（A12：安全空分支，不弹疲劳提示）；已完成教程时再发 0:9 队伍、0:26 房主、0:27 进入选择界面（C# HandlePacket15）。组队时只有队长发起，全队收到 0:3/0:26/0:27（A12 BeginSelection）。

function handle(s, pkt) {
  log.info('A12 START_GAME tutorialDone=' + (s.ch ? s.ch.tutorialDone : -1));
  require('dungeon').openSelect(s);
}
