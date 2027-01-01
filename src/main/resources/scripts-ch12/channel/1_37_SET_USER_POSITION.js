// @kind protocol
// @scope channel
// @cls 1
// @id 37
// @name SET_USER_POSITION
// @title 城镇移动
// @category 城镇
// @desc 请求：u16 x + u16 y + u8 方向（+ u16 速度，A12）。更新坐标与方向（处理结束自动落库），同区域玩家收到 0:22（A12 TownPresence::Move）。不回包（C# HandleTownMove）。副本中忽略。

function handle(s, pkt) {
  const r = require('proto').a12Decrypt(pkt);
  if (!s.ch || r.remaining() < 4 || require('proto').inDungeon(s)) return;
  const x = r.u16(), y = r.u16();
  const dir = r.remaining() > 0 ? r.u8() : s.ch.direction;
  const speed = r.remaining() >= 2 ? r.u16() : 0;
  require('town').move(s, x, y, dir, speed);
  // A12 的两个字节依次为业务和开关。每次选角同步一次，避免重复提示。
  if (s.data.auctionPendingCid === Number(s.ch.id)) {
    s.notify(require('social').S2C.AUCTION_SERVICE_STATE, writer().u8(0).u8(1));
    s.data.auctionPendingCid = null;
  }
}
