// @kind library
// @name shop
// @title NPC 商店 / 出售 / 修理 / 神秘商店
// @category 公共库
// @desc 21 BUY_ITEM（C# HandleBuyItem + A12 ShopContainsItem 校验）、24 SELL_ITEM（C# HandleSellItem + A12 校验和）、25 REPAIR_EQUIP（C# HandleRepairEquip，费用用 PVF repairCostAt）、305 SECRET_SHOP_BUY（A12，商品由副本脚本 setSecretShop 提供）。金币上下限、背包满都在这里处理。

'use strict';

const P = require('proto');

function inv() { return require('inventory'); }

/** C# HandleBuyItem 单次购买数量上限。 */
const BUY_MAX = 1000;

/**
 * NPC 商店购买。
 * @param {Session} s
 * @param {number} itemId
 * @param {number} count 0 视为 1
 * @param {number} shopId PVF itemshop 编号（林纳斯 = 2）
 * @returns {{ok:boolean, error?:number, rows?:ItemRow[], cost?:number}} error：1 物品/商店无效、2 金币不足、3 背包满（C#）
 */
function buy(s, itemId, count, shopId) {
  const I = inv();
  const def = I.itemDef(itemId);
  if (!s.ch || !itemId || !def || P.inDungeon(s)) return { ok: false, error: 1 };
  const shop = pvf.npcs.shop(shopId);
  if (!shop || Array.from(shop.items).indexOf(itemId) < 0 || def.otherCurrency) return { ok: false, error: 1 };
  let n = Math.floor(Number(count) || 0);
  if (def.isEquipment() || n <= 0) n = 1;
  n = Math.min(n, BUY_MAX);
  const price = Math.max(0, Number(def.price || 0));
  const cost = price * n;
  if (cost > I.gold(s)) return { ok: false, error: 2 };
  const rows = I.storeAll(s, [{ itemId, count: n }]);
  if (!rows || rows.length === 0) return { ok: false, error: 3 };
  I.addGold(s, -cost);
  return { ok: true, rows, cost, count: n };
}

/**
 * 1:21 购买成功回包（C# SC_BUY_ITEM，DNF_test.exe 0x413651）：u8 1 + u32 金币 + u32 决斗胜点 + u32 0 + u32 点券 + u16 槽位 + u32 物品
 * + u32 该格数量（装备为品级种子）+ u8 增幅类型 + u16 增幅数值 + u32 0xFFFFFFFF + u32 0。决斗胜点写当前值（A12：0 不是“不变”标记，写 0 会清零）。
 * @param {Session} s
 * @param {ItemRow|Object|null} row
 * @returns {PacketWriter}
 */
function buyReply(s, row) {
  const I = inv();
  const r = row || { slot: 0, itemId: 0, count: 0 };
  return writer().u8(1).u32(I.gold(s)).u32(Math.max(0, Number(s.ch.winPoint || 0))).u32(0)
    .u32(Math.max(0, Math.min(I.LIMIT.CERA, Number(s.account.cera || 0))))
    .u16(r.slot).u32(r.itemId || 0).u32(r.itemId ? I.wireCount(r) : 0).u8(r.amplifyType || 0).u16(r.amplifyValue || 0)
    .u32(0xFFFFFFFF).u32(0);
}

/**
 * 出售给 NPC。价格 ItemDef.sellPrice(当前耐久, 数量)（C# ComputeSellValue）；为 0 时按 C# 回退（value/5 或 price×16%）。
 * @param {Session} s
 * @param {number} wire 网络空间（只支持 0）
 * @param {number} slot
 * @param {number} count
 * @returns {{ok:boolean, error?:number, count?:number, gain?:number}} error 1 无物品/锁定、23 不可出售（任务物品）
 */
function sell(s, wire, slot, count) {
  const I = inv();
  if (!s.ch || (wire !== 0 && wire !== I.WIRE.AVATAR) || slot < (wire === 0 ? 3 : 0)) return { ok: false, error: 1 };
  const space = I.wireToSpace(wire);
  const row = I.liveRow(s, space, slot);
  if (!row || I.isLocked(row)) return { ok: false, error: 1 };
  const def = I.itemDef(row.itemId);
  if (!def) return { ok: false, error: 1 };
  if (def.isQuestItem) return { ok: false, error: 23 };
  const eq = def.isEquipment();
  let n = Math.floor(Number(count) || 0);
  if (n <= 0) n = 1;
  if (eq) n = 1;
  if (n > row.count) n = row.count;
  let gain = Number(def.sellPrice(row.durability || 0, n)) || 0;
  if (gain <= 0 && (def.value > 0 || def.price > 0)) {
    const unit = def.value > 0 ? Math.max(1, Math.floor(def.value / 5)) : Math.floor(def.price * 16 / 100);
    gain = Math.min(I.LIMIT.GOLD, unit * n);
  }
  gain = Math.max(0, Math.min(I.LIMIT.GOLD, gain));
  I.takeFrom(s, space, slot, n);
  I.addGold(s, gain);
  return { ok: true, count: n, gain, itemId: row.itemId };
}

/**
 * 一件装备修理到满的费用（PVF repairCostAt：C# ItemRules.ComputeRepairCost / A12 Handle_REPAIR_EQUIP 公式）；
 * C# HandleRepairEquip 内联公式 max(1, max(10,value)×缺失/(最大×10)) 作为 PVF 费用为 0 时的回退。
 */
function repairCostOf(row) {
  const def = inv().itemDef(row.itemId);
  if (!def || !def.isEquipment() || !(def.durability > 0) || row.durability >= def.durability) return -1;
  const missing = def.durability - Number(row.durability || 0);
  let c = Math.floor(Number(def.repairCostAt(row.durability || 0, row.upgrade || 0)) || 0);
  if (c <= 0) c = Math.max(1, Math.floor(Math.max(10, def.value) * missing / (def.durability * 10)));
  return c;
}

/**
 * 修理。slot = 0xFFFF 时修理该空间全部（C#：穿戴栏全部；A12：背包全部）。
 * @param {Session} s
 * @param {number} wire 0 背包 / 3 穿戴
 * @param {number} slot
 * @returns {{ok:boolean, error?:number, cost?:number, count?:number}} error 1 无可修理、2 金币不足（C#）
 */
function repair(s, wire, slot) {
  const I = inv();
  if (!s.ch || (wire !== 0 && wire !== 3)) return { ok: false, error: 1 };
  const space = I.wireToSpace(wire);
  const rows = slot === 0xFFFF ? s.ch.items.where(space).filter(r => r.itemId > 0 && !I.isExpired(r))
    : [I.liveRow(s, space, slot)].filter(Boolean);
  let total = 0;
  const todo = [];
  for (const r of rows) {
    const c = repairCostOf(r);
    if (c < 0) continue;
    total += c;
    todo.push(r);
  }
  if (!todo.length) return { ok: false, error: 1 };
  if (total > I.gold(s)) return { ok: false, error: 2 };
  for (const r of todo) r.durability = I.itemDef(r.itemId).durability;
  I.addGold(s, -total);
  return { ok: true, cost: total, count: todo.length, worn: space === I.SPACE.WORN };
}

// ---------------------------------------------------------------------------
// 神秘商店（A12 sendSecretShopItems / Handle_SECRET_SHOP_BUY）
// ---------------------------------------------------------------------------

/**
 * 副本脚本在通关后调用：设置本次副本的神秘商店商品并下发 0:283。
 * sales：[{item, type(0 金币 1 材料), price, limit, material, materialCount}]。
 * @param {Session} s
 * @param {Array<Object>} sales
 */
function setSecretShop(s, sales) {
  s.data.secretShop = { sales: (sales || []).map(x => Object.assign({}, x)), used: {} };
  const list = s.data.secretShop.sales;
  if (!list.length) return;
  const w = writer().u32(list.length);
  for (const x of list) {
    w.u32(x.item).u8(x.type || 0).u32(x.price || 0).u32(x.limit || 1).u32(x.material || 0).u32(x.materialCount || 0).u8(0);
  }
  s.notify(283, w);
}

/**
 * 神秘商店购买。
 * @returns {{ok:boolean, error?:number, rows?:ItemRow[], remaining?:number, materialKey?:number, materialLeft?:number}}
 *   error：17 无效、95 超出限购、10 金币/材料不足、4 背包满（A12）
 */
function secretBuy(s, item, count) {
  const I = inv();
  const shop = s.data.secretShop;
  if (!shop || !P.inDungeon(s) || !(count > 0)) return { ok: false, error: 17 };
  const offer = shop.sales.find(x => x.item === item);
  if (!offer) return { ok: false, error: 17 };
  const used = shop.used[item] || 0;
  if (used + count > (offer.limit || 1)) return { ok: false, error: 95 };
  const def = I.itemDef(item);
  if (!def || (def.isEquipment() && count !== 1)) return { ok: false, error: 17 };
  const cost = (offer.price || 0) * count;
  const matNeed = offer.type === 1 ? (offer.materialCount || 0) * count : 0;
  if (cost > I.gold(s)) return { ok: false, error: 10 };
  if (matNeed > 0 && I.countOf(s, offer.material) < matNeed) return { ok: false, error: 10 };
  const snap = I.snapshot(s);
  let changed = [];
  if (matNeed > 0) {
    const r = I.removeCount(s, offer.material, matNeed);
    if (r.missing > 0) { snap.restore(); return { ok: false, error: 10 }; }
    changed = r.changed;
  }
  const rows = I.storeAll(s, [{ itemId: item, count }]);
  if (!rows) { snap.restore(); return { ok: false, error: 4 }; }
  I.addGold(s, -cost);
  shop.used[item] = used + count;
  return { ok: true, rows, changed, remaining: (offer.limit || 1) - shop.used[item],
    materialKey: offer.type === 1 ? offer.material : 0xFFFFFFFF, materialLeft: offer.type === 1 ? I.countOf(s, offer.material) : 0 };
}

module.exports = { BUY_MAX, buy, buyReply, sell, repair, repairCostOf, setSecretShop, secretBuy };
