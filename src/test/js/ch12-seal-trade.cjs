// Synthetic players, inventory and transactional storage. No network, credentials or actual grants.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '../../main/resources/scripts-ch12/lib/trade.js'), 'utf8');
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
const shirt = { itemId: 10016, count: 1, seal: 1, upgrade: 7, grade: 3, durability: 0, amplifyType: 2, amplifyValue: 9, enchantCard: 5001, expireAt: 0 };
const blade = { ...shirt, itemId: 27313, grade: 2, upgrade: 3, durability: 45, enchantCard: 5050 };
const pick = x => Object.fromEntries(Object.keys(shirt).map(k => [k, x[k]]));
let groups = 0;
function test(name, fn) { fn(); console.log('PASS', ++groups, name) }
function world() {
  const q = [], mem = new Map(), p = new Map();
  const data = { rows: [], kv: {}, mail: [] }; let seq = 0, txn = 0;
  const db = {
    tx(fn) { assert.equal(txn, 0); let old = clone(data); txn++; try { return fn() } catch (e) { Object.assign(data, old); throw e } finally { txn-- } },
    insert(sql, trade_key, from_id, to_id, item_id, count, upgrade, grade, gold, created_at) {
      assert.equal(txn, 1); assert.match(sql, /INSERT INTO trade_escrow/); const id = ++seq;
      data.rows.push({ id, trade_key, from_id, to_id, item_id, count, upgrade, grade, gold, created_at, state: 0 }); return id;
    },
    exec(sql, ...a) {
      assert.equal(txn, 1); let n = 0; const [x, y, z] = a;
      if (sql.startsWith('INSERT INTO server_kv')) { if (db.failKV) throw Error('FAIL_KV'); assert.ok(!data.kv[x]); data.kv[x] = y; return 1; }
      if (sql.startsWith('DELETE FROM server_kv')) { delete data.kv[x]; return 1; }
      if (sql.startsWith('DELETE sk')) { for (const r of data.rows) if (r.trade_key === x && r.from_id === y && r.state === z) { delete data.kv['trade.meta.' + r.id]; n++ } return n }
      assert.match(sql, /^UPDATE trade_escrow/);
      for (const r of data.rows) if (!r.state && (a.length === 2 ? r.id === y : r.trade_key === y && r.from_id === z)) { r.state = x; n++ }
      return n;
    },
    query(sql, k, from, to) { assert.match(sql, /FROM trade_escrow WHERE state = 0/); return clone(data.rows.filter(r => !r.state && (sql.includes('created_at') ? r.created_at < k : r.trade_key === k && (!from || r.from_id === from && r.to_id === to)))) },
    queryOne(sql, k, who) {
      if (sql.includes('FROM characters')) return { t: 1 };
      if (sql.includes('FROM server_kv')) return data.kv[k] ? { v: data.kv[k] } : null;
      assert.match(sql, /FROM trade_escrow/); return data.rows.find(x => x.trade_key === k && x.from_id === who) ? { x: 1 } : null;
    }
  };
  let trade;
  const bridge = { unix: 100, now: 20000, sharedGet: (k, d) => mem.has(k) ? clone(mem.get(k)) : d, sharedSet: (k, v) => v === undefined ? mem.delete(k) : mem.set(k, clone(v)), session: sid => p.get(sid), post(sid, lib, fun, ...args) { if (!p.has(sid)) return false; q.push({ sid, fun, args: clone(args) }); return true; } };
  const social = { tradable: r => !r.locked && r.seal === 1, onlineByActor: actor => p.get(actor - 100), S2C: {}, C2S: {}, MAIL_SENDERS: { TRADE: 'trade' }, deliverMail(to, src, title, m) { assert.equal(txn, 1); if (db.failMail) throw Error('FAIL_MAIL'); data.mail.push({ to, ...clone(m) }); return 1; } };
  const inv = {
    isEquipment: () => true, wireCount: () => 1, rangeOf: () => [9, 40], gold: s => s.ch.gold, addGold(s, n) { s.ch.gold += n; return true }, sendFull() { },
    snapshot(s) { const old = clone([s.bag, s.ch.gold]); return { restore() { [s.bag, s.ch.gold] = old } } },
    storeItem(s, it) { if (s.full) return { rows: [], left: 1 }; const row = { ...it, slot: s.bag.length + 9 }; s.bag.push(row); return { rows: [row], left: 0 } }
  };
  const libs = { inventory: inv, social, auction: { averagePrice: () => 0 }, proto: { actorId: x => x } };
  const writer = () => ({ u8() { return this }, u16() { return this }, u32() { return this } });
  trade = Function('require', 'module', 'server', 'db', 'writer', 'log', 'pvf', code + '\nreturn module.exports;')(n => libs[n], {}, bridge, db, writer, { info() { }, warn() { }, error() { } }, { items: { get: () => true } });
  function player(id, item) {
    const s = { id, characterId: id + 100, characterName: 'p' + id, bag: [{ slot: 9, ...item }], ch: { id: id + 100, name: 'p' + id, gold: 1000, items: { get: (_, slot) => s.bag.find(r => r.slot === slot), where: () => s.bag, remove(_, slot) { s.bag = s.bag.filter(r => r.slot !== slot) } } }, flush() { assert.equal(txn, 0) }, post(...args) { return bridge.post(id, ...args) }, notify() { }, reply() { } }; p.set(id, s); return s;
  }
  const a = player(1, shirt), b = player(2, blade);
  function run(j = q.shift()) { assert.ok(j); return trade[j.fun](p.get(j.sid), ...j.args) }
  assert.equal(trade.invite(a, 102, 0), 0); assert.equal(trade.accept(b, 101, 0), 0); run();
  function offer(s) { return trade.offer(s, 0, 9, s.bag[0].itemId, 1, 4, 3) }
  function ready(sendA = true, sendB = true) { if (sendA) assert.equal(offer(a), 0); if (sendB) assert.equal(offer(b), 0); for (const s of [a, b]) assert.equal(trade.setState(s, 1), 0); assert.equal(trade.setState(a, 3), 0); assert.equal(trade.setState(b, 3), 0); }
  function clean() { assert.deepEqual(data.kv, {}); assert.ok(data.rows.every(x => x.state > 0)) }
  return { libs, data, q, p, run, offer, ready, trade, a, b, bridge, clean, db };
}
test('ordinary exchange + gold and same commit replay', () => {
  const w = world(), { a, b, trade, data } = w; assert.equal(trade.offer(a, 0, 0, 0, 123, 4, 0), 0); w.ready(); w.run(); assert.equal(Object.keys(data.kv).length, 2); w.run(); const j = w.q[0]; w.run(); w.run(j); assert.deepEqual(pick(b.bag[0]), shirt); assert.deepEqual(pick(a.bag[0]), blade); assert.deepEqual([a.ch.gold, b.ch.gold], [877, 1123]); assert.equal(data.mail.length, 0); w.clean();
});
test('unsealed refused; cancel intact', () => { const w = world(); w.a.bag[0].seal = 0; assert.equal(w.offer(w.a), 23); w.a.bag[0].seal = 1; assert.equal(w.offer(w.a), 0); w.trade.cancel(w.a); w.run(); assert.deepEqual(pick(w.a.bag[0]), shirt); w.clean() });
test('equipment switched after offer refused', () => { const w = world(); w.ready(); w.a.bag[0].enchantCard = 333; w.run(); assert.equal(w.data.rows.length, 0); assert.equal(w.a.bag[0].enchantCard, 333) });
test('second participant refuses, online rollback unchanged', () => { const w = world(); w.ready(); w.run(); w.b.bag[0].seal = 0; w.run(); w.run(); assert.deepEqual(pick(w.a.bag[0]), shirt); assert.equal(w.data.rows[0].state, 2); w.clean() });
test('full bag rollback delivered once via system mail', () => { const w = world(); w.ready(); w.run(); w.b.bag[0].seal = 0; w.run(); w.a.full = true; const j = w.q[0]; w.run(); w.run(j); assert.equal(w.data.mail.length, 1); assert.deepEqual(pick(w.data.mail[0]), shirt); w.clean() });
test('offline coordinator, second leg mailed exactly once', () => { const w = world(); w.ready(); w.run(); w.p.delete(1); w.run(); assert.equal(w.data.mail[0].to, 101); assert.deepEqual(pick(w.data.mail[0]), blade); assert.deepEqual(pick(w.b.bag[0]), shirt); w.clean() });
test('early disconnect, recovery with failed mail retry', () => { const w = world(); w.ready(); w.run(); w.bridge.unix += 320; w.db.failMail = true; assert.throws(() => w.trade.recoverEscrow(), /FAIL_MAIL/); assert.equal(w.data.rows[0].state, 0); assert.equal(Object.keys(w.data.kv).length, 1); w.db.failMail = false; assert.equal(w.trade.recoverEscrow(), 1); assert.equal(w.trade.recoverEscrow(), 0); assert.equal(w.data.mail[0].to, 101); assert.deepEqual(pick(w.data.mail[0]), shirt); w.clean() });
test('recovery sends second leg gift even with empty original side', () => { const w = world(); w.ready(false, true); w.run(); w.run(); w.bridge.unix += 320; assert.equal(w.trade.recoverEscrow(), 1); assert.equal(w.data.mail[0].to, 101); assert.deepEqual(pick(w.data.mail[0]), blade); w.clean() });
test('metadata registration failure leaves inventory untouched', () => { const w = world(); w.ready(); w.db.failKV = true; assert.throws(() => w.run(), /FAIL_KV/); assert.deepEqual(pick(w.a.bag[0]), shirt); assert.equal(w.data.rows.length, 0); w.clean() });
test('legacy escrow never guesses seal', () => { const w = world(); w.data.rows.push({ id: 500, trade_key: 'old', from_id: 101, to_id: 102, item_id: 10016, count: 1, upgrade: 3, grade: 2, gold: 0, created_at: 1, state: 0 }); w.bridge.unix = 999; assert.equal(w.trade.recoverEscrow(), 1); assert.equal(w.data.mail[0].seal, undefined); w.clean() });
test('writing second leg failed: first still held, no double delivery', () => { const w = world(); w.ready(); w.run(); w.db.failKV = true; assert.throws(() => w.run(), /FAIL_KV/); assert.deepEqual(pick(w.b.bag[0]), blade); assert.equal(w.data.rows[0].state, 0); w.bridge.unix = 999; assert.equal(w.trade.recoverEscrow(), 1); assert.deepEqual(pick(w.data.mail[0]), shirt); w.clean() });
test('delayed completion cannot target replacement character', () => { const w = world(); w.ready(); w.run(); w.run(); w.a.ch.id = 777; const j = w.q[0]; w.run(); w.run(j); assert.equal(w.data.mail.length, 1); assert.equal(w.data.mail[0].to, 101); assert.deepEqual(pick(w.data.mail[0]), blade); w.clean() });
function combo() {
  const w = world(), { libs, db } = w;
  const pvf = { items: { get: id => ({ id, attachType: '[sealing]', slotStart: 9, slotEnd: 40, isEquipment: () => true, rarity: 2 }) } };
  const load = name => Function('require', 'module', 'server', 'db', 'pvf', fs.readFileSync(path.join(__dirname, '../../main/resources/scripts-ch12/lib/' + name + '.js'), 'utf8') + '\nreturn module.exports;')(key => libs[key], {}, w.bridge, db, pvf);
  libs.proto.GRADE_SEEDS = [1, 2, 3, 4, 5];
  const raw = db.exec;
  db.exec = (sql, ...args) => {
    if (!sql.startsWith('INSERT INTO mails')) return raw(sql, ...args);
    const cols = sql.split('(')[1].split(')')[0].split(',').map(c => c.trim()); assert.equal(cols.length, args.length);
    w.data.mail.push(Object.fromEntries(cols.map((k, i) => [k, args[i]]))); return 1;
  };
  const { onlineByActor } = libs.social;
  libs.inventory = load('inventory'); libs.inventory.sendFull = () => { };
  libs.mail = load('mail'); libs.social = load('social'); libs.social.onlineByActor = onlineByActor;
  for (const s of [w.a, w.b]) {
    s.bag[0].space = 0;
    const i = s.ch.items;
    i.has = (space, slot) => !!i.get(space, slot); i.list = () => s.bag.slice();
    i.put = ([space, slot], vals) => { i.remove(space, slot); const row = { ...vals, space, slot }; s.bag.push(row); return row };
  }
  return w;
}
test('patched inventory, social, mail delivery and claim integration', () => {
  const w = combo(); w.ready(); w.run(); w.p.delete(1); w.run(); w.clean();
  assert.deepEqual(pick(w.b.bag[0]), shirt);
  const [mail] = w.data.mail; assert.equal(mail.item_seal, 1); assert.equal(mail.character_id, 101);
  const delivered = w.libs.mail.applyAttachment(w.a, mail);
  assert.equal(delivered.rows.length, 1); assert.deepEqual(pick(w.a.bag[0]), blade);
});
test('reply after cancellation cannot re-issue reversed transfer', () => {
  const w = combo(); w.ready(); w.run(); w.run(); const last = w.q[0]; w.run(); w.run(last);
  assert.deepEqual(pick(w.a.bag[0]), blade); assert.deepEqual(pick(w.b.bag[0]), shirt);
  assert.equal(w.data.mail.length, 0); w.clean();
});
test('extra bytes cannot enter escrow at offer or after offer', () => {
  const w = combo(); w.a.bag[0].extra = [100, 200]; assert.equal(w.offer(w.a), 23); w.a.bag[0].extra = [];
  w.ready(); w.a.bag[0].extra = [21]; w.run(); assert.equal(w.a.bag.length, 1); assert.deepEqual(w.a.bag[0].extra, [21]); w.clean();
});
