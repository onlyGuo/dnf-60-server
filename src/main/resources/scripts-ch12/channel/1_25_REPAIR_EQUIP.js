// @kind protocol
// @scope channel
// @cls 1
// @id 25
// @name REPAIR_EQUIP
// @title 修理装备
// @category 商业
// @desc 请求（C# HandleRepairEquip）：u8 空间（0 背包 / 3 穿戴）+ u16 槽位（0xFFFF = 该空间全部）+ u16 商店编号。费用见 shop.repairCostOf（PVF repairCostAt，按强化等级倍率；为 0 时用 C# 内联公式）。成功回 1:25（DNF_test.exe 0x41448F）：u8 1 + u32 金币 + u8 空间 + u16 槽位；失败 {0,1} 无需修理 / {0,2} 金币不足。修穿戴栏后补发 0:2 mode 1 属性（耐久显示）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  if (!s.ch) { s.reply(P.C2S.REPAIR_EQUIP, writer().u8(0).u8(1)); return; }
  const wire = pkt.u8();
  const slot = pkt.u16();
  const r = require('shop').repair(s, wire, slot);
  if (!r.ok) { s.reply(P.C2S.REPAIR_EQUIP, writer().u8(0).u8(r.error)); return; }
  s.reply(P.C2S.REPAIR_EQUIP, writer().u8(1).u32(require('inventory').gold(s)).u8(wire).u16(slot));
  if (r.worn) require('charstats').send(s);
  log.info('修理', r.count, '件，花费', r.cost);
}