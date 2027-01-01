// @kind library
// @name social
// @title 社交公共与聊天扩展
// @category 公共库
// @desc 社交类协议公共设施：协议号常量（proto 未收录的号）、按名字/角色 id 查角色与在线会话、黑名单判断、可交易判断、系统邮件（拍卖行/交易，mails 表）发放与领取；聊天扩展（私聊 1/7/33、喇叭 13/14/15、公会 6、师徒 8、决斗房 5/9、!gm 文本命令，A12 social.cpp / megaphone.cpp）；进入/离开游戏的社交钩子 onEnterGame / onLeaveGame（好友上下线提醒、公会信息、拍卖行开关、取消交易、离开决斗房）。

'use strict';

/** 本组协议号（A12 packet_ids.h；proto.js 尚未收录，合并时可迁入 proto.C2S/S2C）。 */
const C2S = Object.freeze({
  REQ_PEER: 10, RES_PEER: 11, CHAT: 17, MOVE_ITEMSPACE: 19, SET_TRADE_STATE: 26,
  MAKE_PVP_ROOM: 53, ENTER_PVP_ROOM: 54, SET_PVP_SEAT_STATE: 55, SET_PVP_READY_STATE: 56, SET_PVP_TEAM_MODE: 57,
  DIE_PVP_CHARACTER: 58, PVP_TIME_OUT: 59, END_PVP_RESULT: 60, RES_PVP_RANK: 61, SET_PVP_MAP_INDEX: 62, QUICK_JOIN_ROOM: 101,
  ADD_FRIEND: 63, REMOVE_FRIEND: 64, DEBUG_COMMAND: 65,
  CALL_GUILD_MEMBERS: 70, CALL_GUILD_CREATE_RIGHT: 71, CALL_GUILD_LEVEL_UP: 76, GUILD_INFO: 77,
  REQUEST_MEMBER_ENTER: 79, REQUEST_MEMBER_ENTER_REPLY: 80, MEMBER_SECEDE: 81, CALL_MEMBER_LIST: 82,
  REGISTER_TO_BLACKLIST: 128, DELETE_TO_BLACKLIST: 129, REQUEST_BLACKLIST: 130,
  SET_SUB_GUILD_MASTER: 136, CALL_GUILD_MEMBERS_NEXT: 149, CALL_GUILD_ALL_MEMBERS: 150, CALL_GUILD_ALL_MEMBERS_NEXT: 151,
  CALL_GUILD_INVITE: 161, REPLY_GUILD_INVITE: 162, REQUEST_GUILD_SECEDE: 163, NOTIFY_MESSAGE_TO_GUILD: 164,
  GUILD_MASTER_DELEGATE: 165, CHECK_GUILD_NAME_DOUBLE: 166, CHECK_GUILD_ADDRESS_DOUBLE: 167, OPEN_GUILD_CREATE_WINDOW: 168,
  AUCTION_ASK_AVERAGE_PRICE: 192, AUCTION_REGIST_ITEM: 193, AUCTION_REGIST_CANCEL: 194, AUCTION_BIDDING: 195,
  AUCTION_SEARCH_BY_ITEM_KEY: 196, AUCTION_SEARCH_BY_NO_ITEM_KEY: 197, AUCTION_MY_REGISTED_ITEM_INFO: 198, AUCTION_MY_BIDDING_INFO: 199,
  CHANGE_EMOTION: 273,
});

/** 本组下行通知号（cls=0，A12）。 */
const S2C = Object.freeze({
  CHAT: 12, ITEM_LIST: 13, UPDATE_ITEM_LIST: 14,
  /** 交易：对方邀请 / 对方接受 / 对方放入物品 / 关闭 / 状态 / 完成（A12 player_trade*.cpp）。 */
  TRADE_INVITE: 7, TRADE_ACCEPTED: 8, TRADE_OFFER: 15, TRADE_CLOSE: 16, TRADE_STATE: 17, TRADE_DONE: 18,
  USER_AREA: 23,
  /** 决斗房：房间列表 / 房间状态 / 座位 / 准备 / 开战 / 阵亡 / 结算 / 战绩 / 请求成绩（A12 pvp_packets.cpp）。 */
  PVP_ROOMS: 41, PVP_ROOM_STATE: 42, PVP_SEATS: 43, PVP_READY: 44, PVP_START: 45, PVP_DEATH: 46, PVP_RESULT: 47,
  PVP_RECORD: 48, PVP_REQUEST_RESULT: 49,
  /** 好友上线 / 下线 / 好友列表（A12 friends.cpp）。 */
  FRIEND_ONLINE: 54, FRIEND_OFFLINE: 55, FRIEND_LIST: 56,
  GUILD_MEMBER_LEFT: 59,
  /** 私聊 / 公会聊天 / 师徒聊天（A12 social.cpp，WireFrame 默认 Type 0）。 */
  WHISPER: 65,
  GUILD_INFO: 70, GUILD_CREATED: 71,
  MENTOR_INVITE: 73, MENTOR_RESULT: 74,
  MEGAPHONE: 130, GM_QUERY_ACCOUNT: 138, GUILD_MEMBER_GRADE: 139, GUILD_GRADE_CHANGED: 152, GUILD_MESSAGE: 153,
  GUILD_INVITATION: 159, GUILD_INVITATION_RESULT: 160, GUILD_DELEGATED: 161, GUILD_YOU_ARE_MASTER: 162,
  AUCTION_SERVICE_STATE: 197,
});

/** 系统邮件发件人（mails.sender_name）。mail.claimGmMails 只领取 'GM'，这些由 claimSystemMails 领取。 */
const MAIL_SENDERS = Object.freeze({ AUCTION: '拍卖行', TRADE: '交易' });

// ============================================================================
// 查询工具
// ============================================================================

/**
 * 按角色名查未删除角色（含账号权限）。
 * @param {string} name
 * @returns {{id:number,accountId:number,name:string,level:number,job:number,growType:number,awakening:number,role:number}|null}
 */
function findCharacter(name) {
  if (!name) return null;
  const r = db.queryOne('SELECT c.id, c.account_id, c.name, c.level, c.job, c.grow_type, c.awakening, a.role FROM characters c '
    + 'JOIN accounts a ON a.id = c.account_id WHERE c.name = ? AND c.deleted = 0', name);
  return r ? normChar(r) : null;
}

/**
 * 按 id 查未删除角色。
 * @param {number} id
 */
function characterById(id) {
  const r = db.queryOne('SELECT c.id, c.account_id, c.name, c.level, c.job, c.grow_type, c.awakening, a.role FROM characters c '
    + 'JOIN accounts a ON a.id = c.account_id WHERE c.id = ? AND c.deleted = 0', id);
  return r ? normChar(r) : null;
}

function normChar(r) {
  return {
    id: Number(r.id), accountId: Number(r.account_id), name: String(r.name), level: Number(r.level), job: Number(r.job),
    growType: Number(r.grow_type), awakening: Number(r.awakening || 0), role: Number(r.role || 0),
  };
}

/** A12 grow 字节：grow_type | awakening << 4。 */
function growByte(c) {
  return ((Number(c.growType || 0) & 0x0F) | ((Number(c.awakening || 0) & 0x0F) << 4)) & 0xFF;
}

/**
 * 在线（已选角色、未断开）的会话。
 * @param {number} characterId
 * @returns {RemoteSession|null}
 */
function onlineByCid(characterId) {
  const p = characterId ? server.byCharacter(characterId) : null;
  return p && !p.closed && p.characterId === Number(characterId) ? p : null;
}

/** 按名字找在线会话。 */
function onlineByName(name) {
  const p = name ? server.byName(name) : null;
  return p && !p.closed ? p : null;
}

/**
 * 按 16 位 actor 找在线会话（同频道优先）。
 * @param {number} actor
 * @param {number} [channelId]
 */
function onlineByActor(actor, channelId) {
  const P = require('proto');
  let any = null;
  for (const p of server.sessions()) {
    if (p.closed || !p.characterId || P.actorId(p.characterId) !== actor) continue;
    if (!channelId || p.channelId === channelId) return p;
    any = any || p;
  }
  return channelId ? null : any;
}

/** 账号是否 GM（role ≥ 1）。 */
function isGmAccount(accountId) {
  const r = db.queryOne('SELECT role FROM accounts WHERE id = ?', accountId);
  return !!(r && Number(r.role) >= 1);
}

/**
 * owner 是否把 target 拉黑（character_relations kind 2，按角色；A12 按账号，这里沿用 130 号已有的按角色存储）。
 * @param {number} ownerId
 * @param {number} targetId
 * @param {string} [targetName]
 */
function isBlacklisted(ownerId, targetId, targetName) {
  const r = db.queryOne('SELECT 1 AS x FROM character_relations WHERE character_id = ? AND kind = 2 AND (target_id = ? OR target_name = ?) LIMIT 1',
    ownerId, targetId || 0, targetName || '');
  return !!r;
}

/**
 * 交易和拍卖按 PVF 附加类型限制。封装类只有当前仍封装才能转移，不能按稀有度推断。
 * @param {ItemRow} row
 * @returns {boolean}
 */
function tradable(row, mode) {
  if (!row || !(row.itemId > 0) || row.locked) return false;
  if (row.expireAt && row.expireAt > 0 && row.expireAt <= server.unix) return false;
  const def = pvf.items.get(row.itemId);
  if (!def || def.isQuestItem) return false;
  const attach = String(def.attachType || '').toLowerCase();
  const sealedType = attach === '[sealing]' || attach === '[sealing trade]';
  // 邮件和摆摊不接受时限物品，邮件表也不能表示 extra 插槽。
  if (mode === 'mailOrStall' && (Number(row.expireAt) || (row.extra && row.extra.length) ||
    (!sealedType && Number(row.seal)))) return false;
  if (sealedType) return Number(row.seal) === 1;
  if (attach === '' || attach === '[free]' || attach === '[trade]') return true;
  return false;
}

// ============================================================================
// 系统邮件（mails 表）
// ============================================================================

/**
 * 写一封系统邮件（离线/退回/结算用）。保留物品实例字段，旧邮件仍支持正文 [grade=N]。
 * @param {number} characterId
 * @param {string} sender MAIL_SENDERS 之一
 * @param {string} title
 * @param {{body?:string, gold?:number, itemId?:number, count?:number, upgrade?:number, grade?:number}} m
 * @returns {number}
 */
function deliverMail(characterId, sender, title, m) {
  const body = (m.body || '') + (m.itemId > 0 ? '[grade=' + (m.grade == null ? 4 : m.grade) + ']' : '');
  return require('mail').writeItemMail(characterId, sender, String(title || '').substring(0, 60),
    body.substring(0, 500), Math.max(0, Math.floor(m.gold || 0)), m, m.itemId > 0 ? Math.max(1, m.count || 1) : 0);
}

/**
 * 领取当前角色的系统邮件（拍卖行/交易）：物品放入背包（满则保留）、金币入账，先改存档再 flush 再标记已领取（同 mail.claimGmMails）。不发包。
 * @param {Session} s
 * @returns {{claimed:number, rows:Array, gold:number}}
 */
function claimSystemMails(s) {
  const out = { claimed: 0, rows: [], gold: 0 };
  if (!s || !s.ch) return out;
  const mail = require('mail');
  const mails = autoClaimAuction()
    ? db.query('SELECT * FROM mails WHERE character_id = ? AND claimed = 0 AND deleted = 0 AND sender_name IN (?, ?) ORDER BY id',
      s.ch.id, MAIL_SENDERS.AUCTION, MAIL_SENDERS.TRADE)
    : db.query('SELECT * FROM mails WHERE character_id = ? AND claimed = 0 AND deleted = 0 AND sender_name = ? ORDER BY id',
      s.ch.id, MAIL_SENDERS.TRADE);
  const done = [];
  for (const m of mails) {
    // 与手动领取共用实例解码、整件入包和容量回退，绝不按物品编号补封。
    const applied = mail.applyAttachment(s, m);
    if (!applied) continue;
    for (const row of applied.rows) out.rows.push(row);
    out.gold += applied.gold;
    done.push(Number(m.id));
  }
  if (done.length) {
    s.flush();
    for (const id of done) db.exec('UPDATE mails SET claimed = 1, is_read = 1 WHERE id = ? AND claimed = 0', id);
    out.claimed = done.length;
    log.info('领取系统邮件', done.length, '封，物品行', out.rows.length, '金币', out.gold);
  }
  return out;
}

/**
 * 领取系统邮件并推送背包（可经 post 投递到对方线程：server.post(sid, 'social', 'claimMailsNow')）。
 * @param {Session} s
 * @returns {number} 领取封数
 */
function claimMailsNow(s) {
  if (!s || !s.ch) return 0;
  const r = claimSystemMails(s);
  const inv = require('inventory');
  if (r.rows.length) inv.sendDelta(s, r.rows);
  if (r.gold > 0) inv.sendFull(s);
  return r.claimed;
}

// 同 mail.autoClaimGm。缺省保留原行为，显式设为布尔 false 后仅拍卖行改为手领。
function autoClaimAuction() {
  return typeof server.kvGet !== 'function' || server.kvGet('mail.autoClaimAuction', true) !== false;
}

/** 通知某角色（若在线）领取系统邮件。 */
function pokeMails(characterId) {
  const p = onlineByCid(characterId);
  if (!p) return;
  p.post('social', 'claimMailsNow');
  if (!autoClaimAuction()) p.post('mail', 'notifyNew');
}

// ============================================================================
// 聊天扩展（A12 Handle_CHAT）
// ============================================================================

function chatBody(type, err, name, text) {
  return writer().u8(type).u8(err).lenStr(name || '').u8(1).lenStr(text || '');
}

/**
 * 解析并处理 17 号聊天中本库负责的类型。合并方式：在 1_17_CHAT.js 的 handle 开头加
 * `if (require('social').handleChat(s, pkt)) return;`。
 * 请求（A12）：u8 类型 + u16 actor/空间 + u32 标志/槽位 + u32 长度 + 文本；私聊（1/7/33）后跟 u32 长度 + 收件人名 + u8 服务器组。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean} true = 已处理（17 号脚本不要再做区域广播）
 */
function handleChat(s, pkt) {
  if (!s.ch || pkt.length() < 11) return false;
  pkt.seek(0);
  const type = pkt.u8();
  const field16 = pkt.u16();
  const field32 = pkt.u32();
  const len = pkt.u32();
  if (len === 0 || len >= 256 || pkt.remaining() < len) { pkt.seek(0); return false; }
  const text = util.fromGbk(pkt.bytes(len));
  let handled = true;
  if ((type === 1 || type === 7 || type === 33) && pkt.remaining() >= 5 && pkt.peek(pkt.offset()) + pkt.peek(pkt.offset() + 1) + pkt.peek(pkt.offset() + 2) + pkt.peek(pkt.offset() + 3) > 0) {
    // 私聊（A12：文本后带 u32 长度 + 收件人名 + u8 服务器组）；没有收件人时按普通区域聊天处理（C# 行为）
    const name = require('proto').readLenStr(pkt, 30) || '';
    const group = pkt.u8();
    privateChat(s, type, name, text, group, field16);
  } else if (type >= 13 && type <= 15) {
    megaphone(s, type, field16, field32, text);
  } else if (type === 6 || type === 8) {
    groupChat(s, type, text);
    s.reply(C2S.CHAT, writer().u8(1));
  } else if (type === 5 || type === 9) {
    require('pvp').chat(s, type, text);
    s.reply(C2S.CHAT, writer().u8(1));
  } else if (/^[!/]gm(\s|$)/.test(text)) {
    require('gmcmd').handleText(s, text);
    s.reply(C2S.CHAT, writer().u8(1));
  } else {
    handled = false;
  }
  pkt.seek(0);
  return handled;
}

/**
 * 私聊（A12）：送达时对方收到 0:65 {类型(7→1), 0, 发送者名, 文本}；失败时自己收到 {类型, 1 不在线 / 77 被拉黑, 收件人名, 文本}。
 * 拉黑判断：任一方拉黑另一方即不送达（被拉黑一方是 GM 时除外，A12 PrivateChatBlocked）。回 1:17 {1}（C# 行为）。
 * @param {Session} s
 * @param {number} type 1 / 7 / 33
 * @param {string} name 收件人名（空串时用 actor 查找）
 * @param {string} text
 * @param {number} [group] 服务器组
 * @param {number} [actor] 收件人名为空时的 actor
 * @returns {number} 0 已送达 / 1 不在线 / 77 被拉黑
 */
function privateChat(s, type, name, text, group, actor) {
  let target = name ? onlineByName(name) : (actor ? onlineByActor(actor, 0) : null);
  if (target && !name) name = target.characterName;
  if (target && target.characterId === s.ch.id) target = null;
  let blocked = false;
  if (target) {
    const meGm = !!s.isGm, themGm = isGmAccount(target.accountId);
    blocked = (!meGm && isBlacklisted(target.characterId, s.ch.id, s.ch.name)) || (!themGm && isBlacklisted(s.ch.id, target.characterId, name));
  }
  const wireType = type === 7 ? 1 : type;
  s.reply(C2S.CHAT, writer().u8(1));
  if (target && !blocked) {
    target.notify(S2C.WHISPER, chatBody(wireType, 0, s.ch.name, text));
    return 0;
  }
  const err = blocked ? 77 : 1;
  s.notify(S2C.WHISPER, chatBody(wireType, err, name || '', text));
  return err;
}

/** 喇叭类型 → 消耗物品（A12 megaphone.cpp：13 → 36 喇叭、14 → 37 频道喇叭、15 → 1120 GM 喇叭）。 */
const MEGAPHONE_ITEMS = Object.freeze({ 13: 36, 14: 37, 15: 1120 });

/**
 * 喇叭（A12 sendMegaphone）：校验 space 0、槽位 3..231 的物品、等级、[waste] 消耗 1 个（[unlimited waste] 不消耗）；
 * 0:130 {类型, 频道, u16 actor, 名字, 文本}，14 只发本频道，13/15 全服。失败回 1:17 {0, 8}。
 * @param {Session} s
 * @param {number} type 13 / 14 / 15
 * @param {number} space
 * @param {number} slot
 * @param {string} text
 * @returns {boolean}
 */
function megaphone(s, type, space, slot, text) {
  const P = require('proto');
  const inv = require('inventory');
  const reject = () => { s.reply(C2S.CHAT, writer().u8(0).u8(8)); return false; };
  const itemId = MEGAPHONE_ITEMS[type];
  if (!itemId || space !== 0 || slot < 3 || slot > 231) return reject();
  if (type === 15 && !s.isGm) return reject();
  const row = s.ch.items.get(inv.SPACE.BAG, slot);
  if (!row || row.itemId !== itemId || !(row.count > 0) || (row.expireAt > 0 && row.expireAt <= server.unix)) return reject();
  const def = pvf.items.get(itemId);
  const kind = def ? String(def.stackableType || '') : '';
  if (!def || s.ch.level < def.minLevel || (kind !== '[waste]' && kind !== '[unlimited waste]')) return reject();
  let changed = null;
  if (kind === '[waste]') {
    if (row.count <= 1) { s.ch.items.remove(inv.SPACE.BAG, slot); changed = { slot, itemId: 0, count: 0 }; }
    else { row.count = row.count - 1; changed = row; }
  }
  const body = writer().u8(type).u8(s.channelId & 0xFF).u16(P.actorId(s.ch.id)).lenStr(s.ch.name).lenStr(text);
  server.broadcast(0, S2C.MEGAPHONE, body, type === 14 ? s.channelId : 0);
  if (changed) inv.sendDelta(s, [changed]);
  return true;
}

/**
 * 公会（6）/ 师徒（8）聊天：成员（含自己）收到 0:65 {类型, 0, 名字, 文本}（A12）。
 * @param {Session} s
 * @param {number} type
 * @param {string} text
 * @returns {number} 发送人数
 */
function groupChat(s, type, text) {
  let ids = [];
  if (type === 6) ids = require('guild').memberIds(s.ch.id);
  else {
    ids = require('mentor').relatedIds(s.ch.id);
    if (ids.length) ids.push(s.ch.id);
  }
  const body = chatBody(type, 0, s.ch.name, text);
  let n = 0;
  for (const id of ids) {
    const p = onlineByCid(id);
    if (p) { p.notify(S2C.WHISPER, body); n++; }
  }
  return n;
}

// ============================================================================
// 表情（CHANGE_EMOTION 273）
// ============================================================================

let emotionCache = null;
/** etc/emotionexpressiondata.etc [EMOTION INFO] 中 type ≠ 2 的表情编号（A12 ReadEmotionIds）。 */
function emotionIds() {
  if (emotionCache) return emotionCache;
  const text = pvf.text('etc/emotionexpressiondata.etc') || '';
  const a = text.indexOf('[EMOTION INFO]'), b = text.indexOf('[/EMOTION INFO]');
  const ids = [];
  if (a >= 0 && b > a) {
    for (const line of text.substring(a + 14, b).split(/\r?\n/)) {
      const m = /^\s*(\d+)\s+(\d+)/.exec(line);
      if (m && Number(m[2]) !== 2) ids.push(Number(m[1]));
    }
  }
  emotionCache = ids;
  return ids;
}

/**
 * 设置表情（A12 Handle_CHANGE_EMOTION）：合法则存 ch.kv 'emotion'，回 1:273 {1, u16 表情}，并把外观 0:2 mode 0 推给自己与同频道玩家；
 * 非法回 {0, 1}。C# 外观包不含表情字段，客户端是否刷新未在 DNF_test.exe 实测。
 * @param {Session} s
 * @param {number} emotion
 * @returns {boolean}
 */
function changeEmotion(s, emotion) {
  if (!s.ch || emotionIds().indexOf(emotion) < 0) {
    s.reply(C2S.CHANGE_EMOTION, writer().u8(0).u8(s.ch ? 1 : 3));
    return false;
  }
  s.ch.kv.set('emotion', emotion);
  require('fatigue').apEvent(s,3);
  s.reply(C2S.CHANGE_EMOTION, writer().u8(1).u16(emotion));
  const frame = require('charlist').frame(s, 0);
  s.raw(frame);
  for (const p of server.sessions()) if (p.id !== s.id && !p.closed && p.channelId === s.channelId) p.raw(frame);
  return true;
}

// ============================================================================
// 进入 / 离开游戏钩子
// ============================================================================

/**
 * 选角进城后调用（合并：1_4_SELECT_CHARACTER.js 末尾 `require('social').onEnterGame(s)`）：
 * 好友列表 0:56 并通知把我加为好友的在线玩家 0:54；公会 0:139/0:70/1:70；标记待同步的普通拍卖状态 0:197 {0, 1}；领取系统邮件。
 * @param {Session} s
 */
function onEnterGame(s) {
  if (!s || !s.ch) return;
  safe(() => require('friends').onEnterGame(s));
  safe(() => require('guild').sync(s));
  s.data.auctionPendingCid = Number(s.ch.id); // 首次有效城镇坐标后同步普通拍卖状态。
  safe(() => claimMailsNow(s));
  safe(() => {
    if (!autoClaimAuction()) require('mail').notifyNew(s);
  });
  safe(() => require('auction').ensureTimer());
}

/**
 * 离开游戏（断线、返回选角）时调用（合并：channel.disconnect.js 与 1_7_RETURN_SELECT_CHARACTER.js 在 town.leave 之前
 * `require('social').onLeaveGame(s)`）：取消交易、离开决斗房、通知好友下线 0:55。
 * @param {Session} s
 */
function onLeaveGame(s) {
  if (!s || !s.ch) return;
  safe(() => require('trade').cancel(s));
  safe(() => require('pvp').leaveOnExit(s));
  safe(() => require('friends').onLeaveGame(s));
}

function safe(fn) {
  try { fn(); } catch (e) { log.error('社交钩子出错', e); }
}

module.exports = {
  C2S, S2C, MAIL_SENDERS, MEGAPHONE_ITEMS,
  findCharacter, characterById, growByte, onlineByCid, onlineByName, onlineByActor, isGmAccount, isBlacklisted, tradable,
  deliverMail, claimSystemMails, claimMailsNow, pokeMails,
  handleChat, privateChat, megaphone, groupChat, emotionIds, changeEmotion, onEnterGame, onLeaveGame,
};
