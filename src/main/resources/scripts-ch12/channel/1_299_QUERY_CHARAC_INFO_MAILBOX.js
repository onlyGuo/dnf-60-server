// @kind protocol
// @scope channel
// @cls 1
// @id 299
// @name QUERY_CHARAC_INFO_MAILBOX
// @title 查询收件人
// @category 邮件
// @desc A12（C# 无）：lenStr 角色名(<30)。回 1:299：u8 1 + lenStr 名字 + u16 等级 + u8 职业 + u8 转职 + u8 1；名字无效 {0,2}、不存在 {0,21}、自己 {0,7}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const name = require('proto').readLenStr(pkt, 29);
  if (!name) { s.reply(299, writer().u8(0).u8(2)); return; }
  const c = require('mail').findRecipient(name);
  if (!c) { s.reply(299, writer().u8(0).u8(21)); return; }
  if (Number(c.id) === s.ch.id) { s.reply(299, writer().u8(0).u8(7)); return; }
  s.reply(299, writer().u8(1).lenStr(String(c.name)).u16(Number(c.level)).u8(Number(c.job)).u8(Number(c.grow_type)).u8(1));
}