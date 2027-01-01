// @kind library
// @name gm
// @title GM 操作
// @category 公共库
// @desc Web 控制台调用的 GM 函数（签名固定，第一个参数为在线会话 s 或 null）：发物品、删物品、完成任务、字段同步、点券同步、全服公告、新邮件；以及 SC_GM_AUTH 0:252 下发。

'use strict';

const P = require('proto');

function itemName(itemId) {
  const d = pvf.items.get(itemId);
  return d ? (d.name || ('#' + itemId)) : ('#' + itemId);
}

/**
 * 发放物品。在线：inventory.addItems + 0:14；离线：写 GM 邮件，上线（选角）时自动领取。
 * @param {Session|null} s 角色在线时为其会话
 * @param {number} characterId
 * @param {{itemId:number, count?:number, upgrade?:number, grade?:number}} body grade 缺省 4（最上级，问题 #4）
 * @returns {string} 中文结果
 */
function giveItem(s, characterId, body) {
  const itemId = Number(body && body.itemId);
  const count = Math.max(1, Number(body.count || 1));
  const upgrade = Math.max(0, Number(body.upgrade || 0));
  const grade = body.grade == null ? 4 : Math.max(0, Math.min(4, Number(body.grade)));
  if (!(itemId >= 0) || (itemId > 0 && !pvf.items.exists(itemId))) throw new Error('物品不存在: ' + itemId);
  const inv = require('inventory');
  if (s && s.ch && s.ch.id === characterId) {
    if (itemId === 0) {
      inv.addGold(s, count);
      inv.sendFull(s);
      return '已发放金币 ' + count + '（在线）';
    }
    if (itemId === inv.WIN_POINT_ITEM) {
      s.ch.winPoint = Math.min(inv.LIMIT.COUNT, Math.max(0, Number(s.ch.winPoint || 0)) + count);
      inv.sendDelta(s, [inv.winPointRow(s)]);
      require('exp').sendExpUp(s);
      return '已发放决斗胜点 ' + count + '（在线）';
    }
    const cs = require('cashshop');
    const pp = cs.premiumPurchase(itemId, count);
    if (pp) {
      cs.grantPremium(s, pp.kind, pp.seconds);
      cs.sendPremiumUpdate(s, pp.kind);
      return '已激活 ' + itemName(itemId) + ' ×' + count + '（账号通用，+' + pp.days + '天，在线已推送 0:66）';
    }
    const rows = inv.addItems(s, itemId, count, { upgrade, grade });
    if (rows.length === 0) {
      require('mail').sendGmMail(characterId, { itemId, count, upgrade, grade, body: '背包已满，转为邮件' });
      return '背包已满，已转为 GM 邮件（下次上线领取）';
    }
    inv.sendDelta(s, rows);
    return '已发放 ' + itemName(itemId) + ' ×' + count + '（在线，' + rows.length + ' 格）';
  }
  if (itemId === inv.WIN_POINT_ITEM) {
    db.exec('UPDATE characters SET win_point = LEAST(2147483647, GREATEST(0, win_point + ?)) WHERE id = ?', count, characterId);
    return '角色离线，已直接增加决斗胜点 ' + count;
  }
  require('mail').sendGmMail(characterId, itemId === 0 ? { gold: count } : { itemId, count, upgrade, grade });
  return '角色离线，已写入 GM 邮件：' + (itemId === 0 ? '金币 ' + count : itemName(itemId) + ' ×' + count) + '，上线后自动领取';
}

/**
 * 删除物品。
 * @param {Session|null} s
 * @param {number} characterId
 * @param {{space:number, slot:number}} body
 * @returns {string}
 */
function removeItem(s, characterId, body) {
  const space = Number(body.space), slot = Number(body.slot);
  if (s && s.ch && s.ch.id === characterId) {
    const inv = require('inventory');
    const r = inv.removeItem(s, space, slot);
    if (!r) return '该格没有物品';
    if (space === inv.SPACE.BAG || space === inv.SPACE.AVATAR) inv.sendDelta(s, [{ slot, itemId: 0, count: 0, space }]);
    else if (space === inv.SPACE.WORN) { require('charstats').send(s); require('charlist').send(s, 0); }
    return '已删除 ' + itemName(r.itemId) + '（在线）';
  }
  const n = db.exec('DELETE FROM character_items WHERE character_id = ? AND space = ? AND slot = ?', characterId, space, slot);
  return n > 0 ? '已删除（离线）' : '该格没有物品';
}

/**
 * 完成任务（问题 #14）。在线：走正常完成流程（奖励、1:36、刷新列表）；questId 缺省完成全部进行中任务。
 * 离线：只把状态改为已完成（不发奖励）。
 * @param {Session|null} s
 * @param {number} characterId
 * @param {{questId?:number}} body
 * @returns {string}
 */
function completeQuest(s, characterId, body) {
  const qid = body && body.questId != null && body.questId !== '' ? Number(body.questId) : 0;
  const quests = require('quests');
  if (s && s.ch && s.ch.id === characterId) {
    if (!qid) {
      const ids = quests.completeAll(s);
      return ids.length ? '已完成 ' + ids.length + ' 个任务：' + ids.join(',') : '没有进行中的任务';
    }
    const row = s.ch.quests.get(qid);
    if (!row || row.state !== quests.ACTIVE) return '任务 ' + qid + ' 不在进行中';
    const r = quests.complete(s, qid, -1, 1, { gmForce: true });
    return '已完成任务 ' + qid + '（经验 ' + r.exp + '，金币 ' + r.gold + '）';
  }
  const n = qid
    ? db.exec('UPDATE character_quests SET state = 2, progress = 0, completed_at = NOW() WHERE character_id = ? AND quest_id = ? AND state = 1', characterId, qid)
    : db.exec('UPDATE character_quests SET state = 2, progress = 0, completed_at = NOW() WHERE character_id = ? AND state = 1', characterId);
  return '角色离线，已标记 ' + n + ' 个任务完成（离线不发奖励）';
}

/**
 * 控制台修改角色字段后推送客户端（CharacterAdminController.update 调用）。
 * @param {Session|null} s
 * @param {string[]} changedFields 修改的 camelCase 字段名
 * @returns {string}
 */
function syncCharacter(s, changedFields) {
  if (!s || !s.ch) return '角色不在线';
  const f = new Set(Array.from(changedFields || []));
  const has = (...k) => k.some(x => f.has(x));
  const sent = [];
  if (has('level', 'exp')) {
    const expLib = require('exp');
    expLib.normalize(s.ch);
    if (!has('sp')) {
      // 后台直接调高等级/经验且未手动指定 SP 时，保底补足当前等级应有的基础 SP（扣除已学技能消耗）
      const skills = require('skills');
      const free = new Map();
      for (const d of pvf.jobs.initialSkills(s.ch.job)) if (d.level > 0) free.set(d.skillId, d.level);
      free.set(skills.BACKSTEP, 1);
      if (s.ch.growType > 0) {
        for (const g of Array.from(pvf.jobs.growTypeSkills(s.ch.job, s.ch.growType))) if (g.level > 0) free.set(g.skillId, Math.max(free.get(g.skillId) || 0, g.level));
      }
      let spent = 0;
      for (const r of skills.list(s.ch)) {
        const baseLv = free.get(r.skillId) || 0;
        const def = pvf.jobs.skill(s.ch.job, r.skillId);
        if (def) {
          for (let lv = baseLv; lv < r.level; lv++) {
            spent += typeof def.spCostAt === 'function' ? def.spCostAt(s.ch.growType, lv) : def.spCost(s.ch.growType);
          }
        }
      }
      const floorSp = expLib.spAtExp(Math.max(0, Number(s.ch.exp) || 0)) + Number(s.ch.kv.get('spBookBonus', 0));
      if (Number(s.ch.sp || 0) + spent < floorSp) {
        s.ch.sp = Math.min(65535, floorSp - spent);
      }
    }
  }
  if (has('winPoint')) {
    const inv = require('inventory');
    inv.sendDelta(s, [inv.winPointRow(s)]);
    sent.push('0:14(winPoint)');
  }
  if (has('level', 'exp', 'sp', 'winPoint')) { require('exp').sendExpUp(s); sent.push('0:37'); }
  if (has('job', 'growType', 'awakening', 'name', 'level', 'expertJob')) { require('charlist').send(s, 0); sent.push('0:2/0'); }
  if (has('job', 'growType', 'level', 'bonusStr', 'bonusVit', 'bonusInt', 'bonusSpr', 'stamina', 'exp')) { require('charstats').send(s); sent.push('0:2/1'); }
  if (has('gold')) { require('inventory').sendFull(s); sent.push('0:13'); }
  if (has('fatigueUsed', 'fatigueMax', 'fatigueBuff')) { require('fatigue').sendFatigue(s); sent.push('0:36'); }
  if (has('stamina')) { require('fatigue').sendStamina(s); sent.push('0:33'); }
  if (has('sp', 'level', 'job', 'growType')) { require('skills').sendSkillList(s); sent.push('0:19'); }
  if (has('level', 'job', 'growType')) { require('quests').sendQuestList(s); sent.push('0:21'); }
  if (has('village', 'area', 'posX', 'posY')) {
    require('town').enterTown(s, s.ch.village, s.ch.area, s.ch.posX, s.ch.posY, s.ch.direction);
    sent.push('0:24');
  }
  return sent.length ? '已推送 ' + sent.join(' ') : '无需推送';
}

/**
 * 点券同步只推送已入账余额。复用 NPC 购买成功包（空物品），包含 period 和材料字段。
 * 只有已选角色的会话能显示，选角界面不推送。
 * @param {Session|null} s
 * @returns {string}
 */
function syncAccount(s) {
  if (!s || !s.account) return '账号不在线';
  if (!s.ch) return '未进入游戏，下次选角时显示';
  // Preserve the nonnegative gold display without changing the live character.
  const view = {ch: {gold: Math.max(0, Number(s.ch.gold || 0)), winPoint: s.ch.winPoint}, account: s.account};
  s.reply(P.C2S.BUY_ITEM, require('shop').buyReply(view, null));
  return '已推送点券 ' + s.account.cera;
}

/**
 * 构造系统公告 0:12（2011 国服 A12 DNF.exe sub_4436A0：u8 类型 + u16 发送者 + u8 服务器组 + u32 长度 + GBK 文本；类型 0、发送者 0 表示系统）。
 * @param {string} message
 * @returns {PacketWriter}
 */
function noticeBody(message) {
  return writer().u8(0).u16(0).u8(1).lenStr(String(message || ''));
}

/**
 * 全服公告（DashboardController 调用，s 为 null）。
 * @param {null} s
 * @param {string} message
 * @returns {number} 发送人数
 */
function broadcast(s, message) {
  if (!message) return 0;
  return server.broadcast(0, P.S2C.CHAT, noticeBody(message));
}

/**
 * 新邮件提示（控制台发邮件后调用）。没有已确认的邮箱通知协议，直接领取 GM 邮件附件并推送 0:14。
 * @param {Session|null} s
 * @returns {string}
 */
function onMail(s) {
  if (!s || !s.ch) return '角色不在线';
  const r = require('mail').claimGmMails(s);
  if (r.rows.length) require('inventory').sendDelta(s, r.rows);
  if (r.gold > 0) require('inventory').sendFull(s);
  log.info('新邮件：自动领取', r.claimed, '封');
  return '已领取 ' + r.claimed + ' 封';
}

/**
 * 下发 SC_GM_AUTH（cls=0 id=252，C# GmService.SendGmAuthPacket）：u8 isGm + u32 账号 + u32 角色 + 32 字节十六进制令牌。
 * GM 账号生成 128 位随机令牌并记录到 server.sharedSet('gm.token.<令牌>')，断线时移除；非 GM 令牌全 0。
 * @param {Session} s
 * @returns {string} 令牌（非 GM 为空串）
 */
function sendAuth(s) {
  revokeAuth(s);
  const isGm = !!s.isGm;
  let token = '';
  if (isGm) {
    token = P.randomHex(16);
    server.sharedSet('gm.token.' + token, { accountId: s.accountId, characterId: s.ch.id, sessionId: s.id, at: server.unix });
    s.data.gmToken = token;
  }
  const out = writer().u8(isGm ? 1 : 0).u32(s.accountId).u32(s.ch.id);
  const tok = util.gbk(token);
  for (let i = 0; i < 32; i++) out.u8(i < tok.length ? tok[i] : 0);
  s.notify(P.S2C.GM_AUTH, out);
  return token;
}

/**
 * 吊销本会话的 GM 令牌（断线/返回选角）。
 * @param {Session} s
 */
function revokeAuth(s) {
  if (s.data.gmToken) server.sharedSet('gm.token.' + s.data.gmToken);
  s.data.gmToken = null;
}

/**
 * 校验 GM 令牌（供 GM 插件 RPC 等使用）。
 * @param {null|Session} s
 * @param {string} token
 * @returns {Object|null} {accountId, characterId, sessionId}
 */
function verifyToken(s, token) {
  return token ? server.sharedGet('gm.token.' + token, null) : null;
}

function getDropRates(s, accountId) {
  const drops = require('drops');
  const global = drops.getGlobalRates();
  const aid = accountId != null ? Number(accountId) : (s ? s.accountId : 0);
  const account = aid > 0 ? drops.getAccountRates(aid) : {};
  return { global, account, effective: drops.effectiveRates(s || { accountId: aid }) };
}

function setGlobalDropRates(s, patch) {
  return require('drops').setGlobalRates(patch || {});
}

function setAccountDropRates(s, accountId, patch) {
  const aid = Number(accountId) || (s ? s.accountId : 0);
  return require('drops').setAccountRates(aid, patch || {}, s);
}

module.exports = {
  giveItem, removeItem, completeQuest, syncCharacter, syncAccount, broadcast, onMail, noticeBody, sendAuth, revokeAuth, verifyToken,
  getDropRates, setGlobalDropRates, setAccountDropRates,
};
