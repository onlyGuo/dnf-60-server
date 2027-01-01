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

/** A12 0:34 PLAY_RESULT（DNF.exe sub_43B450，7 字节：u8 rankByte + u32 elapsedMs + u8 timeBonus + u8 rawScore）。 */
const N_PLAY_RESULT = 34;

/** 评分码映射（scripts-ch12 内部 30..105 ⇄ etc/ranksysteminfo.etc 0..99）。 */
const RANK_CODES = [105, 95, 85, 70, 55, 45, 40, 35];
const DEFAULT_RANK_GRADES = [99, 97, 95, 81, 76, 71, 66, 61];
// `[rank grade]` 里的数字是发给客户端的档位输出码（99=SSS、97=SS、95=S...），
// 不是原始分门槛。PVF 注释给出的实际门槛是：96+ SSS、91-95 SS、86-90 S、
// 81-85 A、76-80 B、71-75 C、66-70 D、61-65 E、60 以下 F。
// 若直接用输出码作门槛，前三个档位的输出码 99/97/95 高于真正门槛 96/91/86，
// 会导致 86-94 分被误判成 A、96 分被误判成 S 等。
const RANK_MIN_SCORES = [96, 91, 86, 81, 76, 71, 66, 61];
const CODE_TO_A12_GRADE = { 105: 99, 95: 97, 85: 95, 70: 81, 55: 76, 45: 71, 40: 66, 35: 61, 30: 0 };

let _rankCfgCache = null;

/**
 * 解析并缓存 etc/ranksysteminfo.etc（对齐 A12 proto/play_result.h BuildPlayResult）。
 * @returns {{grades:number[], averages:Object, bonuses:Array<{threshold:number, bonus:number}>}}
 */
function loadRankConfig() {
  if (_rankCfgCache) return _rankCfgCache;
  const grades = [];
  const averages = {};
  const bonuses = [];
  try {
    const text = String(pvf.text('etc/ranksysteminfo.etc') || '');
    let section = '';
    for (const orig of text.split(/\r?\n/)) {
      const idx = orig.indexOf('//');
      const line = (idx >= 0 ? orig.slice(0, idx) : orig).trim();
      if (!line) continue;
      if (line.charAt(0) === '[') {
        section = line.toLowerCase();
        continue;
      }
      const parts = line.split(/\s+/);
      if (section === '[rank grade]') {
        for (const p of parts) {
          const g = parseInt(p, 10);
          if (isFinite(g) && g >= 0 && g <= 255) grades.push(g);
        }
      } else if (section === '[dungeon clear time average]') {
        if (parts.length >= 7) {
          const id = parseInt(parts[0], 10);
          const party = parseInt(parts[1], 10);
          if (party === 1 && isFinite(id)) {
            averages[id] = [
              parseInt(parts[2], 10) || 0,
              parseInt(parts[3], 10) || 0,
              parseInt(parts[4], 10) || 0,
              parseInt(parts[5], 10) || 0,
              parseInt(parts[6], 10) || 0,
            ];
          }
        }
      } else if (section === '[dungeon clear time reduction bonus]') {
        if (parts.length >= 2) {
          const threshold = parseInt(parts[0], 10);
          const bonus = parseInt(parts[1], 10);
          if (isFinite(threshold) && isFinite(bonus) && bonus >= 0 && bonus <= 255) {
            bonuses.push({ threshold, bonus });
          }
        }
      }
    }
  } catch (e) {
    log.warn('读取 etc/ranksysteminfo.etc 失败，使用默认评分表:', String(e));
  }
  _rankCfgCache = {
    grades: grades.length >= 5 ? grades : DEFAULT_RANK_GRADES.slice(),
    averages,
    bonuses,
  };
  return _rankCfgCache;
}

/**
 * 按 A12 BuildPlayResult（etc/ranksysteminfo.etc）将 0..100 原始评分与耗时换算为 0:34 载荷字段与内部评分码。
 * @param {number} dungeonId
 * @param {number} difficulty
 * @param {number} rawScore 0..100
 * @param {number} elapsedMs
 * @returns {{rawScore:number, timeBonus:number, rankByte:number, rankCode:number, rankBonusIndex:number}}
 */
function buildA12PlayResult(dungeonId, difficulty, rawScore, elapsedMs) {
  const cfg = loadRankConfig();
  const s = Math.max(0, Math.min(100, rawScore | 0));
  const diff = Math.max(0, Math.min(4, difficulty | 0));
  const avgRow = cfg.averages[dungeonId];
  const avg = avgRow ? (avgRow[diff] || 0) : 0;
  let timeBonus = 0;
  if (avg > 0 && elapsedMs > 0) {
    const saved = avg - elapsedMs;
    for (const b of cfg.bonuses) {
      if (b.threshold <= saved) timeBonus = b.bonus;
    }
  }
  const total = s + timeBonus;
  let rankByte = 0;
  let rankCode = 30;
  let rankBonusIndex = -1;
  for (let i = 0; i < cfg.grades.length; i++) {
    const minScore = i < RANK_MIN_SCORES.length ? RANK_MIN_SCORES[i] : cfg.grades[i];
    if (minScore <= total) {
      rankByte = cfg.grades[i];
      rankCode = i < RANK_CODES.length ? RANK_CODES[i] : 30;
      if (i < 5) rankBonusIndex = 4 - i;
      break;
    }
  }
  return { rawScore: s, timeBonus, rankByte, rankCode, rankBonusIndex };
}

function bytesHexPrefix(raw, maxLen) {
  if (!raw || !raw.length) return '';
  const n = Math.min(raw.length, maxLen || 32);
  let out = '';
  for (let i = 0; i < n; i++) out += ((raw[i] & 0xFF) < 16 ? '0' : '') + (raw[i] & 0xFF).toString(16);
  return out;
}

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
 * 49 SET_PLAY_RESULT（A12 DNF.exe sub_444E20 → handlers/settlement.cpp）：
 * body[0] 为客户端 0..100 实时评分（u8），其余字段为连击/伤害等统计。
 * 兼容旧版：若 body[0] > 100 且长度 ≥ 22，回退为不采信 A12 字节而使用副本累计分。
 * 回 1:49 {1}；Boss 已死且尚未结算时发 0:34 + 0:35。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function playResult(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (d && pkt && !d.cards && !d.clearSent) {
    const raw = typeof pkt.raw === 'function' ? pkt.raw() : [];
    const len = raw ? raw.length : pkt.length();
    d.lastResultLen = len;
    d.lastResultHex = bytesHexPrefix(raw, 32);
    if (len >= 1) {
      const b0 = raw[0] & 0xFF;
      if (b0 <= 100) {
        d.lastA12Score = b0;
        d.lastScore = b0;
        d.lastGrade = 0xFF;
      } else {
        d.lastA12Score = null;
        log.warn('SET_PLAY_RESULT 首字节异常 b0=' + b0 + ' len=' + len + ' hex=' + d.lastResultHex);
      }
    }
  }
  s.reply(P.C2S.SET_PLAY_RESULT, writer().u8(1));
  if (d && dungeon.active(s) && d.bossKilled && !d.cards && !d.clearSent && !d.returning && !d.tutorial) sendClear(s);
}

/**
 * 0:34 PLAY_RESULT + 0:35 通关结算（A12 DNF.exe sub_43B450 / sub_43B5D0）。
 * 0:34（7 字节）：u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore（由 etc/ranksysteminfo.etc 计算）。
 * 0:35：u32 baseExp + u32 rankExp + u32 partyExp + u32 avatarExp + u8 eventType + 9×u32
 * + 免费卡预发放 + 4×freeCard + u32 goldCardCost + 4×goldCard + 4×pcroomCard + u32 clearMs + u8 0。
 * 随后：经验 0:37、免费卡金币、通关记录与难度解锁（0:5）、任务通关条件（1:35）与 [clear reward item]（0:14）。
 * @param {Session} s
 */
function sendClear(s) {
  const ch = s.ch;
  const dungeon = require('dungeon');
  const inv = require('inventory');
  const d = dungeon.state(s);
  if (!ch || !d || !dungeon.active(s) || !d.bossKilled || d.clearSent || d.cards || d.returning || d.tutorial) return;
  const basisLv = Math.max(1, d.basisLevel || 1);
  const clearMs = Math.max(5000, server.now - (d.startMs || server.now));
  let score;
  let rank;
  let a12Pr;
  if (d.lastA12Score !== undefined && d.lastA12Score !== null) {
    a12Pr = buildA12PlayResult(d.dungeonId, d.difficulty, d.lastA12Score, clearMs);
    score = a12Pr.rawScore;
    rank = a12Pr.rankCode;
  } else {
    score = d.lastScore > 0 ? d.lastScore : (d.inst ? Math.max(0, d.inst.totalScore) : 0);
    rank = normalizeRank(d.lastGrade, score);
    const fbByte = CODE_TO_A12_GRADE[rank] !== undefined ? CODE_TO_A12_GRADE[rank] : 0;
    a12Pr = { rawScore: fbByte, timeBonus: 0, rankByte: fbByte, rankCode: rank, rankBonusIndex: -1 };
  }
  const cexp = pvf.dungeons.clearExp(basisLv, d.difficulty, d.expMult || 1, rank);
  const baseExp = Number(cexp.base), rankExp = Number(cexp.rank);
  const freeRoll = require('drops').rollClearCardA12(basisLv, d.difficulty, false, s);
  const gold = require('drops').rollClearCardA12(basisLv, d.difficulty, true, s);
  const cost = Number(pvf.monsters.goldCardCost(basisLv));
  d.cards = {
    free: { itemId: freeRoll.itemId, count: freeRoll.count, durability: freeRoll.durability },
    gold: { itemId: gold.itemId, count: gold.count, durability: gold.durability },
    cost, goldBought: false, freeIdx: 0xFF, goldIdx: 0xFF, rank,
  };
  d.clearSent = true;

  // 免费卡预先放进背包（C#）
  const free = d.cards.free;
  let freeSlot = 0, freeTotal = free.count, freeDur = 0;
  const freeEquip = free.itemId > 0 && inv.isEquipment(free.itemId);
  if (free.itemId === 0) {
    inv.addGold(s, Math.max(0, free.count));
  } else {
    const row = inv.addItem(s, free.itemId, freeEquip ? 1 : Math.max(1, free.count),
      freeEquip ? { seal: inv.initialSeal(free.itemId) } : undefined);
    if (row) {
      freeSlot = row.slot;
      freeTotal = freeEquip ? 0 : row.count;
      freeDur = freeEquip ? row.durability : 0;
    } else {
      // No slot was written. Keep bonus gold, but never send a phantom item
      // in 0:35 or show it on the party table.
      log.warn('免费翻牌未入包', free.itemId);
      free.itemId = free.count = free.durability = 0;
    }
  }
  require('exp').addExp(s, baseExp + rankExp);
  require('quests').sendQuestList(s);

  // 0:34 PLAY_RESULT (DNF.exe sub_43B450, 2011 CN A12): u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore
  const elapsedU32 = Math.max(0, Math.min(0xFFFFFFFF, Math.floor(clearMs)));
  s.notify(N_PLAY_RESULT, writer().u8(a12Pr.rankByte).u32(elapsedU32).u8(a12Pr.timeBonus).u8(a12Pr.rawScore));

  // 0:35 CLEAR_REWARD (DNF.exe sub_43B5D0, 2011 CN A12):
  //   无前导 u8（sub_36C464A 是 isInDungeon 判断，不读包；cls=0 分发器也不剥字节）！
  //   u32 baseExp(v49) + u32 rankExp(v48) + u32 partyExp(v59=0) + u32 avatarExp(v58=0) + u8 eventType(v69=0)
  //   + 9×u32 (v62, v61, v57, v47, v60, v56, v55, v54, v50)
  //   + u8 itemCount + N×(u16 slot, u32 itemId, u32 count, u16 dur, u8 amplifyType, u16 amplifyValue)
  //   （无封装字节：sub_43B5D0 调 sub_629790 时硬编码 a8=1，按 PVF [sealing]/[sealing trade] 自动置封装；实际封装位由 0:13/0:14 同步）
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
  if (d.cardTableKey) {
    queuePartyReward(s, d, w, freeBonusGold, elapsedU32);
  } else {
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
    w.u32(elapsedU32).u8(0);
    s.notify(dungeon.N.CLEAR_REWARD, w);
  }
  log.info('通关结算 副本', d.dungeonId, '难度', d.difficulty, '评分', rank, '分数', score,
    'a12(' + a12Pr.rankByte + '+' + a12Pr.timeBonus + ')',
    'len=' + (d.lastResultLen || 0), 'hex=' + (d.lastResultHex || ''),
    '经验', baseExp, '+', rankExp, '免费卡', free.itemId, 'x', free.count, '黄金卡', gold.itemId, '费用', cost);

  // 共享翻牌会在各队员的 0:35 实际送达后分别打开商店。
  if (!d.cardTableKey) require('shop').openSecret(s, d);
  // 通关记录 + 难度解锁（持久化到 character_dungeons）
  const rec = dungeon.recordClear(ch, d.dungeonId, d.difficulty, rank, clearMs);
  require('fatigue').apClear(s,d,rank);
  if (rec.unlocked) {
    require('quests').sendDungeonList(s);
    log.info('解锁难度', d.dungeonId, rec.maxDifficulty);
  }
  // 任务：通关条件（C# 回 1:35 {1, 任务, u32 0}）与 [clear reward item]
  const quests = require('quests');
  for (const qid of quests.clearDungeon(s, d.dungeonId, d.difficulty, d.inst)) {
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
  const d = require('dungeon').state(s);
  if (d && d.cardTableKey && d.cards && (d.cards.presented || d.cards.pending35)) d.cards.scrolled = true;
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
  const run = dungeon.state(s);
  if (run && run.cardTableKey) return partyRights(s, run.cardTableKey);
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
  const run = dungeon.state(s);
  dungeon.setNamedTimer(s, 'eplpWait', () => {
    if (!run || run !== dungeon.state(s) || run.returning) return;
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
  if (d.cardTableKey) return choosePartyCard(s, d.cardTableKey, type, idx, false);
  if (idx > 3) idx = 0;
  const c = d.cards;
  const bonus = goldBonusGold(d);
  if (type === 0) {
    if (c.freeIdx === 0xFF) c.freeIdx = idx;
  } else if (type === 1) {
    if (!c.goldBought && c.gold && inv.gold(s) >= c.cost) {
      // Ordinary cards contain a single piece of equipment. No fee or AP
      // until that piece has actually been stored.
      const equip = c.gold.itemId > 0 && inv.isEquipment(c.gold.itemId);
      if (equip && !inv.addItem(s, c.gold.itemId, 1, { seal: inv.initialSeal(c.gold.itemId) })) {
        sendCardState(s, bonus);
        return;
      }
      inv.addGold(s, -c.cost);
      inv.addGold(s, bonus);
      if (c.gold.itemId === 0) inv.addGold(s, Math.max(0, c.gold.count));
      else if (!equip) inv.addItem(s, c.gold.itemId, Math.max(1, c.gold.count));
      c.goldBought = true;
      require('fatigue').apEvent(s,c.gold.itemId > 0 && inv.isEquipment(c.gold.itemId) ? [8,21] : 8);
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

// One ephemeral table per run. Only a session's own lane can touch its inventory.
// 0:35 commits the free reward exactly as in solo. 1:74 only reveals its owner.
const CARD_READY_WAIT_MS = 900;
function cardKey(d) { return 'party.cards.' + d.partyId + '.' + d.partyRunKey; }
function openCardTable(s, d) {
  const p = require('party').of(s);
  if (!p || p.id !== d.partyId || !d.partyRunKey || !p.members[d.hostSlot] ||
    p.members[d.hostSlot].sid !== s.id || p.members[d.hostSlot].cid !== s.ch.id) return null;
  const key = cardKey(d);
  const seats = p.members.map(m => m && (m.sid === s.id || d.followers.includes(m.sid))
    ? { sid: m.sid, cid: m.cid } : null);
  const table = { seats, free: [255, 255, 255, 255], paid: [255, 255, 255, 255], rev: 0, deadline: 0 };
  if (!server.sharedCompareAndSet(key, null, table)) return null;
  server.setTimeout(() => server.sharedSet(key), 180000);
  d.cardTableKey = key;
  return table;
}
function tableFor(s, key) {
  const dungeon = require('dungeon'), d = dungeon.state(s);
  if (!key || !s.ch || !d || d.cardTableKey !== key || cardKey(d) !== key ||
    !d.bossKilled || d.returning || !dungeon.active(s)) return null;
  const table = server.sharedGet(key, null);
  if (!table) return null;
  const seat = table.seats.findIndex(m => m && m.sid === s.id && m.cid === s.ch.id);
  if (seat < 0) return null;
  return { d, table, seat, c: d.cards };
}
function writePrize(w, prize) {
  if (!prize) w.u8(0);
  else if (prize.itemId > 0) w.u8(2).u32(0).u32(prize.bonus).u32(prize.itemId).u32(prize.count);
  else w.u8(1).u32(0).u32(prize.bonus);
}
function postCards(s, table, key, fn) {
  for (const m of table.seats) {
    if (m && m.free && m.sid !== s.id) server.post(m.sid, 'settlement', fn, key);
  }
}
// Preserve personal EXP/quest/AP and free inventory writes immediately on 49.
// Only the wire presentation waits briefly for the other players' personal rolls.
function queuePartyReward(s, d, w, bonus, elapsed) {
  const key = d.cardTableKey, c = d.cards;
  c.pending35 = { prefix: Array.from(w.toBytes(), x => x & 255), elapsed };
  for (let attempt = 0; attempt < 16; ++attempt) {
    const state = tableFor(s, key);
    if (!state) break;
    const { table, seat } = state;
    const next = JSON.parse(JSON.stringify(table));
    const m = next.seats[seat];
    m.free = { itemId: c.free.itemId, count: c.free.count, bonus };
    m.right = s.ch.fatigueUsed >= require('fatigue').maxOf(s.ch) ? 0 : 1;
    if (!server.sharedCompareAndSet(key, table, next)) continue;
    if (next.seats.every(x => !x || x.free)) {
      postCards(s, next, key, 'deliverCards');
      deliverCards(s, key);
    } else {
      s.setTimeout(() => deliverCards(s, key), CARD_READY_WAIT_MS);
    }
    return;
  }
  log.warn('组队翻牌未登记，保留个人通关奖励', d.dungeonId);
}
function deliverCards(s, key) {
  const state = tableFor(s, key);
  if (!state) return;
  const { d, table, c, seat } = state;
  if (!c || !c.pending35 || !table.seats[seat].free) return;
  const w = writer();
  for (const b of c.pending35.prefix) w.u8(b);
  for (const m of table.seats) writePrize(w, m && m.free);
  w.u32(c.cost);
  for (let i = 0; i < 8; ++i) w.u8(0);
  w.u32(c.pending35.elapsed).u8(0);
  c.pending35 = null;
  c.presented = true;
  s.notify(require('dungeon').N.CLEAR_REWARD, w);
  const shop = require('shop');
  if (typeof shop.openSecret === 'function') shop.openSecret(s, d);
  if (c.earlyRights) partyRights(s, key);
}
function refreshCards(s, key, force) {
  const state = tableFor(s, key);
  if (!state) return;
  const { table, c } = state;
  if (!c || !c.started || (!force && table.rev <= (c.seen || 0))) return;
  const w = writer().u8(1);
  for (let i = 0; i < 4; ++i) {
    const paid = table.paid[i];
    w.u8(table.free[i]).u8(paid);
    writePrize(w, paid === 255 ? null : table.seats[paid].prize);
    w.u8(0); // local A12 extraFlag
  }
  c.seen = table.rev;
  s.reply(P.C2S.SELECT_CARD, w);
}
function finishCards(s, d) {
  if (d.cards.closed) return;
  d.cards.closed = true;
  require('dungeon').clearNamedTimer(s, 'card');
  startEplpWait(s, d.dungeonId);
}
function expireCards(s, key) {
  const state = tableFor(s, key);
  if (!state || !state.c || !state.c.started || state.c.closed) return;
  const left = state.table.deadline - server.now;
  if (left > 0) {
    require('dungeon').setNamedTimer(s, 'card', () => expireCards(s, key), left);
    return;
  }
  if (state.c.freeIdx === 255) choosePartyCard(s, key, 0, 0, true);
  finishCards(s, state.d);
}
function partyRights(s, key) {
  for (let attempt = 0; attempt < 16; ++attempt) {
    const state = tableFor(s, key);
    if (!state || !state.c || !state.c.scrolled) return;
    if (!state.c.presented) { state.c.earlyRights = true; return; }
    const { table, c } = state;
    if (c.closed) return;
    if (!table.deadline) {
      const next = Object.assign({}, table, { deadline: server.now + CARD_TIMEOUT_MS });
      if (!server.sharedCompareAndSet(key, table, next)) continue;
      table.deadline = next.deadline;
    }
    const w = writer().u8(1);
    for (const m of table.seats) w.u16(m && m.free ? m.right : 0xFFFF);
    s.reply(P.C2S.CARD_SELECT_RIGHT_STATE, w);
    if (!c.started) {
      c.started = true;
      expireCards(s, key);
    }
    refreshCards(s, key, false);
    return;
  }
}
// Apply only local synchronous changes before CAS. No packet, AP or mail is
// emitted until the ownership claim succeeds. Roll back on full bag/CAS loss.
function buyAndClaim(s, key, table, next, d) {
  const inv = require('inventory'), c = d.cards, prize = c.gold;
  if (c.goldBought || !prize || !Number.isSafeInteger(c.cost) || c.cost < 0 ||
    inv.gold(s) < c.cost || !Number.isSafeInteger(prize.count) || prize.count < 1 ||
    !Number.isSafeInteger(prize.itemId) || prize.itemId < 0) return false;
  const bonus = goldBonusGold(d) + (prize.itemId === 0 ? prize.count : 0);
  if (inv.gold(s) - c.cost + bonus > inv.LIMIT.GOLD) return false;
  const snap = inv.snapshot(s);
  let committed = false;
  try {
    if (prize.itemId > 0) {
      const equip = inv.isEquipment(prize.itemId);
      const item = { itemId: prize.itemId, count: equip ? 1 : prize.count };
      if (equip && typeof inv.initialSeal === 'function') item.seal = inv.initialSeal(prize.itemId);
      const stored = inv.storeItem(s, item);
      if (stored.left || !stored.rows.length) return false;
    }
    if (!inv.addGold(s, -c.cost) || !inv.addGold(s, bonus) || server.now >= table.deadline) return false;
    committed = server.sharedCompareAndSet(key, table, next);
    return committed ? true : null;
  } finally {
    if (!committed) snap.restore();
  }
}
function choosePartyCard(s, key, type, idx, auto) {
  for (let attempt = 0; attempt < 16; ++attempt) {
    const state = tableFor(s, key);
    if (!state || !state.c || !state.c.started) return;
    const { table, c, d, seat } = state;
    if (c.closed || (type !== 0 && type !== 1) || !Number.isInteger(idx) || idx < 0 || idx > 3) break;
    if (!auto && server.now >= table.deadline) { expireCards(s, key); return; }
    const owners = type ? table.paid : table.free;
    if (auto) idx = owners.indexOf(255);
    if (idx < 0 || owners[idx] !== 255 || owners.includes(seat)) break;
    const next = JSON.parse(JSON.stringify(table));
    (type ? next.paid : next.free)[idx] = seat;
    next.rev++;
    if (type) {
      if (!c.gold || auto) break;
      next.seats[seat].prize = { itemId: c.gold.itemId, count: c.gold.count, bonus: goldBonusGold(d) };
      const result = buyAndClaim(s, key, table, next, d);
      if (result === null) continue;
      if (!result) break;
      c.goldBought = true;
      c.goldIdx = idx;
    } else {
      if (!server.sharedCompareAndSet(key, table, next)) continue;
      c.freeIdx = idx;
    }
    if (c.freeIdx !== 255 && c.goldIdx !== 255) finishCards(s, d);
    postCards(s, next, key, 'refreshCards');
    if (type) {
      const inv = require('inventory');
      const fatigue = require('fatigue');
      if (typeof fatigue.apEvent === 'function') fatigue.apEvent(s, c.gold.itemId > 0 && inv.isEquipment(c.gold.itemId) ? [8, 21] : 8);
      inv.sendFull(s);
    }
    break;
  }
  refreshCards(s, key, true);
}

module.exports = {
  openCardTable, deliverCards, refreshCards,
  N_PLAY_RESULT, CARD_TIMEOUT_MS, EPLP_WAIT_MS, loadRankConfig, buildA12PlayResult, normalizeRank, playResult, sendClear, clearRewardItems, scoreScroll, goldBonusGold,
  cardRightState, startEplpWait, sendCardState, selectCard,
};
