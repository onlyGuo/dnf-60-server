// @kind library
// @name npcgift
// @title NPC 好感度
// @category 公共库
// @desc 241 GIVE_GIFT_TO_NPC（A12 handlers/npc_gifts.cpp 的请求/回包格式；规则简化）：可送礼 NPC 与等级阈值取 PVF npc/common.dat（[favorable npc list]、[npc favor exp]、[favor system begin level]）；好感度持久化在 ch.kv 'npcFavor' = {npcId: {favor, day, gifts}}。A12 的 NPC 心情周期与奖励表（npc 文件 favor 规则）未移植，每次礼物好感 = max(1, ⌊物品 [value]/100⌋) × 数量（单次最多 100），每个 NPC 每游戏日 10 次。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

const DAILY_LIMIT = 10;
const MAX_DELTA = 100;

/** npc/common.dat 规则。 */
function rules() {
  const t = T();
  const toks = t.tokens('npc/common.dat');
  const npcs = (t.values(toks, '[favorable npc list]') || []).map(t.num).filter(x => x > 0);
  const exp = (t.values(toks, '[npc favor exp]') || []).map(t.num);
  const thresholds = [];
  for (let i = 0; i + 1 < exp.length; i += 2) thresholds.push(exp[i + 1]);
  const lv = t.values(toks, '[favor system begin level]');
  return { npcs, thresholds: thresholds.length ? thresholds : [1000, 2000, 3000, 3200], minLevel: lv ? t.num(lv[0]) || 0 : 0 };
}

function levelOf(favor, thresholds) {
  let lv = 0;
  for (const th of thresholds) if (favor >= th) lv++;
  return lv;
}

function favorMap(s) {
  return s.ch.kv.get('npcFavor', {}) || {};
}

/** 0:208 好感度列表（A12 syncNpcFavor：u16 数量 + N×(u16 NPC + u16 好感)）与 0:209 心情（全部 0）。 */
function sendFavor(s) {
  const r = rules();
  const m = favorMap(s);
  const fav = writer().u16(r.npcs.length);
  const mood = writer().u16(r.npcs.length);
  for (const id of r.npcs) {
    fav.u16(id).u16(Math.min(65535, (m[id] && m[id].favor) || 0));
    mood.u16(id).u8(0);
  }
  s.notify(208, fav);
  s.notify(209, mood);
}

/**
 * 送礼。
 * @returns {{ok:boolean, error?:number, reply?:PacketWriter, rows?:Array}}
 */
function give(s, npc, wire, slot, itemId, count) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 19 };
  const r = rules();
  if (r.npcs.indexOf(npc) < 0 || wire !== 0 || !(count > 0)) return { ok: false, error: 17 };
  if (Number(s.ch.level) < r.minLevel) return { ok: false, error: 19 };
  const row = I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || row.itemId !== itemId || row.count < count || I.isEquipment(itemId) || I.isLocked(row)) return { ok: false, error: 17 };
  const def = I.itemDef(itemId);
  const m = favorMap(s);
  const cur = m[npc] || { favor: 0, day: 0, gifts: 0 };
  const today = server.gameDay();
  if (cur.day !== today) { cur.day = today; cur.gifts = 0; }
  const limited = cur.gifts >= DAILY_LIMIT;
  const max = r.thresholds[r.thresholds.length - 1];
  const before = cur.favor;
  const delta = limited ? 0 : Math.min(MAX_DELTA, Math.max(1, Math.floor((def.value || def.price || 0) / 100)) * count);
  const beforeLv = levelOf(before, r.thresholds);
  let left = row.count;
  const rows = [];
  if (!limited) {
    rows.push(I.takeFrom(s, I.SPACE.BAG, slot, count));
    left -= count;
    cur.favor = Math.min(max, before + delta);
    cur.gifts++;
    m[npc] = cur;
    s.ch.kv.set('npcFavor', m);
  }
  const afterLv = levelOf(cur.favor, r.thresholds);
  // A12 回包：u8 1 + u8 0 + u16 NPC + u8 0 + u8 心情 + u8 空间 + u16 槽位 + u32 物品 + u32 剩余 + u8 心情礼物 + u8 等级变化(1 升 2 降)
  // + u8 好感变化(1 升 2 降) + u8 限制(2 每日上限 1 礼物不足) + u16 新好感 + u32 奖励物品 + u32 奖励数量
  const w = writer().u8(1).u8(0).u16(npc).u8(0).u8(0).u8(wire).u16(slot).u32(itemId).u32(left).u8(0)
    .u8(afterLv > beforeLv ? 1 : 0).u8(cur.favor > before ? 1 : 0).u8(limited ? 2 : 0).u16(cur.favor).u32(0).u32(0);
  log.info('NPC 送礼', npc, itemId, 'x' + count, '好感', before, '→', cur.favor);
  return { ok: true, reply: w, rows };
}

/** 读取好感度（其他脚本用）。 */
function favorOf(s, npc) {
  const m = favorMap(s);
  return (m[npc] && m[npc].favor) || 0;
}

module.exports = { DAILY_LIMIT, rules, sendFavor, give, favorOf, levelOf };
