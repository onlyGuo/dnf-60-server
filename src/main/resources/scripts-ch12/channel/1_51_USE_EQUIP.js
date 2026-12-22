// @kind protocol
// @scope channel
// @cls 1
// @id 51
// @name USE_EQUIP
// @title 装备耐久损耗
// @category 物品
// @desc 副本中客户端上报装备磨损（C# HandleUseEquipWear / A12 Handle_USE_EQUIP）：u8 穿戴栏位 0..22。有耐久时 -1 并回 1:51 {1, 栏位}；不在副本或栏位无装备 {0, 19}，耐久已为 0 或无耐久 {0, 11}。

function handle(s, pkt) {
  pkt = require('proto').a12Decrypt(pkt);
  if (!s.ch) { s.reply(51, writer().u8(0).u8(19)); return; }
  const slot = pkt.u8();
  const err = require('consumable').wear(s, slot);
  s.reply(51, err ? writer().u8(0).u8(err) : writer().u8(1).u8(slot));
}