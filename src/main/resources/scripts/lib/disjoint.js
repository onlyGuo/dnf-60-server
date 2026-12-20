// @kind library
// @name disjoint
// @title 分解
// @category 公共库
// @desc 28 DISJOINT_ITEM（C# HandleDisjointItem / A12 commerce.cpp：ItemDef.canDisjoint、rollDisjoint(pvf.rules.disjointAlwaysJackpot = data/disjoint.ini AlwaysJackpot)，产物交易式入包，背包满 {0,4} 不丢装备）。副职业分解机（254）也调用这里的 disjointRow。

'use strict';

const P = require('proto');

function inv() { return require('inventory'); }

/**
 * 分解一件背包装备（不发包）。
 * @param {Session} s
 * @param {number} slot
 * @param {{jackpot?:boolean}} [opts] jackpot 缺省取 pvf.rules.disjointAlwaysJackpot
 * @returns {{ok:boolean, error?:number, itemId?:number, yields?:Array<{slot:number,itemId:number,count:number,row:ItemRow}>}}
 *   error：17 无物品/锁定/在副本、23 不可分解、4 背包满
 */
function disjointRow(s, slot, opts) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 17 };
  const row = I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || I.isLocked(row) || slot < 3) return { ok: false, error: 17 };
  const def = I.itemDef(row.itemId);
  if (!def || !def.isEquipment()) return { ok: false, error: 23 };
  if (!def.canDisjoint()) return { ok: false, error: 23 };
  const jackpot = opts && opts.jackpot != null ? !!opts.jackpot : !!pvf.rules.disjointAlwaysJackpot;
  const roll = Array.from(def.rollDisjoint(jackpot)).map(x => ({ itemId: x.itemId, count: x.count })).filter(x => x.count > 0);
  if (!roll.length) return { ok: false, error: 17 };
  const snap = I.snapshot(s);
  s.ch.items.remove(I.SPACE.BAG, slot);
  const got = I.storeTracked(s, roll);
  if (!got) { snap.restore(); return { ok: false, error: 4 }; }
  log.info('分解', row.itemId, '→', JSON.stringify(roll));
  return { ok: true, itemId: def.id, yields: got };
}

/**
 * 1:28 成功回包（C# / A12）：u8 1 + u16 槽位 + u8 空间 + u8 产物数 + N×(u16 槽位 + u32 物品 + u32 本次数量)。
 * 客户端把数量加到该格（A12 注释），所以写本次增加量。
 */
function reply(slot, wire, yields) {
  const w = writer().u8(1).u16(slot).u8(wire).u8(yields.length);
  for (const y of yields) w.u16(y.slot).u32(y.itemId).u32(y.count);
  return w;
}

module.exports = { disjointRow, reply };
