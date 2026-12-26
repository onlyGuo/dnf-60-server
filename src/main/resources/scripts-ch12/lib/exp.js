// @kind library
// @name exp
// @title 经验与升级
// @category 公共库
// @desc 经验增加、连续升级（pvf.jobs.normalizeLevel）、经典 60 版本 SP 增长曲线（spForLevel = 28 + lv：Lv2=30…Lv60=88，60 级升级基础累计 3481 SP + 任务 690 SP = 经典 4171 SP；按底部经验条每满 1 大格即 10% 阶段结算一次 SP，不再杀单只怪频繁刷屏）、0:37 经验包及升级后的属性/虚弱/技能/任务刷新。

'use strict';

const P = require('proto');

/** 底部经验条共 10 大格（每满 10% 经验阶段结算一次该级对应的 SP 份额，满 100% 升级补齐整级 SP）。 */
const EXP_SP_STEPS = 10;

/**
 * 经典 60 版本单级 SP 额度：Lv2 为 30 点，每级递增 1 点至 Lv60 为 88 点（Lv1→Lv60 累计 59×59 = 3481 点基础 SP）。
 * @param {number} lv 目标等级（>=2）
 * @returns {number}
 */
function spForLevel(lv) {
  const l = Math.floor(Number(lv) || 0);
  return l >= 2 ? 28 + l : 0;
}

/**
 * 累计经验 exp 对应的经典 60 版本累计基础 SP（按每级 10% 经验格阶梯单调累加，路径无关、无舍入漂移）。
 * @param {number} exp
 * @returns {number}
 */
function spAtExp(exp) {
  const e = Math.max(0, Math.floor(Number(exp) || 0));
  const maxLv = pvf.jobs.maxLevel();
  let total = 0;
  for (let lv = 1; lv < maxLv; lv++) {
    const lower = Number(pvf.jobs.expForLevel(lv));
    const upper = Number(pvf.jobs.expForLevel(lv + 1));
    if (!(upper > lower) || e <= lower) break;
    const bucket = spForLevel(lv + 1);
    if (e >= upper) {
      total += bucket;
    } else {
      const step = Math.min(EXP_SP_STEPS - 1, Math.floor(EXP_SP_STEPS * (e - lower) / (upper - lower)));
      if (step > 0) total += Math.floor(step * bucket / EXP_SP_STEPS);
      break;
    }
  }
  return total;
}

/**
 * 经验从 oldExp 增加到 newExp 时获得的 SP（减少或未跨过下一个 10% 经验格时为 0）。
 * @param {number} oldExp
 * @param {number} newExp
 * @returns {number}
 */
function spGainForExpDelta(oldExp, newExp) {
  if (!(newExp > oldExp)) return 0;
  return Math.max(0, spAtExp(newExp) - spAtExp(oldExp));
}

/**
 * 发送 0:37 经验同步（C# SendExpUp）：
 * 2011 CN A12 0:37 (0x00445080): u8 lv + 3*u32 + 4*u16 (sp+3x0) + u32 winPt + u32 fatigueBonus + u8 0 = 30 bytes
 * @param {Session} s
 */
function sendExpUp(s) {
  const ch = s.ch;
  if (!ch) return;
  const sp = Math.max(0, Math.min(65535, ch.sp));
  s.notify(P.S2C.EXP_UP, writer().u8(ch.level).u32(ch.exp).u32(0).u32(0)
    .u16(sp).u16(sp).u16(0).u16(0)
    .u32(ch.winPoint || 0).u32(0).u8(0));
}

/**
 * 增加经验。满级封顶（pvf.jobs.cappedExpGain），按经验连续升级，SP 按经典 60 版本每 10% 经验格及升级结算。
 * 升级时（C# HandleQuestComplete）：虚弱恢复 100、下发属性 0:2、城镇中下发虚弱 0:33、技能列表 0:19、可接任务 0:21。
 * @param {Session} s 已选角色的会话
 * @param {number} n 经验值
 * @param {{silent?:boolean, noExpPacket?:boolean}} [opts] silent：只改存档不发包；noExpPacket：不发 0:37（回包里已带经验的协议）
 * @returns {number} 升级数
 */
function addExp(s, n, opts) {
  const ch = s.ch;
  opts = opts || {};
  if (!ch || !(n > 0)) {
    if (ch && !opts.silent && !opts.noExpPacket) sendExpUp(s);
    return 0;
  }
  const maxLv = pvf.jobs.maxLevel();
  const curLv = Math.max(1, Math.min(maxLv, Number(ch.level) || 1));
  if (ch.level !== curLv) ch.level = curLv;
  const floorExp = Number(pvf.jobs.expForLevel(curLv));
  const oldExp = Math.max(floorExp, Number(ch.exp) || 0);
  const oldLevel = curLv;
  const gain = pvf.jobs.cappedExpGain(oldLevel, oldExp, n);
  const newExp = oldExp + Math.max(0, gain);
  ch.exp = newExp;
  const newLevel = pvf.jobs.normalizeLevel(oldLevel, newExp);
  const spGain = spGainForExpDelta(oldExp, newExp);
  if (spGain > 0) ch.sp = Number(ch.sp) + spGain;
  const ups = Math.max(0, newLevel - oldLevel);
  if (ups > 0) {
    ch.level = newLevel;
    ch.stamina = 100;
    ch.staminaUpdatedAt = server.unix;
  }
  if (opts.silent) return ups;
  if (!opts.noExpPacket) sendExpUp(s);
  if (ups > 0) afterLevelUp(s);
  return ups;
}

/**
 * 升级后的推送（属性、虚弱、技能、可接任务）。GM 改等级后也可调用。
 * @param {Session} s
 */
function afterLevelUp(s) {
  require('charstats').send(s);
  if (!P.inDungeon(s)) require('fatigue').sendStamina(s);
  require('skills').sendSkillList(s);
  require('quests').sendQuestList(s);
}

/**
 * 按当前经验修正等级（C# 选角时 NormalizeLevel：经验够升级但等级没变时补升级并补 SP）。不发包。
 * @param {Character} ch
 * @returns {number} 补升的级数
 */
function normalize(ch) {
  const maxLv = pvf.jobs.maxLevel();
  let curLv = Math.max(1, Math.min(maxLv, Number(ch.level) || 1));
  if (Number(ch.level) !== curLv) ch.level = curLv;
  const floorExp = Number(pvf.jobs.expForLevel(curLv));
  if (Number(ch.exp) < floorExp) {
    ch.exp = floorExp;
    return 0;
  }
  const lv = pvf.jobs.normalizeLevel(curLv, Number(ch.exp));
  if (lv <= curLv) return 0;
  const ups = lv - curLv;
  const before = pvf.jobs.expForLevel(curLv);
  let sp = spGainForExpDelta(before, Number(ch.exp));
  if (sp <= 0) {
    for (let l = curLv + 1; l <= lv; l++) sp += spForLevel(l);
  }
  ch.level = lv;
  ch.sp = Number(ch.sp) + sp;
  return ups;
}

module.exports = { EXP_SP_STEPS, spForLevel, spAtExp, spGainForExpDelta, sendExpUp, addExp, afterLevelUp, normalize };
