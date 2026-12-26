// @kind library
// @name settlement
// @title 副本结算与翻牌
// @category 副本
// @desc 49 评分上报（C# HandleClearRankReport / NormalizeClearRankCode）→ 0:35 通关结算（C# SendClearDungeon：通关经验、免费卡预先入包、每张卡 2 条记录、黄金卡费用、耗时）、通关进度/难度解锁/通关次数/最佳评分持久化（s.ch.dungeons）、任务通关条件与 [clear reward item]；72 评分滚动结束、73 翻牌阶段（3950ms 自动翻牌 + 60s 自动回城）、74 翻牌（1:74 每张卡 2 条记录）。

'use strict';

const P = require('proto');

/** 翻牌自动翻开（C# TimerCardSelect 3950ms）与通关后自动回城（TimerEPLPCommandWait 60s）。 */
const CARD_TIMEOUT_MS = 3950;
const EPLP_WAIT_MS = 60000;

/**
 * 评分码规范化（C# NormalizeClearRankCode，客户端 0xAA41AB）：35 E、40 D、45 C、55 B、70 A、85 S、95 SS、105 SSS 原样；
 * 30 或（0 且分数 0）为 F；否则按分数换算。
 * @param {number} rawGrade
 * @param {number} score
 * @returns {number}
 */
function normalizeRank(rawGrade, score) {
  if ([35, 40, 45, 55, 70, 85, 95, 105].indexOf(rawGrade) >= 0) return rawGrade;
  if (rawGrade === 30 || (rawGrade === 0 && score === 0)) return 30;
  if (score >= 8000) return 105;
  if (score >= 6000) return 95;
  if (score >= 4500) return 85;
  if (score >= 3000) return 70;
  if (score >= 2000) return 55;
  if (score >= 1200) return 45;
  if (score >= 600) return 40;
  if (score >= 200) return 35;
  return 30;
}

/**
 * 49 SET_PLAY_RESULT（C# HandleClearRankReport）：载荷 ≥22 字节时读取 u32 队伍分（偏移 12）、u16 评分码（偏移 20，取低字节）、
 * u32 个人分（偏移 24）。回 1:49 {1}；Boss 已死且尚未结算时发 0:35。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function playResult(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (d && pkt.length() >= 22) {
    pkt.seek(12);
    const partyScore = pkt.u32();
    pkt.seek(20);
    const rawGrade = pkt.u16() & 0xFF;
    let playerScore = 0;
    if (pkt.length() >= 28) { pkt.seek(24); playerScore = pkt.u32(); }
    d.lastScore = playerScore > 0 ? playerScore : partyScore;
    d.lastGrade = rawGrade;
  }
  s.reply(P.C2S.SET_PLAY_RESULT, writer().u8(1));
  if (d && dungeon.active(s) && d.bossKilled && !d.cards && !d.tutorial) sendClear(s);
}

/**
 * 0:35 通关结算（C# SendClearDungeon）。载荷：u8 评分码 + u32 分数 + u32 通关经验 + u32 评分加成经验 + u32 0 + u8 评分码 + 7×u32 0
 * + 免费卡预发放（u8 1 + u16 槽位 + u32 物品 + u32 堆叠总数（装备 0）+ u16 耐久（装备）+ u8 0 + u16 0）
 * + 上排免费卡 4 个座位（座位 0：u8 2 + [u32 0, u32 奖励金币] + [u32 物品, u32 数量]；其余 u8 0）+ u32 黄金卡费用
 * + 4×u8 0（VIP）+ 4×u8 0（网吧）+ u32 耗时毫秒。
 * 随后：经验 0:37、免费卡金币、通关记录与难度解锁（0:5）、任务通关条件（1:35）与 [clear reward item]（0:14）。
 * @param {Session} s
 */
function sendClear(s) {
  const ch = s.ch;
  const dungeon = require('dungeon');
  const inv = require('inventory');
  const d = dungeon.state(s);
  const basisLv = Math.max(1, d.basisLevel || 1);
  const score = d.lastScore > 0 ? d.lastScore : (d.inst ? Math.max(0, d.inst.totalScore) : 0);
  const rank = normalizeRank(d.lastGrade, score);
  const cexp = pvf.dungeons.clearExp(basisLv, d.difficulty, d.expMult || 1, rank);
  const baseExp = Number(cexp.base), rankExp = Number(cexp.rank);
  const free = require('drops').rollClearCardA12(basisLv, d.difficulty, false);
  const gold = require('drops').rollClearCardA12(basisLv, d.difficulty, true);
  const cost = Number(pvf.monsters.goldCardCost(basisLv));
  d.cards = {
    free: { itemId: free.itemId, count: free.count, durability: free.durability },
    gold: { itemId: gold.itemId, count: gold.count, durability: gold.durability },
    cost, goldBought: false, freeIdx: 0xFF, goldIdx: 0xFF, rank,
  };
  d.clearSent = true;

  // 免费卡预先放进背包（C#）
  let freeSlot = 41, freeTotal = free.count, freeDur = 0;
  const freeEquip = free.itemId > 0 && inv.isEquipment(free.itemId);
  if (free.itemId === 0) {
    inv.addGold(s, Math.max(0, free.count));
    freeSlot = 0;
  } else {
    const row = inv.addItem(s, free.itemId, freeEquip ? 1 : Math.max(1, free.count));
    if (row) {
      freeSlot = row.slot;
      freeTotal = freeEquip ? 0 : row.count;
      freeDur = freeEquip ? row.durability : 0;
    }
  }
  require('exp').addExp(s, baseExp + rankExp);
  require('quests').sendQuestList(s);
  const clearMs = Math.max(5000, server.now - (d.startMs || server.now));

  // 0:35 CLEAR_REWARD (DNF.exe sub_43B5D0, 2011 CN A12):
  //   无前导 u8（sub_36C464A 是 isInDungeon 判断，不读包；cls=0 分发器也不剥字节）！
  //   u32 baseExp(v49) + u32 rankExp(v48) + u32 partyExp(v59=0) + u32 avatarExp(v58=0) + u8 eventType(v69=0)
  //   + 9×u32 (v62, v61, v57, v47, v60, v56, v55, v54, v50)
  //   + u8 itemCount + N×(u16 slot, u32 itemId, u32 count, u16 dur, u8 upg, u16 sealed)
  //   + 4×freeCard + u32 goldCardCost + 4×goldCard + 4×pcroomCard + u32 clearMs + u8 v66(0)
  const w = writer().u32(baseExp).u32(rankExp).u32(0).u32(0).u8(0);
  for (let i = 0; i < 9; i++) w.u32(0);
  if (free.itemId > 0) {
    w.u8(1).u16(freeSlot).u32(free.itemId).u32(freeEquip ? 0 : freeTotal).u16(freeEquip ? freeDur : 0).u8(0).u16(0);
  } else {
    w.u8(0);
  }
  const freeBonusGold = 80 + 40 * basisLv;
  inv.addGold(s, freeBonusGold);
  for (let i = 0; i < 4; i++) {
    if (i === 0) {
      if (free.itemId > 0) w.u8(2).u32(0).u32(freeBonusGold).u32(free.itemId).u32(free.count);
      else w.u8(1).u32(0).u32(freeBonusGold);
    } else {
      w.u8(0);
    }
  }
  w.u32(cost);
  for (let i = 0; i < 4; i++) w.u8(0);
  for (let i = 0; i < 4; i++) w.u8(0);
  w.u32(clearMs).u8(0);
  s.notify(dungeon.N.CLEAR_REWARD, w);
  log.info('通关结算 评分', rank, '分数', score, '经验', baseExp, '+', rankExp, '免费卡', free.itemId, 'x', free.count, '黄金卡', gold.itemId, '费用', cost);

  // 通关记录 + 难度解锁（持久化到 character_dungeons）
  const rec = dungeon.recordClear(ch, d.dungeonId, d.difficulty, rank, clearMs);
  if (rec.unlocked) {
    require('quests').sendDungeonList(s);
    log.info('解锁难度', d.dungeonId, rec.maxDifficulty);
  }
  // 任务：通关条件（C# 回 1:35 {1, 任务, u32 0}）与 [clear reward item]
  const quests = require('quests');
  for (const qid of quests.clearDungeon(s, d.dungeonId, d.difficulty)) {
    s.reply(P.C2S.SET_QUEST_TRIGGER, writer().u8(1).u16(qid).u32(0));
  }
  const granted = clearRewardItems(s, d);
  if (granted.length) inv.sendDelta(s, granted);
  quests.sendQuestList(s);
}

/**
 * 进行中任务的 [clear reward item]（C# SendClearDungeon 末段；A12：每次运行每个任务只发一次）。
 * @param {Session} s
 * @param {Object} d 运行状态
 * @returns {ItemRow[]} 放入的行
 */
function clearRewardItems(s, d) {
  const inv = require('inventory');
  const out = [];
  for (const qr of require('quests').activeRows(s.ch)) {
    const q = pvf.quests.get(qr.questId);
    if (!q || !q.clearRewardItems || q.clearRewardItems.length === 0) continue;
    if (d.rewardedClearQuests[qr.questId]) continue;
    d.rewardedClearQuests[qr.questId] = true;
    for (const rule of Array.from(q.clearRewardItems)) {
      if (rule.dungeonId !== -1 && rule.dungeonId !== d.dungeonId) continue;
      if (rule.difficulty !== -1 && rule.difficulty !== d.difficulty) continue;
      if (rule.maxCount > 0 && inv.countOf(s, rule.itemId) >= rule.maxCount) continue;
      if (rule.probPercent >= 100 || util.random(0, 99) < rule.probPercent) {
        for (const row of inv.addItems(s, rule.itemId, Math.max(1, rule.count))) out.push(row);
      }
    }
  }
  return out;
}

/** 72 SCORE_SCROLL_STATE：评分滚动动画结束，回 1:72 {1}（C#）。 */
function scoreScroll(s) {
  s.reply(P.C2S.SCORE_SCROLL_STATE, writer().u8(1));
}

/** 黄金卡附带金币（C#：100 + 50 × 基准等级）。 */
function goldBonusGold(d) {
  return 100 + 50 * Math.max(1, d.basisLevel || 1);
}

/**
 * 73 CARD_SELECT_RIGHT_STATE（C# HandleCardSelectRightState）：回 1:73 {1, u16 1, u16 0xFFFF ×3}（座位 0 可选），
 * 启动 3950ms 定时器：免费卡未翻时随机翻开并发 1:74，然后启动 60s 自动回城。
 * @param {Session} s
 */
function cardRightState(s) {
  const dungeon = require('dungeon');
  s.reply(P.C2S.CARD_SELECT_RIGHT_STATE, writer().u8(1).u16(1).u16(0xFFFF).u16(0xFFFF).u16(0xFFFF));
  dungeon.stopRewardTimers(s);
  const d = dungeon.state(s);
  if (!d) return;
  const captured = d.dungeonId;
  dungeon.setNamedTimer(s, 'card', () => {
    const cur = dungeon.state(s);
    if (!dungeon.active(s) || !cur || !cur.bossKilled || cur.dungeonId !== captured || !cur.cards) return;
    if (cur.cards.freeIdx === 0xFF) {
      cur.cards.freeIdx = util.random(0, 3);
      sendCardState(s, goldBonusGold(cur));
    }
    startEplpWait(s, captured);
  }, CARD_TIMEOUT_MS);
}

/** 60s 自动回城（C# StartEplpWaitTimer）。 */
function startEplpWait(s, captured) {
  const dungeon = require('dungeon');
  dungeon.setNamedTimer(s, 'eplpWait', () => {
    const cur = dungeon.state(s);
    if (!dungeon.active(s) || !cur || !cur.bossKilled || cur.dungeonId !== captured) return;
    dungeon.returnToTown(s, true, 'after-clear-60s');
  }, EPLP_WAIT_MS);
}

/**
 * 1:74 翻牌状态（DNF.exe sub_4188B0, 2011 CN A12）：u8 1 + 4×(u8 免费卡归属 0/0xFF + u8 黄金卡归属 0/0xFF +
 * 选中的黄金卡：u8 2 + [u32 0, u32 金币] + [u32 物品, u32 数量]；否则 u8 0 + u8 extraFlag(0，sub_CE6320))。
 * @param {Session} s
 * @param {number} bonusGold
 */
function sendCardState(s, bonusGold) {
  const d = require('dungeon').state(s);
  const c = d.cards;
  const w = writer().u8(1);
  for (let i = 0; i < 4; i++) {
    w.u8(i === c.freeIdx ? 0 : 0xFF).u8(i === c.goldIdx ? 0 : 0xFF);
    if (i === c.goldIdx && c.gold) {
      if (c.gold.itemId > 0) w.u8(2).u32(0).u32(bonusGold).u32(c.gold.itemId).u32(c.gold.count);
      else w.u8(1).u32(0).u32(bonusGold);
    } else {
      w.u8(0);
    }
    w.u8(0); // A12 sub_4188B0: sub_E7EB20(&v15) -> sub_CE6320(i, v15 != 0)
  }
  s.reply(P.C2S.SELECT_CARD, w);
}

/**
 * 74 SELECT_CARD（C# HandleSelectRewardCard）：请求 u8 类型（0 免费、1 黄金）+ u8 下标 0..3。
 * 免费卡只记录翻开位置（物品已在 0:35 时入包）；黄金卡金币足够时扣费、加奖励金币、物品入包并发 0:13。两张都翻开后停止
 * 自动翻牌并启动 60s 自动回城。
 * @param {Session} s
 * @param {number} type
 * @param {number} idx
 */
function selectCard(s, type, idx) {
  const dungeon = require('dungeon');
  const inv = require('inventory');
  const d = dungeon.state(s);
  if (!d || !d.cards) { s.reply(P.C2S.SELECT_CARD, writer().u8(0).u8(19)); return; }
  if (idx > 3) idx = 0;
  const c = d.cards;
  const bonus = goldBonusGold(d);
  if (type === 0) {
    if (c.freeIdx === 0xFF) c.freeIdx = idx;
  } else if (type === 1) {
    if (!c.goldBought && c.gold && inv.gold(s) >= c.cost) {
      inv.addGold(s, -c.cost);
      inv.addGold(s, bonus);
      if (c.gold.itemId === 0) inv.addGold(s, Math.max(0, c.gold.count));
      else inv.addItem(s, c.gold.itemId, inv.isEquipment(c.gold.itemId) ? 1 : Math.max(1, c.gold.count));
      c.goldBought = true;
      c.goldIdx = idx;
      inv.sendFull(s);
    }
  }
  sendCardState(s, bonus);
  if (c.freeIdx !== 0xFF && c.goldIdx !== 0xFF) {
    dungeon.clearNamedTimer(s, 'card');
    startEplpWait(s, d.dungeonId);
  }
}

module.exports = {
  CARD_TIMEOUT_MS, EPLP_WAIT_MS, normalizeRank, playResult, sendClear, clearRewardItems, scoreScroll, goldBonusGold,
  cardRightState, startEplpWait, sendCardState, selectCard,
};

