// @kind library
// @name inventory
// @title 背包与物品
// @category 公共库
// @desc 存档模型约定（space/slot 与客户端页签/槽位映射，按 C#）、背包全量 0:13 / 增量 0:14（普通行 25 字节）、放入/移除/计数/金币。

'use strict';

const P = require('proto');

/**
 * 物品空间（character_items.space）。与客户端页签（tab）的对应：
 *  - space 0 = 主背包（客户端 tab 0）：slot 0 金币（虚拟，值取 characters.gold，不存行）、1 复活币（itemId 1）、
 *    2 保留、3..8 快捷栏、9..40 装备、41..72 消耗品、73..104 材料、105..136 副职材料、137..168 任务物品。
 *  - space 1 = 个人仓库（客户端 tab 2，见 cargo 库）；space 2 = 账号金库（预留）。
 *  - space 3 = 穿戴栏（客户端 tab 3，C# DB tab 3）：0..8 时装、9 武器、10 称号、11 上衣、12 头肩、13 下装、14 鞋、
 *    15 腰带、16 项链、17 手镯、18 戒指、19 宠物、20..22 宠物装备（pvf.items wearSlot）。
 *  - space 4 = 时装栏（客户端 tab 1，A12 itemspace 1）：slot 0..104，只放时装（pvf.items space === 1，wearSlot 0..8）。
 *    角色库的 space 号与网络 tab 号不完全相同，对应关系见 WIRE / wireToSpace / spaceToWire。
 * 说明：C# 数据库主背包 tab=1、穿戴 tab=3，网络上主背包 tab=0（MapClientTabToDbTab）；这里直接用客户端页签号作 space。
 */
const SPACE = Object.freeze({ BAG: 0, STORAGE: 1, VAULT: 2, WORN: 3, AVATAR: 4, CREATURE: 7 });

/** 主背包槽位区间（C#）。AVATAR 是时装栏（space 4）的槽位区间（A12：0..104）。 */
const SLOTS = Object.freeze({
  GOLD: 0, COIN: 1, WIN_POINT: 2, QUICK_START: 3, QUICK_END: 8,
  EQUIP: [9, 40], CONSUMABLE: [41, 72], MATERIAL: [73, 104], EXPERT: [105, 136], QUEST: [137, 168],
  AVATAR: [0, 104], ARTIFACT: [140, 188],
});

/** 复活币物品编号（coin.stk）、决斗胜点编号（medal.stk）与新角色默认复活币数量（C# GetOrInitLifeCoins）。 */
const COIN_ITEM = 1;
const WIN_POINT_ITEM = 2;
const COIN_DEFAULT = 10;

// Explicit opt-in for newly generated equipment. Never derive a transfer,
// buyback, GM, quest, or previously stored item's state from rarity.
function initialSeal(itemId) {
  const def = defOf(itemId);
  if (!def || !def.isEquipment() || def.isQuestItem) return 0;
  return def.attachType === '[sealing]' || def.attachType === '[sealing trade]' ? 1 : 0;
}

function defOf(itemId) {
  return itemId > 0 ? pvf.items.get(itemId) : null;
}

/**
 * 是否装备（PVF kind = equipment）。
 * @param {number} itemId
 * @returns {boolean}
 */
function isEquipment(itemId) {
  const d = defOf(itemId);
  return !!(d && d.isEquipment());
}

/**
 * 是否时装（PVF 装扮类装备，pvf.items space === 1 / wearSlot 0..8）。时装放在时装栏（space 4，客户端 tab 1），不进主背包。
 * @param {number} itemId
 * @returns {boolean}
 */
function isAvatarItem(itemId) {
  const d = defOf(Number(itemId));
  return !!(d && d.isEquipment() && Number(d.space) === 1);
}

/**
 * 是否为塔内临时道具（6500..6999：如 (塔) 无色小晶块 #6515、(塔) 药剂 #6516..#6524 等）。
 * 仅可在死亡之塔/迷妄之塔中使用，离开塔或选角时自动清空。
 * @param {number} itemId
 * @returns {boolean}
 */
function isTowerItem(itemId) {
  const id = Number(itemId);
  return id >= 6500 && id < 7000;
}

/**
 * 清理背包与穿戴栏里的全部塔内临时道具（6500..6999）。
 * @param {Session} s
 * @param {boolean} [notify=false] 是否有删除时立即下发 0:13 同步
 * @returns {number} 删除的格子数
 */
function clearTowerItems(s, notify) {
  if (!s || !s.ch) return 0;
  const ch = s.ch;
  const removed = [];
  for (const space of [SPACE.BAG, SPACE.WORN]) {
    for (const r of Array.from(ch.items.where(space))) {
      if (isTowerItem(r.itemId)) removed.push({ space, slot: r.slot, itemId: r.itemId });
    }
  }
  if (removed.length === 0) return 0;
  for (const r of removed) ch.items.remove(r.space, r.slot);
  if (notify) sendFull(s);
  log.info('清理塔内临时道具', removed.length, '格', 'char=' + ch.id);
  return removed.length;
}

/**
 * 物品放入时的归属空间：时装 → space 4（时装栏），宠物装备 → space 7，其余 → space 0（主背包）。
 * @param {number} itemId
 * @returns {number}
 */
function homeSpace(itemId) {
  return isAvatarItem(itemId) ? SPACE.AVATAR : isArtifact(itemId) ? SPACE.CREATURE : SPACE.BAG;
}

// A12: pet gear only. Never treat pets (0..139) or feed (189..237) as gear.
function isArtifact(id) {
  const d = defOf(Number(id));
  return !!(d && d.isEquipment() && d.category === 'artifact' && d.space === WIRE.CREATURE &&
    d.spaceSlotStart === SLOTS.ARTIFACT[0] && d.spaceSlotEnd === SLOTS.ARTIFACT[1] &&
    d.wearSlot >= 20 && d.wearSlot <= 22);
}
function artifactSlot(slot) {
  return Number.isInteger(slot) && slot >= SLOTS.ARTIFACT[0] && slot <= SLOTS.ARTIFACT[1];
}
function nextArtifact(ch) {
  return firstEmptyIn(ch, SPACE.CREATURE, SLOTS.ARTIFACT[0], SLOTS.ARTIFACT[1]);
}
function artifactRoom(ch, n) {
  for (let i=SLOTS.ARTIFACT[0]; i<=SLOTS.ARTIFACT[1] && n>0; i++)
    if (!ch.items.has(SPACE.CREATURE,i)) n--;
  return n === 0;
}
// Called once at selection, before the initial inventory snapshot, never on a timer.
function normalizeArtifacts(s) {
  const ch = s.ch;
  let moved = 0;
  for (const r of Array.from(ch.items.where(SPACE.BAG))) {
    if (r.slot < SLOTS.QUICK_START || r.count !== 1 || isExpired(r) || !isArtifact(r.itemId)) continue;
    const slot = nextArtifact(ch);
    if (slot < 0) break;
    ch.items.move([SPACE.BAG,r.slot],[SPACE.CREATURE,slot]);
    moved++;
  }
  return moved;
}
function sendArtifactFull(s) {
  const rows = s.ch.items.where(SPACE.CREATURE).filter(r =>
    artifactSlot(r.slot) && isArtifact(r.itemId) && !isExpired(r));
  const w = writer().u8(WIRE.CREATURE).u16(rows.length);
  for (const r of rows) writeRow(w,r);
  s.notify(P.S2C.ITEM_LIST,w);
}

/**
 * 物品在网络包里的 count 字段：装备 = 品级种子（grade 0..4 → 50/250/550/850/999，问题 #4，C# GmService），
 * 可堆叠物品 = 数量。时装也按装备发品级种子：IDA 看到客户端把这个值连同强化等级一起交给外观构建函数（sub_4701D0 → sub_46B5E0，疑似按它选 [layer variation] 图层），发 0 会在选角时崩溃。
 * @param {ItemRow|Object} row 物品行或 {itemId,count,grade}
 * @returns {number}
 */
function wireCount(row) {
  if (row.itemId > 0 && isEquipment(row.itemId)) {
    const g = Math.max(0, Math.min(4, Number(row.grade == null ? 4 : row.grade)));
    return P.GRADE_SEEDS[g];
  }
  return Math.max(0, Number(row.count || 0));
}

/**
 * 写一条 21 字节背包记录：u16 slot + u32 itemId + u32 count + u8 upgrade + u16 durability + u8 封装 + u32 附魔卡片
 * + u8 增幅类型 + u16 增幅数值（A12 BuildInventorySync 字段顺序；C# 后 8 字节写 0，这里有值才写，无值同样为 0）。
 * @param {PacketWriter} w
 * @param {{slot:number,itemId:number,count:number,upgrade?:number,durability?:number,grade?:number}} r
 */
/**
 * 时装栏（tab 1）第 3 个 u32 字段是剩余秒数（A12 AvatarRemainingSeconds），不是装备品级种子 999。
 * 永久时装（expireAt=0）发 0；发 999 会被客户端显示成“剩余时间 : 1小时”。
 */
function avatarRemainingSeconds(r) {
  const exp = Number(r && r.expireAt || 0);
  if (exp <= 0) return 0;
  return Math.max(1, Math.min(2147483647, Math.floor(exp - server.unix)));
}

function writeRow(w, r, isAvatarTab) {
  const dataVal = r.itemId
    ? (isAvatarTab ? avatarRemainingSeconds(r) : wireCount(r))
    : (r.slot === 0 ? Math.max(0, Number(r.count || 0)) : 0);
  w.u16(r.slot).u32(r.itemId || 0).u32(dataVal).u8(r.itemId ? (r.upgrade || 0) : 0).u16(r.itemId ? (r.durability || 0) : 0)
    .u8(r.itemId && r.seal ? 1 : 0).u32(r.itemId ? (r.enchantCard || 0) : 0)
    .u8(r.itemId ? (r.amplifyType || 0) : 0).u16(r.itemId ? (r.amplifyValue || 0) : 0);
  if (isAvatarTab && r.itemId > 0) {
    w.u32(30).zero(30); // AvatarSockets
  }
  w.u32(0); // 2011 CN A12 extra u32 per item (DNF_test.exe 0x00438A9F / 0x00450A6E)
}

/**
 * 主背包的客户端行（含 slot 0 金币、slot 1 复活币、slot 2 决斗胜点，对应 A12 CharacterCurrencyItems），按槽位升序。
 * @param {Session} s 已选角色的会话
 * @returns {Array<{slot:number,itemId:number,count:number,upgrade:number,durability:number,grade:number}>}
 */
function toClientRows(s) {
  const ch = s.ch;
  const out = [{ slot: 0, itemId: 0, count: Math.max(0, ch.gold), upgrade: 0, durability: 0, grade: 0 }];
  const rows = ch.items.where(SPACE.BAG);
  let coinRow = null;
  for (const r of rows) if (r.slot === SLOTS.COIN && r.itemId > 0) coinRow = r;
  if (coinRow) {
    out.push({ slot: 1, itemId: coinRow.itemId, count: coinRow.count, upgrade: 0, durability: 0, grade: 0 });
  } else {
    out.push({ slot: 1, itemId: COIN_ITEM, count: COIN_DEFAULT, upgrade: 0, durability: 0, grade: 0 });
  }
  out.push({ slot: 2, itemId: WIN_POINT_ITEM, count: Math.max(0, Number(ch.winPoint || 0)), upgrade: 0, durability: 0, grade: 0 });
  for (const r of rows) {
    if (r.slot <= SLOTS.WIN_POINT || r.itemId <= 0) continue;
    out.push({
      slot: r.slot, itemId: r.itemId, count: r.count, upgrade: r.upgrade, durability: r.durability, grade: r.grade,
      seal: r.seal, enchantCard: r.enchantCard, amplifyType: r.amplifyType, amplifyValue: r.amplifyValue
    });
  }
  return out;
}

/**
 * 时装栏（space 4，客户端 tab 1）的客户端行，按槽位升序。
 * @param {Session} s
 */
function avatarClientRows(s) {
  const out = [];
  for (const r of s.ch.items.where(SPACE.AVATAR)) {
    if (r.slot < 0 || r.itemId <= 0) continue;
    out.push({ slot: r.slot, itemId: r.itemId, count: r.count, upgrade: r.upgrade, durability: r.durability, grade: r.grade,
      seal: r.seal, enchantCard: r.enchantCard, amplifyType: r.amplifyType, amplifyValue: r.amplifyValue, expireAt: r.expireAt || 0 });
  }
  return out;
}

/**
 * 把误放在主背包里的时装搬到时装栏（旧版本把时装放在主背包 9..40；时装栏满了的留在原地）。幂等，选角/整理时调用。
 * @param {Session} s
 * @returns {number} 搬动的件数
 */
function normalizeAvatars(s) {
  if (!s || !s.ch) return 0;
  const ch = s.ch;
  let moved = 0;
  for (const r of Array.from(ch.items.where(SPACE.BAG))) {
    if (r.slot < SLOTS.QUICK_START || !(r.itemId > 0) || !isAvatarItem(r.itemId)) continue;
    const slot = firstEmptyIn(ch, SPACE.AVATAR, SLOTS.AVATAR[0], SLOTS.AVATAR[1]);
    if (slot < 0) break;
    ch.items.move([SPACE.BAG, r.slot], [SPACE.AVATAR, slot]);
    moved++;
  }
  if (moved) log.info('时装迁移到时装栏', s.ch.id, moved, '件');
  return moved;
}

/**
 * 发送主背包与时装栏全量（cls=0 id=13，静默加载，不弹“获得”提示）。gold 变化后也用它刷新金币（C#）。
 * 载荷：u8 tab + u16 数量 + N×21 字节（tab 0 主背包、tab 1 时装栏；仓库 tab 2 多一个格数字段，见 cargo 库）。
 * @param {Session} s
 */
function sendFull(s) {
  if (!s.ch) return;
  purgeExpired(s);
  normalizeAvatars(s);
  const rows = toClientRows(s);
  const w = writer().u8(0).u16(rows.length);
  for (const r of rows) writeRow(w, r);
  s.notify(P.S2C.ITEM_LIST, w);
  sendAvatarFull(s);
  if (s.ch.items.where(SPACE.CREATURE).length) sendArtifactFull(s);
}

/** 只发时装栏全量（tab 1）。 */
function sendAvatarFull(s) {
  if (!s.ch) return;
  const rows = avatarClientRows(s);
  const w = writer().u8(WIRE.AVATAR).u16(rows.length);
  for (const r of rows) writeRow(w, r, true);
  s.notify(P.S2C.ITEM_LIST, w);
}

/**
 * 发送增量（cls=0 id=14，弹左下角“获得 xxx”提示）。行按所在空间分组：时装发 tab 1，宠物装备发 tab 7，其余发 tab 0。
 * rows 可以是 ItemRow，或 {slot, itemId:0} 表示该格已清空；金币变化可传 {slot:0, itemId:0, count:gold}。
 * @param {Session} s
 * @param {Array<ItemRow|Object>} rows
 */
function sendDelta(s, rows) {
  if (!s.ch || !rows || rows.length === 0) return;
  const bag = [], avatar = [], pet = [];
  for (const r of rows) {
    if (!r) continue;
    if (r.space === SPACE.CREATURE) {
      if (artifactSlot(r.slot) && (!r.itemId || isArtifact(r.itemId))) pet.push(r);
    } else (r.space === SPACE.AVATAR ? avatar : bag).push(r);
  }
  if (bag.length) {
    const w = writer().u8(0).u16(bag.length);
    for (const r of bag) {
      if (r.slot === 0 && !r.itemId) w.u16(0).u32(0).u32(Math.max(0, s.ch.gold)).u8(0).u16(0).u8(0).u32(0).u8(0).u16(0).u32(0);
      else writeRow(w, r);
    }
    s.notify(P.S2C.UPDATE_ITEM_LIST, w);
  }
  if (pet.length) {
    const w = writer().u8(WIRE.CREATURE).u16(pet.length);
    for (const r of pet) writeRow(w,r);
    s.notify(P.S2C.UPDATE_ITEM_LIST,w);
  }
  if (avatar.length) {
    const w = writer().u8(WIRE.AVATAR).u16(avatar.length);
    for (const r of avatar) writeRow(w, r, true);
    s.notify(P.S2C.UPDATE_ITEM_LIST, w);
  }
}

/**
 * 确保复活币行存在（C# GetOrInitLifeCoins），返回复活币数量。
 * @param {Character} ch
 * @returns {number}
 */
function ensureCoins(ch) {
  const r = ch.items.get(SPACE.BAG, SLOTS.COIN);
  if (r && r.itemId === COIN_ITEM) return r.count;
  if (r) return 0; // 槽位 1 被其他物品占用（旧数据），不覆盖
  ch.items.put([SPACE.BAG, SLOTS.COIN], { itemId: COIN_ITEM, count: COIN_DEFAULT, durability: 0 });
  return COIN_DEFAULT;
}

/**
 * 主背包 [start, end] 区间第一个空格，没有返回 0。
 * @param {Character} ch
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
function firstEmpty(ch, start, end) {
  for (let slot = start; slot <= end; slot++) if (!ch.items.has(SPACE.BAG, slot)) return slot;
  return 0;
}

/**
 * 指定空间 [start, end] 区间第一个空格，没有返回 -1（时装栏槽位从 0 开始，不能用 firstEmpty 的 0 表示“没有”）。
 * @param {Character} ch
 * @param {number} space
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
function firstEmptyIn(ch, space, start, end) {
  for (let slot = start; slot <= end; slot++) if (!ch.items.has(space, slot)) return slot;
  return -1;
}

/**
 * 物品对应的背包区间（pvf.items slotStart/slotEnd，缺省装备栏 9..40）。
 * @param {number} itemId
 * @returns {number[]} [start, end]
 */
function rangeOf(itemId) {
  const d = defOf(itemId);
  if (!d || d.slotStart <= 0) return SLOTS.EQUIP.slice();
  return [d.slotStart, d.slotEnd];
}

/**
 * 放入物品（C# SqliteDb.AddInventoryItem 规则）：
 *  可堆叠：先叠到快捷栏 3..8 同物品，再叠到对应页签同物品；消耗品空位优先快捷栏，其余优先对应页签，满了溢出到快捷栏。
 *  装备：每件一格、数量恒 1、耐久写满（PVF [durability]），opts.upgrade 强化，opts.grade 品级（缺省 4 最上级）。
 * 不发包，调用方随后 sendDelta(s, [row])。
 * @param {Session} s 已选角色的会话
 * @param {number} itemId 物品编号（0 = 金币，等同 addGold）
 * @param {number} [count=1] 数量（装备为件数）
 * @param {{upgrade?:number, grade?:number, durability?:number, expireAt?:number, locked?:number, seal?:number}} [opts]
 * @returns {ItemRow|null} 放入的行（装备多件时为最后一件；全部行用 addItems）；背包满返回 null
 */
function addItem(s, itemId, count, opts) {
  const rows = addItems(s, itemId, count, opts);
  return rows.length ? rows[rows.length - 1] : null;
}

/**
 * 同 addItem，但返回全部放入/变化的行（装备多件、或部分放入时使用）。金币返回 [{slot:0}] 形式的虚拟行。
 * @param {Session} s
 * @param {number} itemId
 * @param {number} [count=1]
 * @param {Object} [opts]
 * @returns {Array<ItemRow|Object>}
 */
function addItems(s, itemId, count, opts) {
  const ch = s.ch;
  const n = Math.max(1, Math.floor(Number(count || 1)));
  opts = opts || {};
  if (itemId === 0) {
    addGold(s, n);
    return [{ slot: 0, itemId: 0, count: ch.gold }];
  }
  const def = defOf(itemId);
  if (!def) return [];
  const [start, end] = rangeOf(itemId);
  const out = [];
  if (def.isEquipment()) {
    const dur = opts.durability != null ? opts.durability : def.durability;
    const grade = opts.grade != null ? Math.max(0, Math.min(4, opts.grade)) : 4;
    const avatar = isAvatarItem(itemId), artifact = isArtifact(itemId);
    for (let i = 0; i < n; i++) {
      let space = SPACE.BAG;
      let slot;
      if (artifact) {
        space = SPACE.CREATURE;
        slot = nextArtifact(ch);
        if (slot < 0) break;
      } else if (avatar) {
        space = SPACE.AVATAR;
        slot = firstEmptyIn(ch, SPACE.AVATAR, SLOTS.AVATAR[0], SLOTS.AVATAR[1]);
        if (slot < 0) break;
      } else {
        slot = firstEmpty(ch, start, end);
        if (!slot) slot = firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END);
        if (!slot) break;
      }
      out.push(ch.items.put([space, slot], {
        itemId, count: 1, upgrade: Math.max(0, Math.min(31, opts.upgrade || 0)), durability: dur, grade,
        amplifyType: 0, amplifyValue: 0, seal: Number(opts.seal) === 1 ? 1 : 0, locked: opts.locked || 0, expireAt: opts.expireAt || 0,
      }));
    }
    return out;
  }
  // 可堆叠：先叠加
  const bag = ch.items.where(SPACE.BAG);
  let target = null;
  for (const r of bag) if (r.itemId === itemId && r.slot >= SLOTS.QUICK_START && r.slot <= SLOTS.QUICK_END) { target = r; break; }
  if (!target) for (const r of bag) if (r.itemId === itemId && r.slot >= start && r.slot <= end) { target = r; break; }
  if (target) {
    target.count = target.count + n;
    return [target];
  }
  const consumable = start === SLOTS.CONSUMABLE[0];
  let slot = consumable ? firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END) || firstEmpty(ch, start, end)
    : firstEmpty(ch, start, end) || firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END);
  if (!slot) return [];
  return [ch.items.put([SPACE.BAG, slot], {
    itemId, count: n, upgrade: 0, durability: 0, grade: 0, locked: opts.locked || 0, expireAt: opts.expireAt || 0,
  })];
}

/**
 * 删除一格物品。
 * @param {Session} s
 * @param {number} space 空间
 * @param {number} slot 槽位
 * @returns {Object|null} 被删除的行快照 {space, slot, itemId, count}，不存在返回 null
 */
function removeItem(s, space, slot) {
  const r = s.ch.items.get(space, slot);
  if (!r) return null;
  const snap = { space, slot, itemId: r.itemId, count: r.count };
  s.ch.items.remove(space, slot);
  return snap;
}

/**
 * 按物品编号扣除 n 个（C# ConsumeInventoryItems：主背包槽位 ≥3，从后往前）。不足时扣到 0 为止。
 * @param {Session} s
 * @param {number} itemId
 * @param {number} n
 * @returns {{consumed: Array<{slot:number,count:number}>, changed: Array<ItemRow|Object>, missing:number}}
 *   consumed 供 1:36 等回包，changed 可直接 sendDelta，missing 为没扣够的数量
 */
function removeCount(s, itemId, n) {
  const consumed = [], changed = [];
  let left = Math.max(0, Math.floor(n));
  const rows = s.ch.items.where(SPACE.BAG).filter(r => r.slot >= SLOTS.QUICK_START && r.itemId === itemId && r.count > 0);
  for (let i = rows.length - 1; i >= 0 && left > 0; i--) {
    const r = rows[i];
    const take = Math.min(left, r.count);
    consumed.push({ slot: r.slot, count: take });
    left -= take;
    if (r.count <= take) {
      const slot = r.slot;
      s.ch.items.remove(SPACE.BAG, slot);
      changed.push({ slot, itemId: 0, count: 0 });
    } else {
      r.count = r.count - take;
      changed.push(r);
    }
  }
  return { consumed, changed, missing: left };
}

/**
 * 主背包 + 穿戴栏中某物品的总数（装备按件数）。
 * @param {Session} s
 * @param {number} itemId
 * @returns {number}
 */
function countOf(s, itemId) {
  const id = Number(itemId);
  if (id === 0) return Math.max(0, Number(s.ch.gold || 0));
  if (id === WIN_POINT_ITEM) return Math.max(0, Number(s.ch.winPoint || 0));
  let n = 0;
  for (const r of s.ch.items.where(SPACE.BAG)) if (r.itemId === id) n += isEquipment(id) ? 1 : r.count;
  return n;
}

/**
 * 金币增减（金币唯一存放于 characters.gold，背包 slot 0 只是下发时的虚拟行，与 C# 一致）。
 * @param {Session} s
 * @param {number} delta 正数增加、负数扣除
 * @returns {boolean} 扣除时余额不足返回 false 且不修改
 */
function addGold(s, delta) {
  const cur = Number(s.ch.gold || 0);
  if (cur + delta < 0) return false;
  s.ch.gold = Math.min(LIMIT.GOLD, cur + delta); // 上限 int32（C# int Gold），超出部分截断
  return true;
}

/**
 * 当前金币。
 * @param {Session} s
 * @returns {number}
 */
function gold(s) {
  return Number(s.ch.gold || 0);
}

/**
 * 物品锁列表 0:270（C# SendItemLockList）：u16 数量 + N×(u8 tab, u16 slot, u8 状态 1=锁定, u32 剩余解锁秒数)。
 * @param {Session} s
 */
function sendLockList(s) {
  const locked = s.ch.items.list().filter(r => r.locked && spaceToWire(r.space) >= 0);
  const w = writer().u16(locked.length);
  for (const r of locked) w.u8(spaceToWire(r.space)).u16(r.slot).u8(1).u32(0);
  s.notify(P.S2C.ITEM_LOCK_LIST, w);
}

// ============================================================================
// 以下为物品/商业协议追加的工具（不改变上面已有导出的签名）
// ============================================================================

/** 数值上限：金币 / 点券 / 单格数量（C# 用 int 存储，客户端字段为 u32，取 int32 上限）。 */
const LIMIT = Object.freeze({ GOLD: 2147483647, CERA: 2147483647, COUNT: 2147483647 });

/**
 * 网络空间号（客户端 itemspace）：0 主背包、1 时装栏（A12 itemspace 1，存 character_items space 4）、2 个人仓库（A12 cargo）、3 穿戴栏、
 * 7 宠物栏（仅 140..188 宠物装备）；12 = 账号金库（未确认，DNF_test.exe 是否有账号金库界面与其空间号均未抓包确认，暂定 12）。
 */
const WIRE = Object.freeze({ BAG: 0, AVATAR: 1, CARGO: 2, WORN: 3, CREATURE: 7, VAULT: 12 });

/**
 * 网络空间号 → character_items.space。时装栏在库中为 space 4，仓库为 space 1（见本文件顶部 SPACE），账号金库不在角色物品表（存 s.account.kv 'vault'），返回 -1。
 * @param {number} wire
 * @returns {number}
 */
function wireToSpace(wire) {
  if (wire === WIRE.BAG) return SPACE.BAG;
  if (wire === WIRE.AVATAR) return SPACE.AVATAR;
  if (wire === WIRE.CARGO) return SPACE.STORAGE;
  if (wire === WIRE.CREATURE) return SPACE.CREATURE;
  if (wire === WIRE.WORN) return SPACE.WORN;
  return -1;
}

/**
 * character_items.space → 网络空间号（0→0、4→1、1→2、3→3），其他 -1。
 * @param {number} space
 * @returns {number}
 */
function spaceToWire(space) {
  if (space === SPACE.BAG) return WIRE.BAG;
  if (space === SPACE.AVATAR) return WIRE.AVATAR;
  if (space === SPACE.STORAGE) return WIRE.CARGO;
  if (space === SPACE.CREATURE) return WIRE.CREATURE;
  if (space === SPACE.WORN) return WIRE.WORN;
  return -1;
}

/** 物品定义（pvf.items.get），0 或不存在返回 null。 */
function itemDef(itemId) {
  return defOf(Number(itemId));
}

/** 堆叠上限：装备 1，可堆叠取 PVF [stack limit]（缺省 1000000，A12），再截断到 LIMIT.COUNT。 */
function stackLimit(itemId) {
  const d = defOf(Number(itemId));
  if (!d) return 1;
  if (d.isEquipment()) return 1;
  return Math.max(1, Math.min(LIMIT.COUNT, Number(d.stackLimit || 1000000)));
}

/** 时限物品是否已到期（expireAt 为 unix 秒，0 永久）。 */
function isExpired(row, now) {
  const t = Number(row && row.expireAt || 0);
  return t > 0 && t <= (now || server.unix);
}

/**
 * 删除角色身上全部已到期的时限物品（背包、仓库、穿戴栏），返回被删除的 {space, slot, itemId}。sendFull 会先调用本函数；
 * 物品协议在取物品时用 liveRow 判定到期。删到穿戴栏时调用方需刷新属性/外观（见 equip 库 refresh）。
 * @param {Session} s
 * @returns {Array<{space:number,slot:number,itemId:number}>}
 */
function purgeExpired(s) {
  const out = [];
  if (!s || !s.ch) return out;
  const now = server.unix;
  for (const r of s.ch.items.list()) {
    if (isExpired(r, now)) out.push({ space: r.space, slot: r.slot, itemId: r.itemId });
  }
  for (const r of out) s.ch.items.remove(r.space, r.slot);
  if (out.length) log.info('时限物品到期删除', out.length, '件', JSON.stringify(out));
  return out;
}

/**
 * 取一格物品；已到期则删除并返回 null。
 * @param {Session} s
 * @param {number} space character_items.space
 * @param {number} slot
 * @returns {ItemRow|null}
 */
function liveRow(s, space, slot) {
  const r = s.ch.items.get(space, slot);
  if (!r || !(r.itemId > 0)) return null;
  if (isExpired(r)) {
    s.ch.items.remove(space, slot);
    return null;
  }
  return r;
}

/** 物品行可复制的字段（移动到仓库/金库/邮件/摊位时保留完整实例）。 */
const ITEM_FIELDS = Object.freeze(['itemId', 'count', 'upgrade', 'durability', 'grade', 'amplifyType', 'amplifyValue',
  'seal', 'locked', 'expireAt', 'enchantCard']);

/**
 * 把物品行复制成普通对象（数字字段 + extra 字节转数字数组，便于 JSON 存入 kv；extra 存时装插槽，见 avatar 库）。
 * @param {ItemRow|Object} row
 * @returns {Object}
 */
function copyFields(row) {
  const o = {};
  for (const k of ITEM_FIELDS) o[k] = row[k] == null ? 0 : Number(row[k]);
  const ex = row.extra;
  o.extra = ex != null && ex.length > 0 ? Array.from(ex, b => b & 0xFF) : null;
  return o;
}

/** put 用的值（extra 为数字数组时转成 Uint8Array 写入 VARBINARY）。 */
function putValues(o) {
  const v = {};
  for (const k of ITEM_FIELDS) v[k] = Number(o[k] || 0);
  v.extra = o.extra && o.extra.length ? new Uint8Array(Array.from(o.extra)) : null;
  return v;
}

/**
 * 快照背包/仓库/穿戴栏与金币，失败时 restore() 回滚（多步交易：先改再校验、失败整体还原，保证不丢物品）。
 * @param {Session} s
 * @returns {{restore: function():void}}
 */
function snapshot(s) {
  const ch = s.ch;
  const saved = ch.items.list().map(r => Object.assign({ space: r.space, slot: r.slot }, copyFields(r)));
  const gold = ch.gold;
  return {
    restore() {
      const keep = new Set(saved.map(r => r.space + ':' + r.slot));
      for (const r of ch.items.list()) if (!keep.has(r.space + ':' + r.slot)) ch.items.remove(r.space, r.slot);
      for (const r of saved) ch.items.put([r.space, r.slot], putValues(r));
      ch.gold = gold;
    },
  };
}

/** 两个可堆叠实例能否合并（同物品、同封装、都不限时）。 */
function canMerge(a, b) {
  return a.itemId === b.itemId && !Number(a.expireAt || 0) && !Number(b.expireAt || 0) && !!a.seal === !!b.seal;
}

/**
 * 把一个物品实例放进主背包（遵守堆叠上限，C# AddInventoryItem 槽位规则 + A12 StoreItem 的快捷栏叠加）：
 *  - 可堆叠：先叠到快捷栏 3..8 与对应页签同物品（不超过上限），剩余再找空格（消耗品优先快捷栏）。
 *  - 装备：每件一格，属性（强化/品级/耐久/增幅/封装/时限）原样保留；耐久缺省写满。
 * 不发包；返回变化的行与没放下的数量。
 * @param {Session} s
 * @param {Object} item {itemId, count, upgrade?, durability?, grade?, amplifyType?, amplifyValue?, seal?, expireAt?, enchantCard?, extra?}
 * @param {{noQuick?:boolean, range?:number[]}} [opts]
 * @returns {{rows: ItemRow[], left: number}}
 */
function storeItem(s, item, opts) {
  opts = opts || {};
  const ch = s.ch;
  const d = defOf(Number(item.itemId));
  let left = Math.max(0, Math.floor(Number(item.count || 1)));
  const rows = [];
  if (!d || left <= 0) return { rows, left };
  const range = opts.range || rangeOf(item.itemId);
  const quick = !opts.noQuick;
  if (d.isEquipment()) {
    const base = putValues(Object.assign({ upgrade: 0, grade: 4, durability: d.durability }, item, { count: 1 }));
    if (item.durability == null) base.durability = d.durability;
    if (item.grade == null) base.grade = 4;
    const avatar = isAvatarItem(item.itemId), artifact = isArtifact(item.itemId);
    while (left > 0) {
      if (artifact) {
        const slot = nextArtifact(ch);
        if (slot < 0) break;
        rows.push(ch.items.put([SPACE.CREATURE, slot], Object.assign({},base)));
        left--;
        continue;
      }
      if (avatar) {
        const aslot = firstEmptyIn(ch, SPACE.AVATAR, SLOTS.AVATAR[0], SLOTS.AVATAR[1]);
        if (aslot < 0) break;
        rows.push(ch.items.put([SPACE.AVATAR, aslot], Object.assign({}, base)));
        left--;
        continue;
      }
      let slot = firstEmpty(ch, range[0], range[1]);
      if (!slot && quick) slot = firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END);
      if (!slot) break;
      rows.push(ch.items.put([SPACE.BAG, slot], Object.assign({}, base)));
      left--;
    }
    return { rows, left };
  }
  const limit = stackLimit(item.itemId);
  const probe = { itemId: item.itemId, expireAt: item.expireAt || 0, seal: item.seal || 0 };
  const bag = ch.items.where(SPACE.BAG);
  const targets = [];
  if (quick) for (const r of bag) if (r.slot >= SLOTS.QUICK_START && r.slot <= SLOTS.QUICK_END && canMerge(r, probe)) targets.push(r);
  for (const r of bag) if (r.slot >= range[0] && r.slot <= range[1] && canMerge(r, probe)) targets.push(r);
  for (const r of targets) {
    if (left <= 0) break;
    const room = limit - Number(r.count || 0);
    if (room <= 0) continue;
    const n = Math.min(room, left);
    r.count = Number(r.count) + n;
    left -= n;
    rows.push(r);
  }
  const consumable = range[0] === SLOTS.CONSUMABLE[0];
  while (left > 0) {
    let slot;
    if (quick && consumable) slot = firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END) || firstEmpty(ch, range[0], range[1]);
    else slot = firstEmpty(ch, range[0], range[1]) || (quick ? firstEmpty(ch, SLOTS.QUICK_START, SLOTS.QUICK_END) : 0);
    if (!slot) break;
    const n = Math.min(limit, left);
    const v = putValues(Object.assign({ upgrade: 0, durability: 0, grade: 0 }, item, { count: n }));
    rows.push(ch.items.put([SPACE.BAG, slot], v));
    left -= n;
  }
  return { rows, left };
}

/**
 * 交易式发放多个物品：全部放下才算成功，否则回滚并返回 null（背包满）。不发包。
 * @param {Session} s
 * @param {Array<Object>} items storeItem 的 item 列表（itemId 0 = 金币）
 * @returns {ItemRow[]|null} 变化的行（去重）
 */
function storeAll(s, items) {
  const snap = snapshot(s);
  const changed = new Map();
  for (const it of items) {
    if (!it || !(it.count > 0)) continue;
    if (Number(it.itemId) === 0) {
      addGold(s, Number(it.count));
      continue;
    }
    const r = storeItem(s, it);
    if (r.left > 0) {
      snap.restore();
      return null;
    }
    for (const row of r.rows) changed.set(row.space + ':' + row.slot, row);
  }
  return Array.from(changed.values());
}

/**
 * 主背包能否放下这些物品（模拟后回滚，不改存档）。
 * @param {Session} s
 * @param {Array<Object>} items
 * @returns {boolean}
 */
function canStore(s, items) {
  const snap = snapshot(s);
  const ok = storeAll(s, items) !== null;
  snap.restore();
  return ok;
}

/**
 * 从一格扣除 n 个（装备整格删除），返回变化行（{slot, itemId:0} 表示清空），数量不足返回 null 且不修改。
 * @param {Session} s
 * @param {number} space
 * @param {number} slot
 * @param {number} n
 * @returns {Object|null}
 */
function takeFrom(s, space, slot, n) {
  const r = liveRow(s, space, slot);
  n = Math.floor(Number(n));
  if (!r || !(n > 0)) return null;
  const isEq = isEquipment(r.itemId);
  if (isEq ? n !== 1 : n > r.count) return null;
  if (isEq || n === Number(r.count)) {
    s.ch.items.remove(space, slot);
    return { slot, itemId: 0, count: 0, space };
  }
  r.count = Number(r.count) - n;
  return r;
}

/** 金币虚拟行（0:14 增量刷新金币用）。 */
function goldRow(s) {
  return { slot: 0, itemId: 0, count: Math.max(0, Number(s.ch.gold || 0)) };
}

/** 决斗胜点虚拟行（主背包 slot 2, itemId 2，0:14 增量刷新胜点用）。 */
function winPointRow(s) {
  return { slot: SLOTS.WIN_POINT, itemId: WIN_POINT_ITEM, count: Math.max(0, Number(s.ch.winPoint || 0)) };
}

/**
 * 发送 0:14 增量（同一槽位只保留最后一次，只发主背包行）。
 * @param {Session} s
 * @param {Array<Object>} rows
 * @param {boolean} [withGold=false] 额外附带金币行
 */
function sendChanged(s, rows, withGold) {
  const m = new Map();
  for (const r of rows || []) {
    if (!r) continue;
    if (r.space === SPACE.CREATURE) { m.set('p'+r.slot,r); continue; }
    if (r.space != null && r.space !== SPACE.BAG && r.space !== SPACE.AVATAR) continue;
    m.set((r.space === SPACE.AVATAR ? 'a' : 'b') + r.slot, r);
  }
  if (withGold) m.set('b0', goldRow(s));
  if (m.size) sendDelta(s, Array.from(m.values()));
}

/**
 * 同 storeAll，但返回每个落点的实际增加量（A12 分解/抽奖等回包里的 (槽位, 物品, 本次数量)）。背包满回滚并返回 null。
 * @param {Session} s
 * @param {Array<Object>} items
 * @returns {Array<{slot:number,itemId:number,count:number,row:ItemRow}>|null}
 */
function storeTracked(s, items) {
  const snap = snapshot(s);
  const out = [];
  for (const it of items) {
    if (!it || !(it.count > 0)) continue;
    if (Number(it.itemId) === 0) { addGold(s, Number(it.count)); continue; }
    const before = new Map();
    for (const r of s.ch.items.where(SPACE.BAG)) if (r.itemId === it.itemId) before.set(r.space + ':' + r.slot, Number(r.count));
    const res = storeItem(s, it);
    if (res.left > 0) { snap.restore(); return null; }
    for (const row of res.rows) {
      const key = row.space + ':' + row.slot;
      const added = isEquipment(row.itemId) ? 1 : Number(row.count) - (before.get(key) || 0);
      if (added > 0) out.push({ slot: row.slot, itemId: row.itemId, count: added, row });
      before.set(key, Number(row.count));
    }
  }
  return out;
}

/** 是否被物品锁锁定（C#：locked != 0 的物品不能出售/丢弃/分解/强化/交易）。 */
function isLocked(row) {
  return !!(row && Number(row.locked || 0));
}

/**
 * 整理时装栏（space 4）：按物品编号排序并压缩到 0..n-1。
 * @param {Session} s
 */
function sortAvatar(s) {
  const rows = s.ch.items.where(SPACE.AVATAR).filter(r => r.itemId > 0)
    .map(r => Object.assign({ slot: r.slot }, copyFields(r)));
  rows.sort((a, b) => a.itemId - b.itemId || a.slot - b.slot);
  for (const r of Array.from(s.ch.items.where(SPACE.AVATAR))) s.ch.items.remove(SPACE.AVATAR, r.slot);
  rows.forEach((r, i) => s.ch.items.put([SPACE.AVATAR, i], putValues(r)));
}

/**
 * 清理到期的时限物品，有删除时重新静默下发整个背包（0:13）。由 server.minute 每分钟投递到在线角色线程。
 * @param {Session} s
 * @returns {number} 删除的物品数
 */
function purgeExpiredAndSync(s) {
  if (!s || !s.ch) return 0;
  const removed = purgeExpired(s);
  if (removed.length > 0) {
    sendFull(s);
    log.info('时限物品到期删除', removed.length, '件');
  }
  return removed.length;
}

module.exports = {
  SPACE, SLOTS, COIN_ITEM, WIN_POINT_ITEM, COIN_DEFAULT, initialSeal,
  isEquipment, isAvatarItem, isTowerItem, clearTowerItems, homeSpace, wireCount, avatarRemainingSeconds, writeRow, toClientRows, avatarClientRows, sendFull, sendAvatarFull, sendDelta,
  isArtifact, artifactSlot, artifactRoom, normalizeArtifacts, sendArtifactFull,
  normalizeAvatars, sortAvatar, ensureCoins, firstEmpty, firstEmptyIn, rangeOf,
  addItem, addItems, removeItem, removeCount, countOf, addGold, gold, sendLockList,
  // 追加
  LIMIT, WIRE, ITEM_FIELDS, wireToSpace, spaceToWire, itemDef, stackLimit, isExpired, purgeExpired, liveRow,
  copyFields, putValues, snapshot, storeItem, storeAll, storeTracked, canStore, takeFrom, goldRow, winPointRow, sendChanged, isLocked,
  purgeExpiredAndSync,
};

