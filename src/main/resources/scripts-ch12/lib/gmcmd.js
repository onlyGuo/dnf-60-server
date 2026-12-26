// @kind library
// @name gmcmd
// @title 游戏内 GM 命令
// @category 公共库
// @desc DEBUG_COMMAND 65（A12 handlers/gm.cpp、gm_actions.cpp、player_interaction.cpp）与聊天 !gm / /gm 文本命令（A12 gm_command.h）。只有 s.isGm 的账号可用，否则回 1:65 {0, 命令}。子命令：0 激活、1 升级、2 降级、3 转职、5 技能、6 物品/金币(0)/复活币(1)/胜点(2)、7 设定等级、12 踢人、23 查账号（0:138）；本服扩展 100 加经验、101 传送（未在 DNF_test.exe 实测，客户端不会发送，供文本命令复用）。复用 lib/exp、lib/inventory、lib/skills、lib/town、lib/gm。

'use strict';

const CMD = Object.freeze({ ACTIVATE: 0, UP: 1, DOWN: 2, JOB: 3, RESET_SKILLS: 4, SKILL: 5, ITEM: 6, LEVEL: 7, KICK: 12, QUERY: 23, EXP: 100, MOVE: 101 });

function S() { return require('social'); }

function notice(s, msg) {
  s.notify(S().S2C.CHAT, require('gm').noticeBody(msg));
}

function setLevel(s, target) {
  const ch = s.ch;
  const max = pvf.jobs.maxLevel();
  if (!(target >= 1 && target <= max)) return false;
  const old = Number(ch.level), oldExp = Number(ch.exp);
  const exp = pvf.jobs.expForLevel(target);
  ch.level = target;
  ch.exp = exp;
  if (exp > oldExp) {
    const sp = require('exp').spGainForExpDelta(oldExp, exp);
    if (sp > 0) ch.sp = Number(ch.sp) + sp;
  }
  require('exp').sendExpUp(s);
  if (target > old) require('exp').afterLevelUp(s);
  else require('charstats').send(s);
  return true;
}

/**
 * 执行一条 GM 命令（不检查权限，调用方负责）。
 * @param {Session} s
 * @param {number} cmd 子命令
 * @param {Object} a 参数
 * @returns {string|null} 成功时的中文说明，失败返回 null
 */
function execute(s, cmd, a) {
  const ch = s.ch;
  const inv = require('inventory');
  switch (cmd) {
    case CMD.ACTIVATE: return 'GM 模式已激活';
    case CMD.UP: return setLevel(s, ch.level + 1) ? '等级 ' + ch.level : null;
    case CMD.DOWN: return setLevel(s, ch.level - 1) ? '等级 ' + ch.level : null;
    case CMD.LEVEL: return setLevel(s, a.level) ? '等级 ' + ch.level : null;
    case CMD.EXP: {
      if (!(a.exp > 0)) return null;
      require('exp').addExp(s, a.exp);
      return '经验 +' + a.exp + '，等级 ' + ch.level;
    }
    case CMD.JOB: {
      if (a.flag !== 1 || !(a.grow >= 0 && a.grow <= 4)) return null;
      const job = pvf.jobs.get(ch.job);
      if (!job || a.grow >= job.growTypeCount()) return null;
      ch.growType = a.grow;
      require('skills').grant(ch, Array.from(pvf.jobs.growTypeSkills(ch.job, a.grow)));
      require('charlist').send(s, 0);
      require('skills').sendSkillList(s);
      require('charstats').send(s);
      return '转职 ' + job.growTypeName(a.grow);
    }
    case CMD.SKILL: {
      const def = pvf.jobs.skill(ch.job, a.skill);
      if (!def || !(a.level >= 0) || a.level > Math.max(def.maxLevel, 1)) return null;
      if (a.level === 0) ch.skills.remove(0, a.skill);
      else {
        const row = ch.skills.get(0, a.skill);
        if (row) row.level = a.level;
        else ch.skills.put([0, a.skill], { level: a.level, slot: require('skills').allocSlot(ch, a.skill) });
      }
      require('skills').sendSkillList(s);
      require('charstats').send(s);
      return '技能 ' + a.skill + ' Lv' + a.level;
    }
    case CMD.ITEM: {
      const key = a.key, count = a.count;
      if (!(count > 0) || count > 0x7FFFFFFF) return null;
      if (key === 0) { inv.addGold(s, count); inv.sendDelta(s, [{ slot: 0, itemId: 0 }]); return '金币 +' + count; }
      if (key === 1) {
        inv.ensureCoins(ch);
        const r = ch.items.get(0, 1);
        if (!r || r.itemId !== inv.COIN_ITEM) return null;
        r.count = r.count + count;
        inv.sendDelta(s, [r]);
        return '复活币 +' + count;
      }
      if (key === 2) { ch.winPoint = Number(ch.winPoint || 0) + count; require('exp').sendExpUp(s); return '胜点 +' + count; }
      if (!pvf.items.exists(key) || (inv.isEquipment(key) && count > 50)) return null;
      const rows = inv.addItems(s, key, count);
      if (!rows.length) return null;
      inv.sendDelta(s, rows);
      return '物品 ' + key + ' ×' + count;
    }
    case CMD.MOVE: {
      const town = pvf.towns.get(a.village);
      if (!town) return null;
      require('town').enterTown(s, a.village, a.area, a.x, a.y, ch.direction);
      return '传送到城镇 ' + a.village + ' 区域 ' + a.area;
    }
    case CMD.KICK: {
      const p = S().onlineByName(a.name);
      if (!p || p.id === s.id) return null;
      p.kick('GM 踢出');
      return '已踢出 ' + a.name;
    }
    case CMD.QUERY: {
      const p = S().onlineByName(a.name);
      const w = writer().u32(p ? p.accountId : 0xFFFFFFFF);
      if (p) w.lenStr(a.name);
      s.notify(S().S2C.GM_QUERY_ACCOUNT, w);
      return p ? '账号 ' + p.accountId : null;
    }
    default: return null;
  }
}

/** 按 A12 Handle_DEBUG_COMMAND 的固定长度解析参数。 */
function parse(pkt) {
  pkt.seek(0);
  const cmd = pkt.u8();
  const a = {};
  switch (cmd) {
    case CMD.LEVEL: a.level = pkt.u8(); break;
    case CMD.JOB: a.flag = pkt.u8(); a.grow = pkt.u8(); break;
    case CMD.SKILL: a.skill = pkt.u8(); a.level = pkt.u8(); break;
    case CMD.ITEM: a.key = pkt.u32(); a.count = pkt.u32(); break;
    case CMD.EXP: a.exp = pkt.u32(); break;
    case CMD.MOVE: a.village = pkt.u8(); a.area = pkt.u8(); a.x = pkt.u16(); a.y = pkt.u16(); break;
    case CMD.KICK: case CMD.QUERY: a.name = require('proto').readLenStr(pkt, 29) || ''; break;
    default: break;
  }
  return { cmd, a };
}

/**
 * DEBUG_COMMAND 65：GM 校验 → 执行 → 0:12 系统提示 + 1:65 {成功, 命令}（A12；23 号另发 0:138）。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @returns {boolean} 是否成功
 */
function handle(s, pkt) {
  if (!s.ch || pkt.length() < 1) return false;
  const { cmd, a } = parse(pkt);
  let msg = null;
  if (s.isGm) {
    try { msg = execute(s, cmd, a); } catch (e) { log.error('GM 命令出错', cmd, e); msg = null; }
  }
  notice(s, !s.isGm ? 'GM 命令被拒绝：没有 GM 权限' : msg ? 'GM 命令完成：' + msg : 'GM 命令被拒绝：请检查参数、PVF 规则与背包空间');
  s.reply(S().C2S.DEBUG_COMMAND, writer().u8(msg ? 1 : 0).u8(cmd));
  log.info('GM 命令', s.isGm ? '' : '（无权限）', cmd, JSON.stringify(a), msg ? '成功' : '失败');
  return !!msg;
}

/**
 * 聊天文本命令（A12 ParseGmCommand 扩展）：!gm up | down | level N | exp N | gold N | coin N | pvp N | item ID 数量 | job N | skill ID 等级 |
 * move 城镇 区域 X Y | kick 名字 | who 名字。结果用 0:12 系统提示。
 * @param {Session} s
 * @param {string} text
 * @returns {boolean}
 */
function handleText(s, text) {
  if (!s.isGm) { notice(s, '没有 GM 权限'); return false; }
  const parts = String(text).trim().split(/\s+/);
  const op = (parts[1] || '').toLowerCase();
  const n = parts.slice(2).map(Number);
  let cmd = -1, a = {};
  if (op === 'up') cmd = CMD.UP;
  else if (op === 'down') cmd = CMD.DOWN;
  else if (op === 'level') { cmd = CMD.LEVEL; a.level = n[0]; }
  else if (op === 'exp') { cmd = CMD.EXP; a.exp = n[0]; }
  else if (op === 'gold' || op === 'coin' || op === 'pvp') { cmd = CMD.ITEM; a.key = op === 'gold' ? 0 : op === 'coin' ? 1 : 2; a.count = n[0]; }
  else if (op === 'item') { cmd = CMD.ITEM; a.key = n[0]; a.count = n[1] || 1; }
  else if (op === 'job') { cmd = CMD.JOB; a.flag = 1; a.grow = n[0]; }
  else if (op === 'skill') { cmd = CMD.SKILL; a.skill = n[0]; a.level = n[1]; }
  else if (op === 'move') { cmd = CMD.MOVE; a.village = n[0]; a.area = n[1] || 0; a.x = n[2] || 200; a.y = n[3] || 200; }
  else if (op === 'kick' || op === 'who') { cmd = op === 'kick' ? CMD.KICK : CMD.QUERY; a.name = parts[2] || ''; }
  if (cmd < 0) {
    notice(s, '!gm up | down | level N | exp N | gold/coin/pvp N | item ID 数量 | job N | skill ID 等级 | move 城镇 区域 X Y | kick 名字 | who 名字');
    return false;
  }
  let msg = null;
  try { msg = execute(s, cmd, a); } catch (e) { log.error('GM 文本命令出错', text, e); }
  notice(s, msg ? 'GM 命令完成：' + msg : 'GM 命令被拒绝：' + text);
  return !!msg;
}

module.exports = { CMD, execute, handle, handleText, setLevel };
