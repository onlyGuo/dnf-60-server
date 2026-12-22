// @kind protocol
// @scope channel
// @cls 1
// @id 90
// @name COMPLETE_PRIVATE_STORE
// @title 完成摆摊
// @category 个人商店
// @desc A12 PrivateStores::Complete：u32 标题长度(1..40) + 标题 + u8 件数(1..14) + N×(u16 摊位格 + u32 单价 + u8 空间(0) + u16 背包槽 + u32 数量)。登记摊位并向同区域发 0:81 {u16 actor, lenStr 标题}。成功回 1:90 {1}；失败 {0,3}。锁定/任务/封装/时限物品不能摆。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const err = require('privatestore').complete(s, pkt);
  s.reply(90, err ? writer().u8(0).u8(err) : writer().u8(1));
}
