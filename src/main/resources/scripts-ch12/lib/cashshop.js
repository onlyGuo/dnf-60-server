// @kind library
// @name cashshop
// @title 点券商城
// @category 公共库
// @desc 67 BUY_CERASHOP_ITEM / 68 现金按钮探测（A12 cash_shop.h / handlers/cash_shop.cpp）。商品表 PVF etc/newcashshop.etc（[avatar] 6 列、[coin]/[item]/[premium]/[creature] 9 列、[package] 11 列）；点券属于账号（s.account.cera，问题 #3），购买后推送 0:53 点券余额。限购组记录在 s.account.kv 'cashLimit'。

'use strict';

const P = require('proto');
const T = () => require('pvftext');

function inv() { return require('inventory'); }

let goodsCache = null;

/**
 * 商品表（A12 ReadCashGoods）。category：0 时装、1 复活币、2 道具、3 宠物、4 礼包、5 会员。
 * @returns {Object<number, {id,category,item,count,gold,medal,cera,limitGroup,period}>}
 */
function goods() {
  if (goodsCache) return goodsCache;
  const t = T();
  const toks = t.tokenize(pvf.text('etc/newcashshop.etc') || '');
  const out = {};
  const CATS = { '[avatar]': 0, '[coin]': 1, '[item]': 2, '[creature]': 3, '[package]': 4, '[premium]': 5 };
  for (let i = 0; i < toks.length; i++) {
    const sec = toks[i];
    if (!(sec in CATS)) continue;
    const cat = CATS[sec];
    const avatar = cat === 0, pkg = cat === 4;
    const width = avatar ? 6 : pkg ? 11 : 9;
    const end = '[/' + sec.substring(1);
    for (i++; i < toks.length && toks[i] !== end; i += width) {
      const v = [];
      for (let j = 0; j < width; j++) v.push(t.num(toks[i + j]));
      if (v[0] == null || v[1] == null) { i -= width - 1; continue; } // 行格式不符：前移一个 token 重新对齐
      const row = { id: v[0], category: cat, item: v[1], count: 1, gold: 0, medal: 0, cera: 0, limitGroup: 0, period: 0 };
      if (avatar) { row.period = v[2] || 0; row.limitGroup = v[4] || 0; }
      else if (pkg) { row.gold = v[2] || 0; row.medal = v[3] || 0; row.cera = v[4] || 0; row.limitGroup = v[7] || 0; }
      else { row.count = v[2] || 0; row.gold = v[3] || 0; row.medal = v[4] || 0; row.cera = v[5] || 0; row.limitGroup = v[8] || 0; }
      if (row.count > 0 && !(row.id in out)) out[row.id] = row;
    }
  }
  goodsCache = out;
  log.info('点券商城商品', Object.keys(out).length, '个');
  return out;
}

/**
 * 时装购买价格（A12 ReadAvatarPurchase）：物品脚本 [avatar type select] 每行 天数 金币 勋章 点券 插槽数 + 插槽名；取第 period 行。
 * @returns {{gold:number, cera:number, expireAt:number}|null}
 */
function avatarPrice(itemId, period) {
  const t = T();
  const toks = t.itemTokens(itemId);
  const b = toks.indexOf('[avatar type select]');
  if (b < 0 || !(period > 0)) return null;
  const rows = [];
  for (let i = b + 1; i < toks.length && toks[i] !== '[/avatar type select]';) {
    const r = [0, 1, 2, 3, 4].map(k => t.num(toks[i + k]));
    if (r.some(x => x == null)) return null;
    i += 5 + r[4];
    rows.push(r);
  }
  const r = rows[period - 1];
  if (!r || r[0] > 365 || r[2]) return null;
  return { gold: r[1], cera: r[3], expireAt: r[0] === 0 ? 0 : server.unix + r[0] * 86400 };
}

/**
 * 解析 67 号请求：u8 0 + u8 件数 + N×件。60 版客户端每件 = u8 付款 + u8 期限 + u32 商品 + u8 选项数 + 选项×5 + u8 选择数 + 选择×8；A12 在付款与期限之间多一个 u8 选项（A12 ReadCashPurchases）。两种布局都会解析，按商品编号是否存在于商品表选择（见 parsePurchases）。
 * @param {PacketReader} pkt
 * @returns {Array<{payment:number, option:number, period:number, goods:number, extras:number}>|null}
 */
function readPurchases(pkt) {
  pkt.seek(0);
  if (pkt.u8() !== 0) return null;
  const n = pkt.u8();
  if (!n || n > 36) return null;
  const at = pkt.offset();
  const goodsTable = goods();
  // 协议以 A12 为准，A5（60 中期版）客户端兼容：两种布局都解析一遍，取“商品都在商品表里”的那个；都成立时优先 A12。
  const candidates = [parsePurchases(pkt, at, n, true), parsePurchases(pkt, at, n, false)].filter(Boolean);
  const known = (list) => list.every(sel => sel.goods in goodsTable);
  return candidates.find(known) || candidates[0] || null;
}

/**
 * 按布局解析 n 件购买。每件：u8 付款方式 + [A12 才有：u8 选项] + u8 期限 + u32 商品 + u8 选项数 + 选项×5 + u8 礼包选择数 + 选择×8。
 * 60 版客户端（DNF_test.exe，抓包确认）没有“选项”字节：00 01 | 00 03 DB AA 03 00 | 00 00 | 00×6 = 付款 0、期限 3、商品 240347、
 * 选项 0 个、选择 0 个，后面是补齐到 16 字节的零（频道包是 AES 分组，载荷长度总是 16 的倍数，末尾补零不能当数据）。
 * 解析完剩下的字节必须全是 0，否则这个布局不成立。
 */
function parsePurchases(pkt, at, n, a12) {
  pkt.seek(at);
  const out = [];
  const head = a12 ? 7 : 6;
  for (let i = 0; i < n; i++) {
    if (pkt.remaining() < head + 2) return null;
    const payment = pkt.u8();
    const option = a12 ? pkt.u8() : 0;
    const sel = { payment, option, period: pkt.u8(), goods: pkt.u32(), extras: 0, itemOptions: {}, choices: [] };
    if (sel.payment > 1 || !sel.goods) return null;
    const opts = pkt.u8();
    if (pkt.remaining() < opts * 5 + 1) return null;
    for (let j = 0; j < opts; j++) {
      const itemId = pkt.u32();
      const optIdx = pkt.u8();
      if (itemId > 0) sel.itemOptions[itemId] = optIdx;
    }
    const choices = pkt.u8();
    if (pkt.remaining() < choices * 8) return null;
    for (let j = 0; j < choices; j++) {
      const pkg = pkt.u32(), grp = pkt.u16(), idx = pkt.u16();
      sel.choices.push({ pkg, grp, idx });
    }
    sel.extras = opts + choices;
    out.push(sel);
  }
  while (pkt.remaining() > 0) if (pkt.u8() !== 0) return null;
  return out;
}
/**
 * 60 版客户端（DNF_test.exe，抓包确认）：每件固定 14 字节 = u8 付款方式 + u8 期限 + u32 商品编号 + 8 字节保留（全 0），
 * 没有 A12 的“选项”字节。例：00 01 | 00 03 DB AA 03 00 00 00 00 00 00 00 00 00 = 付款 0、期限 3、商品 240347。
 * 刚好用完整个包才算匹配。
 */
function parse60(pkt, n) {
  if (pkt.remaining() !== n * 14) return null;
  const out = [];
  for (let i = 0; i < n; i++) {
    const sel = { payment: pkt.u8(), option: 0, period: pkt.u8(), goods: pkt.u32(), extras: 0 };
    pkt.skip(8);
    if (sel.payment > 1 || !sel.goods) return null;
    out.push(sel);
  }
  return out;
}

/** A12 布局（ReadCashPurchases）：每件 u8 付款 + u8 选项 + u8 期限 + u32 商品 + u8 选项数 + 选项×5 + u8 礼包选择数 + 选择×8。刚好用完整个包才算匹配。 */
function parseA12(pkt, at, n) {
  pkt.seek(at);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (pkt.remaining() < 9) return null;
    const sel = { payment: pkt.u8(), option: pkt.u8(), period: pkt.u8(), goods: pkt.u32(), extras: 0 };
    if (sel.payment > 1 || !sel.goods) return null;
    const opts = pkt.u8();
    if (pkt.remaining() < opts * 5 + 1) return null;
    pkt.skip(opts * 5);
    const choices = pkt.u8();
    if (pkt.remaining() < choices * 8) return null;
    pkt.skip(choices * 8);
    sel.extras = opts + choices;
    out.push(sel);
  }
  return pkt.remaining() === 0 ? out : null;
}
/**
 * 解析礼包内容（[package data] 与 [package data include usable period]），递归展开嵌套礼包。
 * @returns {Array<{itemId:number,count:number,days:number}>|null}
 */
function readPackageRewards(itemId, seen) {
  const t = T();
  const toks = t.itemTokens(itemId);
  if (!toks || !toks.length) return null;
  seen = seen || {};
  if (seen[itemId]) return null;
  seen[itemId] = true;
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const sec = toks[i];
    if (sec !== '[package data]' && sec !== '[package data include usable period]') continue;
    const timed = sec === '[package data include usable period]';
    const end = '[/' + sec.substring(1);
    const w = timed ? 3 : 2;
    for (i++; i < toks.length && toks[i] !== end; i += w) {
      const id = t.num(toks[i]);
      const cnt = t.num(toks[i + 1]);
      const days = timed ? t.num(toks[i + 2]) : 0;
      if (!id || !cnt || cnt <= 0 || days == null || days < 0 || days > 36500) {
        delete seen[itemId];
        return null;
      }
      const subToks = t.itemTokens(id);
      const stIdx = subToks ? subToks.indexOf('[stackable type]') : -1;
      const isPkg = stIdx >= 0 && String(subToks[stIdx + 1] || '').indexOf('[cera package]') >= 0;
      if (isPkg) {
        const nested = readPackageRewards(id, seen);
        if (!nested) { delete seen[itemId]; return null; }
        for (const nr of nested) out.push({ itemId: nr.itemId, count: nr.count * cnt, days: nr.days });
      } else {
        out.push({ itemId: id, count: cnt, days });
      }
      if (out.length > 100) { delete seen[itemId]; return null; }
    }
  }
  delete seen[itemId];
  return out.length ? out : null;
}

/**
 * 购买一件。
 * @param {Session} s
 * @param {{payment, option, period, goods, extras, itemOptions?, choices?}} sel
 * @returns {{ok:boolean, error:number, category:number, rows?:ItemRow[], rewards?:Array<{itemId:number,count:number}>, premium?:{kind:number,seconds:number}|null}} error：21 无此商品、1 不支持/限购、11 点券不足、10 金币不足、4 背包满
 */
/**
 * 契约道具 → 会员类型（A12 ResolvePremiumPurchase）。
 * kind 22 = 霸王之契约（可穿戴高于自身 5 级的装备/装扮）
 * kind 27 = 达人之契约（可学习高于自身 5 级的技能）
 * kind 29 = 拍卖行契约
 * 每个道具绑定一个“期限类型”，实际天数读取 etc/premiumlist.etc 的 [term]。
 */
const PREMIUM_BINDINGS = Object.freeze({
  30: { term: 17, kind: 22 }, 31: { term: 18, kind: 22 }, 32: { term: 19, kind: 22 },
  33: { term: 20, kind: 22 }, 34: { term: 21, kind: 22 }, 35: { term: 22, kind: 22 },
  43: { term: 23, kind: 27 }, 44: { term: 24, kind: 27 }, 45: { term: 25, kind: 27 },
  46: { term: 26, kind: 27 }, 47: { term: 27, kind: 27 },
  137: { term: 30, kind: 29 }, 193: { term: 30, kind: 29 },
  741: { term: 36, kind: 22 }, 742: { term: 37, kind: 27 },
  2660012: { days: 30, kind: 22 }, // 霸王之契约 (30天)
  2660013: { days: 30, kind: 27 }, // 达人之契约 (30天)
  2660050: { days: 10, kind: 22 }, // 霸王之契约 (10天)
  2660051: { days: 10, kind: 27 }, // 达人之契约 (10天)
});

/** etc/premiumlist.etc 各 [type] 的 [term]（天）。 */
let premiumTermDaysCache = null;
function premiumTermDays() {
  if (premiumTermDaysCache) return premiumTermDaysCache;
  const out = {};
  const t = T();
  const toks = t.tokenize(pvf.text('etc/premiumlist.etc') || '');
  let type = 0;
  for (let i = 0; i < toks.length; i++) {
    if (toks[i] === '[type]') type = t.num(toks[i + 1]) || 0;
    else if (toks[i] === '[term]' && type) { out[type] = t.num(toks[i + 1]) || 0; type = 0; }
  }
  premiumTermDaysCache = out;
  return out;
}

/** 契约道具 → { kind, days, seconds }；无法解析（未定义期限）时返回 null。 */
function premiumPurchase(itemId, count) {
  const b = PREMIUM_BINDINGS[itemId];
  if (!b) return null;
  const days = b.days || premiumTermDays()[b.term] || 0;
  if (!days) return null;
  const totalDays = days * Math.max(1, Number(count) || 1);
  return { kind: b.kind, days: totalDays, seconds: totalDays * 86400 };
}

/**
 * 延长账号会员，到期时间存 account_kv 'premiums'（{ "<kind>": Unix 秒 }），按 max(现有到期, 现在) + 时长 叠加。
 * @returns {number} 新的到期时间
 */
function grantPremium(s, kind, seconds) {
  const now = server.unix;
  const all = s.account.kv.get('premiums', {}) || {};
  const expiry = Math.max(now, Number(all[String(kind)] || 0) || 0) + Math.max(0, Math.floor(seconds));
  all[String(kind)] = expiry;
  s.account.kv.set('premiums', all);
  return expiry;
}

/** 账号会员剩余秒数（0 = 无有效契约）。 */
function premiumRemain(s, kind, now) {
  const t = now === undefined ? server.unix : now;
  const all = (s.account && s.account.kv && s.account.kv.get('premiums', null)) || {};
  const expires = Number(all[String(kind)] || 0) || 0;
  return expires > t ? Math.min(0x7FFFFFFF, expires - t) : 0;
}

/** 下发 0:66 PREMIUM 状态（A12 BuildPremiumUpdate：u16 2 + u8 kind + u32 剩余秒数）。 */
function sendPremiumUpdate(s, kind) {
  const remain = premiumRemain(s, kind);
  s.notify(66, writer().u16(2).u8(kind).u32(remain));
  log.info('A12 PREMIUM update kind=' + kind + ' remainSeconds=' + remain);
}

/** 账号当前有效的契约一次性下发（选角/进城时调用，使重登后契约图标与效果保持）。 */
function sendPremiums(s) {
  for (const kind of [22, 27, 29]) {
    if (premiumRemain(s, kind) > 0) sendPremiumUpdate(s, kind);
  }
}

function purchase(s, sel) {
  const I = inv();
  const g = goods()[sel.goods];
  if (!g) return { ok: false, error: 21, category: 0xFFFFFFFF };
  const fail = (e) => ({ ok: false, error: e, category: g.category });
  const hasChoices = Array.isArray(sel.choices) && sel.choices.length > 0;
  if (g.medal || sel.payment || (g.category !== 4 && sel.extras) || (g.category === 4 && hasChoices)) return fail(1);
  if (!s.ch) return fail(1);
  const bought = s.account.kv.get('cashLimit', {}) || {};
  if (g.limitGroup > 0 && bought[g.limitGroup]) return fail(1);
  let cera = g.cera, gold = g.gold;
  const grants = [];
  const rewards = [];
  let coin = 0, cargoInc = 0;
  let premium = null;
  if (g.category === 0) {
    const d = I.itemDef(g.item);
    if (!d || !d.isEquipment() || d.wearSlot < 0 || d.wearSlot > 8) return fail(1);
    const price = avatarPrice(g.item, g.period);
    if (!price || sel.period !== g.period) return fail(1);
    cera = price.cera; gold = price.gold;
    grants.push({ itemId: g.item, count: 1, expireAt: price.expireAt });
  } else if (g.category === 4) {
    const list = readPackageRewards(g.item);
    if (!list) return fail(1);
    const itemOpts = sel.itemOptions || {};
    for (const r of list) {
      const d = I.itemDef(r.itemId);
      if (!d) return fail(1);
      const expireAt = r.days > 0 ? server.unix + r.days * 86400 : 0;
      const grant = { itemId: r.itemId, count: r.count, expireAt };
      if (d.isEquipment() && d.wearSlot >= 0 && d.wearSlot <= 8) {
        grant.durability = itemOpts[r.itemId] != null ? itemOpts[r.itemId] : 0;
      }
      grants.push(grant);
      rewards.push({ itemId: r.itemId, count: r.count });
    }
  } else if (g.item === 50 || (g.item >= 57 && g.item <= 62)) {
    const need = g.item === 50 ? 8 : 24 + (g.item - 57) * 16;
    if (require('cargo').cargoCapacity(s) !== need) return fail(1);
    cargoInc = 16;
  } else if (g.category === 1) {
    if (g.item !== 1 || !Number.isSafeInteger(g.count) || g.count <= 0) return fail(1);
    coin = g.count;
  } else if (g.category === 2 || g.category === 3) {
    if (!I.itemDef(g.item)) return fail(1);
    grants.push({ itemId: g.item, count: g.count });
  } else if (g.category === 5) {
    // 契约类会员商品：直接延长账号会员，不发放可交易道具（购买后立即作用于账号下所有角色）。
    const pp = premiumPurchase(g.item, g.count);
    if (!pp) return fail(1);
    premium = pp;
  } else {
    return fail(1); // 其他：未实现
  }
  if (cera > Number(s.account.cera || 0)) return fail(11);
  if (gold > I.gold(s)) return fail(10);
  let rows = [];
  if (grants.length) {
    rows = I.storeAll(s, grants);
    if (!rows) return fail(4);
  }
  if (coin) {
    // A12: only charge for a complete grant. Keep existing rows and default initialization.
    if (!Number.isSafeInteger(coin) || coin <= 0 || coin > I.LIMIT.COUNT) return fail(1);
    const oldCoin = s.ch.items.get(I.SPACE.BAG, I.SLOTS.COIN);
    if (oldCoin && oldCoin.itemId !== I.COIN_ITEM) return fail(4);
    if (!oldCoin) I.ensureCoins(s.ch);
    const c = s.ch.items.get(I.SPACE.BAG, I.SLOTS.COIN);
    const count = c && Number(c.count);
    if (!c || c.itemId !== I.COIN_ITEM || !Number.isSafeInteger(count) ||
        count < 0 || count > I.LIMIT.COUNT - coin) return fail(4);
    c.count = count + coin;
    rows.push(c);
  }
  let newCargoCapacity = 0;
  if (cargoInc) {
    newCargoCapacity = require('cargo').cargoCapacity(s) + cargoInc;
    s.ch.kv.set('cargoCapacity', newCargoCapacity);
  }
  s.account.cera = Math.max(0, Number(s.account.cera || 0) - cera);
  I.addGold(s, -gold);
  if (premium) grantPremium(s, premium.kind, premium.seconds);
  if (g.limitGroup > 0) { bought[g.limitGroup] = server.unix; s.account.kv.set('cashLimit', bought); }
  log.info('点券购买', sel.goods, '物品', g.item, 'x' + g.count, '点券', cera, '余额', s.account.cera,
    newCargoCapacity ? ('金库扩容->' + newCargoCapacity) : '',
    premium ? ('契约 kind=' + premium.kind + ' ' + premium.seconds + 's') : '');
  return { ok: true, error: 0, category: g.category, rows, rewards, cera, gold, premium, cargoCapacity: newCargoCapacity };
}

/**
 * 1:67 回包（A12 CashPurchaseReply）：u8 成功 + [失败：u8 错误码] + u8 0 + u32 分类 + u32 商品 + u32 序号 + u32 总数 + u32 0xFFFFFFFF
 * + [成功：u16 礼包内容数 + N×(u32 物品 + u32 数量)]。
 */
function reply(ok, error, category, goodsId, ordinal, total, rewards) {
  const w = writer().u8(ok ? 1 : 0);
  if (!ok) w.u8(error);
  w.u8(0).u32(category >>> 0).u32(goodsId >>> 0).u32(ordinal).u32(total).u32(0xFFFFFFFF);
  if (ok) {
    const list = Array.isArray(rewards) ? rewards : [];
    w.u16(list.length);
    for (const r of list) w.u32(r.itemId >>> 0).u32(r.count >>> 0);
  }
  return w;
}

/** 0:53 点券余额（A12 CERA：u8 1 + u32 余额）。 */
function sendCera(s) {
  if (!s.account) return;
  s.notify(P.S2C.CERA, writer().u8(1).u32(Math.max(0, Math.min(inv().LIMIT.CERA, Number(s.account.cera || 0)))));
}

/**
 * GM / 控制台加点券（账号级，带上下限），在线时推送 0:53。
 * @param {Session} s
 * @param {number} delta
 * @returns {number} 新余额
 */
function addCera(s, delta) {
  const I = inv();
  const v = Math.max(0, Math.min(I.LIMIT.CERA, Number(s.account.cera || 0) + Math.floor(Number(delta) || 0)));
  s.account.cera = v;
  if (s.ch) sendCera(s);
  return v;
}

module.exports = { goods, avatarPrice, readPackageRewards, readPurchases, purchase, reply, sendCera, addCera,
  premiumPurchase, grantPremium, premiumRemain, sendPremiumUpdate, sendPremiums };
