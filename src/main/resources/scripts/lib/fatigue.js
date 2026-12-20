// @kind library
// @name fatigue
// @title 疲劳与虚弱
// @category 公共库
// @desc 疲劳 0:36、每日 06:00 重置（server.gameDay 与 ch.fatigueResetDay）、虚弱 0:33、选角按时间恢复（pvf.rules.staminaRecover）、城镇定时 +10%（0:4）、金币解除虚弱。虚弱包只在城镇下发（问题 #1）。

'use strict';

const P = require('proto');

/** 城镇虚弱恢复周期（C# EnsureWeaknessTimer 30 秒 +10%）。 */
const TICK_MS = 30000;
const TICK_GAIN = 10;

/**
 * 疲劳上限（ch.fatigueMax，缺省 pvf.rules.maxFatigue = 156）。
 * @param {Character} ch
 * @returns {number}
 */
function maxOf(ch) {
  return ch.fatigueMax > 0 ? ch.fatigueMax : pvf.rules.maxFatigue;
}

/**
 * 发送疲劳（cls=0 id=36，C# SendFatigueSync）：u16 已用 + u16 上限 + u16 0（累计/网吧） + u16 疲劳 buff。
 * @param {Session} s
 */
function sendFatigue(s) {
  const ch = s.ch;
  if (!ch) return;
  const max = maxOf(ch);
  s.notify(P.S2C.FATIGUE, writer().u16(Math.min(max, Math.max(0, ch.fatigueUsed))).u16(max).u16(0).u16(ch.fatigueBuff || 0));
}

/**
 * 每日 06:00（北京时间）疲劳重置：ch.fatigueResetDay 不等于今天的游戏日时清零已用疲劳。
 * 可通过 RemoteSession.post('fatigue', 'dailyReset', true) 在对方线程执行（server.minute 事件）。
 * @param {Session} s
 * @param {boolean} [push=false] 重置后是否推送 0:36
 * @returns {boolean} 是否发生了重置
 */
function dailyReset(s, push) {
  const ch = s && s.ch;
  if (!ch) return false;
  const today = server.gameDay();
  if (ch.fatigueResetDay === today) return false;
  ch.fatigueUsed = 0;
  ch.fatigueResetDay = today;
  if (push) sendFatigue(s);
  return true;
}

/**
 * 消耗疲劳（副本切房间等）。
 * @param {Session} s
 * @param {number} n
 * @returns {boolean} 不足时返回 false 且不扣
 */
function consume(s, n) {
  const ch = s.ch;
  const max = maxOf(ch);
  if (ch.fatigueUsed + n > max) return false;
  ch.fatigueUsed = ch.fatigueUsed + n;
  sendFatigue(s);
  return true;
}

/**
 * 发送虚弱（cls=0 id=33，u8 0..100）。在副本中不下发（问题 #1：副本里不显示解除虚弱图标，C# 只在城镇同步）。
 * @param {Session} s
 * @param {boolean} [force=false] 强制下发（忽略副本判断）
 */
function sendStamina(s, force) {
  if (!s.ch) return;
  if (!force && P.inDungeon(s)) return;
  s.notify(P.S2C.STAMINA, writer().u8(Math.max(0, Math.min(100, s.ch.stamina))));
}

/**
 * 按离线时间恢复虚弱（C# 选角时 StaminaAndFatigue.RecoverStamina，规则见 pvf.rules.staminaRecover）。不发包。
 * @param {Character} ch
 * @returns {number} 恢复后的虚弱值
 */
function recoverByTime(ch) {
  const now = server.unix;
  const r = pvf.rules.staminaRecover(ch.stamina, ch.staminaUpdatedAt || 0, now);
  if (r.stamina !== ch.stamina) ch.stamina = r.stamina;
  if (r.ts !== ch.staminaUpdatedAt) ch.staminaUpdatedAt = r.ts;
  return ch.stamina;
}

/**
 * 设置虚弱值（副本放弃惩罚等），并在城镇中下发 0:33。
 * @param {Session} s
 * @param {number} value 0..100
 */
function setStamina(s, value) {
  s.ch.stamina = Math.max(0, Math.min(100, value));
  s.ch.staminaUpdatedAt = server.unix;
  sendStamina(s);
}

/**
 * 启动城镇虚弱恢复定时器（C# EnsureWeaknessTimer）：每 30 秒、不在副本且虚弱 < 100 时 +10%，推送 cls=0 id=4（u8 新值）。
 * 断线时定时器自动清理；重复调用会替换旧定时器。
 * @param {Session} s
 */
function startTownTicker(s) {
  if (s.data.staminaTimer) s.clearTimer(s.data.staminaTimer);
  s.data.staminaTimer = s.setInterval(() => {
    const ch = s.ch;
    if (!ch || P.inDungeon(s) || ch.stamina >= 100) return;
    const next = Math.min(100, ch.stamina + TICK_GAIN);
    ch.stamina = next;
    ch.staminaUpdatedAt = server.unix;
    s.notify(P.S2C.STAMINA_TICK, writer().u8(next));
  }, TICK_MS);
}

/**
 * 停止城镇虚弱恢复定时器（返回选角时）。
 * @param {Session} s
 */
function stopTownTicker(s) {
  if (s.data.staminaTimer) s.clearTimer(s.data.staminaTimer);
  s.data.staminaTimer = 0;
}

/**
 * 金币解除虚弱（C# HandleRecoverStamina，费用 pvf.towns.staminaRecoveryCost）。
 * @param {Session} s
 * @returns {{ok:boolean, error?:number, cost?:number, gold?:number}} error 1 已满/未选角，2 金币不足
 */
function recoverWithGold(s) {
  const ch = s.ch;
  if (!ch || ch.stamina >= 100) return { ok: false, error: 1 };
  const cost = pvf.towns.staminaRecoveryCost(ch.level, ch.stamina);
  if (ch.gold < cost) return { ok: false, error: 2 };
  ch.gold = ch.gold - cost;
  ch.stamina = 100;
  ch.staminaUpdatedAt = server.unix;
  return { ok: true, cost, gold: ch.gold };
}

module.exports = {
  TICK_MS, TICK_GAIN, maxOf, sendFatigue, dailyReset, consume, sendStamina, recoverByTime, setStamina,
  startTownTicker, stopTownTicker, recoverWithGold,
};
