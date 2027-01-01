// @kind protocol
// @scope channel
// @cls 1
// @id 28
// @name DISJOINT_ITEM
// @title 分解装备
// @category 强化
// @desc 请求（C# HandleDisjointItem = A12）：u16 槽位 + u8 空间(0)。城镇中、未锁定、PVF 允许分解（ItemDef.canDisjoint）的装备；产物 ItemDef.rollDisjoint（data/disjoint.ini AlwaysJackpot → pvf.rules.disjointAlwaysJackpot 总是大奖）。产物全部放入才删装备（背包满 {0,4}，C# 会丢弃放不下的产物，这里按 A12 回滚）。成功回 1:28 见 disjoint.reply；失败 {0, 17 / 23 / 4}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) { s.reply(28, writer().u8(0).u8(17)); return; }
  const slot = pkt.u16();
  const wire = pkt.u8();
  const dj = require('disjoint');
  if (wire !== 0) { s.reply(28, writer().u8(0).u8(17)); return; }
  const r = dj.disjointRow(s, slot);
  if (!r.ok) { s.reply(28, writer().u8(0).u8(r.error)); return; }
  s.reply(28, dj.reply(slot, wire, r.yields));
  require('fatigue').apEvent(s,7);
}