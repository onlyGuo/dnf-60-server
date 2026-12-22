// @kind protocol
// @scope channel
// @cls 1
// @id 46
// @name GET_ITEM
// @title 拾取掉落
// @category 副本
// @desc 请求：u16 掉落 objId + … + i16 x（偏移 10）+ i16 y（偏移 12）。金币入账 / 物品入包，发 0:39（尾部补 u32 0 防客户端下溢，C#）与 0:14，回 1:46 {1}；背包满回 {0, 3}。组队队员由队长线程判定掉落归属（C# HandlePickupItem）。

function handle(s, pkt) {
  const r = require('proto').a12Decrypt(pkt);
  const dungeon = require('dungeon');
  if (dungeon.forwardToLeader(s, 46, r)) return;
  require('drops').pickup(s, r);
}
