'use strict';
const { world, writer, reader } = require('./fixture.cjs'), assert = require('node:assert/strict');
{
  const { a, b, c, server, libs, invite, respond, register, send, drain, party } = world();
  assert.equal(server.session(a.id).ch, undefined);
  assert.equal(libs.proto.a12Decrypt(reader(Buffer.alloc(16), 10)).id(), 0);
  assert.deepEqual(invite(a, b), [1]); assert.equal(b.by(0, 7)[0].length, 11);
  assert.deepEqual(invite(a, b), [0, 18, 0]); assert.deepEqual(respond(b, a, 131), [0, 0, 0]); assert.deepEqual(a.by(1, 11).at(-1), [0, 131, 0]);
  for (const p of [a, b, c]) register(p);
  assert.deepEqual(invite(a, b), [1]); assert.equal(respond(b, a)[0], 1); drain();
  assert.equal(a.by(0, 9).at(-1).length, 29);
  assert.deepEqual(invite(a, c), [1]); assert.equal(respond(c, a)[0], 1); drain();
  assert.equal(c.by(0, 9).at(-1)[4], 0);
  for (const p of [a, b, c]) { assert.equal(party.memberCount(party.of(p)), 3); assert.equal(p.by(0, 11).at(-1).length, 67) }
  assert.deepEqual(send(b, 14, writer().u8(2)), [0, 8]);
  assert.deepEqual(send(a, 131, writer().u8(1)), [1]);
  assert.deepEqual(send(b, 14, writer().u8(2)), [1]); assert.equal(party.of(c), null);
  assert.deepEqual(send(b, 13), [1]); assert.ok(party.isLeader(party.of(a), a));
  console.log('PASS decline, invite, sequential 3-person, registered 0:11, leader transfer, kick, leave');
}
for (const precreated of [true, false]) for (const race of ['sequential', 'seat', 'creation']) {
  const { a, b, c, d, e, party, server, send, invite, respond } = world();
  if (precreated) send(a, 12, writer().u8(1).u8(4).u16(0));
  invite(a, b); invite(a, c);
  const original = server.sharedCompareAndSet;
  let overlap = false;
  server.sharedCompareAndSet = function(k, prev, next) {
    const when = race === 'seat' ? next?.members?.[1] : race === 'creation' && !precreated && next?.members?.[0];
    if (!overlap && k === 'party.p.1' && when) {
      overlap = true;
      assert.equal(respond(c, a)[0], 1);
    }
    return original.call(server, k, prev, next);
  };
  assert.equal(respond(b, a)[0], 1);
  if (!overlap) assert.equal(respond(c, a)[0], 1);
  for (const m of [a, b, c]) assert.equal(party.memberCount(party.of(m)), 3);
  assert.equal(respond(b, a)[1], 19);
  invite(a, d); invite(a, e); assert.equal(respond(d, a)[0], 1); assert.deepEqual(respond(e, a), [0, 4, 0]);
  assert.equal(party.of(e), null); assert.equal(server.sharedGet('party.of.' + e.ch.id), null);
  assert.equal(party.memberCount(party.of(a)), 4);
}
console.log('PASS cross-lane creation and seat CAS, late acceptance, full party, retry prevention');
{
  const { a, b, c, invite, respond, server, send, party } = world();
  const n = writer().u8(0).u32(4).bytes(Buffer.from('ABCD')).u8(4).u16(0);
  assert.deepEqual(send(a, 12, n), [1]); assert.equal(server.sharedGet('party.p.1').name, 'ABCD');
  assert.equal(Buffer.from(a.by(0, 9)[0]).subarray(10, 14).toString(), 'ABCD');
  invite(b, a); assert.equal(respond(a, b)[0], 1); assert.ok(party.isLeader(party.of(b), a));
  invite(a, c); server.now += 30000; assert.equal(respond(c, a)[1], 19);
  console.log('PASS custom name, application to existing party, expiration');
}
{
  const { a, b, invite, respond, drain, send, libs } = world();
  invite(a, b); respond(b, a); drain(); send(b, 15);
  assert.ok(!b.data.inSelect); assert.ok(libs.town.presenceOf(b.id)); assert.equal(b.by(0, 27).length, 0);
  assert.deepEqual(send(b, 13), [1]);
  console.log('PASS nonleader start keeps town state, can leave');
}
function team() {
  const w = world(), { a, b, c, invite, respond, drain, send } = w;
  invite(a, b); respond(b, a); invite(a, c); respond(c, a); drain(); send(a, 15); drain();
  for (const p of [a, b, c]) assert.equal(p.data.inSelect, true);
  return w;
}
for (const why of ['leader-cancel', 'member-cancel', 'disconnect']) {
  const { a, b, c, party, drain, libs } = team();
  if (why === 'disconnect') { a.closed = true; party.exit(a) }
  else libs.dungeon.leaveSelect(why === 'leader-cancel' ? a : b);
  drain();
  for (const m of [b, c]) {
    assert.ok(!m.data.inSelect);
    assert.ok(libs.town.presenceOf(m.id));
  }
}
console.log('PASS team selection return and leader disconnect');
{
  const { a, b, c, party, drain, libs } = team();
  const p = party.of(a);
  const entry = {
    dungeonId: 31, difficulty: 0, mode: 0, tutorial: false, partyId: p.id, hostSlot: 0, usesFatigue: true,
    actors: party.actors(p), info: [31, 0], room: [3, 1]
  };
  a.data.inDungeon = true; a.data.inSelect = false; a.data.partySelect = null;
  a.data.dg = { active: true, partyId: p.id, followers: [b.id, c.id] };
  for (const m of [b, c]) libs.dungeon.followEnter(m, a.id, entry);
  drain();
  for (const m of [b, c]) {
    assert.equal(m.data.inDungeon, true); assert.equal(m.ch.fatigueUsed, 8);
    assert.deepEqual(m.by(0, 28).at(-1), entry.info); assert.deepEqual(m.by(0, 29).at(-1), entry.room);
    assert.equal(m.by(0, 3).at(-1).at(-1), 1);
  }
  a.closed = true; party.exit(a); drain();
  for (const m of [b, c]) {
    assert.equal(m.data.dg, null); assert.ok(libs.town.presenceOf(m.id));
    assert.equal(party.memberCount(party.of(m)), 2);
  }
  assert.ok(party.isLeader(party.of(b), b));
  console.log('PASS follower state and map sync; disconnected leader returns members without copying dungeon');
}
{
  const { a, b, c, party, drain, libs } = team();
  const p = party.of(a);
  const entry = {
    dungeonId: 31, difficulty: 0, mode: 0, tutorial: false, partyId: p.id, hostSlot: 0, usesFatigue: true,
    actors: party.actors(p), info: [31, 0], room: [3, 1]
  };
  a.data.inDungeon = true; a.data.inSelect = false; a.data.partySelect = null;
  a.data.dg = { active: true, partyId: p.id, followers: [b.id, c.id] };
  for (const m of [b, c]) libs.dungeon.followEnter(m, a.id, entry);
  drain();
  for (const m of [a, b, c]) m.events.length = 0;
  libs.dungeon.giveUp(b);
  drain();
  assert.equal(party.of(b), null);
  assert.equal(b.data.inDungeon, false);
  assert.ok(libs.town.presenceOf(b.id));
  assert.deepEqual(b.by(0, 9).map(r => r[4]), [2]);
  assert.equal(Buffer.from(b.by(0, 9)[0]).readUInt16LE(8), 0xFFFF);
  assert.deepEqual(a.data.dg.followers, [c.id]);
  for (const m of [a, c]) {
    assert.equal(m.data.inDungeon, true);
    assert.equal(party.memberCount(party.of(m)), 2);
    const update = Buffer.from(m.by(0, 9).at(-1));
    assert.equal(update[4], 2);
    assert.equal(update.readUInt16LE(8), 0xFFFF);
    assert.equal(update.readUInt16LE(5), a.ch.id & 0xFFFF);
    assert.equal(update.readUInt16LE(11), c.ch.id & 0xFFFF);
  }
  console.log('PASS follower give-up leaves party, clears seat on remaining members via 0:9 mode 2, drops follower without spurious mode 3');
}
for (const variant of ['level', 'fatigue', 'closed', 'timeout', 'cancel', 'ok']) {
  const { a, b, c, send, drain, libs } = team();
  if (variant === 'level') b.ch.level = 1;
  if (variant === 'fatigue') b.ch.fatigueUsed = 156;
  const run = () => send(a, 16, writer().u16(31).u8(0).u8(0));
  run();
  if (variant === 'closed') b.closed = true;
  if (variant === 'timeout') a.timers.get(1)();
  if (variant === 'cancel') libs.dungeon.leaveSelect(a);
  if (variant === 'ok') run();
  drain();
  if (variant === 'ok') {
    for (const m of [a, b, c]) {
      assert.equal(m.data.inDungeon, true); assert.equal(m.ch.fatigueUsed, 8);
      assert.deepEqual(m.by(1, 16), [[1]]);
      assert.deepEqual(m.by(0, 29), a.by(0, 29)); assert.deepEqual(m.by(0, 28), a.by(0, 28));
    }
  } else {
    for (const m of [a, b, c]) assert.ok(!m.data.inDungeon, variant);
    assert.equal(a.ch.fatigueUsed, 7); assert.equal(c.ch.fatigueUsed, 7);
    if (variant === 'level') assert.deepEqual(a.by(1, 16), [[0, 8]]);
    if (variant === 'fatigue') assert.deepEqual(a.by(1, 15).at(-1), [0, 22, 1]);
  }
}
console.log('PASS group entry preflight: low level, fatigue, disconnect, timeout, cancel, duplicate, full floor');
