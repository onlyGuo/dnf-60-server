// @kind protocol
// @scope channel
// @cls 1
// @id 235
// @name SAVE_GAME_OPTION_2_CN
// @title 保存键位（国服）
// @category 设置
// @desc DNF_test.exe 的键位保存号（C# SAVE_GAME_OPTION_2_CN）：u32 长度 + 键位字节（实测 92 字节）。存入 s.account.settings.keyBindings（账号级），登录时 0:187 原样下发，不回包。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!require('settings').saveKeys(s, pkt)) log.warn('键位格式不符，len=' + pkt.length());
}
