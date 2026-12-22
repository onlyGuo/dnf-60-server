// @kind protocol
// @scope channel
// @cls 1
// @id 220
// @name GET_FREE_COIN
// @title 领取免费复活币
// @category 物品
// @desc A12 Handle_GET_FREE_COIN（C# 无）：空请求。复活币为 0 且本游戏日（06:00 重置）没领过时把复活币设为 1（ch.kv 'freeCoinDay' 记录领取日）。回 1:220：u8 1 + u8 是否发放；发放后发 0:14（金币行 + 复活币行），最后发 0:191 资格（u8 0 可领 / 1 不可领）。

function handle(s, pkt) {
  if (!s.ch) return;
  const inv = require('inventory');
  const lot = require('lottery');
  const granted = lot.claimFreeCoin(s);
  s.reply(220, writer().u8(1).u8(granted ? 1 : 0));
  if (granted) inv.sendDelta(s, [inv.goldRow(s), s.ch.items.get(inv.SPACE.BAG, inv.SLOTS.COIN)]);
  lot.sendFreeCoin(s);
}