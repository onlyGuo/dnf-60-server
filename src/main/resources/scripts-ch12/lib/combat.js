// @kind library
// @name combat
// @title 副本战斗
// @category 副本
// @desc 42 击杀怪物（C# HandleDieMonster：可破坏物判定 body[26+10*body[20]]==1、0:38 清尸+掉落、任务道具直入背包、经验/升级、任务击杀计数、Boss 清屏、清房 0:225 / Boss 房 0:31）、43 角色死亡（1:43 + 0:32）、44 复活币（1:44 + 0:14 复活币数量）、204 剧情暂停（A12 0:183）。

'use strict';

const P = require('proto');

/** 复活币物品编号与槽位（inventory.COIN_ITEM / SLOTS.COIN）。 */
const COIN_SLOT = 1;

/**
 * 42 DIE_MONSTER：请求 u16 objId + u16 击杀者 actor + … + body[20] 贡献行数 n（每行 10 字节）+ 标志 body[26+10n]（1 = 可破坏物）。
 * 回 1:42 {1}。可破坏物：记录到房间（问题 #10），0:38 {objId, 0, 0, 0xFF, 0}。怪物：0:38 带掉落、0:37 经验、清房事件。
 * @param {Session} s 持有副本实例的会话（单人或队长）
 * @param {PacketReader} pkt
 * @param {number} [memberSid] 队员转发时为队员会话 id（回包发给队员）
 */
function dieMonster(s, pkt, memberSid) {
  const dungeon = require('dungeon');
  const N = dungeon.N;
  const d = dungeon.state(s);
  const replyTo = memberSid ? server.session(memberSid) : null;
  const ack = () => { if (replyTo) replyTo.reply(P.C2S.DIE_MONSTER, writer().u8(1)); else s.reply(P.C2S.DIE_MONSTER, writer().u8(1)); };
  if (!dungeon.active(s) || !d.inst) { ack(); return; }
  const raw = pkt.raw();
  const room = d.inst.currentRoom();
  const tpl = pvf.dungeons.passiveObjectTemplate(raw);
  if (tpl >= 0) {
    if (room) room.destroyObject(tpl);
    ack();
    dungeon.sendToRun(s, N.DIE_MONSTER, dungeon.deathNoDropBody(tpl));
    return;
  }
  pkt.seek(0);
  const rawId = pkt.u16();
  if (d.altar) {
    ack();
    const altar = require('altar');
    if (altar.killUid(s, rawId)) {
      dungeon.sendToRun(s, N.DIE_MONSTER, dungeon.deathNoDropBody(rawId));
      altar.tick(s);
    }
    return;
  }
  let killed = null;
  if (room) {
    killed = room.monster(rawId);
    if (!killed) for (const m of room.aliveMonsters) if (m.spawnIndex === rawId) { killed = m; break; }
    if (killed) room.killMonster(killed.objId);
  }
  ack();
  if (!killed) {
    // 友方 APC（如 G.S.D）或已击杀的怪物重复上报：只回 ack，不要当成可破坏物
    if (room && room.apcs) for (const a of room.apcs) if (a.objId === rawId) return;
    if (room) for (const m of room.killedMonsters) if (m.objId === rawId) return;
    // C#：不是怪物则视为可破坏物（建筑/木桶），记录到房间，回来时重放
    if (room && rawId > 0) {
      room.destroyObject(rawId);
      dungeon.sendToRun(s, N.DIE_MONSTER, dungeon.deathNoDropBody(rawId));
    }
    return;
  }

  // ---- 掉落（教程副本不掉落；死亡之塔按 [death tower item]） ----
  const drops = require('drops');
  const personal = !d.tutorial && !d.tower && !d.altar && d.partyRunKey && d.partyId &&
    d.followers && d.followers.length && typeof drops.partyQuestKill === 'function';
  const party = personal && require('party').of(s);
  const team = party && party.id === d.partyId && party.members[party.leader] &&
    party.members[party.leader].sid === s.id && party.members[party.leader].cid === s.ch.id;
  const roll = d.tutorial ? { ground: [], direct: [] } : drops.rollForKill(s, killed, !!team);
  const w = writer().u16(killed.objId);
  const ground = roll.ground.slice(0, 32);
  w.u8(ground.length);
  for (const g of ground) drops.writeDrop(w, g);
  let mark = 0xFF;
  if (killed.role === 1 && !d.tower) {
    d.championMarks = Math.min(127, (d.championMarks || 0) + 1);
    mark = d.championMarks;
  } else if (killed.role > 0 && killed.role <= 3 && !d.tower) {
    mark = d.championMarks || 0;
  }
  w.u8(0).u8(mark).u8(0);
  dungeon.sendToRun(s, N.DIE_MONSTER, w);
  if (killed.role === 1 && !d.tower) {
    dungeon.sendToRun(s, 50, writer().u8(d.championMarks || 0));
  }
  if (roll.direct.length) {
    require('inventory').sendDelta(s, roll.direct);
    require('quests').sendQuestList(s);
  }

  // ---- 评分、经验、任务计数 ----
  const inst = d.inst;
  inst.killCount = inst.killCount + 1;
  inst.totalScore = inst.totalScore + (killed.isBoss() ? 1500 : 320);
  let winPts = 0;
  if (d.tower && (killed.kind | 0) >= 5 && (killed.kind | 0) <= 8 && (killed.camp === 100 || killed.camp === 200)) {
    winPts = require('tower').rollApcWinPoints(killed.monsterId);
  }
  const kill = {
    monsterId: killed.monsterId, level: Math.max(1, killed.level), role: killed.role,
    enemyType: dungeon.monsterKindOf(room, killed) >= 5 ? 2 : 1,
    dungeonId: d.dungeonId, difficulty: d.difficulty, expMult: inst.expIncreasingPoint, tutorial: !!d.tutorial,
    winPts,
  };
  grantKill(s, kill);
  if (team) {
    const followers = party.members.filter(m => m && d.followers.includes(m.sid));
    const msg = JSON.stringify(Object.assign({}, kill, {
      kind: killed.kind | 0, run: d.partyRunKey,
      room: d.lootRoomSeq || 0, leader: s.id, party: d.partyId, seq: inst.killCount
    }));
    for (const m of followers) server.post(m.sid, 'combat', 'grantKill', msg, m.cid);
  } else {
    for (const sid of d.followers || []) server.post(sid, 'combat', 'grantKill', kill);
  }

  // ---- Boss 清屏（C#：击杀 Boss 立即清掉 Boss 房剩余小怪） ----
  if (killed.isBoss() && room && room.isBossRoom && room.aliveCount() > 0) {
    const rest = Array.from(room.aliveMonsters);
    for (const m of rest) {
      room.killMonster(m.objId);
      dungeon.sendToRun(s, N.DIE_MONSTER, dungeon.deathNoDropBody(m.objId));
    }
  }
  checkRoomCleared(s, room);
}

/**
 * 房间清空后的事件（C#）：教程等待 flag 31；Boss 房（或没有 Boss 房的副本全部房间清空）标记通关并发 0:31；普通房 0:225 开门。
 * 每个房间只处理一次（Java Room 在最后一只怪物死亡时自动置 cleared，这里用 d.roomDone 去重）。
 * @param {Session} s
 * @param {Room} room
 */
function checkRoomCleared(s, room) {
  const dungeon = require('dungeon');
  const N = dungeon.N;
  const d = dungeon.state(s);
  if (!room || room.aliveCount() > 0) return;
  const key = dungeon.roomKey(room.x, room.y);
  if (d.roomDone[key]) return;
  d.roomDone[key] = true;
  room.cleared = true;
  if (d.tower) {
    log.info('死亡之塔楼层清空 floor=' + d.towerFloor + '/' + d.towerTotal);
    return;
  }
  if (d.tutorial && !room.isBossRoom) {
    log.info('教程普通房清空', room.x, room.y);
    return;
  }
  const inst = d.inst;
  const finalRoom = room.isBossRoom || (!inst.hasBossRoom && inst.clearedRoomCount() >= inst.rooms.length);
  if (finalRoom && !inst.cleared) {
    inst.cleared = true;
    d.bossKilled = true;
    const table = (d.followers || []).length && !d.tutorial ? require('settlement').openCardTable(s, d) : null;
    for (const sid of d.followers || []) {
      const m = table && table.seats.find(x => x && x.sid === sid);
      server.post(sid, 'combat', 'markBossKilled', s.id, d.partyRunKey, d.partyId, m ? m.cid : 0, m ? d.cardTableKey : '');
    }
    s.notify(N.BOSS_DIE_RANK_REQ);
    log.info('Boss 房清空，发 0:31 请求评分');
  } else if (!room.isBossRoom) {
    // A12: client opens room gate locally on last monster 0:38; 0:225 is Altar START_MAP
  }
}

/** 标记 Boss 已击杀（队员线程也调用，供 49 结算判断）。 */
function markBossKilled(s, leaderSid, key, pid, cid, tableKey) {
  const dungeon = require('dungeon'), d = dungeon.state(s);
  if (!s.ch || !d || !dungeon.active(s) || d.bossKilled || d.returning ||
    !key || d.partyRunKey !== key || d.leaderSid !== leaderSid ||
    d.partyId !== pid || (cid && s.ch.id !== cid)) return;
  d.bossKilled = true;
  if (tableKey) d.cardTableKey = tableKey;
  // The reply to 0:31 can no longer beat the follower's boss flag.
  s.notify(dungeon.N.BOSS_DIE_RANK_REQ);
}

/**
 * 击杀奖励（在获得者自己的线程执行）：经验（教程 15；其余 pvf.dungeons.monsterExp，COF 惩罚 ch.kv 'cofPoints'）、
 * 任务 [hunt monster] 计数（问题 #12/#16，持久化到 character_quests.progress）、差量 0:21。
 * @param {Session} s
 * @param {{monsterId:number, level:number, role:number, dungeonId:number, difficulty:number, expMult:number, tutorial:boolean}} k
 */
function grantKill(s, k, recipient) {
  const ch = s.ch;
  if (!ch) return;
  if (typeof k === 'string') {
    k = JSON.parse(k);
    const dungeon = require('dungeon'), d = dungeon.state(s);
    if (s.closed || ch.id !== recipient || !d || !dungeon.active(s) || d.returning ||
      d.tutorial || d.tower || d.altar || !k.run || d.partyRunKey !== k.run || d.partyId !== k.party ||
      d.dungeonId !== k.dungeonId || d.difficulty !== k.difficulty || d.leaderSid !== k.leader ||
      (d.lootRoomSeq || 0) !== k.room || !Number.isSafeInteger(k.seq) || k.seq <= (d.lastPartyKill || 0)) return;
    const p = require('party').of(s);
    if (!p || p.id !== k.party || !p.members[p.leader] || p.members[p.leader].sid !== k.leader ||
      !p.members.some(m => m && m.sid === s.id && m.cid === recipient)) return;
    // One leader lane posts confirmed kills in increasing order, before followMove.
    d.lastPartyKill = k.seq;
    require('drops').partyQuestKill(s, k, d);
  }
  let n = k.tutorial ? 15 : Number(pvf.dungeons.monsterExp(k.level, k.role, k.difficulty, k.expMult, ch.level));
  const cof = Number(ch.kv.get('cofPoints', 0)) || 0;
  if (cof > 0 && n > 0) n = Number(pvf.rules.applyCofPenalty(n, cof));
  const winPts = Number(k.winPts || 0);
  if (winPts > 0) {
    ch.winPoint = Math.min(2147483647, Math.max(0, Number(ch.winPoint || 0)) + winPts);
  }
  const quests = require('quests');
  quests.huntKill(s, k.monsterId, k.dungeonId, k.difficulty, k.enemyType || 1);
  if (n > 0 || winPts > 0) require('exp').addExp(s, Math.max(0, n));
  quests.sendQuestList(s);
}

/**
 * 43 DIE_CHARACTER（C# HandleDieUser）：请求 u16 x + u16 y。回 1:43 {1}，并发 0:32 {u16 actor, u8 0}（复活倒计时）。
 * @param {Session} s
 */
function dieCharacter(s) {
  const dungeon = require('dungeon');
  const actor = s.ch ? P.actorId(s.ch.id) : 10001;
  s.reply(P.C2S.DIE_CHARACTER, writer().u8(1));
  dungeon.sendToRun(s, dungeon.N.CHANGE_CHARAC_LIVE, writer().u16(actor).u8(0));
  const d = dungeon.state(s);
  if (d) d.dead = true;
  if (d && d.tower && !d.clearSent) {
    dungeon.setNamedTimer(s, 'towerSettle', () => require('tower').settle(s, false), 5000);
  }
  if (d && d.altar && !d.clearSent) {
    dungeon.setNamedTimer(s, 'altarDeath', () => require('altar').settle(s, false), 10000);
  }
  if (d && d.leaderSid) server.post(d.leaderSid, 'dungeon', 'relayExcept', s.id, dungeon.N.CHANGE_CHARAC_LIVE, [actor & 0xFF, actor >> 8, 0]);
}

/**
 * 44 USE_COIN（C# HandleUseCoin）：请求 u16 目标 actor（A12；C# 固定复活自己）。扣主背包槽位 1 的复活币 1 个，
 * 成功回 1:44 {1, u16 actor}，并补发 0:14 复活币行（A12 balance）；没有复活币回 {0, 2}；不在副本或角色未死亡回 {0, 19}（A12）。
 * @param {Session} s
 * @param {number} targetActor
 */
function useCoin(s, targetActor) {
  const ch = s.ch;
  if (!ch) { s.reply(P.C2S.USE_COIN, writer().u8(0).u8(1)); return; }
  const dungeon = require('dungeon');
  const d = dungeon.state(s);
  if (!dungeon.active(s) || !d.dead) {
    log.warn('复活币拒绝：active=' + dungeon.active(s) + ' dead=' + (d ? d.dead : false) + ' target=' + targetActor);
    s.reply(P.C2S.USE_COIN, writer().u8(0).u8(19));
    return;
  }
  const inv = require('inventory');
  inv.ensureCoins(ch);
  const row = ch.items.get(inv.SPACE.BAG, COIN_SLOT);
  if (!row || row.itemId !== inv.COIN_ITEM || !(row.count > 0)) {
    s.reply(P.C2S.USE_COIN, writer().u8(0).u8(2));
    log.info('复活币不足');
    return;
  }
  row.count = row.count - 1; // 数量为 0 时保留行，避免 ensureCoins 重新补到 10
  d.dead = false;
  if (d.altar) dungeon.clearNamedTimer(s, 'altarDeath');
  d.revivals = (d.revivals || 0) + 1;
  const actor = P.actorId(ch.id);
  // A12 revival.cpp:88-113 + DNF.exe sub_44E950 (0:32): 必须下发 0:32 {u16 actor, u8 1} 客户端才会真正复活并恢复 HP/MP
  dungeon.sendToRun(s, dungeon.N.CHANGE_CHARAC_LIVE, writer().u16(actor).u8(1));
  if (d.leaderSid) server.post(d.leaderSid, 'dungeon', 'relayExcept', s.id, dungeon.N.CHANGE_CHARAC_LIVE, [actor & 0xFF, actor >> 8, 1]);
  s.reply(P.C2S.USE_COIN, writer().u8(1).u16(actor));
  inv.sendDelta(s, [row]);
  log.info('使用复活币，剩余', row.count, 'actor', actor, '目标', targetActor);
}

/**
 * 204 DUNGEON_EVENT_STORY_PAUSE（A12）：请求 u8 暂停（0/1）+ u8 阶段（0/1），向本次副本成员发 0:183 {u16 actor, u8 暂停}。
 * @param {Session} s
 * @param {number} pause
 * @param {number} phase
 */
function storyPause(s, pause, phase) {
  const dungeon = require('dungeon');
  if (!dungeon.active(s) || pause > 1 || phase > 1) return;
  const body = writer().u16(P.actorId(s.ch.id)).u8(pause);
  const d = dungeon.state(s);
  if (d.leaderSid) {
    s.notify(dungeon.N.STORY_PAUSE, body);
    server.post(d.leaderSid, 'dungeon', 'relayExcept', s.id, dungeon.N.STORY_PAUSE, dungeon.bytesToArray(body.toBytes()));
    return;
  }
  dungeon.sendToRun(s, dungeon.N.STORY_PAUSE, body);
}

module.exports = { COIN_SLOT, dieMonster, checkRoomCleared, markBossKilled, grantKill, dieCharacter, useCoin, storyPause };

