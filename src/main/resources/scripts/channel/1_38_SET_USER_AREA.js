// @kind protocol
// @scope channel
// @cls 1
// @id 38
// @name SET_USER_AREA
// @title 切换城镇/区域
// @category 城镇
// @desc 请求：u8 城镇 + u8 区域 + u16 x + u16 y + u8 方向。见 town.enterTown（C# HandleMoveArea + A12 Enter）：更新存档并回 0:24（自己 + 同区域玩家），旧/新区域玩家收到 0:23。C# 不发 1:38（A12 发 1:38 {0,0}），以 C# 为准。未知城镇（pvf.towns 中不存在）回 1:38 {0, 1}（A12）。

function handle(s, pkt) {
  const P = require('proto');
  if (!s.ch || P.inDungeon(s)) return;
  const village = pkt.remaining() >= 1 ? pkt.u8() : 1;
  const area = pkt.remaining() >= 1 ? pkt.u8() : 0;
  const x = pkt.remaining() >= 2 ? pkt.u16() : 785;
  const y = pkt.remaining() >= 2 ? pkt.u16() : 158;
  const dir = pkt.remaining() >= 1 ? pkt.u8() : 5;
  if (!pvf.towns.get(village)) {
    s.reply(P.C2S.SET_USER_AREA, writer().u8(0).u8(1));
    return;
  }
  require('town').enterTown(s, village, area, x, y, dir);
}
