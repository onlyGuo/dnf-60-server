// @kind protocol
// @scope channel
// @cls 1
// @id 37
// @name SET_USER_POSITION
// @title 城镇移动
// @category 城镇
// @desc 请求：u16 x + u16 y + u8 方向（+ u16 速度，A12）。更新坐标与方向（处理结束自动落库），同区域玩家收到 0:22（A12 TownPresence::Move）。不回包（C# HandleTownMove）。副本中忽略。

function handle(s, pkt) {
  if (!s.ch || pkt.length() < 4 || require('proto').inDungeon(s)) return;
  const x = pkt.u16(), y = pkt.u16();
  const dir = pkt.remaining() > 0 ? pkt.u8() : s.ch.direction;
  const speed = pkt.remaining() >= 2 ? pkt.u16() : 0;
  require('town').move(s, x, y, dir, speed);
}
