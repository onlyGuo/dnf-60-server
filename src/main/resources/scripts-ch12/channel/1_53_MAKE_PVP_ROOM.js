// @kind protocol
// @scope channel
// @cls 1
// @id 53
// @name MAKE_PVP_ROOM
// @title 创建决斗房
// @category 决斗
// @desc 请求（A12 ReadPvpCreate）：u8 标题编号（0 = 自定义）+ [标题 0 时 u32 长度 + 房名 ≤29] + u16 地图序号 + u8 有密码 + [u32 长度 + 密码 ≤8] + u8 练习。成功不回包（A12），房间列表 0:41 发给本频道，自己收到 0:23（区域 254）；失败回 1:53 {0, 错误}（19 非法/已在房间、4 无房间号）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const P = require('proto');
  const title = pkt.u8();
  let name = '';
  if (!title) name = P.readLenStr(pkt, 29);
  const map = pkt.u16();
  const hasPassword = pkt.u8();
  let password = '';
  if (hasPassword === 1) password = P.readLenStr(pkt, 8);
  const practice = pkt.u8();
  let code = 19;
  if (title <= 127 && (title || name) && name !== null && password !== null && hasPassword <= 1 && practice <= 1) {
    code = require('pvp').create(s, { title, name, map, password, practice: practice === 1 });
  }
  if (code > 0) s.reply(53, writer().u8(0).u8(code));
}
