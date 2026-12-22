// @kind protocol
// @scope channel
// @cls 1
// @id 47
// @name USE_STACKABLE
// @title 使用消耗品
// @category 物品
// @desc 请求（C# HandleUseItem / A12）：u16 槽位 + u8 空间(0)。城镇、副本都走本脚本（副本内药水也在这里，与副本脚本约定）。规则 consumable.use（A12 consumable.h：[waste]/[throw]、等级、城镇特效道具只能城镇用、其他只能副本用、冷却组）；扣 1 个，效果由客户端执行（DNF_test.exe 0x418390 收到成功后执行 PVF 效果），解析后的 HP/MP 恢复记在 s.data.lastConsumable。成功回 1:47：u8 1 + u16 槽位 + u8 空间；失败 {0, 19, 空间}（A12）。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const slot = pkt.u16();
  const wire = pkt.u8();
  const r = require('consumable').use(s, slot, wire);
  if (!r.ok) { s.reply(47, writer().u8(0).u8(19).u8(wire)); return; }
  s.reply(47, writer().u8(1).u16(slot).u8(wire));
}