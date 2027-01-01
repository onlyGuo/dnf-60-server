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
  //   + u8 titleIdx(0) + u32 titleLen(0) + u8 seatFlag(0) + u8 maxMembers(4) + u16 dungeonIdx(0xFFFF) + u8 dungeonDiff(0)
  //   + 4×(u16 actorId, u8 sex/state) + u8 seatFlag(0) + u8 leaderSeat(0)  = 29 bytes
  const w = writer().u16(1).u16(1).u8(0)
    .u8(0).u32(0).u8(0).u8(4).u16(0xFFFF).u8(0);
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
  const sx = (d.inst && d.inst.sealX != null ? d.inst.sealX : 0xFF) & 0xFF;
  const sy = (d.inst && d.inst.sealY != null ? d.inst.sealY : 0xFF) & 0xFF;
  return writer().u16(d.dungeonId).u8(d.difficulty).u8((d.mazeIndex || 0) & 0xFF)
    .u8(d.inst.bossX & 0xFF).u8(d.inst.bossY & 0xFF).u8(sx).u8(sy).u8(0).u8(0);
}

/**
 * 0:29 进入房间（C# SendEnterRoom，DNF_test.exe 12 字节怪物行）：u8 x + u8 y + u32 种子 12345 + u8 深渊难度 0 +
 * u8 房间模式（1 首访/未清、2 已清）+ u16 地图 + u8 怪物数 + N×(u16 0, u8 精英, u8 刷怪序号, u16 objId, u16 怪物, u8 等级,
 * u8 角色 0..3, u8 藏在可破坏物 0, u8 可破坏物序号 0) + u8 对象数 0 + u8 深渊召唤 0。怪物按刷怪序号排序。
 * @param {Room} room
 * @returns {PacketWriter}
 */
function enterRoomBody(room, revisit, objectDrops) {
  // 2011 CN A12 0:29 (0x0044E030): mode=0 表示重访已进入过的房间（仅 8 字节，客户端保留已死怪物与已破坏建筑等状态）
  if (revisit) {
    return writer().u8(room.x).u8(room.y).u32(12345).u8((room.hellDifficulty || 0) & 0xFF).u8(0);
  }
  // 2011 CN A12 0:29 (0x0044E030): 14-byte monster row (u16 hellWave, u32 placementIdx, u16 objId, u16 tplId, u8 lv, u8 kindOrRole, u8 hid, u8 hidIdx)
  const mobs = Array.from(room.aliveMonsters).sort((a, b) => a.spawnIndex - b.spawnIndex);
  const apcs = room.apcs ? Array.from(room.apcs).sort((a, b) => a.spawnIndex - b.spawnIndex) : [];
  const all = mobs.concat(apcs).slice(0, 250);
  const hellDiff = (room.hellDifficulty || 0) & 0xFF;
  const hellFlag = room.hellEnabled ? 1 : 0;
  const w = writer().u8(room.x).u8(room.y).u32(12345).u8(hellDiff).u8(room.cleared ? 2 : 1).u16(room.mapId).u8(all.length);
  for (const m of all) {
    const hw = m.hellWave || 0;
    const hid = hw > 0 ? 1 : 0;
    w.u16(hw).u32(m.spawnIndex >>> 0).u16(m.objId).u16(m.monsterId)
      .u8(Math.max(1, Math.min(255, m.level))).u8(monsterKindOf(room, m)).u8(hid).u8(0);
  }
  // 2011 CN A12 0:29 (0x0044E5B8): u8 count + N×(u8 binding, u16 uid, u32 itemId, u32 addInfo, u16 dur, u8 upg, u16 upgVal) + u8 hellEnabled
  const dropsList = objectDrops && objectDrops.length ? objectDrops.slice(0, 250) : [];
  w.u8(dropsList.length);
  for (const o of dropsList) {
    const addInfo = (o.itemId === 0 || !(o.durability > 0)) ? (o.count >>> 0) : 0;
    w.u8(o.binding & 0xFF).u16(o.obj & 0xFFFF).u32(o.itemId >>> 0)
      .u32(addInfo >>> 0).u16((o.durability || 0) & 0xFFFF).u8(0).u16(0);
  }
  w.u8(hellFlag);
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
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1 && !party.isLeader(p, s)) {
    s.reply(P.C2S.START_GAME, writer().u8(0).u8(0x15));
    return;
  }
  if (ch.tutorialDone && !s.data.inDungeon) saveEntrance(s);
  s.reply(P.C2S.START_GAME, writer().u8(0).u8(0x15));
  if (!ch.tutorialDone) return;
  s.data.inSelect = true;
  require('town').leave(s, p);
  if (p && party.memberCount(p) > 1) {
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

function selectionEnded(s, partyId, leaderSid) {
  const sel = s.data.partySelect;
  if (!s.ch || !sel || sel.cid !== s.ch.id || sel.partyId !== partyId || sel.leaderSid !== leaderSid ||
    active(s) || !s.data.inSelect) return;
  returnToTown(s, false, 'party-left-select');
}

/**
 * 142 离开地下城选择（C# HandleLeaveDungeonSelect）：回到进图前的城镇区域。副本进行中忽略（A12）。
 * @param {Session} s
 */
function leaveSelect(s) {
  if (!s.ch) return;
  if (active(s)) return;
  stopRewardTimers(s);
  const sel = s.data.partySelect;
  if (sel) {
    const p = require('party').of(s);
    if (p && p.id === sel.partyId) {
      for (const m of p.members) if (m && m.sid !== s.id) server.post(m.sid, 'dungeon', 'selectionEnded', sel.partyId, sel.leaderSid);
    }
  }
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

const _mapMonsterLevelsCache = {};

/** 解析 .map [monster] 的 (relativeLevel, levelParameter)（对齐 A12 monster_level.h / dungeon_data.cpp:190-227）。 */
function mapMonsterLevelRows(mapId) {
  if (_mapMonsterLevelsCache[mapId]) return _mapMonsterLevelsCache[mapId];
  const rows = {};
  try {
    const mdef = pvf.dungeons.map(mapId);
    if (!mdef || !mdef.path) return rows;
    const lines = String(pvf.text(mdef.path) || '').split(/\r?\n/);
    let inMonster = false;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\/\/.*$/, '').trim();
      if (!line) continue;
      if (/^\[\/monster\]/i.test(line)) { inMonster = false; continue; }
      if (inMonster) {
        if (line[0] === '[') { inMonster = false; i--; continue; }
        const p = line.split(/\s+/);
        if (p.length >= 5) {
          const mob = parseInt(p[0], 10);
          const rel = parseInt(p[1], 10);
          const param = parseInt(p[2], 10);
          if (isFinite(mob) && mob >= 0 && mob <= 65535 && isFinite(rel) && isFinite(param)) {
            rows[idx] = { mob, relative: rel !== 0, param };
          }
        }
        idx++;
        continue;
      }
      if (/^\[monster\]$/i.test(line)) inMonster = true;
    }
  } catch (e) {
    log.warn('解析地图怪物等级失败 mapId=' + mapId + ':', String(e));
  }
  _mapMonsterLevelsCache[mapId] = rows;
  return rows;
}

/**
 * 兼容旧版 jar（DungeonCatalog 曾误把 .map 第 2/3 列当 team/minDiff 并钳制到 .mob [level] 下限）：
 * 按 A12 ResolveMapMonsterLevel(basisLevel, relative, param) 修正每个房间的怪物等级。
 */
function applyMapMonsterLevels(inst, def) {
  if (!inst || !def) return 0;
  const basis = Math.max(1, (inst.basisLevel || def.basisLevel || 1) | 0);
  let fixed = 0;
  for (const room of Array.from(inst.rooms || [])) {
    const rows = mapMonsterLevelRows(room.mapId);
    for (const mob of Array.from(room.aliveMonsters || [])) {
      const row = rows[mob.spawnIndex];
      if (!row || row.mob !== mob.monsterId) continue;
      const lv = row.relative ? (basis + row.param) : row.param;
      if (lv >= 1 && lv <= 255 && mob.level !== lv) {
        mob.level = lv;
        fixed++;
      }
    }
  }
  if (fixed > 0) log.info('A12 monster levels corrected dungeon=' + def.id + ' basis=' + basis + ' fixed=' + fixed);
  return fixed;
}

const _apcLevelCache = {};
const _mapStartAreaCache = {};
let _hellPartyCache = null;
let _hellWorldCache = null;

/** 解析 etc/hellparty.etc 的 [difficulty] 与 [group]（对齐 A12 data/hell_party.cpp ReadHellGroups）。 */
function hellPartyData() {
  if (_hellPartyCache) return _hellPartyCache;
  const rules = {};
  const groups = {};
  try {
    const raw = String(pvf.text('etc/hellparty.etc') || '').replace(/\/\/[^\r\n]*/g, '');
    const dm = raw.match(/\[difficulty\]\s*\d+([\s\S]*?)\[\/difficulty\]/i);
    if (dm) {
      const re = /`([A-E])`\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/gi;
      let m;
      while ((m = re.exec(dm[1])) !== null) {
        const grade = m[1].toUpperCase().charCodeAt(0) - 64; // A=1..E=5
        rules[grade] = {
          drops: parseInt(m[2], 10),
          exp: parseInt(m[3], 10),
          randomWeight: parseInt(m[4], 10),
          paidWeight: parseInt(m[5], 10),
        };
      }
    }
    const gre = /\[group index\]\s*(\d+)\s*\[group\]\s*`([A-E])`([\s\S]*?)\[\/group\]/gi;
    let gm;
    while ((gm = gre.exec(raw)) !== null) {
      const gid = parseInt(gm[1], 10);
      const grade = gm[2].toUpperCase().charCodeAt(0) - 64;
      const nums = gm[3].trim().split(/\s+/).map(x => parseInt(x, 10)).filter(x => isFinite(x));
      const members = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        if (nums[i] > 0) members.push({ id: nums[i], isApc: nums[i + 1] !== 0 });
      }
      if (gid > 0 && members.length) groups[gid] = { diff: grade, members };
    }
  } catch (e) {
    log.warn('解析 etc/hellparty.etc 失败:', String(e));
  }
  _hellPartyCache = { rules, groups };
  return _hellPartyCache;
}

/** 读取 worldmap/*.wdm 的深渊配置（[hell dungeon] / [item condition] 门票）。对齐 A12 ReadHellEntry。 */
function hellWorldInfo(dungeonId) {
  if (!_hellWorldCache) {
    const map = {};
    try {
      const lst = pvf.lst('worldmap/worldmap.lst') || {};
      for (const k of Object.keys(lst)) {
        const p = String(lst[k]);
        const path = p.indexOf('/') >= 0 ? p : 'worldmap/' + p;
        const raw = String(pvf.text(path) || '').replace(/\/\/[^\r\n]*/g, '');
        if (!/\[hell dungeon\]\s*1\b/i.test(raw)) continue;
        const dm = raw.match(/\[dungeon\]([\s\S]*?)\[\/dungeon\]/i);
        const im = raw.match(/\[item condition\]([\s\S]*?)\[\/item condition\]/i);
        if (!dm || !im) continue;
        const dNums = dm[1].trim().split(/\s+/).map(x => parseInt(x, 10)).filter(x => isFinite(x));
        const iNums = im[1].trim().split(/\s+/).map(x => parseInt(x, 10)).filter(x => isFinite(x));
        const costs = [];
        for (let i = 0; i + 1 < iNums.length; i += 2) {
          if (iNums[i] > 0 && iNums[i + 1] > 0) costs.push({ itemId: iNums[i], count: iNums[i + 1] });
        }
        if (!costs.length) continue;
        for (let i = 0; i + 1 < dNums.length; i += 2) {
          const dg = dNums[i];
          if (dg > 0 && !map[dg]) map[dg] = { costs };
        }
      }
    } catch (e) {
      log.warn('解析 worldmap 深渊配置失败:', String(e));
    }
    _hellWorldCache = map;
  }
  return _hellWorldCache[dungeonId] || null;
}

/** 从 .dgn 与所选迷宫读取深渊封印房信息：[seal door map index] / [seal door pos]。 */
function readHellSeal(def, mazeRaw) {
  if (!def || !def.path) return null;
  const full = String(pvf.text(def.path) || '').replace(/\/\/[^\r\n]*/g, '');
  if (!/\[hell dungeon\]\s*1\b/i.test(full)) return null;
  const src = String(mazeRaw || '').replace(/\/\/[^\r\n]*/g, '');
  const mm = src.match(/\[seal door map index\]\s*(\d+)/i) || full.match(/\[seal door map index\]\s*(\d+)/i);
  const pm = src.match(/\[seal door pos\]\s*(\d+)\s+(\d+)/i) || full.match(/\[seal door pos\]\s*(\d+)\s+(\d+)/i);
  if (!mm || !pm) return null;
  const sealMap = parseInt(mm[1], 10);
  const sealX = parseInt(pm[1], 10);
  const sealY = parseInt(pm[2], 10);
  if (!(sealMap > 0 && sealX >= 0 && sealY >= 0)) return null;
  return { sealMap, sealX, sealY };
}

/** 按 A12 SelectHellDifficulty 选择深渊难度（1=A 40%, 2=B 60%）。 */
function rollHellDifficulty(paid) {
  const { rules } = hellPartyData();
  const entries = Object.keys(rules).map(k => ({ d: Number(k), w: paid ? rules[k].paidWeight : rules[k].randomWeight }))
    .filter(e => e.w > 0);
  if (!entries.length) return 2;
  const total = entries.reduce((a, b) => a + b.w, 0);
  let r = util.random(1, total);
  for (const e of entries) {
    if (r <= e.w) return e.d;
    r -= e.w;
  }
  return entries[0].d;
}

/** 解析封印房 [special passive object] 的 `[hellparty]` 波次并追加深渊怪/APC（对齐 A12 PrepareHellRoom）。 */
function appendHellWaves(mapId, basis, alive, nextObjIdRef, hellDiff) {
  const md = pvf.dungeons.map(mapId);
  if (!md || !md.path) return 0;
  const raw = String(pvf.text(md.path) || '').replace(/\/\/[^\r\n]*/g, '');
  const hm = raw.match(/`\[hellparty\]`([\s\S]*?)`\[\/hellparty\]`/i);
  if (!hm) return 0;
  const nums = hm[1].trim().split(/\s+/).map(x => parseInt(x, 10)).filter(x => isFinite(x));
  const { rules, groups } = hellPartyData();
  const waves = {};
  for (let i = 0; i + 2 < nums.length; i += 3) {
    const gid = nums[i], wt = nums[i + 1], wave = nums[i + 2];
    const g = groups[gid];
    if (!g || g.diff !== hellDiff || wt <= 0 || wave < 1 || wave > 9) continue;
    if (!waves[wave]) waves[wave] = [];
    waves[wave].push({ gid, wt, members: g.members });
  }
  const waveKeys = Object.keys(waves).map(Number).sort((a, b) => a - b);
  if (!waveKeys.length) {
    // 若当前难度在该图无匹配组，回退到任意有配置的组，避免空深渊柱
    for (let i = 0; i + 2 < nums.length; i += 3) {
      const gid = nums[i], wt = nums[i + 1], wave = nums[i + 2];
      const g = groups[gid];
      if (!g || wt <= 0 || wave < 1 || wave > 9) continue;
      if (!waves[wave]) waves[wave] = [];
      waves[wave].push({ gid, wt, members: g.members });
    }
  }
  const finalWaves = Object.keys(waves).map(Number).sort((a, b) => a - b);
  const rule = rules[hellDiff] || { drops: 4, exp: 3 };
  let placement = alive.length;
  let added = 0;
  for (const wave of finalWaves) {
    const choices = waves[wave];
    const total = choices.reduce((a, b) => a + b.wt, 0);
    if (total <= 0) continue;
    let roll = util.random(1, total);
    let pick = choices[0];
    for (const c of choices) {
      if (roll <= c.wt) { pick = c; break; }
      roll -= c.wt;
    }
    for (const mem of pick.members) {
      if (alive.length >= 250) break;
      alive.push({
        objId: nextObjIdRef.v++,
        monsterId: mem.id,
        level: Math.max(1, Math.min(255, basis)),
        kind: mem.isApc ? 5 : 0,
        role: 0,
        camp: 100,
        hellWave: wave,
        hellGroup: pick.gid,
        hellExp: rule.exp,
        hellDrops: rule.drops,
        spawnIndex: placement++,
        isBoss() { return false; },
      });
      added++;
    }
    log.info('A12 hell group map=' + mapId + ' diff=' + hellDiff + ' wave=' + wave + ' group=' + pick.gid + ' members=' + pick.members.length);
  }
  return added;
}

function apcLevelOf(tplId) {
  if (_apcLevelCache[tplId] != null) return _apcLevelCache[tplId];
  let lv = 1;
  try {
    const lst = pvf.lst('aicharacter/aicharacter.lst') || {};
    let path = lst[tplId] || lst[String(tplId)];
    if (path) {
      path = String(path).toLowerCase().replace(/\\/g, '/');
      if (path.indexOf('/') < 0) path = 'aicharacter/' + path;
      const raw = String(pvf.text(path) || '').replace(/\/\/[^\r\n]*/g, '');
      const sec = raw.match(/\[minimum info\]([\s\S]*?)(?:\r?\n\[|$)/i);
      if (sec) {
        const toks = sec[1].trim().split(/\s+/).filter(Boolean);
        // name(0) job(1) growType(2) secondGrow(3) visGrow(4) level(5)
        const n = parseInt(toks[5], 10);
        if (isFinite(n) && n >= 1 && n <= 255) lv = n;
      }
    }
  } catch (e) {
    log.warn('读取 APC 等级失败 id=' + tplId + ':', String(e));
  }
  _apcLevelCache[tplId] = lv;
  return lv;
}

// ---------------------------------------------------------------------------
// 普通副本走 Java pvf.dungeons.buildInstance，它只解析 .map 的 [monster]，
// 不解析 [ai character]。这里按地图原始段落补齐敌方 APC（如神殿外围 3016 的
// 21400 罗特斯的傀儡），并给注入的 Java Monster 提供 kind 分类。
// ---------------------------------------------------------------------------
const _mapAiEntryCache = {};

function enemyAiEntriesOf(mapId) {
  if (_mapAiEntryCache[mapId]) return _mapAiEntryCache[mapId];
  const out = [];
  try {
    const md = pvf.dungeons.map(mapId);
    if (md && md.path) {
      const raw = String(pvf.text(md.path) || '').replace(/\/\/[^\r\n]*/g, '');
      const am = raw.match(/(?:^|\n)\s*\[ai character\]([\s\S]*?)\[\/ai character\]/i);
      if (am) {
        for (const ln of am[1].split(/\r?\n/)) {
          const s = ln.trim();
          if (!s) continue;
          const mm = s.match(/^(\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+`(\[[^\]]+\])`\s+`(\[[^\]]+\])`/i);
          if (!mm) continue;
          const tplId = parseInt(mm[1], 10);
          if (!(tplId > 0 && tplId <= 65535)) continue;
          const campTag = mm[5].toLowerCase();
          // [character] 是友方；其余为敌方/中立，可被攻击并计入清房。
          if (campTag === '[character]') continue;
          let kind = 5;
          const kt = mm[6].toLowerCase();
          if (kt === '[boss]') kind = 8;
          else if (kt === '[super champion]') kind = 7;
          else if (kt === '[champion]') kind = 6;
          out.push({ tplId, kind, role: kind - 5, x: parseInt(mm[2], 10), y: parseInt(mm[3], 10) });
        }
      }
    }
  } catch (e) {
    log.warn('解析地图 [ai character] 失败 mapId=' + mapId + ':', String(e));
  }
  _mapAiEntryCache[mapId] = out;
  return out;
}

/** 怪物在 0:29 中应使用的 kind（5..8=APC 类，0..3=普通/Boss 角色）。 */
function monsterKindOf(room, m) {
  if (!m) return 0;
  if (m.kind !== undefined && m.kind !== null) return m.kind | 0;
  if (room) {
    const es = enemyAiEntriesOf(room.mapId);
    for (const e of es) {
      if (e.tplId === m.monsterId && e.x === m.x && e.y === m.y) return e.kind;
    }
  }
  return m.role | 0;
}

/**
 * 给 Java 构建的普通副本房间补入被忽略的敌方 [ai character] APC。
 * JS buildQuestMazeInstance 生成的房间已有 apcs 字段并自带这些实体，跳过以免重复。
 * @returns {number} 新增的 APC 数量
 */
function injectEnemyAiCharacters(inst) {
  if (!inst) return 0;
  let added = 0;
  for (const room of Array.from(inst.rooms || [])) {
    if (room.apcs !== undefined) continue; // 已由 JS 任务迷宫构造器处理
    const entries = enemyAiEntriesOf(room.mapId);
    for (const e of entries) {
      if (room.aliveCount() >= 250) break;
      let exists = false;
      for (const m of Array.from(room.aliveMonsters)) {
        if (m.monsterId === e.tplId && m.x === e.x && m.y === e.y) { exists = true; break; }
      }
      if (exists) continue;
      room.addMonster(e.tplId, apcLevelOf(e.tplId), e.role, e.x, e.y);
      added++;
    }
  }
  return added;
}

function mapHasStartArea(mapId) {
  if (_mapStartAreaCache[mapId] != null) return _mapStartAreaCache[mapId];
  let ok = false;
  try {
    const md = pvf.dungeons.map(mapId);
    if (md && md.path) {
      const raw = String(pvf.text(md.path) || '').replace(/\/\/[^\r\n]*/g, '');
      const m = raw.match(/\[dungeon start area\]\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/i);
      ok = !!(m && parseInt(m[3], 10) > 0);
    }
  } catch (e) {}
  _mapStartAreaCache[mapId] = ok;
  return ok;
}

/** 切分 .dgn 中的 [maze info] 块（对齐 A12 dungeon_routes.cpp SelectDungeonMaze）。 */
function splitDungeonMazes(source) {
  const src = String(source || '');
  const idx = [];
  const re = /\[maze info\]/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    // 跳过行内注释 // ... [maze info]
    const ls = src.lastIndexOf('\n', m.index) + 1;
    const prefix = src.slice(ls, m.index);
    if (prefix.indexOf('//') >= 0) continue;
    idx.push(m.index);
  }
  if (!idx.length) return [];
  const common = src.slice(0, idx[0]);
  const out = [];
  for (let i = 0; i < idx.length; i++) {
    const end = i + 1 < idx.length ? idx[i + 1] : src.length;
    out.push({ index: i, raw: src.slice(idx[i], end), text: common + '\n' + src.slice(idx[i], end) });
  }
  return out;
}

/**
 * 若当前角色有匹配 [quest connection] 0 <questId> <minDiff> 的进行中任务迷宫（如 龙人之塔 4307 G.S.D亲自出马 王者级），
 * 返回 { index, raw, text, questId }；否则返回 null（走原有默认逻辑）。
 */
function selectQuestMaze(ch, def, diff) {
  if (!ch || !def || !def.path) return null;
  try {
    const mazes = splitDungeonMazes(pvf.text(def.path));
    if (mazes.length <= 1) return null;
    const active = {};
    for (const r of require('quests').activeRows(ch)) {
      if (Number(r.progress)) active[Number(r.questId)] = true;
    }
    const matched = [];
    for (const mz of mazes) {
      const raw = mz.raw.replace(/\/\/[^\r\n]*/g, '');
      const qc = raw.match(/\[quest connection\]\s+(-?\d+)\s+(\d+)\s+(-?\d+)/i);
      if (!qc) continue;
      const type = parseInt(qc[1], 10);
      const qid = parseInt(qc[2], 10);
      const minDiff = parseInt(qc[3], 10);
      if (type === 0 && active[qid] && (minDiff < 0 || diff >= minDiff)) {
        matched.push({ index: mz.index, raw, text: mz.text, questId: qid });
      }
    }
    if (!matched.length) return null;
    return matched[util.random(0, matched.length - 1)];
  } catch (e) {
    log.warn('选择任务迷宫失败 dungeon=' + def.id + ':', String(e));
    return null;
  }
}

/**
 * 若当前角色有匹配 [appear map] <dungeonId> -1 <mapId> <chance> 的进行中任务（如 118/4601 行踪不明的罗莉安 → 1614），
 * 按概率返回 { questId, mapId, chance }；否则返回 null。对齐 A12 dungeon_routes.cpp BuildQuestRoom。
 */
function pickQuestAppearRule(ch, def) {
  if (!ch || !def) return null;
  try {
    for (const r of require('quests').activeRows(ch)) {
      if (!Number(r.progress)) continue;
      const q = pvf.quests.get(r.questId);
      if (!q || !q.path) continue;
      const raw = String(pvf.text(q.path) || '').replace(/\/\/[^\r\n]*/g, '');
      const am = raw.match(/\[appear map\]([\s\S]*?)(?:\r?\n\[|$)/i);
      if (!am) continue;
      const nums = am[1].trim().split(/\s+/).map(n => parseInt(n, 10)).filter(n => isFinite(n));
      if (nums.length !== 4) continue;
      if (nums[0] !== def.id || nums[1] !== -1) continue;
      const mapId = nums[2], chance = nums[3];
      if (!(mapId >= 1 && mapId <= 65535 && chance >= 0 && chance <= 100)) continue;
      if (util.random(0, 99) < chance) {
        return { questId: Number(r.questId), mapId, chance };
      }
    }
  } catch (e) {
    log.warn('检查任务出现房失败 dungeon=' + def.id + ':', String(e));
  }
  return null;
}

/** 解析单个 [maze info] 块并构建兼容 buildA12TutorialInstance 的副本实例（含 [map specification]、[appear map]、深渊封印房与 [ai character] APC）。 */
function buildQuestMazeInstance(def, diff, maze, appearRule, hellSpec) {
  const raw = maze.raw;
  const sm = raw.match(/\[size\]\s+(\d+)\s+(\d+)/i);
  if (!sm) return null;
  const w = parseInt(sm[1], 10), h = parseInt(sm[2], 10);
  if (!(w > 0 && h > 0)) return null;
  const gm = raw.match(/\[greed\]\s*`([^`]+)`/i);
  if (!gm) return null;
  // .dgn [greed] 每格 2 个字母（如 JJNNEEAA），行内可能无空格
  const cells = gm[1].replace(/\s+/g, '').match(/.{2}/g) || [];
  if (cells.length < w * h) return null;
  const maskOf = (x, y) => {
    const code = String(cells[y * w + x] || 'AA').toUpperCase();
    const n = code.charCodeAt(0) - 65;
    return n >= 0 && n <= 15 ? n : 0;
  };
  const parsePairs = (tag) => {
    const re = new RegExp('\\[' + tag + '\\]([\\s\\S]*?)\\[\\/' + tag + '\\]', 'i');
    const m = raw.match(re);
    if (!m) return [];
    const nums = m[1].trim().split(/\s+/).map(n => parseInt(n, 10)).filter(n => isFinite(n));
    const out = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      if (nums[i] >= 0 && nums[i + 1] >= 0) out.push({ x: nums[i], y: nums[i + 1] });
    }
    return out;
  };
  const starts = parsePairs('start map');
  const bosses = parsePairs('boss map');
  if (!starts.length) return null;
  const sIdx = util.random(0, starts.length - 1);
  const start = starts[sIdx];
  const hasBoss = bosses.length > 0;
  let boss = hasBoss ? bosses[sIdx < bosses.length ? sIdx : util.random(0, bosses.length - 1)] : null;
  if (boss && boss.x === start.x && boss.y === start.y && bosses.length > 1) {
    for (const p of bosses) if (p.x !== start.x || p.y !== start.y) { boss = p; break; }
  }
  // A12 BuildQuestRoom (dungeon_routes.cpp:161-175): 若有 [appear map] 规则且候选 Boss 房 >= 2，选相邻的另一个 Boss 候选格作为任务房
  let appearCell = null;
  if (appearRule && hasBoss && bosses.length >= 2) {
    const bIdx = bosses.findIndex(p => p.x === boss.x && p.y === boss.y);
    if (bIdx >= 0) {
      const alt = bIdx + 1 < bosses.length ? bosses[bIdx + 1] : bosses[bIdx - 1];
      if (alt.x !== start.x || alt.y !== start.y) {
        appearCell = { x: alt.x, y: alt.y, mapId: appearRule.mapId, questId: appearRule.questId };
      }
    }
  }
  const parseSpecs = (tag) => {
    const map = {};
    const re = new RegExp('\\[' + tag + '\\]([\\s\\S]*?)\\[\\/' + tag + '\\]', 'gi');
    let m;
    while ((m = re.exec(raw)) !== null) {
      const nums = m[1].trim().split(/\s+/).map(n => parseInt(n, 10)).filter(n => isFinite(n));
      if (nums.length >= 3) {
        const key = nums[0] + ',' + nums[1];
        if (!map[key]) map[key] = [];
        for (let k = 2; k < nums.length; k++) if (nums[k] > 0) map[key].push(nums[k]);
      }
    }
    return map;
  };
  const mapSpecs = parseSpecs('map specification');
  const bossSpecs = parseSpecs('boss map specification');
  const pool = Array.from(pvf.dungeons.mapPool(def.id) || []);
  const normalPool = pool.filter(m => !m.isBossMap);
  const bossPool = pool.filter(m => m.isBossMap);
  const pickMap = (candPool, req, isStart, isBoss, used) => {
    if (!candPool.length) return null;
    for (let tier = 0; tier < 5; tier++) {
      const cands = [];
      for (const m of candPool) {
        if (isBoss && m.monsters.length === 0 && tier < 4) continue;
        const unused = !used[m.id];
        const exact = m.capableGateMask === req;
        const sup = (m.capableGateMask & req) === req;
        const startOk = !isStart || mapHasStartArea(m.id);
        if (tier === 0 && unused && exact && startOk) cands.push(m);
        else if (tier === 1 && unused && sup && startOk) cands.push(m);
        else if (tier === 2 && unused && exact) cands.push(m);
        else if (tier === 3 && sup) cands.push(m);
        else if (tier === 4) cands.push(m);
      }
      if (cands.length) return cands[util.random(0, cands.length - 1)];
    }
    return candPool[0];
  };
  const basis = Math.max(1, (def.basisLevel || 1) | 0);
  const used = {};
  const rooms = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gate = maskOf(x, y);
      const isStart = x === start.x && y === start.y;
      const isBoss = hasBoss && x === boss.x && y === boss.y;
      if (gate === 0 && !isStart && !isBoss) continue;
      const key = x + ',' + y;
      const specList = isBoss && bossSpecs[key] ? bossSpecs[key] : mapSpecs[key];
      let chosen = null;
      const isSeal = !!(hellSpec && x === hellSpec.sealX && y === hellSpec.sealY);
      if (isSeal) {
        chosen = pvf.dungeons.map(hellSpec.sealMap);
      }
      if (!chosen && appearCell && x === appearCell.x && y === appearCell.y) {
        chosen = pvf.dungeons.map(appearCell.mapId);
      }
      if (!chosen && specList && specList.length) {
        const sid = specList[util.random(0, specList.length - 1)];
        chosen = pvf.dungeons.map(sid);
      }
      if (!chosen) chosen = pickMap(isBoss ? bossPool : normalPool, gate, isStart, isBoss, used);
      if (!chosen && isBoss) chosen = pickMap(normalPool, gate, false, true, used);
      if (!chosen) continue;
      used[chosen.id] = true;
      const alive = [];
      const apcs = [];
      let nextObjId = 100;
      const lvlRows = mapMonsterLevelRows(chosen.id);
      let hasBossMob = false;
      for (const sp of Array.from(chosen.monsters || [])) {
        const lrow = lvlRows[sp.spawnIndex];
        let lv = basis;
        if (lrow && lrow.mob === sp.monsterId) {
          lv = lrow.relative ? (basis + lrow.param) : lrow.param;
        }
        lv = Math.max(1, Math.min(255, lv));
        let role = Number(sp.role) || 0;
        if (!isBoss && role === 3) role = 1;
        if (role === 3) hasBossMob = true;
        alive.push({
          objId: nextObjId++,
          monsterId: Number(sp.monsterId),
          level: lv,
          role,
          spawnIndex: Number(sp.spawnIndex),
          isBoss() { return this.role === 3; },
        });
      }
      if (isBoss && alive.length > 0 && !hasBossMob) {
        let best = alive[0];
        for (const mob of alive) if (mob.monsterId >= best.monsterId) best = mob;
        best.role = 3;
      }
      // 解析 [ai character]（如 map 1618 的 G.S.D: 201 250 245 0 `[character]` `[normal]` 0 0）
      try {
        const mraw = String(pvf.text(chosen.path) || '').replace(/\/\/[^\r\n]*/g, '');
        const am = mraw.match(/(?:^|\n)\s*\[ai character\]([\s\S]*?)\[\/ai character\]/i);
        if (am) {
          let aiIdx = 0;
          for (const ln of am[1].split(/\r?\n/)) {
            const s = ln.trim();
            if (!s) continue;
            const mm = s.match(/^(\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+`(\[[^\]]+\])`\s+`(\[[^\]]+\])`/i);
            if (!mm) continue;
            const tplId = parseInt(mm[1], 10);
            if (!(tplId > 0 && tplId <= 65535)) continue;
            const campTag = mm[5].toLowerCase();
            const kindTag = mm[6].toLowerCase();
            const camp = campTag === '[character]' ? 0 : (campTag === '[neutral]' ? 200 : 100);
            let kind = 5;
            if (kindTag === '[boss]') kind = 8;
            else if (kindTag === '[super champion]') kind = 7;
            else if (kindTag === '[champion]') kind = 6;
            const ent = {
              objId: nextObjId++,
              monsterId: tplId,
              level: apcLevelOf(tplId),
              kind,
              role: kind - 5,
              camp,
              spawnIndex: aiIdx++,
              isBoss() { return this.kind === 8; },
            };
            // 友方 APC（如 G.S.D，camp=0）放入 apcs，不计入清房怪数，避免杀完怪不开门
            if (camp === 0) apcs.push(ent);
            else alive.push(ent);
          }
        }
      } catch (e) {
        log.warn('解析任务房间 APC 失败 mapId=' + chosen.id + ':', String(e));
      }
      let hellAdded = 0;
      if (isSeal && hellSpec) {
        const objRef = { v: nextObjId };
        hellAdded = appendHellWaves(chosen.id, basis, alive, objRef, hellSpec.hellDiff);
        nextObjId = objRef.v;
        if (hellAdded === 0) log.warn('深渊封印房未生成波次 dungeon=' + def.id + ' map=' + chosen.id + ' hellDiff=' + hellSpec.hellDiff);
      }
      // 对齐 A12 dungeon_rooms.cpp:311-312：深渊副本的所有房间（含起始房）0:29 均需携带 hellEnabled 与 hellDifficulty，
      // 否则客户端起始房 byte_181C2C9=0 / byte_181C3B9=0，会按普通图渲染。
      const hellOn = !!hellSpec;
      rooms.push({
        x, y, mapId: chosen.id, gateMask: gate,
        isStartRoom: isStart, isBossRoom: isBoss,
        hellEnabled: hellOn,
        hellDifficulty: hellOn ? hellSpec.hellDiff : 0,
        aliveMonsters: alive, apcs, killedMonsters: [], destroyedObjects: [],
        visited: false, cleared: alive.length === 0 && !isBoss,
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
      });
    }
  }
  return {
    dungeonId: def.id, difficulty: diff, basisLevel: basis,
    expIncreasingPoint: def.expIncreasingPoint || 1,
    gridWidth: w, gridHeight: h,
    startX: start.x, startY: start.y,
    bossX: hasBoss ? boss.x : 0xFF, bossY: hasBoss ? boss.y : 0xFF,
    sealX: hellSpec ? hellSpec.sealX : 0xFF, sealY: hellSpec ? hellSpec.sealY : 0xFF,
    hasBossRoom: hasBoss, mazeIndex: maze.index,
    rooms, cleared: false, startTimeMs: server.now, killCount: 0, totalScore: 0,
    currentX: start.x, currentY: start.y,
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

function cancelPartyEntry(s, request, error, seat) {
  if (s.data.partyEntry !== request) return;
  s.data.partyEntry = null;
  clearNamedTimer(s, 'partyEntry');
  if (!s.ch || s.ch.id !== request.cid) return;
  s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(error));
  if (error === 0x16) s.reply(P.C2S.START_GAME, writer().u8(0).u8(0x16).u8(seat));
}

function checkPartyMember(s, leaderSid, token, stamp, member, dungeonId, diff, mode) {
  const party = require('party');
  const p = s.ch && party.of(s);
  let code = 8;
  if (p && require('party').stamp(p) === stamp && p.members[p.leader].sid === leaderSid &&
    s.ch.id === member && !active(s)) {
    const bad = entryCheck(s, pvf.dungeons.get(dungeonId), diff, mode);
    code = bad ? bad.code : 0;
  }
  server.post(leaderSid, 'dungeon', 'partyMemberChecked', token, s.id, code, code ? '' : JSON.stringify(party.details(s)));
}

function partyMemberChecked(s, token, sid, code, payload) {
  const r = s.data.partyEntry;
  if (!r || r.token !== token || !s.ch || s.ch.id !== r.cid || !Object.prototype.hasOwnProperty.call(r.waiting, sid)) return;
  if (code) return cancelPartyEntry(s, r, code, r.waiting[sid]);
  r.details[sid] = JSON.parse(payload);
  delete r.waiting[sid];
  if (Object.keys(r.waiting).length) return;
  if (require('party').stamp(require('party').of(s)) !== r.stamp) return cancelPartyEntry(s, r, 8, 0);
  s.data.partyEntry = null;
  clearNamedTimer(s, 'partyEntry');
  enter(s, r.dungeonId, r.diff, r.mode, r);
}

function requestPartyEntry(s, p, dungeonId, diff, mode) {
  if (s.data.partyEntry) return false;
  s.data.partyCheckSeq = (s.data.partyCheckSeq || 0) + 1;
  const r = { token: s.data.partyCheckSeq, cid: s.ch.id, stamp: require('party').stamp(p), waiting: {}, dungeonId, diff, mode };
  r.details = {};
  r.details[s.id] = require('party').details(s);
  s.data.partyEntry = r;
  setNamedTimer(s, 'partyEntry', () => cancelPartyEntry(s, r, 8, 0), 5000);
  for (let i = 0; i < p.members.length; i++) {
    const m = p.members[i];
    if (!m || m.sid === s.id) continue;
    r.waiting[m.sid] = i;
    if (!server.post(m.sid, 'dungeon', 'checkPartyMember', s.id, r.token, r.stamp, m.cid, dungeonId, diff, mode)) {
      cancelPartyEntry(s, r, 8, i);
      break;
    }
  }
  return false;
}

function enter(s, dungeonId, difficulty, mode, checked) {
  const ch = s.ch;
  if (!ch || !dungeonId) return false;
  s.data.afterClearSelectOpened = false;
  clearNamedTimer(s, 'afterClear');
  const party = require('party');
  const p = party.of(s);
  if (p && party.memberCount(p) > 1 && !party.isLeader(p, s)) return false; // A12：只有队长能选副本
  if (checked && checked.stamp !== require('party').stamp(p)) {
    s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(8));
    return false;
  }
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
  if (!tutorial && p && party.memberCount(p) > 1 && !checked) {
    return requestPartyEntry(s, p, dungeonId, diff, mode | 0);
  }
  const tower = isTower ? require('tower') : null;
  const reqHell = !tutorial && !isTower && !isAltar && ((mode | 0) === 1);
  let hellInfo = null;
  let hellSpec = null;
  let hellTicketRows = [];
  if (reqHell) {
    hellInfo = hellWorldInfo(dungeonId);
    const rawDgnH = String(pvf.text(def.path) || '');
    const mazesH = splitDungeonMazes(rawDgnH);
    const m0H = mazesH.length ? mazesH[0] : { index: 0, raw: rawDgnH.replace(/\/\/[^\r\n]*/g, ''), text: rawDgnH };
    const seal = readHellSeal(def, m0H.raw);
    if (!hellInfo || !seal) {
      log.warn('拒绝进入深渊：副本不支持深渊模式 dungeon=' + dungeonId);
      s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(0x08));
      return false;
    }
    const inv = require('inventory');
    const missing = [];
    for (const c of hellInfo.costs) {
      const have = inv.countOf(s, c.itemId);
      if (have < c.count) {
        const meta = pvf.items.get(c.itemId);
        const itemName = (meta && meta.name) ? String(meta.name) : ('物品#' + c.itemId);
        missing.push({ itemId: c.itemId, itemName, need: c.count, have, short: c.count - have });
      }
    }
    if (missing.length) {
      const gm = require('gm');
      const otherSids = (p && party.memberCount(p) > 1) ? party.otherSessions(p, s) : [];
      const others = otherSids.map((sid) => server.session(sid)).filter((peer) => peer && !peer.closed);
      const slot = (p && party.memberCount(p) > 1) ? (party.hostSlot(s) || 0) : 0;
      const refusal = writer().u8(0).u8(27).u8(1).u16(slot);
      for (const m of missing) {
        log.info('深渊门票不足 dungeon=' + dungeonId + ' need=' + m.itemId + 'x' + m.need + ' have=' + m.have);
        const msg = '玩家[' + (ch.name || '') + ']缺少[' + m.itemName + ']' + m.short + '个，无法进入深渊派对。';
        const body = gm.noticeBody(msg);
        s.notify(P.S2C.CHAT, body);
        for (const peer of others) peer.notify(P.S2C.CHAT, body);
      }
      // A12 dungeon.cpp:611-624: 0:12 提示缺票名称与数量，随后 1:16 {0, 27, ...} 重置等待状态
      s.reply(P.C2S.SELECT_DUNGEON, refusal);
      for (const peer of others) peer.reply(P.C2S.SELECT_DUNGEON, refusal);
      return false;
    }
    hellSpec = { sealMap: seal.sealMap, sealX: seal.sealX, sealY: seal.sealY, hellDiff: rollHellDifficulty(true), costs: hellInfo.costs };
  }
  let questMaze = (!tutorial && !isTower && !isAltar && !reqHell) ? selectQuestMaze(ch, def, diff) : null;
  let appearRule = (!tutorial && !isTower && !isAltar && !questMaze && !reqHell) ? pickQuestAppearRule(ch, def) : null;
  if (appearRule || reqHell) {
    const rawDgn = String(pvf.text(def.path) || '');
    const mazes = splitDungeonMazes(rawDgn);
    const m0 = mazes.length ? mazes[0] : { index: 0, raw: rawDgn.replace(/\/\/[^\r\n]*/g, ''), text: rawDgn };
    questMaze = {
      index: m0.index,
      raw: m0.raw.replace(/\/\/[^\r\n]*/g, ''),
      text: m0.text,
      questId: appearRule ? appearRule.questId : 0,
      appearRule,
    };
  }
  let inst = tutorial ? buildA12TutorialInstance(def)
    : (isTower ? tower.buildRunInstance(dungeonId, def)
      : (questMaze ? buildQuestMazeInstance(def, diff, questMaze, questMaze.appearRule, hellSpec) : pvf.dungeons.buildInstance(dungeonId, diff)));
  if (questMaze && !inst) {
    if (reqHell) {
      log.warn('构建深渊副本失败 dungeon=' + dungeonId);
      s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(0x08));
      return false;
    }
    log.warn('构建任务迷宫失败，回退默认迷宫 dungeon=' + dungeonId + ' quest=' + questMaze.questId);
    questMaze = null;
    appearRule = null;
    inst = pvf.dungeons.buildInstance(dungeonId, diff);
  }
  // 兼容旧版 jar：
  // 1) DungeonCatalog 解析多 [maze info] 会混入分支迷宫的起点/Boss，导致默认网格下无门；
  // 2) 部分副本（如石巨人塔 2003/2010 等 31 个副本）存在与起点同门掩码但无 [dungeon start area] 的普通房，
  //    随到该房时人物会卡在画面左上角空中 (0,0)。重抽并在兜底时用 buildQuestMazeInstance 选带出生区的起点房。
  if (inst && !questMaze && !tutorial && !isTower && !isAltar && def && (def.gridWidth * def.gridHeight > 1)) {
    const poolAll = Array.from(pvf.dungeons.mapPool(dungeonId) || []);
    const hasStartAreaFor = (gate) => poolAll.some(m => !m.isBossMap && (m.capableGateMask & gate) === gate && mapHasStartArea(m.id));
    const okInst = (x) => {
      const sr = x.startRoom();
      if (!sr || sr.gateMask === 0) return false;
      if (hasStartAreaFor(sr.gateMask) && !mapHasStartArea(sr.mapId)) return false;
      if (x.hasBossRoom) {
        const br = x.bossRoom();
        if (!br || br.gateMask === 0) return false;
      }
      return true;
    };
    for (let tries = 0; tries < 64 && !okInst(inst); tries++) {
      const cand = pvf.dungeons.buildInstance(dungeonId, diff);
      if (cand) inst = cand;
    }
    if (!okInst(inst)) {
      const rawDgnF = String(pvf.text(def.path) || '');
      const mazesF = splitDungeonMazes(rawDgnF);
      if (mazesF.length) {
        const fb = buildQuestMazeInstance(def, diff, mazesF[0], null, null);
        if (fb && okInst(fb)) inst = fb;
      }
    }
    if (!okInst(inst)) log.warn('副本起点/Boss门掩码或出生区仍为异常', dungeonId, 'start=', inst.startX, inst.startY, 'map=', inst.startRoom() && inst.startRoom().mapId, 'boss=', inst.bossX, inst.bossY);
  }
  if (!inst) {
    s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(0x08));
    log.warn('未知副本', dungeonId);
    return false;
  }
  if (!tutorial && !isTower && !isAltar) {
    if (!questMaze) applyMapMonsterLevels(inst, def);
    applyDungeonChampions(inst, def, diff);
    // 放在精英怪筛选之后，避免随机精英晋升覆盖刚注入的敌方 APC role；Java 选图实例会忽略 .map 的 [ai character]。
    const injected = injectEnemyAiCharacters(inst);
    if (injected > 0) log.info('补齐敌方 APC dungeon=' + dungeonId + ' mapAiCharacters=' + injected);
  }
  if (checked && checked.stamp !== party.stamp(party.of(s))) {
    s.reply(P.C2S.SELECT_DUNGEON, writer().u8(0).u8(8));
    return false;
  }
  const ticketRows = tutorial ? [] : consumeTicket(s, def);
  if (reqHell && hellSpec && hellSpec.costs) {
    const inv = require('inventory');
    for (const c of hellSpec.costs) {
      const rem = inv.removeCount(s, c.itemId, c.count);
      if (rem && rem.changed) for (const r of rem.changed) hellTicketRows.push(r);
    }
    log.info('A12 扣除深渊门票 dungeon=' + dungeonId + ' costs=' + JSON.stringify(hellSpec.costs)
      + ' seal=' + hellSpec.sealX + ',' + hellSpec.sealY + ' map=' + hellSpec.sealMap + ' hellDiff=' + hellSpec.hellDiff);
  }
  const allTicketRows = ticketRows.concat(hellTicketRows);

  s.reply(P.C2S.SELECT_DUNGEON, writer().u8(1));
  stopRewardTimers(s);
  const d = newRun(s, inst, def, dungeonId, diff, mode | 0, tutorial);
  if (questMaze) {
    d.mazeIndex = questMaze.index;
    log.info('A12 进入任务迷宫 dungeon=' + dungeonId + ' quest=' + questMaze.questId + ' maze=' + questMaze.index + ' start=' + inst.startX + ',' + inst.startY);
  }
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
  s.data.partySelect = null;
  s.data.partyEntry = null;
  require('town').leave(s, p);

  const followers = p && party.memberCount(p) > 1 ? party.otherSessions(p, s) : [];
  d.partyId = p ? p.id : 0;
  d.hostSlot = p && party.memberCount(p) > 1 ? p.leader : 0;
  d.followers = followers;
  d.partyRunKey = String(s.id) + '/' + String(checked ? checked.token : 0) + '/' + String(server.now);

  // A12: send 0:3 USER_STATE(actor, 1) so client transitions to dungeon state
  if (followers.length && checked) {
    party.sendDetails(s, p, checked.details);
  } else {
    s.notify(P.S2C.USER_STATE, writer().u8(1).u16(P.actorId(ch.id)).u8(1));
    sendPartyInfo(s);
  }
  s.notify(N.HOST_INFO, writer().u8(d.hostSlot));
  if (isTower) {
    // 2011 CN A12 死亡之塔/迷妄之塔入场序列：0:3 → 0:9 → 0:26 → 0:154 (7字节) → 0:155 (第1层，无 0:27/0:28/0:29)
    if (allTicketRows.length) require('inventory').sendDelta(s, allTicketRows);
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
  if (allTicketRows.length) require('inventory').sendDelta(s, allTicketRows);

  const start = inst.startRoom();
  if (!isAltar) consumeRoomFatigue(s, start);
  let startRoomBody = null;
  if (start) {
    inst.currentX = start.x;
    inst.currentY = start.y;
    if (isAltar) {
      const altar = require('altar');
      altar.loadRoom(s, start);
      const seed = (d.startMs + start.mapId * 31) >>> 0;
      s.notify(altar.N_ALTAR_START_MAP, altar.startMapBody(start, seed));
    } else {
      const objDrops = (!isTower && !tutorial) ? require('drops').rollRoomObjectDrops(s, d, start) : [];
      startRoomBody = enterRoomBody(start, false, objDrops);
      s.notify(N.START_MAP, startRoomBody);
    }
  }
  if (start) require('shop').enterSecret(s,d);
  if (!tutorial && dungeonId > 0 && dungeonId < 10000 && !ch.dungeons.has(dungeonId)) {
    ch.dungeons.put([dungeonId], { maxDifficulty: 0 });
  }
  sendStatsHideWeakness(s);
  // 组队：把进入序列转给队员（A12 party_dungeon，队员线程设置跟随状态）
  for (const sid of followers) {
    server.post(sid, 'dungeon', 'followEnter', s.id, {
      memberCid: p.members.find(m => m && m.sid === sid).cid,
      partyRunKey: d.partyRunKey, roster: checked ? JSON.stringify(checked.details) : '', partyStamp: require('party').stamp(p),
      dungeonId, difficulty: diff, mode: mode | 0, tutorial, hostSlot: d.hostSlot, actors: actors || [],
      basisLevel: inst.basisLevel, expMult: inst.expIncreasingPoint, partyId: d.partyId,
      info: bytesToArray(info.toBytes()), room: startRoomBody ? bytesToArray(startRoomBody.toBytes()) : null,
      secretPlan: d.secretPlan || null, usesFatigue: d.usesFatigue, weaknessExempt: d.weaknessExempt,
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
    active: true, dungeonId, difficulty: diff, mode, inst, tutorial, mazeIndex: 0,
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
  const p = require('party').of(s);
  const def = pvf.dungeons.get(o.dungeonId);
  if (!p || p.id !== o.partyId || (o.partyStamp && require('party').stamp(p) !== o.partyStamp) || p.members[p.leader].sid !== leaderSid ||
    (o.memberCid && o.memberCid !== s.ch.id) || active(s) ||
    (!o.tutorial && entryCheck(s, def, o.difficulty, o.mode))) {
    server.post(leaderSid, 'dungeon', 'dropFollower', s.id);
    if (!active(s)) selectionEnded(s, o.partyId, leaderSid);
    return;
  }
  stopRewardTimers(s);
  const d = newRun(s, null, def, o.dungeonId, o.difficulty, o.mode, o.tutorial);
  d.leaderSid = leaderSid;
  d.partyRunKey = o.partyRunKey;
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
  s.data.partySelect = null;
  s.data.partyEntry = null;
  saveEntrance(s);
  require('town').leave(s, p);
  s.reply(P.C2S.SELECT_DUNGEON, writer().u8(1));
  if (o.roster) {
    require('party').sendDetails(s, p, JSON.parse(o.roster));
  } else require('party').publish(p, 0, s.id);
  s.notify(N.HOST_INFO, writer().u8(o.hostSlot));
  const actors = o.actors && o.actors.length ? Array.from(o.actors) : null;
  s.notify(N.SELECTION_INFO, selectionBody(s, actors));
  s.notify(N.DUNGEON_INFO, o.info);
  if (o.room) {
    followerRoomFatigue(s, o.room[0], o.room[1]);
    s.notify(N.START_MAP, o.room);
    require('shop').enterSecret(s,d,o.secretPlan || null);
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
  const run = state(s);
  if (o.lootRoomSeq) {
    if ((run.partyRunKey || '') !== o.lootRun || (run.lootRoomSeq || 0) >= o.lootRoomSeq) return;
    run.lootRoomSeq = o.lootRoomSeq;
  }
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
  if (!leader || leader.closed) {
    leaderLeft(s, d.leaderSid, d.partyId);
    return true;
  }
  server.post(d.leaderSid, 'dungeon', 'memberPacket', s.id, id, bytesToArray(pkt.raw()), d.partyRunKey || '', d.lootRoomSeq || 0, s.ch ? s.ch.id : 0);
  return true;
}

/**
 * 队长线程：处理队员转来的包（42 击杀、48 换房、46 拾取）。
 * @param {Session} s 队长会话
 * @param {number} memberSid 队员会话 id
 * @param {number} id 协议号
 * @param {number[]} raw 载荷
 */
function memberPacket(s, memberSid, id, raw, sourceRun, sourceRoom, sourceCid) {
  if (!active(s)) return;
  const d = state(s);
  if (!d.followers || d.followers.indexOf(memberSid) < 0) return; // 只接受本次副本的队员
  const pkt = reader(raw);
  if (id === P.C2S.DIE_MONSTER) {
    const m = server.session(memberSid);
    if (!m || m.closed || !sourceCid || m.characterId !== sourceCid) return;
    const p = require('party').of(s);
    if (!p || p.id !== d.partyId || !p.members[p.leader] || p.members[p.leader].sid !== s.id ||
      !p.members.some(x => x && x.sid === memberSid && x.cid === sourceCid)) return;
    if (d.returning || !sourceRun || d.partyRunKey !== sourceRun || (d.lootRoomSeq || 0) !== sourceRoom) {
      m.reply(P.C2S.DIE_MONSTER, writer().u8(1));
      return;
    }
    require('combat').dieMonster(s, pkt, memberSid);
  }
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
  d.lootRoomSeq = (d.lootRoomSeq || 0) + 1;
  d.drops = {};
  const revisit = !!room.visited;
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
  const objDrops = (!revisit && !d.altar && !d.tower && !d.tutorial) ? require('drops').rollRoomObjectDrops(s, d, room) : [];
  const body = enterRoomBody(room, revisit, objDrops);
  s.notify(N.START_MAP, body);
  log.info('A12 MOVE_MAP ->', room.x, room.y, 'mapId', room.mapId, 'revisit', revisit, 'mobs', room.aliveMonsters.length, 'objDrops', objDrops.length);
  // 重访发 mode=0 时客户端保留本地房间状态（已破坏建筑不会复活），无需重放 0:38（0:38 只作用于怪物/APC）。
  const destroyed = revisit ? [] : Array.from(room.destroyedObjects).map(Number);
  for (const id of destroyed) s.notify(N.DIE_MONSTER, deathNoDropBody(id));
  const cleared = room.isCleared() && !room.isBossRoom;
  if (cleared) {
    room.cleared = true;
    // A12: 0:225 is Altar START_MAP, do not send ROOM_CLEAR_GATE
  }
  if (d.followers && d.followers.length) {
    const o = { lootRun: d.partyRunKey || '', lootRoomSeq: d.lootRoomSeq, x: room.x, y: room.y, host, room: bytesToArray(body.toBytes()), destroyed, cleared };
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
  s.data.partySelect = null;
  s.data.partyEntry = null;
  if (d) d.active = false;
  s.data.dg = null;
  try { return require('inventory').clearTowerItems(s, false); } catch (e) { return 0; }
}

/**
 * 回到进入副本前的城镇（C# ReturnToSavedDungeonTown）：0:9 解散单人队伍（多人队伍保留已有队伍信息）→ 角色位置改为 ch.lastDgn*（安全坐标）
 * → 0:24 进城（town.enterTown，含同区域玩家）→ 0:2 外观 → 0:2 属性 → 0:33 虚弱 → 0:36 疲劳 → 0:19 技能 → 0:13 背包 →
 * [0:5 难度列表] → 强制 0:21 → 0:136 解锁输入，之后重新加入城镇多人同步。
 * @param {Session} s
 * @param {boolean} sendClearList 是否发 0:5
 * @param {string} reason 日志
 * @param {boolean} [skipDisband] 放弃回城前已通过 party.leaveDungeon 发过 0:9 模式 2 时跳过单人解散包
 */
function returnToTown(s, sendClearList, reason, skipDisband) {
  const ch = s.ch;
  if (!ch) return;
  endRun(s);
  // C# 只在 16 号重置该标志；回城后也要重置，否则之后在城镇再按 15 会被一直忽略
  s.data.afterClearSelectOpened = false;
  clearNamedTimer(s, 'afterClear');
  const party = require('party');
  const p = party.of(s);
  // The team remains intact during normal return. Avoid asynchronous identity
  // updates or another UDP start while the client still owns the previous room.
  if (!skipDisband && (!p || party.memberCount(p) <= 1)) sendDisbandParty(s);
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
  let leftParty = false;
  if (d && d.leaderSid) {
    // 队员放弃：从队长的跟随列表移除，并退出当前队伍（向剩余成员广播 0:9 模式 2，移除副本内地图与队伍状态）
    server.post(d.leaderSid, 'dungeon', 'dropFollower', s.id);
    leftParty = require('party').leaveDungeon(s, d.partyId) === 0;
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
    for (const sid of d.followers) server.post(sid, 'dungeon', 'leaderLeft', s.id, d.partyId);
  }
  returnToTown(s, false, 'give-up', leftParty);
}

/** 队长线程：移除跟随的队员。 */
function dropFollower(s, sid) {
  const d = state(s);
  if (!d || !d.followers) return;
  d.followers = d.followers.filter(x => x !== sid);
}

/** 队员线程：队长离开副本后，队员也回城（A12 partyReturnTogether 的简化）。 */
function leaderLeft(s, leaderSid, partyId) {
  if (!s.ch || !active(s)) return;
  const run = state(s);
  if (leaderSid && (run.leaderSid !== leaderSid || run.partyId !== partyId)) return;
  returnToTown(s, false, 'leader-left');
}

function partyReturn(s, leaderSid, partyId, cid, key) {
  const d = state(s);
  if (!s.ch || s.ch.id !== cid || !d || !active(s) || d.leaderSid !== leaderSid ||
    d.partyId !== partyId || d.partyRunKey !== key || d.returning) return;
  afterClear(s, 1, 2, true);
}

/**
 * 75 EPLP_COMMAND（C# HandleDungeonAfterClearCmd）：请求 u8 动作（1 确认点击、2 仅悬停）+ u8 指令（0 再次挑战、1 选择其他地下城、2 返回城镇）。
 * 回 1:75 {1, 动作, 指令}；悬停不做处理。确认后：0/1 结束运行（1 再在 750ms 后打开地下城选择，问题 #8），2 在 1 秒后回城并发 0:5。
 * @param {Session} s
 * @param {number} action
 * @param {number} cmd
 * @param {boolean} [fromLeader] 队长已确认回城
 */
function afterClear(s, action, cmd, fromLeader) {
  const d = state(s);
  if (d && (d.returning || (cmd === 2 && action === 1 && d.leaderSid && !fromLeader))) return;
  s.reply(P.C2S.EPLP_COMMAND, writer().u8(1).u8(action).u8(cmd));
  if (action !== 1) return;
  stopRewardTimers(s);
  if (!d) return;
  if (cmd === 2) {
    d.returning = true;
    const p = require('party').of(s);
    if (p && p.id === d.partyId && !d.leaderSid && p.members[p.leader].sid === s.id) {
      for (const m of p.members) if (m && (d.followers || []).includes(m.sid))
        server.post(m.sid, 'dungeon', 'partyReturn', s.id, d.partyId, m.cid, d.partyRunKey);
    }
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
  setNamedTimer(s, 'eplpReturn', () => {
    if (state(s) === d && active(s)) returnToTown(s, true, 'after-clear');
  }, 1000);
}

module.exports = {
  monsterKindOf, injectEnemyAiCharacters,
  N, DROP_OBJ_START, tutorialId, state, active, currentRoom, roomKey, runInfo, canUseItem,
  sendToRun, relayExcept, hostSlot, sendPartyInfo, sendDisbandParty, selectionBody, dungeonInfoBody, enterRoomBody, deathNoDropBody, applyMapMonsterLevels, selectQuestMaze, pickQuestAppearRule, hellWorldInfo, readHellSeal, hellPartyData, buildQuestMazeInstance,
  roomClearBody, sendStatsHideWeakness, setNamedTimer, clearNamedTimer, stopRewardTimers,
  worldmapRequirements, questAccess, maxDifficulty, entryCheck, openSelect, saveEntrance, leaveSelect, enter,
  consumeRoomFatigue, followEnter, followMove, forwardToLeader, memberPacket, finishLoading, adjacent, moveRoom,
  checkPartyMember, partyMemberChecked, selectionEnded, recordClear, endRun, returnToTown, giveUp, dropFollower, leaderLeft, partyReturn, afterClear, bytesToArray,
};


