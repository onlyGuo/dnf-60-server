// @kind library
// @name lottery
// @title 礼盒 / 抽奖 / 自动售货机 / 免费复活币
// @category 公共库
// @desc 29 LOTTERY（A12 lottery_rules.h ReadLotteryRule：[legacy]/[stackable legacy]/[upgradable legacy] 的 [int data] 十万分率抽取）、221 MULTI_BOX_LOTTERY（A12 ReadMultiLotteryRule，箱子+钥匙）、170 USE_BOOSTER_ITEM（A12 [booster info] 分组多抽）、234 USE_VENDING_MACHINE（A12 etc/vendingmachine.lst）、220 GET_FREE_COIN（A12：复活币为 0 时每游戏日领 1 个）。奖励物品编号 0 = 金币、1 = 复活币（主背包 slot 1）。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

/**
 * 发放奖励（交易式，背包满回滚返回 null）。0 金币、1 复活币（加到 slot 1）、其他进背包。
 * @param {Session} s
 * @param {Array<{itemId:number,count:number,upgrade?:number}>} rewards
 * @returns {{entries:Array<{slot:number,itemId:number,count:number,row?:ItemRow}>, gold:boolean, coin:boolean}|null}
 */
function grant(s, rewards) {
  const I = inv();
  const snap = I.snapshot(s);
  const items = [];
  const extra = [];
  let gold = false, coin = false;
  for (const r of rewards) {
    if (!r || !(r.count > 0)) continue;
    if (r.itemId === 0) { I.addGold(s, r.count); gold = true; extra.push({ slot: 0, itemId: 0, count: r.count }); continue; }
    if (r.itemId === I.COIN_ITEM) {
      I.ensureCoins(s.ch);
      const row = s.ch.items.get(I.SPACE.BAG, I.SLOTS.COIN);
      if (row && row.itemId === I.COIN_ITEM) {
        row.count = Math.min(I.LIMIT.COUNT, Number(row.count) + r.count);
        coin = true;
        extra.push({ slot: I.SLOTS.COIN, itemId: I.COIN_ITEM, count: r.count, row });
        continue;
      }
    }
    if (!I.itemDef(r.itemId)) { snap.restore(); return null; }
    items.push(r);
  }
  const got = I.storeTracked(s, items);
  if (!got) { snap.restore(); return null; }
  for (const e of got) {
    const src = items.find(x => x.itemId === e.itemId);
    if (src && src.upgrade && I.isEquipment(e.itemId)) e.row.upgrade = src.upgrade;
  }
  return { entries: got.concat(extra), gold, coin };
}

// ---------------------------------------------------------------------------
// 29 LOTTERY
// ---------------------------------------------------------------------------

/**
 * A12 ReadLotteryRule。
 * @param {number} itemId
 * @returns {{valid:boolean, upgrade:boolean, minLevel:number, def:{itemId,count}, choices:Array<{itemId,count,weight}>}}
 */
function lotteryRule(itemId) {
  const t = T();
  const sec = t.sections(t.itemTokens(itemId));
  const out = { valid: false, upgrade: false, minLevel: 1, def: null, choices: [] };
  const type = (sec['[stackable type]'] || [])[0];
  const legacy = type === '`[legacy]`';
  out.upgrade = type === '`[upgradable legacy]`';
  if (!legacy && !out.upgrade && type !== '`[stackable legacy]`') return out;
  if (sec['[minimum level]']) out.minLevel = t.num(sec['[minimum level]'][0]) || 1;
  const nums = (sec['[int data]'] || []).map(t.num);
  if (nums.some(x => x == null)) return out;
  const prefix = legacy ? 1 : 2, stride = legacy ? 2 : 3;
  if (nums.length < prefix || (nums.length - prefix) % stride) return out;
  out.def = { itemId: nums[0], count: legacy ? 1 : nums[1] };
  if (!out.def.count) return out;
  let total = 0;
  for (let i = prefix; i < nums.length; i += stride) {
    const c = { itemId: nums[i], weight: nums[i + 1], count: legacy ? 1 : nums[i + 2] };
    total += c.weight;
    if (!c.count || total > 100000) return out;
    out.choices.push(c);
  }
  out.valid = true;
  return out;
}

/** A12 SelectLotteryReward：累计权重命中，否则默认奖励。 */
function pick(choices, roll, fallback) {
  let acc = 0;
  for (const c of choices) {
    acc += c.weight;
    if (roll < acc) return c;
  }
  return fallback;
}

/** etc/serverparameter.etc [upgrade with legacy]：(最小, 最大, 权重)×N，权重合计 10000。 */
function upgradeBands() {
  const t = T();
  const v = (t.values(t.tokens('etc/serverparameter.etc'), '[upgrade with legacy]') || []).map(t.num);
  const out = [];
  let total = 0;
  for (let i = 0; i + 2 < v.length; i += 3) {
    if (v[i] == null || v[i + 1] == null || v[i + 2] == null || v[i] > v[i + 1] || v[i + 1] > 31) return [];
    out.push({ min: v[i], max: v[i + 1], weight: v[i + 2] });
    total += v[i + 2];
  }
  return total === 10000 ? out : [];
}

/**
 * 打开礼盒。
 * @returns {{ok:boolean, error?:number, result?:Object, entries?:Array}} 回包结果行 result {slot, itemId, count, durability, upgrade, amplifyType, amplifyValue}
 *   error：14 等级不足、17 无效、4 背包满、0 = 不是礼盒（由协议脚本按 C# 当作删除处理）
 */
function openLottery(s, slot) {
  const I = inv();
  if (!s.ch) return { ok: false, error: 17 };
  const box = I.liveRow(s, I.SPACE.BAG, slot);
  if (!box || slot < 3) return { ok: false, error: 17 };
  const rule = lotteryRule(box.itemId);
  if (!rule.valid) return { ok: false, error: 0 };
  if (Number(s.ch.level) < rule.minLevel) return { ok: false, error: 14 };
  const reward = pick(rule.choices, util.random(0, 100000), rule.def);
  if (!reward || !(reward.count > 0)) return { ok: false, error: 17 };
  let upgrade = 0;
  const rdef = I.itemDef(reward.itemId);
  if (rule.upgrade && rdef && rdef.isEquipment() && rdef.equipType !== '[title name]') {
    const bands = upgradeBands();
    let roll = util.random(0, 9999);
    for (const b of bands) { if (roll < b.weight) { upgrade = util.random(b.min, b.max); break; } roll -= b.weight; }
  }
  const snap = I.snapshot(s);
  I.takeFrom(s, I.SPACE.BAG, slot, 1);
  const g = grant(s, [{ itemId: reward.itemId, count: reward.count, upgrade }]);
  if (!g) { snap.restore(); return { ok: false, error: 4 }; }
  let result;
  const first = g.entries[0];
  if (reward.itemId === 0) result = { slot: 0, itemId: 0, count: I.gold(s) };
  else if (first && first.row) result = Object.assign({ slot: first.row.slot }, I.copyFields(first.row));
  else result = { slot: 0xFFFF, itemId: reward.itemId, count: reward.count };
  return { ok: true, result, entries: g.entries, source: box.itemId };
}

// ---------------------------------------------------------------------------
// 221 MULTI_BOX_LOTTERY
// ---------------------------------------------------------------------------

const MULTI_KINDS = {
  0: ['`[random upgradable legacy]`', '[RANDOMBOX]'], 3: ['`[random upgradable legacy]`', '[RANDOMBOX]'],
  1: ['`[random ss upgradable legacy]`', '[RANDOMBOX_SAMSUNG]'], 2: ['`[random goblin upgradable legacy]`', '[RANDOMBOX_GOBLIN]'],
};

/** A12 ReadMultiLotteryRule。 */
function multiRule(itemId, section) {
  const t = T();
  const toks = t.itemTokens(itemId);
  const out = { valid: false, groups: [], costs: [] };
  const b = toks.indexOf(section);
  if (b < 0) return out;
  const e = toks.indexOf('[/' + section.substring(1), b);
  if (e < 0) return out;
  for (let i = b + 1; i < e;) {
    const tag = toks[i++];
    if (tag !== '[int data]' && tag !== '[sealing removal item]') return out;
    const stop = toks.indexOf('[/' + tag.substring(1), i);
    if (stop < 0 || stop > e) return out;
    const nums = toks.slice(i, stop).map(t.num);
    i = stop + 1;
    if (nums.some(x => x == null)) return out;
    if (tag === '[int data]') {
      if (nums.length < 3 || (nums.length - 3) % 4 || !nums[1]) return out;
      const g = { def: { itemId: nums[0], count: nums[1], notice: nums[2] }, choices: [] };
      for (let k = 3; k < nums.length; k += 4) g.choices.push({ itemId: nums[k], weight: nums[k + 1], count: nums[k + 2], notice: nums[k + 3] });
      out.groups.push(g);
    } else {
      if (out.costs.length || nums[0] > 100 || nums.length !== 1 + 2 * nums[0]) return out;
      for (let k = 1; k < nums.length; k += 2) out.costs.push({ itemId: nums[k], count: nums[k + 1] });
    }
  }
  out.valid = out.groups.length > 0 && out.groups.length <= 100 && out.costs.length > 0;
  return out;
}

/**
 * 箱子 + 钥匙抽奖（每组抽一个，分母 1000000，A66 兼容）。
 * @returns {{ok:boolean, error?:number, entries?:Array, rewards?:Array}}
 */
function openMulti(s, kind, boxSlot, keySlot) {
  const I = inv();
  const t = T();
  const cat = MULTI_KINDS[kind];
  if (!s.ch || !cat || boxSlot === keySlot) return { ok: false, error: 17 };
  const box = I.liveRow(s, I.SPACE.BAG, boxSlot), key = I.liveRow(s, I.SPACE.BAG, keySlot);
  if (!box || !key) return { ok: false, error: 17 };
  const sec = t.sections(t.itemTokens(box.itemId));
  if ((sec['[stackable type]'] || [])[0] !== cat[0]) return { ok: false, error: 17 };
  const minLv = sec['[minimum level]'] ? t.num(sec['[minimum level]'][0]) || 1 : 1;
  if (Number(s.ch.level) < minLv) return { ok: false, error: 17 };
  const rule = multiRule(box.itemId, cat[1]);
  if (!rule.valid || rule.costs.length !== 2) return { ok: false, error: 17 };
  let boxCost = 0, keyCost = 0;
  for (const c of rule.costs) {
    if (c.itemId === box.itemId) boxCost = c.count;
    else if (c.itemId === key.itemId) keyCost = c.count;
    else return { ok: false, error: 17 };
  }
  if (!boxCost || !keyCost || box.count < boxCost || key.count < keyCost) return { ok: false, error: 17 };
  const rewards = rule.groups.map(g => pick(g.choices, util.random(0, 999999), g.def));
  const snap = I.snapshot(s);
  I.takeFrom(s, I.SPACE.BAG, boxSlot, boxCost);
  I.takeFrom(s, I.SPACE.BAG, keySlot, keyCost);
  const g = grant(s, rewards.map(r => ({ itemId: r.itemId, count: r.count })));
  if (!g) { snap.restore(); return { ok: false, error: 4 }; }
  return { ok: true, entries: g.entries, rewards };
}

// ---------------------------------------------------------------------------
// 170 USE_BOOSTER_ITEM
// ---------------------------------------------------------------------------

const BOOSTER_SECTIONS = ['[stackable]', '[cera]', '[equipment]', '[creature]', '[etc]', '[special creature]', '[emblem]'];
/** 本 PVF 的点券礼包（[cera booster]）用 [avatar]/[special avatar] 段，每行 5 列（物品 权重 数量 x x），A12 没有这两段。 */
const BOOSTER_WIDE = ['[avatar]', '[special avatar]'];

/** A12 ReadBoosterGroups：[booster info] 内 [分类] 抽数 (物品 权重 数量)… [/分类]；时装段每行 5 列。 */
function boosterGroups(itemId) {
  const t = T();
  const toks = t.itemTokens(itemId);
  const b = toks.indexOf('[booster info]');
  const e = b < 0 ? -1 : toks.indexOf('[/booster info]', b);
  if (e < 0) return null;
  const groups = [];
  let drawsTotal = 0;
  for (let i = b + 1; i < e;) {
    const sec = toks[i++];
    const wide = BOOSTER_WIDE.indexOf(sec) >= 0;
    if (BOOSTER_SECTIONS.indexOf(sec) < 0 && !wide) return null;
    const width = wide ? 5 : 3;
    const draws = t.num(toks[i++]);
    if (!draws || draws > 100 - drawsTotal) return null;
    drawsTotal += draws;
    const close = '[/' + sec.substring(1);
    const g = { draws, total: 0, choices: [] };
    while (i < e && toks[i] !== close) {
      const item = t.num(toks[i]), weight = t.num(toks[i + 1]), count = t.num(toks[i + 2]);
      if (!item || weight == null || !count) return null;
      g.total += weight;
      g.choices.push({ itemId: item, weight, count });
      i += width;
    }
    if (i >= e || !g.total) return null;
    i++;
    groups.push(g);
  }
  return groups.length ? groups : null;
}

/**
 * 使用增益礼包（多抽）。
 * @returns {{ok:boolean, error?:number, remaining?:number, rewards?:Array, entries?:Array}}
 */
function openBooster(s, slot) {
  const I = inv();
  const t = T();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 17 };
  const row = I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || slot < 3) return { ok: false, error: 17 };
  const sec = t.sections(t.itemTokens(row.itemId));
  const minLv = sec['[minimum level]'] ? t.num(sec['[minimum level]'][0]) : null;
  if (minLv == null || minLv > Number(s.ch.level)) return { ok: false, error: 17 };
  const groups = boosterGroups(row.itemId);
  if (!groups) return { ok: false, error: 17 };
  const rewards = [];
  for (const g of groups) {
    for (let d = 0; d < g.draws; d++) {
      let roll = util.random(0, g.total - 1);
      for (const c of g.choices) { if (roll < c.weight) { rewards.push({ itemId: c.itemId, count: c.count }); break; } roll -= c.weight; }
    }
  }
  const remaining = row.count - 1;
  const snap = I.snapshot(s);
  I.takeFrom(s, I.SPACE.BAG, slot, 1);
  const g = grant(s, rewards);
  if (!g) { snap.restore(); return { ok: false, error: 4 }; }
  return { ok: true, remaining, rewards, entries: g.entries };
}

// ---------------------------------------------------------------------------
// 234 USE_VENDING_MACHINE
// ---------------------------------------------------------------------------

/** A12 ReadVendingGroups。 */
function vendingGroups(machine) {
  const t = T();
  const file = t.list('etc/vendingmachine.lst')[machine];
  if (!file) return null;
  const toks = t.tokens('etc/' + file);
  const groups = [];
  let g = null;
  for (let i = 0; i < toks.length;) {
    const tag = toks[i++];
    if (tag === '[item group]') { if (g) return null; g = { id: 0, material: 0, cost: 0, total: 0, rewards: [] }; }
    else if (tag === '[/item group]') { if (!g || !g.id || !g.cost || !g.total) return null; groups.push(g); g = null; }
    else if (g && tag === '[group num]') g.id = t.num(toks[i++]) || 0;
    else if (g && tag === '[material]') { g.material = t.num(toks[i++]) || 0; g.cost = t.num(toks[i++]) || 0; }
    else if (g && tag === '[output]') {
      while (i < toks.length && toks[i] !== '[/output]') {
        const row = { itemId: t.num(toks[i]), weight: t.num(toks[i + 1]), count: t.num(toks[i + 2]), notice: t.num(toks[i + 3]) };
        if (row.itemId == null || row.weight == null || !row.count) return null;
        g.total += row.weight;
        g.rewards.push(row);
        i += 4;
      }
      i++;
    } else return null;
  }
  return groups.length ? groups : null;
}

/**
 * 自动售货机：消耗材料随机给一件物品。
 * @returns {{ok:boolean, error?:number, remaining?:number, reward?:Object, entries?:Array}} error 17 无效 / 22 材料不足 / 4 背包满
 */
function vend(s, machine, groupId, slot) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false, error: 17 };
  const groups = vendingGroups(machine);
  const g = groups && groups.find(x => x.id === groupId);
  const src = I.liveRow(s, I.SPACE.BAG, slot);
  if (!g || !src || src.itemId !== g.material) return { ok: false, error: 17 };
  if (src.count < g.cost) return { ok: false, error: 22 };
  let roll = util.random(0, g.total - 1);
  let reward = null;
  for (const r of g.rewards) { if (roll < r.weight) { reward = r; break; } roll -= r.weight; }
  if (!reward) return { ok: false, error: 17 };
  const remaining = src.count - g.cost;
  const snap = I.snapshot(s);
  I.takeFrom(s, I.SPACE.BAG, slot, g.cost);
  const got = grant(s, [{ itemId: reward.itemId, count: reward.count }]);
  if (!got) { snap.restore(); return { ok: false, error: 4 }; }
  return { ok: true, remaining, reward, entries: got.entries };
}

// ---------------------------------------------------------------------------
// 220 GET_FREE_COIN
// ---------------------------------------------------------------------------

/** 是否可领免费复活币：复活币为 0 且本游戏日未领过（A12 FreeRevivalCoinEligible；记录在 ch.kv 'freeCoinDay'）。 */
function freeCoinEligible(s) {
  const I = inv();
  I.ensureCoins(s.ch);
  const coin = s.ch.items.get(I.SPACE.BAG, I.SLOTS.COIN);
  const n = coin && coin.itemId === I.COIN_ITEM ? Number(coin.count) : 0;
  return n === 0 && Number(s.ch.kv.get('freeCoinDay', -1)) < server.gameDay();
}

/** 下发 0:191 免费复活币资格：u8 0 可领 / 1 不可领（A12 syncFreeCoin）。 */
function sendFreeCoin(s) {
  s.notify(191, writer().u8(freeCoinEligible(s) ? 0 : 1));
}

/**
 * 领取（成功 slot 1 复活币 = 1）。
 * @returns {boolean} 是否发放
 */
function claimFreeCoin(s) {
  if (!freeCoinEligible(s)) return false;
  const I = inv();
  const coin = s.ch.items.get(I.SPACE.BAG, I.SLOTS.COIN);
  coin.count = 1;
  s.ch.kv.set('freeCoinDay', server.gameDay());
  return true;
}

module.exports = {
  grant, lotteryRule, pick, upgradeBands, openLottery, multiRule, openMulti, boosterGroups, openBooster,
  vendingGroups, vend, freeCoinEligible, sendFreeCoin, claimFreeCoin,
};
