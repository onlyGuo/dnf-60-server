// @kind library
// @name expert
// @title 副职业（分解机 / 制作 / 配方）
// @category 公共库
// @desc A12 handlers/expert_jobs.cpp、expert_management.cpp、disjoint_store.cpp、disjoint_service.cpp 的协议格式（253 开分解店、254 请求分解、255 修理分解机、257 副职制作、258 放弃副职、259 升级分解机、260 进入分解店、261 关闭分解店、270 学配方）。副职业编号见 character/expertjob.lst（1 附魔师、2 炼金术师、3 分解师、4 控偶师），存 characters.expert_job/expert_level/expert_exp；配方与分解机存 ch.kv 'expert' = {recipes, machineLevel, endurance, giveups}。A12 的副职等级经验表、配方成功率与 .exj 规则未移植（简化实现，见 docs/SCRIPTS_ITEMS.md）；179 TRY_ENCHANT 未实现。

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
  const w = writer().u8(Math.min(255, st.giveups)).u8(Number(s.ch.expertJob || 0)).u32(st.machineLevel).u32(Math.max(0, st.endurance))
    .u8(Math.min(255, st.recipes.length));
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

/**
 * 270 学配方：u32 配方编号 + u16 槽位。城镇共享特效道具（A12：TownEffect && [shared effect] 1）也走 270：扣 1 个并向同区域发 0:233。
 * @returns {{ok:boolean, slot?:number, effect?:boolean}}
 */
function learn(s, recipeId, slot) {
  const I = inv();
  if (!s.ch || P.inDungeon(s)) return { ok: false };
  const row = I.liveRow(s, I.SPACE.BAG, slot);
  if (!row || row.itemId !== recipeId) return { ok: false };
  const t = require('pvftext');
  const toks = t.itemTokens(recipeId);
  const se = toks.indexOf('[shared effect]');
  if (se >= 0 && toks[se + 1] === '1' && require('consumable').rule(recipeId).townEffect) {
    I.takeFrom(s, I.SPACE.BAG, slot, 1);
    require('town').sendToArea(s, 233, writer().u16(P.actorId(s.ch.id)).u32(recipeId), true);
    return { ok: true, slot, effect: true };
  }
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
