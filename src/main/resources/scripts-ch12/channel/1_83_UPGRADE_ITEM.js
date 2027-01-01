// @kind protocol
// @scope channel
// @cls 1
// @id 83
// @name UPGRADE_ITEM
// @title 强化装备
// @category 强化
// @desc 请求（C# HandleUpgradeItem = A12）：u8 模式(0 普通；1 增幅强化 C# 不支持 → {0,19}) + u16 装备槽 + u32 装备编号 + u16 材料槽。规则 pvf.items.upgradeRule（etc/upgrade.etc：费用、失败率十万分率、失败惩罚 1 保持/2 降级 N 级/3 破碎，达到稀有度破碎等级必碎，稀有度最大等级）。破碎时删除装备并按分解规则给晶块（背包满整体回滚 {0,7}）。GM 必成次数：upgrade.grantGuarantee(s, n)。成功回 1:83 见 upgrade.upgradeReply，再发 0:14 金币行；失败 {0, 错误码}（17/19/4/199 锁定/22 材料/23 部位/13 上限/10 金币）。成功且达到公告等级时同频道广播 0:86（A12）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const req = { mode: pkt.u8(), slot: pkt.u16(), itemKey: pkt.u32(), matSlot: pkt.u16() };
  const up = require('upgrade');
  const inv = require('inventory');
  const r = up.upgrade(s, req);
  if (!r.ok) { s.reply(83, writer().u8(0).u8(r.error)); return; }
  s.reply(83, up.upgradeReply(r));
  require('fatigue').apEvent(s,12);
  inv.sendDelta(s, [inv.goldRow(s)]);
}