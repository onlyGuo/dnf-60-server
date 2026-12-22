// @kind protocol
// @scope channel
// @cls 1
// @id 259
// @name UPGRADE_DISJOINT_MACHINE
// @title 升级分解机
// @category 副职业
// @desc A12 Handle_EXPERT_MANAGEMENT：空请求。分解师分解机等级 +1（最高 10），费用 10000×当前等级。成功回 1:259 {1, u32 金币, u32 等级}；失败 {0, 19 / 13 / 10}。

function handle(s, pkt) {
  s.reply(259, require('expert').manage(s, 259));
}
