// @kind protocol
// @scope channel
// @cls 1
// @id 16
// @name SELECT_DUNGEON
// @title 进入副本
// @category 副本
// @desc 请求：u16 副本 + u8 难度（0..3）+ u8 模式（A12，1 深渊）。

function handle(s, pkt) {
  if (!s.ch) return;
  pkt = require('proto').a12Decrypt(pkt);
  const dungeonId = pkt.u16();
  const difficulty = pkt.u8();
  const mode = pkt.u8();
  log.info('A12 SELECT_DUNGEON id=' + dungeonId + ' diff=' + difficulty + ' mode=' + mode);
  require('dungeon').enter(s, dungeonId, difficulty, mode);
}
