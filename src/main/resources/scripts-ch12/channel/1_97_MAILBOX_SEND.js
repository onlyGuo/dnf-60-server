// @kind protocol
// @scope channel
// @cls 1
// @id 97
// @name MAILBOX_SEND
// @title 发送邮件
// @category 邮件
// @desc A12 Handle_MAILBOX_SEND（C# 无）：lenStr 收件人 + u32 金币 + 1×(u8 空间 + u16 槽位 + u32 物品(0 = 无附件) + u32 数量) + lenStr 正文 + u32 0。扣附件、金币与邮费（100 + 附件×1000 + min(10000, 金币×5%)），锁定/任务/封装/时限物品不可邮寄。成功回 1:97 {1}，再发 0:14；失败 {0, 17 / 19 收件人不存在 / 7 寄给自己 / 23 物品不可邮寄 / 10 金币不足}。收件人在线时推送 0:99。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  require('mail').handleSend(s, pkt, false, 97);
}