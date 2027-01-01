// @kind library
// @name guild
// @title 公会
// @category 公共库
// @desc A12 guild_registration / guild_invitation / guild_management / guild_members / guild_store / guild_membership 的脚本实现：名称/地址查重 166/167、开窗 168、创建 71（etc/guild.etc [guild create cost]）、成员列表 70/150（续页 149/151）、升级 76（[guild levelup cost]）、职位 136、退出/开除 163、转让 165、邀请 161/答复 162、公告 164、信息 77；下行 0:70 信息、0:71 创建、0:139 职位、0:152/0:59/0:153/0:159/0:160/0:161/0:162。数据表 guilds / guild_members（V4），金币在操作者自己线程扣除。

'use strict';

const NO_GUILD = 5;
const MAX_MEMBERS = 300;
const MAX_VICE = 5;
const INVITE = 'guild.inv.';
const INVITE_TTL = 60;

function S() { return require('social'); }
function C() { return S().C2S; }
function N() { return S().S2C; }

function ok(s, id) { s.reply(id, writer().u8(1)); return 0; }
function err(s, id, code) { s.reply(id, writer().u8(0).u8(code)); return code; }

let rulesCache = null;
/** etc/guild.etc：创建费用与升级表（等级, 经验, 金币）。 */
function rules() {
  if (rulesCache) return rulesCache;
  const text = pvf.text('etc/guild.etc') || '';
  const m = /\[guild create cost\]\s*(\d+)/.exec(text);
  const levels = [];
  const start = text.indexOf('[guild levelup cost]');
  if (start >= 0) {
    const end = text.indexOf('[', start + 20);
    const body = text.substring(start + 20, end < 0 ? text.length : end);
    for (const line of body.split(/\r?\n/)) {
      const nums = line.replace(/\/\/.*$/, '').trim().split(/\s+/).filter(x => /^\d+$/.test(x)).map(Number);
      if (nums.length === 3) levels.push({ level: nums[0], exp: nums[1], gold: nums[2] });
    }
  }
  rulesCache = { createCost: m ? Number(m[1]) : 300000, levels };
  return rulesCache;
}

/**
 * 角色所在公会（含自己的职位、成员数）。
 * @param {number} characterId
 * @returns {Object|null}
 */
function guildOf(characterId) {
  const r = db.queryOne('SELECT g.id, g.name, g.address, g.master_id, g.level, g.experience, g.funds, g.points, g.skill_points, g.message, m.grade, '
    + '(SELECT COUNT(*) FROM guild_members t WHERE t.guild_id = g.id) AS members '
    + 'FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = ?', characterId);
  if (!r) return null;
  return { id: Number(r.id), name: String(r.name), address: String(r.address), master: Number(r.master_id), level: Number(r.level),
    experience: Number(r.experience), points: Number(r.points), skillPoints: Number(r.skill_points), message: String(r.message || ''),
    grade: Number(r.grade), members: Number(r.members) };
}

/** 同公会全部成员角色 id（含自己），不在公会返回 []。 */
function memberIds(characterId) {
  return db.query('SELECT character_id FROM guild_members WHERE guild_id = (SELECT guild_id FROM guild_members WHERE character_id = ?)', characterId)
    .map(r => Number(r.character_id));
}

/** 投递到在线成员线程刷新公会信息（A12 MarkGuildChanged）。 */
function markChanged(ids) {
  for (const id of ids) {
    const p = S().onlineByCid(id);
    if (p) p.post('guild', 'sync');
  }
}

/**
 * 同步公会状态（A12 syncGuild）：0:139 {职位，无公会 5}；有公会时 0:70 信息 + 1:70 在线成员列表。
 * 0:70：名字 + u8 是会长 + u8 等级 + u8 等级>0 + u16 人数 + u8 2 + u32 积分 + u8 排名 + u32 经验 + u16 技能点 + u8 技能数(0) + 公告 + 3×u8 + u32 + 2×lenStr。
 * @param {Session} s
 */
function sync(s) {
  if (!s.ch) return;
  const g = guildOf(s.ch.id);
  s.notify(N().GUILD_MEMBER_GRADE, writer().u8(g ? g.grade : NO_GUILD));
  if (!g) return;
  s.notify(N().GUILD_INFO, writer().lenStr(g.name).u8(g.master === s.ch.id ? 1 : 0).u8(g.level).u8(g.level ? 1 : 0).u16(g.members)
    .u8(2).u32(g.points).u8(0).u32(g.experience).u16(g.skillPoints).u8(0).lenStr(g.message)
    // A12 0:70 reads all six fields even for an empty announcement.
    .u8(0).u8(0).u8(0).u32(0).lenStr('').lenStr(''));
  sendMembers(s, false);
}

/**
 * 成员列表（A12 syncGuildMembers）：1:70（全部为 1:150）{1, u32 公会, 名字, u32 积分, u16 总人数, u8 本页数, 成员…}，
 * 每页最多 96 人，续页 1:149 / 1:151 {1, u32 公会, u8 数, 成员…}；成员 = 名字 + 备注 + u16 等级 + u8 职业 + u8 转职 + u8 频道/255 + u8 0 + u8 0 + u8 职位 + u32 0。
 * 70 只列在线成员，150 列全部。无公会回 {0}。
 * @param {Session} s
 * @param {boolean} all
 */
function sendMembers(s, all) {
  const cmd = all ? C().CALL_GUILD_ALL_MEMBERS : C().CALL_GUILD_MEMBERS;
  const g = guildOf(s.ch.id);
  if (!g) { s.reply(cmd, writer().u8(0)); return; }
  const rows = db.query('SELECT c.id, c.name, c.level, c.job, c.grow_type, c.awakening, m.grade, m.memo FROM guild_members m '
    + 'JOIN characters c ON c.id = m.character_id WHERE m.guild_id = ? ORDER BY m.grade = 0, m.grade, c.id', g.id);
  const entries = [];
  for (const r of rows) {
    const p = S().onlineByCid(Number(r.id));
    if (p || all) entries.push({ r, channel: p ? (p.channelId & 0xFF) : 255 });
  }
  let offset = 0;
  do {
    const count = Math.min(96, entries.length - offset);
    const w = writer().u8(1).u32(g.id);
    if (!offset) w.lenStr(g.name).u32(g.points).u16(rows.length);
    w.u8(count);
    for (let i = offset; i < offset + count; i++) {
      const { r, channel } = entries[i];
      w.lenStr(String(r.name)).lenStr(String(r.memo || '')).u16(Number(r.level)).u8(Number(r.job))
        .u8(S().growByte({ growType: r.grow_type, awakening: r.awakening })).u8(channel).u8(0).u8(0).u8(Number(r.grade)).u32(0);
    }
    s.reply(offset ? (all ? C().CALL_GUILD_ALL_MEMBERS_NEXT : C().CALL_GUILD_MEMBERS_NEXT) : cmd, w);
    offset += count;
  } while (offset < entries.length);
}

// ============================================================================
// 创建
// ============================================================================

/**
 * 名称（166）/ 地址（167）查重：名称 1..22 字节、不含空白与控制符；地址 1..12 字节 [A-Za-z0-9_] 且不以 _ 开头。
 * 错误：名称 108 非法 / 107 已存在；地址 112 非法 / 111 已存在。通过后记入 s.data（创建时使用）。
 * @param {Session} s
 * @param {string} value
 * @param {boolean} address
 * @returns {number}
 */
function checkIdentity(s, value, address) {
  const id = address ? C().CHECK_GUILD_ADDRESS_DOUBLE : C().CHECK_GUILD_NAME_DOUBLE;
  if (address) s.data.guildAddress = null; else s.data.guildName = null;
  const bytes = value ? util.gbk(value).length : 0;
  const valid = address ? (bytes >= 1 && bytes <= 12 && /^[A-Za-z0-9][A-Za-z0-9_]*$/.test(value))
    : (bytes >= 1 && bytes <= 22 && !/[\s\x00-\x20\x7f]/.test(value));
  if (!valid) return err(s, id, address ? 112 : 108);
  const taken = db.queryOne(address ? 'SELECT 1 AS x FROM guilds WHERE address = ? LIMIT 1' : 'SELECT 1 AS x FROM guilds WHERE name = ? LIMIT 1', value);
  if (taken) return err(s, id, address ? 111 : 107);
  if (address) s.data.guildAddress = value; else s.data.guildName = value;
  return ok(s, id);
}

/** 168 打开创建窗口：清除查重结果（A12，不回包）。 */
function openCreateWindow(s) {
  s.data.guildName = null;
  s.data.guildAddress = null;
}

/**
 * 创建公会（71，A12 CreateGuild）：需先通过名称与地址查重（109 / 113），已在公会 32，金币不足 31，名称/地址冲突 33。
 * 成功：回 {1}、0:71 {u32 公会 id, 名字}、0:14 金币、随后 sync。
 * @param {Session} s
 * @returns {number}
 */
function create(s) {
  const id = C().CALL_GUILD_CREATE_RIGHT;
  const name = s.data.guildName, address = s.data.guildAddress;
  if (!name) return err(s, id, 109);
  if (!address) return err(s, id, 113);
  if (guildOf(s.ch.id)) return err(s, id, 32);
  const cost = rules().createCost;
  const inv = require('inventory');
  if (inv.gold(s) < cost) return err(s, id, 31);
  let created = 0;
  try {
    created = db.exec('INSERT INTO guilds (name, address, master_id) VALUES (?, ?, ?)', name, address, s.ch.id);
  } catch (e) {
    return err(s, id, 33);
  }
  if (created !== 1) return err(s, id, 33);
  const row = db.queryOne('SELECT id FROM guilds WHERE name = ?', name);
  const gid = row ? Number(row.id) : 0;
  try {
    if (!gid || db.exec('INSERT INTO guild_members (character_id, guild_id, grade) VALUES (?, ?, 1)', s.ch.id, gid) !== 1) throw new Error('成员写入失败');
  } catch (e) {
    if (gid) db.exec('DELETE FROM guilds WHERE id = ?', gid);
    return err(s, id, 32);
  }
  inv.addGold(s, -cost);
  s.data.guildName = null;
  s.data.guildAddress = null;
  ok(s, id);
  s.notify(N().GUILD_CREATED, writer().u32(gid).lenStr(name));
  inv.sendDelta(s, [{ slot: 0, itemId: 0 }]);
  sync(s);
  log.info('创建公会', name, gid, '费用', cost);
  return 0;
}

// ============================================================================
// 邀请
// ============================================================================

function inviteCheck(inviterId, inviterAccount, targetId, expectGuild) {
  const g = guildOf(inviterId);
  if (!g || (expectGuild && g.id !== expectGuild)) return { code: 34 };
  if (g.grade < 1 || g.grade > 3) return { code: 36 };
  if (g.members >= MAX_MEMBERS) return { code: 38 };
  if (db.queryOne('SELECT 1 AS x FROM guild_members WHERE character_id = ?', targetId)) return { code: 39 };
  if (S().isBlacklisted(inviterId, targetId) || S().isBlacklisted(targetId, inviterId)) return { code: 77 };
  return { code: 0, guild: g };
}

/**
 * 邀请（161，A12 GuildRegistry::Invite）：目标在线；目标已有待处理邀请 35；其余校验见 inviteCheck（34/36/38/39/77）。
 * 目标收到 0:159 {公会名, 邀请人名}；回 {1}。邀请 60 秒有效。
 * @param {Session} s
 * @param {string} name
 * @returns {number}
 */
function invite(s, name) {
  const id = C().CALL_GUILD_INVITE;
  const target = S().onlineByName(name);
  if (!target || target.characterId === s.ch.id) return err(s, id, 3);
  const pending = server.sharedGet(INVITE + target.characterId, null);
  if (pending && pending.expires > server.unix) return err(s, id, 35);
  const c = inviteCheck(s.ch.id, s.accountId, target.characterId, 0);
  if (c.code) return err(s, id, c.code);
  server.sharedSet(INVITE + target.characterId, { from: s.ch.id, fromSid: s.id, fromName: s.ch.name, guild: c.guild.id, expires: server.unix + INVITE_TTL });
  target.notify(N().GUILD_INVITATION, writer().lenStr(c.guild.name).lenStr(s.ch.name));
  return ok(s, id);
}

/**
 * 答复邀请（162，A12 GuildRegistry::Reply）：u8 1 接受 / 0 拒绝；无邀请或过期 103。
 * 邀请人收到 0:160 {u8 错误或决定, [接受时我的名字]}；加入成功回 {1} 并刷新全体成员（拒绝时不回包，同 A12）。
 * @param {Session} s
 * @param {number} decision
 * @returns {number}
 */
function reply(s, decision) {
  const id = C().REPLY_GUILD_INVITE;
  if (decision > 1) return err(s, id, 103);
  const pending = server.sharedGet(INVITE + s.ch.id, null);
  server.sharedSet(INVITE + s.ch.id);
  if (!pending || pending.expires <= server.unix) return err(s, id, 103);
  const inviter = S().onlineByCid(pending.from);
  if (!inviter) return err(s, id, 103);
  let code = 0;
  if (decision === 1) {
    code = inviteCheck(pending.from, 0, s.ch.id, pending.guild).code;
    if (!code) {
      try {
        if (db.exec('INSERT INTO guild_members (character_id, guild_id, grade) VALUES (?, ?, 0)', s.ch.id, pending.guild) !== 1) code = 39;
      } catch (e) { code = 39; }
    }
  }
  const body = writer().u8(code || decision);
  if (!code) body.lenStr(s.ch.name);
  inviter.notify(N().GUILD_INVITATION_RESULT, body);
  if (code) return err(s, id, code);
  if (decision !== 1) return 0;
  ok(s, id);
  markChanged(memberIds(s.ch.id));
  log.info('加入公会', pending.guild, s.ch.name);
  return 0;
}

// ============================================================================
// 管理
// ============================================================================

/**
 * 职位 / 退出 / 开除 / 转让（A12 ChangeGuildMember）。
 * action：'grade'（136：名字 + u8 职位）、'leave'（163 空名字）、'expel'（163 名字）、'delegate'（165）。
 * 错误：34 不在公会、36 权限不足、3 目标不在本公会、87 目标是会长、85 对自己、88 职位非法、101 职位相同、102 副会长需会长操作、89 副会长已满 5、86 只能转让给副会长。
 * 本服扩展：会长退出且公会只剩自己时解散公会（A12 返回 87）。
 * 回包：职位 {1, 0, 名字, u8 职位}；退出/开除 {1, 1/2, 公会名, 名字}；转让 {1}。通知：职位 0:152 {职位} 给目标；转让 0:161 {名字} 给全体、0:162 给新会长；
 * 退出/开除 0:59 {u32 公会, u32 目标, u8 1/2, 公会名, 名字} 给全体；随后全体 sync。
 * @param {Session} s
 * @param {string} action
 * @param {string} name
 * @param {number} [grade]
 * @param {number} cmd
 * @returns {number}
 */
function changeMember(s, action, name, grade, cmd) {
  const me = guildOf(s.ch.id);
  if (!me) return err(s, cmd, 34);
  if (action !== 'leave' && me.grade !== 1 && me.grade !== 2) return err(s, cmd, 36);
  const t = action === 'leave'
    ? db.queryOne('SELECT c.id, c.name, m.grade FROM characters c JOIN guild_members m ON m.character_id = c.id WHERE c.id = ? AND m.guild_id = ?', s.ch.id, me.id)
    : db.queryOne('SELECT c.id, c.name, m.grade FROM characters c JOIN guild_members m ON m.character_id = c.id WHERE c.name = ? AND m.guild_id = ?', name, me.id);
  if (!t) return err(s, cmd, 3);
  const target = Number(t.id), targetName = String(t.name), old = Number(t.grade);
  const ids = memberIds(s.ch.id);
  if (old === 1) {
    if (action === 'leave' && ids.length === 1) {
      db.exec('DELETE FROM guilds WHERE id = ?', me.id);
      s.reply(cmd, writer().u8(1).u8(1).lenStr(me.name).lenStr(targetName));
      sync(s);
      log.info('会长退出，公会解散', me.id);
      return 0;
    }
    return err(s, cmd, 87);
  }
  if (action !== 'leave' && target === s.ch.id) return err(s, cmd, 85);
  let newGrade = grade;
  if (action === 'grade') {
    if (grade > 4 || grade === 1) return err(s, cmd, 88);
    if (old === grade) return err(s, cmd, 101);
    if ((old === 2 || grade === 2) && me.grade !== 1) return err(s, cmd, 102);
    if (grade === 2) {
      const n = db.queryOne('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ? AND grade = 2', me.id);
      if (n && Number(n.n) >= MAX_VICE) return err(s, cmd, 89);
    }
  } else if (action === 'delegate') {
    if (me.grade !== 1) return err(s, cmd, 36);
    if (old !== 2) return err(s, cmd, 86);
    newGrade = 1;
  } else if (action === 'expel' && old === 2 && me.grade !== 1) return err(s, cmd, 36);
  const erase = action === 'leave' || action === 'expel';
  const n = erase ? db.exec('DELETE FROM guild_members WHERE character_id = ? AND guild_id = ?', target, me.id)
    : db.exec('UPDATE guild_members SET grade = ? WHERE character_id = ? AND guild_id = ? AND grade = ?', newGrade, target, me.id, old);
  if (n !== 1) return err(s, cmd, 3);
  if (action === 'delegate') {
    db.exec('UPDATE guilds SET master_id = ? WHERE id = ? AND master_id = ?', target, me.id, s.ch.id);
    db.exec('UPDATE guild_members SET grade = 3 WHERE guild_id = ? AND character_id = ? AND grade = 1', me.id, s.ch.id);
  }
  if (action === 'grade') s.reply(cmd, writer().u8(1).u8(0).lenStr(targetName).u8(newGrade));
  else if (action === 'delegate') s.reply(cmd, writer().u8(1));
  else s.reply(cmd, writer().u8(1).u8(action === 'leave' ? 1 : 2).lenStr(me.name).lenStr(targetName));
  const send = (list, id, body) => { for (const cid of list) { const p = S().onlineByCid(cid); if (p) p.notify(id, body); } };
  if (action === 'grade') send([target], N().GUILD_GRADE_CHANGED, writer().u8(newGrade));
  else if (action === 'delegate') {
    send(ids, N().GUILD_DELEGATED, writer().lenStr(targetName));
    send([target], N().GUILD_YOU_ARE_MASTER, writer());
  } else {
    send(ids, N().GUILD_MEMBER_LEFT, writer().u32(me.id).u32(target).u8(action === 'leave' ? 1 : 2).lenStr(me.name).lenStr(targetName));
  }
  markChanged(ids);
  log.info('公会成员变更', action, me.id, targetName, newGrade);
  return 0;
}

/**
 * 公告（164，A12 SetGuildMessage）：≤100 字节、无控制符；会长/副会长；回 {1}，全体收到 0:153 {公告}。错误 108 非法、34 不在公会、36 权限。
 * @param {Session} s
 * @param {string} message
 * @returns {number}
 */
function setMessage(s, message) {
  const id = C().NOTIFY_MESSAGE_TO_GUILD;
  if (message == null || util.gbk(message).length > 100 || /[\x00-\x1f\x7f]/.test(message)) return err(s, id, 108);
  const g = guildOf(s.ch.id);
  if (!g) return err(s, id, 34);
  if (g.grade !== 1 && g.grade !== 2) return err(s, id, 36);
  db.exec('UPDATE guilds SET message = ? WHERE id = ?', message, g.id);
  ok(s, id);
  const body = writer().lenStr(message);
  for (const cid of memberIds(s.ch.id)) { const p = S().onlineByCid(cid); if (p) p.notify(N().GUILD_MESSAGE, body); }
  return 0;
}

/**
 * 升级（76，A12 UpgradeGuild 规则简化）：会长；公会经验 ≥ 下一级 [guild levelup cost] 经验，会长金币支付费用。
 * 错误 34 不在公会、36 非会长、3 已满级或经验不足、31 金币不足。成功回 {1} 并刷新全体。
 * @param {Session} s
 * @returns {number}
 */
function levelUp(s) {
  const id = C().CALL_GUILD_LEVEL_UP;
  const g = guildOf(s.ch.id);
  if (!g) return err(s, id, 34);
  if (g.grade !== 1) return err(s, id, 36);
  const next = rules().levels.find(x => x.level === g.level + 1);
  if (!next || g.experience < next.exp) return err(s, id, 3);
  const inv = require('inventory');
  if (inv.gold(s) < next.gold) return err(s, id, 31);
  if (db.exec('UPDATE guilds SET level = level + 1 WHERE id = ? AND level = ? AND experience >= ?', g.id, g.level, next.exp) !== 1) return err(s, id, 3);
  inv.addGold(s, -next.gold);
  ok(s, id);
  inv.sendDelta(s, [{ slot: 0, itemId: 0 }]);
  markChanged(memberIds(s.ch.id));
  return 0;
}

/**
 * 增加公会经验（供副本/公会经验书等调用，跨线程安全：只改 guilds 表）。
 * @param {number} characterId 成员角色
 * @param {number} n
 * @returns {boolean}
 */
function addExperience(characterId, n) {
  const g = guildOf(characterId);
  if (!g || !(n > 0)) return false;
  return db.exec('UPDATE guilds SET experience = experience + ? WHERE id = ?', Math.floor(n), g.id) === 1;
}

module.exports = {
  NO_GUILD, rules, guildOf, memberIds, markChanged, sync, sendMembers, checkIdentity, openCreateWindow, create,
  invite, reply, changeMember, setMessage, levelUp, addExperience,
};
