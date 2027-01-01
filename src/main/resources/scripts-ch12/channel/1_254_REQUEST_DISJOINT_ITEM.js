// @kind protocol
// @scope channel
// @cls 1
// @id 254
// @name REQUEST_DISJOINT_ITEM
// @title 分解店分解
// @category 副职业
// @desc A12 Handle_REQUEST_DISJOINT_ITEM（C# 无）：u16 店主 actor + u16 槽位 + u8 空间。在分解店分解自己的装备（规则同 28），付手续费给店主（RemoteSession.post 到店主线程加金币、扣分解机耐久）；店主是自己时免费。成功回 1:254：u8 1 + u16 槽位 + u8 空间 + u8 产物数 + N×(u16 槽位 + u32 物品 + u32 数量) + u32 金币 + u32 分解机耐久；失败 {0, 17/23/4/11/10}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) return;
  const owner = pkt.u16(), slot = pkt.u16(), wire = pkt.u8();
  const r = require('expert').requestDisjoint(s, owner, slot, wire);
  s.reply(254, r.ok ? r.reply : writer().u8(0).u8(r.error));
  if (r.ok && owner===require('proto').actorId(s.ch.id) && Number(s.ch.expertJob)===3) require('fatigue').apEvent(s,32);
}
