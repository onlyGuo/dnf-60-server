// @kind library
// @name skills
// @title 技能
// @category 公共库
// @desc 技能列表 0:19（C# SendSkillList）、新建角色初始技能（.chr [initial value] 全部技能，含后跳 169，问题 #6）、技能格子分配（A12 AllocateSkillSlot：主动技能先进快捷栏 0~5，其余进所属分类面板 6+42×分类，问题 #7）、学技能核心逻辑（C# HandleLearnSkillEnhanced）、技能栏交换、存档自愈。

'use strict';

const P = require('proto');

/**
 * 存档约定：character_skills.tree 固定 0（DNF_test.exe 只有一棵技能树）。
 * slot 是客户端技能窗口的格子号（A12 AllocateSkillSlot）：0~5 快捷栏；分类 c 的面板为 [6+42c, 48+42c)，分类 4 为 [174, 204)。
 * 每个已学技能都必须有有效格子：0:19 里 slot=255 的记录会被客户端丢弃（这就是后跳消失的原因）。
 * 后跳 169 不进快捷栏（C# 问题 #7 结论），固定放在分类 4 面板。
 */
const TREE = 0;
const BACKSTEP = 169;

/** 快捷栏格子数。 */
const QUICK_SLOTS = 6;
/** 面板格子上限（不含）。 */
const SLOT_LIMIT = 204;
/** A12 第二快捷栏格子区间 [216, 222)（DNF.exe sub_5C3420）。 */
const QUICK2_START = 216;
const QUICK2_END = 222;

/**
 * 为技能分配格子（A12 AllocateSkillSlot）：主动技能（后跳除外）优先快捷栏 0~5，否则进 [skill class] 对应面板。
 * @param {Character} ch
 * @param {number} skillId
 * @param {number[]} [taken] 已占用格子（缺省取角色当前已学技能）
 * @returns {number} 格子号；面板已满时返回 255
 */
function allocSlot(ch, skillId, taken) {
  const def = pvf.jobs.skill(ch.job, skillId);
  const used = new Set(taken || occupied(ch));
  if (def && def.isActive && skillId !== BACKSTEP) {
    for (let i = 0; i < QUICK_SLOTS; i++) if (!used.has(i)) return i;
  }
  const cls = def ? def.skillClass : (skillId >= 170 ? 4 : 0);
  return pvf.jobs.paletteSlot(cls, Array.from(used));
}

/** 格子号是否有效（客户端会接受：0~203 以及第二快捷栏 216~221）。 */
function validSlot(v) {
  return (v >= 0 && v < SLOT_LIMIT) || (v >= QUICK2_START && v < QUICK2_END);
}

function slotOf(row) {
  const v = Number(row.slot);
  return v < 0 || v > 255 ? P.NO_SLOT : v;
}

/**
 * 已学技能列表（tree 0，按 skillId 升序）。
 * @param {Character} ch
 * @returns {SkillRow[]}
 */
function list(ch) {
  return ch.skills.where(TREE).filter(r => r.level > 0);
}

/**
 * 已占用的技能栏槽位。
 * @param {Character} ch
 * @returns {number[]}
 */
function occupied(ch) {
  return list(ch).map(slotOf).filter(v => v !== P.NO_SLOT);
}

/**
 * 发送技能列表（cls=0 id=19）：u16 SP + u8 数量 + N×(u8 槽位, u8 技能, u8 等级) + u8 0（锁定技能数）。
 * @param {Session} s
 */
function sendSkillList(s) {
  if (!s.ch) return;
  const rows = list(s.ch);
  const sp = Math.max(0, Math.min(65535, s.ch.sp));
  const n = Math.min(255, rows.length);
  const w = writer();
  // Tree 0 (DNF_test.exe 0x00451190..0x00451624)
  w.u16(sp).u8(n);
  if (n > 0) {
    for (const r of rows.slice(0, 255)) {
      w.u8(slotOf(r)).u8(r.skillId).u8(r.level).u8(0); // cmdCount=0
    }
    w.u8(0); // bonusSpCount=0
  }
  // Tree 1 (empty; when count==0 client jumps over bonusSpCount)
  w.u16(sp).u8(0);
  // Tail TP/QP words (DNF_test.exe 0x004516B8 & 0x004516C1)
  w.u16(0).u16(0);
  s.notify(P.S2C.SKILL_LIST, w);
}

/**
 * 写入初始技能（A12 ParseInitialSkills）：.chr [initial value] 的 [skill] 块里等级 > 0 的全部技能按 PVF 等级发放
 * （鬼剑士：鬼斩、上挑、强制-上挑、后跳、强制-后跳、重甲精通、分解、精工/纺织/炼金），按列表顺序分配格子；
 * 无论 PVF 如何都保证有后跳 169。已存在的技能不覆盖、不降级。
 * @param {Character} ch
 * @returns {number} 新增的技能数
 */
function grantDefaultSkills(ch) {
  let n = 0;
  const taken = occupied(ch);
  const add = (skillId, level) => {
    if (ch.skills.has(TREE, skillId)) return;
    const slot = allocSlot(ch, skillId, taken);
    if (validSlot(slot)) taken.push(slot);
    ch.skills.put([TREE, skillId], { level, slot });
    n++;
  };
  for (const d of pvf.jobs.initialSkills(ch.job)) {
    if (d.level > 0 && d.skillId >= 0 && d.skillId <= 255) add(d.skillId, Math.min(255, d.level));
  }
  add(BACKSTEP, 1);
  return n;
}

/**
 * 存档自愈（选角时调用）：补回缺失的初始技能；后跳不得在快捷栏；
 * 无效格子（255 / -1 / 越界，旧版本写入的）与重复格子重新分配。修正结果自动落库。
 * @param {Character} ch
 */
function normalize(ch) {
  const claimed = new Set();
  const fix = [];
  for (const r of list(ch)) {
    const sl = slotOf(r);
    const bad = !validSlot(sl) || claimed.has(sl) || (r.skillId === BACKSTEP && sl < QUICK_SLOTS);
    if (bad) fix.push(r);
    else claimed.add(sl);
  }
  for (const r of fix) {
    const sl = allocSlot(ch, r.skillId, Array.from(claimed));
    if (validSlot(sl)) claimed.add(sl);
    if (Number(r.slot) !== sl) r.slot = sl;
  }
  grantDefaultSkills(ch);
}

/**
 * 学习/升级技能核心逻辑（C# HandleLearnSkillEnhanced）：校验职业技能表、转职最大等级、前置技能、需求等级与 SP，
 * 新学技能按 pvf.jobs.assignLearnSlot 分配槽位（主动技能先 0..5，再按 [skill class] 调色板），升级不动槽位。
 * @param {Session} s
 * @param {number} skillId
 * @returns {{ok:boolean, error?:number, sp?:number, slot?:number, level?:number}} error：2 条件不满足、0x12 缺前置技能
 */
function learn(s, skillId) {
  const ch = s.ch;
  const def = pvf.jobs.skill(ch.job, skillId);
  if (!def) return { ok: false, error: 2 };
  const maxLv = def.maxLevelFor(ch.growType);
  const cost = def.spCost(ch.growType);
  for (const pre of def.preRequired) {
    const have = ch.skills.get(TREE, pre.skillId);
    if (!have || have.level < pre.level) return { ok: false, error: 0x12 };
  }
  const row = ch.skills.get(TREE, skillId);
  const cur = row ? row.level : 0;
  if (maxLv <= 0 || cur >= maxLv || ch.sp < cost || ch.level < def.requiredLevelAt(cur)) return { ok: false, error: 2 };
  let slot = P.NO_SLOT;
  let level;
  if (!row) {
    slot = allocSlot(ch, skillId);
    ch.skills.put([TREE, skillId], { level: 1, slot });
    level = 1;
  } else {
    row.level = cur + 1;
    level = cur + 1;
    slot = P.NO_SLOT; // 升级回 0xFF：客户端 0x415FA9 原地改等级，不重复入栏
  }
  ch.sp = ch.sp - cost;
  return { ok: true, sp: ch.sp, slot, level, cost };
}

/**
 * 交换两个技能栏槽位（C# HandleSkillSlot）。
 * @param {Character} ch
 * @param {number} a 槽位 A
 * @param {number} b 槽位 B
 */
function swapSlots(ch, a, b) {
  let ra = null, rb = null;
  for (const r of list(ch)) {
    const sl = slotOf(r);
    if (sl === a) ra = r;
    else if (sl === b) rb = r;
  }
  if (ra) ra.slot = b;
  if (rb) rb.slot = a;
}

/**
 * 转职/奖励发放技能（C# 转职任务：主动技能放 0..11 空闲槽，pvf.jobs.assignGrantSlot）。已学的跳过。
 * @param {Character} ch
 * @param {Array<{skillId:number, level:number}>} grants
 * @returns {number} 新增数
 */
function grant(ch, grants) {
  let n = 0;
  for (const g of grants) {
    if (ch.skills.has(TREE, g.skillId)) continue;
    const slot = allocSlot(ch, g.skillId);
    ch.skills.put([TREE, g.skillId], { level: Math.max(1, g.level), slot });
    n++;
  }
  return n;
}

module.exports = { TREE, BACKSTEP, QUICK_SLOTS, list, occupied, allocSlot, validSlot, sendSkillList, grantDefaultSkills, normalize, learn, swapSlots, grant };
