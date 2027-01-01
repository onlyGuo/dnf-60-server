// @kind library
// @name trade
// @title 面对面交易
// @category 公共库
// @desc A12 player_trade*.cpp / peer_trade.cpp 的脚本实现：邀请（REQ_PEER 10 type 1 → 0:7）、接受（RES_PEER 11 → 0:8）、拒绝、放入/取回物品与金币（MOVE_ITEMSPACE 19 的 space 4 → 0:15）、SET_TRADE_STATE 26（0/1 准备、2 取消、3 确认、4 重置；0:17 状态，0:16 关闭，0:18 完成）。两个会话各自线程只改自己的存档：sid 较小的一方做协调者，两阶段提交（扣除→托管表 trade_escrow→对方线程扣除并入账→协调者入账），任一步失败回滚，离线/背包满走系统邮件。

'use strict';

const KEY = 'trade.s.';
const INV = 'trade.inv.';
const INVITE_TTL = 30;
/** 交易栏槽位 3..26（A12）。 */
const TRADE_SLOT_FIRST = 3, TRADE_SLOT_END = 27;
/** 状态：0 未准备 1 准备 3 确认（A12）；5 = 本服协调者提交中。 */
const COMMITTING = 5;

function S() { return require('social'); }
function inv() { return require('inventory'); }

function side(sid) { return server.sharedGet(KEY + sid, null); }
function putSide(s, v) { server.sharedSet(KEY + s.id, v); }
function dropSide(s) { server.sharedSet(KEY + s.id); }

function createdAt(characterId) {
  const r = db.queryOne('SELECT UNIX_TIMESTAMP(created_at) AS t FROM characters WHERE id = ?', characterId);
  return r ? Number(r.t) >>> 0 : 0;
}

function identity(s) {
  return { sid: s.id, cid: s.ch.id, actor: require('proto').actorId(s.ch.id), name: s.ch.name };
}

/** 对方会话是否仍在线且仍是同一角色。 */
function peerAlive(p) {
  const r = p ? server.session(p.sid) : null;
  return r && !r.closed && r.characterId === p.cid ? r : null;
}

// ============================================================================
// 邀请 / 接受 / 拒绝（REQ_PEER / RES_PEER type 1）
// ============================================================================

/**
 * 邀请交易（A12 PlayerTrades::Invite）：同频道按 actor 找目标，双方都不在交易中、目标没有待处理邀请；
 * 目标收到 0:7 {u16 我的 actor, u8 1, u32 参数, u32 我的创建时间}。
 * @param {Session} s
 * @param {number} actor 目标 actor
 * @param {number} arg 客户端参数（原样回传）
 * @returns {number} 0 成功 / 3 目标不在 / 18 有人在交易中
 */
function invite(s, actor, arg) {
  if (!s.ch) return 19;
  const target = S().onlineByActor(actor, s.channelId);
  if (!target || target.id === s.id) return 3;
  if (side(s.id) || side(target.id)) return 18;
  const pending = server.sharedGet(INV + target.id, null);
  if (pending && pending.expires > server.unix) return 18;
  server.sharedSet(INV + target.id, { from: s.id, fromCid: s.ch.id, fromActor: require('proto').actorId(s.ch.id), toCid: target.characterId,
    arg: arg >>> 0, expires: server.unix + INVITE_TTL });
  target.notify(S().S2C.TRADE_INVITE, writer().u16(require('proto').actorId(s.ch.id)).u8(1).u32(arg >>> 0).u32(createdAt(s.ch.id)));
  return 0;
}

/**
 * 接受邀请（A12 PlayerTrades::Accept）：建立自己一侧，投递到邀请方线程建立对方一侧并给邀请方发 0:8。
 * @param {Session} s
 * @param {number} actor 邀请方 actor
 * @param {number} arg
 * @returns {number} 0 成功 / 19 没有邀请或已过期 / 18 有人在交易中 / 3 对方不在
 */
function accept(s, actor, arg) {
  const P = require('proto');
  const inv0 = server.sharedGet(INV + s.id, null);
  if (!s.ch || !inv0 || inv0.fromActor !== actor || inv0.toCid !== s.ch.id) return 19;
  server.sharedSet(INV + s.id);
  if (inv0.expires <= server.unix) return 19;
  const src = server.session(inv0.from);
  if (!src || src.closed || src.characterId !== inv0.fromCid) return 3;
  if (side(s.id) || side(src.id)) return 18;
  const me = identity(s);
  const peer = { sid: src.id, cid: src.characterId, actor: P.actorId(src.characterId), name: src.characterName };
  const tid = Math.min(s.id, src.id) + '-' + Math.max(s.id, src.id) + '-' + server.now;
  putSide(s, { tid, me, peer, items: [], gold: 0, state: 0, ver: 0, peerVer: -1 });
  src.post('trade', 'beginPeer', tid, me, arg >>> 0, createdAt(s.ch.id));
  return 0;
}

/** 邀请方线程：建立自己一侧并收到 0:8 {u16 对方 actor, u8 1, u32 参数, u8 0, u32 对方创建时间}。 */
function beginPeer(s, tid, accepter, arg, created) {
  if (!s.ch || side(s.id)) {
    const p = server.session(accepter.sid);
    if (p) p.post('trade', 'closePeer', tid);
    return;
  }
  putSide(s, { tid, me: identity(s), peer: accepter, items: [], gold: 0, state: 0, ver: 0, peerVer: -1 });
  s.notify(S().S2C.TRADE_ACCEPTED, writer().u16(accepter.actor).u8(1).u32(arg >>> 0).u8(0).u32(created >>> 0));
}

/**
 * 拒绝邀请：邀请方收到 1:11 {0, 0x83, 1}（A12 Reject）。
 * @param {Session} s
 * @param {number} actor
 * @returns {number}
 */
function reject(s, actor) {
  const inv0 = server.sharedGet(INV + s.id, null);
  if (!s.ch || !inv0 || inv0.fromActor !== actor) return 19;
  server.sharedSet(INV + s.id);
  const src = server.session(inv0.from);
  if (src && !src.closed) src.reply(S().C2S.RES_PEER, writer().u8(0).u8(0x83).u8(1));
  return 0;
}

/**
 * REQ_PEER / RES_PEER 中 type 1（交易）的处理与回包（A12 Handle_PEER）。合并：10/11 号脚本中
 * `if (require('trade').handlePeer(s, pkt, cmd)) return;`。请求：u16 actor + u8 type + u32 参数（RES_PEER 拒绝时 [7] = 0x83）。
 * 回包：成功 1:10 {1}；1:11 接受 {1, u16 actor, u8 1, u8 0}；拒绝 {0, 0, 1}；失败 {0, 错误, 1}。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @param {number} cmd 外层命令号，解码后的 PacketReader 不保留该值
 * @returns {boolean} 是否交易类型
 */
function handlePeer(s, pkt, cmd) {
  if (pkt.length() < 3 || pkt.peek(2) !== 1) return false;
  // Decoded payload readers do not retain the outer command ID.
  if (cmd !== 10 && cmd !== 11) return false;
  const actor = pkt.peek(0) | (pkt.peek(1) << 8);
  const arg = (pkt.peek(3) | (pkt.peek(4) << 8) | (pkt.peek(5) << 16) | (pkt.peek(6) << 24)) >>> 0;
  const rejected = cmd === S().C2S.RES_PEER && pkt.peek(7) === 0x83;
  let err;
  if (cmd === S().C2S.REQ_PEER) err = invite(s, actor, arg);
  else if (rejected) err = reject(s, actor);
  else err = accept(s, actor, arg);
  let w;
  if (err) w = writer().u8(0).u8(err).u8(1);
  else if (rejected) w = writer().u8(0).u8(0).u8(1);
  else if (cmd === S().C2S.RES_PEER) w = writer().u8(1).u16(actor).u8(1).u8(0);
  else w = writer().u8(1);
  s.reply(cmd, w);
  return true;
}

// ============================================================================
// 放入 / 取回（MOVE_ITEMSPACE space 4）
// ============================================================================

/**
 * 解析 19 号包；fromSpace 或 toSpace 为 4（交易栏）时处理并回包。合并：19 号脚本开头 `if (require('trade').handleMove(s, pkt)) return;`。
 * 请求（A12，22 字节）：u8 来源空间 + u16 来源槽 + u32 物品 + u32 数量 + u8 目标空间 + u16 目标槽 + 8 字节。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean}
 */
function handleMove(s, pkt) {
  if (pkt.length() < 12 || (pkt.peek(0) !== 4 && pkt.peek(11) !== 4)) return false;
  pkt.seek(0);
  const fromSpace = pkt.u8(), fromSlot = pkt.u16(), itemId = pkt.u32(), amount = pkt.u32(), toSpace = pkt.u8(), toSlot = pkt.u16();
  pkt.seek(0);
  offer(s, fromSpace, fromSlot, itemId, amount, toSpace, toSlot);
  return true;
}

/**
 * 放入/取回并回 1:19（handleMove 解析后调用；测试与其他脚本也可直接调用）。失败回 {0, 错误, 来源空间, 目标空间}。
 * @returns {number} 错误码，0 成功
 */
function offer(s, fromSpace, fromSlot, itemId, amount, toSpace, toSlot) {
  const r = move(s, fromSpace, fromSlot, itemId, amount, toSpace, toSlot);
  s.reply(S().C2S.MOVE_ITEMSPACE, r.code ? writer().u8(0).u8(r.code).u8(fromSpace).u8(toSpace) : r.reply);
  return r.code;
}

/**
 * 放入 / 取回一项（A12 PlayerTrades::Move）。金币：来源槽 0 且物品 0。只允许主背包（space 0）。
 * 对方收到 0:15 {u16 交易槽, u32 物品/0xFFFFFFFF(取回完), u32 数量或品级, u8 强化, u16 耐久, u32 0, u8 0, u16 0, u32 拍卖均价}；
 * 双方状态清零。回包 {1, 来源空间, u16 来源槽, u32 数量, 目标空间, u16 目标槽, [放入时 u32 均价]}。
 * @returns {{code:number, reply?:PacketWriter}} code：23 非法 / 17 状态不允许或金币不足 / 4 交易栏满
 */
function move(s, fromSpace, fromSlot, itemId, amount, toSpace, toSlot) {
  const me = side(s.id);
  if (!s.ch || !me) return { code: 23 };
  const peerS = peerAlive(me.peer);
  const peer = peerS ? side(peerS.id) : null;
  if (!peer || peer.tid !== me.tid) { closeMine(s, true); return { code: 23 }; }
  if (me.state >= 3 || peer.state >= 3 || (me.state && peer.state)) return { code: 17 };
  const adding = toSpace === 4 && fromSpace === 0;
  const removing = fromSpace === 4 && toSpace === 0;
  if ((!adding && !removing) || !(amount > 0) || amount > 0x7FFFFFFF) return { code: 23 };
  const items = me.items.slice();
  let gold = me.gold, tslot = 0, dest = 0, visible = null, erased = false;
  if (fromSlot === 0 && itemId === 0) {
    if (adding) {
      if (gold + amount > inv().gold(s)) return { code: 17 };
      gold += amount;
    } else {
      if (amount > gold) return { code: 17 };
      gold -= amount;
    }
    visible = { itemId: 0, info: gold, upgrade: 0, durability: 0 };
  } else if (adding) {
    const row = s.ch.items.get(0, fromSlot);
    if (fromSlot < 3 || !row || row.itemId !== itemId || amount > row.count || (row.extra && row.extra.length) || !S().tradable(row)) return { code: 23 };
    const equip = inv().isEquipment(itemId);
    if (equip && amount !== 1) return { code: 23 };
    let o = items.find(x => x.slot === fromSlot);
    if (o) {
      if (equip || o.itemId !== itemId || o.count + amount > row.count) return { code: 23 };
      o.count += amount;
    } else {
      let t = TRADE_SLOT_FIRST;
      while (t < TRADE_SLOT_END && items.some(x => x.tslot === t)) t++;
      if (t === TRADE_SLOT_END) return { code: 4 };
      o = { tslot: t, slot: fromSlot, itemId, count: amount, upgrade: row.upgrade || 0, grade: row.grade || 0, durability: row.durability || 0 };
      if (equip) o.attrs = equipmentFields(row);
      items.push(o);
    }
    tslot = dest = o.tslot;
    visible = { itemId, info: inv().wireCount({ itemId, count: o.count, grade: o.grade }), upgrade: o.upgrade, durability: o.durability };
  } else {
    const i = items.findIndex(x => x.tslot === fromSlot);
    const o = i >= 0 ? items[i] : null;
    if (!o || o.itemId !== itemId || amount > o.count) return { code: 23 };
    dest = o.slot;
    tslot = o.tslot;
    o.count -= amount;
    if (o.count <= 0) { erased = true; items.splice(i, 1); }
    visible = { itemId, info: inv().wireCount({ itemId, count: o.count, grade: o.grade }), upgrade: o.upgrade, durability: o.durability };
  }
  const avg = visible.itemId && !erased ? require('auction').averagePrice(visible.itemId, visible.upgrade) : 0;
  peerS.notify(S().S2C.TRADE_OFFER, writer().u16(tslot).u32(erased ? 0xFFFFFFFF : visible.itemId).u32(visible.info >>> 0)
    .u8(visible.upgrade).u16(visible.durability).u32(0).u8(0).u16(0).u32(avg));
  me.items = items;
  me.gold = gold;
  me.state = 0;
  me.ver++;
  putSide(s, me);
  if (peer.state) peerS.post('trade', 'resetState', me.tid);
  const w = writer().u8(1).u8(fromSpace).u16(fromSlot).u32(amount).u8(toSpace).u16(dest);
  if (adding) w.u32(avg);
  return { code: 0, reply: w };
}

/** 对方线程：把自己的状态清零（对方改了交易内容）。 */
function resetState(s, tid) {
  const me = side(s.id);
  if (!me || me.tid !== tid || me.state >= 3) return;
  me.state = 0;
  putSide(s, me);
}

// ============================================================================
// SET_TRADE_STATE 26
// ============================================================================

function publish(s, me, peerState, peerS) {
  const body = (actor, st) => writer().u16(actor).u8(st);
  for (const target of [server.session(s.id), peerS]) {
    if (!target) continue;
    target.notify(S().S2C.TRADE_STATE, body(me.me.actor, Math.min(3, me.state)));
    target.notify(S().S2C.TRADE_STATE, body(me.peer.actor, Math.min(3, peerState)));
  }
}

/**
 * SET_TRADE_STATE（A12 PlayerTrades::SetState）。
 * @param {Session} s
 * @param {number} state 0/1 准备、2 取消、3 确认、4 重置
 * @returns {number} 0 成功（回 {1}）/ -1 已进入提交，稍后由提交流程回包 / 其他错误码（回 {0, 码}）：1 不在交易、7 状态不允许、19 对方已离开
 */
function setState(s, state) {
  const me = side(s.id);
  if (!s.ch || !me) return 1;
  const peerS = peerAlive(me.peer);
  const peer = peerS ? side(peerS.id) : null;
  if (!peer || peer.tid !== me.tid) { closeMine(s, true); return 19; }
  if (me.state === COMMITTING) return 7;
  if (state === 2) { closeMine(s, true); peerS.post('trade', 'closePeer', me.tid); return 0; }
  if (state === 4) {
    if (!me.state || !peer.state) return 7;
    me.state = 0;
    putSide(s, me);
    peerS.post('trade', 'resetState', me.tid);
    publish(s, me, 0, peerS);
    return 0;
  }
  if (state <= 1) {
    if ((me.state && peer.state) || me.state >= 3 || peer.state >= 3) return 7;
    me.state = state;
    putSide(s, me);
    publish(s, me, peer.state, peerS);
    return 0;
  }
  if (state !== 3 || me.state !== 1 || (peer.state !== 1 && peer.state !== 3)) return 7;
  me.state = 3;
  me.peerVer = peer.ver;
  putSide(s, me);
  if (s.id > me.peer.sid) {
    // 非协调者：请协调者（sid 小的一方）尝试提交
    peerS.post('trade', 'tryCommit', me.tid);
    return 0;
  }
  if (peer.state !== 3) return 0;
  return startCommit(s, me, peer, peerS, true);
}

/** 协调者线程：对方已确认，若自己也已确认则开始提交。 */
function tryCommit(s, tid) {
  const me = side(s.id);
  if (!s.ch || !me || me.tid !== tid || me.state !== 3) return;
  const peerS = peerAlive(me.peer);
  const peer = peerS ? side(peerS.id) : null;
  if (!peer || peer.tid !== tid || peer.state !== 3) return;
  startCommit(s, me, peer, peerS, false);
}

/** 背包能否在移除 removing 后放下 incoming（按 inventory.addItems 的放置规则模拟）。 */
function canReceive(s, removing, incoming) {
  const I = inv();
  const occupied = new Set();
  const stacks = new Set();
  const gone = new Set();
  for (const o of removing) {
    const r = s.ch.items.get(0, o.slot);
    if (r && r.count <= o.count) gone.add(o.slot);
  }
  for (const r of s.ch.items.where(0)) {
    if (gone.has(r.slot)) continue;
    occupied.add(r.slot);
    if (!I.isEquipment(r.itemId)) stacks.add(r.itemId + ':' + r.slot);
  }
  const free = (a, b) => { for (let i = a; i <= b; i++) if (!occupied.has(i)) return i; return 0; };
  const hasStack = (id, a, b) => { for (const k of stacks) { const [x, sl] = k.split(':').map(Number); if (x === id && ((sl >= 3 && sl <= 8) || (sl >= a && sl <= b))) return true; } return false; };
  for (const it of incoming) {
    if (!pvf.items.get(it.itemId)) return false;
    const [a, b] = I.rangeOf(it.itemId);
    if (I.isEquipment(it.itemId)) {
      for (let k = 0; k < it.count; k++) {
        const slot = free(a, b) || free(3, 8);
        if (!slot) return false;
        occupied.add(slot);
      }
    } else if (!hasStack(it.itemId, a, b)) {
      const slot = a === 41 ? (free(3, 8) || free(a, b)) : (free(a, b) || free(3, 8));
      if (!slot) return false;
      occupied.add(slot);
      stacks.add(it.itemId + ':' + slot);
    }
  }
  return true;
}

// Never infer a transferred item's seal from its rarity or current catalog.
function equipmentFields(r) {
  return {
    seal: Number(r.seal || 0), amplifyType: Number(r.amplifyType || 0), amplifyValue: Number(r.amplifyValue || 0),
    enchantCard: Number(r.enchantCard || 0), expireAt: Number(r.expireAt || 0), durability: Number(r.durability || 0)
  };
}

/** 从本角色扣除自己的交易物品与金币，返回托管快照；校验失败返回 null（不修改）。 */
function takeOwn(s, me) {
  const out = [];
  for (const o of me.items) {
    const r = s.ch.items.get(0, o.slot);
    if (!r || r.itemId !== o.itemId || r.count < o.count || (r.extra && r.extra.length) || !S().tradable(r)) return null;
    if (inv().isEquipment(r.itemId)) {
      const fields = equipmentFields(r);
      if (!o.attrs || o.count !== 1 || r.count !== 1 || (r.upgrade || 0) !== o.upgrade || (r.grade || 0) !== o.grade ||
        Object.keys(fields).some(k => fields[k] !== o.attrs[k])) return null;
    }
  }
  if (me.gold > inv().gold(s)) return null;
  const changed = [];
  for (const o of me.items) {
    const r = s.ch.items.get(0, o.slot);
    out.push(Object.assign({ tslot: o.tslot, itemId: o.itemId, count: o.count, upgrade: r.upgrade || 0, grade: r.grade || 0 }, equipmentFields(r)));
    if (r.count <= o.count) { s.ch.items.remove(0, o.slot); changed.push({ slot: o.slot, itemId: 0, count: 0 }); }
    else { r.count = r.count - o.count; changed.push(r); }
  }
  if (me.gold > 0) inv().addGold(s, -me.gold);
  return { items: out, gold: me.gold, changed };
}

/** 把对方交出的物品/金币放进本角色，返回 0:18 映射；放不下的转系统邮件。 */
function giveOwn(s, items, gold, fromName) {
  const map = [];
  if (gold > 0) { inv().addGold(s, gold); map.push([0, 0]); }
  for (const it of items) {
    const rows = inv().isEquipment(it.itemId) ? inv().storeItem(s, it).rows
      : inv().addItems(s, it.itemId, it.count, { grade: it.grade, expireAt: it.expireAt });
    if (!rows.length) {
      tradeMail(s.ch.id, '交易物品（背包已满）', Object.assign({}, it, { body: '来自 ' + fromName }));
      continue;
    }
    map.push([it.tslot, rows[0].slot]);
  }
  return map;
}

// trade_escrow has no seal/durability/enchants. Pair each new row with a short-lived
// side record in the same db.tx. The leg also disambiguates one-sided gifts.
function escrowInsert(tid, fromId, toId, take, reverse) {
  const now = server.unix;
  const rows = take.items.slice();
  if (take.gold > 0) rows.push({ gold: take.gold });
  for (const it of rows) {
    const id = Number(db.insert('INSERT INTO trade_escrow (trade_key, from_id, to_id, item_id, count, upgrade, grade, gold, state, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)',
      tid, fromId, toId, it.itemId || 0, it.count || 0, it.upgrade || 0, it.grade || 0, it.gold || 0, now));
    const meta = { tid, from: fromId, to: toId, item: it.itemId || 0, reverse, fields: equipmentFields(it) };
    if (!Number.isSafeInteger(id) || id <= 0 ||
      db.exec('INSERT INTO server_kv (k,v) VALUES (?,?)', 'trade.meta.' + id, JSON.stringify(meta)) !== 1)
      throw Error('trade escrow metadata');
  }
}

function escrowMark(tid, fromId, state, expected) {
  if (!expected) return;
  const changed = db.exec('UPDATE trade_escrow SET state = ? WHERE trade_key = ? AND from_id = ? AND state = 0', state, tid, fromId);
  if (changed !== expected) throw Error('trade escrow already settled or incomplete');
  db.exec("DELETE sk FROM server_kv sk JOIN trade_escrow t ON sk.k=CONCAT('trade.meta.',t.id) WHERE t.trade_key=? AND t.from_id=? AND t.state=?", tid, fromId, state);
}

function tradeMail(to, title, m) {
  if (S().deliverMail(to, S().MAIL_SENDERS.TRADE, title, m) !== 1) throw Error('trade mail');
}

// Character data lives on its own lane. Never call s.flush() inside db.tx.
// Restore the local snapshot if a statement failed. A failure after the callback
// can mean an unknown COMMIT result; do not automatically issue a second credit.
function exchangeTx(s, action) {
  const snap = inv().snapshot(s);
  let finished = false, result;
  try {
    db.tx(() => { result = action(); finished = true; return true; });
  } catch (e) {
    if (!finished) snap.restore();
    else log.error('交易提交状态待核，停止自动重试');
    throw e;
  }
  return result;
}

function doneBody(map) {
  const w = writer().u16(map.length);
  for (const [a, b] of map) w.u16(a).u16(b);
  return w;
}

/**
 * 协调者第一阶段：校验双方版本、自己物品与背包空间 → 扣除自己物品并写托管表 → 投递对方线程 commitPeer。
 * @returns {number} -1 已进入提交 / 错误码（4 背包满、1 物品变化）
 */
function startCommit(s, me, peer, peerS, fromSetState) {
  if (peer.peerVer !== me.ver || me.peerVer !== peer.ver) return 7;
  if (!canReceive(s, me.items, peer.items)) return failBoth(s, me, peerS, 4, fromSetState);
  const take = exchangeTx(s, () => {
    const result = takeOwn(s, me);
    if (result) escrowInsert(me.tid, s.ch.id, me.peer.cid, result, false);
    return result;
  });
  if (!take) return failBoth(s, me, peerS, 1, fromSetState);
  s.flush();
  me.state = COMMITTING;
  me.escrow = take;
  me.pendingReply = !!fromSetState;
  putSide(s, me);
  const ok = server.post(peerS.id, 'trade', 'commitPeer', me.tid, take.items, take.gold, peer.ver, me.ver, s.ch.name);
  if (!ok) rollback(s, me.tid, 19);
  log.info('交易提交阶段 1', me.tid, '物品', take.items.length, '金币', take.gold);
  return -1;
}

function failBoth(s, me, peerS, code, fromSetState) {
  peerS.reply(S().C2S.SET_TRADE_STATE, writer().u8(0).u8(code));
  peerS.post('trade', 'closePeer', me.tid);
  closeMine(s, true);
  if (!fromSetState) s.reply(S().C2S.SET_TRADE_STATE, writer().u8(0).u8(code));
  return code;
}

/**
 * 对方线程第二阶段：校验自己版本/物品/空间，扣除自己物品、放入协调者物品（同一处理函数内，结束后一并落库），
 * 托管表标记已交付并记录反向托管，再投递协调者 commitFinish；失败则投递 rollback。
 */
function commitPeer(s, tid, items, gold, expectVer, coordVer, coordName) {
  const me = side(s.id);
  const coord = me ? server.session(me.peer.sid) : null;
  const bad = (code) => {
    if (coord) coord.post('trade', 'rollback', tid, code);
    else escrowRefundOffline(tid);
    if (me && me.tid === tid) closeMine(s, true);
    s.reply(S().C2S.SET_TRADE_STATE, writer().u8(0).u8(code));
    return code;
  };
  if (!s.ch || !me || me.tid !== tid || me.state !== 3) return bad(1);
  if (me.ver !== expectVer || me.peerVer !== coordVer) return bad(7);
  if (!canReceive(s, me.items, items)) return bad(4);
  if (s.ch.id !== me.me.cid) return bad(1);
  let map;
  const take = exchangeTx(s, () => {
    const result = takeOwn(s, me);
    if (!result) return null;
    escrowMark(tid, me.peer.cid, 1, items.length + (gold > 0 ? 1 : 0));
    escrowInsert(tid, s.ch.id, me.peer.cid, result, true);
    map = giveOwn(s, items, gold, coordName);
    return result;
  });
  if (!take) return bad(1);
  s.flush();
  dropSide(s);
  s.notify(S().S2C.TRADE_DONE, doneBody(map));
  inv().sendFull(s);
  const ok = coord && server.post(coord.id, 'trade', 'commitFinish', tid, take.items, take.gold, s.ch.name, me.peer.cid, s.ch.id);
  if (!ok) {
    deliverOffline(tid, s.ch.id, me.peer.cid);
  }
  log.info('交易提交阶段 2 完成', tid);
  return 0;
}

/** 协调者线程第三阶段：放入对方物品，托管表标记已交付，回 0:18、0:13（以及延迟的 1:26 {1}）。 */
function commitFinish(s, tid, items, gold, fromName, target, sender) {
  const me = side(s.id);
  if (!s.ch || !me || me.tid !== tid || me.state !== COMMITTING || s.ch.id !== me.me.cid ||
    (target && (target !== me.me.cid || sender !== me.peer.cid))) {
    if (target && sender) deliverOffline(tid, sender, target);
    return;
  }
  const map = exchangeTx(s, () => {
    escrowMark(tid, me.peer.cid, 1, items.length + (gold > 0 ? 1 : 0));
    return giveOwn(s, items, gold, fromName);
  });
  s.flush();
  dropSide(s);
  s.notify(S().S2C.TRADE_DONE, doneBody(map));
  inv().sendFull(s);
  if (me.pendingReply) s.reply(S().C2S.SET_TRADE_STATE, writer().u8(1));
  log.info('交易完成', tid);
}

/** 协调者线程：对方拒绝第二阶段，退回托管物品（放不下走邮件）。 */
function rollback(s, tid, code) {
  const me = side(s.id);
  if (!me || me.tid !== tid || !me.escrow) { escrowRefundOffline(tid); return; }
  if (s.ch && s.ch.id === me.me.cid) {
    exchangeTx(s, () => {
      escrowMark(tid, s.ch.id, 2, me.escrow.items.length + (me.escrow.gold > 0 ? 1 : 0));
      giveOwn(s, me.escrow.items, me.escrow.gold, '交易退回');
    });
    s.flush();
  } else {
    escrowRefundOffline(tid);
  }
  dropSide(s);
  if (s.ch) {
    s.notify(S().S2C.TRADE_CLOSE, writer().u8(0).u8(0));
    inv().sendFull(s);
    if (me.pendingReply) s.reply(S().C2S.SET_TRADE_STATE, writer().u8(0).u8(code || 1));
  }
  log.warn('交易回滚', tid, '原因', code);
}

// Only pending rows may generate mail. Claim, enqueue and remove attribute
// metadata together. Rows created before this patch retain their old fields.
function settleOffline(r, delivered, title) {
  return db.tx(() => {
    if (db.exec('UPDATE trade_escrow SET state = ? WHERE id = ? AND state = 0', delivered ? 1 : 2, r.id) !== 1) return 0;
    const key = 'trade.meta.' + r.id, raw = db.queryOne('SELECT v FROM server_kv WHERE k=?', key);
    const meta = raw ? JSON.parse(String(raw.v)) : null;
    if (meta && (meta.tid !== r.trade_key || meta.from !== Number(r.from_id) || meta.to !== Number(r.to_id) ||
      meta.item !== Number(r.item_id) || meta.reverse !== delivered)) throw Error('trade metadata mismatch');
    const payload = Number(r.item_id) > 0
      ? Object.assign({ itemId: Number(r.item_id), count: Number(r.count), upgrade: Number(r.upgrade), grade: Number(r.grade) }, meta ? meta.fields : {})
      : { gold: Number(r.gold) };
    tradeMail(Number(delivered ? r.to_id : r.from_id), title, payload);
    if (raw) db.exec('DELETE FROM server_kv WHERE k=?', key);
    return 1;
  });
}

function pendingRows(filter, ...args) {
  return db.query('SELECT id, trade_key, from_id, to_id, item_id, count, upgrade, grade, gold FROM trade_escrow WHERE state = 0 AND ' + filter, ...args);
}

function deliverOffline(tid, from, to) {
  for (const r of pendingRows('trade_key = ? AND from_id = ? AND to_id = ?', tid, from, to))
    settleOffline(r, true, '交易物品');
}

function escrowRefundOffline(tid) {
  for (const r of pendingRows('trade_key = ?', tid)) settleOffline(r, false, '交易退回');
}

function recoverEscrow() {
  let n = 0;
  for (const r of pendingRows('created_at < ?', server.unix - 300)) {
    const meta = db.queryOne('SELECT v FROM server_kv WHERE k=?', 'trade.meta.' + r.id);
    const reverse = meta ? !!JSON.parse(String(meta.v)).reverse :
      !!db.queryOne('SELECT 1 AS x FROM trade_escrow WHERE trade_key = ? AND from_id = ? LIMIT 1', r.trade_key, r.to_id);
    n += settleOffline(r, reverse, reverse ? '交易物品（恢复）' : '交易退回（恢复）');
  }
  if (n) log.warn('交易托管恢复', n, '行');
  return n;
}

// ============================================================================
// 关闭
// ============================================================================

/** 关闭自己一侧：0:16 {0,0} + 0:13 全量（A12 Close 未完成时）。提交中不关闭。 */
function closeMine(s, notify) {
  const me = side(s.id);
  if (!me || me.state === COMMITTING) return;
  dropSide(s);
  if (notify && s.ch) {
    s.notify(S().S2C.TRADE_CLOSE, writer().u8(0).u8(0));
    inv().sendFull(s);
  }
}

/** 对方线程：关闭指定交易。 */
function closePeer(s, tid) {
  const me = side(s.id);
  if (me && me.tid === tid) closeMine(s, true);
}

/**
 * 取消（断线/返回选角/进副本前调用）：关闭双方，清除邀请。
 * @param {Session} s
 */
function cancel(s) {
  server.sharedSet(INV + s.id);
  const me = side(s.id);
  if (!me) return;
  if (me.state === COMMITTING) return; // 提交中由提交流程收尾（离线走邮件）
  dropSide(s);
  const p = server.session(me.peer.sid);
  if (p) p.post('trade', 'closePeer', me.tid);
}

/** 是否在交易中（其他协议可据此拒绝丢弃/出售等，A12 BeforeCommand）。 */
function inTrade(s) {
  return !!side(s.id);
}

module.exports = {
  invite, accept, beginPeer, reject, handlePeer, handleMove, offer, move, resetState, setState, tryCommit,
  commitPeer, commitFinish, rollback, recoverEscrow, closePeer, cancel, inTrade, canReceive,
};
