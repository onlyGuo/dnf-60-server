// @kind protocol
// @scope channel
// @cls 1
// @id 274
// @name DIE_BLOOD_MONSTER
// @title 祭坛血怪死亡
// @category 副本
// @desc 请求：u8 数量 + N×u16 uid（A12 Handle_ALTAR 批量死亡）。只在无限祭坛副本中计数，不回包。波次/结算未移植。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('altar').bloodKills(s, pkt);
}
