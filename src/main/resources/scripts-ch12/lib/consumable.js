// @kind library
// @name consumable
// @title 消耗品与耐久
// @category 公共库
// @desc 47 USE_STACKABLE（A12 Handle_USE_STACKABLE + consumable.h ReadConsumableRule：[waste]/[throw] 才能用、[minimum level]、城镇特效道具只能城镇用、其他只能副本用、[cool time]/[cooltime group] 冷却）与 51 USE_EQUIP（C# HandleUseEquipWear：副本中每次 -1 耐久）。效果（HP/MP 恢复、属性变化）由客户端按 PVF 执行，服务端只扣数量；effects() 解析出效果供副本脚本使用。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

const ruleCache = new Map();

/**
 * 消耗品规则（A12 ReadConsumableRule）。
 * @param {number} itemId
 * @returns {{valid:boolean, townEffect:boolean, minLevel:number, coolTime:number, coolGroup:number, hasCoolGroup:boolean, duration:number}}
 */
function rule(itemId) {
  if (ruleCache.has(itemId)) return ruleCache.get(itemId);
  const t = T();
  const toks = t.itemTokens(itemId);
  const r = { valid: false, townEffect: false, minLevel: 1, coolTime: 0, coolGroup: 0, hasCoolGroup: false, duration: 0 };
  let etcZero = false, animation = false;
  let expertTownPotion = false;
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i];
    if (k === '[stackable type]') {
      r.valid = toks[i + 1] === '`[waste]`' || toks[i + 1] === '`[throw]`';
      etcZero = toks[i + 1] === '`[etc]`' && toks[i + 2] === '0';
      // 副职业（炼金等）制作的城镇药水，如 缓解疲劳之灵药、和平的呐喊、瞬间移动药剂。
      expertTownPotion = toks[i + 1] === '`[expert town potion]`';
    } else if (k === '[string data]') {
      const p = String(toks[i + 1] || '');
      animation = p.length > 6 && p[0] === '`' && p.toLowerCase().endsWith('.ani`');
    } else if (k === '[minimum level]') r.minLevel = t.num(toks[i + 1]) || 1;
    else if (k === '[cool time]') r.coolTime = t.num(toks[i + 1]) || 0;
    else if (k === '[cooltime group]') { r.coolGroup = t.num(toks[i + 1]) || 0; r.hasCoolGroup = true; }
    else if (k === '[stat change duration]') r.duration = t.num(toks[i + 1]) || 0;
  }
  // 城镇特效道具：带动画的 [etc] 0，或 [expert town potion]。
  r.townEffect = (etcZero && animation) || expertTownPotion;
  r.expertTownPotion = expertTownPotion;
  r.valid = r.valid || r.townEffect;
  if (ruleCache.size > 4096) ruleCache.clear();
  ruleCache.set(itemId, r);
  return r;
}

/**
 * 消耗品效果（PVF 原值，供副本脚本做服务端校验/记录）：[hp recovery] / [mp recovery] `+` 数值 时长(ms) `目标`，
 * [stat change] 块内 `+` 数值 `属性`，[stat change duration]。
 * @param {number} itemId
 * @returns {{hp:{amount:number,durationMs:number}|null, mp:{amount:number,durationMs:number}|null, stats:Array<{op:string,value:number,stat:string}>, durationMs:number}}
 */
function effects(itemId) {
  const t = T();
  const toks = t.itemTokens(itemId);
  const out = { hp: null, mp: null, stats: [], durationMs: 0 };
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i];
    if (k === '[hp recovery]' || k === '[mp recovery]') {
      const e = { op: t.unquote(toks[i + 1]), amount: t.num(toks[i + 2]) || 0, durationMs: t.num(toks[i + 3]) || 0 };
      if (k === '[hp recovery]') out.hp = e; else out.mp = e;
    } else if (k === '[stat change]') {
      for (let j = i + 1; j + 2 < toks.length && toks[j] !== '[/stat change]'; j += 3) {
        out.stats.push({ op: t.unquote(toks[j]), value: t.num(toks[j + 1]) || 0, stat: t.unquote(toks[j + 2]) });
      }
    } else if (k === '[stat change duration]') out.durationMs = t.num(toks[i + 1]) || 0;
  }
  return out;
}

/**
 * 使用一个消耗品（扣 1 个，记录冷却）。
 * @param {Session} s
 * @param {number} slot 主背包 3..8 或 41..72
 * @param {number} wire 网络空间（只支持 0）
 * @returns {{ok:boolean, itemId?:number, effects?:Object}}
 */
function use(s, slot, wire) {
  const I = inv();
  if (!s.ch || wire !== 0 || !((slot >= 3 && slot <= 8) || (slot >= 41 && slot <= 72))) return { ok: false };
  const row = I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || I.isEquipment(row.itemId) || row.count <= 0) return { ok: false };
  const r = rule(row.itemId);
  if (!r.valid || Number(s.ch.level) < r.minLevel) return { ok: false };
  const dungeon = P.inDungeon(s);
  if (r.townEffect ? dungeon : !dungeon) return { ok: false };
  // 塔内临时消耗品（6500..6999）只能在死亡之塔/迷妄之塔中使用
  if (I.isTowerItem && I.isTowerItem(row.itemId)) {
    const dg = s.data && s.data.dg;
    if (!(dungeon && dg && dg.tower)) return { ok: false };
  }
  const key = r.hasCoolGroup ? 'g' + r.coolGroup : 'i' + row.itemId;
  const cool = s.data.itemCool || (s.data.itemCool = {});
  const now = server.now;
  if (cool[key] && cool[key] > now) return { ok: false };
  if (r.coolTime > 0) cool[key] = now + r.coolTime;
  const itemId = row.itemId;
  I.takeFrom(s, I.SPACE.BAG, slot, 1);
  const eff = effects(itemId);
  s.data.lastConsumable = { itemId, at: now, effects: eff };
  return { ok: true, itemId, effects: eff };
}

/**
 * 副本中装备耐久 -1（C# HandleUseEquipWear / A12 WearEquipment）。
 * @param {Session} s
 * @param {number} slot 穿戴栏 0..22
 * @returns {number} 0 成功，否则错误码（19 状态/槽位不对、11 无耐久）
 */
function wear(s, slot) {
  const I = inv();
  if (!s.ch || !P.inDungeon(s) || slot > 22) return 19;
  const row = I.liveRow(s, I.SPACE.WORN, slot);
  if (!row) return 19;
  const def = I.itemDef(row.itemId);
  if (!def || !(def.durability > 0) || !(row.durability > 0)) return 11;
  row.durability = Number(row.durability) - 1;
  return 0;
}

module.exports = { rule, effects, use, wear };
