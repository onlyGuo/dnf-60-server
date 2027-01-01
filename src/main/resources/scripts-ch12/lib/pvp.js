// @kind library
// @name pvp
// @title 决斗场
// @category 公共库
// @desc A12 pvp_registry / pvp_battle / pvp_settlement 的脚本实现：建房 53、进房 54、座位 55、准备/开战 56、模式 57、阵亡 58、超时 59、结算确认 60、成绩上报 61、地图 62、快速加入 101；下行 0:41~0:49。房间放在 server.shared（pvp.room.<id>），每个房间只由房主所在会话线程（room.owner）修改，其他会话的请求经 server.post 投递过去（单写者，避免并发覆盖）；房主离开时所有权交给新房主。结算按 A12 公式计算决斗经验（characters.pvp_point）、段位 pvp_grade（etc/pvp_ref.etc）、胜点 win_point，并在各自线程写入存档，胜负场写 character_pvp。

'use strict';

const ROOM = 'pvp.room.';
const MEMBER = 'pvp.m.';
const EMPTY = 255;
/** A12 服务端模式：1 个人、2 团队、3 接力、4/5 特殊地图、6 练习；线上的模式 = 服务端模式 - 1。 */
const wireMode = (m) => (m - 1) & 0xFF;

function S() { return require('social'); }
function P() { return require('proto'); }

function getRoom(id) { return server.sharedGet(ROOM + id, null); }
function saveRoom(r) { server.sharedSet(ROOM + r.id, r); }
function roomOf(sid) { return server.sharedGet(MEMBER + sid, null); }

// ============================================================================
// PVF 规则
// ============================================================================

function sectionNumbers(text, tag) {
  if (!text) return [];
  const start = text.indexOf('[' + tag + ']');
  if (start < 0) return [];
  const close = text.indexOf('[/' + tag + ']', start);
  const body = text.substring(start + tag.length + 2, close < 0 ? text.length : close);
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const clean = line.replace(/\/\/.*$/, '');
    for (const tok of clean.trim().split(/\s+/)) if (/^-?\d+$/.test(tok)) out.push(Number(tok));
  }
  return out;
}

function tagNumber(text, tag, def) {
  const m = text ? new RegExp('\\[' + tag.replace(/[\[\]]/g, '\\$&') + '\\]\\s*(\\d+)').exec(text) : null;
  return m ? Number(m[1]) : def;
}

let rulesCache = null;
/** etc/pvp_ref.etc：[pvp experience] 段位阈值（A12 ReadPvpProgress）、战斗时间；etc/pvpmapbasicdata.etc：[pvp map order]。 */
function rules() {
  if (rulesCache) return rulesCache;
  const ref = pvf.text('etc/pvp_ref.etc') || '';
  const rows = sectionNumbers(ref, 'pvp experience');
  const thresholds = [0];
  for (let i = 0; i + 1 < rows.length; i += 2) if (rows[i] === thresholds.length) thresholds.push(rows[i + 1]);
  const maps = sectionNumbers(pvf.text('etc/pvpmapbasicdata.etc') || '', 'pvp map order');
  rulesCache = {
    thresholds: thresholds.length > 1 ? thresholds : [0, 2000],
    normalTime: tagNumber(ref, 'pvp normal battle time', 180000),
    relayTime: tagNumber(ref, 'pvp relay battle time', 120000),
    mapCount: Math.max(1, maps.length),
  };
  return rulesCache;
}

function gradeOf(exp) {
  const t = rules().thresholds;
  let g = 0;
  for (let i = 1; i < t.length; i++) { if (exp >= t[i]) g = i; else break; }
  return g;
}
function lower(g) { const t = rules().thresholds; return g < t.length ? t[g] : t[t.length - 1]; }
function upper(g) { const t = rules().thresholds; return g + 1 < t.length ? t[g + 1] : t[t.length - 1]; }

// ============================================================================
// 包体（A12 pvp_packets.cpp）
// ============================================================================

function writeState(w, r) {
  return w.u8(r.state).u8(r.host).u16(r.map).u8(wireMode(r.mode));
}

/** 0:41 房间列表：u16 数 + N×(u16 id, u8 标题, [标题 0 时名字], 状态块, 8×(u8 队伍, u16 actor), u8 有密码, u32 扩展)。状态块 = u8 状态 + u8 房主座位 + u16 地图 + u8 模式。 */
function roomsBody(rooms) {
  const w = writer().u16(rooms.length);
  for (const r of rooms) {
    w.u16(r.id).u8(r.title);
    if (!r.title) w.lenStr(r.name || '');
    writeState(w, r);
    for (const seat of r.seats) w.u8(seat.team).u16(seat.sid ? seat.actor : 0xFFFF);
    w.u8(r.password ? 1 : 0).u32(r.extra || 0);
  }
  return w;
}
/** 0:42 房间状态：u16 id + 状态块 + u32 扩展。 */
function stateBody(r) { return writeState(writer().u16(r.id), r).u32(r.extra || 0); }
/** 0:43 座位：u16 id + u8 模式 + u8 8 + 8×(u8 座位, u8 队伍, u16 actor)。 */
function seatsBody(r) {
  const w = writer().u16(r.id).u8(wireMode(r.mode)).u8(8);
  r.seats.forEach((seat, i) => w.u8(i).u8(seat.team).u16(seat.sid ? seat.actor : 0xFFFF));
  return w;
}
/** 0:44 准备：u8 座位 + u8 是否准备。 */
function readyBody(seat, ready) { return writer().u8(seat).u8(ready ? 1 : 0); }

function emptySeat() {
  return { sid: 0, cid: 0, actor: 0xFFFF, name: '', team: EMPTY, ready: false, alive: false, kills: 0, deaths: 0, score: 0, reported: false, ended: false };
}

function members(r) {
  const out = [];
  for (const seat of r.seats) if (seat.sid) { const p = server.session(seat.sid); if (p) out.push(p); }
  return out;
}
function sendMembers(r, id, body) { for (const p of members(r)) p.notify(id, body); }
/** 发给房间所在频道全部已选角色的会话（A12 town.Broadcast(channel, ...)）。练习房只发成员。 */
function sendChannel(r, id, body, extra) {
  if (r.mode === 6) { sendMembers(r, id, body); return; }
  const sent = new Set();
  for (const p of server.sessions()) if (!p.closed && p.channelId === r.channel) { p.notify(id, body); sent.add(p.id); }
  for (const x of extra || []) if (x && !sent.has(x.id)) x.notify(id, body);
}
function publishSeats(r) { sendChannel(r, S().S2C.PVP_SEATS, seatsBody(r)); }

/** 进入房间区域：0:23 {u16 actor, u8 城镇, u8 254, u16 x, u16 y, u8 方向, u8 3}（A12 EnterRoomArea）。 */
function enterRoomArea(p, actor, town) {
  p.notify(S().S2C.USER_AREA, writer().u16(actor).u8(town.v).u8(254).u16(town.x).u16(town.y).u8(town.d).u8(3));
}

function requester(s, cmd) {
  return { sid: s.id, cid: s.ch.id, actor: P().actorId(s.ch.id), name: s.ch.name, channel: s.channelId, cmd,
    town: { v: s.ch.village, a: s.ch.area, x: s.ch.posX, y: s.ch.posY, d: s.ch.direction } };
}

// ============================================================================
// 请求入口（请求方线程）
// ============================================================================

/**
 * 建房（A12 CreateLocked）。请求方成为房主与所有者；房间列表 0:41 发给本频道，自己收到 0:23（区域 254）。
 * @param {Session} s
 * @param {{title:number, name?:string, map:number, password?:string, practice?:boolean}} req
 * @param {number} [cmd=53]
 * @returns {number} 0 成功 / 19 已在房间或参数非法 / 4 无可用房间号
 */
function create(s, req, cmd) {
  if (!s.ch || roomOf(s.id) != null) return 19;
  if (!(req.map >= 0 && req.map < rules().mapCount)) return 19;
  const me = requester(s, cmd || S().C2S.MAKE_PVP_ROOM);
  let id = me.actor || 1;
  for (let i = 0; i < 65535 && getRoom(id); i++) id = (id % 65534) + 1;
  if (getRoom(id)) return 4;
  const r = { id, channel: s.channelId, owner: s.id, host: 0, title: req.title || 0, name: req.name || '', password: req.password || '',
    map: req.map || 0, mode: req.practice ? 6 : 2, state: 1, extra: 0, seats: [], gen: 0, winner: EMPTY,
    resultsRequested: false, resultsSent: false, started: 0 };
  for (let i = 0; i < 8; i++) r.seats.push(emptySeat());
  Object.assign(r.seats[0], { sid: s.id, cid: s.ch.id, actor: me.actor, name: s.ch.name, team: 1, town: me.town });
  saveRoom(r);
  server.sharedSet(MEMBER + s.id, id);
  require('trade').cancel(s);
  if (cmd === S().C2S.QUICK_JOIN_ROOM) s.reply(S().C2S.QUICK_JOIN_ROOM, writer().u8(1));
  sendChannel(r, S().S2C.PVP_ROOMS, roomsBody([r]), [server.session(s.id)]);
  enterRoomArea(server.session(s.id), me.actor, me.town);
  log.info('决斗房创建', id, '地图', r.map, '模式', r.mode);
  return 0;
}

/**
 * 进房（A12 JoinLocked），投递到房间所有者线程执行。
 * @returns {number} 错误码（异步时 -1，错误由所有者回包）
 */
function join(s, roomId, password, cmd) {
  if (!s.ch || roomOf(s.id) != null) return 19;
  if (!getRoom(roomId)) return 4;
  return route(s, roomId, 'join', { req: requester(s, cmd || S().C2S.ENTER_PVP_ROOM), password: password || '', quick: cmd === S().C2S.QUICK_JOIN_ROOM });
}

/** 快速加入（A12 QuickJoin）：本频道有空位、无密码、等待中的房间则进入，否则新建（标题 1）。 */
function quickJoin(s) {
  if (!s.ch || roomOf(s.id) != null) return 19;
  for (const p of server.sessions()) {
    const id = roomOf(p.id);
    const r = id != null ? getRoom(id) : null;
    if (!r || r.channel !== s.channelId || r.state !== 1 || r.mode === 6 || r.password) continue;
    if (!r.seats.some(x => !x.sid && x.team === EMPTY)) continue;
    return join(s, r.id, '', S().C2S.QUICK_JOIN_ROOM);
  }
  return create(s, { title: 1, map: 0 }, S().C2S.QUICK_JOIN_ROOM);
}

/**
 * 房间内操作（座位、准备、模式、地图、阵亡、上报、结算确认、超时、离开）。
 * @param {Session} s
 * @param {string} op
 * @param {Object} args
 * @param {number} cmd 协议号（出错时回 1:cmd {0, 码}）
 * @returns {number}
 */
function request(s, op, args, cmd) {
  const id = roomOf(s.id);
  if (!s.ch || id == null || !getRoom(id)) return 19;
  args = args || {};
  args.req = requester(s, cmd);
  return route(s, id, op, args);
}

function route(s, roomId, op, args) {
  const r = getRoom(roomId);
  if (!r) return op === 'join' ? 4 : 19;
  if (r.owner === s.id) return apply(s, roomId, op, args, 0);
  args.async = true;
  if (server.post(r.owner, 'pvp', 'apply', roomId, op, args, 1)) return -1;
  return apply(s, roomId, op, args, 0); // 所有者已不在：接管
}

// ============================================================================
// 所有者线程
// ============================================================================

/**
 * 在房间所有者线程执行一个操作（server.post 投递）。所有者已变化时继续转发；所有者已离线时由当前线程接管。
 * @param {Session} s 所有者会话
 * @param {number} roomId
 * @param {string} op
 * @param {Object} args
 * @param {number} hop 转发次数
 * @returns {number}
 */
function apply(s, roomId, op, args, hop) {
  let r = getRoom(roomId);
  const req = args.req;
  const fail = (code) => {
    if (code > 0 && args.async && req) { const p = server.session(req.sid); if (p) p.reply(req.cmd, writer().u8(0).u8(code)); }
    return code;
  };
  if (!r) return fail(op === 'join' ? 4 : 19);
  if (r.owner !== s.id) {
    const owner = server.session(r.owner);
    if (owner && !owner.closed && hop < 3) { args.async = true; server.post(r.owner, 'pvp', 'apply', roomId, op, args, hop + 1); return -1; }
    r.owner = s.id;
  }
  // 清理已断线成员
  for (let i = 0; i < 8; i++) {
    const seat = r.seats[i];
    if (!seat.sid) continue;
    const p = server.session(seat.sid);
    if (!p || p.closed || p.characterId !== seat.cid) { r = leaveSeat(s, r, i, false); if (!r) return fail(op === 'join' ? 4 : 19); }
  }
  const seatOf = (sid) => r.seats.findIndex(x => x.sid === sid);
  const mine = req ? seatOf(req.sid) : -1;
  if (op !== 'join' && op !== 'deadline' && mine < 0) return fail(19);
  let code = 0;
  switch (op) {
    case 'join': code = opJoin(r, args); break;
    case 'seat': code = opSeat(s, r, mine, args.seat, args.state); break;
    case 'ready': code = opReady(r, mine, !!args.ready); break;
    case 'mode': code = opMode(r, mine, args.mode); break;
    case 'map': code = opMap(r, mine, args.map); break;
    case 'die': code = opDie(r, mine, args.killer); break;
    case 'timeout': code = opTimeout(r); break;
    case 'report': code = opReport(r, mine, args.scores, args.elapsed); break;
    case 'end': code = opEnd(r, mine); break;
    case 'leave': { const left = leaveSeat(s, r, mine, args.restore !== false); r = left; code = 0; break; }
    case 'deadline': code = opDeadline(r, args.gen, args.phase); break;
    default: code = 19;
  }
  if (r && r.state && getRoom(r.id)) saveRoom(r);
  return fail(code);
}

function opJoin(r, args) {
  const req = args.req;
  if (roomOf(req.sid) != null) return 19;
  if (r.channel !== req.channel) return 4;
  if (r.state !== 1 || r.mode === 6) return 19;
  if ((r.password || '') !== (args.password || '')) return 6;
  let seat = -1;
  const teams = [0, 0, 0];
  r.seats.forEach((x, i) => {
    if (!x.sid && x.team === EMPTY && seat < 0) seat = i;
    if (x.sid && x.team <= 2) teams[x.team]++;
  });
  if (seat < 0) return 4;
  const team = r.mode === 1 || r.mode === 4 ? 0 : (teams[1] < teams[2] ? 1 : 2);
  Object.assign(r.seats[seat], emptySeat(), { sid: req.sid, cid: req.cid, actor: req.actor, name: req.name, team, town: req.town });
  server.sharedSet(MEMBER + req.sid, r.id);
  saveRoom(r);
  const p = server.session(req.sid);
  if (p) p.post('trade', 'cancel');
  if (args.quick && p) p.reply(S().C2S.QUICK_JOIN_ROOM, writer().u8(1));
  if (p) p.notify(S().S2C.PVP_ROOMS, roomsBody([r]));
  publishSeats(r);
  if (p) {
    const w = writer().u8(1);
    for (const x of r.seats) w.u8(x.ready ? 1 : 0);
    p.reply(S().C2S.ENTER_PVP_ROOM, w);
    enterRoomArea(p, req.actor, req.town);
  }
  return 0;
}

/** 离开座位（A12 LeaveLocked）。返回更新后的房间，房间解散返回 null。 */
function leaveSeat(s, r, i, restore) {
  const seat = r.seats[i];
  if (!seat || !seat.sid) return r;
  const p = server.session(seat.sid);
  server.sharedSet(MEMBER + seat.sid);
  const wasOwner = r.owner === seat.sid;
  r.seats[i] = emptySeat();
  if (r.host === i) {
    const next = r.seats.findIndex(x => x.sid);
    if (next < 0) r.state = 0;
    else r.host = next;
  }
  if (r.state && (wasOwner || r.owner === seat.sid)) r.owner = r.seats[r.host].sid;
  if (p && restore) p.post('pvp', 'restoreTown');
  if (p) p.notify(S().S2C.PVP_SEATS, seatsBody(r));
  if (r.state) publishSeats(r);
  sendChannel(r, S().S2C.PVP_ROOM_STATE, stateBody(r), [p]);
  if (!r.state) {
    server.sharedSet(ROOM + r.id);
    log.info('决斗房解散', r.id);
    return null;
  }
  saveRoom(r);
  checkWinner(r);
  return r;
}

function opSeat(s, r, mine, seat, state) {
  if (!(seat >= 0 && seat < 8) || (state > 4 && state !== 254 && state !== 255)) return 19;
  const isHost = r.host === mine;
  const target = r.seats[seat];
  if ((state >= 254 && !isHost && seat !== mine) || (state < 254 && seat !== mine)) return 8;
  if (state === 254 && target.sid) { leaveSeat(s, r, seat, true); return 0; }
  if (r.state !== 1 || (state === 255 && target.sid)) return 19;
  if (state < 3 && ((r.mode === 1 || r.mode === 4) !== (state === 0))) return 19;
  target.team = state;
  target.ready = false;
  publishSeats(r);
  return 0;
}

function opReady(r, mine, ready) {
  if (r.state !== 1) return 19;
  const seat = r.seats[mine];
  if (seat.team > 2) return 18;
  if (mine !== r.host || !ready) {
    seat.ready = ready;
    sendMembers(r, S().S2C.PVP_READY, readyBody(mine, ready));
    return 0;
  }
  let players = 0;
  const teams = [0, 0, 0];
  for (let i = 0; i < 8; i++) {
    const x = r.seats[i];
    if (!x.sid || x.team > 2) continue;
    if (i !== mine && !x.ready) return 22;
    players++;
    teams[x.team]++;
  }
  if (players < 2 || (r.mode !== 1 && (!teams[1] || !teams[2]))) return 14;
  if (r.mode !== 1 && r.mode !== 2 && r.mode !== 3) return 19;
  if (r.mode === 3 && (teams[1] > 4 || teams[2] > 4)) return 14;
  if ((r.mode === 2 || r.mode === 3) && teams[1] !== teams[2]) return 14;
  let map = r.map;
  if (!map) map = rules().mapCount > 1 ? util.random(1, rules().mapCount - 1) : 0;
  r.state = 2;
  seat.ready = true;
  r.gen = (r.gen || 0) + 1;
  r.started = server.now;
  r.winner = EMPTY;
  r.resultsRequested = false;
  r.resultsSent = false;
  for (const x of r.seats) {
    x.alive = !!(x.sid && x.team <= 2);
    x.kills = 0; x.deaths = 0; x.score = 0; x.reported = false; x.ended = false;
  }
  sendMembers(r, S().S2C.PVP_READY, readyBody(mine, true));
  sendMembers(r, S().S2C.PVP_START, writer().u8(map & 0xFF).u8(wireMode(r.mode)));
  sendChannel(r, S().S2C.PVP_ROOM_STATE, stateBody(r));
  schedule(r, (r.mode === 3 ? rules().relayTime : rules().normalTime) + 5000, 'battle');
  log.info('决斗开始', r.id, '人数', players, '地图', map);
  return 0;
}

/** 全局定时器到点后把 deadline 投递给房间所有者线程。 */
function schedule(r, ms, phase) {
  const id = r.id, gen = r.gen;
  server.setTimeout(() => {
    const cur = getRoom(id);
    if (cur && cur.gen === gen) server.post(cur.owner, 'pvp', 'apply', id, 'deadline', { gen, phase }, 0);
  }, ms);
}

function opMode(r, mine, mode) {
  if (r.state !== 1 || !(mode >= 1 && mode <= 5) || r.mode === 6) return 19;
  if (mine !== r.host) return 8;
  r.mode = mode;
  let team = 1;
  for (const x of r.seats) if (x.sid) {
    x.team = mode === 1 || mode === 4 ? 0 : team;
    x.ready = false;
    team = team === 1 ? 2 : 1;
  }
  publishSeats(r);
  return 0;
}

function opMap(r, mine, map) {
  if (r.state !== 1 || !(map >= 0 && map < rules().mapCount)) return 19;
  if (mine !== r.host) return 8;
  r.map = map;
  sendChannel(r, S().S2C.PVP_ROOM_STATE, stateBody(r));
  return 0;
}

function opDie(r, mine, killer) {
  if (r.state !== 2 || r.resultsRequested) return 19;
  const seat = r.seats[mine];
  if (!seat.alive) return 18;
  let k = EMPTY;
  if (killer !== 0xFFFF) {
    k = r.seats.findIndex(x => x.sid && x.actor === killer);
    if (k < 0 || k === mine || !r.seats[k].alive || (r.mode !== 1 && r.seats[k].team === seat.team)) return 19;
  }
  seat.alive = false;
  seat.deaths++;
  if (k !== EMPTY) r.seats[k].kills++;
  sendMembers(r, S().S2C.PVP_DEATH, writer().u8(mine).u8(k));
  checkWinner(r);
  return 0;
}

function keyOf(r, i) { return r.mode === 1 ? i : r.seats[i].team; }

function checkWinner(r) {
  if (r.state !== 2 || r.resultsRequested) return;
  const living = new Set();
  for (let i = 0; i < 8; i++) { const x = r.seats[i]; if (x.sid && x.alive && x.team <= 2) living.add(keyOf(r, i)); }
  if (living.size > 1) return;
  r.winner = EMPTY;
  if (living.size === 1) {
    const k = Array.from(living)[0];
    for (let i = 0; i < 8; i++) if (r.seats[i].sid && r.seats[i].team <= 2 && keyOf(r, i) === k) { r.winner = i; break; }
  }
  requestResults(r);
}

/** 0:49 请求各客户端上报成绩（A12 RequestResults），5 秒后未全部上报也结算。 */
function requestResults(r) {
  if (r.resultsRequested) return;
  r.resultsRequested = true;
  r.gen = (r.gen || 0) + 1;
  sendMembers(r, S().S2C.PVP_REQUEST_RESULT, writer());
  schedule(r, 5000, 'report');
}

/** PVP_TIME_OUT（59，A12 未处理）：战斗时间到，按当前存活情况判定（多方存活为平局）。本服扩展，未在 DNF_test.exe 实测。 */
function opTimeout(r) {
  if (r.state !== 2 || r.resultsRequested) return 0;
  r.winner = EMPTY;
  const living = new Set();
  for (let i = 0; i < 8; i++) { const x = r.seats[i]; if (x.sid && x.alive && x.team <= 2) living.add(keyOf(r, i)); }
  if (living.size === 1) checkWinner(r);
  else requestResults(r);
  return 0;
}

function opReport(r, mine, scores, elapsed) {
  if (!r.resultsRequested) return 19;
  if (r.resultsSent) return 0;
  const seat = r.seats[mine];
  if (seat.team > 2) return 18;
  let total = 0;
  for (const v of scores || []) total += Number(v) >>> 0;
  if (total > 0x7FFFFFFF || elapsed > server.now - r.started + 10000) return 19;
  if (seat.reported) return 0;
  seat.score = total;
  seat.reported = true;
  for (const x of r.seats) if (x.sid && x.team <= 2 && !x.reported) return 0;
  settle(r);
  return 0;
}

function opEnd(r, mine) {
  if (!r.resultsSent) return 19;
  r.seats[mine].ended = true;
  for (const x of r.seats) if (x.sid && !x.ended) return 0;
  resetBattle(r);
  return 0;
}

function opDeadline(r, gen, phase) {
  if (r.gen !== gen || r.state !== 2) return 0;
  if (r.resultsSent) { resetBattle(r); return 0; }
  if (r.resultsRequested) { settle(r); return 0; }
  if (phase === 'battle') opTimeout(r);
  return 0;
}

/** A12 ResetBattle：胜者当房主，回到等待，全部取消准备。 */
function resetBattle(r) {
  if (r.winner < 8 && r.seats[r.winner].sid) {
    r.host = r.winner;
    r.owner = r.seats[r.host].sid;
  }
  r.state = 1;
  r.started = 0;
  r.resultsRequested = false;
  r.resultsSent = false;
  r.gen = (r.gen || 0) + 1;
  for (let i = 0; i < 8; i++) {
    r.seats[i].ready = false;
    if (r.seats[i].sid) sendMembers(r, S().S2C.PVP_READY, readyBody(i, false));
  }
  publishSeats(r);
  sendChannel(r, S().S2C.PVP_ROOM_STATE, stateBody(r));
}

// ============================================================================
// 结算（A12 pvp_settlement.cpp）
// ============================================================================

function converted(g) { return g > 20 ? 20 : g > 9 ? g - 9 : 0; }
function expectation(left, right, ctx) {
  const a = converted(left), b = converted(right);
  if (((a === 1 && b === 0) || (a === 0 && b === 1)) && (ctx == null || ctx < 0 || ctx > 9)) return (left - right) * 0.024 + 0.5;
  if (a === b) return 0.5;
  if (!a) return 0;
  if (!b) return 1;
  return (a - b) * 0.024 + 0.5;
}

function loadPvp(cid) {
  const c = db.queryOne('SELECT pvp_point, pvp_grade, win_point FROM characters WHERE id = ?', cid) || {};
  const rec = db.queryOne('SELECT wins, losses, draws FROM character_pvp WHERE character_id = ?', cid) || {};
  return { exp: Number(c.pvp_point || 0), grade: Number(c.pvp_grade || 0), winPoint: Number(c.win_point || 0),
    wins: Number(rec.wins || 0), losses: Number(rec.losses || 0), draws: Number(rec.draws || 0) };
}

/**
 * 结算：A12 期望值公式算决斗经验增减（负数在 9 段以下为 0、以上 ×0.9；10..15 段不掉段），段位按 pvp_ref 阈值，
 * 胜点（本服按 A12 awardsPoints 频道类型处理：个人赛胜者 人数+2、败者 (人数+1)>>名次；团队赛胜者 人数/2+(队内首名 3 否则 1)、败者 1）。
 * 每人收到 0:48 战绩与 0:47 结算；存档改动投递到各自线程 applyResult。
 */
function settle(r) {
  if (r.resultsSent || !r.resultsRequested) return;
  const chars = [];
  const ranking = [];
  const teams = {};
  for (let i = 0; i < 8; i++) {
    const x = r.seats[i];
    if (!x.sid) continue;
    chars[i] = loadPvp(x.cid);
    if (x.team <= 2) {
      ranking.push(i);
      const k = keyOf(r, i);
      (teams[k] = teams[k] || []).push(i);
    }
  }
  ranking.sort((a, b) => r.seats[b].score - r.seats[a].score || a - b);
  const winnerTeam = r.winner < 8 ? keyOf(r, r.winner) : EMPTY;
  const deltas = [], points = [], outcomes = [];
  const accumulate = (winner, loser) => {
    let a = 0, b = 0;
    const W = teams[winner] || [], L = teams[loser] || [];
    for (const slot of W) for (const o of L) a += expectation(chars[slot].grade, chars[o].grade, chars[slot].grade);
    for (const slot of L) for (const o of W) b += expectation(chars[slot].grade, chars[o].grade, -1);
    if (W.length > L.length) for (let m = L.length; m < W.length; m++) for (const pl of W) a += expectation(chars[pl].grade, 0);
    if (a + b <= 0) return 0;
    return (W.length + L.length) * b / (a + b);
  };
  for (const i of ranking) {
    const k = keyOf(r, i);
    const won = winnerTeam === k;
    const cur = chars[i];
    let score = 0;
    if (winnerTeam !== EMPTY) {
      if (won) {
        for (const other of Object.keys(teams)) if (Number(other) !== k) score += accumulate(k, Number(other));
        score /= teams[k].length;
      } else score = -accumulate(winnerTeam, k) / teams[k].length;
    }
    if (r.mode !== 1 && won && cur.grade > 10) {
      const otherTeam = k === 1 ? 2 : 1;
      if (!(teams[otherTeam] || []).some(o => chars[o].grade > 9)) score = 0;
    }
    let delta = Math.trunc(score * 1000);
    if (delta < 0) delta = cur.grade <= 9 ? 0 : Math.trunc(delta * 0.9);
    let exp = Math.max(0, Math.min(0x7FFFFFFF, cur.exp + delta));
    if (cur.grade >= 10 && cur.grade <= 15 && exp < lower(cur.grade)) exp = lower(cur.grade) + 1;
    delta = exp - cur.exp;
    let pts = 0;
    if (winnerTeam !== EMPTY) {
      const rank = ranking.indexOf(i);
      if (r.mode === 1) pts = won ? ranking.length + 2 : (rank ? ((ranking.length + 1) >> rank) : 1);
      else {
        let own = 0;
        for (let j = 0; j < rank; j++) if (keyOf(r, ranking[j]) === k) own++;
        pts = won ? Math.floor(ranking.length / 2) + (own ? 1 : 3) : 1;
      }
    }
    deltas[i] = delta;
    points[i] = pts;
    outcomes[i] = winnerTeam === EMPTY ? 0 : won ? 1 : 2;
    cur.exp = exp;
    cur.grade = gradeOf(exp);
    cur.winPoint += pts;
    if (outcomes[i] === 1) cur.wins++; else if (outcomes[i] === 2) cur.losses++; else cur.draws++;
  }
  r.resultsSent = true;
  r.gen = (r.gen || 0) + 1;
  for (let i = 0; i < 8; i++) {
    const x = r.seats[i];
    if (!x.sid) continue;
    const p = server.session(x.sid);
    const cur = chars[i];
    const participant = deltas[i] !== undefined;
    if (participant) {
      if (p) p.post('pvp', 'applyResult', x.cid, deltas[i], cur.grade, points[i], outcomes[i], r.mode);
      else applyOffline(x.cid, deltas[i], cur.grade, points[i], outcomes[i]);
    }
    if (!p) continue;
    p.notify(S().S2C.PVP_RECORD, writer().u32(cur.wins).u32(cur.losses).u32(cur.exp).u32(lower(cur.grade)).u32(upper(cur.grade)).u8(cur.grade).u8(0));
    const w = writer().u8(r.winner).u32(cur.winPoint).u8(cur.grade).i32(deltas[i] || 0).u8(ranking.length);
    for (const j of ranking) {
      const c = chars[j];
      w.u16(r.seats[j].actor).u32(r.seats[j].score).u8(c.grade).u32(c.exp).u32(lower(c.grade)).u32(upper(c.grade)).u32(r.seats[j].kills).u32(r.seats[j].deaths);
    }
    w.u16(ranking.length ? r.seats[ranking[0]].actor : 0).u16(0xFFFF).u32(0).u8(r.winner === EMPTY ? 1 : 0);
    p.notify(S().S2C.PVP_RESULT, w);
  }
  schedule(r, 30000, 'result');
  log.info('决斗结算', r.id, '胜者座位', r.winner, '经验变化', JSON.stringify(deltas), '胜点', JSON.stringify(points));
}

/**
 * 在角色自己的线程写入结算（决斗经验 pvp_point、段位 pvp_grade、胜点 win_point、character_pvp 胜负场），并推 0:37（含胜点）。
 * @param {Session} s
 */
function applyResult(s, cid, delta, grade, points, outcome, mode) {
  if (!s.ch || s.ch.id !== cid) { applyOffline(cid, delta, grade, points, outcome); return; }
  s.ch.pvpPoint = Math.max(0, Number(s.ch.pvpPoint || 0) + delta);
  s.ch.pvpGrade = grade;
  s.ch.winPoint = Number(s.ch.winPoint || 0) + points;
  recordOutcome(cid, outcome);
  require('exp').sendExpUp(s);
  if (outcome===1 && [1,2,3].includes(mode)) require('fatigue').apEvent(s,17+mode);
}

function applyOffline(cid, delta, grade, points, outcome) {
  db.exec('UPDATE characters SET pvp_point = GREATEST(0, pvp_point + ?), pvp_grade = ?, win_point = win_point + ? WHERE id = ?', delta, grade, points, cid);
  recordOutcome(cid, outcome);
}

function recordOutcome(cid, outcome) {
  db.exec('INSERT INTO character_pvp (character_id, wins, losses, draws) VALUES (?, ?, ?, ?) '
    + 'ON DUPLICATE KEY UPDATE wins = wins + VALUES(wins), losses = losses + VALUES(losses), draws = draws + VALUES(draws)',
    cid, outcome === 1 ? 1 : 0, outcome === 2 ? 1 : 0, outcome === 0 ? 1 : 0);
}

// ============================================================================
// 其他
// ============================================================================

/** 离开房间后回城（自己线程）：0:24 重新进入当前城镇区域。 */
function restoreTown(s) {
  if (!s.ch) return;
  require('town').enterTown(s, s.ch.village, s.ch.area, s.ch.posX, s.ch.posY, s.ch.direction);
}

/** 断线/返回选角：离开所在房间（不回城）。 */
function leaveOnExit(s) {
  const id = roomOf(s.id);
  if (id == null) return;
  if (!getRoom(id)) { server.sharedSet(MEMBER + s.id); return; }
  request(s, 'leave', { restore: false }, S().C2S.SET_PVP_SEAT_STATE);
}

/** 决斗房聊天（17 号类型 5 全房间、9 同队，A12 PvpRegistry::Chat）：0:12 C# 格式 {类型, u16 actor, u32 长度, 文本}。 */
function chat(s, type, text) {
  const id = roomOf(s.id);
  const r = id != null ? getRoom(id) : null;
  if (!r) return 0;
  const mine = r.seats.findIndex(x => x.sid === s.id);
  if (mine < 0) return 0;
  const team = r.seats[mine].team;
  if (type === 9 && (r.mode <= 1 || team < 1 || team > 2)) return 0;
  const bytes = util.gbk(text);
  const body = writer().u8(type).u16(P().actorId(s.ch.id)).u8(1).u32(bytes.length).bytes(bytes);
  let n = 0;
  r.seats.forEach((x) => { if (x.sid && (type !== 9 || x.team === team)) { const p = server.session(x.sid); if (p) { p.notify(S().S2C.CHAT, body); n++; } } });
  return n;
}

/** 本频道全部房间（练习房除外）。 */
function listRooms(channelId) {
  const seen = new Set(), out = [];
  for (const p of server.sessions()) {
    const id = roomOf(p.id);
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    const r = getRoom(id);
    if (r && r.channel === channelId && r.mode !== 6) out.push(r);
  }
  return out;
}

/** 0:41 发送本频道房间列表（进入决斗频道时可调用）。 */
function sendRoomList(s) {
  s.notify(S().S2C.PVP_ROOMS, roomsBody(listRooms(s.channelId)));
}

/** 读取当前房间（调试/测试）。 */
function roomOfSession(sid) {
  const id = roomOf(sid);
  return id != null ? getRoom(id) : null;
}

module.exports = {
  rules, gradeOf, create, join, quickJoin, request, apply, applyResult, restoreTown, leaveOnExit, chat, listRooms, sendRoomList, roomOfSession,
  roomsBody, stateBody, seatsBody,
};
