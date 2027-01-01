// @kind library
// @name mail
// @title 邮件（GM 邮件 + 游戏内邮箱）
// @category 公共库
// @desc mails 表。GM 离线发放 sendGmMail；claimGmMails 在选角/onMail 时自动领取（开关 server.kvGet('mail.autoClaimGm', true)，关掉后 GM 邮件留在游戏内邮箱由玩家领取）。游戏内邮箱（A12 handlers/mail.cpp、mail_send.cpp、proto/mail.h）：99 打开 → 0:97 列表、98 领取附件、144 已读/保存/删除、97/298 发送（单件/多件，邮费 A12 PlayerMailPostage）、299 查询收件人；新邮件提示 0:99。

'use strict';

/** 邮件正文中携带品级的标记（mails 表原来没有 grade 列）：例 "[grade=4]"。 */
const GRADE_TAG = /\[grade=(\d)\]/;
const GRADE_TAG_ALL = /\[grade=\d\]/g;

/** 每次打开邮箱下发的封数（A12 page 20）。 */
const PAGE = 20;

/** 交易、拍卖和摆摊转交已有实例。未记录封装的历史物品保持原状。 */
function writeItemMail(characterId, sender, title, body, gold, it, count) {
  return db.exec('INSERT INTO mails (character_id, sender_name, title, body, gold, item_id, item_count, item_upgrade, item_durability, item_grade,' +
    ' item_amplify_type, item_amplify_value, item_seal, item_expire_at, item_enchant_card) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    characterId, sender, title, body, gold, it.itemId || 0, count, Math.max(0, Math.min(31, it.upgrade || 0)),
    it.durability == null ? -1 : it.durability, it.grade == null ? -1 : it.grade,
    it.amplifyType || 0, it.amplifyValue || 0, it.seal || 0, it.expireAt || 0, it.enchantCard || 0);
}

/**
 * 写一封 GM 邮件（离线发放）。
 * @param {number} characterId
 * @param {{title?:string, body?:string, gold?:number, itemId?:number, count?:number, upgrade?:number, grade?:number}} m
 * @returns {number} 影响行数
 */
function sendGmMail(characterId, m) {
  const body = (m.body || '') + (m.grade != null ? '[grade=' + m.grade + ']' : '');
  if (m.itemId > 0 && m.seal != null) return writeItemMail(characterId, 'GM', m.title || 'GM 发放', body, m.gold || 0, m, m.count || 0);
  return db.exec('INSERT INTO mails (character_id, sender_name, title, body, gold, item_id, item_count, item_upgrade) VALUES (?,?,?,?,?,?,?,?)',
    characterId, 'GM', m.title || 'GM 发放', body, m.gold || 0, m.itemId || 0, m.count || 0, m.upgrade || 0);
}

/** 是否在选角/onMail 时自动领取 GM 邮件（server_kv 'mail.autoClaimGm'，缺省 true 保持旧行为）。 */
function autoClaimEnabled() {
  return server.kvGet('mail.autoClaimGm', true) !== false;
}

/**
 * 领取当前角色全部未领取的 GM 邮件附件（金币 + 物品），先落库背包再标记已领取，避免丢失。不发包，返回变化的背包行。
 * 自动领取关闭（mail.autoClaimGm = false）时不领取，返回 claimed 0，邮件留在游戏内邮箱。
 * @param {Session} s 已选角色的会话
 * @returns {{claimed:number, rows:Array, gold:number}}
 */
function claimGmMails(s) {
  if (!autoClaimEnabled()) return { claimed: 0, rows: [], gold: 0 };
  const mails = db.query("SELECT * FROM mails WHERE character_id = ? AND claimed = 0 AND deleted = 0 AND sender_name = 'GM' AND (item_id > 0 OR gold > 0) ORDER BY id", s.ch.id);
  const rows = [];
  const done = [];
  const premiumKinds = new Set();
  let gold = 0;
  for (const m of mails) {
    const r = applyAttachment(s, m, { activatePremium: true });
    if (!r) continue; // 背包满：保留邮件
    for (const x of r.rows) rows.push(x);
    if (r.premiumKind) premiumKinds.add(r.premiumKind);
    gold += r.gold;
    done.push(Number(m.id));
  }
  if (done.length > 0) {
    s.flush();
    for (const id of done) db.exec('UPDATE mails SET claimed = 1, is_read = 1 WHERE id = ?', id);
    const cs = require('cashshop');
    for (const k of premiumKinds) cs.sendPremiumUpdate(s, k);
    log.info('领取 GM 邮件', done.length, '封，物品行', rows.length, '金币', gold, premiumKinds.size ? ('契约 ' + Array.from(premiumKinds).join(',')) : '');
  }
  return { claimed: done.length, rows, gold, premiumKinds: Array.from(premiumKinds) };
}

// ============================================================================
// 游戏内邮箱
// ============================================================================

function inv() { return require('inventory'); }

/** 邮件附件对应的物品实例（GM 邮件缺省满耐久、品级取正文标记或 4）。 */
function attachmentItem(m) {
  const itemId = Number(m.item_id || 0);
  if (!(itemId > 0) || !(Number(m.item_count) > 0)) return null;
  const tag = GRADE_TAG.exec(String(m.body || ''));
  const g = m.item_grade != null && Number(m.item_grade) >= 0 ? Number(m.item_grade) : (tag ? Number(tag[1]) : 4);
  const it = {
    itemId, count: Number(m.item_count), upgrade: Math.max(0, Math.min(31, Number(m.item_upgrade || 0))), grade: Math.max(0, Math.min(4, g)),
    amplifyType: Number(m.item_amplify_type || 0), amplifyValue: Number(m.item_amplify_value || 0),
    seal: Number(m.item_seal || 0), expireAt: Number(m.item_expire_at || 0), enchantCard: Number(m.item_enchant_card || 0),
  };
  if (m.item_durability != null && Number(m.item_durability) >= 0) it.durability = Number(m.item_durability);
  return it;
}

/**
 * 把一封邮件的附件放进背包并加金币（交易式，背包满返回 null 不改存档）。不改邮件行。
 * @param {{activatePremium?:boolean}} [opts] activatePremium=true 时契约类 GM 附件直接激活账号会员而不入包
 * @returns {{rows:Array, gold:number, premiumKind?:number}|null}
 */
function applyAttachment(s, m, opts) {
  const I = inv();
  const it = attachmentItem(m);
  let rows = [];
  let premiumKind = 0;
  if (it) {
    if (I.isExpired(it)) it.count = 0; // 时限物品已过期：只领金币
    else if (opts && opts.activatePremium) {
      const cs = require('cashshop');
      const pp = cs.premiumPurchase(it.itemId, it.count);
      if (pp) {
        cs.grantPremium(s, pp.kind, pp.seconds);
        premiumKind = pp.kind;
      } else {
        rows = I.storeAll(s, [it]);
        if (!rows) return null;
      }
    } else {
      rows = I.storeAll(s, [it]);
      if (!rows) return null;
    }
  }
  const gold = Math.max(0, Number(m.gold || 0));
  if (gold > 0) I.addGold(s, gold);
  return { rows, gold, premiumKind };
}

function visible(m) {
  return (!Number(m.claimed) && (Number(m.item_id) > 0 || Number(m.gold) > 0)) || !!m.title || !!m.body;
}

/** 当前角色未删除的邮件（新的在后）。 */
function listMails(s) {
  return db.query('SELECT * FROM mails WHERE character_id = ? AND deleted = 0 ORDER BY id', s.ch.id).filter(visible);
}

function displayBody(m) {
  const title = String(m.title || '');
  const body = String(m.body || '').replace(GRADE_TAG_ALL, '');
  return title && body ? title + '\n' + body : title + body;
}

/**
 * 0:97 邮件列表（A12 BuildMailList）：u8 附件数 + u8 追加标志 + 附件×(u32 id + u32 0 + lenStr 发件人 + u32 金币 + u32 物品 + u8 封装
 * + u32 数量(装备为品级种子) + u16 耐久 + u8 强化 + u32 附魔卡片 + u8 增幅类型 + u16 增幅数值 + u32 0 + u32 id)
 * + u16 剩余未下发数 + u16 信件数 + 信件×(u32 id + u32 0 + lenStr 发件人 + lenStr 标题\n正文 + u32 0 + u16 状态 1 未读/2 已读/3 已保存)。
 */
function buildList(rows, append, remaining) {
  const I = inv();
  const att = rows.filter(m => !Number(m.claimed) && (Number(m.item_id) > 0 || Number(m.gold) > 0));
  const letters = rows.filter(m => displayBody(m));
  const w = writer().u8(Math.min(255, att.length)).u8(append ? 1 : 0);
  for (const m of att.slice(0, 255)) {
    const it = attachmentItem(m);
    const def = it ? I.itemDef(it.itemId) : null;
    const dur = it ? (it.durability != null ? it.durability : (def ? def.durability : 0)) : 0;
    w.u32(Number(m.id)).u32(0).lenStr(String(m.sender_name || '')).u32(Math.max(0, Number(m.gold || 0)))
      .u32(it ? it.itemId : 0).u8(it && it.seal ? 1 : 0).u32(it ? I.wireCount(it) : 0).u16(dur).u8(it ? it.upgrade : 0)
      .u32(it ? it.enchantCard : 0).u8(it ? it.amplifyType : 0).u16(it ? it.amplifyValue : 0).u32(0).u32(Number(m.id));
  }
  w.u16(Math.min(0x7FFF, remaining)).u16(letters.length);
  for (const m of letters) {
    w.u32(Number(m.id)).u32(0).lenStr(String(m.sender_name || '')).lenStr(displayBody(m)).u32(0)
      .u16(Number(m.kept) ? 3 : Number(m.is_read) ? 2 : 1);
  }
  return w;
}

/**
 * 99 打开邮箱：下发本会话尚未下发过的前 20 封（0:97，append=1），回 1:99 {1, u16 剩余}。
 * C# 只有空邮箱桩（0:97 {1, u16 0} + 1:99 {1}），有内容时的格式取 A12。
 * @param {Session} s
 */
function openMailbox(s) {
  let brief=null;
  try { brief=require('fatigue').apInbox(s); } catch(e) { log.error('AP briefing skipped',e); }
  const loaded = new Set(s.data.mailLoaded || []);
  const all = listMails(s).filter(m => !loaded.has(Number(m.id)));
  const page = all.slice(0, PAGE).map(row=>{
    if(!brief || Number(row.sender_id)!==0 || row.sender_name!=='活跃度' || row.title!==brief.title ||
       Number(row.item_id)!==0 || Number(row.gold)!==0)return row;
    return Object.assign({},row,{body:brief.body});
  });
  const remaining = all.length - page.length;
  s.notify(97, buildList(page, true, remaining));
  for (const m of page) loaded.add(Number(m.id));
  s.data.mailLoaded = Array.from(loaded);
  s.reply(99, writer().u8(1).u16(Math.min(0x7FFF, remaining)));
}

/**
 * 0:99 新邮件数（A12 MAILBOX_UNLOADED：u16 未下发的邮件数）。可经 RemoteSession.post('mail', 'notifyNew') 调用。
 * @param {Session} s
 * @returns {number}
 */
function notifyNew(s) {
  if (!s || !s.ch) return 0;
  const loaded = new Set(s.data.mailLoaded || []);
  const n = listMails(s).filter(m => !loaded.has(Number(m.id))).length;
  s.notify(99, writer().u16(Math.min(0x7FFF, n)));
  return n;
}

/**
 * 98 领取附件。
 * @returns {{ok:boolean, error?:number, rows?:Array, gold?:number}} error 17 无效 / 4 背包满
 */
function claim(s, mailId) {
  const m = db.queryOne('SELECT * FROM mails WHERE id = ? AND character_id = ? AND deleted = 0', mailId, s.ch.id);
  if (!m || Number(m.claimed) || !(Number(m.item_id) > 0 || Number(m.gold) > 0)) return { ok: false, error: 17 };
  // 先标记再发放：并发重复领取时 UPDATE 只有一次成功
  if (db.exec('UPDATE mails SET claimed = 1, is_read = 1 WHERE id = ? AND claimed = 0', mailId) !== 1) return { ok: false, error: 17 };
  const r = applyAttachment(s, m);
  if (!r) {
    db.exec('UPDATE mails SET claimed = 0 WHERE id = ?', mailId);
    return { ok: false, error: 4 };
  }
  s.flush();
  log.info('领取邮件', mailId, '物品', m.item_id, 'x' + m.item_count, '金币', m.gold);
  return { ok: true, rows: r.rows, gold: r.gold };
}

/**
 * 144 改邮件状态（A12 ChangeMailState）：action 0 删除（附件已领或没有附件）、2 已读、3 保存。
 * @returns {boolean}
 */
function changeState(s, mailId, action) {
  const id = s.ch.id;
  if (action === 0) return db.exec('UPDATE mails SET deleted = 1 WHERE id = ? AND character_id = ? AND deleted = 0 AND (claimed = 1 OR (item_id = 0 AND gold = 0))', mailId, id) === 1;
  if (action === 2) return db.exec('UPDATE mails SET is_read = 1 WHERE id = ? AND character_id = ? AND deleted = 0', mailId, id) === 1;
  if (action === 3) return db.exec('UPDATE mails SET kept = 1, is_read = 1 WHERE id = ? AND character_id = ? AND deleted = 0 AND (claimed = 1 OR (item_id = 0 AND gold = 0))', mailId, id) === 1;
  return false;
}

/** 查找收件人（未删除角色）。 */
function findRecipient(name) {
  return db.queryOne('SELECT id, account_id, name, level, job, grow_type FROM characters WHERE name = ? AND deleted = 0', name);
}

/** A12 PlayerMailPostage：100 + 附件数×1000 + min(10000, 金币×5%)。 */
function postage(gold, attachments) {
  return 100 + attachments * 1000 + Math.min(10000, Math.floor(gold * 5 / 100));
}

/**
 * 解析 97 / 298 请求（A12 ReadPlayerMailRequest）：lenStr 收件人(<30) + u32 金币 + [298：u8 件数 2..10] + N×(u8 空间 + u16 槽位 + u32 物品 + u32 数量)
 * + lenStr 正文(<512) + u32 0。单件时物品 0 表示无附件。
 * @returns {{recipient:string, gold:number, items:Array, body:string}|null}
 */
function readSend(pkt, multi) {
  const P = require('proto');
  const recipient = P.readLenStr(pkt, 29);
  if (!recipient) return null;
  const gold = pkt.u32();
  if (gold > 2147483647) return null;
  const n = multi ? pkt.u8() : 1;
  if (multi && (n < 2 || n > 10)) return null;
  const items = [];
  for (let i = 0; i < n; i++) {
    const e = { space: pkt.u8(), slot: pkt.u16(), itemId: pkt.u32(), count: pkt.u32() };
    if (!e.itemId) { if (multi || e.space || e.slot || e.count) return null; continue; }
    if (!(e.count > 0) || items.some(x => x.space === e.space && x.slot === e.slot)) return null;
    items.push(e);
  }
  const body = P.readLenStr(pkt, 511);
  if (body == null) return null;
  if (!items.length && !gold && !body) return null;
  return { recipient, gold, items, body };
}

/**
 * 发送邮件：扣附件与金币+邮费 → 立即存档 → 写 mails（每件附件一封，第一封带金币与正文）→ 通知在线收件人 0:99。
 * @returns {{ok:boolean, error?:number, changed?:Array}} error：17 无效、19 收件人不存在、7 不能寄给自己、23 物品不可邮寄、10 金币不足
 */
function send(s, req) {
  const I = inv();
  if (require('proto').inDungeon(s)) return { ok: false, error: 17 };
  const to = findRecipient(req.recipient);
  if (!to) return { ok: false, error: 19 };
  if (Number(to.id) === s.ch.id) return { ok: false, error: 7 };
  const taken = [];
  for (const e of req.items) {
    if (e.space !== 0) return { ok: false, error: 23 };
    const row = I.liveRow(s, I.SPACE.BAG, e.slot);
    if (!row || row.itemId !== e.itemId || row.count < e.count || e.slot < 3) return { ok: false, error: 17 };
    const def = I.itemDef(row.itemId);
    if (!def || I.isLocked(row) || !require('social').tradable(row, 'mailOrStall') ||
      (def.isEquipment() && e.count !== 1)) return { ok: false, error: 23 };
    taken.push({ e, item: I.copyFields(row) });
  }
  const cost = req.gold + postage(req.gold, req.items.length);
  if (cost > I.gold(s)) return { ok: false, error: 10 };
  const snap = I.snapshot(s);
  const changed = [];
  for (const t of taken) changed.push(I.takeFrom(s, I.SPACE.BAG, t.e.slot, t.e.count));
  I.addGold(s, -cost);
  s.flush();
  try {
    const sender = s.ch.name;
    const ins = (gold, body, it, count) => db.exec(
      'INSERT INTO mails (character_id, sender_id, sender_name, title, body, gold, item_id, item_count, item_upgrade, item_durability, item_grade,' +
      ' item_amplify_type, item_amplify_value, item_seal, item_expire_at, item_enchant_card) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      Number(to.id), s.ch.id, sender, '', body, gold, it ? it.itemId : 0, it ? count : 0, it ? it.upgrade : 0, it ? it.durability : -1,
      it ? it.grade : -1, it ? it.amplifyType : 0, it ? it.amplifyValue : 0, it ? it.seal : 0, it ? it.expireAt : 0, it ? it.enchantCard : 0);
    if (!taken.length) ins(req.gold, req.body, null, 0);
    taken.forEach((t, i) => ins(i === 0 ? req.gold : 0, i === 0 ? req.body : '', t.item, t.e.count));
  } catch (e) {
    log.error('写邮件失败，回滚', String(e));
    snap.restore();
    s.flush();
    return { ok: false, error: 17 };
  }
  const peer = server.byCharacter(Number(to.id));
  if (peer && !peer.closed) peer.post('mail', 'notifyNew');
  log.info('发送邮件 →', req.recipient, '附件', taken.length, '金币', req.gold, '邮费', cost - req.gold);
  return { ok: true, changed };
}

/**
 * 97 / 298 协议入口：解析、发送、回包（{1} 或 {0, 错误码}），成功后发 0:14。
 * @param {Session} s
 * @param {PacketReader} pkt
 * @param {boolean} multi 298 多附件
 * @param {number} id 回包协议号
 */
function handleSend(s, pkt, multi, id) {
  if (!s.ch) return;
  const req = readSend(pkt, multi);
  if (!req) { s.reply(id, writer().u8(0).u8(17)); return; }
  const r = send(s, req);
  if (!r.ok) { s.reply(id, writer().u8(0).u8(r.error)); return; }
  s.reply(id, writer().u8(1));
  inv().sendChanged(s, r.changed, true);
}

module.exports = {
  GRADE_TAG, handleSend, writeItemMail, sendGmMail, claimGmMails,
  autoClaimEnabled, attachmentItem, applyAttachment, listMails, buildList, openMailbox, notifyNew, claim, changeState,
  findRecipient, postage, readSend, send,
};
