// @kind protocol
// @scope channel
// @cls 1
// @id 40
// @name FINISH_LOADING
// @title 副本加载完成
// @category 副本
// @desc 请求：空。回 1:40 {1}，发 0:30（GameState 2→3，激活连击/评分 HUD）；当前房间已清且不是 Boss 房时补 0:225 开门（C#）。

function handle(s, pkt) {
  require('dungeon').finishLoading(s);
}
