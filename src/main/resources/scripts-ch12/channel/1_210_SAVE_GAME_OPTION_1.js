// @kind protocol
// @scope channel
// @cls 1
// @id 210
// @name SAVE_GAME_OPTION_1
// @title 保存游戏设置
// @category 设置
// @desc 请求：u32 48 + 48 字节设置（Act15 / ch12 为 24×int16）。存入 s.account.settings.gameOptions（账号级，自动落库），登录时由 0:187 下发。不回包。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!require('settings').saveOptions(s, pkt)) log.warn('游戏设置格式不符，len=' + pkt.length());
}
