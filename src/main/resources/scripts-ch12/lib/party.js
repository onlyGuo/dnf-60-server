// @kind library
// @name party
// @title 组队
// @category 组队
// @desc A12 PartyRegistry 移植：队伍表放在 server.sharedGet（跨线程，内存）。12 设置队伍、10/11 邀请/应答（type 0 组队）、13 离队、14 踢人、131 换队长；0:9 队伍信息（A12 布局）、0:7 邀请、0:8 已接受、0:10 踢出、0:26 房主、0:11 P2P 地址（需要 SET_IP 登记地址）。队伍不持久化，断线后成员自动失效。

'use strict';

const P = require('proto');

const KEY_PARTY = 'party.p.';
const KEY_OF = 'party.of.';
const KEY_INV = 'party.inv.';
const KEY_NEXT = 'party.next';
const KEY_ADDR = 'net.addr.';
/** 邀请有效期（A12 30 秒）。 */
const INVITE_MS = 30000;

/** A12 错误码。 */
const ERR = Object.freeze({ OFFLINE: 3, FULL: 4, NOT_LEADER: 8, ALREADY: 18, INVALID: 19 });

function n(id) { return server.session(id); }

/** 成员会话是否仍然有效（在线且角色未变）。 */
function alive(m) {
  if (!m) return false;
  const peer = n(m.sid);
  return !!(peer && !peer.closed && peer.characterId === m.cid);
}

// Changes to the same party can originate from different session lanes.
// Always compare the original JSON snapshot, including the seat map.
const MAX_RETRIES = 16;
function cas(k, before, after) { return server.sharedCompareAndSet(k, before, after); }
function copy(p) { return Object.assign({}, p, { members: p.members.slice() }); }
function forget(m, id) {
  cas(KEY_OF + m.cid, id, null);
}

/**
 * 按编号取队伍（自动清理失效成员、选新队长，没人时删除）。
 * @param {number} id
 * @returns {Object|null} {id, channel, title, capacity, name, leader, members:[{sid,cid,actor,name}|null ×4]}
 */
function byId(id) {
  if (!id) return null;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const prev = server.sharedGet(KEY_PARTY + id, null);
    if (!prev) return null;
    const gone = prev.members.filter(m => m && !alive(m));
    if (!gone.length && prev.members[prev.leader]) return prev;
    const p = copy(prev);
    for (const m of gone) p.members[prev.members.indexOf(m)] = null;
    if (!p.members[p.leader]) p.leader = p.members.findIndex(Boolean);
    const next = p.leader < 0 ? null : p;
    if (!cas(KEY_PARTY + id, prev, next)) continue;
    for (const m of gone) forget(m, id);
    return next;
  }
  return null;
}

/**
 * 角色所在队伍（校验成员身份）。
 * @param {Session|RemoteSession} s
 * @returns {Object|null}
 */
function of(s) {
  const cid = s.ch ? s.ch.id : s.characterId;
  if (!cid) return null;
  const id = server.sharedGet(KEY_OF + cid, 0);
  const p = byId(id);
  // During an admission a reverse key can be reserved just before seat CAS.
  // A reader must not erase the in-progress claim.
  return p && p.members.some(m => m && m.cid === cid && m.sid === s.id) ? p : null;
}

/** 有效成员数。 */
function memberCount(p) {
  return p ? p.members.filter(m => !!m).length : 0;
}

/** 是否队长。 */
function isLeader(p, s) {
  const m = p && p.members[p.leader];
  return !!(m && m.sid === s.id);
}

/** 座位顺序的成员 actor。 */
function actors(p) {
  return p.members.filter(m => !!m).map(m => m.actor);
}

/** 除自己外的成员会话 id。 */
function otherSessions(p, s) {
  return p.members.filter(m => m && m.sid !== s.id).map(m => m.sid);
}

/** 房主座位（A12 HostSlot：无队伍 0，有队伍为队长座位）。 */
function hostSlot(s) {
  const p = of(s);
  return p ? p.leader : 0;
}

function seatOf(p, sid) {
  return p.members.findIndex(m => m && m.sid === sid);
}

function memberRecord(s) {
  return { sid: s.id, cid: s.ch.id, actor: P.actorId(s.ch.id), name: s.ch.name };
}

/** 按 actor 找同频道在线角色。 */
function findByActor(s, actor) {
  for (const peer of server.sessions()) {
    if (peer.closed || peer.channelId !== s.channelId || !peer.characterId) continue;
    if (P.actorId(peer.characterId) === actor) return peer;
  }
  return null;
}

/**
 * 0:9 队伍信息。C# 单人布局为 u16 1 + u16 队伍号 + u8 模式 + u8 标题 + u8 副本等级 + 4×(u16 actor/0xFFFF, u8 0) + u8 队长；
 * A12 Publish 按模式省略字段：模式 0 全量、1 只有标题与人数上限、2 只有成员与队长、3 解散（无后续字段）。
 * 这里按 A12 分模式、字段宽度按 C#（标题为 0 时写自定义队名，再写座位标记和人数上限）。
 * @param {Object} p
 * @param {number} mode
 * @returns {PacketWriter}
 */
function infoBody(p, mode) {
  const w = writer().u16(1).u16(p.id).u8(mode);
  if (mode <= 1) {
    const title = p.title || 0;
    w.u8(title);
    if (title === 0) w.lenStr(p.name || ''); // GBK length + bytes
    w.u8(0).u8(p.capacity || 4).u16(0xFFFF).u8(0);
  }
  if (mode === 0 || mode === 2) {
    for (let i = 0; i < 4; i++) {
      const m = p.members[i];
      w.u16(m ? m.actor : 0xFFFF).u8(m ? 1 : 0xFF);
    }
    w.u8(0).u8(p.leader);
  }
  return w;
}

/**
 * 下发队伍信息（A12 Publish）：模式 0/2 在需要时补发外观（0:2 + 0:3），先发 0:11 P2P 地址，再发 0:9。
 * @param {Object|null} p
 * @param {number} mode 0 全量 1 设置 2 成员变化 3 解散
 * @param {number} [targetSid] 只发给该会话
 */
function publish(p, mode, targetSid) {
  if (!p) return;
  const members = p.members.filter(m => !!m);
  const targets = targetSid ? [targetSid] : members.map(m => m.sid);
  // Town peers already have each other's character records from town.join.
  // Do not replace freshly populated peer records via late asynchronous 0:2.
  if (mode !== 3) {
    for (const m of members) for (const t of targets) {
      if (t !== m.sid && (!server.sharedGet('town.p.' + t, null) || !server.sharedGet('town.p.' + m.sid, null)))
        server.post(m.sid, 'town', 'sendIdentityTo', t);
    }
  }
  // A12 starts UDP when PARTY_INFO is consumed. Bind the addresses first.
  if (mode === 0 || mode === 2) sendNetwork(p, targetSid);
  const body = infoBody(p, mode).toBytes();
  for (const t of targets) { const peer = n(t); if (peer && !peer.closed) peer.notify(9, body); }
}

/**
 * 0:11 P2P 地址（A12 BuildPeerAddresses）：u8 数量 + N×(u16 actor, u32 内网 IP, u32 外网 IP, u16 端口, u32 账号, u8 NAT 类型, u32 MTU, u8 健康度)。
 * 地址由 SET_IP（2 号）登记到 server.sharedGet('net.addr.<会话>')，见 registerPeerAddress；没有地址的成员跳过，全部没有时不发。
 */
function sendNetwork(p, targetSid) {
  const rows = [];
  for (const m of p.members) {
    if (!m) continue;
    const a = server.sharedGet(KEY_ADDR + m.sid, null);
    const peer = n(m.sid);
    if (!a || !peer) continue;
    rows.push({ m, a, peer });
  }
  if (!rows.length) return;
  const w = writer().u8(rows.length);
  for (const r of rows) {
    w.u16(r.m.actor).u32(r.a.inner >>> 0).u32(r.a.outer >>> 0).u16(r.a.port).u32(r.peer.accountId).u8(r.a.nat).u32(r.a.mtu).u8(r.a.stamina == null ? 100 : r.a.stamina);
  }
  const body = w.toBytes();
  const targets = targetSid ? [targetSid] : rows.map(r => r.m.sid);
  for (const t of targets) { const peer = n(t); if (peer) peer.notify(11, body); }
}

/**
 * 登记 P2P 地址（A12 ReadPeerAddress，供 2 号 SET_IP 协议调用）：载荷 u8 NAT(1..4) + u32 内网 IP + u32 外网 IP + u16 端口 + u32 MTU
 * + u32 长度 + 字符串。外网 IP 必须等于 TCP 连接的来源地址。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean}
 */
function registerPeerAddress(s, pkt) {
  if (pkt.length() < 19) return false;
  const nat = pkt.u8(), inner = pkt.u32(), outer = pkt.u32(), port = pkt.u16(), mtu = pkt.u32();
  if (nat < 1 || nat > 4 || !inner || !outer || !port || mtu < 576 || mtu > 65507) return false;
  const ip = s.remoteIp.split('.').map(Number);
  const connected = ((ip[0] | (ip[1] << 8) | (ip[2] << 16) | (ip[3] << 24)) >>> 0);
  if ((outer >>> 0) !== connected) return false;
  server.sharedSet(KEY_ADDR + s.id, { nat, inner, outer, port, mtu, stamina: s.ch ? s.ch.stamina : 100 });
  const p = s.ch ? of(s) : null;
  if (p) sendNetwork(p);
  return true;
}

function record(s) {
  return s.ch ? memberRecord(s) : { sid: s.id, cid: s.characterId, actor: P.actorId(s.characterId), name: s.characterName };
}

// Claim an unused id before publishing the reverse index. If two people
// accept a solo leader's invitations together only one leader row survives.
function create(s, batch) {
  const leader = record(s);
  for (let i = 0; i < MAX_RETRIES; i++) {
    const head = server.sharedGet(KEY_NEXT, null);
    const id = head && head < 0xfffe ? head : 1;
    if (!cas(KEY_NEXT, head, id + 1)) continue;
    const p = {
      id, channel: s.channelId, title: 0, capacity: 4, name: '', leader: 0,
      members: [leader, null, null, null], batch: batch || 0
    };
    if (!cas(KEY_PARTY + id, null, p)) continue;
    if (cas(KEY_OF + leader.cid, null, id)) return p;
    cas(KEY_PARTY + id, p, null);
    return of(s);
  }
  return null;
}

/** 正在副本或选择界面时不能操作队伍（A12）。 */
function busy(s) {
  return !!(s.data && (s.data.inDungeon || s.data.inSelect));
}

/**
 * 12 SET_PARTY_INFO（A12）：请求 u8 标题（0..6；0 时后跟 u32 长度 + 队名 ≤31 字节）+ u8 人数上限（1..4）+ 2 字节。
 * 没有队伍时创建（0:9 模式 0），已有队伍时只有队长能改（模式 1）；人数少于现有成员回 4。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {number} 错误码，0 成功
 */
function setInfo(s, pkt) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const title = pkt.u8();
  let name = '';
  if (title === 0) {
    const len = pkt.u32();
    if (len > 31) return ERR.INVALID;
    name = len ? util.fromGbk(pkt.bytes(len)) : '';
  }
  const capacity = pkt.u8();
  if (title > 6 || capacity < 1 || capacity > 4) return ERR.INVALID;
  for (let i = 0; i < MAX_RETRIES; i++) {
    const mine = of(s);
    const cohort = s.data.partyBatch;
    const prev = mine || create(s, cohort && cohort.until > server.now ? cohort.id : 0);
    if (!prev || !isLeader(prev, s)) return ERR.INVALID;
    if (memberCount(prev) > capacity) return ERR.FULL;
    const p = Object.assign({}, prev, { title, capacity, name });
    if (!cas(KEY_PARTY + p.id, prev, p)) continue;
    publish(p, mine ? 1 : 0);
    return 0;
  }
  return ERR.INVALID;
}

/**
 * 10 REQ_PEER type 0（A12 PartyRegistry::Invite）：请求 u16 目标 actor + u8 类型 + u32 参数。目标收到 0:7
 * {u16 actor, u8 0, u32 参数, u16 已用疲劳, u16 健康度}。
 * @param {Session} s
 * @param {number} targetActor
 * @param {number} arg
 * @returns {number} 错误码
 */
function invite(s, targetActor, arg) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const target = findByActor(s, targetActor);
  if (!target || target.id === s.id) return ERR.OFFLINE;
  const mine = of(s), theirs = of(target);
  if (mine && theirs) return ERR.ALREADY;
  const p = mine || theirs;
  if (p) {
    const leader = p.members[p.leader];
    if (leader.sid !== (mine ? s.id : target.id)) return ERR.INVALID;
    if (memberCount(p) >= p.capacity) return ERR.FULL;
  }
  const key = KEY_INV + target.characterId;
  // Invitations initiated before the first acceptance share the same
  // cohort. Never follow the sender into an unrelated or re-created team.
  if (!mine && (!s.data.partyBatch || s.data.partyBatch.until <= server.now)) {
    s.data.partyBatch = { id: server.now, until: server.now + INVITE_MS };
  }
  const entry = {
    sid: s.id, cid: s.ch.id, actor: P.actorId(s.ch.id), targetSid: target.id,
    expires: server.now + INVITE_MS, batch: mine ? 0 : s.data.partyBatch.id,
    sourceParty: mine ? mine.id : 0, targetParty: theirs ? theirs.id : 0,
  };
  // One leader can receive more than one join request. Only actual seats count.
  for (let i = 0; ; i++) {
    const old = server.sharedGet(key, null);
    const rows = pendingRows(old, target.id);
    if (i >= MAX_RETRIES || rows.length >= 16 || rows.some(x => x.actor === entry.actor)) return ERR.ALREADY;
    if (cas(key, old, { targetSid: target.id, rows: rows.concat([entry]) })) break;
  }
  target.notify(7, writer().u16(entry.actor).u8(0).u32(arg >>> 0).u16(s.ch.fatigueUsed).u16(s.ch.stamina));
  return 0;
}

function pendingRows(old, sid) {
  if (!old || old.targetSid !== sid || !Array.isArray(old.rows)) return [];
  return old.rows.filter(x => x.expires > server.now && alive(x));
}
function takeInvite(s, actor) {
  const key = KEY_INV + s.ch.id;
  for (let i = 0; i < MAX_RETRIES; i++) {
    const old = server.sharedGet(key, null);
    const rows = pendingRows(old, s.id);
    const pos = rows.findIndex(x => x.actor === actor);
    if (pos < 0) return null;
    const selected = rows.splice(pos, 1)[0];
    if (cas(key, old, rows.length ? { targetSid: s.id, rows } : null)) return selected;
  }
  return null;
}

/**
 * 11 RES_PEER type 0 接受（A12 PartyRegistry::Accept）：加入（或与对方组成）队伍，邀请方收到 0:8 {u16 应答者 actor, u8 0, u32 邀请方 actor}，
 * 全队收到 0:9 模式 0，确保新队员也能获得队名和人数上限。
 * @param {Session} s 应答方
 * @param {number} sourceActor 邀请方 actor
 * @returns {number} 错误码
 */
function accept(s, sourceActor) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const pending = takeInvite(s, sourceActor);
  if (!pending) return ERR.INVALID;
  const source = n(pending.sid);
  if (!source || source.closed || source.characterId !== pending.cid || source.channelId !== s.channelId) return ERR.OFFLINE;
  const sp = of(source), tp = of(s);
  const sameBatch = sp && pending.sourceParty === 0 && pending.batch &&
    sp.batch === pending.batch && isLeader(sp, source);
  if (((sp ? sp.id : 0) !== pending.sourceParty && !sameBatch) ||
    (tp ? tp.id : 0) !== pending.targetParty) return ERR.INVALID;
  if (sp && tp) return ERR.ALREADY;
  const initial = sp || tp || create(source, pending.batch);
  const leader = tp ? s : source;
  const joining = record(tp ? source : s);
  if (!initial || !isLeader(initial, leader) || (!sp && !tp && initial.batch !== (pending.batch || 0))) return ERR.INVALID;
  if (!cas(KEY_OF + joining.cid, null, initial.id)) return ERR.ALREADY;
  let committed = false;
  try {
    for (let i = 0; i < MAX_RETRIES; i++) {
      const prev = byId(initial.id);
      if (!prev || !isLeader(prev, leader) || prev.channel !== s.channelId || !alive(joining)) return ERR.INVALID;
      const free = prev.members.findIndex(m => !m);
      if (memberCount(prev) >= prev.capacity || free < 0) return ERR.FULL;
      const p = copy(prev);
      p.members[free] = joining;
      if (!cas(KEY_PARTY + p.id, prev, p)) continue;
      committed = true;
      source.notify(8, writer().u16(P.actorId(s.ch.id)).u8(0).u32(pending.actor));
      // The newcomer has no previous team metadata. Send one full snapshot.
      publish(byId(p.id), 0);
      return 0;
    }
    return ERR.INVALID;
  } finally {
    if (!committed) forget(joining, initial.id);
  }
}

/**
 * 11 RES_PEER type 0 拒绝（body[7] == 0x83）：邀请方收到 1:11 {0, 0x83, 0}。
 * @param {Session} s
 * @param {number} sourceActor
 * @returns {number}
 */
function reject(s, sourceActor) {
  if (!s.ch) return ERR.INVALID;
  const pending = takeInvite(s, sourceActor);
  if (!pending) return ERR.INVALID;
  const source = n(pending.sid);
  if (!source || source.closed || source.characterId !== pending.cid || source.channelId !== s.channelId) return ERR.OFFLINE;
  source.reply(11, writer().u8(0).u8(0x83).u8(0));
  return 0;
}

/** 从队伍移除会话（A12 LeaveLocked）：剩余成员收到 0:9 模式 2，离开者收到模式 2；最后一人离开时解散（模式 3）。 */
function removeMember(p, sid, kickBy) {
  for (let i = 0; i < MAX_RETRIES; i++) {
    const prev = server.sharedGet(KEY_PARTY + p.id, null);
    if (!prev || (kickBy && !isLeader(prev, kickBy))) return ERR.INVALID;
    const seat = seatOf(prev, sid);
    if (seat < 0) return ERR.INVALID;
    const next = copy(prev), m = prev.members[seat];
    next.members[seat] = null;
    if (!next.members[next.leader]) next.leader = next.members.findIndex(Boolean);
    if (!cas(KEY_PARTY + p.id, prev, next.leader < 0 ? null : next)) continue;
    forget(m, p.id);
    if (kickBy) for (const member of prev.members) {
      const peer = member && n(member.sid);
      if (peer && !peer.closed) peer.notify(10, writer().u8(seat).u8(0));
    }
    const peer = n(sid);
    if (peer && !peer.closed && peer.characterId === m.cid) peer.notify(9, infoBody(next, next.leader < 0 ? 3 : 2).toBytes());
    if (next.leader >= 0) publish(byId(p.id), 2);
    return 0;
  }
  return ERR.INVALID;
}

/**
 * 副本内放弃回城时离队（A12）：绕过 busy()，仅从匹配 partyId 的队伍移除自己，
 * 给自己发 0:9 模式 2，给剩余成员发 0:11 + 0:9 模式 2（副本内客户端会同时移除离队者实体与地图标记）。
 * @param {Session} s
 * @param {number} [partyId] 仅当当前队伍 id 匹配时离队
 * @returns {number} 错误码，0 表示成功离队
 */
function leaveDungeon(s, partyId) {
  if (!s.ch) return ERR.INVALID;
  const p = of(s);
  if (!p || (partyId && p.id !== partyId)) return ERR.INVALID;
  s.data.partyBatch = null;
  return removeMember(p, s.id);
}

/**
 * 13 LEAVE_PARTY（A12）：副本中不能离队（19）。
 * @param {Session} s
 * @returns {number}
 */
function leave(s) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const p = of(s);
  if (!p) return ERR.INVALID;
  s.data.partyBatch = null;
  return removeMember(p, s.id);
}

/**
 * 14 WALKOUT_PARTY（踢人）/ 131 CHANGE_HOST（换队长），请求 u8 座位（A12 ControlMember）。只有队长能操作（8）；
 * 全队先收到 踢人 0:10 {座位, 0} / 换队长 0:26 {座位}，然后 0:9 模式 2。
 * @param {Session} s
 * @param {number} seat
 * @param {boolean} kick
 * @returns {number}
 */
function control(s, seat, kick) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const p = of(s);
  if (!p) return ERR.INVALID;
  if (!isLeader(p, s)) return ERR.NOT_LEADER;
  if (seat >= 4 || !p.members[seat]) return ERR.INVALID;
  if (p.members[seat].sid === s.id) return ERR.ALREADY;
  if (kick) return removeMember(p, p.members[seat].sid, s);
  const next = Object.assign({}, p, { leader: seat });
  if (!cas(KEY_PARTY + p.id, p, next)) return ERR.INVALID;
  const body = writer().u8(seat).toBytes();
  for (const m of p.members) { if (!m) continue; const peer = n(m.sid); if (peer) peer.notify(26, body); }
  publish(next, 2);
  return 0;
}

function details(s) {
  const bytes = require('charstats').buildStats(s.ch, 1).toBytes();
  return Array.from(bytes, v => v & 255);
}
function stamp(p) {
  return p && JSON.stringify([p.id, p.leader, p.members.map(m => m && [m.sid, m.cid])]);
}
/**
 * 队长打开地下城选择（A12 PartyRegistry::BeginSelection）：全队收到 0:3 {u8 人数, N×(u16 actor, u8 1)}、全员 0:2 资料、0:26 {队长座位}、0:27 选择界面，
 * 队员线程记录进图入口并离开城镇。
 * @param {Session} s 队长
 * @param {Object} p
 */
function beginSelection(s, p) {
  const members = p.members.filter(Boolean);
  const token = s.data.selectionSeq = (s.data.selectionSeq || 0) + 1;
  const sel = s.data.partySelect = { partyId: p.id, leaderSid: s.id, cid: s.ch.id, token, stamp: stamp(p), details: {} };
  sel.details[s.id] = details(s);
  const dg = require('dungeon');
  dg.setNamedTimer(s, 'partyRoster', () => {
    if (s.data.partySelect === sel && sel.details && s.data.inSelect) dg.leaveSelect(s);
  }, 5000);
  for (const m of members) if (m.sid !== s.id)
    server.post(m.sid, 'party', 'memberSelection', p.id, s.id, m.cid, token, sel.stamp);
}
function memberSelection(s, partyId, leaderSid, cid, token, expected) {
  if (!s.ch || s.ch.id !== cid) return;
  const p = of(s);
  if (!p || p.id !== partyId || p.members[p.leader].sid !== leaderSid || stamp(p) !== expected) return;
  const dg = require('dungeon');
  if (dg.active(s)) {
    if (!s.data.dg.clearSent || s.data.dg.leaderSid !== leaderSid) return;
    dg.endRun(s);
  }
  s.data.partySelect = { partyId, leaderSid, cid, token };
  dg.saveEntrance(s);
  s.data.inSelect = true;
  require('town').leave(s, p);
  server.post(leaderSid, 'party', 'selectionDetail', token, s.id, cid, JSON.stringify(details(s)));
}
function sendDetails(peer, p, rows) {
  const state = writer().u8(memberCount(p));
  for (const m of p.members) if (m) state.u16(m.actor).u8(1);
  peer.notify(3, state.toBytes());
  for (const m of p.members) if (m) peer.notify(2, writer().bytes(rows[m.sid]).toBytes());
}
function selectionDetail(s, token, sid, cid, serialized) {
  const r = s.data.partySelect;
  if (!r || !r.details || !s.ch || !s.data.inSelect || r.cid !== s.ch.id || r.token !== token || r.leaderSid !== s.id) return;
  const p = of(s);
  if (!p || stamp(p) !== r.stamp || !p.members.some(m => m && m.sid === sid && m.cid === cid)) return;
  r.details[sid] = JSON.parse(serialized);
  const members = p.members.filter(Boolean);
  if (members.some(m => !r.details[m.sid] || !alive(m))) return;
  const dg = require('dungeon');
  dg.clearNamedTimer(s, 'partyRoster');
  const host = writer().u8(p.leader).toBytes(), sel = dg.selectionBody(s, actors(p)).toBytes();
  const rows = r.details;
  r.details = null;
  for (const m of members) {
    const peer = n(m.sid);
    if (!peer || peer.closed || peer.characterId !== m.cid) continue;
    sendDetails(peer, p, rows);
    peer.notify(26, host);
    peer.notify(27, sel);
  }
}

// Channel disconnect and return-to-selection must also remove members
// when ordinary leave is blocked by inSelect / inDungeon.
function exit(s) {
  if (!s.ch) return;
  const cid = s.ch.id;
  const pending = server.sharedGet(KEY_INV + cid, null);
  if (pending && (!pending.targetSid || pending.targetSid === s.id)) cas(KEY_INV + cid, pending, null);
  const id = server.sharedGet(KEY_OF + cid, 0);
  const p = id && server.sharedGet(KEY_PARTY + id, null);
  const dg = s.data.dg;
  const sel = s.data.partySelect;
  if (dg && dg.leaderSid) server.post(dg.leaderSid, 'dungeon', 'dropFollower', s.id);
  if (dg && dg.followers) {
    for (const sid of dg.followers) server.post(sid, 'dungeon', 'leaderLeft', s.id, dg.partyId);
  }
  if (sel && sel.leaderSid === s.id) {
    const members = p && p.members || [];
    for (const m of members) if (m && m.sid !== s.id) server.post(m.sid, 'dungeon', 'selectionEnded', sel.partyId, s.id);
  }
  s.data.partyBatch = null;
  s.data.partySelect = null;
  s.data.partyEntry = null;
  s.data.inSelect = false;
  s.data.inDungeon = false;
  s.data.dg = null;
  if (p && seatOf(p, s.id) >= 0) removeMember(p, s.id);
}

module.exports = {
  stamp, selectionDetail, sendDetails, details,
  exit,
  ERR, INVITE_MS, byId, of, memberCount, isLeader, actors, otherSessions, hostSlot, findByActor, infoBody, publish,
  sendNetwork, registerPeerAddress, setInfo, invite, accept, reject, leave, leaveDungeon, control, beginSelection, memberSelection,
};
