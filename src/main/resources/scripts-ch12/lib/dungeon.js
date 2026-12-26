// @kind library
// @name dungeon
// @title 副本运行与流程
// @category 副本
// @desc 副本实例（s.data.dg，会话临时）与流程：15 地下城选择（0:9/0:26/0:27）、16 进入副本（权限/疲劳/门票/难度，1:16→0:9→0:26→0:27→0:28→0:29）、40 加载完成（0:30）、48 换房（0:26→1:48→0:29，可破坏物重放 0:38，已清房 0:225）、45 放弃（虚弱惩罚）、142 离开选择、75 通关后指令与回城（C# ReturnToSavedDungeonTown）。副本进度持久化到 s.ch.dungeons；给物品开发者的状态查询见 runInfo / canUseItem。

'use strict';

const P = require('proto');

/** 副本相关的下行协议号（cls=0）。proto.S2C 中没有的号在这里定义（名称取 C# ServerNoti / A12 ServerNotification）。 */
const N = Object.freeze({
  PARTY_INVITE: 7,        // A12：组队邀请通知
  PARTY_ACCEPTED: 8,      // A12：邀请被接受
  PARTY_INFO: 9,          // C# SC_PVE_PARTY_INFO / A12 Publish
  PARTY_KICK: 10,         // A12：踢出队员
  PARTY_IPINFO: 11,       // A12 BuildPeerAddresses
  HOST_INFO: 26,          // C# SC_SET_P2P_HOST（房主槽位）
  SELECTION_INFO: 27,     // C# SC_ENTER_DUNGEON（进入 GameState 2）
  DUNGEON_INFO: 28,       // C# SC_START_DUNGEON
  START_MAP: 29,          // C# SC_ENTER_ROOM
  FINISH_LOADING: 30,     // C# SC_DUNGEON_START_PLAY
  BOSS_DIE_RANK_REQ: 31,  // C# Boss 死亡请求评分
  CHANGE_CHARAC_LIVE: 32, // C# 角色死亡 / A12 复活
  CLEAR_REWARD: 35,       // C# SC_CLEAR_DUNGEON
  DIE_MONSTER: 38,        // C# SC_NOTI_DIE_MONSTER
  GET_ITEM: 39,           // C# SC_NOTI_GET_ITEM
  DROP_ITEM: 40,
  TOWER_FLOOR: 155,       // A12：死亡之塔换层
  STORY_PAUSE: 183,       // A12 DUNGEON_EVENT_STORY_PAUSE 通知
  ALTAR_RESULT: 222,      // A12：祭坛结算
  ALTAR_SPAWN: 224,       // A12：祭坛刷怪
  ALTAR_COUNTDOWN: 229,   // A12：祭坛回合倒计时
  ROOM_CLEAR_GATE: 225,   // C# SC_ROOM_CLEAR_GATE
});

/** 教程副本（C# 硬编码 10000，pvf.etc.tutorialDungeonId() 按路径查找）。 */
function tutorialId() {
  try { return pvf.etc.tutorialDungeonId() || 10000; } catch (e) { return 10000; }
}

/** 掉落物对象编号起点（C# ChannelSessionState.NextDropObjId = 1000）。 */
const DROP_OBJ_START = 1000;

// ============================================================================
// 状态
// ============================================================================

/**
 * 当前副本运行状态（s.data.dg）。字段：
 *  active、dungeonId、difficulty、mode、inst（Java DungeonInstance）、tutorial、usesFatigue、weaknessExempt、tower、altar、
 *  bossKilled、clearSent、lastScore、lastGrade、cards（翻牌状态）、drops（地面掉落 objId → 物品）、roomDone（房间键 → true，
 *  已处理过清房事件）、dead、revivals、partyId、hostSlot、leaderSid（队员跟随队长时为队长会话 id）、followers（队长侧队员会话 id）、
 *  basisLevel、expMult、towerStage、rewardedClearQuests。
 * @param {Session} s
 * @returns {Object|null}
 */
function state(s) {
  return s && s.data && s.data.dg ? s.data.dg : null;
}

/**
 * 是否处于进行中的副本（s.data.inDungeon 且有运行状态）。教程结束（tutorial.finish）会清 inDungeon，因此一并判断。
 * @param {Session} s
 * @returns {boolean}
 */
function active(s) {
  const d = state(s);
  return !!(d && d.active && s.data.inDungeon);
}

/** 当前房间（Java Room），没有返回 null。 */
function currentRoom(s) {
  const d = state(s);
  return d && d.inst ? d.inst.currentRoom() : null;
}

/** 房间键（C# RoomKey）。 */
function roomKey(x, y) {
  return (y << 8) | x;
}

/**
 * 物品开发者用的副本状态查询（47 号副本内消耗品等）。不在副本返回 null。
 * @param {Session} s
 * @returns {{dungeonId:number, difficulty:number, roomX:number, roomY:number, tutorial:boolean, tower:boolean,
 *   towerConsumablesOnly:boolean, altar:boolean, bossKilled:boolean, cleared:boolean, dead:boolean, party:boolean,
 *   roomCleared:boolean, aliveMonsters:number}|null}
 */
function runInfo(s) {
  if (!active(s)) return null;
  const d = state(s);
  const room = currentRoom(s);
  return {
    dungeonId: d.dungeonId, difficulty: d.difficulty,
    roomX: d.inst ? d.inst.currentX : 0, roomY: d.inst ? d.inst.currentY : 0,
    tutorial: !!d.tutorial, tower: !!d.tower, towerConsumablesOnly: !!d.towerConsumablesOnly, altar: !!d.altar,
    bossKilled: !!d.bossKilled, cleared: !!d.clearSent, dead: !!d.dead, party: !!(d.followers && d.followers.length) || !!d.leaderSid,
    roomCleared: room ? room.isCleared() : false, aliveMonsters: room ? room.aliveCount() : 0,
  };
}

/**
 * 副本内能否使用消耗品（物品开发者的 47 号协议调用）。规则：必须在副本中；角色死亡时不能用；通关结算后不能用；
 * 死亡之塔 [consumables only] 由物品侧自行判断物品类型（这里只返回副本允许）。
 * @param {Session} s
 * @param {number} [itemId]
 * @returns {{ok:boolean, error?:number}} error：19 不在副本 / 已结算，22 角色死亡（A12 错误码）
 */
function canUseItem(s, itemId) {
  const d = state(s);
  if (!active(s)) return { ok: false, error: 19 };
  if (d.dead) return { ok: false, error: 22 };
  if (d.clearSent) return { ok: false, error: 19 };
  return { ok: true };
}

// ============================================================================
// 发包工具
// ============================================================================

/**
 * 向本次副本的全部成员发送通知（单人时只发自己；队长侧会转发给队员会话）。
 * @param {Session} s
 * @param {number} id 通知协议号（cls=0）
 * @param {BytesLike} body
 */
function sendToRun(s, id, body) {
  s.notify(id, body);
  const d = state(s);
  if (!d || !d.followers) return;
  const bytes = body && typeof body.toBytes === 'function' ? body.toBytes() : body;
  for (const sid of d.followers) {
    const peer = server.session(sid);
    if (peer && !peer.closed) peer.notify(id, bytes);
  }
}

/**
 * 队长线程：把队员发来的通知转给本次副本的其他成员（含队长自己，不含来源队员）。
 * @param {Session} s 队长会话
 * @param {number} exceptSid 来源队员会话 id
 * @param {number} id 通知协议号
 * @param {number[]} body
 */
function relayExcept(s, exceptSid, id, body) {
  const d = state(s);
  if (!d) return;
  s.notify(id, body);
  for (const sid of d.followers || []) {
    if (sid === exceptSid) continue;
    const peer = server.session(sid);
    if (peer && !peer.closed) peer.notify(id, body);
  }
}

/** 房主槽位（单人 0；组队为队长座位，A12 PartyRegistry::HostSlot）。 */
function hostSlot(s) {
  const d = state(s);
  if (d && d.hostSlot != null) return d.hostSlot;
  try { return require('party').hostSlot(s); } catch (e) { return 0; }
}

/**
 * 0:9 队伍信息（C# SendPvePartyInfo）：u16 1 + u16 队伍号 + u8 0（创建/全量）+ u8 标题 0 + u8 副本等级 0 +
 * 4×(u16 actor 或 0xFFFF, u8 0) + u8 队长座位。组队时成员取自 lib/party。
 * @param {Session} s
 */
function sendPartyInfo(s) {
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1) {
    party.publish(p, 0, s.id);
    return;
  }
  // 2011 CN A12 0:9 PARTY_INFO (IDA sub_441EB0):
  //   u16 count(1) + u16 partyId(1) + u8 infoType(0)
  //   + u8 titleIdx(0) + u32 titleLen(0) + u8 maxMembers(4) + u8 flag(0) + u16 dungeonIdx(0xFFFF) + u8 dungeonDiff(0)
  //   + 4×(u16 actorId, u8 sex/state) + u8 leaderSeat(0) + u8 flag2(0)  = 29 bytes
  const w = writer().u16(1).u16(1).u8(0)
    .u8(0).u32(0).u8(4).u8(0).u16(0xFFFF).u8(0);
  for (let i = 0; i < 4; i++) {
    if (i === 0) w.u16(P.actorId(s.ch.id)).u8(1);
    else w.u16(0xFFFF).u8(0xFF);
  }
  w.u8(0).u8(0);
  s.notify(N.PARTY_INFO, w);
}

/** 0:9 解散单人 PVE 队伍（C# SendDisbandPveParty）：u16 1 + u16 1 + u8 3。 */
function sendDisbandParty(s) {
  s.notify(N.PARTY_INFO, writer().u16(1).u16(1).u8(3));
}

/**
 * 0:27 进入地下城选择 / 加载态（C# SendEnterDungeon）：u32 0 + u8 1 + u8 0 + u8 人数 + N×u16 actor + u8 0 + u32 0。
 * 多人时人数与 actor 列表为按 C# 单人格式的推断（未实机确认）。
 * @param {Session} s
 * @param {number[]} [actors] 成员 actor，缺省为自己
 * @returns {PacketWriter}
 */
function selectionBody(s, actors) {
  // 2011 CN A12 0:27 (0x0044D700): u32 hellPct + u8 hellEn + u8 count1(0) + u8 count2(0) + u32 0 + u8 0
  return writer().u32(0).u8(1).u8(0).u8(0).u32(0).u8(0);
}

/**
 * 0:28 副本信息（C# StartDungeonInternal）：u16 副本 + u8 难度 + u8 迷宫序号 0 + u8 BossX + u8 BossY + u8 深渊X 0xFF + u8 深渊Y 0xFF。
 * @param {Object} d 运行状态
 * @returns {PacketWriter}
 */
function dungeonInfoBody(d) {
  // 2011 CN A12 0:28 (0x00444660): u16 dg + u8 diff + u8 maze + u8 bx + u8 by + u8 sealX + u8 sealY + u8 flag(0) + u8 count(0)
  return writer().u16(d.dungeonId).u8(d.difficulty).u8(0).u8(d.inst.bossX & 0xFF).u8(d.inst.bossY & 0xFF).u8(0xFF).u8(0xFF).u8(0).u8(0);
}

/**
 * 0:29 进入房间（C# SendEnterRoom，DNF_test.exe 12 字节怪物行）：u8 x + u8 y + u32 种子 12345 + u8 深渊难度 0 +
 * u8 房间模式（1 首访/未清、2 已清）+ u16 地图 + u8 怪物数 + N×(u16 0, u8 精英, u8 刷怪序号, u16 objId, u16 怪物, u8 等级,
 * u8 角色 0..3, u8 藏在可破坏物 0, u8 可破坏物序号 0) + u8 对象数 0 + u8 深渊召唤 0。怪物按刷怪序号排序。
 * @param {Room} room
 * @returns {PacketWriter}
 */
function enterRoomBody(room) {
  // 2011 CN A12 0:29 (0x0044E030): 14-byte monster row (u16 hellWave, u32 placementIdx, u16 objId, u16 tplId, u8 lv, u8 role, u8 hid, u8 hidIdx)
  const mobs = Array.from(room.aliveMonsters).sort((a, b) => a.spawnIndex - b.spawnIndex).slice(0, 250);
  const w = writer().u8(room.x).u8(room.y).u32(12345).u8(0).u8(room.cleared ? 2 : 1).u16(room.mapId).u8(mobs.length);
  for (const m of mobs) {
    w.u16(0).u32(m.spawnIndex >>> 0).u16(m.objId).u16(m.monsterId)
      .u8(Math.max(1, Math.min(255, m.level))).u8(m.role).u8(0).u8(0);
  }
  w.u8(0).u8(0);
  return w;
}

/** 0:38 可破坏物/无掉落的死亡通知：u16 objId + u8 掉落数 0 + u8 0 + u8 0xFF + u8 0。 */
function deathNoDropBody(objId) {
  return writer().u16(objId).u8(0).u8(0).u8(0xFF).u8(0);
}

/** 0:225 房间清理开门：u8 x + u8 y + 4×u8 0。 */
function roomClearBody(x, y) {
  return writer().u8(x).u8(y).u8(0).u8(0).u8(0).u8(0);
}

/**
 * 发送带 100 健康度的属性包（C# 进副本时临时把 stamina 设为 100 发 0:2，再恢复，隐藏城镇专用的虚弱图标，问题 #1）。
 * @param {Session} s
 */
function sendStatsHideWeakness(s) {
  const ch = s.ch;
  const saved = ch.stamina;
  if (saved < 100) {
    ch.stamina = 100;
    try { require('charstats').send(s); } finally { ch.stamina = saved; }
  } else {
    require('charstats').send(s);
  }
}

// ============================================================================
// 定时器
// ============================================================================

function timers(s) {
  if (!s.data.dgTimers) s.data.dgTimers = {};
  return s.data.dgTimers;
}

/** 设置命名定时器（同名旧定时器先取消）。 */
function setNamedTimer(s, name, fn, ms) {
  const t = timers(s);
  if (t[name]) s.clearTimer(t[name]);
  t[name] = s.setTimeout(() => { t[name] = 0; fn(); }, ms);
}

/** 取消命名定时器。 */
function clearNamedTimer(s, name) {
  const t = timers(s);
  if (t[name]) s.clearTimer(t[name]);
  t[name] = 0;
}

/** C# StopDungeonRewardTimers：翻牌 3950ms、60s 自动回城、回城 1s、死亡之塔结算。 */
function stopRewardTimers(s) {
  clearNamedTimer(s, 'card');
  clearNamedTimer(s, 'eplpWait');
  clearNamedTimer(s, 'eplpReturn');
  clearNamedTimer(s, 'towerSettle');
  clearNamedTimer(s, 'towerReward');
  clearNamedTimer(s, 'towerEplp');
  clearNamedTimer(s, 'altarTick');
  clearNamedTimer(s, 'altarDeath');
  clearNamedTimer(s, 'altarItems');
  clearNamedTimer(s, 'altarAward');
  clearNamedTimer(s, 'altarReturn');
}

// ============================================================================
// 权限（A12 ReadDungeonEntryRequirement / dungeonQuestAccess + 问题 #15 隐藏副本）
// ============================================================================

let worldmapRules = null;

/**
 * worldmap/*.wmp 的 [dungeon] 成对数据（副本, 前置任务；-1 表示无条件），A12 dungeonQuestAccess。解析失败返回空表（全部放行）。
 * @returns {Map<number, number[]|null>} 副本 → 需要的任务列表（null 表示无条件开放）
 */
function worldmapRequirements() {
  if (worldmapRules) return worldmapRules;
  const rules = new Map();
  try {
    const lst = pvf.lst('worldmap/worldmap.lst') || {};
    for (const key of Object.keys(lst)) {
      const path = String(lst[key]);
      const sc = pvf.script(path.indexOf('/') >= 0 ? path : 'worldmap/' + path);
      if (!sc) continue;
      for (const node of Array.from(sc.all('[dungeon]'))) {
        const nums = Array.from(node.nums());
        if (nums.length % 2) continue;
        for (let i = 0; i < nums.length; i += 2) {
          const dg = nums[i], q = nums[i + 1];
          if (q === -1) { rules.set(dg, null); continue; }
          if (q <= 0) continue;
          const cur = rules.get(dg);
          if (cur === null) continue;
          if (cur) cur.push(q); else rules.set(dg, [q]);
        }
      }
    }
  } catch (e) {
    log.warn('读取 worldmap 副本开放条件失败，全部放行：', String(e));
  }
  worldmapRules = rules;
  return rules;
}

/**
 * 角色能否进入副本（任务条件）：GM、任务解锁的隐藏副本（flags 'dungeon_open'，问题 #15）、worldmap 无条件或前置任务已接/已完成。
 * @param {Session} s
 * @param {number} dungeonId
 * @returns {boolean}
 */
function questAccess(s, dungeonId) {
  const ch = s.ch;
  if (s.isGm) return true;
  if (ch.flags.has('dungeon_open', dungeonId)) return true;
  const rule = worldmapRequirements().get(dungeonId);
  if (rule === undefined || rule === null) return true;
  for (const q of rule) if (ch.quests.has(q)) return true;
  return false;
}

/**
 * 已解锁的最高难度（character_dungeons.maxDifficulty，没有行为 0）。
 * @param {Character} ch
 * @param {number} dungeonId
 * @returns {number}
 */
function maxDifficulty(ch, dungeonId) {
  const r = ch.dungeons.get(dungeonId);
  return r ? Number(r.maxDifficulty) || 0 : 0;
}

/**
 * 进入检查（A12 Handle_SELECT_DUNGEON 拒绝条件）。返回 null 表示通过，否则 {code, fatigue}：
 * code 0x08 条件不符、0x16 疲劳不足（同时补发 1:15 {0,0x16,座位}）。
 */
function entryCheck(s, def, difficulty, mode) {
  const ch = s.ch;
  if (!def) return { code: 0x08 };
  if (mode > 1) return { code: 0x08 };
  if (ch.level < def.minLevel) return { code: 0x08 };
  if (!questAccess(s, def.id)) return { code: 0x08 };
  const fatigue = require('fatigue');
  if (def.usesFatigue && ch.fatigueUsed >= fatigue.maxOf(ch) && !s.isGm) return { code: 0x16, fatigue: true };
  if (def.requiredItem > 0 && (!def.isAncient || pvf.rules.ticketCheckAncient) && !s.isGm) {
    const inv = require('inventory');
    const need = Math.max(1, def.requiredItemCount || 1);
    if (inv.countOf(s, def.requiredItem) < need) return { code: 0x08 };
  }
  return null;
}

/** 扣门票（A12 DungeonTicketPolicy，requiredItemConsume 时扣除），返回变化行。 */
function consumeTicket(s, def) {
  if (!(def.requiredItem > 0) || !def.requiredItemConsume || s.isGm) return [];
  if (def.isAncient && !pvf.rules.ticketCheckAncient) return [];
  const r = require('inventory').removeCount(s, def.requiredItem, Math.max(1, def.requiredItemCount || 1));
  return r.changed;
}

// ============================================================================
// 15 地下城选择 / 142 离开选择
// ============================================================================

/**
 * 15 START_GAME（C# HandlePacket15）：保存进图前的城镇位置（ch.lastDgn*，回城点），回 1:15 {0, 0x15}（A12：0x15 为安全空分支，
 * 不弹疲劳提示）；已完成教程时再发 0:9、0:26 {房主}、0:27 进入选择界面。通关后“选择其他地下城”的定时器打开过一次后，
 * 客户端随后补发的 15 被忽略（C# after_clear_select_opened）。
 * @param {Session} s
 */
function openSelect(s) {
  const ch = s.ch;
  if (!ch) return;
  if (s.data.afterClearSelectOpened) return;
  if (timers(s).afterClear) {
    s.data.afterClearSelectOpened = true;
    clearNamedTimer(s, 'afterClear');
  }
  if (ch.tutorialDone && !s.data.inDungeon) saveEntrance(s);
  s.reply(P.C2S.START_GAME, writer().u8(0).u8(0x15));
  if (!ch.tutorialDone) return;
  s.data.inSelect = true;
  require('town').leave(s);
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1) {
    if (!party.isLeader(p, s)) return;
    party.beginSelection(s, p);
    return;
  }
  sendPartyInfo(s);
  s.notify(N.HOST_INFO, writer().u8(0));
  s.notify(N.SELECTION_INFO, selectionBody(s));
}

/**
 * 记录进入副本前的城镇入口（C# SetLastDungeonEntrance：pvf.towns.normalizeVillage + safeReturn）。
 * @param {Session} s
 */
function saveEntrance(s) {
  const ch = s.ch;
  const v = pvf.towns.normalizeVillage(ch.village);
  const safe = pvf.towns.safeReturn(v, ch.area, ch.posX, ch.posY);
  ch.lastDgnVillage = v;
  ch.lastDgnArea = ch.area;
  ch.lastDgnX = safe.x;
  ch.lastDgnY = safe.y;
}

/**
 * 142 离开地下城选择（C# HandleLeaveDungeonSelect）：回到进图前的城镇区域。副本进行中忽略（A12）。
 * @param {Session} s
 */
function leaveSelect(s) {
  if (!s.ch) return;
  if (active(s)) return;
  stopRewardTimers(s);
  returnToTown(s, false, 'leave-select');
}

// ============================================================================
// 16 进入副本
// ============================================================================

/**
 * 16 SELECT_DUNGEON（C# HandleStartDungeon / StartDungeonInternal + A12 准入检查）。
 * 请求：u16 副本 + u8 难度（0 普通 1 冒险 2 勇士 3 王者）+ u8 模式（A12：1 深渊，本实现按普通处理）。
 * 难度超过已解锁时按 C# 降到已解锁的最高难度；条件不符回 1:16 {0, 8}，疲劳不足回 1:16 {0, 0x16} + 1:15 {0, 0x16, 座位}（A12）。
 * 成功：1:16 {1} → 0:9 → 0:26 → 0:27 → 0:28 → 首个房间扣疲劳（0:36）→ 0:29 → 0:2 属性（健康度 100，隐藏虚弱图标）。
 * @param {Session} s
 * @param {number} dungeonId
 * @param {number} difficulty
 * @param {number} [mode=0]
 * @returns {boolean} 是否进入
 */

/** 2011 CN A12 tutorial.dgn is a 5x3 7-room dungeon (start 0,1; boss 3,0; maps 61000..61006). */
function buildA12TutorialInstance(def) {
  const specs = [
    { x: 0, y: 1, mapId: 61000, gateMask: 1,  start: true,  boss: false },
    { x: 1, y: 1, mapId: 61001, gateMask: 5,  start: false, boss: false },
    { x: 2, y: 1, mapId: 61002, gateMask: 5,  start: false, boss: false },
    { x: 3, y: 1, mapId: 61003, gateMask: 15, start: false, boss: false },
    { x: 3, y: 2, mapId: 61004, gateMask: 2,  start: false, boss: false },
    { x: 4, y: 1, mapId: 61005, gateMask: 4,  start: false, boss: false },
    { x: 3, y: 0, mapId: 61006, gateMask: 8,  start: false, boss: true  },
  ];
  let nextObjId = 100;
  const rooms = specs.map(sp => {
    const md = pvf.dungeons.map(sp.mapId);
    const alive = [];
    if (md && md.monsters) {
      let idx = 0;
      for (const m of Array.from(md.monsters)) {
        const role = Number(m.role) || 0;
        const si = m.spawnIndex != null ? Number(m.spawnIndex) : idx;
        alive.push({
          objId: nextObjId++,
          monsterId: Number(m.monsterId),
          level: Math.max(1, Number(m.level) || 1),
          role,
          spawnIndex: si,
          isBoss() { return this.role === 3; },
        });
        idx++;
      }
    }
    return {
      x: sp.x, y: sp.y, mapId: sp.mapId, gateMask: sp.gateMask,
      isStartRoom: sp.start, isBossRoom: sp.boss,
      aliveMonsters: alive, killedMonsters: [], destroyedObjects: [],
      visited: false, cleared: alive.length === 0,
      hasGate(dir) { return (this.gateMask & (1 << dir)) !== 0; },
      monster(id) { for (const m of this.aliveMonsters) if (m.objId === id) return m; return null; },
      killMonster(id) {
        for (let i = 0; i < this.aliveMonsters.length; i++) {
          if (this.aliveMonsters[i].objId === id) {
            const m = this.aliveMonsters.splice(i, 1)[0];
            this.killedMonsters.push(m);
            if (this.aliveMonsters.length === 0) this.cleared = true;
            return m;
          }
        }
        return null;
      },
      destroyObject(id) { if (this.destroyedObjects.indexOf(id) < 0) this.destroyedObjects.push(id); },
      isCleared() { return this.cleared || this.aliveMonsters.length === 0; },
      aliveCount() { return this.aliveMonsters.length; },
    };
  });
  return {
    dungeonId: 10000, difficulty: 0, basisLevel: 1,
    expIncreasingPoint: (def && def.expIncreasingPoint) || 0.1,
    gridWidth: 5, gridHeight: 3, startX: 0, startY: 1, bossX: 3, bossY: 0, hasBossRoom: true,
    rooms, cleared: false, startTimeMs: server.now, killCount: 0, totalScore: 0, currentX: 0, currentY: 1,
    roomKey(x, y) { return (y << 8) | x; },
    room(x, y) { for (const r of this.rooms) if (r.x === x && r.y === y) return r; return null; },
    startRoom() { return this.room(this.startX, this.startY); },
    bossRoom() { return this.room(this.bossX, this.bossY); },
    currentRoom() { return this.room(this.currentX, this.currentY); },
    clearedRoomCount() { let n = 0; for (const r of this.rooms) if (r.isCleared()) n++; return n; },
    elapsedSeconds() { return Math.max(0, Math.floor((server.now - this.startTimeMs) / 1000)); },
  };
}

/** 2011 CN A12 地下城精英怪晋升（DNF60A12-Server data/map_entities.cpp ApplyDungeonChampions）。
 *  读取 .dgn 的 [champion] 各难度数量（如 3 6 9 12 15），按公式 weighted = count * scale / 100、
 *  threshold = weighted * 100 / (w * h) 将房间内普通怪物随机晋升为精英（role=1），
 *  使 炉岩炭（#3171，[common champion drop item] 70%）正常掉落。 */
function applyDungeonChampions(inst, def, diff) {
  if (!inst || !def || !def.path) return;
  try {
    const raw = String(pvf.text(def.path) || '').replace(/\/\/[^\r\n]*/g, '');
    const m = raw.match(/\[champion\]([\s\S]*?)(?:\r?\n\[|$)/i);
    if (!m) return;
    const counts = m[1].trim().split(/\s+/).map(Number).filter(n => isFinite(n) && n >= 0);
    if (!counts.length) return;
    const dIdx = Math.max(0, Math.min(counts.length - 1, diff | 0));
    const configured = counts[dIdx];
    if (!(configured > 0)) return;
    const area = Math.max(1, (inst.gridWidth || 1) * (inst.gridHeight || 1));
    const scale = [100, 150, 250, 500][Math.max(0, Math.min(3, diff | 0))];
    const weighted = Math.floor(configured * scale / 100);
    const threshold = Math.floor(weighted * 100 / area);
    let promoted = 0;
    for (const room of Array.from(inst.rooms || [])) {
      if (room.isBossRoom || room.isStartRoom) continue;
      if (util.random(0, 99) >= threshold) continue;
      const cands = [];
      for (const mob of Array.from(room.aliveMonsters || [])) {
        if ((mob.role | 0) === 0 && !mob.isBoss()) cands.push(mob);
      }
      if (!cands.length) continue;
      const pick = cands[util.random(0, cands.length - 1)];
      pick.role = 1;
      promoted++;
    }
    log.info('A12 champion promotion dungeon=' + def.id + ' diff=' + diff + ' cfg=' + configured + ' thr=' + threshold + '% promoted=' + promoted);
  } catch (e) {
    log.warn('A12 champion promotion failed:', String(e));
  }
}

function enter(s, dungeonId, difficulty, mode) {
  const ch = s.ch;
  if (!ch || !dungeonId) return false;
  s.data.afterClearSelectOpened = false;
  clearNamedTimer(s, 'afterClear');
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1 && !party.isLeader(p, s)) return false; // A12：只有队长能选副本
  const tutId = tutorialId();
  const tutorial = dungeonId === tutId;
  let diff = Math.max(0, Math.min(3, difficulty | 0));
  if (diff > 0 && !tutorial && !s.isGm) {
    const max = maxDifficulty(ch, dungeonId);
    if (diff > max) {
      log.info('难度', diff, '超过已解锁', max, '，按 C# 降级');
      diff = max;
    }
  }
  const def = pvf.dungeons.get(dungeonId);
  const isTower = !!(def && def.isTower);
  const isAltar = !!(def && def.isAltar);
  if (!tutorial) {
    const bad = entryCheck(s, def, diff, mode | 0);
    if (bad) {
      s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(bad.code));
      if (bad.fatigue) s.reply(P.C2S.START_GAME, writer().u8(0).u8(0x16).u8(0));
      log.info('拒绝进入副本', dungeonId, '代码', bad.code);
      return false;
    }
  }
  const tower = isTower ? require('tower') : null;
  const inst = tutorial ? buildA12TutorialInstance(def)
    : (isTower ? tower.buildRunInstance(dungeonId, def) : pvf.dungeons.buildInstance(dungeonId, diff));
  if (!inst) {
    s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(0x08));
    log.warn('未知副本', dungeonId);
    return false;
  }
  if (!tutorial && !isTower && !isAltar) applyDungeonChampions(inst, def, diff);
  const ticketRows = tutorial ? [] : consumeTicket(s, def);

  s.reply(P.C2S.SELECT_DUNGEON, writer().u8(1));
  stopRewardTimers(s);
  const d = newRun(s, inst, def, dungeonId, diff, mode | 0, tutorial);
  if (isTower) {
    d.usesFatigue = false;
    d.towerFloor = 1;
    d.towerTotal = inst.towerTotal;
    d.towerMaps = inst.towerMaps;
    d.towerStage = 0;
  }
  if (isAltar) {
    d.usesFatigue = false;
    d.altar = true;
    d.altarMaxRounds = 15;
    d.altarCompletedRounds = 0;
    d.altarTotalMs = 0;
    d.altarNextObjId = 100;
  }
  s.data.dg = d;
  s.data.inDungeon = true;
  s.data.inSelect = false;
  require('town').leave(s);

  const followers = p && party.memberCount(p) > 1 ? party.otherSessions(p, s) : [];
  d.partyId = p ? p.id : 0;
  d.hostSlot = p && party.memberCount(p) > 1 ? p.leader : 0;
  d.followers = followers;

  // A12: send 0:3 USER_STATE(actor, 1) so client transitions to dungeon state
  s.notify(P.S2C.USER_STATE, writer().u8(1).u16(P.actorId(ch.id)).u8(1));
  sendPartyInfo(s);
  s.notify(N.HOST_INFO, writer().u8(d.hostSlot));
  if (isTower) {
    // 2011 CN A12 死亡之塔/迷妄之塔入场序列：0:3 → 0:9 → 0:26 → 0:154 (7字节) → 0:155 (第1层，无 0:27/0:28/0:29)
    if (ticketRows.length) require('inventory').sendDelta(s, ticketRows);
    s.notify(tower.N_TOWER_INFO, tower.buildTowerInfoBody(dungeonId, d.towerTotal));
    const floor1 = inst.startRoom();
    const seed = (d.startMs + 7919) >>> 0;
    s.notify(tower.N_TOWER_FLOOR, tower.buildStartMapBody(1, seed, floor1));
    sendStatsHideWeakness(s);
    log.info('A12 进入塔副本', dungeonId, '总层数', d.towerTotal, '第1层地图', floor1 ? floor1.mapId : 0, '实体数', floor1 ? floor1.aliveMonsters.length : 0);
    return true;
  }
  const actors = p && party.memberCount(p) > 1 ? party.actors(p) : null;
  s.notify(N.SELECTION_INFO, selectionBody(s, actors));
  const info = isAltar ? require('altar').dungeonInfoBody(d) : dungeonInfoBody(d);
  s.notify(isAltar ? require('altar').N_ALTAR_DUNGEON_INFO : N.DUNGEON_INFO, info);
  if (ticketRows.length) require('inventory').sendDelta(s, ticketRows);

  const start = inst.startRoom();
  if (!isAltar) consumeRoomFatigue(s, start);
  if (start) {
    inst.currentX = start.x;
    inst.currentY = start.y;
    if (isAltar) {
      const altar = require('altar');
      altar.loadRoom(s, start);
      const seed = (d.startMs + start.mapId * 31) >>> 0;
      s.notify(altar.N_ALTAR_START_MAP, altar.startMapBody(start, seed));
    } else {
      s.notify(N.START_MAP, enterRoomBody(start));
    }
  }
  if (!tutorial && dungeonId > 0 && dungeonId < 10000 && !ch.dungeons.has(dungeonId)) {
    ch.dungeons.put([dungeonId], { maxDifficulty: 0 });
  }
  sendStatsHideWeakness(s);
  // 组队：把进入序列转给队员（A12 party_dungeon，队员线程设置跟随状态）
  for (const sid of followers) {
    server.post(sid, 'dungeon', 'followEnter', s.id, {
      dungeonId, difficulty: diff, mode: mode | 0, tutorial, hostSlot: d.hostSlot, actors: actors || [],
      basisLevel: inst.basisLevel, expMult: inst.expIncreasingPoint, partyId: d.partyId,
      info: bytesToArray(info.toBytes()), room: start ? bytesToArray(enterRoomBody(start).toBytes()) : null,
      usesFatigue: d.usesFatigue, weaknessExempt: d.weaknessExempt,
    });
  }
  log.info('进入副本', dungeonId, '难度', diff, '房间数', inst.rooms.length, 'Boss', inst.bossX, inst.bossY, followers.length ? '队员 ' + followers.length : '');
  return true;
}

function bytesToArray(b) {
  const out = new Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b[i] & 0xFF;
  return out;
}

/** 新建运行状态对象。 */
function newRun(s, inst, def, dungeonId, diff, mode, tutorial) {
  return {
    active: true, dungeonId, difficulty: diff, mode, inst, tutorial,
    basisLevel: inst ? inst.basisLevel : 1, expMult: inst ? inst.expIncreasingPoint : 1,
    usesFatigue: tutorial ? false : (def ? !!def.usesFatigue : true),
    weaknessExempt: tutorial || (def ? !!def.weaknessExempt : false),
    tower: !!(def && def.isTower), towerConsumablesOnly: false, towerStage: 0,
    altar: !!(def && def.isAltar), altarKills: 0,
    bossKilled: false, clearSent: false, lastScore: 0, lastGrade: 0xFF, cards: null,
    drops: {}, roomDone: {}, dead: false, revivals: 0,
    partyId: 0, hostSlot: 0, leaderSid: 0, followers: [], rewardedClearQuests: {},
    startMs: server.now,
  };
}

/**
 * 首次进入房间扣 1 点疲劳（C# ConsumeRoomFatigueIfNeeded：room.visited 标记；教程与不耗疲劳的副本不扣），扣除后发 0:36 与差量 0:21。
 * @param {Session} s
 * @param {Room} room
 */
function consumeRoomFatigue(s, room) {
  const d = state(s);
  if (!room || room.visited) return;
  room.visited = true;
  if (!d || d.tutorial || !d.usesFatigue) return;
  const fatigue = require('fatigue');
  if (s.ch.fatigueUsed < fatigue.maxOf(s.ch)) {
    fatigue.consume(s, 1);
    require('quests').sendQuestList(s);
  }
}

/**
 * 队员线程：跟随队长进入副本（队长 enter 时 post）。队员不持有副本实例，战斗上报转发给队长线程（见 forwardToLeader）。
 * @param {Session} s 队员会话
 * @param {number} leaderSid 队长会话 id
 * @param {Object} o 进入参数
 */
function followEnter(s, leaderSid, o) {
  if (!s.ch) return;
  stopRewardTimers(s);
  const def = pvf.dungeons.get(o.dungeonId);
  const d = newRun(s, null, def, o.dungeonId, o.difficulty, o.mode, o.tutorial);
  d.leaderSid = leaderSid;
  d.partyId = o.partyId;
  d.hostSlot = o.hostSlot;
  d.basisLevel = o.basisLevel;
  d.expMult = o.expMult;
  d.usesFatigue = o.usesFatigue;
  d.weaknessExempt = o.weaknessExempt;
  d.visited = {};
  s.data.dg = d;
  s.data.inDungeon = true;
  s.data.inSelect = false;
  saveEntrance(s);
  require('town').leave(s);
  s.reply(P.C2S.SELECT_DUNGEON, writer().u8(1));
  require('party').publish(require('party').byId(o.partyId), 0, s.id);
  s.notify(N.HOST_INFO, writer().u8(o.hostSlot));
  const actors = o.actors && o.actors.length ? Array.from(o.actors) : null;
  s.notify(N.SELECTION_INFO, selectionBody(s, actors));
  s.notify(N.DUNGEON_INFO, o.info);
  if (o.room) {
    followerRoomFatigue(s, o.room[0], o.room[1]);
    s.notify(N.START_MAP, o.room);
  }
  sendStatsHideWeakness(s);
}

/** 队员首次进入某房间扣疲劳（队员线程）。 */
function followerRoomFatigue(s, x, y) {
  const d = state(s);
  if (!d || d.tutorial || !d.usesFatigue) return;
  if (!d.visited) d.visited = {};
  const k = roomKey(x, y);
  if (d.visited[k]) return;
  d.visited[k] = true;
  const fatigue = require('fatigue');
  if (s.ch.fatigueUsed < fatigue.maxOf(s.ch)) fatigue.consume(s, 1);
}

/**
 * 队员线程：队长换房后同步（0:26 + 1:48 + 0:29 + 可破坏物重放 + 0:225）。
 * @param {Session} s
 * @param {Object} o {x, y, host, room:number[], destroyed:number[], cleared:boolean}
 */
function followMove(s, o) {
  if (!active(s)) return;
  followerRoomFatigue(s, o.x, o.y);
  s.notify(N.HOST_INFO, writer().u8(o.host));
  s.reply(P.C2S.MOVE_MAP, writer().u8(1));
  s.notify(N.START_MAP, o.room);
  for (const id of o.destroyed || []) s.notify(N.DIE_MONSTER, deathNoDropBody(id));
  // A12: 0:225 is Altar START_MAP, do not send ROOM_CLEAR_GATE
}

/**
 * 队员把战斗相关上行包转给队长线程处理（在队长线程执行 dungeon.memberPacket）。
 * @param {Session} s 队员会话
 * @param {number} id 协议号
 * @param {PacketReader} pkt
 * @returns {boolean} 是否已转发（队员身份）
 */
function forwardToLeader(s, id, pkt) {
  const d = state(s);
  if (!d || !d.leaderSid) return false;
  const leader = server.session(d.leaderSid);
  if (!leader || leader.closed) return true;
  server.post(d.leaderSid, 'dungeon', 'memberPacket', s.id, id, bytesToArray(pkt.raw()));
  return true;
}

/**
 * 队长线程：处理队员转来的包（42 击杀、48 换房、46 拾取）。
 * @param {Session} s 队长会话
 * @param {number} memberSid 队员会话 id
 * @param {number} id 协议号
 * @param {number[]} raw 载荷
 */
function memberPacket(s, memberSid, id, raw) {
  if (!active(s)) return;
  const d = state(s);
  if (!d.followers || d.followers.indexOf(memberSid) < 0) return; // 只接受本次副本的队员
  const pkt = reader(raw);
  if (id === P.C2S.DIE_MONSTER) require('combat').dieMonster(s, pkt, memberSid);
  else if (id === P.C2S.MOVE_MAP) moveRoom(s, pkt.u8(), pkt.u8(), memberSid);
  else if (id === P.C2S.GET_ITEM) require('drops').pickup(s, pkt, memberSid);
}

// ============================================================================
// 40 加载完成 / 48 换房
// ============================================================================

/**
 * 40 FINISH_LOADING（C# DispatchPacket 40 分支）：回 1:40 {1}、0:30（GameState 2→3），当前房间已清且非 Boss 房时补 0:225。
 * @param {Session} s
 */
function finishLoading(s) {
  s.reply(P.C2S.FINISH_LOADING, writer().u8(1));
  // 2011 CN A12 0:30 (0x0043F848) reads u32 (4 bytes)
  s.notify(N.FINISH_LOADING, writer().u32(0));
  if (!active(s)) return;
  const room = currentRoom(s);
  if (room && room.isCleared() && !room.isBossRoom) {
    room.cleared = true;
    // A12: 0:225 is Altar START_MAP, do not send ROOM_CLEAR_GATE
  }
}

/**
 * 两个房间是否通过门相邻（A12 Handle_MOVE_MAP 拒绝非法移动；任一侧有朝向对方的门即可）。
 * dir：0 右 1 上 2 左 3 下。
 */
function adjacent(inst, from, to) {
  if (!from || !to) return false;
  if (from === to || (from.x === to.x && from.y === to.y)) return true;
  const dx = to.x - from.x, dy = to.y - from.y;
  let dir = -1, back = -1;
  if (dx === 1 && dy === 0) { dir = 0; back = 2; }
  else if (dx === -1 && dy === 0) { dir = 2; back = 0; }
  else if (dx === 0 && dy === -1) { dir = 1; back = 3; }
  else if (dx === 0 && dy === 1) { dir = 3; back = 1; }
  if (dir < 0) return false;
  return from.hasGate(dir) || to.hasGate(back);
}

/**
 * 48 MOVE_MAP（C# HandleDungeonMoveRoom）：请求 u8 x + u8 y。清空地面掉落、首次进入扣疲劳、0:26 {房主}、1:48 {1}、0:29、
 * 已破坏的可破坏物逐个重放 0:38（问题 #10：房间状态保存在副本实例，离开再回来不复活）、已清理的非 Boss 房 0:225。
 * 不相邻或房间不存在回 1:48 {0, 19}（A12）。
 * @param {Session} s
 * @param {number} x
 * @param {number} y
 * @param {number} [fromSid] 队员转发时为队员会话 id
 */
function moveRoom(s, x, y, fromSid) {
  const d = state(s);
  if (d && d.leaderSid) return; // 队员由 forwardToLeader 处理
  if (!active(s) || !d.inst) {
    s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(19));
    return;
  }
  if (d.tower) {
    require('tower').moveNextFloor(s);
    return;
  }
  const inst = d.inst;
  const room = inst.room(x, y);
  const cur = inst.currentRoom();
  if (!room || !adjacent(inst, cur, room)) {
    log.warn('非法换房', x, y, '当前', inst.currentX, inst.currentY);
    if (fromSid) { const m = server.session(fromSid); if (m) m.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(19)); }
    else s.reply(P.C2S.MOVE_MAP, writer().u8(0).u8(19));
    return;
  }
  d.drops = {};
  inst.currentX = room.x;
  inst.currentY = room.y;
  if (!d.altar) consumeRoomFatigue(s, room);
  const host = hostSlot(s);
  s.notify(N.HOST_INFO, writer().u8(host));
  s.reply(P.C2S.MOVE_MAP, writer().u8(1));
  if (d.altar) {
    const altar = require('altar');
    altar.loadRoom(s, room);
    const seed = (d.startMs + room.x * 7919 + room.mapId * 31) >>> 0;
    s.notify(altar.N_ALTAR_START_MAP, altar.startMapBody(room, seed));
    log.info('A12 祭坛换房 ->', room.x, room.y, 'mapId', room.mapId);
    return;
  }
  const body = enterRoomBody(room);
  s.notify(N.START_MAP, body);
  log.info('A12 MOVE_MAP ->', room.x, room.y, 'mapId', room.mapId, 'mobs', room.aliveMonsters.length);
  const destroyed = Array.from(room.destroyedObjects).map(Number);
  for (const id of destroyed) s.notify(N.DIE_MONSTER, deathNoDropBody(id));
  const cleared = room.isCleared() && !room.isBossRoom;
  if (cleared) {
    room.cleared = true;
    // A12: 0:225 is Altar START_MAP, do not send ROOM_CLEAR_GATE
  }
  if (d.followers && d.followers.length) {
    const o = { x: room.x, y: room.y, host, room: bytesToArray(body.toBytes()), destroyed, cleared };
    for (const sid of d.followers) server.post(sid, 'dungeon', 'followMove', o);
  }
}

// ============================================================================
// 进度持久化
// ============================================================================

/**
 * 通关记录（持久化到 character_dungeons）：clearCount +1、bestRank 取最高评分码、bestTimeMs 取最短，并按 C# SendClearDungeon
 * 规则解锁难度：普通通关 → 冒险；冒险 B（55）以上 → 勇士；勇士 S（85）以上 → 王者。
 * @param {Character} ch
 * @param {number} dungeonId
 * @param {number} difficulty
 * @param {number} rankGrade 评分码（30 F … 105 SSS）
 * @param {number} clearMs 通关耗时
 * @returns {{unlocked:boolean, maxDifficulty:number}}
 */
function recordClear(ch, dungeonId, difficulty, rankGrade, clearMs) {
  if (!(dungeonId > 0 && dungeonId < 10000)) return { unlocked: false, maxDifficulty: 0 };
  const row = ch.dungeons.get(dungeonId) || ch.dungeons.put([dungeonId], { maxDifficulty: 0, clearCount: 0, bestRank: 0, bestTimeMs: 0 });
  row.clearCount = (Number(row.clearCount) || 0) + 1;
  if (rankGrade > (Number(row.bestRank) || 0)) row.bestRank = rankGrade;
  const t = Math.max(0, Math.min(2147483647, Math.floor(clearMs)));
  if (t > 0 && (!(row.bestTimeMs > 0) || t < row.bestTimeMs)) row.bestTimeMs = t;
  let target = 0;
  if (difficulty === 0) target = 1;
  else if (difficulty === 1 && rankGrade >= 55) target = 2;
  else if (difficulty === 2 && rankGrade >= 85) target = 3;
  const cur = Number(row.maxDifficulty) || 0;
  if (target > cur) {
    row.maxDifficulty = target;
    return { unlocked: true, maxDifficulty: target };
  }
  return { unlocked: false, maxDifficulty: cur };
}

// ============================================================================
// 结束 / 回城
// ============================================================================

/**
 * 结束副本运行（不回城）：清 s.data.dg 与 inDungeon，停止翻牌定时器。队长结束时通知队员结束跟随。
 * @param {Session} s
 */
function endRun(s) {
  const d = state(s);
  stopRewardTimers(s);
  s.data.inDungeon = false;
  s.data.inSelect = false;
  if (d) d.active = false;
  s.data.dg = null;
  try { return require('inventory').clearTowerItems(s, false); } catch (e) { return 0; }
}

/**
 * 回到进入副本前的城镇（C# ReturnToSavedDungeonTown）：0:9 解散单人队伍（组队时改为发队伍信息）→ 角色位置改为 ch.lastDgn*（安全坐标）
 * → 0:24 进城（town.enterTown，含同区域玩家）→ 0:2 外观 → 0:2 属性 → 0:33 虚弱 → 0:36 疲劳 → 0:19 技能 → 0:13 背包 →
 * [0:5 难度列表] → 强制 0:21 → 0:136 解锁输入，之后重新加入城镇多人同步。
 * @param {Session} s
 * @param {boolean} sendClearList 是否发 0:5
 * @param {string} reason 日志
 */
function returnToTown(s, sendClearList, reason) {
  const ch = s.ch;
  if (!ch) return;
  endRun(s);
  // C# 只在 16 号重置该标志；回城后也要重置，否则之后在城镇再按 15 会被一直忽略
  s.data.afterClearSelectOpened = false;
  clearNamedTimer(s, 'afterClear');
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1) party.publish(p, 2, s.id);
  else sendDisbandParty(s);
  const v = pvf.towns.normalizeVillage(ch.lastDgnVillage || 1);
  const area = ch.lastDgnArea == null ? 2 : ch.lastDgnArea;
  const safe = pvf.towns.safeReturn(v, area, ch.lastDgnX || 565, ch.lastDgnY || 250);
  const town = require('town');
  town.enterTown(s, v, area, safe.x, safe.y, 5);
  s.notify(P.S2C.USER_STATE, writer().u8(1).u16(P.actorId(ch.id)).u8(0));
  require('charlist').send(s, 0);
  require('charstats').send(s);
  const fatigue = require('fatigue');
  fatigue.sendStamina(s, true);
  fatigue.sendFatigue(s);
  require('skills').sendSkillList(s);
  require('inventory').sendFull(s);
  const quests = require('quests');
  if (sendClearList) quests.sendDungeonList(s);
  quests.sendQuestList(s, true);
  s.notify(P.S2C.UNLOCK_INPUT);
  town.join(s);
  log.info('回城（' + reason + '）', v, area, safe.x, safe.y);
}

/**
 * 45 GIVEUP_GAME（C# HandleGiveUpDungeon）：回 1:45 {1}；6 级以上、非教程、Boss 未死、当前房间仍有怪物时虚弱降到 10（重启城镇恢复定时器），
 * 副本 [weakness exempt] 时不惩罚（A12）。然后回城。
 * @param {Session} s
 */
function giveUp(s) {
  s.reply(P.C2S.GIVEUP_GAME, writer().u8(1));
  const ch = s.ch;
  if (!ch) return;
  const d = state(s);
  if (d && d.leaderSid) {
    // 队员放弃：从队长的跟随列表移除
    server.post(d.leaderSid, 'dungeon', 'dropFollower', s.id);
  }
  let weak = false;
  if (active(s) && ch.level >= 6 && !d.tutorial && !d.bossKilled && !d.weaknessExempt) {
    const room = currentRoom(s);
    if (room && room.aliveCount() > 0) weak = true;
    if (d.leaderSid && d.memberRoomAlive) weak = true;
  }
  if (weak) {
    ch.stamina = 10;
    ch.staminaUpdatedAt = server.unix;
    require('fatigue').startTownTicker(s);
    log.info('放弃副本虚弱惩罚 stamina=10');
  }
  if (d && d.followers && d.followers.length) {
    for (const sid of d.followers) server.post(sid, 'dungeon', 'leaderLeft');
  }
  returnToTown(s, false, 'give-up');
}

/** 队长线程：移除跟随的队员。 */
function dropFollower(s, sid) {
  const d = state(s);
  if (!d || !d.followers) return;
  d.followers = d.followers.filter(x => x !== sid);
}

/** 队员线程：队长离开副本后，队员也回城（A12 partyReturnTogether 的简化）。 */
function leaderLeft(s) {
  if (!active(s)) return;
  returnToTown(s, false, 'leader-left');
}

/**
 * 75 EPLP_COMMAND（C# HandleDungeonAfterClearCmd）：请求 u8 动作（1 确认点击、2 仅悬停）+ u8 指令（0 再次挑战、1 选择其他地下城、2 返回城镇）。
 * 回 1:75 {1, 动作, 指令}；悬停不做处理。确认后：0/1 结束运行（1 再在 750ms 后打开地下城选择，问题 #8），2 在 1 秒后回城并发 0:5。
 * @param {Session} s
 * @param {number} action
 * @param {number} cmd
 */
function afterClear(s, action, cmd) {
  s.reply(P.C2S.EPLP_COMMAND, writer().u8(1).u8(action).u8(cmd));
  if (action !== 1) return;
  stopRewardTimers(s);
  const d = state(s);
  if (d && d.followers && d.followers.length && cmd === 2) {
    for (const sid of d.followers) server.post(sid, 'dungeon', 'leaderLeft');
  }
  if (cmd === 0 || cmd === 1) {
    const clearedTower = endRun(s);
    if (clearedTower > 0) require('inventory').sendFull(s);
    if (cmd === 1) {
      s.data.afterClearSelectOpened = false;
      setNamedTimer(s, 'afterClear', () => {
        if (s.data.inDungeon || s.data.afterClearSelectOpened) return;
        openSelect(s);
        s.data.afterClearSelectOpened = true;
        log.info('通关后打开地下城选择（cmd=1）');
      }, 750);
    }
    return;
  }
  setNamedTimer(s, 'eplpReturn', () => returnToTown(s, true, 'after-clear'), 1000);
}

module.exports = {
  N, DROP_OBJ_START, tutorialId, state, active, currentRoom, roomKey, runInfo, canUseItem,
  sendToRun, relayExcept, hostSlot, sendPartyInfo, sendDisbandParty, selectionBody, dungeonInfoBody, enterRoomBody, deathNoDropBody,
  roomClearBody, sendStatsHideWeakness, setNamedTimer, clearNamedTimer, stopRewardTimers,
  worldmapRequirements, questAccess, maxDifficulty, entryCheck, openSelect, saveEntrance, leaveSelect, enter,
  consumeRoomFatigue, followEnter, followMove, forwardToLeader, memberPacket, finishLoading, adjacent, moveRoom,
  recordClear, endRun, returnToTown, giveUp, dropFollower, leaderLeft, afterClear, bytesToArray,
};


