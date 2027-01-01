// @kind library
// @name shop
// @title NPC 商店 / 出售 / 修理 / 神秘商店
// @category 公共库
// @desc 21 BUY_ITEM（C# HandleBuyItem + A12 ShopContainsItem 校验）、24 SELL_ITEM（C# HandleSellItem + A12 校验和）、25 REPAIR_EQUIP（C# HandleRepairEquip，费用用 PVF repairCostAt）、305 SECRET_SHOP_BUY（A12，商品由副本脚本 setSecretShop 提供）。金币上下限、背包满都在这里处理。

'use strict';

const P = require('proto');

function inv() { return require('inventory'); }

/** C# HandleBuyItem 单次购买数量上限。 */
const BUY_MAX = 1000;
const _shopCostCache = new Map();

/**
 * 解析物品在 NPC 商店中的计价规则（PVF 原始文本）：
 * 支持 [price] 金币、[medal] 决斗胜点、[need material] 材料代币（可组合，如夏洛克胜点武器为 金币+决斗胜点）；
 * 仅拦截点券 [cash]、终点币 [finish point price]、势力战点数等非普通商店货币。
 */
function shopCostRule(itemId, def) {
  if (_shopCostCache.has(itemId)) return _shopCostCache.get(itemId);
  const r = {
    valid: false, gold: Math.max(0, Number(def && def.price || 0)), hasPrice: Number(def && def.price || 0) > 0,
    medal: 0, matId: 0, matCount: 0, sealed: false,
  };
  if (def && def.path && typeof pvf.text === 'function') {
    const raw = String(pvf.text(def.path) || '').replace(/\/\/[^\r\n]*/g, '');
    const pm = raw.match(/\[price\]\s*(\d+)/i);
    if (pm) { r.gold = Number(pm[1]); r.hasPrice = true; }
    const mm = raw.match(/\[medal\]\s*(\d+)/i);
    if (mm) r.medal = Number(mm[1]);
    const nm = raw.match(/\[need material\]\s*(\d+)\s+(\d+)/i);
    if (nm) { r.matId = Number(nm[1]); r.matCount = Number(nm[2]); }
    const am = raw.match(/\[attach type\]\s*`(\[[^\]]+\])`/i);
    if (am) {
      const at = am[1].toLowerCase();
      r.sealed = def.isEquipment() && (at === '[sealing]' || at === '[sealing trade]');
    }
    const cs = raw.match(/\[cash\]\s*(\d+)/i);
    const fp = raw.match(/\[finish point price\]\s*(\d+)/i);
    const gw = raw.match(/\[guild power war point\]\s*(\d+)/i);
    const uw = raw.match(/\[user power war point\]\s*(\d+)/i);
    const blocked = (cs && Number(cs[1]) > 0) || (fp && Number(fp[1]) > 0) ||
      (gw && Number(gw[1]) > 0) || (uw && Number(uw[1]) > 0);
    r.valid = !blocked && (r.hasPrice || r.medal > 0 || (r.matId > 0 && r.matCount > 0));
  } else if (def && !def.otherCurrency) {
    r.valid = true;
  }
  if (_shopCostCache.size > 4096) _shopCostCache.clear();
  _shopCostCache.set(itemId, r);
  return r;
}

/**
 * NPC 商店购买（支持金币、[medal] 决斗胜点、[need material] 材料代币）。
 * @param {Session} s
 * @param {number} itemId
 * @param {number} count 0 视为 1
 * @param {number} shopId PVF itemshop 编号（林纳斯 = 2，夏洛克胜点商店 = 7）
 * @returns {{ok:boolean, error?:number, rows?:ItemRow[], cost?:number, medalCost?:number, matChanged?:Array}}
 */
function buy(s, itemId, count, shopId) {
  const I = inv();
  const def = I.itemDef(itemId);
  if (!s.ch || !itemId || !def || P.inDungeon(s)) return { ok: false, error: 17 };
  const shop = pvf.npcs.shop(shopId);
  if (!shop || Array.from(shop.items).indexOf(itemId) < 0) return { ok: false, error: 17 };
  const rule = shopCostRule(itemId, def);
  if (!rule.valid) return { ok: false, error: 17 };
  let n = Math.floor(Number(count) || 0);
  if (def.isEquipment() || n <= 0) n = 1;
  n = Math.min(n, BUY_MAX);

  const goldCost = rule.gold * n;
  const medalCost = rule.medal * n + (rule.matId === I.WIN_POINT_ITEM ? rule.matCount * n : 0);
  const matId = (rule.matId > 0 && rule.matId !== I.WIN_POINT_ITEM) ? rule.matId : 0;
  const matNeed = matId ? rule.matCount * n : 0;

  if (goldCost > I.LIMIT.GOLD || medalCost > I.LIMIT.COUNT || matNeed > I.LIMIT.COUNT) return { ok: false, error: 17 };
  if (goldCost > I.gold(s)) return { ok: false, error: 10 };
  if (medalCost > Math.max(0, Number(s.ch.winPoint || 0))) return { ok: false, error: 17 };
  if (matId && I.countOf(s, matId) < matNeed) return { ok: false, error: 17 };

  const snap = I.snapshot(s);
  let matChanged = [];
  if (matId && matNeed > 0) {
    const mr = I.removeCount(s, matId, matNeed);
    if (mr.missing > 0) { snap.restore(); return { ok: false, error: 17 }; }
    matChanged = mr.changed;
  }
  const rows = I.storeAll(s, [{ itemId, count: n, seal: rule.sealed ? 1 : 0 }]);
  if (!rows || rows.length === 0) {
    snap.restore();
    return { ok: false, error: 18 };
  }
  if (rule.sealed) {
    for (const row of rows) row.seal = 1;
  }
  if (goldCost > 0) I.addGold(s, -goldCost);
  if (medalCost > 0) s.ch.winPoint = Math.max(0, Number(s.ch.winPoint || 0) - medalCost);
  return { ok: true, rows, cost: goldCost, medalCost, matChanged, count: n };
}

/**
 * 1:21 购买成功回包（A12）：u8 1 + u32 金币 + u32 决斗胜点 + u32 0 + u32 点券 + u16 槽位 + u32 物品
 * + u32 该格数量（装备为品级种子）+ u8 增幅类型 + u16 增幅数值 + u32 期限 + u32 材料编号 + u32 材料余量。决斗胜点写当前值（A12：0 不是“不变”标记，写 0 会清零）。
 * @param {Session} s
 * @param {ItemRow|Object|null} row
 * @returns {PacketWriter}
 */
function buyReply(s, row) {
  const I = inv();
  const r = row || { slot: 0, itemId: 0, count: 0 };
  return writer().u8(1).u32(I.gold(s)).u32(Math.max(0, Number(s.ch.winPoint || 0))).u32(0)
    .u32(Math.max(0, Math.min(I.LIMIT.CERA, Number(s.account.cera || 0))))
    .u16(r.slot).u32(r.itemId || 0).u32(r.itemId ? I.wireCount(r) : 0).u8(r.amplifyType || 0).u16(r.amplifyValue || 0)
    .u32(0) // 普通商店购买的物品无期限。材料变化另由 0:14 同步。
    .u32(0xFFFFFFFF).u32(0);
}

/**
 * 出售给 NPC。价格 ItemDef.sellPrice(当前耐久, 数量)（C# ComputeSellValue）；为 0 时按 C# 回退（value/5 或 price×16%）。
 * @param {Session} s
 * @param {number} wire 网络空间（只支持 0）
 * @param {number} slot
 * @param {number} count
 * @returns {{ok:boolean, error?:number, count?:number, gain?:number}} error 1 无物品/锁定、23 不可出售（任务物品）
 */
function sell(s, wire, slot, count) {
  const I = inv();
  if (!s.ch || (wire !== 0 && wire !== I.WIRE.AVATAR) || slot < (wire === 0 ? 3 : 0)) return { ok: false, error: 1 };
  const space = I.wireToSpace(wire);
  const row = I.liveRow(s, space, slot);
  if (!row || I.isLocked(row)) return { ok: false, error: 1 };
  const def = I.itemDef(row.itemId);
  if (!def) return { ok: false, error: 1 };
  if (def.isQuestItem) return { ok: false, error: 23 };
  const eq = def.isEquipment();
  let n = Math.floor(Number(count) || 0);
  if (n <= 0) n = 1;
  if (eq) n = 1;
  if (n > row.count) n = row.count;
  let gain = Number(def.sellPrice(row.durability || 0, n)) || 0;
  if (gain <= 0 && (def.value > 0 || def.price > 0)) {
    const unit = def.value > 0 ? Math.max(1, Math.floor(def.value / 5)) : Math.floor(def.price * 16 / 100);
    gain = Math.min(I.LIMIT.GOLD, unit * n);
  }
  gain = Math.max(0, Math.min(I.LIMIT.GOLD, gain));
  I.takeFrom(s, space, slot, n);
  I.addGold(s, gain);
  return { ok: true, count: n, gain, itemId: row.itemId };
}

/**
 * 一件装备修理到满的费用（PVF repairCostAt：C# ItemRules.ComputeRepairCost / A12 Handle_REPAIR_EQUIP 公式）；
 * C# HandleRepairEquip 内联公式 max(1, max(10,value)×缺失/(最大×10)) 作为 PVF 费用为 0 时的回退。
 */
function repairCostOf(row) {
  const I = inv();
  if (!row || I.isAvatarItem(row.itemId)) return -1;
  const def = I.itemDef(row.itemId);
  if (!def || !def.isEquipment() || !(def.durability > 0) || row.durability >= def.durability) return -1;
  const missing = def.durability - Number(row.durability || 0);
  let c = Math.floor(Number(def.repairCostAt(row.durability || 0, row.upgrade || 0)) || 0);
  if (c <= 0) c = Math.max(1, Math.floor(Math.max(10, def.value) * missing / (def.durability * 10)));
  return c;
}

/**
 * 修理。slot = 0xFFFF 时为全部修理（DNF.exe sub_422790 / A12 equipment_repair.cpp）：
 * 无视请求中的 wire，同时修理穿戴栏（space=3, slot 0..22）与背包快捷栏（space=0, slot 3..8）。
 * @param {Session} s
 * @param {number} wire 0 背包 / 3 穿戴
 * @param {number} slot
 * @returns {{ok:boolean, error?:number, cost?:number, count?:number, worn?:boolean}}
 *   error 17 无效/无可修理、10 金币不足（DNF.exe sub_422790）
 */
function repair(s, wire, slot) {
  const I = inv();
  if (!s.ch || (wire !== 0 && wire !== 3)) return { ok: false, error: 17 };
  const space = I.wireToSpace(wire);
  let rows;
  if (slot === 0xFFFF) {
    const wornRows = s.ch.items.where(I.SPACE.WORN).filter(r => r.itemId > 0 && r.slot <= 22 && !I.isExpired(r));
    const quickRows = s.ch.items.where(I.SPACE.BAG).filter(r => r.itemId > 0 && r.slot >= 3 && r.slot <= 8 && !I.isExpired(r));
    rows = wornRows.concat(quickRows);
  } else {
    if ((space === I.SPACE.WORN && slot > 22) || (space === I.SPACE.BAG && slot < 3)) return { ok: false, error: 17 };
    rows = [I.liveRow(s, space, slot)].filter(Boolean);
  }
  let total = 0;
  const todo = [];
  for (const r of rows) {
    const c = repairCostOf(r);
    if (c < 0) continue;
    total += c;
    todo.push(r);
  }
  if (!todo.length) return { ok: false, error: 17 };
  if (total > I.gold(s)) return { ok: false, error: 10 };
  for (const r of todo) r.durability = I.itemDef(r.itemId).durability;
  I.addGold(s, -total);
  return { ok: true, cost: total, count: todo.length, worn: todo.some(r => r.space === I.SPACE.WORN) };
}

// ---------------------------------------------------------------------------
// 神秘商店（A12 sendSecretShopItems / Handle_SECRET_SHOP_BUY）
// ---------------------------------------------------------------------------

/**
 * 副本脚本在通关后调用：设置本次副本的神秘商店商品并下发 0:283。
 * sales：[{item, type(0 金币 1 材料), price, limit, material, materialCount}]。
 * @param {Session} s
 * @param {Array<Object>} sales
 */
function setSecretShop(s, sales) {
  s.data.secretShop = { sales: (sales || []).map(x => Object.assign({}, x)), used: {} };
  const list = s.data.secretShop.sales;
  if (!list.length) return;
  const w = writer().u32(list.length);
  for (const x of list) {
    w.u32(x.item).u8(x.type || 0).u32(x.price || 0).u32(x.limit || 1).u32(x.material || 0).u32(x.materialCount || 0).u8(0);
  }
  s.notify(283, w);
}

/**
 * 神秘商店购买。
 * @returns {{ok:boolean, error?:number, rows?:ItemRow[], remaining?:number, materialKey?:number, materialLeft?:number}}
 *   error：17 无效、95 超出限购、10 金币/材料不足、4 背包满（A12）
 */
function secretBuy(s, item, count) {
  const I = inv();
  const shop = s.data.secretShop;
  const d=s.data.dg;
  if (!shop || !P.inDungeon(s) || !d || !d.active || !d.secretOpened || !d.clearSent || !d.bossKilled ||
      !Number.isSafeInteger(count) || count<1 || count>I.LIMIT.COUNT) return { ok: false, error: 17 };
  const offer = shop.sales.find(x => x.item === item);
  if (!offer) return { ok: false, error: 17 };
  const used = shop.used[item] || 0;
  if (used + count > (offer.limit || 1)) return { ok: false, error: 95 };
  const def = I.itemDef(item);
  if (!def || (def.isEquipment() && count !== 1)) return { ok: false, error: 17 };
  const cost = (offer.price || 0) * count;
  const matNeed = offer.type === 1 ? (offer.materialCount || 0) * count : 0;
  if (!Number.isSafeInteger(cost) || cost<0 || cost>I.LIMIT.GOLD || (!cost && !(matNeed>0))) return { ok: false, error: 17 };
  if (cost > I.gold(s)) return { ok: false, error: 10 };
  if (matNeed > 0 && I.countOf(s, offer.material) < matNeed) return { ok: false, error: 10 };
  const snap = I.snapshot(s);
  let changed = [];
  if (matNeed > 0) {
    const r = I.removeCount(s, offer.material, matNeed);
    if (r.missing > 0) { snap.restore(); return { ok: false, error: 10 }; }
    changed = r.changed;
  }
  const seal = def.isEquipment() && ['[sealing]','[sealing trade]'].includes(String(def.attachType)) ? 1 : 0;
  let rows;
  try {
    rows = I.storeAll(s, [{ itemId: item, count, seal }]);
    if (!rows || !rows.length) { snap.restore(); return { ok: false, error: 4 }; }
    if (!I.addGold(s, -cost)) { snap.restore(); return { ok: false, error: 10 }; }
    shop.used[item] = used + count;
  } catch(e) { snap.restore(); return { ok: false, error: 17 }; }
  return { ok: true, rows, changed, remaining: (offer.limit || 1) - shop.used[item],
    materialKey: offer.type === 1 ? offer.material : 0xFFFFFFFF, materialLeft: offer.type === 1 ? I.countOf(s, offer.material) : 0 };
}

module.exports = { BUY_MAX, buy, buyReply, sell, repair, repairCostOf, setSecretShop, secretBuy };

// A12 secret vendor. The dungeon owns the plan. A reconnect or another run
// must never reuse the previous offer list or spend its purchase allowance.
let secretRules;
function parseSecretTable(text) {
  const cfg={levels:[],byDungeon:{},byLevel:{},pools:{},spread:0};
  let tag='',npc=0,pool=null;
  for (const raw of String(text||'').split(/\r?\n/)) {
    const line=raw.split('//')[0].trim();
    if (!line) continue;
    if (line[0]==='[') {
      const end=line.indexOf(']');
      if (end<0) return null;
      tag=line.slice(0,end+1);
      pool=null;
      const [x,n]=line.slice(end+1).trim().split(/\s+/).map(Number);
      if (tag==='[npc]') npc=x;
      if (tag==='[/npc]') npc=0;
      if (tag==='[price random]') cfg.spread=x;
      if (tag==='[level]' && (npc===1002 || npc===1003)) {
        if (!Number.isInteger(n)||n<1||n>254||!Number.isInteger(x)) return null;
        pool=cfg.pools[npc+':'+x]={n,items:[]};
      }
      continue;
    }
    if (!pool && !['[level section]','[dungeon npc]','[level npc]'].includes(tag)) continue;
    const a=line.split(/\s+/).map(Number);
    if (a.length<3||!a.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647)) return null;
    if (tag==='[level section]') { cfg.levels.push(a); continue; }
    if (pool) {
      // This PVF uses gold prices. Do not substitute another currency when a rule is unknown.
      const [item,type,price,materialCount,limit,weight]=a;
      if (a.length!==6||!item||type!==0||!price||materialCount||!limit||!weight) return null;
      pool.items.push({item,price,limit,weight});
    } else {
      const dst=tag==='[dungeon npc]'?cfg.byDungeon:cfg.byLevel;
      (dst[a[0]]||(dst[a[0]]=[])).push(a);
    }
  }
  return cfg.levels.length && Number.isInteger(cfg.spread) && cfg.spread>=0 && cfg.spread<100 ? cfg : null;
}
function secretPlan(d,size,rand) {
  if (!secretRules) secretRules=parseSecretTable(pvf.text('etc/secretshop.etc')) || {disabled:true};
  const c=secretRules;
  if (c.disabled) return null;
  const tier=c.levels.find(r=>d.basisLevel>=r[1] && d.basisLevel<=r[2]);
  if (!tier) return null;
  const rates=c.byDungeon[d.dungeonId]||c.byLevel[tier[0]];
  if (!rates) return null;
  const pick=r=>r[size+2]===undefined?r[2]:r[size+2];
  if (rates.reduce((sum,r)=>sum+pick(r),0)!==10000) return null;
  let x=rand(10000);
  const row=rates.find(r=>(x-=pick(r))<0);
  if (!row||![1002,1003].includes(row[1])) return null;
  const npc=row[1],pool=c.pools[npc+':'+tier[0]];
  if (!pool) return null;
  let rest=pool.items;
  const sales=[];
  while (sales.length<pool.n && rest.length) {
    const total=rest.reduce((sum,r)=>sum+r.weight,0);
    if (total<1||total>2147483647) return null;
    let ticket=rand(total);
    const r=rest.find(e=>(ticket-=e.weight)<0);
    if (!r) return null;
    rest=rest.filter(e=>e.item!==r.item);
    const def=pvf.items.get(r.item);
    const price=r.price+(rand(3)-1)*Math.floor(r.price*c.spread/100);
    if (!def||def.isQuestItem||def.space!==0||(def.isEquipment()&&r.limit!==1)||
        price<=0||price*r.limit>2147483647) continue;
    sales.push({item:r.item,type:0,price,limit:r.limit,material:0,materialCount:0});
  }
  return sales.length===pool.n?{npc,sales}:null;
}
function enterSecret(s,d,shared) {
  s.data.secretShop=null;
  if (!d || d.tutorial || d.altar || d.tower || !d.active) return;
  try {
    const plan=shared===undefined?secretPlan(d,1+(d.followers||[]).length,n=>Math.floor(Math.random()*n)):shared;
    // 1000 is the stock repair NPC. Explicitly reset after any previous Gabriel run.
    s.notify(282,writer().u32(plan?plan.npc:1000));
    d.secretPlan=plan;
  } catch(e) { d.secretPlan=null; log.error('A12 secret vendor entry',e); }
}
function openSecret(s,d) {
  if (!s.ch || !d || d!==s.data.dg || !d.active || !d.clearSent || !d.bossKilled ||
      !d.secretPlan || d.secretOpened || d.tutorial || d.altar || d.tower) return false;
  try {
    const plan=d.secretPlan;
    if (![1002,1003].includes(plan.npc)||!plan.sales.length) return false;
    setSecretShop(s,plan.sales);
    d.secretOpened=true;
    return true;
  } catch(e) { s.data.secretShop=null; log.error('A12 secret vendor list',e); return false; }
}
module.exports.enterSecret=enterSecret;
module.exports.openSecret=openSecret;
