// @kind protocol
// @scope channel
// @cls 1
// @id 76
// @name CALL_GUILD_LEVEL_UP
// @title 公会升级
// @category 公会
// @desc 请求：空。会长；公会经验 ≥ [guild levelup cost] 下一级经验，会长支付金币。成功 1:76 {1}、0:14 金币、全体刷新；失败 {0, 错误}（34 不在公会、36 非会长、3 经验不足/满级、31 金币不足）。A12 UpgradeGuild 细节未提供，规则为本服简化。

function handle(s, pkt) {
  if (!s.ch) return;
  require('guild').levelUp(s);
}
