// @kind protocol
// @scope channel
// @cls 1
// @id 298
// @name MAILBOX_SEND_MULTI
// @title 发送多附件邮件
// @category 邮件
// @desc A12 MAILBOX_SEND_MULTI：同 97，金币后多一个 u8 件数(2..10)，每件附件拆成一封邮件（第一封带金币和正文）。回包同 97（1:298）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('mail').handleSend(s, pkt, true, 298);
}