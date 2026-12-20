// @kind protocol
// @scope channel
// @cls 1
// @id 258
// @name GIVEUP_EXPERT_JOB
// @title 放弃副职业
// @category 副职业
// @desc A12 Handle_EXPERT_MANAGEMENT：空请求。清空副职业、等级、经验与配方，放弃次数 +1。成功回 1:258 {1, u32 金币, u8 放弃次数}，再发 0:219；失败 {0,19}。

function handle(s, pkt) {
  s.reply(258, require('expert').manage(s, 258));
  require('expert').sendInfo(s);
}
