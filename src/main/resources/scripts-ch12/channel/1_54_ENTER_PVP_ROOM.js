// @kind protocol
// @scope channel
// @cls 1
// @id 54
// @name ENTER_PVP_ROOM
// @title 进入决斗房
// @category 决斗
// @desc 请求（A12 ReadPvpJoin）：u16 房间号 + u8 有密码 + [u32 长度 + 密码]。成功：0:41（该房间）、0:43 座位（本频道）、1:54 {1, 8×u8 准备}、0:23（区域 254）；失败 1:54 {0, 错误}（4 房间不存在/满、6 密码错、19 状态不允许）。由房间所有者线程执行（lib/pvp）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const room = pkt.u16();
  const hasPassword = pkt.u8();
  const password = hasPassword === 1 ? require('proto').readLenStr(pkt, 8) : '';
  const code = hasPassword > 1 || password === null ? 19 : require('pvp').join(s, room, password, 54);
  if (code > 0) s.reply(54, writer().u8(0).u8(code));
}
