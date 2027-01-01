// @kind library
// @name cargo
// @title 物品空间：背包/仓库/账号金库/穿戴
// @category 公共库
// @desc MOVE_ITEMSPACE（19）的全部移动规则：背包内交换/拆分/合并（A12 SwapBagItems）、穿戴（C# HandleMoveItem + A12 ReadEquipmentMove）、个人仓库（A12 Handle_CARGO_MOVE，网络 space 2，存 character_items space 1）、账号金库（跨角色共享，存 s.account.kv 'vault'，网络空间号未确认暂定 12）；仓库/金库 0:13 同步与整理。

'use strict';

const P = require('proto');

/** 个人仓库格数（A12 cargo_capacity 取值 8,24,...,120；新角色默认 8 格铁质金库，需通过金库升级工具逐步扩充到 120 格坚固的金刚石金库）。 */
const CARGO_DEFAULT = 8;
/** 账号金库格数（s.account.kv 'vault'.capacity 覆盖）。 */
const VAULT_DEFAULT = 120;

function inv() { return require('inventory'); }

// RowSet.move exchanges the payloads into new rows. Consume a seal only
// on the item which actually arrived in a worn slot after all checks.
function wearSwap(s, space, slot, equipSlot) {
  const I = inv(), items = s.ch.items;
  items.move([space, slot], [I.SPACE.WORN, equipSlot]);
  const worn = items.get(I.SPACE.WORN, equipSlot);
  if (worn && worn.seal && I.initialSeal(worn.itemId)) worn.seal = 0;
}

/** 个人仓库格数。 */
function cargoCapacity(s) {
  const c = Number(s.ch.kv.get('cargoCapacity', CARGO_DEFAULT));
  return c >= 8 && c <= 120 ? c : CARGO_DEFAULT;
}

/**
 * 账号金库数据（s.account.kv 'vault'）：{capacity, items:[{slot, itemId, count, upgrade, durability, grade, amplifyType, amplifyValue, seal, locked, expireAt, enchantCard}]}。
 * 同一账号同时只能有一个角色在线（login 踢掉其他连接），因此不会并发修改。
 * @param {Session} s
 * @returns {{capacity:number, items:Array<Object>}}
 */
function vaultData(s) {
  const v = s.account.kv.get('vault', null) || {};
  const capacity = Number(v.capacity) > 0 ? Math.min(255, Number(v.capacity)) : VAULT_DEFAULT;
  const items = Array.isArray(v.items) ? v.items.filter(r => r && r.itemId > 0 && r.count > 0) : [];
  return { capacity, items };
}

function saveVault(s, v) {
  v.items.sort((a, b) => a.slot - b.slot);
  s.account.kv.set('vault', { capacity: v.capacity, items: v.items });
}

/**
 * 容器抽象：get(slot) / put(slot, 值) / remove(slot) / valid(slot, itemId) / commit()。
 * 角色物品表容器直接改行；金库容器改内存对象，commit() 写回 kv。
 */
function rowContainer(s, space, wire, slotOk) {
  return {
    wire, space,
    get(slot) { return inv().liveRow(s, space, slot); },
    put(slot, values) { return s.ch.items.put([space, slot], inv().putValues(values)); },
    remove(slot) { s.ch.items.remove(space, slot); },
    valid: slotOk,
    commit() {},
  };
}

function bagSlotOk(slot, itemId) {
  const I = inv();
  if (!itemId) return slot >= 3 && slot <= 168;
  const d = I.itemDef(itemId);
  if (!d) return false;
  if (I.isArtifact(itemId)) return false;
  if (I.isAvatarItem(itemId)) return false; // 时装只能放在时装栏（space 4）
  const [a, b] = I.rangeOf(itemId);
  if (slot >= a && slot <= b) return true;
  // 快捷栏 3..8：消耗品（C# 消耗品优先快捷栏）与装备（C# 背包满时溢出到快捷栏）
  return slot >= 3 && slot <= 8 && (a === I.SLOTS.CONSUMABLE[0] || d.isEquipment());
}

/**
 * 取网络空间号对应的容器，不支持返回 null。
 * @param {Session} s
 * @param {number} wire
 */
function container(s, wire) {
  const I = inv();
  if (wire === I.WIRE.BAG) return rowContainer(s, I.SPACE.BAG, wire, bagSlotOk);
  if (wire === I.WIRE.CREATURE) {
    return rowContainer(s, I.SPACE.CREATURE, wire, (slot,id) =>
      I.artifactSlot(slot) && (!id || I.isArtifact(id)));
  }
  if (wire === I.WIRE.AVATAR) {
    return rowContainer(s, I.SPACE.AVATAR, wire, (slot, itemId) => slot >= I.SLOTS.AVATAR[0] && slot <= I.SLOTS.AVATAR[1] && (!itemId || I.isAvatarItem(itemId)));
  }
  if (wire === I.WIRE.CARGO) {
    const cap = cargoCapacity(s);
    return rowContainer(s, I.SPACE.STORAGE, wire, (slot, itemId) => slot >= 0 && slot < cap && !(itemId && I.isAvatarItem(itemId)));
  }
  if (wire === I.WIRE.VAULT) {
    const v = vaultData(s);
    const now = server.unix;
    v.items = v.items.filter(r => !I.isExpired(r, now));
    let dirty = false;
    return {
      wire, space: -1,
      get(slot) { return v.items.find(r => r.slot === slot) || null; },
      put(slot, values) {
        const o = Object.assign({ slot }, I.putValues(values));
        const i = v.items.findIndex(r => r.slot === slot);
        if (i >= 0) v.items[i] = o; else v.items.push(o);
        dirty = true;
        return o;
      },
      remove(slot) { v.items = v.items.filter(r => r.slot !== slot); dirty = true; },
      valid(slot) { return slot >= 0 && slot < v.capacity; },
      commit() { saveVault(s, v); },
      data: v,
    };
  }
  return null;
}

/**
 * 两个容器之间（或同一容器内）移动物品，规则：
 *  - 目标空：整格移动；可堆叠且 count < 数量时拆分。
 *  - 目标同物品可合并：合并到堆叠上限（A12 SwapBagItems stackLimit），返回实际移动数量。
 *  - 否则整格交换（双方都要适合对方槽位）。
 * @returns {number} 实际移动数量，失败 0
 */
function transfer(src, srcSlot, dst, dstSlot, count, expectItem) {
  const I = inv();
  if (src.wire === dst.wire && srcSlot === dstSlot) return 0;
  const a = src.get(srcSlot);
  if (!a || (expectItem && a.itemId !== expectItem)) return 0;
  if (!dst.valid(dstSlot, a.itemId)) return 0;
  const eq = I.isEquipment(a.itemId);
  const total = Number(a.count);
  let n = eq ? 1 : (count > 0 ? Math.min(Math.floor(count), total) : total);
  if (n <= 0) return 0;
  const b = dst.get(dstSlot);
  const va = I.copyFields(a);
  if (!b) {
    if (n === total || eq) {
      src.remove(srcSlot);
      dst.put(dstSlot, va);
      return eq ? 1 : total;
    }
    dst.put(dstSlot, Object.assign({}, va, { count: n }));
    a.count = total - n;
    return n;
  }
  if (!eq && b.itemId === a.itemId && !Number(a.expireAt || 0) && !Number(b.expireAt || 0) && !!a.seal === !!b.seal) {
    const room = I.stackLimit(a.itemId) - Number(b.count);
    const m = Math.min(n, room);
    if (m <= 0) return 0;
    b.count = Number(b.count) + m;
    if (m === total) src.remove(srcSlot); else a.count = total - m;
    return m;
  }
  // 交换：仅限同一容器内整格交换（DNF.exe sub_4B4700 0x4b481a：跨空间移动目标格有不同物品时直接返回 0，不支持交换）
  if (src.wire !== dst.wire) return 0;
  if (n !== total && !eq) return 0;
  if (!src.valid(srcSlot, b.itemId)) return 0;
  const vb = I.copyFields(b);
  src.put(srcSlot, vb);
  dst.put(dstSlot, va);
  return eq ? 1 : total;
}

/**
 * 解析 19 号请求（C# HandleMoveItem ≥14 字节分支 / A12 22 字节）：u8 源空间 + u16 源槽 + u32 源物品 + u32 数量 + u8 目标空间 + u16 目标槽 + u32 目标物品。
 * @param {PacketReader} pkt
 */
function readMove(pkt) {
  return {
    srcWire: pkt.u8(), srcSlot: pkt.u16(), srcItem: pkt.u32(), count: pkt.u32(),
    dstWire: pkt.u8(), dstSlot: pkt.u16(), dstItem: pkt.u32(),
  };
}

/**
 * 执行一次 MOVE_ITEMSPACE。
 * @param {Session} s
 * @param {Object} m readMove 结果
 * @returns {{ok:boolean, srcWire:number, srcSlot:number, count:number, dstWire:number, dstSlot:number, worn:boolean}}
 */
function move(s, m) {
  const I = inv();
  const fail = { ok: false, srcWire: m.srcWire, dstWire: m.dstWire };
  const W = I.WIRE;
  // Native tab 7 can only move identified gear within 140..188, to/from
  // personal cargo, or to/from a matching pet equipment slot by manual request.
  if (m.srcWire === W.CREATURE || m.dstWire === W.CREATURE) {
    const fromPet = m.srcWire === W.CREATURE;
    const other = fromPet ? m.dstWire : m.srcWire;
    const p = fromPet ? m.srcSlot : m.dstSlot;
    const q = fromPet ? m.dstSlot : m.srcSlot;
    if (!I.artifactSlot(p)) return fail;
    if (other === W.WORN) {
      if (q < 20 || q > 22) return fail;
      const held = I.liveRow(s,I.SPACE.CREATURE,p);
      const worn = I.liveRow(s,I.SPACE.WORN,q);
      if (!(fromPet ? held : worn)) return fail;
      if ((fromPet ? m.srcItem : m.dstItem) && (!held || held.itemId !== (fromPet ? m.srcItem : m.dstItem))) return fail;
      if ((fromPet ? m.dstItem : m.srcItem) && (!worn || worn.itemId !== (fromPet ? m.dstItem : m.srcItem))) return fail;
      if (worn && (!I.isArtifact(worn.itemId) || I.itemDef(worn.itemId).wearSlot !== q)) return fail;
      const eq = require('equip');
      if (held && (!I.isArtifact(held.itemId) || eq.wearError(s.ch,held.itemId,q,eq.monarchLevelAllowance(s.account)))) return fail;
      s.ch.items.move([I.SPACE.CREATURE,p],[I.SPACE.WORN,q]);
      return {ok:true,srcWire:W.CREATURE,srcSlot:p,count:1,dstWire:W.WORN,dstSlot:q,worn:true};
    }
    if (other !== W.CARGO && other !== W.CREATURE) return fail;
    if (other === W.CREATURE && !I.artifactSlot(q)) return fail;
    if (other === W.CARGO && (q < 0 || q >= cargoCapacity(s))) return fail;
    if (P.inDungeon(s)) return fail;
    const srcSpace = I.wireToSpace(m.srcWire), dstSpace = I.wireToSpace(m.dstWire);
    let a = s.ch.items.get(srcSpace,m.srcSlot), b = s.ch.items.get(dstSpace,m.dstSlot);
    if ((m.srcItem && (!a || a.itemId !== m.srcItem)) || (m.dstItem && (!b || b.itemId !== m.dstItem))) return fail;
    if ((!a && !b) || (other === W.CARGO && (!a || b)) || (other === W.CREATURE && p === q)) return fail;
    for (const r of [a,b]) if (r && (!I.isArtifact(r.itemId) || r.count !== 1 || I.isExpired(r))) return fail;
    s.ch.items.move([srcSpace,m.srcSlot],[dstSpace,m.dstSlot]);
    return {ok:true,srcWire:m.srcWire,srcSlot:a?m.srcSlot:m.dstSlot,count:1,dstWire:m.dstWire,dstSlot:a?m.dstSlot:m.srcSlot,worn:false};
  }
  // ---- 穿戴 / 卸下（背包 0 / 时装栏 1 ↔ 穿戴栏 3） ----
  const holds = (w) => w === W.BAG || w === W.AVATAR;
  if ((holds(m.srcWire) && m.dstWire === W.WORN) || (m.srcWire === W.WORN && holds(m.dstWire))) {
    const equipping = m.srcWire !== W.WORN;
    const wire = equipping ? m.srcWire : m.dstWire;
    const holdSlot = equipping ? m.srcSlot : m.dstSlot;
    const equipSlot = equipping ? m.dstSlot : m.srcSlot;
    const wantHeld = equipping ? m.srcItem : m.dstItem;
    const wantWorn = equipping ? m.dstItem : m.srcItem;
    if (equipSlot > 22) return fail;
    let wornRow = I.liveRow(s, I.SPACE.WORN, equipSlot);
    if (wantWorn && wornRow && wornRow.itemId !== wantWorn) return fail;
    // 卸下的时装一律回时装栏（客户端把它拖到背包页签时也一样）
    let space = I.wireToSpace(wire);
    let slotLo = wire === W.AVATAR ? I.SLOTS.AVATAR[0] : 3;
    let slotHi = wire === W.AVATAR ? I.SLOTS.AVATAR[1] : 168;
    let slot = holdSlot;
    if (!equipping && wornRow && I.isAvatarItem(wornRow.itemId)) {
      space = I.SPACE.AVATAR; slotLo = I.SLOTS.AVATAR[0]; slotHi = I.SLOTS.AVATAR[1];
      if (wire !== W.AVATAR || slot < slotLo || slot > slotHi) slot = I.firstEmptyIn(s.ch, I.SPACE.AVATAR, slotLo, slotHi);
      if (slot < 0) return fail;
    }
    if (slot < slotLo || slot > slotHi) return fail;
    let heldRow = I.liveRow(s, space, slot);
    // C#：源格没有该物品时按物品编号在源空间里找（客户端界面与服务端槽位不同步时）
    if (equipping && wantHeld && (!heldRow || heldRow.itemId !== wantHeld)) {
      const alt = s.ch.items.where(space).find(r => r.itemId === wantHeld && r.slot >= slotLo && !I.isExpired(r));
      // A stale request must not unseal a different copy of the same item.
      if (!alt || alt.seal) return fail;
      heldRow = alt;
    }
    if (!heldRow && !wornRow) return fail;
    if ((heldRow && I.isArtifact(heldRow.itemId)) || (wornRow && I.isArtifact(wornRow.itemId))) return fail;
    // 霸王之契约有效期内放宽穿戴等级（客户端详情面板同样会把需求等级显示为降低后的绿色数值）。
    if (heldRow && require('equip').wearError(s.ch, heldRow.itemId, equipSlot, require('equip').monarchLevelAllowance(s.account))) return fail;
    if (wornRow && space === I.SPACE.BAG && !bagSlotOk(heldRow ? heldRow.slot : slot, wornRow.itemId)) return fail;
    const realSlot = heldRow ? heldRow.slot : slot;
    if (heldRow && heldRow.seal && heldRow.itemId !== wantHeld) return fail;
    wearSwap(s, space, realSlot, equipSlot);
    // C# 0x413140：回包固定为 (背包/时装栏, 槽) ↔ (3, 穿戴槽)
    return { ok: true, srcWire: I.spaceToWire(space), srcSlot: realSlot, count: 1, dstWire: W.WORN, dstSlot: equipSlot, worn: true };
  }
  const src = container(s, m.srcWire);
  const dst = m.dstWire === m.srcWire ? src : container(s, m.dstWire);
  if (!src || !dst) return fail;
  // 仓库/金库只能在城镇操作（A12 Handle_CARGO_MOVE：不在副本）
  if ((src.wire !== W.BAG || dst.wire !== W.BAG) && P.inDungeon(s)) return fail;
  // 仓库/金库之间不直接互转（A12 只支持 背包↔仓库、仓库内）
  if (src.wire !== W.BAG && dst.wire !== W.BAG && src.wire !== dst.wire) return fail;
  // 时装栏只能在栏内整理，不与背包/仓库互转（时装进出只通过穿戴栏）
  if ((src.wire === W.AVATAR || dst.wire === W.AVATAR) && src.wire !== dst.wire) return fail;
  // A12 实测同容器移动（如背包内 28→36）客户端发送的是 (空目标槽, 0, count=0, 非空源槽, 源物品)；
  // 当 src 为空而 dst 有物品时自动对调端点，并按对称顺序回包（sub_41C1C0 调用 sub_1E97982 对调）。
  let sSlot = m.srcSlot, sItem = m.srcItem, dSlot = m.dstSlot, dItem = m.dstItem;
  if (src.wire === dst.wire && sSlot !== dSlot && !src.get(sSlot) && dst.get(dSlot)) {
    sSlot = m.dstSlot; sItem = m.dstItem;
    dSlot = m.srcSlot; dItem = m.srcItem;
  }
  const n = transfer(src, sSlot, dst, dSlot, m.count, sItem);
  if (!n) return fail;
  src.commit();
  if (dst !== src) dst.commit();
  return { ok: true, srcWire: m.srcWire, srcSlot: sSlot, count: n, dstWire: m.dstWire, dstSlot: dSlot, worn: false };
}

function syncBody(wire, capacity, rows) {
  const I = inv();
  const w = writer().u8(wire).u16(capacity).u16(rows.length);
  for (const r of rows) I.writeRow(w, r);
  return w;
}

/**
 * 个人仓库全量 0:13（A12 BuildInventorySync space 2：u8 2 + u16 格数 + u16 数量 + N×21 字节）。
 * @param {Session} s
 */
function sendCargo(s) {
  if (!s.ch) return;
  const I = inv();
  const rows = s.ch.items.where(I.SPACE.STORAGE).filter(r => r.itemId > 0 && !I.isExpired(r));
  s.notify(P.S2C.ITEM_LIST, syncBody(I.WIRE.CARGO, cargoCapacity(s), rows));
}

/**
 * 账号金库全量 0:13（格式按仓库，空间号 12 未确认）。
 * @param {Session} s
 */
function sendVault(s) {
  if (!s.account || !s.ch) return;
  const v = vaultData(s);
  const I = inv();
  s.notify(P.S2C.ITEM_LIST, syncBody(I.WIRE.VAULT, v.capacity, v.items.filter(r => !I.isExpired(r))));
}

/** 仓库 + 金库同步（建议选角后调用，见 docs/SCRIPTS_ITEMS.md）。 */
function sendAll(s) {
  sendCargo(s);
  sendVault(s);
}

/**
 * 整理个人仓库（A12 CompactMainBag space 2）：按物品编号排序压缩到 0..n-1。
 * @param {Session} s
 */
function sortCargo(s) {
  const I = inv();
  const rows = s.ch.items.where(I.SPACE.STORAGE).filter(r => r.itemId > 0).map(r => Object.assign({ slot: r.slot }, I.copyFields(r)));
  rows.sort((a, b) => a.itemId - b.itemId || a.slot - b.slot);
  for (const r of s.ch.items.where(I.SPACE.STORAGE)) s.ch.items.remove(I.SPACE.STORAGE, r.slot);
  rows.forEach((r, i) => s.ch.items.put([I.SPACE.STORAGE, i], I.putValues(r)));
}

module.exports = {
  CARGO_DEFAULT, VAULT_DEFAULT, cargoCapacity, vaultData, saveVault, container, transfer, readMove, move,
  sendCargo, sendVault, sendAll, sortCargo, bagSlotOk,
};
