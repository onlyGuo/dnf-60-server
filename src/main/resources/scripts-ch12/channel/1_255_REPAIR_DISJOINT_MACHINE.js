// @kind protocol
// @scope channel
// @cls 1
// @id 255
// @name REPAIR_DISJOINT_MACHINE
// @title 修理分解机
// @category 副职业
// @desc A12 Handle_EXPERT_MANAGEMENT（C# 无）：空请求。分解师耐久修满，费用 (100 - 耐久)×100 金币。成功回 1:255 {1, u32 金币, u32 耐久}；失败 {0, 19 / 10}。

function handle(s, pkt) {
  s.reply(255, require('expert').manage(s, 255));
}
