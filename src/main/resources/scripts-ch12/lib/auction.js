// @kind library
// @name auction
// @title 拍卖行
// @category 公共库
// @desc A12 handlers/auction.cpp、auction_store/settlement 的脚本实现：均价 192、上架 193（押金 10000、72 小时、最多 10 件）、取消 194、竞拍 195（加价 ≥5%，一口价立即成交）、按物品搜索 196、条件搜索 197（回 1:196）、我的上架 198、我的竞拍 199；到期结算 settle（成交：买家收物品、卖家收 成交价-5%+押金；流拍：退物品与押金；取消：退物品，押金不退），全部经 mails 表（sender 拍卖行），在线时立即领取。数据表 auctions（V4）。

'use strict';

const DEPOSIT = 10000;
const DURATION = 259200;
const MAX_LISTINGS = 10;
const MAX_PRICE = 300000000;
const FEE_PERCENT = 5;
const STATE = Object.freeze({ OPEN: 0, SOLD: 1, UNSOLD: 2, CANCELLED: 3 });

function S() { return require('social'); }
function C() { return S().C2S; }
function inv() { return require('inventory'); }

/**
 * 成交均价（A12 AuctionAverage）：近 30 天成交的单价平均，没有记录为 0。
 * @param {number} itemId
 * @param {number} upgrade
 * @returns {number}
 */
function averagePrice(itemId, upgrade) {
  const r = db.queryOne('SELECT AVG(final_price / count) AS a FROM auctions WHERE item_id = ? AND upgrade = ? AND state = 1 AND settled_at > ?',
    itemId, upgrade || 0, server.unix - 30 * 86400);
  return r && r.a != null ? Math.floor(Number(r.a)) >>> 0 : 0;
}

/** 物品块（A12 WriteAuctionItem）：u8 封印 + u32 物品 + u8 强化 + u32 数量/品级 + u16 耐久 + 21 字节保留字段。物品块总计 33 字节。 */
function writeItem(w, a) {
  w.u8(Number(a.seal) ? 1 : 0).u32(Number(a.item_id)).u8(Number(a.upgrade))
    .u32(inv().wireCount({ itemId: Number(a.item_id), count: Number(a.count), grade: Number(a.grade) }))
    .u16(Number(a.durability)).zero(21);
}

function hoursLeft(a) {
  const sec = Math.max(0, Number(a.deadline) - server.unix);
  return Math.min(255, Math.floor((sec + 3599) / 3600));
}

/**
 * 列表回包（A12 BuildAuctionRows）。
 * 搜索：{1, u8 业务, u32 总数, u16 数, 行…}，行 = u64 id + u32 当前价 + u32 一口价 + u32 0xFFFFFFFF + 21 字节卖家名 + u8 剩余小时 + 物品块 + u32 0。
 * 我的上架：{1, u8 业务, u8 数, 行…}，行 = u64 + u32 + u32 + 13 字节名 + u8 小时 + 物品块。
 * 我的竞拍：{1, u8 业务, u16 数, 行…}，行 = u64 + u32 + u32 + 13 字节名 + u32 最高价 + u32 0 + u8 小时 + 物品块。
 */
function rowsBody(kind, rows, total) {
  // ch12 正常拍卖类型 0。结果行定长，含行数的包头也要携带类型。
  const width = { search: 79, mine: 63, bids: 71 }[kind];
  if (!width || rows.length > (kind === 'search' ? 60 : 255)) throw Error('auction rows');
  const w = writer().u8(1).u8(0);
  if (kind === 'mine') w.u8(rows.length);
  else { if (kind === 'search') w.u32(total); w.u16(rows.length); }
  for (const a of rows) {
    const price = Number(a.highest_bid) || Number(a.bid);
    w.u32(Number(a.id)).u32(0).u32(price).u32(Number(a.buyout));
    if (kind === 'search') w.u32(0xFFFFFFFF);
    w.fixedStr(String(a.seller_name), kind === 'search' ? 21 : 13);
    if (kind === 'bids') w.u32(Number(a.highest_bid)).u32(0);
    w.u8(hoursLeft(a));
    writeItem(w, a);
    if (kind === 'search') w.u32(0);
  }
  const head = kind === 'search' ? 8 : kind === 'mine' ? 3 : 4;
  if (w.length() !== head + width * rows.length) throw Error('auction layout');
  return w;
}

const COLS = 'id, seller_id, seller_name, item_id, count, upgrade, durability, grade, seal, bid, buyout, bidder_id, highest_bid, revision, deadline, deposit, fee_percent';

/**
 * 上架（193，A12）：请求 u8 空间 + u8 槽 + u32 物品 + u32 数量 + u32 起拍价 + u32 一口价。
 * 错误：150 价格非法、146 物品不符、144 数量不足、149 不可交易/上架已满 10、145 押金不足。
 * 成功：先写 auctions 再从背包扣物品与押金并立即落库；回 {1,0} + 0:14（物品格 + 金币）。
 * @returns {number}
 */
function register(s, space, slot, itemId, count, bid, buyout) {
  const id = C().AUCTION_REGIST_ITEM;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e).u8(0)); return e; };
  if (!itemId || !(count > 0) || count > 0x7FFFFFFF || !(bid > 0) || !(buyout > 0) || bid >= MAX_PRICE || buyout >= MAX_PRICE || bid > buyout) return fail(150);
  const row = space === 0 ? s.ch.items.get(0, slot) : null;
  if (!row || row.itemId !== itemId || slot < 3) return fail(146);
  if (row.count < count) return fail(144);
  if (!S().tradable(row)) return fail(149);
  // auctions 没有增幅、附魔、有效期和插槽列。扣物品及押金前拒绝无法无损退回的装备。
  if (inv().isEquipment(itemId) && (count !== 1 || row.amplifyType || row.amplifyValue ||
    row.enchantCard || row.expireAt || (row.extra && row.extra.length))) return fail(149);
  const open = db.queryOne('SELECT COUNT(*) AS n FROM auctions WHERE seller_id = ? AND state = 0', s.ch.id);
  if (open && Number(open.n) >= MAX_LISTINGS) return fail(149);
  if (inv().gold(s) < DEPOSIT) return fail(145);
  const token = require('proto').randomHex(16);
  const now = server.unix;
  db.exec('INSERT INTO auctions (token, seller_id, seller_name, item_id, count, upgrade, durability, grade, seal, bid, buyout, fee_percent, deposit, created_at, deadline) '
    + 'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', token, s.ch.id, s.ch.name, itemId, count, row.upgrade || 0, row.durability || 0, row.grade || 0, row.seal || 0,
  bid, buyout, FEE_PERCENT, DEPOSIT, now, now + DURATION);
  let changed;
  if (row.count <= count) { s.ch.items.remove(0, slot); changed = { slot, itemId: 0, count: 0 }; }
  else { row.count = row.count - count; changed = row; }
  inv().addGold(s, -DEPOSIT);
  s.flush();
  s.reply(id, writer().u8(1).u8(0));
  inv().sendDelta(s, [changed, { slot: 0, itemId: 0 }]);
  ensureTimer();
  log.info('拍卖上架', itemId, '×', count, '起拍', bid, '一口价', buyout);
  return 0;
}

/**
 * 取消（194）：请求 u64 拍卖 id；只能取消自己的、未到期的。物品与最高出价分别退回（押金不退，A12）。成功回 {1,0}。错误 151。
 * @returns {number}
 */
function cancel(s, auctionId) {
  const id = C().AUCTION_REGIST_CANCEL;
  const a = db.queryOne('SELECT ' + COLS + ' FROM auctions WHERE id = ? AND seller_id = ? AND state = 0 AND deadline > ?', auctionId, s.ch.id, server.unix);
  if (!a || !close(a, STATE.CANCELLED)) { s.reply(id, writer().u8(0).u8(151).u8(0)); return 151; }
  s.reply(id, writer().u8(1).u8(0));
  S().claimMailsNow(s);
  return 0;
}

/**
 * 竞拍（195）：请求 u32 出价 + u64 拍卖 id。错误：145 金币不足、154 已结束/被抢先、153 自己的拍卖、155 出价不合规
 * （低于起拍价、高于一口价、未超过当前价、非一口价时低于当前价×1.05）。
 * 先在自己存档扣金币，再按 revision 乐观锁更新；失败退回金币。原最高出价者的钱走系统邮件退回；出价 = 一口价时立即成交。
 * 成功回 {1,0} + 0:14 金币。
 * @returns {number}
 */
function bid(s, amount, auctionId) {
  const id = C().AUCTION_BIDDING;
  const fail = (e) => { s.reply(id, writer().u8(0).u8(e).u8(0)); return e; };
  if (!(amount > 0) || amount >= MAX_PRICE) return fail(150);
  if (inv().gold(s) < amount) return fail(145);
  const a = db.queryOne('SELECT ' + COLS + ' FROM auctions WHERE id = ? AND state = 0 AND deadline > ?', auctionId, server.unix);
  if (!a || !S().tradable({ itemId: Number(a.item_id), seal: Number(a.seal || 0) })) return fail(154);
  if (Number(a.seller_id) === s.ch.id) return fail(153);
  const start = Number(a.bid), buyout = Number(a.buyout), prev = Number(a.highest_bid), bidder = Number(a.bidder_id);
  const minimum = bidder ? Math.floor(prev * 1.05) : start;
  if (amount > buyout || amount < start || (bidder && amount <= prev) || (amount !== buyout && amount < minimum)) return fail(155);
  inv().addGold(s, -amount);
  const n = db.exec('UPDATE auctions SET bidder_id = ?, bidder_name = ?, highest_bid = ?, revision = revision + 1 WHERE id = ? AND state = 0 AND revision = ? AND deadline > ?',
    s.ch.id, s.ch.name, amount, auctionId, Number(a.revision), server.unix);
  if (n !== 1) { inv().addGold(s, amount); return fail(154); }
  s.flush();
  if (bidder) {
    S().deliverMail(bidder, S().MAIL_SENDERS.AUCTION, '竞拍款退回', { gold: prev, body: '您的出价已被更高出价替代，退还 ' + prev + ' 金币。' });
    S().pokeMails(bidder);
  }
  s.reply(id, writer().u8(1).u8(0));
  inv().sendDelta(s, [{ slot: 0, itemId: 0 }]);
  if (amount === buyout) {
    const cur = db.queryOne('SELECT ' + COLS + ' FROM auctions WHERE id = ?', auctionId);
    if (cur) close(cur, STATE.SOLD);
  }
  log.info('拍卖出价', auctionId, amount);
  return 0;
}

/**
 * 结束一条拍卖并发系统邮件（A12 CloseAuctionLocked）。先用 state = 0 条件更新抢占，保证只结算一次。
 * @param {Object} a auctions 行
 * @param {number} reason STATE.SOLD / UNSOLD / CANCELLED（有出价且非取消时按成交处理）
 * @returns {boolean}
 */
function close(a, reason) {
  const bidder = Number(a.bidder_id), price = Number(a.highest_bid);
  const cancelled = reason === STATE.CANCELLED;
  const state = cancelled ? STATE.CANCELLED : bidder ? STATE.SOLD : STATE.UNSOLD;
  if (db.exec('UPDATE auctions SET state = ?, final_price = ?, settled_at = ? WHERE id = ? AND state = 0', state, state === STATE.SOLD ? price : 0, server.unix, a.id) !== 1) return false;
  const M = S().MAIL_SENDERS.AUCTION;
  const item = {
    itemId: Number(a.item_id), count: Number(a.count), upgrade: Number(a.upgrade), grade: Number(a.grade),
    durability: Number(a.durability), seal: Number(a.seal || 0)
  };
  const seller = Number(a.seller_id), deposit = Number(a.deposit);
  if (state === STATE.SOLD) {
    const fee = Math.floor(price * Number(a.fee_percent) / 100);
    S().deliverMail(bidder, M, '竞拍成功', Object.assign({ body: '成交价 ' + price + ' 金币。' }, item));
    S().deliverMail(seller, M, '拍卖成交', { gold: price - fee + deposit, body: '成交价 ' + price + '，手续费 ' + fee + '，退还押金 ' + deposit + '。' });
    S().pokeMails(bidder);
  } else {
    S().deliverMail(seller, M, cancelled ? '拍卖取消，物品退回' : '拍卖未成交，物品退回', Object.assign({ body: '' }, item));
    if (!cancelled && deposit > 0) S().deliverMail(seller, M, '拍卖押金退回', { gold: deposit, body: '退还押金 ' + deposit + '。' });
    if (bidder && price > 0) {
      S().deliverMail(bidder, M, '竞拍款退回', { gold: price, body: '拍卖已取消，退还 ' + price + ' 金币。' });
      S().pokeMails(bidder);
    }
  }
  S().pokeMails(seller);
  log.info('拍卖结束', a.id, ['拍卖中', '成交', '流拍', '取消'][state], '价格', price);
  return true;
}

/**
 * 到期结算（A12 ExpireAuctions）。可由 server.minute 调用 `require('auction').settle(null)`，或由本库 ensureTimer 启动的全局定时器每分钟调用。
 * @param {Session|null} s 不使用
 * @param {number} [now] 结算时间（测试用，缺省当前时间）
 * @returns {number} 结算条数
 */
function settle(s, now) {
  const t = now || server.unix;
  const due = db.query('SELECT ' + COLS + ' FROM auctions WHERE state = 0 AND deadline <= ? ORDER BY deadline, id LIMIT 100', t);
  let n = 0;
  for (const a of due) if (close(a, STATE.UNSOLD)) n++;
  return n;
}

/** 启动每分钟结算的全局定时器（每个服务端进程只启动一次；在当前业务线程运行）。 */
function ensureTimer() {
  if (server.sharedGet('auction.timer', null)) return;
  server.sharedSet('auction.timer', { at: server.unix });
  server.setInterval(() => {
    try { settle(null); } catch (e) { log.error('拍卖结算出错', e); }
  }, 60000);
}

/**
 * 搜索（196 按物品编号 / 197 按条件），回 1:196。
 * 196：u32 偏移 + u8 最低强化 + u8 最高强化 + u8 编号数(1..20) + u16 分类 + N×u32 物品。
 * 197：u32 偏移 + u16 分类 + u8 稀有度(6 = 不限) + u8 最低强化 + u8 最高强化 + u8 最低等级 + u8 最高等级。
 * 先按 A12 类别与原有条件过滤，再统计和分页。只改变查询，不触及拍卖结算。
 */
let auctionIndex;
function readCategories() {
  if (auctionIndex) return auctionIndex;
  const all = String(pvf.text('etc/iteminfo.dat') || '');
  // ch12 的末字段是拍卖分类号。名字可能包含空格、空字符串或换行。
  // 兼容参考表的 13 列和天界玫瑰的 14 列结构。只在完整读完后启用索引。
  const rows = all.replace(/^\uFEFF/, '').replace(/\x60[^\x60]*\x60/g, 'Q').split(/\r?\n/);
  const map = new Map();
  for (const line of rows) {
    const a = line.trim();
    if (!a || a.startsWith('//')) continue;
    if (!/^\d+(?:[ \t]+-?\d+){9,10}[ \t]+Q[ \t]+Q[ \t]+\d+$/.test(a)) throw Error('A12 拍卖目录行格式不符');
    const parts = a.split(/[ \t]+/);
    const id = Number(parts[0]), cat = Number(parts[parts.length-1]);
    if (!id || id>4294967295 || cat>65535 || (map.has(id) && map.get(id)!==cat)) throw Error('A12 拍卖目录编号冲突');
    map.set(id,cat);
  }
  if (!map.size) throw Error('A12 拍卖目录为空');
  auctionIndex = map;
  return map;
}

// A12 上级菜单区间使用开区间。当前资源表的五位叶类按原值匹配。
const auctionEnd = new Map([[0,56],[51,55],[61,108],[111,116],[121,130],[1000,1006],[10000,10001]]);
for (const k of [1,11,21,31,41,62,71,81,91,101,131]) auctionEnd.set(k,k+6);
for (const k of [140,250,350,450,550,750]) {
  auctionEnd.set(k,k+98);
  for (const d of [1,16,31,46,61,76,87]) auctionEnd.set(k+d,k+d+10);
}
function categoryMatch(want, actual) {
  if (actual == null) return false;
  const end = auctionEnd.get(want);
  return end == null ? want === actual : want < actual && actual < end;
}
function search(s, q) {
  const byId = !!(q.items && q.items.length);
  const code = q.category;
  // A12 的普通物品搜索也会用 0x84de 表示不限分类。
  const all = code == null || code === 65535 || code === 0x84de || code === 10002 || (byId && code === 0);
  let index;
  if (!all) {
    try { index = readCategories(); }
    catch (err) {
      log.warn('A12 拍卖目录不可读，本次分类查询取消');
      s.reply(C().AUCTION_SEARCH_BY_ITEM_KEY,writer().u8(0).u8(151).u8(0));
      return 0;
    }
  }
  let sql = 'SELECT ' + COLS + ' FROM auctions WHERE state = 0 AND deadline > ? AND upgrade BETWEEN ? AND ?';
  const args = [server.unix, q.minUp || 0, q.maxUp == null ? 31 : q.maxUp];
  if (byId) {
    sql += ' AND item_id IN (' + q.items.map(() => '?').join(',') + ')';
    for (const id of q.items) args.push(id);
  }
  const page = [], offset = q.offset || 0;
  let cursor = 0, total = 0;
  const pass = new Map();
  function match(id) {
    if (!all && !categoryMatch(code, index.get(id))) return false;
    if (byId) return true;
    const d = pvf.items.get(id);
    if (!d || (q.rarity != null && q.rarity !== 6 && d.rarity !== q.rarity)) return false;
    if ((q.minLevel || q.maxLevel) && (d.minLevel < (q.minLevel || 0) || d.minLevel > (q.maxLevel || 255))) return false;
    return true;
  }
  // 每批只读 512 条；取首批时固定最高序号，防止新挂单使翻页扫描无界。
  const bound = db.queryOne('SELECT MAX(id) AS top_id FROM auctions WHERE state = 0 AND deadline > ?', args[0]);
  const top = bound && Number(bound.top_id);
  while (cursor < top) {
    const batch = db.query(sql+' AND id > ? AND id <= ? ORDER BY id LIMIT 512', ...args, cursor, top);
    for (const row of batch) {
      const id = Number(row.item_id);
      if (!pass.has(id)) pass.set(id, match(id));
      if (!pass.get(id)) continue;
      if (total >= offset && page.length < 60) page.push(row);
      total++;
    }
    if (batch.length < 512) break;
    const last = Number(batch[batch.length-1].id);
    if (!(last > cursor)) throw Error('拍卖分页位置异常');
    cursor = last;
  }
  s.reply(C().AUCTION_SEARCH_BY_ITEM_KEY, rowsBody('search',page,total));
  return total;
}

/** 我的上架（198）。 */
function mine(s) {
  S().claimMailsNow(s);
  const rows = db.query('SELECT ' + COLS + ' FROM auctions WHERE seller_id = ? AND state = 0 ORDER BY id LIMIT 255', s.ch.id);
  s.reply(C().AUCTION_MY_REGISTED_ITEM_INFO, rowsBody('mine', rows, rows.length));
  return rows.length;
}

/** 我的竞拍（199）：我是当前最高出价者的拍卖。 */
function myBids(s) {
  S().claimMailsNow(s);
  const rows = db.query('SELECT ' + COLS + ' FROM auctions WHERE bidder_id = ? AND state = 0 ORDER BY id LIMIT 255', s.ch.id);
  s.reply(C().AUCTION_MY_BIDDING_INFO, rowsBody('bids', rows, rows.length));
  return rows.length;
}

/** 均价（192）：请求 u32 物品 + u8 强化；回 {1,0, u32 均价}。 */
function askAverage(s, itemId, upgrade) {
  s.reply(C().AUCTION_ASK_AVERAGE_PRICE, writer().u8(1).u8(0).u32(averagePrice(itemId, upgrade)));
  return 0;
}

module.exports = {
  STATE, DEPOSIT, DURATION, FEE_PERCENT, averagePrice, register, cancel, bid, close, settle, ensureTimer, search, mine, myBids, askAverage, rowsBody,
};
