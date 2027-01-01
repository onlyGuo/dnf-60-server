// @kind library
// @name expert
// @title 副职业（分解机 / 制作 / 配方）
// @category 公共库
// @desc A12 handlers/expert_jobs.cpp、expert_management.cpp、disjoint_store.cpp、disjoint_service.cpp 的协议格式（253 开分解店、254 请求分解、255 修理分解机、257 副职制作、258 放弃副职、259 升级分解机、260 进入分解店、261 关闭分解店、270 学配方）。副职业编号见 character/expertjob.lst（1 附魔师、2 炼金术师、3 分解师、4 控偶师），存 characters.expert_job/expert_level/expert_exp；配方与分解机存 ch.kv 'expert' = {recipes, machineLevel, endurance, giveups}。附魔师按 enchanter.exj 分级与合成，其余副职业沿用原实现。

'use strict';

const P = require('proto');

function inv() { return require('inventory'); }

const DISJOINTER = 3;
const MACHINE_MAX_LEVEL = 10;
const ENDURANCE_MAX = 100;
const EXPERT_SKILLS = { 1: 191, 2: 193, 3: 194, 4: 192 };
const EXPERT_QUESTS = [2701, 2702, 2707, 2708, 2709, 2710, 2711, 2712];
const GIVEUP_COSTS = [100000, 200000, 400000, 1000000];

function state(s) {
  const v = s.ch.kv.get('expert', null) || {};
  return {
    recipes: Array.isArray(v.recipes) ? v.recipes.filter(x => x > 0) : [],
    machineLevel: Number(v.machineLevel) > 0 ? Number(v.machineLevel) : 1,
    endurance: v.endurance != null ? Number(v.endurance) : ENDURANCE_MAX,
    giveups: Number(v.giveups || 0),
  };
}

function save(s, st) {
  s.ch.kv.set('expert', st);
}

/** 0:219 副职业信息（A12）：u8 放弃次数 + u8 副职业 + u32 分解机等级 + u32 耐久 + u8 配方数 + N×u32。 */
function sendInfo(s) {
  if (!s.ch) return;
  const st = state(s);
  const w = writer().u8(Math.min(255, st.giveups)).u8(Number(s.ch.expertJob || 0));
  if (Number(s.ch.expertJob) !== 1) w.u32(st.machineLevel).u32(Math.max(0, st.endurance));
  w.u8(Math.min(255, st.recipes.length));
  for (const id of st.recipes.slice(0, 255)) w.u32(id);
  s.notify(219, w);
}

/** GM：设置副职业（0 无、1..4），返回中文结果。 */
function setJob(s, job) {
  if (!s || !s.ch) return '角色不在线';
  const target = Math.max(0, Math.min(4, Math.floor(Number(job) || 0)));
  const skills = require('skills');
  for (const skId of [191, 192, 193, 194]) s.ch.skills.remove(skills.TREE, skId);
  s.ch.expertJob = target;
  if (target > 0) {
    if (!s.ch.expertLevel) s.ch.expertLevel = 1;
    if (EXPERT_SKILLS[target]) skills.grant(s.ch, [{ skillId: EXPERT_SKILLS[target], level: 1 }]);
  } else {
    s.ch.expertLevel = 0;
    s.ch.expertExp = 0;
  }
  sendInfo(s);
  require('charlist').send(s, 0);
  skills.sendSkillList(s);
  return '副职业已设为 ' + s.ch.expertJob;
}

// Only the ch12 enchanter path. Generic COMPOUND must not accept professional-only recipes.
function enchanterRules(id) {
  const t = require('pvftext');
  const rules = t.tokens('character/expertjob/enchanter.exj');
  function section(tokens, name) {
    const a = tokens.indexOf('[' + name + ']'), b = tokens.indexOf('[/' + name + ']');
    if (a < 0 || b < a || tokens.lastIndexOf('[' + name + ']') !== a) throw Error('invalid section');
    return tokens.slice(a + 1, b);
  }
  function nums(arr) {
    return arr.map(x => {
      if (!/^-?\d+$/.test(x) || !Number.isSafeInteger(Number(x))) throw Error('invalid number');
      return Number(x);
    });
  }
  const records = nums(section(rules, 'items'));
  if (records.length % 4) return null;
  let ref = 0, target = 0;
  for (let j = 0; j < records.length; j += 4) {
    if (records[j+1] !== id) continue;
    if (target) return null;
    ref = records[j+2]; target = records[j+3];
  }
  if (!(ref > 0 && target > 0)) return null;
  const exp = section(rules, 'expertness exp'), limits = [];
  if (!exp.length || exp.length % 3) return null;
  for (let j = 0; j < exp.length; j += 3) {
    const bound = nums([exp[j]])[0];
    if (bound < 0 || (j && bound <= limits[limits.length-1])) return null;
    limits.push(bound);
  }
  const rates = nums(section(rules, 'compound rate'));
  if (!rates.length || rates.length % 4 || target > limits.length) return null;
  const table = [];
  for (let j = 0; j < rates.length; j += 4) {
    const [diff, chance, low, high] = rates.slice(j,j+4);
    if ((j && diff <= rates[j-4]) || chance < 0 || chance > 100 || low < 0 || high < low) return null;
    table.push({diff, chance, low, high});
  }
  const tok = t.itemTokens(id), ti = tok.indexOf('[stackable type]');
  if (ti < 0 || tok[ti+1] !== '`[recipe]`') return null;
  const raw = nums(section(tok, 'int data'));
  let at = 0;
  function pairs() {
    const n = raw[at++], out = [];
    if (!(n > 0 && n <= (raw.length - at) / 2)) throw Error('invalid count');
    for (let j = 0; j < n; j++) {
      const itemId = raw[at++], count = raw[at++];
      if (itemId <= 0 || count <= 0 || count > 2147483647) throw Error('invalid pair');
      out.push({itemId, count});
    }
    return out;
  }
  const materials = pairs(), products = pairs(), skills = pairs();
  if (at + 1 !== raw.length || raw[at] !== 2 || products.length !== 1 ||
      skills.length !== 1 || skills[0].itemId !== 191 || skills[0].count !== 1) return null;
  for (const p of materials.concat(products)) {
    if (!inv().itemDef(p.itemId) || inv().isEquipment(p.itemId)) return null;
  }
  const output = products[0].itemId;
  if (output !== ref) {
    const bead = t.itemTokens(output), ci = bead.indexOf('[monster card id]');
    if (ci < 0 || Number(bead[ci+1]) !== ref || !materials.some(m => m.itemId === ref && m.count === 1)) return null;
  }
  // A12 ReadExpertRecipe consumes the materials list from int data exactly once.
  // Separate [bead item] is not another material list in that implementation.
  return {limits, table, target, materials, products};
}

function enchanterLevel(r, xp) {
  const i = r.limits.findIndex(x => x >= xp);
  return i < 0 ? r.limits.length : i + 1;
}

function enchanterAction(s, id, slot, count) {
  const ch = s.ch, I = inv(), learnBook = slot !== null;
  const failed = {ok:false, error:21};
  if (!ch || s.closed || Number(ch.expertJob) !== 1 || P.inDungeon(s)) return failed;
  const r = enchanterRules(id);
  if (!r) return failed;
  const xp = Number(ch.expertExp || 0), cap = r.limits[r.limits.length-1];
  if (!Number.isInteger(xp) || xp < 0 || xp > cap) return failed;
  const level = enchanterLevel(r, xp), diff = r.target - level;
  const skill = ch.skills.get(0,191);
  if (diff > 2 || !skill || !(skill.level >= 1)) return failed;
  const st = state(s);
  if (st.recipes.includes(id) === learnBook) return failed;
  if (learnBook) {
    const row = ch.items.get(I.SPACE.BAG, slot);
    if (slot < 3 || !row || row.itemId !== id || I.isExpired(row) || I.isLocked(row) ||
        !(row.count >= 1) || st.recipes.length >= 255) return failed;
    const prev = ch.kv.get('expert', null), snap = I.snapshot(s);
    let saved = false;
    try {
      if (!I.takeFrom(s, I.SPACE.BAG, slot, 1) || s.closed || !s.ch || Number(s.ch.id) !== Number(ch.id)) throw Error('stale book');
      st.recipes.push(id);
      save(s,st);
      saved = true;
      return {ok:true, slot};
    } finally {
      if (!saved) {
        snap.restore();
        if (prev != null) ch.kv.set('expert',prev);
      }
    }
  }
  if (!Number.isInteger(count) || count < 1 || count > 255) return failed;
  const need = new Map();
  for (const m of r.materials) {
    const n = (need.get(m.itemId) || 0) + m.count * count;
    if (n > 2147483647) return failed;
    need.set(m.itemId, n);
  }
  const consumed = [];
  for (const row of ch.items.where(I.SPACE.BAG)) {
    const left = need.get(row.itemId);
    if (!left || row.slot < 3 || I.isLocked(row) || I.isExpired(row) || !(row.count > 0)) continue;
    const n = Math.min(left, Number(row.count));
    consumed.push({space:I.SPACE.BAG,slot:row.slot,count:n,itemId:row.itemId,original:Number(row.count)});
    need.set(row.itemId, left - n);
  }
  if (consumed.length > 255 || Array.from(need.values()).some(x => x !== 0)) return failed;
  const product = r.products[0], maxQty = product.count * count;
  if (maxQty > 2147483647) return failed;
  const rate = r.table.find(t => t.diff >= diff) || r.table[r.table.length-1];
  const snap = I.snapshot(s), oldLevel = ch.expertLevel, oldSkill = {level:skill.level,slot:skill.slot};
  let committed = false, skillChanged = false;
  try {
    for (const c of consumed) {
      const row = ch.items.get(c.space,c.slot);
      if (!row || row.itemId !== c.itemId || Number(row.count) !== c.original ||
          I.isExpired(row) || I.isLocked(row) || !I.takeFrom(s,c.space,c.slot,c.count)) return failed;
    }
    if (!I.canStore(s,[{itemId:product.itemId,count:maxQty}])) return {ok:false,error:4};
    let successes = 0, nextXp = xp;
    for (let n = 0; n < count; n++) {
      if (Math.floor(Math.random()*100) >= rate.chance) continue;
      successes++;
      nextXp = Math.min(cap,nextXp + rate.low + Math.floor(Math.random()*(rate.high-rate.low+1)));
    }
    const value = successes * product.count;
    const delivered = value ? I.storeTracked(s,[{itemId:product.itemId,count:value}]) : [];
    if (!delivered || delivered.some(x => x.itemId !== product.itemId || I.isLocked(x.row)) ||
        delivered.reduce((a,x) => a + x.count,0) !== value) return {ok:false,error:4};
    const nextLevel = enchanterLevel(r,nextXp);
    if (nextLevel !== level) {
      skillChanged = true;
      ch.skills.put([0,191],{level:nextLevel,slot:oldSkill.slot});
    }
    ch.expertLevel = nextLevel;
    ch.expertExp = nextXp;
    if (s.closed || !s.ch || Number(s.ch.id) !== Number(ch.id)) return failed;
    committed = true;
    return {ok:true, enchanter:true, consumed, delivered, products:r.products, successes, failures:count-successes};
  } finally {
    if (!committed) {
      snap.restore();
      ch.expertLevel = oldLevel;
      ch.expertExp = xp;
      if (skillChanged) ch.skills.put([0,191],oldSkill);
    }
  }
}

function safeEnchanter(s, id, slot, count) {
  try { return enchanterAction(s,id,slot,count); }
  catch (_) { return {ok:false,error:21}; }
}


/**
 * 270 学配方：u32 配方编号 + u16 槽位。城镇共享特效道具（A12：TownEffect && [shared effect] 1）也走 270：扣 1 个并向同区域发 0:233。
 * @returns {{ok:boolean, slot?:number, effect?:boolean}}
 */
function learn(s, recipeId, slot) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false };
  const row = Number(s.ch.expertJob) === 1 ? s.ch.items.get(I.SPACE.BAG,slot) : I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || row.itemId !== recipeId || I.isExpired(row)) return { ok: false };
  const t = require('pvftext');
  const toks = t.itemTokens(recipeId);
  const se = toks.indexOf('[shared effect]');
  if (se >= 0 && toks[se + 1] === '1' && require('consumable').rule(recipeId).townEffect) {
    I.takeFrom(s, I.SPACE.BAG, slot, 1);
    require('town').sendToArea(s, 233, writer().u16(P.actorId(s.ch.id)).u32(recipeId), true);
    return { ok: true, slot, effect: true };
  }
  if (Number(s.ch.expertJob) === 1) return safeEnchanter(s, recipeId, slot, 1);
  if (!s.ch.expertJob || !require('compound').recipe(recipeId)) return { ok: false };
  const st = state(s);
  if (st.recipes.indexOf(recipeId) >= 0) return { ok: false };
  I.takeFrom(s, I.SPACE.BAG, slot, 1);
  st.recipes.push(recipeId);
  save(s, st);
  return { ok: true, slot };
}

/**
 * 257 副职制作：u32 配方 + u8 次数。材料/产物按设计图 [int data]（compound.recipe），每次必定成功，副职经验 +次数。
 * @returns {{ok:boolean, error?:number, products?:Array, consumed?:Array, delivered?:Array, successes?:number}}
 */
function produce(s, recipeId, count) {
  const I = inv();
  if (!s.ch || P.inDungeon(s) || !s.ch.expertJob || !(count > 0)) return { ok: false, error: 21 };
  if (Number(s.ch.expertJob) === 1) return safeEnchanter(s, recipeId, null, count);
  const st = state(s);
  const r = require('compound').recipe(recipeId);
  if (!r || st.recipes.indexOf(recipeId) < 0) return { ok: false, error: 21 };
  const cost = r.gold * count;
  if (cost > I.gold(s)) return { ok: false, error: 10 };
  for (const m of r.materials) if (I.countOf(s, m.itemId) < m.count * count) return { ok: false, error: 10 };
  const snap = I.snapshot(s);
  const consumed = [];
  for (const m of r.materials) {
    const res = I.removeCount(s, m.itemId, m.count * count);
    for (const c of res.consumed) consumed.push({ space: 0, slot: c.slot, count: c.count });
  }
  const products = r.products.map(p => ({ itemId: p.itemId, count: p.count * count }));
  const got = I.storeTracked(s, products);
  if (!got) { snap.restore(); return { ok: false, error: 4 }; }
  I.addGold(s, -cost);
  s.ch.expertExp = Number(s.ch.expertExp || 0) + count;
  return { ok: true, products, consumed, delivered: got, successes: count, failures: 0 };
}

/**
 * 255 修理 / 258 放弃 / 259 升级（A12 Handle_EXPERT_MANAGEMENT，空请求）。
 * @param {Session} s
 * @param {number} id 协议号
 * @returns {PacketWriter} 回包
 */
function manage(s, id) {
  const I = inv();
  const fail = (e) => writer().u8(0).u8(e);
  if (!s.ch || P.inDungeon(s)) return fail(19);
  const st = state(s);
  if (id === 258) {
    if (!s.ch.expertJob) return fail(19);
    const fee = GIVEUP_COSTS[Math.min(GIVEUP_COSTS.length - 1, Math.max(0, st.giveups))];
    if (I.gold(s) < fee) return fail(10);
    if (fee > 0) I.addGold(s, -fee);
    s.ch.expertJob = 0; s.ch.expertLevel = 0; s.ch.expertExp = 0;
    const skills = require('skills');
    for (const skId of [191, 192, 193, 194]) s.ch.skills.remove(skills.TREE, skId);
    for (const qid of EXPERT_QUESTS) s.ch.quests.remove(qid);
    st.recipes = []; st.giveups++;
    save(s, st);
    sendInfo(s);
    require('charlist').send(s, 0);
    skills.sendSkillList(s);
    require('quests').sendQuestList(s, true);
    return writer().u8(1).u32(I.gold(s)).u8(Math.min(255, st.giveups));
  }
  if (Number(s.ch.expertJob) !== DISJOINTER) return fail(19);
  if (id === 259) {
    if (st.machineLevel >= MACHINE_MAX_LEVEL) return fail(13);
    const cost = 10000 * st.machineLevel;
    if (cost > I.gold(s)) return fail(10);
    I.addGold(s, -cost);
    st.machineLevel++;
    save(s, st);
    return writer().u8(1).u32(I.gold(s)).u32(st.machineLevel);
  }
  // 255 修理
  if (st.endurance >= ENDURANCE_MAX) return fail(19);
  const cost = (ENDURANCE_MAX - st.endurance) * 100;
  if (cost > I.gold(s)) return fail(10);
  I.addGold(s, -cost);
  st.endurance = ENDURANCE_MAX;
  save(s, st);
  return writer().u8(1).u32(I.gold(s)).u32(st.endurance);
}

// ---------------------------------------------------------------------------
// 分解店（跨会话：server.sharedSet('dstore.<actor>')）
// ---------------------------------------------------------------------------

function storeKey(actor) { return 'dstore.' + actor; }

/**
 * 253 开店：u32 标题长度 + 标题 + u32 手续费 + u16 x + u16 y（A12 ReadDisjointStoreRequest）。只有分解师可以开。
 * @returns {number} 0 成功或错误码
 */
function openStore(s, title, fee, x, y) {
  if (!s.ch || P.inDungeon(s) || Number(s.ch.expertJob) !== DISJOINTER || fee > 2147483647) return 19;
  const st = state(s);
  if (st.endurance <= 0) return 11;
  const actor = P.actorId(s.ch.id);
  server.sharedSet(storeKey(actor), { sid: s.id, cid: s.ch.id, name: s.ch.name, title, fee, x, y, level: st.machineLevel, endurance: st.endurance });
  s.data.disjointStore = actor;
  // 0:220 分解店信息（A12 DISJOINT_STORE_INFO：u16 actor + lenStr 标题 + u32 手续费 + u16 x + u16 y）推给同区域
  require('town').sendToArea(s, 220, writer().u16(actor).lenStr(title).u32(fee).u16(x).u16(y), true);
  return 0;
}

/** 261 关店（也在断线/离开时调用），向同区域发 0:231 {u16 actor}。 */
function closeStore(s) {
  const actor = s.data.disjointStore;
  if (!actor) return false;
  server.sharedSet(storeKey(actor));
  s.data.disjointStore = null;
  require('town').sendToArea(s, 231, writer().u16(actor), true);
  return true;
}

/** 260 进入分解店：u16 店主 actor → {1, u8 分解机等级, u32 手续费, u32 耐久}。 */
function enterStore(owner) {
  const st = server.sharedGet(storeKey(owner), null);
  if (!st) return null;
  return writer().u8(1).u8(st.level).u32(st.fee).u32(st.endurance);
}

/** 店主线程：收手续费、扣耐久（经 RemoteSession.post 调用）。 */
function creditStore(s, fee) {
  if (!s.ch) return;
  const st = state(s);
  st.endurance = Math.max(0, st.endurance - 1);
  save(s, st);
  if (fee > 0) inv().addGold(s, fee);
  const actor = P.actorId(s.ch.id);
  const reg = server.sharedGet(storeKey(actor), null);
  if (reg) { reg.endurance = st.endurance; server.sharedSet(storeKey(actor), reg); }
  inv().sendDelta(s, [inv().goldRow(s)]);
}

/**
 * 254 在分解店分解自己的装备：u16 店主 actor + u16 槽位 + u8 空间。店主是自己时不收费。
 * @returns {{ok:boolean, error?:number, reply?:PacketWriter}}
 */
function requestDisjoint(s, owner, slot, wire) {
  const I = inv();
  if (!s.ch || wire !== 0) return { ok: false, error: 17 };
  const self = P.actorId(s.ch.id) === owner;
  let reg = server.sharedGet(storeKey(owner), null);
  if (!reg && self && Number(s.ch.expertJob) === DISJOINTER) {
    const st = state(s);
    reg = { sid: s.id, fee: 0, endurance: st.endurance };
  }
  if (!reg || reg.endurance <= 0) return { ok: false, error: 11 };
  const fee = self ? 0 : Number(reg.fee || 0);
  if (fee > I.gold(s)) return { ok: false, error: 10 };
  const r = require('disjoint').disjointRow(s, slot);
  if (!r.ok) return r;
  I.addGold(s, -fee);
  if (self) creditStore(s, 0);
  else {
    const peer = server.session(reg.sid);
    if (peer && !peer.closed) peer.post('expert', 'creditStore', fee);
  }
  const w = writer().u8(1).u16(slot).u8(wire).u8(r.yields.length);
  for (const y of r.yields) w.u16(y.slot).u32(y.itemId).u32(y.count);
  w.u32(I.gold(s)).u32(Math.max(0, reg.endurance - 1));
  return { ok: true, reply: w };
}

module.exports = {
  DISJOINTER, state, sendInfo, setJob, learn, produce, manage, openStore, closeStore, enterStore, creditStore, requestDisjoint,
};
