// @kind library
// @name tower
// @title 死亡之塔 / 迷妄之塔
// @category 副本
// @desc 2011 CN A12 死亡之塔（11000，45层，30001..30045）与迷妄之塔（11001，25层，31001..31025）完整流程：读取 [death tower map indexes]、解析 [monster]（固定等级）/ [ai character]（APC）/ [apc random point]、下发 0:154（sub_43E730，7字节）+ 0:155（sub_44F2F0，12字节行）、1:169 阶段状态机、1:48 换层、结算 0:156（排行）/ 0:157（奖励卡）/ 0:158（可再入场）。

'use strict';

const P = require('proto');

const N_TOWER_INFO = 154;     // sub_43E730: u32 dungeonId + u16 totalFloors + u8 0
const N_TOWER_FLOOR = 155;    // sub_44F2F0: u16 floor + u32 seed + u16 mapId + u8 count + N*12 + u8 objDrops
const N_TOWER_RANKING = 156;  // sub_44AA30
const N_TOWER_REWARD = 157;   // sub_4363F0
const N_TOWER_EPLP = 158;     // sub_4365B0

let _apcPoolCache = null;
let _apcLevelCache = {};
let _apcWinPtCache = {};
let _towerRulesCache = null;

function stripComments(text) {
  return String(text || '').replace(/\/\/[^\r\n]*/g, '');
}

/** 读取 .dgn 的 [death tower map indexes]（A12 ReadTowerMaps）：首个数为层数 n，后跟 n 对 (层号 1..n, 地图编号)。 */
function towerMaps(dungeonId) {
  const def = pvf.dungeons.get(dungeonId);
  if (!def || !def.isTower) return [];
  try {
    const path = def.path.indexOf('/') >= 0 ? def.path : 'dungeon/' + def.path;
    const sc = pvf.script(path);
    const node = sc && sc.get('[death tower map indexes]');
    if (!node) return [];
    const v = Array.from(node.nums());
    const count = v[0] | 0;
    if (count <= 0 || v.length < 1 + count * 2) return [];
    const maps = new Array(count).fill(0);
    for (let i = 1; i + 1 < v.length; i += 2) {
      const f = v[i] | 0;
      const m = v[i + 1] | 0;
      if (f >= 1 && f <= count) maps[f - 1] = m;
    }
    return maps.every(m => m > 0) ? maps : [];
  } catch (e) {
    log.warn('读取塔地图列表失败:', dungeonId, String(e));
    return [];
  }
}

/** 解析单个 APC 的 [minimum info] 等级。 */
function apcLevel(apcId) {
  if (Object.prototype.hasOwnProperty.call(_apcLevelCache, apcId)) return _apcLevelCache[apcId];
  let lv = 20;
  try {
    const lst = pvf.lst('aicharacter/aicharacter.lst') || {};
    let path = lst[apcId] || lst[String(apcId)] || '';
    if (path) {
      if (path.indexOf('/') < 0) path = 'aicharacter/' + path;
      const txt = stripComments(pvf.text(path));
      const m = txt.match(/\[minimum info\]\s*`?[^`\r\n]*`?\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/i);
      if (m) {
        const parsed = parseInt(m[5], 10);
        if (parsed >= 1 && parsed <= 255) lv = parsed;
      }
    }
  } catch (e) { /* ignore */ }
  _apcLevelCache[apcId] = lv;
  return lv;
}

/** 解析并抽取塔内 APC 击杀决斗胜点（aicharacter/*.aic [pvp win point] min max，A12 combat.cpp）。 */
function rollApcWinPoints(apcId) {
  let bounds = _apcWinPtCache[apcId];
  if (!bounds) {
    bounds = [0, 0];
    try {
      const lst = pvf.lst('aicharacter/aicharacter.lst') || {};
      let path = lst[apcId] || lst[String(apcId)] || '';
      if (path) {
        if (path.indexOf('/') < 0) path = 'aicharacter/' + path;
        const txt = stripComments(pvf.text(path));
        const m = txt.match(/\[pvp win point\]\s*(\d+)\s+(\d+)/i);
        if (m) {
          const lo = parseInt(m[1], 10);
          const hi = parseInt(m[2], 10);
          if (lo >= 0 && hi >= lo) bounds = [lo, hi];
        }
      }
    } catch (e) { /* ignore */ }
    _apcWinPtCache[apcId] = bounds;
  }
  if (bounds[1] <= 0) return 0;
  return bounds[0] === bounds[1] ? bounds[0] : util.random(bounds[0], bounds[1]);
}

/** 建立随机 APC 池（[appearance point] > 0），用于塔层 [apc random point]。 */
function randomApcPool() {
  if (_apcPoolCache) return _apcPoolCache;
  const groups = {};
  try {
    const lst = pvf.lst('aicharacter/aicharacter.lst') || {};
    for (const k of Object.keys(lst)) {
      const id = parseInt(k, 10);
      if (!(id > 0 && id <= 65535)) continue;
      let path = String(lst[k]);
      if (path.indexOf('/') < 0) path = 'aicharacter/' + path;
      const txt = stripComments(pvf.text(path));
      const apM = txt.match(/\[appearance point\]\s*(\d+)/i);
      if (!apM) continue;
      const pts = parseInt(apM[1], 10);
      if (!(pts > 0)) continue;
      const lvM = txt.match(/\[minimum info\]\s*`?[^`\r\n]*`?\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/i);
      const lv = lvM ? Math.max(1, Math.min(255, parseInt(lvM[5], 10))) : 20;
      _apcLevelCache[id] = lv;
      if (!groups[pts]) groups[pts] = [];
      groups[pts].push({ id, lv, pts });
    }
  } catch (e) {
    log.warn('构建塔随机 APC 池失败:', String(e));
  }
  _apcPoolCache = groups;
  return groups;
}

/**
 * 解析死亡之塔/迷妄之塔单层地图（raw .map 文本）：
 *  - [monster]: col0=tplId, col1=team(0=monster,1=fixedLv), col2=fixedLevelOrDiff, col3=x, col4=y, role=[normal|champion|super champion|boss]
 *  - [ai character]: tplId x y z `[monster|character|neutral]` `[normal|champion|super champion|boss]` ...
 *  - [apc random point]: 按预算从 randomApcPool 抽取敌方 APC（kind=5, placement>=64）
 */
function parseTowerFloorEntities(mapId, basisLv) {
  const md = pvf.dungeons.map(mapId);
  if (!md || !md.path) return [];
  const raw = stripComments(pvf.text(md.path));
  const entities = [];

  // 1. [monster]
  const mobMatch = raw.match(/(?:^|\n)\s*\[monster\]([\s\S]*?)\[\/monster\]/i);
  if (mobMatch) {
    let idx = 0;
    for (const line of mobMatch[1].split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      const p = s.split(/\s+/);
      const tplId = parseInt(p[0], 10);
      if (!(tplId > 0 && tplId <= 65535) || p.length < 5) { idx++; continue; }
      const col1 = parseInt(p[1], 10) || 0;
      const col2 = parseInt(p[2], 10) || 0;
      const mx = parseInt(p[3], 10) || 400;
      const my = parseInt(p[4], 10) || 250;
      const ll = s.toLowerCase();
      let kind = 0;
      if (ll.indexOf('[boss]') >= 0) kind = 3;
      else if (ll.indexOf('[super champion]') >= 0) kind = 2;
      else if (ll.indexOf('[champion]') >= 0) kind = 1;
      // 死亡之塔 col1==0 时 col2 是固定等级（如 50）；否则按 monster.level
      const lv = (col1 === 0 && col2 > 0) ? Math.max(1, Math.min(255, col2))
        : Math.max(1, Math.min(255, pvf.monsters.level(tplId, basisLv)));
      entities.push({
        monsterId: tplId, level: lv, kind, role: kind,
        camp: 100, spawnIndex: idx++, x: mx, y: my,
      });
    }
  }

  // 2. [ai character]
  const usedApc = {};
  const aiMatch = raw.match(/(?:^|\n)\s*\[ai character\]([\s\S]*?)\[\/ai character\]/i);
  if (aiMatch) {
    let aiIdx = 0;
    for (const line of aiMatch[1].split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      const m = s.match(/^(\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+`(\[[^\]]+\])`\s+`(\[[^\]]+\])`/i);
      if (!m) continue;
      const tplId = parseInt(m[1], 10);
      if (!(tplId > 0 && tplId <= 65535)) continue;
      const campTag = m[5].toLowerCase();
      const kindTag = m[6].toLowerCase();
      const camp = campTag === '[character]' ? 0 : (campTag === '[neutral]' ? 200 : 100);
      let kind = 5;
      if (kindTag === '[boss]') kind = 8;
      else if (kindTag === '[super champion]') kind = 7;
      else if (kindTag === '[champion]') kind = 6;
      const lv = apcLevel(tplId);
      entities.push({
        monsterId: tplId, level: lv, kind, role: kind - 5,
        camp, spawnIndex: aiIdx++, x: parseInt(m[2], 10) || 350, y: parseInt(m[3], 10) || 250,
      });
      usedApc[tplId] = true;
    }
  }

  // 3. [apc random point]
  const rpMatch = raw.match(/\[apc random point\]\s*(\d+)/i);
  if (rpMatch) {
    let budget = parseInt(rpMatch[1], 10) || 0;
    if (budget > 0) {
      const pool = randomApcPool();
      const ptKeys = Object.keys(pool).map(Number).sort((a, b) => a - b);
      let placement = 64;
      while (entities.length < 20 && budget > 0) {
        const candidates = [];
        for (const pts of ptKeys) {
          if (pts > budget) break;
          for (const a of pool[pts]) {
            if (!usedApc[a.id]) candidates.push(a);
          }
        }
        if (!candidates.length) break;
        const pick = candidates[util.random(0, candidates.length - 1)];
        usedApc[pick.id] = true;
        budget -= pick.pts;
        entities.push({
          monsterId: pick.id, level: pick.lv, kind: 5, role: 0,
          camp: 100, spawnIndex: placement++, x: 400, y: 250,
        });
      }
    }
  }

  return entities;
}

/** 创建塔单层房间对象（与 DungeonInstance.Room 接口兼容）。 */
function buildFloorRoom(dungeonId, floor, mapId, basisLv, nextObjIdRef) {
  const entities = parseTowerFloorEntities(mapId, basisLv);
  const alive = [];
  for (const e of entities) {
    const objId = nextObjIdRef.v++;
    alive.push({
      objId,
      monsterId: e.monsterId,
      level: e.level,
      kind: e.kind,
      role: e.role,
      camp: e.camp,
      spawnIndex: e.spawnIndex,
      x: e.x,
      y: e.y,
      isBoss() { return this.role === 3; },
    });
  }
  return {
    x: 0, y: 0, floor, mapId, gateMask: 0,
    isStartRoom: floor === 1, isBossRoom: false,
    aliveMonsters: alive, killedMonsters: [], destroyedObjects: [],
    visited: true, cleared: alive.length === 0,
    hasGate() { return false; },
    monster(id) { for (const m of this.aliveMonsters) if (m.objId === id) return m; return null; },
    killMonster(id) {
      for (let i = 0; i < this.aliveMonsters.length; i++) {
        if (this.aliveMonsters[i].objId === id) {
          const m = this.aliveMonsters.splice(i, 1)[0];
          this.killedMonsters.push(m);
          if (this.aliveMonsters.every(x => x.camp !== 100)) this.cleared = true;
          return m;
        }
      }
      return null;
    },
    destroyObject(id) { if (this.destroyedObjects.indexOf(id) < 0) this.destroyedObjects.push(id); },
    isCleared() { return this.cleared || this.aliveMonsters.every(x => x.camp !== 100); },
    aliveCount() { let n = 0; for (const m of this.aliveMonsters) if (m.camp === 100) n++; return n; },
  };
}

/** 创建塔副本运行实例（兼容 lib/dungeon 与 lib/combat）。 */
function buildRunInstance(dungeonId, def) {
  const maps = towerMaps(dungeonId);
  if (!maps.length) return null;
  const basisLv = Math.max(1, (def && def.basisLevel) || 50);
  const nextObjIdRef = { v: 100 };
  const floor1 = buildFloorRoom(dungeonId, 1, maps[0], basisLv, nextObjIdRef);
  const inst = {
    dungeonId, difficulty: 0, basisLevel: basisLv,
    expIncreasingPoint: (def && def.expIncreasingPoint) || 1.0,
    gridWidth: 1, gridHeight: 1, startX: 0, startY: 0, bossX: 0xFF, bossY: 0xFF, hasBossRoom: false,
    rooms: [floor1], cleared: false, startTimeMs: server.now, killCount: 0, totalScore: 0,
    currentX: 0, currentY: 0,
    towerMaps: maps, towerFloor: 1, towerTotal: maps.length, nextObjIdRef,
    roomKey() { return this.towerFloor; },
    room() { return this.rooms[0]; },
    startRoom() { return this.rooms[0]; },
    bossRoom() { return null; },
    currentRoom() { return this.rooms[0]; },
    clearedRoomCount() { return this.rooms[0].isCleared() ? 1 : 0; },
    elapsedSeconds() { return Math.max(0, Math.floor((server.now - this.startTimeMs) / 1000)); },
  };
  return inst;
}

/** 0:154 塔信息（IDA 2011 CN A12 sub_43E730）：u32 dungeonId + u16 totalFloors + u8 0。 */
function buildTowerInfoBody(dungeonId, totalFloors) {
  return writer().u32(dungeonId >>> 0).u16(totalFloors & 0xFFFF).u8(0);
}

/**
 * 0:155 塔楼层开始（IDA 2011 CN A12 sub_44F2F0）：
 * u16 floor + u32 seed + u16 mapId + u8 count + N×(u32 placementIdx, u16 objId, u16 tplId, u8 lv, u8 kind, u8 0, u8 0) + u8 0。
 * 注意：塔 0:155 无 u16 hellWave、无尾部 u8！
 */
function buildStartMapBody(floor, seed, room) {
  const mobs = Array.from(room.aliveMonsters).slice(0, 250);
  const w = writer().u16(floor & 0xFFFF).u32(seed >>> 0).u16(room.mapId & 0xFFFF).u8(mobs.length);
  for (const m of mobs) {
    w.u32((m.spawnIndex != null ? m.spawnIndex : 0) >>> 0)
      .u16(m.objId & 0xFFFF)
      .u16(m.monsterId & 0xFFFF)
      .u8(Math.max(1, Math.min(255, m.level | 0)))
      .u8((m.kind != null ? m.kind : m.role) & 0xFF)
      .u8(0)
      .u8(0);
  }
  w.u8(0); // objectDropCount = 0
  return w;
}

/** 楼层阶段推进（A12 AdvanceTowerStage）：当前 ≤2，请求只能为 1 或 2，请求 2 时当前房间必须已清理；阶段只增不减。 */
function advanceStage(current, request, cleared) {
  if (current > 2 || (request !== 1 && request !== 2) || (request === 2 && !cleared)) return -1;
  return Math.max(current, request);
}

/** 169 DEATHTOWER_STAGE_COMMAND：请求 u8 阶段。 */
function stageCommand(s, stage) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  let ok = false;
  if (dungeon.active(s) && d.tower && !d.dead) {
    const room = dungeon.currentRoom(s);
    const next = advanceStage(d.towerStage || 0, stage, room ? room.isCleared() : false);
    if (next >= 0) {
      d.towerStage = next;
      ok = true;
      if (next === 2 && d.towerFloor >= d.towerTotal && !d.clearSent) {
        dungeon.setNamedTimer(s, 'towerSettle', () => settle(s, true), 5000);
      }
    }
  }
  s.reply(P.C2S.DEATHTOWER_STAGE_COMMAND || 169, ok ? writer().u8(1) : writer().u8(0).u8(19));
  log.info('死亡之塔阶段 floor=' + (d ? d.towerFloor : 0) + '/' + (d ? d.towerTotal : 0) + ' stage=' + stage + ' ok=' + ok);
}

/** 1:48 MOVE_MAP（塔内换层）：进入下一层并发 0:155。 */
function moveNextFloor(s) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.tower || !d.inst || d.dead) {
    s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(d && d.dead ? 22 : 19));
    return;
  }
  const inst = d.inst;
  const cur = inst.currentRoom();
  const nextFloor = d.towerFloor + 1;
  if (!cur || !cur.isCleared() || nextFloor > d.towerTotal || !d.towerMaps[nextFloor - 1]) {
    s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(19));
    log.warn('塔换层拒绝 floor=' + d.towerFloor + '/' + d.towerTotal + ' cleared=' + (cur ? cur.isCleared() : false) + ' stage=' + d.towerStage);
    return;
  }
  d.drops = {};
  d.towerFloor = nextFloor;
  d.towerStage = 0;
  d.roomDone = {};
  inst.towerFloor = nextFloor;
  const mapId = d.towerMaps[nextFloor - 1];
  const nextRoom = buildFloorRoom(d.dungeonId, nextFloor, mapId, inst.basisLevel, inst.nextObjIdRef);
  inst.rooms = [nextRoom];
  s.reply(P.C2S.MOVE_MAP, writer().u8(1));
  const seed = (d.startMs + nextFloor * 7919) >>> 0;
  s.notify(N_TOWER_FLOOR, buildStartMapBody(nextFloor, seed, nextRoom));
  log.info('A12 tower move -> floor ' + nextFloor + '/' + d.towerTotal + ' mapId=' + mapId + ' entities=' + nextRoom.aliveMonsters.length);
}

/** 读取 etc/deathtower.etc 奖励参数（简化）。 */
function towerRules() {
  if (_towerRulesCache) return _towerRulesCache;
  const out = { expWeights: [], cardNums: [] };
  try {
    const raw = stripComments(pvf.text('etc/deathtower.etc'));
    const expM = raw.match(/\[reward exp weight\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (expM) out.expWeights = expM[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n) && n >= 0);
    const cnM = raw.match(/\[reward card num\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (cnM) out.cardNums = cnM[1].trim().split(/\s+/).map(n => parseInt(n, 10)).filter(n => isFinite(n) && n >= 0);
  } catch (e) { /* ignore */ }
  _towerRulesCache = out;
  return out;
}

function writeEmptyRankingRecord(w) {
  for (let m = 0; m < 4; m++) w.u32(0).u8(0).u8(0); // name(len=0), job, grow
  w.u16(0).u32(0).u32(0); // floor, ms, rank
}

function writeRankingRecord(w, ch, floor, ms) {
  w.lenStr(ch.name || '');
  w.u8(ch.job | 0).u8(ch.growType | 0);
  for (let m = 1; m < 4; m++) w.u32(0).u8(0).u8(0);
  w.u16(floor & 0xFFFF).u32(ms >>> 0).u32(1);
}

/** 塔结算（0:156 排行 → 0:157 奖励卡 → 0:158 可再入场 → 0:14/0:37）。 */
function settle(s, cleared) {
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  const ch = s.ch;
  if (!d || !d.tower || !ch || d.clearSent) return;
  d.clearSent = true;
  const floor = cleared ? d.towerFloor : Math.max(1, d.towerFloor - 1);
  const elapsed = Math.max(1000, server.now - (d.startMs || server.now));
  const rules = towerRules();
  const expW = (floor - 1 < rules.expWeights.length) ? rules.expWeights[floor - 1] : (1.2 + floor * 0.08);
  const baseExp = Math.max(50, Math.floor((18 + ch.level * 14 + ch.level * ch.level * 0.45) * floor * expW));
  const exp = Math.min(1100000, baseExp);
  const cardCount = Math.max(1, Math.min(5, (floor - 1 < rules.cardNums.length ? rules.cardNums[floor - 1] : 1)));
  const cards = [];
  const inv = require('inventory');
  const delivered = [];
  for (let i = 0; i < cardCount; i++) {
    const c = require('drops').rollClearCardA12(Math.max(1, ch.level), 0, i === 0 && cleared);
    if (c.itemId > 0) {
      const equip = inv.isEquipment(c.itemId);
      const row = inv.addItem(s, c.itemId, equip ? 1 : Math.max(1, c.count));
      if (row) delivered.push(row);
      cards.push({ itemId: c.itemId, addInfo: equip ? 0 : c.count });
    } else {
      const g = Math.max(100, c.count || floor * 200);
      inv.addGold(s, g);
      cards.push({ itemId: 0, addInfo: g });
    }
  }
  require('exp').addExp(s, exp);

  // 0:156 DEATHTOWER_RANKING (IDA sub_44AA30)
  const r = writer().u32(elapsed >>> 0).u32(floor >>> 0).u8(1).u32(1).u8(1);
  writeRankingRecord(r, ch, floor, elapsed);
  writeRankingRecord(r, ch, floor, elapsed);
  for (let i = 1; i < 5; i++) writeEmptyRankingRecord(r);
  s.notify(N_TOWER_RANKING, r);

  // 0:157 DEATHTOWER_REWARD (IDA sub_4363F0): 1s 后下发
  dungeon.setNamedTimer(s, 'towerReward', () => {
    if (!dungeon.active(s)) return;
    const rw = writer().u32(exp >>> 0);
    for (let seat = 0; seat < 4; seat++) {
      if (seat === 0) {
        rw.u8(cards.length);
        for (const c of cards) rw.u32(c.itemId >>> 0).u32(c.addInfo >>> 0);
      } else {
        rw.u8(0);
      }
    }
    s.notify(N_TOWER_REWARD, rw);
    if (delivered.length) inv.sendDelta(s, delivered);
    // 0:158 DEATHTOWER_EPLP (IDA sub_4365B0): 5s 后下发（允许再挑战/回城）
    dungeon.setNamedTimer(s, 'towerEplp', () => {
      if (!dungeon.active(s)) return;
      const def = pvf.dungeons.get(d.dungeonId);
      const canReenter = !def || !def.requiredItem || inv.countOf(s, def.requiredItem) >= Math.max(1, def.requiredItemCount || 1) ? 1 : 0;
      s.notify(N_TOWER_EPLP, writer().u8(canReenter));
    }, 5000);
  }, 1000);
  log.info('A12 tower settled dungeon=' + d.dungeonId + ' cleared=' + cleared + ' floor=' + floor + ' exp=' + exp + ' cards=' + cards.length);
}

module.exports = {
  N_TOWER_INFO, N_TOWER_FLOOR, N_TOWER_RANKING, N_TOWER_REWARD, N_TOWER_EPLP,
  towerMaps, rollApcWinPoints, buildRunInstance, buildTowerInfoBody, buildStartMapBody,
  advanceStage, stageCommand, moveNextFloor, settle,
};
