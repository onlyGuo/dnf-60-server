// @kind library
// @name avatar
// @title 时装：徽章 / 分解 / 打孔 / 合成
// @category 公共库
// @desc 214 USE_AVATAR_EMBLEM、215 DISJOINT_AVATAR、219 ADD_AVATAR_SOCKET、102 COMPOUND_AVATAR（A12 handlers/avatar_compound.cpp 的请求/回包格式）。本服时装按 C# 放在主背包（wearSlot 0..8），插槽存在物品行 extra（每槽 6 字节：u16 类型 + u32 徽章，最多 5 槽，A12 AvatarSockets 30 字节）。规则文件（徽章类型、分解产物、合成表 etc/compoundavatar.etc）只做了简化实现，见 docs/SCRIPTS_ITEMS.md。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

const MAX_SOCKETS = 5;

/**
 * 取要操作的时装行：时装在时装栏（space 4），旧存档里没迁移的在主背包；按物品编号匹配，避免两个空间的同号槽位串位。
 * @returns {ItemRow|null}
 */
function avatarRow(s, slot, key) {
  const I = inv();
  const a = I.liveRow(s, I.SPACE.AVATAR, slot);
  if (a && a.itemId === key) return a;
  const b = I.liveRow(s, I.SPACE.BAG, slot);
  return b && b.itemId === key ? b : null;
}

function isAvatar(itemId) {
  const d = inv().itemDef(itemId);
  return !!(d && d.isEquipment() && d.wearSlot >= 0 && d.wearSlot <= 8);
}

/** 读插槽：[{type, emblem}]。 */
function sockets(row) {
  const out = [];
  const ex = row && row.extra;
  if (!ex) return out;
  const b = Array.from(ex, x => x & 0xFF);
  for (let i = 0; i + 6 <= b.length && out.length < MAX_SOCKETS; i += 6) {
    out.push({ type: b[i] | (b[i + 1] << 8), emblem: (b[i + 2] | (b[i + 3] << 8) | (b[i + 4] << 16) | (b[i + 5] << 24)) >>> 0 });
  }
  return out;
}

function writeSockets(row, list) {
  const b = [];
  for (const sk of list.slice(0, MAX_SOCKETS)) {
    b.push(sk.type & 0xFF, (sk.type >> 8) & 0xFF, sk.emblem & 0xFF, (sk.emblem >>> 8) & 0xFF, (sk.emblem >>> 16) & 0xFF, (sk.emblem >>> 24) & 0xFF);
  }
  row.extra = b.length ? new Uint8Array(b) : null;
}

/**
 * 219 打孔：消耗打孔道具 1 个，给时装加一个通用插槽（类型 0xFFFF；A12 按时装 [avatar type select] 插槽名决定类型，未移植）。
 * @returns {{ok:boolean, error?:number, rows?:Array}}
 */
function addSocket(s, slot, key, toolSlot) {
  const I = inv();
  if (!s.ch || P.inDungeon(s) || slot === toolSlot) return { ok: false, error: 17 };
  const row = avatarRow(s, slot, key);
  const tool = I.liveRow(s, I.SPACE.BAG, toolSlot);
  if (!row || !isAvatar(key) || !tool || I.isEquipment(tool.itemId)) return { ok: false, error: 17 };
  const list = sockets(row);
  if (list.length >= MAX_SOCKETS) return { ok: false, error: 23 };
  list.push({ type: 0xFFFF, emblem: 0 });
  writeSockets(row, list);
  const t = I.takeFrom(s, I.SPACE.BAG, toolSlot, 1);
  return { ok: true, rows: [row, t] };
}

/**
 * 214 镶嵌徽章：请求 u16 时装槽 + u32 时装编号 + u8 ? + N×(u16 徽章槽 + u32 徽章编号 + u8 插槽序号)（body[6] = N）。
 * 徽章为可堆叠物品，各扣 1；插槽必须存在且当前不是同一徽章。
 * @returns {{ok:boolean, error?:number, used?:Array<{slot:number,left:number}>, rows?:Array}}
 */
function useEmblem(s, slot, key, entries) {
  const I = inv();
  if (!s.ch || P.inDungeon(s) || !entries.length) return { ok: false, error: 17 };
  const row = avatarRow(s, slot, key);
  if (!row || !isAvatar(key)) return { ok: false, error: 17 };
  const list = sockets(row);
  const used = [];
  for (const e of entries) {
    const em = I.liveRow(s, I.SPACE.BAG, e.slot);
    if (!em || em.itemId !== e.emblem || I.isEquipment(em.itemId) || e.socket >= list.length || list[e.socket].emblem === e.emblem) return { ok: false, error: 17 };
    if (used.some(u => u.slot === e.slot) || em.count < 1) return { ok: false, error: 17 };
    used.push({ slot: e.slot, left: em.count - 1 });
  }
  const rows = [row];
  entries.forEach(e => { list[e.socket].emblem = e.emblem; rows.push(I.takeFrom(s, I.SPACE.BAG, e.slot, 1)); });
  writeSockets(row, list);
  return { ok: true, used, rows };
}

/**
 * 215 分解时装：删除时装，按 ItemDef.rollDisjoint 给产物（A12 时装分解规则未移植）；徽章退回背包。
 * @returns {{ok:boolean, error?:number, yields?:Array}}
 */
function disjointAvatar(s, slot, key) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 17 };
  const row = avatarRow(s, slot, key);
  if (!row || !isAvatar(key) || I.isLocked(row)) return { ok: false, error: 17 };
  const def = I.itemDef(key);
  if (!def.canDisjoint()) return { ok: false, error: 23 };
  const items = Array.from(def.rollDisjoint(false)).map(x => ({ itemId: x.itemId, count: x.count })).filter(x => x.count > 0);
  for (const sk of sockets(row)) if (sk.emblem) items.push({ itemId: sk.emblem, count: 1 });
  if (!items.length) return { ok: false, error: 23 };
  const snap = I.snapshot(s);
  const space = row.space;
  s.ch.items.remove(space, row.slot);
  const got = I.storeTracked(s, items);
  if (!got) { snap.restore(); return { ok: false, error: 4 }; }
  return { ok: true, yields: got, space };
}

module.exports = { MAX_SOCKETS, isAvatar, sockets, writeSockets, addSocket, useEmblem, disjointAvatar };
