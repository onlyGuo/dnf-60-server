// @kind protocol
// @scope channel
// @cls 1
// @id 98
// @name MAILBOX_EXTRACT_ITEM
// @title 领取邮件附件
// @category 邮件
// @desc A12 Handle_MAILBOX（C# 无）：u32 邮件编号。附件（物品完整实例 + 金币）交易式放入背包，先把邮件标记已领取（防重复领取），背包满时撤销标记并回 {0,4}。成功先发 0:14（物品行 + 金币行），再回 1:98 {1, u32 邮件编号}；无效 {0,17}。GM 邮件同样可在这里领取。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const id = pkt.u32();
  const r = require('mail').claim(s, id);
  if (!r.ok) { s.reply(98, writer().u8(0).u8(r.error)); return; }
  require('inventory').sendChanged(s, r.rows, r.gold > 0);
  s.reply(98, writer().u8(1).u32(id));
  const ap=require('fatigue');
  if(ap.apNativeAfterMail)ap.apNativeAfterMail(s,id);
}