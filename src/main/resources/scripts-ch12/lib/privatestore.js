// @kind library
// @name privatestore
// @title 个人商店（摆摊）
// @category 公共库
// @desc 85~90（A12 handlers/private_store.cpp + session/private_store_*.cpp 的请求/回包格式）。跨会话：摊位登记在 server.sharedSet('pstore.<actor>')（物品快照 + 店主会话 id），购买时先在买家线程扣金币，再 post 到店主线程校验并扣物品、加金币，最后 post 回买家线程发货；任何一步失败都退款。与 A12 不同：物品摆摊期间仍留在店主背包（A12 移出背包），出售时按 (槽位, 物品编号) 校验，店主下线或移动物品后该商品自动失效，不会卡物品；A12 的会员开店许可（PrivateStoreEnabled）与手续费未实现。

'use strict';

const P = require('proto');

function inv() { return require('inventory'); }
function key(actor) { return 'pstore.' + actor; }

/** 88 创建（进入摆摊设置界面）：在城镇、不在副本。 */
function create(s) {
  if (!s.ch || P.inDungeon(s) || !require('town').presenceOf(s.id)) return 3;
  s.data.pstoreSetup = true;
  return 0;
}

/**
 * 90 完成摆摊：u32 标题长度(1..40) + 标题 + u8 件数(1..14) + N×(u16 摊位格 <14 + u32 单价 + u8 空间(0) + u16 背包槽 + u32 数量)。
 * @returns {number} 0 成功或错误码 3
 */
function complete(s, pkt) {
  const I = inv();
  if (!s.ch || !s.data.pstoreSetup) return 3;
  const title = P.readLenStr(pkt, 40);
  if (!title) return 3;
  const n = pkt.u8();
  if (!n || n > 14) return 3;
  const listings = [];
  const used = new Set(), src = new Set();
  let total = 0;
  for (let i = 0; i < n; i++) {
    const e = { slot: pkt.u16(), price: pkt.u32(), space: pkt.u8(), from: pkt.u16(), amount: pkt.u32() };
    if (e.slot >= 14 || used.has(e.slot) || src.has(e.from) || !e.price || !e.amount || e.space !== 0) return 3;
    used.add(e.slot); src.add(e.from);
    total += e.price * e.amount;
    if (total > I.LIMIT.GOLD) return 3;
    const row = I.liveRow(s, I.SPACE.BAG, e.from);
    const def = row && I.itemDef(row.itemId);
    if (!row || e.amount > row.count || I.isLocked(row) || !def || (def.isEquipment() && e.amount !== 1) ||
      !require('social').tradable(row, 'mailOrStall')) return 3;
    listings.push({ slot: e.slot, price: e.price, from: e.from, amount: e.amount, item: I.copyFields(row) });
  }
  const actor = P.actorId(s.ch.id);
  server.sharedSet(key(actor), { sid: s.id, cid: s.ch.id, name: s.ch.name, title, listings });
  s.data.pstore = actor;
  s.data.pstoreSetup = false;
  // 0:81 摊位标题（A12：u16 actor + u32 长度 + 标题）发给同区域
  require('town').sendToArea(s, 81, writer().u16(actor).lenStr(title), true);
  return 0;
}

/** 89 收摊 / 断线：注销并向同区域发 0:81（标题为空表示收摊）。 */
function close(s) {
  s.data.pstoreSetup = false;
  const actor = s.data.pstore;
  if (!actor) return false;
  server.sharedSet(key(actor));
  s.data.pstore = null;
  require('town').sendToArea(s, 81, writer().u16(actor).u32(0), true);
  return true;
}

/**
 * 86 浏览：u16 店主 actor → 回包 {1, u16 店主, u8 件数, N×(u16 格 + u32 单价 + u32 物品 + u32 数量/品级种子 + u8 强化 + u16 耐久 + u32 附魔 + u8 增幅类型 + u16 增幅数值)}。
 * @returns {PacketWriter|null}
 */
function browse(s, seller) {
  const I = inv();
  const st = server.sharedGet(key(seller), null);
  if (!st || !s.ch) return null;
  s.data.pstoreBrowse = seller;
  const w = writer().u8(1).u16(seller).u8(st.listings.length);
  for (const l of st.listings) {
    const it = Object.assign({}, l.item, { count: l.amount });
    w.u16(l.slot).u32(l.price).u32(it.itemId).u32(I.wireCount(it)).u8(it.upgrade || 0).u16(it.durability || 0)
      .u32(it.enchantCard || 0).u8(it.amplifyType || 0).u16(it.amplifyValue || 0);
  }
  return w;
}

/**
 * 85 购买（买家线程）：u16 摊位格 + u32 数量。先扣买家金币（托管），再 post 给店主。
 * @returns {number} 0 已提交（回包在 deliver/refund 中发），否则错误码
 */
function buy(s, slot, count) {
  const I = inv();
  const seller = s.data.pstoreBrowse;
  const st = seller != null ? server.sharedGet(key(seller), null) : null;
  if (!s.ch || !st || st.cid === s.ch.id) return 57;
  const l = st.listings.find(x => x.slot === slot);
  if (!l || !(count > 0) || count > l.amount || (I.isEquipment(l.item.itemId) && count !== 1)) return 57;
  if (!require('social').tradable(l.item, 'mailOrStall')) return 57;
  const cost = l.price * count;
  if (cost > I.gold(s)) return 10;
  if (!I.canStore(s, [Object.assign({}, l.item, { count })])) return 4;
  const peer = server.session(st.sid);
  if (!peer || peer.closed) return 57;
  I.addGold(s, -cost);
  s.data.pstoreEscrow = (s.data.pstoreEscrow || 0) + cost;
  peer.post('privatestore', 'sellTo', s.id, s.ch.name, slot, count, cost);
  return 0;
}

/** 店主线程：校验并扣物品、加金币，通知店主 0:83 / 0:82，再 post 买家 deliver；失败 post refund。 */
function sellTo(s, buyerSid, buyerName, slot, count, cost) {
  const I = inv();
  const buyer = server.session(buyerSid);
  const refund = (e) => {
    if (buyer && !buyer.closed) { buyer.post('privatestore', 'refund', cost, e); return; }
    // 买家已离线：金币以邮件退回
    const to = require('mail').findRecipient(buyerName);
    if (to) db.exec("INSERT INTO mails (character_id, sender_name, title, body, gold) VALUES (?, '系统', '个人商店', '购买失败，退回金币', ?)", Number(to.id), cost);
  };
  const actor = s.ch ? P.actorId(s.ch.id) : -1;
  const st = server.sharedGet(key(actor), null);
  if (!s.ch || !st || st.sid !== s.id) return refund(57);
  const l = st.listings.find(x => x.slot === slot);
  const row = l && I.liveRow(s, I.SPACE.BAG, l.from);
  if (!l || !row || row.itemId !== l.item.itemId || row.count < count || count > l.amount ||
    cost !== count * l.price || I.isLocked(row) || !require('social').tradable(row, 'mailOrStall')) return refund(57);
  const item = I.copyFields(row);
  // 期间可能穿戴解封，或同槽换成了同编号的另一件装备。以出售时的实例复核。
  if (I.isEquipment(row.itemId) && (count !== 1 || I.ITEM_FIELDS.some(k => Number(item[k] || 0) !== Number(l.item[k] || 0)))) return refund(57);
  if (!I.takeFrom(s, I.SPACE.BAG, l.from, count)) return refund(57);
  I.addGold(s, cost);
  l.amount -= count;
  st.listings = st.listings.filter(x => x.amount > 0);
  server.sharedSet(key(actor), st);
  s.notify(83, writer().u16(slot).u32(l.amount));
  s.notify(82, writer().u8(1).u32(I.gold(s)).u32(item.itemId).u16(slot).u32(count).lenStr(buyerName || '').u32(cost).u32(0));
  I.sendChanged(s, [I.liveRow(s, I.SPACE.BAG, l.from) || { slot: l.from, itemId: 0, count: 0 }], true);
  if (!buyer || buyer.closed) {
    // 买家已离线：物品以邮件寄给买家（金币已在买家存档中扣除）
    sendByMail(buyerName, item, count, s.ch.name);
    return;
  }
  buyer.post('privatestore', 'deliver', Object.assign(item, { count }), cost, s.ch.name, buyerName);
}

function sendByMail(buyerName, item, count, sellerName) {
  const to = require('mail').findRecipient(buyerName);
  if (!to) { log.error('个人商店发货失败：找不到买家', buyerName, JSON.stringify(item)); return; }
  require('mail').writeItemMail(Number(to.id), sellerName, '个人商店', '背包已满或已离线，购买的物品转为邮件', 0, item, count);
}

/** 买家线程：放入背包并回 1:85（背包满时改为邮件）。 */
function deliver(s, item, cost, sellerName, buyerName) {
  const I = inv();
  s.data.pstoreEscrow = Math.max(0, (s.data.pstoreEscrow || 0) - cost);
  const rows = s.ch && (!buyerName || s.ch.name === buyerName) ? I.storeAll(s, [item]) : null;
  if (!rows || !rows.length) {
    sendByMail(buyerName || (s.ch ? s.ch.name : ''), item, item.count, sellerName);
    s.reply(85, writer().u8(0).u8(4));
    return;
  }
  const r = rows[0];
  s.reply(85, writer().u8(1).u32(I.gold(s)).u32(Math.max(0, Number(s.ch.winPoint || 0))).u32(Math.max(0, Number(s.account.cera || 0)))
    .u16(r.slot).u32(r.itemId).u32(I.wireCount(r)).u8(r.upgrade || 0).u16(r.durability || 0).u32(r.enchantCard || 0)
    .u8(r.amplifyType || 0).u16(r.amplifyValue || 0));
  I.sendChanged(s, rows, true);
}

/** 买家线程：退款并回 1:85 失败。 */
function refund(s, cost, error) {
  const I = inv();
  s.data.pstoreEscrow = Math.max(0, (s.data.pstoreEscrow || 0) - cost);
  if (s.ch) I.addGold(s, cost);
  s.reply(85, writer().u8(0).u8(error || 57));
  if (s.ch) I.sendDelta(s, [I.goldRow(s)]);
}

module.exports = { create, complete, close, browse, buy, sellTo, deliver, refund };
