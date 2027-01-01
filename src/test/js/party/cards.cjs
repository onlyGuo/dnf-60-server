'use strict';
const fs = require('node:fs'), A = require('node:assert/strict');
const src = require('node:path').resolve(__dirname, '../../../main/resources/scripts-ch12') + '/';
const inventory = src + 'lib/inventory.js';
const { world, writer, reader } = require('./fixture.cjs');
function make(n = 2, hole = false, host = 0) {
  const ctx = world();
  const { a, b, c, d, load, pvf, util, server, libs, handlers, party, send, register, invite, respond, drain } = ctx;
  let seq = 0;
  const timers = new Map();
  server.setTimeout = (fn, ms) => { timers.set(++seq, { fn, at: server.now + ms }); return seq };
  function tick(ms) {
    server.now += ms;
    for (const [id, { fn, at, s }] of [...timers]) if (at <= server.now) {
      timers.delete(id); if (!s?.closed) fn();
    }
    drain();
  }
  util.random = () => 0; pvf.text = () => '';
  pvf.items = { get: id => ({ isEquipment: () => id >= 2000, slotStart: id >= 2000 ? 9 : 41, slotEnd: id >= 2000 ? 40 : 72, durability: 43, space: 0 }) };
  pvf.dungeons.clearExp = () => ({ base: 80, rank: 20 }); pvf.monsters = { goldCardCost: () => 9000 };
  libs.inventory = load(inventory);
  libs.inventory.sendFull = s => s.inventories++;
  libs.drops.rollClearCardA12 = (lv, diff, paid, s) => { s.rolls++; return { itemId: (paid ? 2000 : 1000) + s.id, count: paid ? 1 : 2, durability: 43 } };
  libs.exp = { addExp: (s, n) => s.exp += n };
  libs.quests.clearDungeon = s => { s.quests++; return [] };
  libs.fatigue.apClear = s => s.ap++; libs.fatigue.apEvent = s => s.apBuy++;
  libs.shop.openSecret = s => s.secret++;
  libs.settlement = load(src + 'lib/settlement.js');
  libs.combat = load(src + 'lib/combat.js');
  for (const id of [49, 72, 73, 74]) {
    const file = src + 'channel/' + fs.readdirSync(src + 'channel').find(f => f.startsWith('1_' + id + '_'));
    handlers[id] = load(file, 'handle');
  }
  const team = [a, b, c, d].slice(0, n);
  for (const s of team) {
    const bag = new Map(), items = {
      list: () => [...bag.values()], where: k => items.list().filter(x => x.space === k),
      get: (x, y) => bag.get(x + ':' + y), has: (x, y) => bag.has(x + ':' + y), remove: (x, y) => bag.delete(x + ':' + y),
      put: ([space, slot], obj) => { const v = { space, slot, ...obj }; bag.set(space + ':' + slot, v); return v }
    };
    Object.assign(s.ch, { items, gold: 100000, dungeons: { has: () => true, get: () => s.record, put: (_, v) => s.record = v } });
    Object.assign(s, {
      rolls: 0, ap: 0, quests: 0, apBuy: 0, exp: 0, inventories: 0, secret: 0,
      setTimeout(fn, ms) { timers.set(++seq, { fn, at: server.now + ms, s }); return seq }, clearTimer(id) { timers.delete(id) }
    });
    register(s);
  }
  if (n > 1) {
    invite(a, b); send(a, 12, writer().u8(2).u8(4).u16(0)); A.equal(respond(b, a)[0], 1);
    for (const m of team.slice(2)) { invite(a, m); A.equal(respond(m, a)[0], 1) }
    if (hole) { A.equal(send(b, 13)[0], 1); team.splice(1, 1) }
    if (host) A.equal(send(a, 131, writer().u8(host))[0], 1);
  }
  const lead = [a, b, c, d][host];
  drain(); send(lead, 15); drain(); send(lead, 16, writer().u16(31).u8(0).u8(0)); drain();
  for (const s of team) { A.ok(s.data.inDungeon); s.events.length = 0 }
  const boss = () => libs.combat.checkRoomCleared(lead, { x: 2, y: 3, isBossRoom: true, aliveCount: () => 0 });
  const result = s => send(s, 49, writer().u8(95));
  const start = s => { send(s, 72); return send(s, 73) };
  const select = (s, type, idx) => send(s, 74, writer().u8(type).u8(idx));
  return { ...ctx, team, boss, tick, result, start, select, lead, timers };
}
function card(r) {
  const n = r.u8(); if (!n) return null;
  A.ok(n === 1 || n === 2); A.equal(r.u32(), 0); const bonus = r.u32();
  return { bonus, id: n === 2 ? r.u32() : 0, count: n === 2 ? r.u32() : 0 };
}
function check35(s, slots) {
  A.equal(s.by(0, 35).length, 1); A.equal(s.by(0, 34).length, 1);
  const r = reader(s.by(0, 35)[0]);
  A.equal(r.u32(), 80); A.equal(r.u32(), 20); r.seek(53);
  A.equal(r.u8(), 1); r.u16(); A.equal(r.u32(), 1000 + s.id); A.equal(r.u32(), 2); r.bytes(5);
  for (const m of slots) A.deepEqual(card(r), m ? { bonus: 1320, id: 1000 + m.id, count: 2 } : null);
  A.equal(r.u32(), 9000); for (let i = 0; i < 8; i++)A.equal(r.u8(), 0); A.equal(r.u32(), 5000); A.equal(r.u8(), 0); A.equal(r.remaining(), 0);
  A.deepEqual([s.exp, s.rolls, s.record.clearCount, s.quests, s.secret], [100, 2, 1, 1, 1]);
}
function state74(s) {
  const r = reader(s.by(1, 74).at(-1)); A.equal(r.u8(), 1);
  const free = [], paid = [], rewards = [];
  for (let i = 0; i < 4; i++) { free.push(r.u8()); paid.push(r.u8()); rewards.push(card(r)); A.equal(r.u8(), 0) }
  A.equal(r.remaining(), 0);
  return { free, paid, rewards };
}
for (const [n, hole, host] of [[2, false, 0], [3, false, 0], [4, false, 0], [3, true, 2], [4, true, 3]]) {
  const { a, b, c, d, team, lead, drain, boss, send, result, start, select, libs, tick, server } = make(n, hole, host);
  const slots = [a, b, c, d].map(s => team.includes(s) ? s : null);
  boss(); drain(); boss(); drain();
  const order = [...team.filter(m => m !== lead), lead];
  for (const s of order) {
    A.equal(s.by(0, 31).length, 1);
    result(s); result(s); libs.settlement.sendClear(s);
    A.equal(s.exp, 100); A.equal(s.rolls, 2); A.equal(s.ch.gold, 101320);
  }
  drain();
  const deadline = server.now + 3950;
  for (const s of team) {
    check35(s, slots); select(s, 1, 0); A.equal(s.apBuy, 0);
    A.deepEqual(start(s), [1, ...slots.flatMap(m => m ? [1, 0] : [255, 255])]); tick(50);
  }
  let i = 0; const free = [255, 255, 255, 255], paid = free.slice();
  for (const s of order) {
    const seat = slots.indexOf(s);
    A.deepEqual(send(s, 74, writer().u8(1)), [0, 19]);
    select(s, 1, 4); select(s, 0, 5); select(s, 2, 2); A.equal(s.apBuy, 0);
    if (i) { select(s, 0, 0); select(s, 1, 0); A.equal(s.apBuy, 0); A.equal(s.ch.gold, 101320) }
    select(s, 0, i); free[i] = seat; select(s, 1, i); paid[i] = seat; drain();
    select(s, 1, i); select(s, 1, (i + 1) % 4); select(s, 0, (i + 1) % 4); result(s); drain();
    A.equal(s.ch.gold, 101320 - 9000 + 1650); A.equal(s.apBuy, 1); A.equal(s.inventories, 1); A.equal(s.ch.items.list().length, 2);
    A.equal(s.ch.items.list().find(x => x.itemId >= 2000).itemId, 2000 + s.id);
    for (const other of team) {
      const state = state74(other); A.deepEqual(state.free, free); A.deepEqual(state.paid, paid);
      A.deepEqual(state.rewards[i], { bonus: 1650, id: 2000 + s.id, count: 1 });
    }
    i++;
  }
  tick(4000);
  A.equal(server.sharedGet(lead.data.dg.cardTableKey).deadline, deadline);
  for (const s of team) check35(s, slots);
  console.log('PASS', n, 'slots, gap=' + hole, 'leader=' + host, 'follower first, 35/73/74 full decode, collisions, duplicates, paid only after valid request');
}
function ready() {
  const c = make(); c.boss(); c.drain(); c.result(c.b); c.result(c.a); c.drain(); return c;
}
{
  const { a, b, start, send, server, tick, drain, select } = ready();
  start(a); tick(3700); send(a, 73); start(b);
  A.equal(server.sharedGet(a.data.dg.cardTableKey).deadline, server.now + 250);
  server.now += 250; select(a, 1, 0); drain(); tick(0);
  for (const s of [a, b]) {
    A.equal(s.apBuy, 0); A.equal(s.ch.gold, 101320);
    A.ok(s.data.dg.cards.closed); A.ok(s.data.dg.cards.freeIdx !== 255);
    send(s, 73); select(s, 1, 2); A.equal(s.apBuy, 0);
  }
  A.deepEqual([...state74(a).free].sort(), [0, 1, 255, 255]); A.deepEqual(state74(a), state74(b));
  console.log('PASS 3950ms absolute deadline, duplicate/late right, timeout auto-free per seat, no late paid debit');
}
{
  const { a, b, start, send, server, tick, drain, select } = ready(); start(a); start(b);
  for (let slot = 3; slot <= 40; slot++)if (!b.ch.items.has(0, slot)) b.ch.items.put([0, slot], { itemId: 2555, count: 1, grade: 4 });
  const old = b.ch.items.list().map(r => [r.slot, r.itemId, r.count]);
  select(b, 1, 0); select(b, 1, 0); drain();
  A.equal(b.apBuy, 0); A.equal(b.ch.gold, 101320); A.deepEqual(state74(b).paid, [255, 255, 255, 255]);
  A.deepEqual(b.ch.items.list().map(r => [r.slot, r.itemId, r.count]), old);
  b.ch.items.remove(0, 20); b.ch.gold = 8999; select(b, 1, 0); A.equal(b.ch.gold, 8999); A.equal(b.apBuy, 0);
  b.ch.gold = 9000; select(b, 1, 0); drain(); A.equal(b.ch.gold, 1650); A.equal(b.apBuy, 1); A.equal(state74(a).paid[0], 1);
  console.log('PASS full bag, retry, insufficient gold, exact cost, no dirty reservations');
}
{
  const { a, b, start, server, drain, select } = ready(); start(a); start(b);
  const cas = server.sharedCompareAndSet.bind(server);
  let race = true;
  server.sharedCompareAndSet = (key, prev, next) => {
    if (race && next?.paid?.[0] === 0) { race = false; select(b, 1, 0) }
    return cas(key, prev, next);
  };
  select(a, 1, 0); drain();
  A.equal(race, false); A.equal(a.ch.gold, 101320); A.equal(a.apBuy, 0); A.equal(a.ch.items.list().length, 1);
  A.equal(b.apBuy, 1); A.equal(state74(a).paid[0], 1);
  select(a, 1, 1); drain(); A.equal(a.apBuy, 1); A.equal(a.ch.gold, 93970); A.deepEqual(state74(b).paid, [1, 0, 255, 255]);
  console.log('PASS competing CAS between inventory mutation and commit: loser restored exactly, other index succeeds once');
}
{
  const { a, b, result, tick, boss, drain, server, start, select } = make();
  boss(); drain(); result(b); b.closed = true; result(a); drain(); tick(1000);
  check35(a, [a, b, null, null]); A.equal(b.ch.items.list().length, 1); A.equal(b.exp, 100); A.equal(b.apBuy, 0); A.equal(b.secret, 0);
  start(a); select(a, 0, 2); tick(4000); A.equal(a.ch.items.list().length, 1);
  tick(180000); A.equal(server.sharedGet(a.data.dg?.cardTableKey), null);
  console.log('PASS disconnect after 49 keeps pregrant, no second free, no paid on disconnect');
}
{
  const { a, b, result, tick, boss, drain, server, start, select } = make();
  boss(); drain(); result(a); b.closed = true; tick(900);
  check35(a, [a, null, null, null]); A.equal(b.ch.items.list().length, 0); A.equal(b.exp, 0);
  start(a); select(a, 0, 1); tick(4000);
  console.log('PASS disconnect before 49: no fabricated grant, bounded 900ms ready fallback for remaining player');
}
{
  const { a, b, result, tick, boss, drain, server, start, select, libs } = make(); boss();
  const run = b.data.dg, other = { ...run, partyRunKey: 'newer' }; b.data.dg = other; drain();
  A.equal(other.bossKilled, false); A.equal(b.by(0, 31).length, 0); result(b); A.equal(b.exp, 0);
  b.data.dg = run; libs.combat.markBossKilled(b, a.id, run.partyRunKey, run.partyId, b.ch.id, a.data.dg.cardTableKey);
  result(a); result(b); drain(); start(a); start(b); select(a, 0, 1);
  const count = b.by(1, 74).length;
  b.data.dg = other; drain(); tick(4000);
  A.equal(b.by(1, 74).length, count); A.equal(other.bossKilled, false); A.equal(other.cards, null);
  console.log('PASS old run post/timer on same dungeon ID does not mark boss or deliver cards');
}
{
  const { a, boss, drain, result, start, select } = make(1);
  boss(); drain(); result(a); start(a); select(a, 0, 3); select(a, 1, 2);
  A.equal(a.exp, 100); A.equal(a.rolls, 2); A.equal(a.by(0, 35).length, 1);
  console.log('PASS solo settlement');
}
{
  const { a, b, result, tick, boss, drain, server, start, send, select } = make();
  boss(); drain(); b.ch.fatigueUsed = 156; result(b); start(b); select(b, 1, 0);
  A.equal(b.apBuy, 0); A.equal(b.by(1, 73).length, 0); result(a); drain();
  A.deepEqual(b.by(1, 73), [[1, 1, 0, 0, 0, 255, 255, 255, 255]]);
  A.deepEqual(b.events.filter(x => [35, 73].includes(x[1])).map(x => x[1]), [35, 73]);
  select(b, 0, 2); drain(); A.equal(a.by(1, 74).length, 0); start(a);
  A.deepEqual(state74(a).free, [255, 255, 1, 255]); tick(900); A.equal(b.by(0, 35).length, 1);
  console.log('PASS early 72/73 await 35, stale paid ignored, late join sees current rev, exhausted seat=0');
}
{
  const { a, b, boss, drain, result, start, select, libs } = make();
  delete libs.fatigue.apEvent;
  delete libs.shop.openSecret;
  boss(); drain(); result(a); result(b); drain();
  for (const s of [a, b]) {
    A.equal(s.by(0, 35).length, 1);
    start(s);
  }
  select(b, 0, 1); select(b, 1, 1); drain();
  A.equal(b.ch.gold, 93970);
  A.equal(b.ch.items.list().length, 2);
  console.log('PASS ordinary party clear without optional AP/shop callbacks');
}
