// @kind protocol
// @scope channel
// @cls 1
// @id 99
// @name MAILBOX_OPEN
// @title 打开邮箱
// @category 邮件
// @desc 请求：空。先按开关自动领取 GM 邮件（mail.autoClaimGm，缺省开，保持旧行为；关闭后 GM 邮件留在邮箱里手动领取），再下发本会话未下发过的前 20 封：0:97 列表（mail.buildList，A12 BuildMailList 格式）+ 1:99 {1, u16 剩余}。C# 只有空邮箱桩 0:97 {1, u16 0} + 1:99 {1}，有内容的格式以 A12 为准（未在 DNF_test.exe 实测）。

function handle(s, pkt) {
  if (!s.ch) { s.notify(97, writer().u8(0).u8(1).u16(0).u16(0)); s.reply(99, writer().u8(1).u16(0)); return; }
  const mail = require('mail');
  const inv = require('inventory');
  const r = mail.claimGmMails(s);
  if (r.rows.length) inv.sendDelta(s, r.rows);
  if (r.gold > 0) inv.sendDelta(s, [inv.goldRow(s)]);
  mail.openMailbox(s);
}