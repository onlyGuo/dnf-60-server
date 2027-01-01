// @kind library
// @name town
// @title 城镇与多人同步
// @category 公共库
// @desc 进入城镇/区域 0:24（C# HandleMoveArea 格式）与 A12 town_presence 多人可见：同频道互发外观 0:2+状态 0:3，同城镇同区域互发 0:23，移动 0:22，离开 0:6。赛丽亚房间（gate 区域）为私有区域互不可见。

'use strict';

const P = require('proto');

const KEY = 'town.p.';

/**
 * 本会话在共享表中的城镇存在记录（跨线程读写用 server.sharedGet/sharedSet，值为普通对象）。
 * @param {number} sessionId
 * @returns {{c:number,v:number,a:number,x:number,y:number,d:number,priv:number,actor:number}|null}
 */
function presenceOf(sessionId) {
  return server.sharedGet(KEY + sessionId, null);
}

function isPrivateArea(village, area) {
  const g = pvf.towns.gateArea(village);
  return g && g.area === area;
}

function sameArea(a, b) {
  return a && b && a.c === b.c && a.v === b.v && a.a === b.a && a.priv === b.priv;
}

/** 其他在城镇中的同频道玩家：[{peer, p}]。 */
function peers(s) {
  const out = [];
  for (const peer of server.sessions()) {
    if (peer.id === s.id || peer.closed) continue;
    const p = presenceOf(peer.id);
    if (p && p.c === s.channelId) out.push({ peer, p });
  }
  return out;
}

/**
 * A12 BuildUserArea（0:23）：u16 actor + u8 城镇 + u8 区域 + u16 x + u16 y + u8 方向 + u8 3。
 * @returns {PacketWriter}
 */
function userArea(actor, v, a, x, y, d) {
  return writer().u16(actor).u8(v).u8(a).u16(x).u16(y).u8(d).u8(3);
}

/** A12 BuildUserState（0:3）：u8 1 + u16 actor + u8 状态（0 城镇）。 */
function userState(actor, state) {
  return writer().u8(1).u16(actor).u8(state || 0);
}

function record(s) {
  const ch = s.ch;
  return {
    c: s.channelId, v: ch.village, a: ch.area, x: ch.posX, y: ch.posY, d: ch.direction,
    priv: isPrivateArea(ch.village, ch.area) ? ch.id : 0, actor: P.actorId(ch.id),
  };
}

/**
 * 在对方线程执行：把本角色外观（0:2 mode 0）与状态（0:3）发给 targetSessionId。由 RemoteSession.post 调用。
 * @param {Session} s 本会话（对方线程中执行时就是被请求方）
 * @param {number} targetSessionId 接收方会话 id
 */
function sendIdentityTo(s, targetSessionId) {
  if (!s.ch) return;
  const target = server.session(targetSessionId);
  if (!target || target.closed) return;
  target.raw(require('charlist').frame(s, 0));
  target.notify(P.S2C.USER_STATE, userState(P.actorId(s.ch.id), s.data.inSelect || s.data.inDungeon ? 1 : 0));
}

/**
 * 选角进城后加入城镇存在表（A12 enterTownPresence）：与同频道玩家互换外观/状态，同区域互发 0:23。
 * 选角包里的 0:24 已由 SELECT_CHARACTER 发出（C#：首次进城 count=0）。
 * @param {Session} s
 */
function join(s) {
  if (!s.ch) return;
  const me = record(s);
  const myFrame = require('charlist').frame(s, 0);
  for (const { peer, p } of peers(s)) {
    peer.raw(myFrame);
    peer.notify(P.S2C.USER_STATE, userState(me.actor, 0));
    peer.post('town', 'sendIdentityTo', s.id);
    if (sameArea(me, p)) {
      peer.notify(P.S2C.USER_AREA, userArea(me.actor, me.v, me.a, me.x, me.y, me.d));
      s.notify(P.S2C.USER_AREA, userArea(p.actor, p.v, p.a, p.x, p.y, p.d));
    }
  }
  server.sharedSet(KEY + s.id, me);
}

/**
 * 进入城镇/区域（C# HandleMoveArea + A12 Enter）：更新存档坐标；旧区域玩家收到 0:23（目的地坐标），新区域玩家收到 0:23；
 * 自己收到 0:24：u8 城镇 + u8 区域 + u16 人数 + N×(u16 actor, i16 x, i16 y, u8 方向, u8 1)，第一条是自己（C# 格式，A12 末字节为 3，以 C# 为准）。
 * @param {Session} s
 * @param {number} village 城镇
 * @param {number} area 区域
 * @param {number} x
 * @param {number} y
 * @param {number} [dir=5] 方向
 */
function enterTown(s, village, area, x, y, dir) {
  const ch = s.ch;
  const old = presenceOf(s.id);
  ch.village = village;
  ch.area = area;
  ch.posX = x;
  ch.posY = y;
  ch.direction = dir == null ? 5 : dir;
  const me = record(s);
  const inArea = [];
  for (const { peer, p } of peers(s)) {
    if (old && sameArea(old, p) && !sameArea(me, p)) {
      peer.notify(P.S2C.USER_AREA, userArea(me.actor, me.v, me.a, me.x, me.y, me.d));
    }
    if (sameArea(me, p)) {
      inArea.push(p);
      peer.notify(P.S2C.USER_AREA, userArea(me.actor, me.v, me.a, me.x, me.y, me.d));
    }
  }
  const w = writer().u8(village).u8(area).u16(1 + inArea.length);
  w.u16(me.actor).i16(x).i16(y).u8(me.d).u8(1);
  for (const p of inArea) w.u16(p.actor).i16(p.x).i16(p.y).u8(p.d).u8(1);
  s.notify(P.S2C.AREA_USERS, w);
  server.sharedSet(KEY + s.id, me);
}

/**
 * 城镇内移动（协议 37）：更新坐标与方向（处理结束自动落库），同区域玩家收到 0:22：u16 actor + u16 x + u16 y + u8 方向 + u16 速度（A12 Move）。
 * @param {Session} s
 * @param {number} x
 * @param {number} y
 * @param {number} dir
 * @param {number} [speed=0]
 */
function move(s, x, y, dir, speed) {
  const ch = s.ch;
  ch.posX = x;
  ch.posY = y;
  ch.direction = dir;
  const me = presenceOf(s.id);
  if (!me) return;
  me.x = x; me.y = y; me.d = dir;
  server.sharedSet(KEY + s.id, me);
  const body = writer().u16(me.actor).u16(x).u16(y).u8(dir).u16(speed || 0);
  for (const { peer, p } of peers(s)) if (sameArea(me, p)) peer.notify(P.S2C.USER_MOVE, body);
}

/**
 * 发给同区域的玩家（聊天等），可包含自己。
 * @param {Session} s
 * @param {number} id 通知协议号
 * @param {BytesLike} body
 * @param {boolean} [includeSelf=true]
 * @returns {number} 发送人数（含自己）
 */
function sendToArea(s, id, body, includeSelf) {
  let n = 0;
  if (includeSelf !== false) { s.notify(id, body); n++; }
  const me = presenceOf(s.id);
  if (!me) return n;
  for (const { peer, p } of peers(s)) if (sameArea(me, p)) { peer.notify(id, body); n++; }
  return n;
}

/**
 * 离开城镇（断线、返回选角、进副本）：同频道玩家收到 0:6 u16 actor（A12 LeaveLocked），移除存在记录。
 * @param {Session} s
 * @param {Object} [enteringParty] 一同进图的队伍
 */
function leave(s, enteringParty) {
  const me = presenceOf(s.id);
  if (!me) return;
  server.sharedSet(KEY + s.id);
  const body = writer().u16(me.actor);
  for (const peer of server.sessions()) {
    if (peer.id === s.id || peer.closed) continue;
    const p = presenceOf(peer.id);
    // Ordinary town observers lose visibility. Co-travellers retain their
    // player records for the party HUD and get USER_STATE in the group burst.
    if (enteringParty && enteringParty.members.some(m => m && m.sid === peer.id && m.cid === peer.characterId)) continue;
    if (p && p.c === me.c) peer.notify(P.S2C.USER_LEAVE, body);
  }
}

/**
 * 选角时的出生点（C#：保留城镇，进入该城镇的赛丽亚房间 [gate] 区域；pvf.towns.normalizeVillage / gateArea）。
 * @param {Character} ch
 * @returns {{village:number, area:number, x:number, y:number}}
 */
function loginSpawn(ch) {
  const v = pvf.towns.normalizeVillage(ch.village);
  const g = pvf.towns.gateArea(v);
  return { village: v, area: g.area, x: g.x, y: g.y };
}

module.exports = { presenceOf, isPrivateArea, userArea, userState, sendIdentityTo, join, enterTown, move, sendToArea, leave, loginSpawn };
