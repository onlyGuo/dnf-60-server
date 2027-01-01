// @kind library
// @name altar
// @title 无尽的祭坛
// @category 副本
// @desc 2011 CN A12 无尽的祭坛（11006，towerofbloodyfight4.dgn，[blood dungeon] 1，15 回合 / 3 房间）：
//   - 进图/换房下发 0:225（IDA sub_44FB90，13 字节）触发祭坛 UI；
//   - 1:277 回合准备完成 → 0:229 {u8 回合, u32 倒计时} + 启动波次定时器（200ms）；
//   - 按地图 [blood monster] / [blood phase time] 逐批下发 0:227（疯狂属性）与 0:224（刷怪，15 字节/怪 + u16 interval）；
//   - 1:274 批量血怪死亡 / 1:42 单体死亡推进回合，全部 5 回合清完进入下一房，15 回合通关结算；
//   - 结算：0:222（24 字节）→ 8s 后 0:223（4 席位奖励展示）→ 8s 后发奖（0:14/0:37/0:2）→ 60s 自动回城。

'use strict';

const P = require('proto');

const N_ALTAR_RESULT = 222;    // sub_437450: 6×u32 (time, rounds, bestTime, bestRound, maxRounds, exp)
const N_ALTAR_ITEMS = 223;     // sub_437530: u8 rounds + u8 maxRounds + 4×(u8 count + count×(u32 itemId, u32 addInfo))
const N_ALTAR_SPAWN = 224;     // sub_437670: u16 count + count×15 + u16 interval
const N_ALTAR_START_MAP = 225; // sub_44FB90: u8 x, u8 y, u32 seed, u8 hellDiff, u8 mode, u16 mapId, u8 0, u8 0, u8 0
const N_ALTAR_DUNGEON_INFO = 226; // sub_43EEE0: u16 dungeonId, u8 diff, u8 maze, u8 bx, u8 by, u8 sealX, u8 sealY, u8 flag
const N_ALTAR_CRAZY = 227;     // sub_437860: u32 monsterId + u8 attr
const N_ALTAR_COUNTDOWN = 229; // sub_437980: u8 round + u32 countdownMs

const TICK_MS = 200;
const ATTR_NORMAL = 19;

const _planCache = {};
let _rewardRulesCache = null;

function stripComments(text) {
  return String(text || '').replace(/\/\/[^\r\n]*/g, '');
}

/** 读取地图的 [blood monster] 与 [blood phase time]（对齐 A12 altar_waves.h ReadAltarWavePlan）。 */
function loadWavePlan(mapId, isBoss) {
  const key = mapId + ':' + (isBoss ? 1 : 0);
  if (Object.prototype.hasOwnProperty.call(_planCache, key)) return _planCache[key];
  let plan = null;
  try {
    const md = pvf.dungeons.map(mapId);
    if (!md || !md.path) return null;
    const raw = stripComments(pvf.text(md.path));
    const bm = raw.match(/\[blood monster\]([\s\S]*?)\[\/blood monster\]/i);
    const bp = raw.match(/\[blood phase time\]([\s\S]*?)\[\/blood phase time\]/i);
    if (!bm || !bp) return null;
    const mobs = bm[1].trim().split(/\s+/).filter(Boolean).map(Number);
    const phs = bp[1].trim().split(/\s+/).filter(Boolean).map(Number);
    if (!mobs.length || mobs.length % 10 !== 0 || !phs.length || phs.length % 6 !== 0) return null;
    const phases = [];
    for (let i = 0; i < phs.length; i += 6) {
      const round0 = phs[i] | 0;
      const mIdx = phs[i + 1] | 0;
      const delay = Math.max(1, phs[i + 2] | 0);
      const scaleF = phs[i + 3];
      const parallel = Math.max(1, phs[i + 5] | 0);
      const mBase = mIdx * 10;
      if (mBase < 0 || mBase + 9 >= mobs.length) continue;
      const monsterId = mobs[mBase] | 0;
      const x = Math.max(0, mobs[mBase + 2] | 0) & 0xFFFF;
      const y = Math.max(0, mobs[mBase + 3] | 0) & 0xFFFF;
      const z = Math.max(0, mobs[mBase + 4] | 0) & 0xFFFF;
      const duration = Math.max(0, mobs[mBase + 5] | 0);
      const interval = Math.max(1, mobs[mBase + 6] | 0) & 0xFFFF;
      const base = Math.max(1, mobs[mBase + 7] | 0);
      const increase = Math.max(0, mobs[mBase + 8] | 0);
      const repeats = Math.max(1, mobs[mBase + 9] | 0);
      const scale = Math.max(1, Math.min(65535, Math.round(scaleF * 1000)));
      phases.push({
        monsterId, x, y, z, scale, delay, interval, duration, base, increase, repeats,
        round: round0 + 1, parallel, attr: ATTR_NORMAL,
      });
    }
    if (phases.length > 0) plan = { phases, boss: !!isBoss };
  } catch (e) {
    log.warn('解析祭坛波次失败 mapId=' + mapId, String(e));
  }
  _planCache[key] = plan;
  return plan;
}

/** 读取 etc/bloodclearreward.etc 奖励参数（对齐 A12 altar_rules.h）。 */
function rewardRules() {
  if (_rewardRulesCache) return _rewardRulesCache;
  const out = { goldProb: 50, itemProb: 47, goldWeight: 7.0, expWeights: [], entryWeights: [1.0] };
  try {
    const raw = stripComments(pvf.text('etc/bloodclearreward.etc'));
    const pM = raw.match(/\[reward item prob\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (pM) {
      const nums = pM[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n));
      if (nums.length >= 2) { out.goldProb = nums[0]; out.itemProb = nums[1]; }
    }
    const gM = raw.match(/\[reward gold weight\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (gM) {
      const v = parseFloat(gM[1].trim().split(/\s+/)[0]);
      if (isFinite(v) && v > 0) out.goldWeight = v;
    }
    const eM = raw.match(/\[reward exp weight\]([\s\S]*?)\[\/reward exp weight\]/i);
    if (eM) {
      out.expWeights = eM[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n) && n >= 0);
    }
    const wM = raw.match(/\[reward exp inout count weight\]([\s\S]*?)\[\/reward exp inout count weight\]/i);
    if (wM) {
      const arr = wM[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n) && n > 0);
      if (arr.length) out.entryWeights = arr;
    }
  } catch (e) { /* ignore */ }
  _rewardRulesCache = out;
  return out;
}

/** 构造 0:226 祭坛副本信息包（IDA sub_43EEE0，9 字节）。 */
function dungeonInfoBody(d) {
  return writer()
    .u16(d.dungeonId & 0xFFFF)
    .u8(d.difficulty & 0xFF)
    .u8(0)
    .u8(d.inst.bossX & 0xFF)
    .u8(d.inst.bossY & 0xFF)
    .u8(0xFF)
    .u8(0xFF)
    .u8(0);
}

/** 构造 0:225 祭坛进入房间包（IDA sub_44FB90，mobCount=0，后续由 0:224 刷怪）。 */
function startMapBody(room, seed) {
  return writer()
    .u8(room.x & 0xFF)
    .u8(room.y & 0xFF)
    .u32(seed >>> 0)
    .u8(0) // hellDiff
    .u8(1) // mode = 1 (active)
    .u16(room.mapId & 0xFFFF)
    .u8(0) // mobCount = 0
    .u8(0) // objDropCount = 0
    .u8(0); // hellFlag = 0
}

/** 随机疯狂怪属性（对齐 A12 altar_waves.h）。 */
function rollCrazyAttr() {
  const roll = util.random(0, 99);
  if (roll < 40) return util.random(0, 4);
  if (roll < 70) return util.random(5, 10);
  if (roll < 85) return util.random(11, 14);
  if (roll < 95) return util.random(15, 17);
  return 18;
}

/** 为指定房间加载波次状态（不自动开刷，等客户端发 1:277）。 */
function loadRoom(s, room) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!d || !d.altar || !room) return false;
  dungeon.clearNamedTimer(s, 'altarTick');
  const isBoss = (room.x | 0) === 2;
  const plan = loadWavePlan(room.mapId, isBoss);
  if (!plan || !plan.phases.length) {
    log.warn('祭坛地图缺少波次数据 mapId=' + room.mapId);
    d.altarWave = null;
    return false;
  }
  let nextUid = d.altarNextObjId || 100;
  const crazyRound = util.random(1, isBoss ? 4 : 5);
  let assignedCrazy = false;
  const phases = plan.phases.map(p => {
    const first = nextUid;
    const total = p.base * p.repeats + p.increase * p.repeats * (p.repeats - 1) / 2;
    nextUid += total;
    if (nextUid > 60000) nextUid = 100;
    let attr = ATTR_NORMAL;
    if (p.round === crazyRound && !assignedCrazy) {
      attr = rollCrazyAttr();
      assignedCrazy = true;
    }
    return Object.assign({}, p, { first, attr });
  });
  d.altarNextObjId = nextUid;
  d.altarWave = {
    roomX: room.x | 0,
    roomY: room.y | 0,
    mapId: room.mapId | 0,
    boss: isBoss,
    phases,
    spawned: new Array(phases.length).fill(0),
    due: new Array(phases.length).fill(0),
    live: {},
    liveCount: 0,
    group: 0,
    end: 0,
    round: 0,
    roundStarted: 0,
    nextGroupAt: 0,
    started: false,
    waiting: false,
    complete: false,
  };
  log.info('A12 祭坛加载房间 x=' + room.x + ' mapId=' + room.mapId + ' phases=' + phases.length + ' crazyRound=' + crazyRound);
  return true;
}

function startGroup(st, now) {
  const p = st.phases[st.group];
  st.end = Math.min(st.phases.length, st.group + p.parallel);
  if (st.round !== p.round) {
    st.round = p.round;
    st.roundStarted = now;
  }
  st.waiting = false;
  for (let i = st.group; i < st.end; i++) {
    st.due[i] = now + st.phases[i].delay;
  }
}

function scheduleTick(s) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar || d.clearSent || !d.altarWave || d.altarWave.complete) return;
  dungeon.setNamedTimer(s, 'altarTick', () => tick(s), TICK_MS);
}

/** 推进祭坛刷怪与回合判定。 */
function tick(s) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar || d.clearSent) return;
  const st = d.altarWave;
  if (!st || !st.started || st.complete) return;
  const now = server.now;

  if (!st.waiting) {
    if (st.nextGroupAt > 0) {
      if (now < st.nextGroupAt) { scheduleTick(s); return; }
      const nextStart = st.nextGroupAt;
      st.nextGroupAt = 0;
      st.group = st.end;
      if (st.group < st.phases.length) startGroup(st, nextStart);
    }
    let finished = true;
    let last = st.group;
    let lastAt = 0;
    for (let i = st.group; i < st.end; i++) {
      const p = st.phases[i];
      while (st.spawned[i] < p.repeats && now >= st.due[i]) {
        const n = st.spawned[i];
        const count = p.base + n * p.increase;
        const first = p.first + n * p.base + p.increase * n * (n - 1) / 2;
        const crazy = (n === 0 && p.attr !== ATTR_NORMAL);
        const interval = (i + 1 === st.phases.length) ? (st.boss ? 0xFFFF : 0) : p.interval;

        if (crazy) {
          dungeon.sendToRun(s, N_ALTAR_CRAZY, writer().u32(p.monsterId >>> 0).u8(p.attr & 0xFF));
        }
        const b = writer().u16(count & 0xFFFF);
        const lv = Math.max(1, Math.min(255, d.basisLevel || 60));
        for (let k = 0; k < count; k++) {
          const uid = (first + k) & 0xFFFF;
          b.u8((k === 0 ? (crazy ? p.attr : ATTR_NORMAL) : ATTR_NORMAL) & 0xFF)
            .u16(uid)
            .u16(p.monsterId & 0xFFFF)
            .u8(interval === 0xFFFF ? 3 : 0)
            .u8(lv)
            .u16(p.scale & 0xFFFF)
            .u16(p.x & 0xFFFF)
            .u16(p.y & 0xFFFF)
            .u16(p.z & 0xFFFF);
          st.live[uid] = { monsterId: p.monsterId, isBoss: interval === 0xFFFF };
          st.liveCount++;
        }
        b.u16(interval & 0xFFFF);
        dungeon.sendToRun(s, N_ALTAR_SPAWN, b);
        st.spawned[i]++;
        st.due[i] += p.interval;
      }
      if (st.spawned[i] < p.repeats) finished = false;
      const doneAt = st.due[i] - p.interval;
      if (doneAt >= lastAt) { lastAt = doneAt; last = i; }
    }
    if (finished) {
      if (st.end >= st.phases.length || st.phases[st.end].round !== st.round) {
        st.waiting = true;
      } else {
        const lp = st.phases[last];
        const waitMs = Math.max(0, lp.duration - lp.interval * lp.repeats);
        st.nextGroupAt = lastAt + waitMs;
      }
    }
  }

  // 回合完成判定
  if (st.waiting && st.liveCount <= 0) {
    const globalRound = st.roomX * 5 + st.round;
    const elapsed = Math.max(0, now - st.roundStarted);
    d.altarCompletedRounds = globalRound;
    d.altarTotalMs = (d.altarTotalMs || 0) + elapsed;
    if (st.end >= st.phases.length) {
      st.complete = true;
      const room = dungeon.currentRoom(s);
      if (room) room.cleared = true;
      log.info('A12 祭坛房间清空 roomX=' + st.roomX + ' round=' + globalRound + '/' + (d.altarMaxRounds || 15));
      if (globalRound >= (d.altarMaxRounds || 15)) {
        settle(s, true);
      }
      return;
    }
    st.group = st.end;
    startGroup(st, now);
    const delay = st.phases[st.group].delay;
    dungeon.sendToRun(s, N_ALTAR_COUNTDOWN, writer().u8((globalRound + 1) & 0xFF).u32(delay >>> 0));
    log.info('A12 祭坛回合完成 round=' + globalRound + ' -> next=' + (globalRound + 1) + ' delay=' + delay);
  }

  scheduleTick(s);
}

/** 277 BLOOD_ROUND_UI_PREPARE_FINISH：客户端界面就绪后开刷第 1 回合。 */
function prepareFinish(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar || d.leaderSid || d.clearSent) return;
  const raw = pkt.raw();
  for (let i = 0; i < raw.length; i++) if (raw[i] !== 0) return;
  const st = d.altarWave;
  if (!st || st.started || st.complete) return;
  st.started = true;
  startGroup(st, server.now);
  const firstRound = st.roomX * 5 + 1;
  const delay = st.phases[st.group].delay;
  dungeon.sendToRun(s, N_ALTAR_COUNTDOWN, writer().u8(firstRound & 0xFF).u32(delay >>> 0));
  log.info('A12 祭坛开刷 roomX=' + st.roomX + ' round=' + firstRound + ' delay=' + delay);
  scheduleTick(s);
}

/** 记录单个血怪死亡（供 1:274 与 1:42 共用）。 */
function killUid(s, uid) {
  const d = require('dungeon').state(s);
  if (!d || !d.altar || !d.altarWave) return false;
  const st = d.altarWave;
  if (!Object.prototype.hasOwnProperty.call(st.live, uid)) return false;
  delete st.live[uid];
  st.liveCount = Math.max(0, st.liveCount - 1);
  d.altarKills = (d.altarKills || 0) + 1;
  return true;
}

/** 274 DIE_BLOOD_MONSTER：批量上报血怪死亡。 */
function bloodKills(s, pkt) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.altar) return;
  if (pkt.length() < 1) return;
  const count = pkt.u8();
  if (1 + count * 2 > pkt.length()) return;
  let accepted = 0;
  for (let i = 0; i < count; i++) {
    if (killUid(s, pkt.u16())) accepted++;
  }
  const st = d.altarWave;
  if (accepted > 0) {
    log.info('A12 祭坛血怪死亡 accepted=' + accepted + ' living=' + (st ? st.liveCount : 0) + ' round=' + (st ? (st.roomX * 5 + st.round) : 0));
  }
  tick(s);
}

/** 祭坛结算（0:222 结果 → 8s 后 0:223 奖励展示 → 8s 后发奖 → 60s 自动回城）。 */
function settle(s, cleared) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  const ch = s.ch;
  if (!d || !d.altar || !ch || d.clearSent) return;
  d.clearSent = true;
  dungeon.clearNamedTimer(s, 'altarTick');
  dungeon.clearNamedTimer(s, 'altarDeath');

  const rounds = Math.max(0, Math.min(d.altarMaxRounds || 15, d.altarCompletedRounds || 0));
  const maxRounds = d.altarMaxRounds || 15;
  if (maxRounds>0 && rounds===maxRounds) require('fatigue').apEvent(s,26);
  const totalMs = rounds > 0 ? Math.max(1000, d.altarTotalMs || 0) : 0;
  const rr = rewardRules();
  const expW = rounds < rr.expWeights.length ? rr.expWeights[rounds] : 0;
  const entryW = rr.entryWeights[0] || 1.0;
  const baseMobExp = Math.max(100, 120 + ch.level * 25 + ch.level * ch.level * 0.5);
  const exp = Math.min(1000000, Math.floor(baseMobExp * rounds * expW * entryW));

  const cardCount = rounds > 0 ? Math.max(1, Math.min(10, Math.floor(10 * rounds / maxRounds))) : 0;
  const scale = Math.min(rounds, 10);
  const goldCut = Math.floor(rr.goldProb * scale);
  const itemCut = Math.floor((rr.goldProb + rr.itemProb) * scale);
  const cards = [];
  for (let i = 0; i < cardCount; i++) {
    const roll = util.random(0, 999);
    if (roll < goldCut) {
      const g = Math.max(100, Math.floor((ch.level * 120 + rounds * 200) * rr.goldWeight * 0.25));
      cards.push({ itemId: 0, addInfo: g, isGold: true });
    } else if (roll < itemCut) {
      const c = require('drops').rollClearCardA12(Math.max(1, ch.level), 0, rounds >= maxRounds && i === 0);
      if (c && c.itemId > 0) cards.push({ itemId: c.itemId, addInfo: 0, count: Math.max(1, c.count || 1) });
      else cards.push({ itemId: 0xFFFFFFFF, addInfo: 0 });
    } else {
      cards.push({ itemId: 0xFFFFFFFF, addInfo: 0 });
    }
  }

  // 0:222 ALTAR_RESULT (IDA sub_437450): 6×u32
  const resW = writer()
    .u32(totalMs >>> 0)
    .u32(rounds >>> 0)
    .u32(totalMs >>> 0)
    .u32(rounds >>> 0)
    .u32(maxRounds >>> 0)
    .u32(exp >>> 0);
  s.notify(N_ALTAR_RESULT, resW);

  // 8s 后发 0:223 ALTAR_ITEMS (IDA sub_437530)
  dungeon.setNamedTimer(s, 'altarItems', () => {
    if (!dungeon.active(s)) return;
    const iw = writer().u8(rounds & 0xFF).u8(maxRounds & 0xFF);
    for (let seat = 0; seat < 4; seat++) {
      if (seat === 0) {
        iw.u8(cards.length & 0xFF);
        for (const c of cards) iw.u32(c.itemId >>> 0).u32(c.addInfo >>> 0);
      } else {
        iw.u8(0);
      }
    }
    dungeon.sendToRun(s, N_ALTAR_ITEMS, iw);

    // 再 8s 后发奖并同步背包/经验
    dungeon.setNamedTimer(s, 'altarAward', () => {
      if (!dungeon.active(s)) return;
      const inv = require('inventory');
      const delivered = [];
      let goldGain = 0;
      for (const c of cards) {
        if (c.itemId === 0xFFFFFFFF) continue;
        if (c.itemId === 0) goldGain += c.addInfo;
        else {
          const equip = inv.isEquipment(c.itemId);
          const row = inv.addItem(s, c.itemId, equip ? 1 : (c.count || 1));
          if (row) delivered.push(row);
        }
      }
      if (goldGain > 0) inv.addGold(s, goldGain);
      const levels = exp > 0 ? require('exp').addExp(s, exp, { silent: true }) : 0;
      require('exp').sendExpUp(s);
      if (levels > 0) require('charstats').send(s);
      if (delivered.length || goldGain > 0) inv.sendFull(s);

      // 60s 后自动回城
      dungeon.setNamedTimer(s, 'altarReturn', () => {
        if (!dungeon.active(s)) return;
        dungeon.returnToTown(s, true, 'altar-finish');
      }, 60000);
    }, 8000);
  }, 8000);

  log.info('A12 祭坛结算 cleared=' + cleared + ' rounds=' + rounds + '/' + maxRounds + ' exp=' + exp + ' cards=' + cards.length);
}

module.exports = {
  N_ALTAR_RESULT, N_ALTAR_ITEMS, N_ALTAR_SPAWN, N_ALTAR_START_MAP, N_ALTAR_DUNGEON_INFO, N_ALTAR_CRAZY, N_ALTAR_COUNTDOWN,
  loadWavePlan, dungeonInfoBody, startMapBody, loadRoom, tick, prepareFinish, killUid, bloodKills, settle,
};
