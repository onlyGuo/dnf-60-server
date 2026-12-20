// @kind library
// @name compound
// @title 制作（设计图合成）
// @category 公共库
// @desc 27 COMPOUND（A12 Handle_COMPOUND + item_compound.h）：设计图（[stackable type] `[recipe]`）的 [int data] 依次是 材料表、产物表、技能需求表（各为 数量 + N×(编号, 数量)，材料编号 0 = 金币）。mode 0 = 用背包里的设计图（消耗设计图），mode 1 = NPC 制作（设计图编号须在某 NPC [role] `[product item]` 商店中）。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

/**
 * 解析设计图。
 * @param {number} recipeId
 * @returns {{gold:number, materials:Array<{itemId,count}>, products:Array<{itemId,count}>, skills:Array<{skillId,level}>}|null}
 */
function recipe(recipeId) {
  const t = T();
  const toks = t.itemTokens(recipeId);
  const ti = toks.indexOf('[stackable type]');
  if (ti < 0 || toks[ti + 1] !== '`[recipe]`') return null;
  let c = toks.indexOf('[int data]');
  if (c < 0) return null;
  c++;
  const out = { gold: 0, materials: [], products: [], skills: [] };
  for (const key of ['materials', 'products', 'skills']) {
    const n = t.num(toks[c++]);
    if (n == null || n > 100) return null;
    for (let i = 0; i < n; i++) {
      const id = t.num(toks[c++]), amount = t.num(toks[c++]);
      if (id == null || !amount) return null;
      if (!id) {
        if (key !== 'materials') return null;
        out.gold += amount;
      } else if (key === 'skills') out.skills.push({ skillId: id, level: amount });
      else out[key].push({ itemId: id, count: amount });
    }
  }
  if (toks[c] === '0') c++;
  if (toks[c] !== '[/int data]' || !out.products.length || (!out.materials.length && !out.gold)) return null;
  return out;
}

/** 设计图是否在 NPC 制作商店（A12 IsNpcProductionRecipe）。 */
function npcProduces(recipeId) {
  const t = T();
  for (const npc of Array.from(pvf.npcs.all())) {
    const toks = t.tokens(npc.path);
    let role = false;
    for (let i = 0; i < toks.length; i++) {
      if (toks[i] === '[role]') role = true;
      else if (toks[i] === '[/role]') role = false;
      else if (role && toks[i] === '`[product item]`') {
        const shop = pvf.npcs.shop(t.num(toks[i + 1]) || 0);
        if (shop && Array.from(shop.items).indexOf(recipeId) >= 0) return true;
      }
    }
  }
  return false;
}

/**
 * 制作。
 * @param {Session} s
 * @param {number} source mode 0 = 设计图所在槽位；mode 1 = 设计图编号
 * @param {number} mode
 * @param {number} count 制作次数
 * @returns {{ok:boolean, error?:number, cost?:number, consumed?:Array<{space,slot,count}>, delivered?:Array}}
 *   error：17 无效、10 金币/材料/技能不足、4 背包满（A12）
 */
function make(s, source, mode, count) {
  const I = inv();
  if (!s.ch || P.inDungeon(s) || mode > 1 || !source || !(count > 0)) return { ok: false, error: 17 };
  let recipeId = source;
  let held = null;
  if (mode === 0) {
    held = I.liveRow(s, I.SPACE.BAG, source);
    if (!held || held.count < count) return { ok: false, error: 17 };
    recipeId = held.itemId;
  }
  const r = recipe(recipeId);
  if (!r || (mode === 1 && !npcProduces(recipeId))) return { ok: false, error: 17 };
  for (const sk of r.skills) {
    const row = s.ch.skills.get(0, sk.skillId);
    if (!row || row.level < sk.level) return { ok: false, error: 10 };
  }
  const cost = r.gold * count;
  if (cost > I.gold(s) || cost > I.LIMIT.GOLD) return { ok: false, error: 10 };
  for (const m of r.materials) if (I.countOf(s, m.itemId) < m.count * count) return { ok: false, error: 10 };
  const snap = I.snapshot(s);
  const consumed = [];
  if (held) {
    I.takeFrom(s, I.SPACE.BAG, source, count);
    consumed.push({ space: 0, slot: source, count });
  }
  for (const m of r.materials) {
    const res = I.removeCount(s, m.itemId, m.count * count);
    if (res.missing > 0) { snap.restore(); return { ok: false, error: 10 }; }
    for (const c of res.consumed) consumed.push({ space: 0, slot: c.slot, count: c.count });
  }
  const got = I.storeTracked(s, r.products.map(p => ({ itemId: p.itemId, count: p.count * count })));
  if (!got) { snap.restore(); return { ok: false, error: 4 }; }
  I.addGold(s, -cost);
  return { ok: true, cost, consumed, delivered: got, recipeId };
}

module.exports = { recipe, npcProduces, make };
