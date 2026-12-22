// @kind protocol
// @scope channel
// @cls 1
// @id 20
// @name SORT_ITEM
// @title 整理背包
// @category 物品
// @desc 请求：u8 空间。空间 0（C# HandleSortItem）：装备 9..40、消耗品 41..72、材料 73..104、副职材料 105..136、任务 137..168 各区间按物品编号排序并压缩到区间开头（快捷栏 3..8 不动）；回 1:20 {1, 空间}，再发 0:13 全量与 0:270 物品锁。空间 1 时装栏：按物品编号排序压缩到 0..n-1，回 {1, 1} + 0:13（tab 1）+ 0:270。空间 2 个人仓库（A12 CompactMainBag）：排序压缩后回 {1, 2} + 0:13（space 2）+ 0:270。副本中整理仓库失败 {0, 18, 空间}。

const RANGES = [[9, 40], [41, 72], [73, 104], [105, 136], [137, 168]];

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  const P = require('proto');
  const inv = require('inventory');
  if (!s.ch) return;
  const space = pkt.u8();
  if (space === inv.WIRE.CARGO) {
    if (P.inDungeon(s)) { s.reply(P.C2S.SORT_ITEM, writer().u8(0).u8(18).u8(space)); return; }
    require('cargo').sortCargo(s);
    s.reply(P.C2S.SORT_ITEM, writer().u8(1).u8(space));
    require('cargo').sendCargo(s);
    inv.sendLockList(s);
    return;
  }
  if (space === inv.WIRE.AVATAR) {
    inv.purgeExpired(s);
    inv.sortAvatar(s);
    s.reply(P.C2S.SORT_ITEM, writer().u8(1).u8(space));
    inv.sendAvatarFull(s);
    inv.sendLockList(s);
    return;
  }
  if (space !== 0) { s.reply(P.C2S.SORT_ITEM, writer().u8(0).u8(18).u8(space)); return; }
  inv.purgeExpired(s);
  for (const [a, b] of RANGES) {
    const rows = s.ch.items.where(inv.SPACE.BAG).filter(r => r.slot >= a && r.slot <= b && r.itemId > 0)
      .map(r => Object.assign({ slot: r.slot }, inv.copyFields(r)));
    rows.sort((x, y) => x.itemId - y.itemId || x.slot - y.slot);
    for (const r of rows) s.ch.items.remove(inv.SPACE.BAG, r.slot);
    rows.forEach((r, i) => s.ch.items.put([inv.SPACE.BAG, a + i], inv.putValues(r)));
  }
  s.reply(P.C2S.SORT_ITEM, writer().u8(1).u8(space));
  inv.sendFull(s);
  inv.sendLockList(s);
}