// @kind library
// @name mentor
// @title 师徒
// @category 公共库
// @desc A12 handlers/mentor.cpp、session/mentor_registry.cpp、data/mentor_store.cpp 的脚本实现：申请 79（对方 0:73）、答复 80（申请方 0:74）、解除 81、列表 82（1:82）。规则取自 data/script/member_cnt_config.tbl（各等级可收徒弟数）与 member_exp.tbl（师徒经验等级），脚本无法读文件，数值内置于本库。数据表 mentor_relations（V4）。师徒经验奖励结算（A12 mentor_reward_store）未实现，提供 addExperience 供副本脚本调用。

'use strict';

/** member_cnt_config.tbl：[起始等级, 结束等级, 可收徒弟数]。 */
const CAPACITY = Object.freeze([[0, 9, 0], [10, 19, 5], [20, 29, 8], [30, 99, 10]]);
/** member_exp.tbl：师徒经验等级阈值。 */
const EXP_TABLE = Object.freeze([0, 3, 6, 11, 20, 37, 70, 132, 249, 468, 880]);
/** A12：师父至少 18 级。 */
const MIN_MASTER_LEVEL = 18;
const INVITE = 'mentor.inv.';
const INVITE_TTL = 60;

function S() { return require('social'); }
function C() { return S().C2S; }

function capacity(level) {
  for (const [a, b, n] of CAPACITY) if (level >= a && level <= b) return n;
  return 0;
}

function expLevel(exp) {
  let level = 1;
  while (level + 1 < EXP_TABLE.length && exp > EXP_TABLE[level]) level++;
  return level;
}

/**
 * 关系校验（A12 JoinMentors）。错误：49 参数/目标、90 目标是 GM、44 等级相同、46 师父不足 18 级、43/53 徒弟已有师父、52/42 师父已满、50 形成环。
 * @returns {{code:number, upper?:number, lower?:number}}
 */
function check(first, second) {
  if (!first || !second || first.id === second.id) return { code: 49 };
  if (second.role >= 1) return { code: 90 };
  if (first.level === second.level) return { code: 44 };
  const masterFirst = first.level > second.level;
  const master = masterFirst ? first : second, student = masterFirst ? second : first;
  if (master.level < MIN_MASTER_LEVEL) return { code: 46 };
  if (db.queryOne('SELECT 1 AS x FROM mentor_relations WHERE student_id = ?', student.id)) return { code: masterFirst ? 43 : 53 };
  const n = db.queryOne('SELECT COUNT(*) AS n FROM mentor_relations WHERE mentor_id = ?', master.id);
  if (n && Number(n.n) >= capacity(master.level)) return { code: masterFirst ? 52 : 42 };
  // 环：student 不能是 master 的祖先
  let cur = master.id;
  for (let depth = 0; depth < 64 && cur; depth++) {
    if (cur === student.id) return { code: 50 };
    const up = db.queryOne('SELECT mentor_id FROM mentor_relations WHERE student_id = ?', cur);
    cur = up ? Number(up.mentor_id) : 0;
  }
  return { code: 0, upper: master.id, lower: student.id };
}

function resultBody(ok, name, code) {
  const w = writer().u8(ok ? 1 : 0).lenStr(name || '');
  if (!ok) w.u8(code);
  return w;
}

/**
 * 申请（79）：对方在线；已有待处理申请 41。对方收到 0:73 {u16 我的等级, 我的名字}；回 1:79 {1, 名字} 或 {0, 名字, 错误}。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function requestJoin(s, name) {
  const id = C().REQUEST_MEMBER_ENTER;
  const target = S().onlineByName(name);
  const fail = (code) => { s.reply(id, resultBody(false, name, code)); return code; };
  if (!target || target.characterId === s.ch.id) return fail(49);
  const pending = server.sharedGet(INVITE + target.characterId, null);
  const reverse = server.sharedGet(INVITE + s.ch.id, null);
  if ((pending && pending.expires > server.unix) || (reverse && reverse.expires > server.unix && reverse.from === target.characterId)) return fail(41);
  const me = S().characterById(s.ch.id), them = S().characterById(target.characterId);
  me.level = s.ch.level;
  const c = check(me, them);
  if (c.code) return fail(c.code);
  server.sharedSet(INVITE + target.characterId, { from: s.ch.id, fromName: s.ch.name, expires: server.unix + INVITE_TTL });
  target.notify(S().S2C.MENTOR_INVITE, writer().u16(s.ch.level).lenStr(s.ch.name));
  s.reply(id, resultBody(true, name));
  return 0;
}

/**
 * 答复（80）：u8 决定（0/1 接受，2..4 拒绝）。无申请回 1:80 {0}。
 * 接受：写关系；申请方收到 0:74 {1, u8 我是否师父(1 师父 / 2 徒弟), u8 我的等级, 我的名字}；我收到 1:80 {1, u8 对方是否师父, u8 对方等级, 对方名字}；双方刷新 1:82。
 * 拒绝：申请方收到 0:74 {决定, 0, 等级, 名字}。
 * @param {Session} s
 * @param {number} decision
 * @returns {number}
 */
function reply(s, decision) {
  const id = C().REQUEST_MEMBER_ENTER_REPLY;
  if (!s.ch) return 19;
  const pending = server.sharedGet(INVITE + s.ch.id, null);
  server.sharedSet(INVITE + s.ch.id);
  const src = pending ? S().onlineByCid(pending.from) : null;
  if (!pending || pending.expires <= server.unix || !src || decision > 4) { s.reply(id, writer().u8(0)); return 19; }
  const accepted = decision <= 1;
  const first = S().characterById(pending.from), second = S().characterById(s.ch.id);
  second.level = s.ch.level;
  if (!accepted) {
    src.notify(S().S2C.MENTOR_RESULT, writer().u8(decision).u8(0).u8(second.level).lenStr(second.name));
    return 0;
  }
  const c = check(first, second);
  if (c.code) {
    s.reply(id, writer().u8(0));
    src.reply(C().REQUEST_MEMBER_ENTER, resultBody(false, second.name, c.code));
    return c.code;
  }
  if (db.exec('INSERT IGNORE INTO mentor_relations (student_id, mentor_id) VALUES (?, ?)', c.lower, c.upper) !== 1) { s.reply(id, writer().u8(0)); return 43; }
  src.notify(S().S2C.MENTOR_RESULT, writer().u8(1).u8(c.upper === second.id ? 1 : 2).u8(second.level).lenStr(second.name));
  s.reply(id, writer().u8(1).u8(c.upper === first.id ? 1 : 2).u8(first.level).lenStr(first.name));
  sendList(s);
  src.post('mentor', 'sendList');
  log.info('师徒关系建立', '师父', c.upper, '徒弟', c.lower);
  return 0;
}

/**
 * 解除（81）：名字为师父或徒弟。回 1:81 {1, 名字} 或 {0, 名字, 21}（回包格式 A12 未提供，未在 DNF_test.exe 实测），双方刷新列表。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function remove(s, name) {
  const id = C().MEMBER_SECEDE;
  const t = S().findCharacter(name);
  const n = t ? db.exec('DELETE FROM mentor_relations WHERE (student_id = ? AND mentor_id = ?) OR (student_id = ? AND mentor_id = ?)', s.ch.id, t.id, t.id, s.ch.id) : 0;
  if (n <= 0) { s.reply(id, resultBody(false, name, 21)); return 21; }
  s.reply(id, resultBody(true, name));
  sendList(s);
  const p = S().onlineByCid(t.id);
  if (p) p.post('mentor', 'sendList');
  return 0;
}

/** 师父与徒弟（关系行）。 */
function relations(characterId) {
  return db.query('SELECT c.id, c.name, c.level, r.student_id = ? AS upper, r.experience FROM mentor_relations r '
    + 'JOIN characters c ON c.id = CASE WHEN r.student_id = ? THEN r.mentor_id ELSE r.student_id END '
    + 'WHERE r.student_id = ? OR r.mentor_id = ? ORDER BY (r.student_id = ?) DESC, c.id', characterId, characterId, characterId, characterId, characterId);
}

/** 师父与徒弟的角色 id（师徒聊天用）。 */
function relatedIds(characterId) {
  return relations(characterId).map(r => Number(r.id));
}

/**
 * 1:82 列表（A12 ListForCharacter）：{1, 师父条目, u8 徒弟数, 徒弟条目…}；
 * 条目 = u8 频道/255 + u8 等级 + 名字 + u8 0 + u8 经验等级 + u32 本级经验 + u32 本级跨度；没有师父时为 {255, 0, "", 0, 0, 0, 0}。
 * 合并：1_82_CALL_MEMBER_LIST.js 改为 `require('mentor').sendList(s)`（现为 C# 空表 {1, 0}）。
 * @param {Session} s
 */
function sendList(s) {
  if (!s.ch) { s.reply(C().CALL_MEMBER_LIST, writer().u8(1).u8(0)); return; }
  const rows = relations(s.ch.id);
  const w = writer().u8(1);
  const entry = (r) => {
    if (!r) { w.u8(255).u8(0).lenStr('').u8(0).u8(0).u32(0).u32(0); return; }
    const p = S().onlineByCid(Number(r.id));
    const exp = Number(r.experience || 0);
    const lv = expLevel(exp);
    const base = EXP_TABLE[lv - 1], end = EXP_TABLE[lv];
    w.u8(p ? (p.channelId & 0xFF) : 255).u8(Number(r.level) & 0xFF).lenStr(String(r.name)).u8(0).u8(lv).u32(Math.min(exp, end) - base).u32(end - base);
  };
  const up = rows.find(r => Number(r.upper) === 1);
  entry(up || null);
  const lows = rows.filter(r => Number(r.upper) !== 1).slice(0, 10);
  w.u8(lows.length);
  for (const r of lows) entry(r);
  s.reply(C().CALL_MEMBER_LIST, w);
}

/**
 * 师徒经验（副本组队结算时调用，只改表）。
 * @param {number} studentId
 * @param {number} n
 * @returns {boolean}
 */
function addExperience(studentId, n) {
  return n > 0 && db.exec('UPDATE mentor_relations SET experience = experience + ? WHERE student_id = ?', Math.floor(n), studentId) === 1;
}

/**
 * 兼容导出：channel/1_79_REQUEST_MEMBER_ENTER.js（组队模块开发者编写）调用 request(s, pkt)。请求：u32 长度 + 角色名。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function request(s, pkt) {
  const name = require('proto').readLenStr(pkt, 29);
  if (!s.ch || !name) return 49;
  return requestJoin(s, name);
}

/**
 * 兼容导出：channel/1_81_MEMBER_SECEDE.js 调用 secede(s, pkt)。请求：u32 长度 + 角色名。
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function secede(s, pkt) {
  const name = require('proto').readLenStr(pkt, 29);
  if (!s.ch || !name) return 21;
  return remove(s, name);
}

module.exports = {
  CAPACITY, EXP_TABLE, capacity, expLevel, check, requestJoin, request, reply, remove, secede, relations, relatedIds, sendList, addExperience,
};
