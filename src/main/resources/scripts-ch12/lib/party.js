// @kind library
// @name party
// @title 组队
// @category 组队
// @desc A12 PartyRegistry 移植：队伍表放在 server.sharedGet（跨线程，内存）。12 设置队伍、10/11 邀请/应答（type 0 组队）、13 离队、14 踢人、131 换队长；0:9 队伍信息（C# 布局）、0:7 邀请、0:8 已接受、0:10 踢出、0:26 房主、0:11 P2P 地址（需要 SET_IP 登记地址）。队伍不持久化，断线后成员自动失效。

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

function save(p) { server.sharedSet(KEY_PARTY + p.id, p); }

/**
 * 按编号取队伍（自动清理失效成员、选新队长，没人时删除）。
 * @param {number} id
 * @returns {Object|null} {id, channel, title, capacity, name, leader, members:[{sid,cid,actor,name}|null ×4]}
 */
function byId(id) {
  if (!id) return null;
  const p = server.sharedGet(KEY_PARTY + id, null);
  if (!p) return null;
  let dirty = false;
  for (let i = 0; i < 4; i++) {
    if (p.members[i] && !alive(p.members[i])) {
      server.sharedSet(KEY_OF + p.members[i].cid);
      p.members[i] = null;
      dirty = true;
    }
  }
  if (!p.members[p.leader]) {
    const idx = p.members.findIndex(m => !!m);
    if (idx < 0) { server.sharedSet(KEY_PARTY + id); return null; }
    p.leader = idx;
    dirty = true;
  }
  if (dirty) save(p);
  return p;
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
  if (!p) { if (id) server.sharedSet(KEY_OF + cid); return null; }
  if (!p.members.some(m => m && m.cid === cid)) { server.sharedSet(KEY_OF + cid); return null; }
  return p;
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
 * 这里按 A12 分模式、字段宽度按 C#（标题后一字节写人数上限；A12 标题为 0 时的自定义队名字符串 C# 布局没有，不下发）。
 * @param {Object} p
 * @param {number} mode
 * @returns {PacketWriter}
 */
function infoBody(p, mode) {
  const w = writer().u16(1).u16(p.id).u8(mode);
  if (mode <= 1) {
    const title = p.title || 0;
    w.u8(title);
    if (title === 0) w.u32(0); // 2011 CN A12 sub_441EB0: sub_DC3020 读队伍名长度
    w.u8(p.capacity || 4).u8(0).u16(0xFFFF).u8(0);
  }
  if (mode === 0 || mode === 2) {
    for (let i = 0; i < 4; i++) {
      const m = p.members[i];
      w.u16(m ? m.actor : 0xFFFF).u8(m ? 1 : 0xFF);
    }
    w.u8(p.leader).u8(0);
  }
  return w;
}

/**
 * 下发队伍信息（A12 Publish）：模式 0/2 先让成员互相发送外观（0:2 + 0:3，town.sendIdentityTo），再发 0:9，并发 0:11 P2P 地址。
 * @param {Object|null} p
 * @param {number} mode 0 全量 1 设置 2 成员变化 3 解散
 * @param {number} [targetSid] 只发给该会话
 */
function publish(p, mode, targetSid) {
  if (!p) return;
  const members = p.members.filter(m => !!m);
  const targets = targetSid ? [targetSid] : members.map(m => m.sid);
  if (mode !== 3) {
    for (const m of members) for (const t of targets) if (t !== m.sid) server.post(m.sid, 'town', 'sendIdentityTo', t);
  }
  const body = infoBody(p, mode).toBytes();
  for (const t of targets) { const peer = n(t); if (peer && !peer.closed) peer.notify(9, body); }
  if (mode === 0 || mode === 2) sendNetwork(p, targetSid);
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

function create(s) {
  let id = server.sharedGet(KEY_NEXT, 1);
  if (id >= 0xFFFE) id = 1;
  while (server.sharedGet(KEY_PARTY + id, null)) id++;
  server.sharedSet(KEY_NEXT, id + 1);
  const p = { id, channel: s.channelId, title: 0, capacity: 4, name: '', leader: 0, members: [memberRecord(s), null, null, null] };
  save(p);
  server.sharedSet(KEY_OF + s.ch.id, id);
  return p;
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
  let p = of(s);
  const existing = !!p;
  if (p) {
    if (!isLeader(p, s)) return ERR.INVALID;
    if (memberCount(p) > capacity) return ERR.FULL;
  } else {
    p = create(s);
  }
  p.title = title;
  p.capacity = capacity;
  p.name = name;
  save(p);
  publish(p, existing ? 1 : 0);
  return 0;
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
  const pending = server.sharedGet(KEY_INV + target.characterId, null);
  if (pending && pending.expires > server.now) return ERR.ALREADY;
  target.notify(7, writer().u16(P.actorId(s.ch.id)).u8(0).u32(arg >>> 0).u16(s.ch.fatigueUsed).u16(s.ch.stamina));
  server.sharedSet(KEY_INV + target.characterId, {
    sid: s.id, cid: s.ch.id, actor: P.actorId(s.ch.id), expires: server.now + INVITE_MS,
    sourceParty: mine ? mine.id : 0, targetParty: theirs ? theirs.id : 0,
  });
  return 0;
}

/**
 * 11 RES_PEER type 0 接受（A12 PartyRegistry::Accept）：加入（或与对方组成）队伍，邀请方收到 0:8 {u16 应答者 actor, u8 0, u32 邀请方 actor}，
 * 全队收到 0:9（新建模式 0、加入模式 2）。
 * @param {Session} s 应答方
 * @param {number} sourceActor 邀请方 actor
 * @returns {number} 错误码
 */
function accept(s, sourceActor) {
  if (!s.ch || busy(s)) return ERR.INVALID;
  const pending = server.sharedGet(KEY_INV + s.ch.id, null);
  if (!pending || pending.expires <= server.now || pending.actor !== sourceActor) return ERR.INVALID;
  server.sharedSet(KEY_INV + s.ch.id);
  const source = n(pending.sid);
  if (!source || source.closed || source.characterId !== pending.cid) return ERR.OFFLINE;
  const sp = of(source), tp = of(s);
  if ((sp ? sp.id : 0) !== pending.sourceParty || (tp ? tp.id : 0) !== pending.targetParty) return ERR.INVALID;
  if (sp && tp) return ERR.ALREADY;
  let p = sp || tp;
  const created = !p;
  let joining;
  if (!p) {
    // 由邀请方建队（在本线程创建，邀请方座位 0）
    let id = server.sharedGet(KEY_NEXT, 1);
    while (server.sharedGet(KEY_PARTY + id, null)) id++;
    server.sharedSet(KEY_NEXT, id + 1);
    p = { id, channel: s.channelId, title: 0, capacity: 4, name: '', leader: 0,
      members: [{ sid: source.id, cid: source.characterId, actor: P.actorId(source.characterId), name: source.characterName }, null, null, null] };
    server.sharedSet(KEY_OF + source.characterId, id);
    joining = memberRecord(s);
  } else if (tp) {
    if (!isLeader(tp, s)) return ERR.INVALID;
    joining = { sid: source.id, cid: source.characterId, actor: P.actorId(source.characterId), name: source.characterName };
  } else {
    if (p.members[p.leader].sid !== source.id) return ERR.INVALID;
    joining = memberRecord(s);
  }
  const free = p.members.findIndex(m => !m);
  if (memberCount(p) >= p.capacity || free < 0) return ERR.FULL;
  p.members[free] = joining;
  save(p);
  server.sharedSet(KEY_OF + joining.cid, p.id);
  source.notify(8, writer().u16(P.actorId(s.ch.id)).u8(0).u32(pending.actor));
  publish(p, created ? 0 : 2);
  return 0;
}

/**
 * 11 RES_PEER type 0 拒绝（body[7] == 0x83）：邀请方收到 1:11 {0, 0x83, 0}。
 * @param {Session} s
 * @param {number} sourceActor
 * @returns {number}
 */
function reject(s, sourceActor) {
  if (!s.ch) return ERR.INVALID;
  const pending = server.sharedGet(KEY_INV + s.ch.id, null);
  if (!pending || pending.actor !== sourceActor) return ERR.INVALID;
  server.sharedSet(KEY_INV + s.ch.id);
  const source = n(pending.sid);
  if (!source || source.closed) return ERR.OFFLINE;
  source.reply(11, writer().u8(0).u8(0x83).u8(0));
  return 0;
}

/** 从队伍移除会话（A12 LeaveLocked）：剩余成员收到 0:9 模式 2，离开者收到模式 2；最后一人离开时解散（模式 3）。 */
function removeMember(p, sid) {
  const seat = seatOf(p, sid);
  if (seat < 0) return ERR.INVALID;
  const m = p.members[seat];
  p.members[seat] = null;
  server.sharedSet(KEY_OF + m.cid);
  if (!p.members[p.leader]) {
    const idx = p.members.findIndex(x => !!x);
    if (idx < 0) {
      const tmp = Object.assign({}, p);
      server.sharedSet(KEY_PARTY + p.id);
      const peer = n(sid);
      if (peer) peer.notify(9, infoBody(tmp, 3).toBytes());
      return 0;
    }
    p.leader = idx;
  }
  save(p);
  publish(p, 2, sid);
  publish(p, 2);
  return 0;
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
  if (seat >= 4 || !p.members[seat]) return ERR.FULL;
  if (p.members[seat].sid === s.id) return ERR.ALREADY;
  const body = kick ? writer().u8(seat).u8(0).toBytes() : writer().u8(seat).toBytes();
  for (const m of p.members) { if (!m) continue; const peer = n(m.sid); if (peer) peer.notify(kick ? 10 : 26, body); }
  if (kick) return removeMember(p, p.members[seat].sid);
  p.leader = seat;
  save(p);
  publish(p, 2);
  return 0;
}

/**
 * 队长打开地下城选择（A12 PartyRegistry::BeginSelection）：全队收到 0:3 {u8 人数, N×(u16 actor, u8 1)}、0:26 {队长座位}、0:27 选择界面，
 * 队员线程记录进图入口并离开城镇。
 * @param {Session} s 队长
 * @param {Object} p
 */
function beginSelection(s, p) {
  const dungeon = require('dungeon');
  const members = p.members.filter(m => !!m);
  const state = writer().u8(members.length);
  for (const m of members) state.u16(m.actor).u8(1);
  const stateBytes = state.toBytes();
  const host = writer().u8(p.leader).toBytes();
  const sel = dungeon.selectionBody(s, actors(p)).toBytes();
  for (const m of members) {
    const peer = n(m.sid);
    if (!peer) continue;
    peer.notify(3, stateBytes);
    peer.notify(26, host);
    peer.notify(27, sel);
    if (m.sid !== s.id) server.post(m.sid, 'party', 'memberSelection');
  }
}

/** 队员线程：进入选择界面（记录回城点、离开城镇存在表）。 */
function memberSelection(s) {
  if (!s.ch) return;
  require('dungeon').saveEntrance(s);
  s.data.inSelect = true;
  require('town').leave(s);
}

module.exports = {
  ERR, INVITE_MS, byId, of, memberCount, isLeader, actors, otherSessions, hostSlot, findByActor, infoBody, publish,
  sendNetwork, registerPeerAddress, setInfo, invite, accept, reject, leave, control, beginSelection, memberSelection,
};
