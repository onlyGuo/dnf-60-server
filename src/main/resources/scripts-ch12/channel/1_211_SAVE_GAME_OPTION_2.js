// @kind protocol
// @scope channel
// @cls 1
// @id 211
// @name SAVE_GAME_OPTION_2
// @title 保存键位（A12）
// @category 设置
// @desc A12 键位保存号：u32 长度 + 键位字节（A12 为 154 字节）。存入 s.account.settings.keyBindings，不回包。DNF_test.exe 实际使用 235 号。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!require('settings').saveKeys(s, pkt)) log.warn('键位格式不符，len=' + pkt.length());
}
