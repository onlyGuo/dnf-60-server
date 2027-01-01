'use strict';
// Synthetic sessions exercise the actual patched scripts and inventory. No sockets or existing database.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const src = n => path.join(__dirname, '../../main/resources/scripts-ch12/lib', n + '.js');
const defs = new Map();
for (const [id, at] of [[100, '[sealing]'], [101, '[sealing trade]'], [102, '[trade]'], [103, '[free]'], [104, ''], [105, '[bound]'], [106, '[sealing]'], [107, '[trade]']])
  defs.set(id, {
    id, attachType: at, isEquipment: () => id !== 107, isQuestItem: id === 106, durability: 97,
    slotStart: id === 107 ? 73 : 9, slotEnd: id === 107 ? 104 : 40, stackLimit: 10, space: 0
  });
const pvf = { items: { get: id => defs.get(id) } };
const noop = () => { }, sessions = new Map(), shared = new Map(), mails = [], sales = [];
const server = { kvGet: (k, d) => d, unix: 100, byCharacter: () => null, session: id => sessions.get(id), sharedGet: (k, d) => shared.get(k) || d, sharedSet: (k, v) => shared.set(k, v), setInterval: noop };
const writer = () => { const w = { fields: [] }; for (const k of ['u8', 'u16', 'u32', 'lenStr', 'fixedStr', 'zero']) w[k] = n => { w.fields.push([k, n]); return w; }; return w; };
const db = {
  exec(sql, ...args) {
    const m = sql.match(/^INSERT INTO (mails|auctions) \(([^)]+)\) VALUES/i);
    if (m) {
      const keys = m[2].split(/,\s*/), a = m[1] === 'mails' ? mails : sales;
      assert.equal(args.length, keys.length); assert.equal(sql.split('?').length - 1, args.length);
      const row = { id: a.length + 1, claimed: 0, deleted: 0, state: 0, revision: 0, bidder_id: 0, highest_bid: 0 };
      keys.forEach((k, i) => row[k] = args[i]); a.push(row); return 1;
    }
    if (sql.startsWith('UPDATE mails SET claimed = 1')) { const m = mails[args[0] - 1]; if (m.claimed) return 0; m.claimed = 1; return 1; }
    if (sql.startsWith('UPDATE mails SET claimed = 0')) { mails[args[0] - 1].claimed = 0; return 1; }
    if (sql.startsWith('UPDATE auctions SET state')) { const a = sales[args[3] - 1]; if (a.state) return 0; a.state = args[0]; return 1; }
    if (sql.startsWith('UPDATE auctions SET bidder')) { const a = sales[args[3] - 1]; if (a.state || args[4] !== a.revision) return 0; a.bidder_id = args[0]; a.highest_bid = args[2]; a.revision++; return 1; }
    throw new Error(sql);
  },
  queryOne(sql, ...args) {
    if (sql.includes('FROM characters')) return { id: Number(args[0].slice(1)) };
    if (sql.includes('FROM mails')) return mails.find(m => m.id === args[0] && m.character_id === args[1]);
    if (sql.includes('COUNT(*)')) return { n: 0 };
    if (sql.includes('FROM auctions')) return sales.find(a => a.id === args[0]);
    throw new Error(sql);
  },
  query(sql, ...args) {
    if (sql.includes('FROM mails') && args.length === 1) return mails.filter(m => !m.deleted && m.character_id === args[0]);
    if (sql.includes('FROM mails')) return mails.filter(m => !m.claimed && !m.deleted && m.character_id === args[0] && args.slice(1).includes(m.sender_name));
    if (sql.includes('FROM auctions')) return sales.filter(a => !a.state && a.deadline <= args[0]);
    throw new Error(sql);
  }
};
const libs = { proto: { GRADE_SEEDS: [50, 250, 550, 850, 999], inDungeon: () => false, S2C: { UPDATE_ITEM_LIST: 14, ITEM_LIST: 13 }, actorId: id => id, readLenStr: () => 'stall', randomHex: () => 'token' }, town: { sendToArea: noop } };
for (const n of ['inventory', 'mail', 'social', 'auction', 'privatestore']) {
  const file = src(n);
  const ctx = { module: {}, require: k => libs[k], pvf, db, server, log: { info: noop, error: noop }, writer };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file }); libs[n] = ctx.module.exports;
}
const { social: S, mail: M, inventory: I, auction: A, privatestore: P } = libs;
let uid = 0;
function session() {
  const id = ++uid, map = new Map();
  const items = {
    list: () => [...map.values()], where: k => items.list().filter(r => r.space === k), has: (a, b) => map.has(a + ':' + b), get: (a, b) => map.get(a + ':' + b),
    put: ([space, slot], v) => { const row = { space, slot, ...v }; map.set(space + ':' + slot, row); return row; }, remove: (a, b) => map.delete(a + ':' + b)
  };
  const s = { id, ch: { id, name: 'p' + id, gold: 1000000, items }, data: {}, account: { cera: 0 }, flush: noop, notify: noop, reply: noop, post: (lib, fn, ...args) => libs[lib][fn](s, ...args) };
  sessions.set(id, s); return s;
}
const pristine = { itemId: 100, count: 1, seal: 1, upgrade: 9, durability: 0, grade: 0, amplifyType: 0, amplifyValue: 0, enchantCard: 0, expireAt: 0 };
const made = { ...pristine, durability: 7, grade: 3, amplifyType: 1, amplifyValue: 16, enchantCard: 3100 };
function put(s, it) { return s.ch.items.put([0, 9], it); }
function fill(s) { for (let i = 3; i <= 40; ++i)s.ch.items.put([0, i], { ...pristine, itemId: 103, seal: 0 }); }
function verify(row, it) { assert(row); for (const [k, v] of Object.entries(it)) assert.equal(row[k], v, 'field ' + k); }
const rowOf = s => s.ch.items.get(0, 9);
for (const itemId of [100, 101]) for (const seal of [0, 1]) {
  const it = { ...pristine, itemId, seal };
  assert.equal(S.tradable(it), !!seal);
  assert.equal(S.tradable(it, 'mailOrStall'), !!seal);
  assert(!S.tradable({ ...it, locked: 1 })); assert(!S.tradable({ ...it, expireAt: 100 }));
  assert.equal(S.tradable({ ...it, expireAt: 101 }), !!seal); assert(!S.tradable({ ...it, expireAt: 101 }, 'mailOrStall'));
}
for (const itemId of [102, 103, 104, 107]) assert(S.tradable({ itemId, seal: 0 }));
for (const itemId of [105, 106, 999]) assert(!S.tradable({ itemId, seal: 1 }));
console.log('PASS sealing/trade/free/empty/bound/quest, locks, expiry');
{
  const s = session(); const t = { ...made, expireAt: 12345 };
  assert.equal(S.deliverMail(s.id, S.MAIL_SENDERS.TRADE, 'return', t), 1);
  fill(s); assert.equal(S.claimSystemMails(s).claimed, 0); assert(!mails.at(-1).claimed);
  s.ch.items.remove(0, 9); assert.equal(S.claimSystemMails(s).claimed, 1);
  verify(rowOf(s), t); assert.equal(S.claimSystemMails(s).claimed, 0);
  const r = session(); S.deliverMail(r.id, S.MAIL_SENDERS.TRADE, 'old', { itemId: 100, count: 1, seal: 0, grade: 0 });
  assert.equal(S.claimSystemMails(r).claimed, 1); assert.equal(rowOf(r).seal, 0);
  const g = session(); M.sendGmMail(g.id, { itemId: 100, count: 1, grade: 2 }); assert(M.claim(g, mails.length).ok);
  assert.equal(rowOf(g).seal, 0); assert.equal(rowOf(g).grade, 2);
  console.log('PASS full bag retention, system mail actual attributes, legacy unsealed, GM unchanged');
}
for (const it of [made, { ...made, itemId: 101 }, { ...made, seal: 0 }, { ...made, locked: 1 }, { ...made, expireAt: 140 }, { ...made, extra: [1] }, { ...made, itemId: 106 }]) {
  const s = session(), b = session(), gold = s.ch.gold; put(s, it);
  const r = M.send(s, { recipient: b.ch.name, body: '', items: [{ slot: 9, space: 0, itemId: it.itemId, count: 1 }], gold: 0 });
  if (it.seal === 1 && !it.locked && !it.expireAt && !it.extra && it.itemId !== 106) { assert(r.ok); assert(!rowOf(s)); assert(M.claim(b, mails.length).ok); verify(rowOf(b), it); assert(!M.claim(b, mails.length).ok); }
  else { assert(!r.ok); assert.equal(gold, s.ch.gold); verify(rowOf(s), it); }
}
console.log('PASS direct mail transfers, replay rejection and exclusions');
for (const mod of [{ amplifyValue: 1 }, { amplifyType: 2 }, { expireAt: 200 }, { enchantCard: 300 }, { extra: [1] }, { seal: 0 }, { locked: 1 }]) {
  const s = session(); const it = { ...pristine, ...mod }; put(s, it); const before = s.ch.gold;
  assert.equal(A.register(s, 0, 9, it.itemId, 1, 100, 120), 149); assert.equal(s.ch.gold, before); verify(rowOf(s), it);
}
for (const mode of ['cancel', 'expired', 'sold', 'won']) {
  const s = session(), b = session(); put(s, pristine); assert.equal(A.register(s, 0, 9, 100, 1, 100, 120), 0); assert(!rowOf(s));
  const a = sales.at(-1); assert.equal(a.seal, 1);
  if (mode === 'cancel') assert.equal(A.cancel(s, a.id), 0);
  if (mode === 'sold') assert.equal(A.bid(b, 120, a.id), 0);
  if (mode === 'won') assert.equal(A.bid(b, 100, a.id), 0);
  if (mode === 'expired' || mode === 'won') assert.equal(A.settle(null, a.deadline + 1), 1);
  const target = mode === 'sold' || mode === 'won' ? b : s; S.claimSystemMails(target); verify(rowOf(target), pristine);
  assert.equal(S.claimSystemMails(target).claimed, 0); assert.equal(A.settle(null, a.deadline + 2), 0);
}
console.log('PASS auction cancel, expiry, buyout, bid settlement, pre-charge attribute checks');
for (const mode of ['ok', 'opened', 'changed', 'full', 'offline', 'locked', 'unsealed']) {
  const s = session(), b = session(); s.data.pstoreSetup = true; put(s, { ...made, seal: mode === 'unsealed' ? 0 : 1 });
  const args = [1, 0, 123, 0, 9, 1]; const next = () => args.shift();
  const result = P.complete(s, { u8: next, u16: next, u32: next });
  if (mode === 'unsealed') { assert.equal(result, 3); continue; }
  assert.equal(result, 0); b.data.pstoreBrowse = s.id;
  if (mode === 'opened') rowOf(s).seal = 0;
  if (mode === 'locked') rowOf(s).locked = 1;
  if (mode === 'changed') rowOf(s).upgrade++;
  if (mode === 'offline') b.closed = true;
  if (mode === 'full') { const old = b.post; b.post = (...a) => { fill(b); old(...a); }; }
  const gold = b.ch.gold; assert.equal(P.buy(b, 0, 1), 0);
  if (['opened', 'locked', 'changed'].includes(mode)) { assert(rowOf(s)); assert.equal(gold, b.ch.gold); continue; }
  assert(!rowOf(s)); assert.equal(gold - b.ch.gold, 123);
  if (mode === 'full' || mode === 'offline') { b.ch.items.remove(0, 9); assert(M.claim(b, mails.length).ok); }
  verify(rowOf(b), made);
}
console.log('PASS stall normal, full, offline, attribute swap, locked and opened at sale');
{
  for (const id of [100, 101]) assert.equal(I.initialSeal(id), 1);
  for (const id of [0, 102, 103, 104, 105, 106, 107, 999]) assert.equal(I.initialSeal(id), 0);
  const s = session();
  assert.equal(I.addItem(s, 100, 1, { seal: I.initialSeal(100) }).seal, 1);
  assert.equal(I.addItem(s, 100, 1).seal, 0);
  const bag = I.toClientRows(s);
  assert.equal(bag.find(r => r.slot === 9).seal, 1);
  assert.equal(bag.find(r => r.slot === 10).seal, 0);
  console.log('PASS only explicit new sealing equipment gets sealed, preserved in full list');
}
{
  const s = session(), msgs = [];
  server.kvGet = (k, d) => k === 'mail.autoClaimAuction' ? false : d;
  server.byCharacter = id => id === s.id ? { characterId: s.id, post: s.post } : null;
  s.notify = (id, w) => msgs.push([id, w.fields]);
  const before = s.ch.gold;
  S.deliverMail(s.id, S.MAIL_SENDERS.TRADE, 'trade', { gold: 5 });
  S.deliverMail(s.id, S.MAIL_SENDERS.AUCTION, 'sale', { gold: 123 });
  const sale = mails.at(-1);
  S.deliverMail(s.id, S.MAIL_SENDERS.AUCTION, 'return', pristine);
  const item = mails.at(-1);
  S.pokeMails(s.id);
  assert(msgs.some(([id]) => id === 99));
  S.onEnterGame(s);
  assert.equal(s.ch.gold, before + 5);
  assert(!sale.claimed && !item.claimed);
  M.openMailbox(s);
  assert(msgs.some(([id, fields]) => id === 97 && fields[0][1] === 2));
  assert(M.claim(s, sale.id).ok);
  assert(!M.claim(s, sale.id).ok);
  assert.equal(s.ch.gold, before + 128);
  fill(s);
  assert(!M.claim(s, item.id).ok);
  assert(!item.claimed);
  s.ch.items.remove(0, 9);
  assert(M.claim(s, item.id).ok);
  verify(rowOf(s), pristine);
  console.log('PASS manual auction mail, automatic trade, full bag, balance and retry');
}
