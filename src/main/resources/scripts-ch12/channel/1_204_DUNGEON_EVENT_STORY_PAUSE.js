// @kind protocol
// @scope channel
// @cls 1
// @id 204
// @name DUNGEON_EVENT_STORY_PAUSE
// @title 副本剧情暂停
// @category 副本
// @desc 请求：u8 暂停（0/1）+ u8 阶段（0/1）。副本中向本次运行全部成员发 0:183 {u16 actor, u8 暂停}（A12 Handle_DUNGEON_EVENT_STORY_PAUSE）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const pause = pkt.u8();
  const phase = pkt.u8();
  require('combat').storyPause(s, pause, phase);
}
