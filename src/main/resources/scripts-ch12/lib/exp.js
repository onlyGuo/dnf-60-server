// @kind library
// @name exp
// @title 经验与升级
// @category 公共库
// @desc 经验增加、连续升级（pvf.jobs.normalizeLevel）、SP 增长（pvf.rules.spGainForExpDelta）、0:37 经验包（C# SendExpUp）及升级后的属性/虚弱/技能/任务刷新。

'use strict';

const P = require('proto');

/**
 * 发送 0:37 经验同步（C# SendExpUp）：u8 等级 + u32 总经验 + u32 0 + u32 0 + u16 SP + u32 决斗胜点 + u32 0。
 * @param {Session} s
 */
function sendExpUp(s) {
  const ch = s.ch;
  if (!ch) return;
  // 2011 CN A12 0:37 (0x00445080): u8 lv + 3*u32 + 4*u16 (sp+3x0) + u32 winPt + u32 fatigueBonus + u8 0 = 30 bytes
  s.notify(P.S2C.EXP_UP, writer().u8(ch.level).u32(ch.exp).u32(0).u32(0)
    .u16(Math.max(0, Math.min(65535, ch.sp))).u16(0).u16(0).u16(0)
    .u32(ch.winPoint || 0).u32(0).u8(0));
}

/**
 * 增加经验。满级封顶（pvf.jobs.cappedExpGain），按经验连续升级，SP 按 sp_table 平滑曲线增长。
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
  const spGain = pvf.rules.spGainForExpDelta(oldExp, newExp);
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
  let sp = pvf.rules.spGainForExpDelta(before, Number(ch.exp));
  if (sp <= 0) sp = ups * 55;
  ch.level = lv;
  ch.sp = Number(ch.sp) + sp;
  return ups;
}

module.exports = { sendExpUp, addExp, afterLevelUp, normalize };

