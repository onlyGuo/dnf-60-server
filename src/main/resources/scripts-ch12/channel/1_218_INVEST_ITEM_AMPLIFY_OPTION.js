// @kind protocol
// @scope channel
// @cls 1
// @id 218
// @name INVEST_ITEM_AMPLIFY_OPTION
// @title 装备增幅
// @category 强化
// @desc A12 Handle_INVEST_ITEM_AMPLIFY_OPTION（C# 无）：u8 模式(0 增幅 / 1 重新增幅) + u16 装备槽 + u32 装备编号 + u16 材料槽 + u32 材料编号。规则 etc/amplifyitem.etc（[invest option]/[reinvest option] 材料→属性类型与数量，数值 = [option data] 基础值 × [rarity weight]）；要求 55 级以上、稀有及以上、满耐久、未强化（+0）、非时限。成功回 1:218：u8 1 + u8 模式 + u16 材料槽 + u32 材料剩余 + u16 装备槽 + u8 增幅类型 + u16 增幅数值（客户端原地修改，不重建背包）；失败 {0, 17/19/199/8/22/20/21/18/23}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const req = { mode: pkt.u8(), slot: pkt.u16(), key: pkt.u32(), matSlot: pkt.u16(), matKey: pkt.u32() };
  const r = require('upgrade').amplify(s, req);
  if (!r.ok) { s.reply(218, writer().u8(0).u8(r.error)); return; }
  s.reply(218, writer().u8(1).u8(r.mode).u16(r.matSlot).u32(r.matLeft).u16(r.slot).u8(r.type).u16(r.value));
}