// @kind library
// @name friends
// @title 好友与黑名单
// @category 公共库
// @desc 好友（ADD_FRIEND 63 / REMOVE_FRIEND 64，0:56 好友列表，0:54/0:55 上下线）与黑名单（REGISTER 128 / DELETE 129）。规则与格式取自 A12 friends.cpp、friend_store.cpp、blacklist.cpp、blacklist_store.cpp；数据存 V1 的 character_relations（kind 1 好友、kind 2 黑名单，按角色，与已有 130 号一致；A12 黑名单按账号）。

'use strict';

const KIND_FRIEND = 1;
const KIND_BLACK = 2;
/** A12：好友上限 32、黑名单上限 10。 */
const MAX_FRIENDS = 32;
const MAX_BLACK = 10;

function S() { return require('social'); }

/** 好友行（按 target_id 联查角色，A12 ListFriends）。 */
function listRows(characterId) {
  return db.query('SELECT c.id, c.name, c.level, c.job, c.grow_type, c.awakening, '
    + '(SELECT COUNT(*) FROM character_relations b WHERE b.character_id = c.id AND b.kind = 2 AND b.target_id = ?) AS blocks '
    + 'FROM character_relations r JOIN characters c ON c.id = r.target_id AND c.deleted = 0 '
    + 'WHERE r.character_id = ? AND r.kind = 1 ORDER BY c.id LIMIT 32', characterId, characterId);
}

function channelOf(characterId) {
  const p = S().onlineByCid(characterId);
  return p ? (p.channelId & 0xFF) : 255;
}

/**
 * 0:56 好友列表（A12 syncFriends initial）：u8 数量 + N×(u8 频道/255, u8 对方拉黑我, u8 在线, 30 字节名字, u16 等级, u8 职业, u8 转职, u32 角色 id, u8 频道)。
 * @param {Session} s
 */
function sendList(s) {
  const rows = listRows(s.ch.id);
  const w = writer().u8(rows.length);
  for (const r of rows) {
    const ch = channelOf(Number(r.id));
    w.u8(ch).u8(Number(r.blocks) > 0 ? 1 : 0).u8(ch !== 255 ? 1 : 0).fixedStr(String(r.name), 30)
      .u16(Number(r.level)).u8(Number(r.job)).u8(S().growByte({ growType: r.grow_type, awakening: r.awakening })).u32(Number(r.id)).u8(ch);
  }
  s.notify(S().S2C.FRIEND_LIST, w);
}

/**
 * 好友状态逐条刷新（A12 syncFriends 非初始）：在线 0:54、离线 0:55，载荷 u8 频道 + u32 长度 + 名字 + u8 对方拉黑我。
 * @param {Session} s
 */
function syncStatus(s) {
  for (const r of listRows(s.ch.id)) {
    const ch = channelOf(Number(r.id));
    s.notify(ch !== 255 ? S().S2C.FRIEND_ONLINE : S().S2C.FRIEND_OFFLINE,
      writer().u8(ch).lenStr(String(r.name)).u8(Number(r.blocks) > 0 ? 1 : 0));
  }
}

/** 把我加为好友的在线玩家：发 0:54 / 0:55。 */
function notifyWatchers(s, online) {
  const rows = db.query('SELECT r.character_id FROM character_relations r WHERE r.kind = 1 AND r.target_id = ?', s.ch.id);
  for (const r of rows) {
    const p = S().onlineByCid(Number(r.character_id));
    if (!p) continue;
    const blocks = S().isBlacklisted(s.ch.id, p.characterId, p.characterName) ? 1 : 0;
    p.notify(online ? S().S2C.FRIEND_ONLINE : S().S2C.FRIEND_OFFLINE,
      writer().u8(online ? (s.channelId & 0xFF) : 255).lenStr(s.ch.name).u8(blocks));
  }
}

/** 进入游戏：0:56 + 通知关注者上线。 */
function onEnterGame(s) {
  sendList(s);
  notifyWatchers(s, true);
}

/** 离开游戏：通知关注者下线。 */
function onLeaveGame(s) {
  notifyWatchers(s, false);
}

/**
 * 加好友（A12 ChangeFriend）。错误码：1 目标不存在/自己/名字非法、90 目标是 GM、18 已是好友、4 已满 32、21 存储失败。
 * 成功回 1:63 {1, 名字, u8 等级, u8 职业, u8 转职, u32 角色 id, u8 频道, u8 频道}；若目标在我黑名单中则一并移除并回 1:129 {1, 名字}；随后逐条刷新好友状态。
 * @param {Session} s
 * @param {string} name
 * @returns {number} 错误码（0 成功）
 */
function addFriend(s, name) {
  const id = S().C2S.ADD_FRIEND;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e)); return e; };
  if (!name || util.gbk(name).length >= 30) return fail(1);
  const t = S().findCharacter(name);
  if (!t || t.id === s.ch.id) return fail(1);
  if (t.role >= 1 && !s.isGm) return fail(90);
  const cnt = db.queryOne('SELECT COUNT(*) AS n, SUM(target_id = ?) AS e FROM character_relations WHERE character_id = ? AND kind = 1', t.id, s.ch.id);
  if (cnt && Number(cnt.e || 0) > 0) return fail(18);
  if (cnt && Number(cnt.n) >= MAX_FRIENDS) return fail(4);
  if (db.exec('INSERT IGNORE INTO character_relations (character_id, kind, target_name, target_id) VALUES (?, 1, ?, ?)', s.ch.id, t.name, t.id) !== 1) return fail(18);
  const unblocked = db.exec('DELETE FROM character_relations WHERE character_id = ? AND kind = 2 AND (target_id = ? OR target_name = ?)', s.ch.id, t.id, t.name);
  const ch = channelOf(t.id);
  s.reply(id, writer().u8(1).lenStr(t.name).u8(t.level & 0xFF).u8(t.job).u8(S().growByte(t)).u32(t.id).u8(ch).u8(ch));
  if (unblocked > 0) s.reply(S().C2S.DELETE_TO_BLACKLIST, writer().u8(1).lenStr(t.name));
  syncStatus(s);
  return 0;
}

/**
 * 删好友。错误码 1 名字非法、21 不是好友。成功回 1:64 {1, 名字} 并刷新状态。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function removeFriend(s, name) {
  const id = S().C2S.REMOVE_FRIEND;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e)); return e; };
  if (!name || util.gbk(name).length >= 30) return fail(1);
  const t = S().findCharacter(name);
  const n = db.exec('DELETE FROM character_relations WHERE character_id = ? AND kind = 1 AND (target_name = ? OR target_id = ?)', s.ch.id, name, t ? t.id : 0);
  if (n <= 0) return fail(21);
  s.reply(id, writer().u8(1).lenStr(name));
  syncStatus(s);
  return 0;
}

/**
 * 拉黑（A12 UpdateBlacklist）。错误码：76 目标不存在/自己/名字非法、90 目标是 GM、74 已在黑名单、78 已满 10、19 存储失败。
 * 成功回 1:128 {1, 名字}；同时从好友中删除，若删除了则回 1:64 {1, 名字}。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function addBlack(s, name) {
  const id = S().C2S.REGISTER_TO_BLACKLIST;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e)); return e; };
  if (!name || util.gbk(name).length >= 30) return fail(76);
  const t = S().findCharacter(name);
  if (!t || t.id === s.ch.id) return fail(76);
  if (t.role >= 1) return fail(90);
  const cnt = db.queryOne('SELECT COUNT(*) AS n, SUM(target_id = ? OR target_name = ?) AS e FROM character_relations WHERE character_id = ? AND kind = 2', t.id, t.name, s.ch.id);
  if (cnt && Number(cnt.e || 0) > 0) return fail(74);
  if (cnt && Number(cnt.n) >= MAX_BLACK) return fail(78);
  if (db.exec('INSERT IGNORE INTO character_relations (character_id, kind, target_name, target_id) VALUES (?, 2, ?, ?)', s.ch.id, t.name, t.id) !== 1) return fail(74);
  const unfriended = db.exec('DELETE FROM character_relations WHERE character_id = ? AND kind = 1 AND target_id = ?', s.ch.id, t.id);
  s.reply(id, writer().u8(1).lenStr(t.name));
  if (unfriended > 0) s.reply(S().C2S.REMOVE_FRIEND, writer().u8(1).lenStr(t.name));
  return 0;
}

/**
 * 取消拉黑。错误码 76 名字非法、75 不在黑名单。成功回 1:129 {1, 名字}。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function removeBlack(s, name) {
  const id = S().C2S.DELETE_TO_BLACKLIST;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e)); return e; };
  if (!name || util.gbk(name).length >= 30) return fail(76);
  const n = db.exec('DELETE FROM character_relations WHERE character_id = ? AND kind = 2 AND target_name = ?', s.ch.id, name);
  if (n <= 0) return fail(75);
  s.reply(id, writer().u8(1).lenStr(name));
  return 0;
}

module.exports = {
  KIND_FRIEND, KIND_BLACK, MAX_FRIENDS, MAX_BLACK,
  sendList, syncStatus, onEnterGame, onLeaveGame, addFriend, removeFriend, addBlack, removeBlack,
};
