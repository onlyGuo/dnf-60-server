// @kind protocol
// @scope channel
// @cls 1
// @id 101
// @name QUICK_JOIN_ROOM
// @title 决斗快速加入
// @category 决斗
// @desc 请求：u8 0。进入本频道有空位、无密码、等待中的房间，没有则新建（标题 1）；成功先回 1:101 {1}，其余同 53/54（A12 QuickJoin）。失败 1:101 {0, 错误}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const code = pkt.u8() !== 0 ? 19 : require('pvp').quickJoin(s);
  if (code > 0) s.reply(101, writer().u8(0).u8(code));
}
