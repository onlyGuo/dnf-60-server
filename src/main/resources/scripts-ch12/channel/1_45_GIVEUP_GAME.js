// @kind protocol
// @scope channel
// @cls 1
// @id 45
// @name GIVEUP_GAME
// @title 放弃副本
// @category 副本
// @desc 请求：空。回 1:45 {1}；6 级以上、非教程、Boss 未死、当前房间还有怪物时虚弱降到 10（C# HandleGiveUpDungeon，[weakness exempt] 副本除外），然后回城（0:9 解散、0:24、0:2、0:2、0:33、0:36、0:19、0:13、0:21、0:136）。

function handle(s, pkt) {
  require('dungeon').giveUp(s);
}
