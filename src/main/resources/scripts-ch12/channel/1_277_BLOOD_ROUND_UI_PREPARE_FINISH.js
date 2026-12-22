// @kind protocol
// @scope channel
// @cls 1
// @id 277
// @name BLOOD_ROUND_UI_PREPARE_FINISH
// @title 祭坛回合准备完成
// @category 副本
// @desc 请求：空（A12 要求全 0）。无限祭坛副本中由队长（或单人）发起，发 0:229 {u8 回合, u32 倒计时 ms}（A12）。倒计时取固定 5000ms（未确认）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('altar').prepareFinish(s, pkt);
}
