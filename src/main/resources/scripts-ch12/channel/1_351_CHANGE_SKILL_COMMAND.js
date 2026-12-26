// @kind protocol
// @scope channel
// @cls 1
// @id 351
// @name CHANGE_SKILL_COMMAND
// @title 锁定或修改技能手搓指令
// @category 技能
// @desc 2011 国服 A12 技能窗口变更/锁定技能搓招指令请求（DNF.exe 0x005C18B0），回 1:351（0x00425F20）：u8 1 释放客户端挂起标志并提交指令状态。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  s.reply(351, writer().u8(1));
}
