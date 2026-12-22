// @kind protocol
// @scope channel
// @cls 1
// @id 62
// @name SET_PVP_MAP_INDEX
// @title 决斗地图
// @category 决斗
// @desc 请求：u16 地图序号（etc/pvpmapbasicdata.etc [pvp map order] 下标，0 随机）。房主才能改（8），0:42 房间状态发给本频道。失败 1:62 {0, 错误}（A12 SetMap）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const code = require('pvp').request(s, 'map', { map: pkt.u16() }, 62);
  if (code > 0) s.reply(62, writer().u8(0).u8(code));
}
