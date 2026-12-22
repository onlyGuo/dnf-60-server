// @kind library
// @name upgrade
// @title 强化 / 增幅 / 封装 / 宝珠附魔
// @category 公共库
// @desc 83 UPGRADE_ITEM（C# HandleUpgradeItem 字节格式，规则 pvf.items upgradeRule = A12 upgrade_rules.h：失败率、保持/降级/破碎、稀有度破碎等级与最大等级；A12 GM 必成）、218 INVEST_ITEM_AMPLIFY_OPTION（A12 etc/amplifyitem.etc）、84 MOD_ITEM_ATTR（A12 金蜡烛重新封装 / 万花筒重置品级）、290 ENCHANT_BY_BEAD（A12 宝珠附魔）。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

/**
 * GM 必成次数（A12 GmEffectPending effect 1：GM 账号下次强化必定成功）。存 s.account.kv 'upgradeGuarantee'。
 * @param {Session} s
 * @param {number} n 次数（0 清除）
 * @returns {string}
 */
function grantGuarantee(s, n) {
  if (!s || !s.account) return '账号不在线';
  s.account.kv.set('upgradeGuarantee', Math.max(0, Math.floor(Number(n) || 0)));
  return '已设置强化必成 ' + s.account.kv.get('upgradeGuarantee', 0) + ' 次';
}

function takeGuarantee(s) {
  const n = Number(s.account.kv.get('upgradeGuarantee', 0)) || 0;
  if (n <= 0) return false;
  s.account.kv.set('upgradeGuarantee', n - 1);
  return true;
}

/**
 * 强化一次。
 * @param {Session} s
 * @param {{mode:number, slot:number, itemKey:number, matSlot:number}} req
 * @returns {Object} 失败 {ok:false, error}；成功 {ok, mode, matSlot, matLeft, before, result, after, slot, yields}
 *   error（C#/A12）：17 状态不对、19 模式不支持、4 装备不符、199 已锁定、22 材料不符、23 不可强化部位、13 已达上限/无规则、10 金币不足、7 破碎产物背包满
 */
function upgrade(s, req) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 17 };
  // C#：mode > 0（增幅强化，A12 etc/amplifyupgrade.etc）不支持
  if (req.mode > 0) return { ok: false, error: 19 };
  const equip = I.liveRow(s, I.SPACE.BAG, req.slot);
  if (!equip || equip.itemId !== req.itemKey || req.slot < 3 || req.slot > 40 || req.slot === req.matSlot) return { ok: false, error: 4 };
  if (I.isLocked(equip)) return { ok: false, error: 199 };
  const mat = I.liveRow(s, I.SPACE.BAG, req.matSlot);
  if (!mat) return { ok: false, error: 22 };
  const def = I.itemDef(equip.itemId);
  if (!def || !def.isEquipment() || def.wearSlot < 9 || def.wearSlot > 18 || def.wearSlot === 10) return { ok: false, error: 23 };
  const before = Number(equip.upgrade || 0);
  const q = before >= 31 ? null : def.upgradeRule(before);
  if (!q || q.atMax()) return { ok: false, error: 13 };
  if (mat.itemId !== q.material || Number(mat.count) < q.materialCount) return { ok: false, error: 22 };
  if (I.gold(s) < q.gold) return { ok: false, error: 10 };
  const guaranteed = takeGuarantee(s);
  const success = guaranteed || q.roll();
  const result = success ? 0 : q.failureResult;
  const after = success ? before + 1 : q.levelAfterFailure;
  const snap = I.snapshot(s);
  const matLeft = Number(mat.count) - q.materialCount;
  I.takeFrom(s, I.SPACE.BAG, req.matSlot, q.materialCount);
  I.addGold(s, -q.gold);
  let yields = [];
  if (result === 3) {
    // 破碎：删除装备，按分解规则给晶块（C# RollDisjoint(false)）
    s.ch.items.remove(I.SPACE.BAG, req.slot);
    const roll = Array.from(def.rollDisjoint(false)).map(x => ({ itemId: x.itemId, count: x.count })).filter(x => x.count > 0);
    const got = I.storeTracked(s, roll);
    if (!got) { snap.restore(); return { ok: false, error: 7 }; }
    yields = got.map(x => ({ slot: x.slot, itemId: x.itemId, count: x.count }));
  } else {
    equip.upgrade = after;
  }
  if (success && q.notice) notice(s, equip.itemId, after, true);
  log.info('强化', equip.itemId, '+' + before, '→ +' + after, '结果', result, guaranteed ? '(GM 必成)' : '');
  return { ok: true, mode: req.mode, matSlot: req.matSlot, matLeft, before, result, after, slot: req.slot, yields };
}

/** 强化公告 0:86（A12：u8 1 + u8 成功 + u16 actor + u32 物品 + u8 等级，同频道广播）。 */
function notice(s, itemId, level, success) {
  const body = writer().u8(1).u8(success ? 1 : 0).u16(P.actorId(s.ch.id)).u32(itemId).u8(level);
  server.broadcast(0, 86, body, s.channelId);
}

/**
 * 1:83 回包（C# HandleUpgradeItem）：u8 1 + u8 mode + u16 材料槽 + u32 材料剩余 + u8 0(券) + u8 强化前 + u8 结果(0 成功 1 保持 2 降级 3 破碎) + u8 强化后 + u16 装备槽
 * + [结果 3：u8 产物数 + N×(u16 槽位 + u32 物品 + u32 数量)]。
 */
function upgradeReply(r) {
  const w = writer().u8(1).u8(r.mode).u16(r.matSlot).u32(Math.max(0, r.matLeft)).u8(0).u8(r.before).u8(r.result).u8(r.after).u16(r.slot);
  if (r.result === 3) {
    w.u8(r.yields.length);
    for (const y of r.yields) w.u16(y.slot).u32(y.itemId).u32(y.count);
  }
  return w;
}

// ---------------------------------------------------------------------------
// 增幅（A12 Handle_INVEST_ITEM_AMPLIFY_OPTION + item_amplify.h ReadAmplifyRules）
// ---------------------------------------------------------------------------

const RARITY_NAMES = ['`common`', '`uncommon`', '`rare`', '`unique`', '`epic`', '`chronicle`'];
let amplifyCache = null;

/** 解析 etc/amplifyitem.etc，无效返回 null。 */
function amplifyRules() {
  if (amplifyCache !== null) return amplifyCache || null;
  const t = T();
  const toks = t.tokens('etc/amplifyitem.etc');
  const out = { types: {}, base: {}, rarity: [0, 0, 0, 0, 0, 0], correction: [0, 0, 0, 0, 0, 0], minGrade: 0, materials: [{}, {}] };
  try {
    const map = t.values(toks, '[option mapping table]') || [];
    for (let i = 0; i + 1 < map.length; i += 2) out.types[map[i]] = t.num(map[i + 1]);
    const data = t.values(toks, '[option data]') || [];
    for (let i = 0; i + 2 < data.length; i += 3) out.base[out.types[data[i]]] = t.num(data[i + 2]);
    const rw = t.values(toks, '[rarity weight]') || [];
    for (let i = 0; i + 1 < rw.length; i += 2) { const r = RARITY_NAMES.indexOf(rw[i]); if (r >= 0) out.rarity[r] = t.real(rw[i + 1]) || 0; }
    const cg = t.values(toks, '[correction grade by rarity]') || [];
    for (let i = 0; i + 1 < cg.length; i += 2) { const r = RARITY_NAMES.indexOf(cg[i]); if (r >= 0) out.correction[r] = t.num(cg[i + 1]) || 0; }
    const ml = t.values(toks, '[equip level const]') || [];
    out.minGrade = t.num(ml[0]) || 0;
    ['[invest option]', '[reinvest option]'].forEach((tag, mode) => {
      const rows = t.values(toks, tag) || [];
      for (let i = 0; i + 2 < rows.length; i += 3) {
        const type = out.types[rows[i]];
        const key = t.num(rows[i + 1]), count = t.num(rows[i + 2]);
        if (type > 0 && key > 0 && count > 0) out.materials[mode][key] = { type, count };
      }
    });
    amplifyCache = Object.keys(out.materials[0]).length ? out : false;
  } catch (e) {
    log.warn('amplifyitem.etc 解析失败', String(e));
    amplifyCache = false;
  }
  return amplifyCache || null;
}

/**
 * 增幅：用增幅材料给 55 级以上稀有及以上装备附加/重置增幅属性（A12）。
 * @returns {Object} {ok, error} / {ok, mode, matSlot, matLeft, slot, type, value}
 */
function amplify(s, req) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 19 };
  if (req.mode > 1) return { ok: false, error: 17 };
  const item = I.liveRow(s, I.SPACE.BAG, req.slot);
  const mat = I.liveRow(s, I.SPACE.BAG, req.matSlot);
  if (!item || item.itemId !== req.key || req.slot === req.matSlot) return { ok: false, error: 17 };
  if (I.isLocked(item)) return { ok: false, error: 199 };
  const rules = amplifyRules();
  if (!rules) return { ok: false, error: 17 };
  const def = I.itemDef(item.itemId);
  if (!def || !def.isEquipment() || item.expireAt || def.wearSlot < 9 || def.wearSlot > 18 || def.wearSlot === 10 ||
    def.rarity < 2 || def.minLevel < 55 || item.durability < def.durability ||
    def.grade < rules.correction[def.rarity] || def.grade - rules.correction[def.rarity] < rules.minGrade) return { ok: false, error: 8 };
  const opt = rules.materials[req.mode][req.matKey];
  if (!mat || mat.itemId !== req.matKey || !opt || mat.count < opt.count) return { ok: false, error: 22 };
  if (req.mode === 0 && item.amplifyType) return { ok: false, error: 20 };
  if (req.mode === 1 && !(item.amplifyType >= 1 && item.amplifyType <= 4)) return { ok: false, error: 21 };
  if (item.upgrade & 31) return { ok: false, error: 18 };
  if (item.amplifyType === opt.type) return { ok: false, error: 23 };
  const value = Math.floor((rules.base[opt.type] || 0) * rules.rarity[def.rarity]);
  if (!(value >= 0) || value > 65535) return { ok: false, error: 17 };
  const matLeft = mat.count - opt.count;
  I.takeFrom(s, I.SPACE.BAG, req.matSlot, opt.count);
  item.amplifyType = opt.type;
  item.amplifyValue = value;
  return { ok: true, mode: req.mode, matSlot: req.matSlot, matLeft, slot: req.slot, type: opt.type, value };
}

// ---------------------------------------------------------------------------
// 84 MOD_ITEM_ATTR（A12 Handle_MOD_ITEM_ATTR + item_reseal.h）
// ---------------------------------------------------------------------------

/** etc/reseal.etc 费用：等级档消耗 × 稀有度权重 + 追加权重 × 已封装次数。 */
function resealCost(def, times) {
  const t = T();
  const toks = t.tokens('etc/reseal.etc');
  const grades = (t.values(toks, '[grade]') || []).map(t.num);
  const rarity = (t.values(toks, '[rarity weight]') || []).map(t.num);
  const extra = (t.values(toks, '[extended rarity weight]') || []).map(t.num);
  if (!grades.length || rarity.length !== 6 || extra.length !== 6 || !(def.grade > 0) || def.rarity > 5) return 0;
  const g = Math.min(Math.floor((def.grade - 1) / 10), grades.length - 1);
  return grades[g] * rarity[def.rarity] + extra[def.rarity] * times;
}

/**
 * 金蜡烛（cash/candle_goldwax.stk）：未封装的 [sealing] 装备重新封装，消耗按 reseal.etc；
 * 万花筒（cash/box_kaleido.stk）：随机重置品级（A12 QualitySeed → 本服 grade 0..4，问题 #4），消耗 1 个。
 * @returns {{ok:boolean, error?:number, waxSlot?:number, remaining?:number, operation?:number, row?:ItemRow}}
 */
function modAttr(s, slot, key, waxSlot) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 19 };
  const equip = I.liveRow(s, I.SPACE.BAG, slot);
  const wax = I.liveRow(s, I.SPACE.BAG, waxSlot);
  if (equip && I.isLocked(equip)) return { ok: false, error: 199 };
  if (!equip || equip.itemId !== key || !wax || slot === waxSlot || equip.expireAt) return { ok: false, error: 19 };
  const def = I.itemDef(key);
  const wdef = I.itemDef(wax.itemId);
  if (!def || !def.isEquipment() || !wdef) return { ok: false, error: 19 };
  const path = String(wdef.path || '').toLowerCase();
  let op = 0, cost = 0;
  if (path.endsWith('cash/box_kaleido.stk')) {
    op = 2; cost = 1;
  } else if (path.endsWith('cash/candle_goldwax.stk') && !equip.seal && def.attachType === '[sealing]' && def.equipType !== '[title name]') {
    cost = resealCost(def, 0);
    if (cost > 0) op = 1;
  }
  if (!op || wax.count < cost) return { ok: false, error: 19 };
  const remaining = wax.count - cost;
  I.takeFrom(s, I.SPACE.BAG, waxSlot, cost);
  if (op === 2) equip.grade = util.random(0, 4);
  else equip.seal = 1;
  return { ok: true, waxSlot, remaining, operation: op, row: equip };
}

// ---------------------------------------------------------------------------
// 290 ENCHANT_BY_BEAD（A12 Handle_ENCHANT_BY_BEAD）
// ---------------------------------------------------------------------------

/**
 * 宝珠附魔：宝珠（[stackable type] `[enchant waste]`，[monster card id] 指向卡片）给装备写入附魔卡片；
 * 卡片 [string data] 中须含该装备的 [equipment type]。
 * @returns {{ok:boolean, error?:number, rows?:Array}}
 */
function beadEnchant(s, beadSlot, equipSlot) {
  const I = inv();
  const t = T();
  if (!s.ch || P.inDungeon(s) || beadSlot < 3 || equipSlot < 3 || beadSlot === equipSlot) return { ok: false, error: 17 };
  const bead = I.liveRow(s, I.SPACE.BAG, beadSlot);
  const equip = I.liveRow(s, I.SPACE.BAG, equipSlot);
  if (!bead || !equip || !I.isEquipment(equip.itemId) || I.isEquipment(bead.itemId)) return { ok: false, error: 17 };
  if (I.isLocked(equip)) return { ok: false, error: 199 };
  const bt = t.itemTokens(bead.itemId);
  const st = bt.indexOf('[stackable type]');
  const ci = bt.indexOf('[monster card id]');
  const card = ci >= 0 ? t.num(bt[ci + 1]) : 0;
  if (st < 0 || bt[st + 1] !== '`[enchant waste]`' || !(card > 0)) return { ok: false, error: 17 };
  const ct = t.itemTokens(card);
  const sd = t.values(ct, '[string data]') || [];
  const def = I.itemDef(equip.itemId);
  if (sd.indexOf('`' + def.equipType + '`') < 0) return { ok: false, error: 23 };
  const beadRow = I.takeFrom(s, I.SPACE.BAG, beadSlot, 1);
  equip.enchantCard = card;
  return { ok: true, rows: [beadRow, equip] };
}

module.exports = { grantGuarantee, upgrade, upgradeReply, notice, amplifyRules, amplify, resealCost, modAttr, beadEnchant };
