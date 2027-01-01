const { world, writer } = require('./fixture.cjs'), assert = require('node:assert/strict');
for (const count of [2, 3, 4]) {
  const { a, b, c, d, e, party, server, libs, invite, respond, send, register, drain } = world();
  const team = [a, b, c, d].slice(0, count), players = team.map(s => s.ch.id & 65535);
  team.forEach(register);
  invite(a, b); send(a, 12, writer().u8(2).u8(4).u16(0)); assert.equal(respond(b, a)[0], 1);
  for (const m of team.slice(2)) { invite(a, m); assert.equal(respond(m, a)[0], 1) }
  drain(); for (const m of team) m.events.length = 0;
  function checkRoster() {
    for (const m of team) {
      assert.equal(m.by(0, 6).length, 0);
      const codes = m.events.filter(x => x[0] === 0).map(e => e[1]);
      assert.deepEqual(codes.slice(0, 3 + count), [3, ...team.map(() => 2), 26, 27]);
      assert.equal(m.by(0, 3)[0][0], count);
      assert.deepEqual(m.by(0, 2).map(r => r[3] + 256 * r[4]), players);
      assert.equal(m.by(0, 9).length, 0); assert.equal(m.by(0, 11).length, 0);
      assert.equal(m.by(0, 26).at(-1)[0], 0);
      assert.equal(m.by(0, 27).length, 1);
      assert.equal(m.by(0, 3)[0].length, 1 + count * 3);
    }
  }
  send(a, 15); drain(); checkRoster();
  assert.equal(e.by(0, 6).length, count); assert.equal(e.by(0, 2).length, 0);
  for (const m of team) m.events.length = 0;
  send(a, 16, writer().u16(31).u8(0).u8(0)); drain(); checkRoster();
  for (const m of team) {
    assert.ok(m.data.inDungeon); assert.equal(m.by(0, 29).length, 1);
    assert.equal(m.ch.fatigueUsed, 8); m.data.dg.clearSent = true;
    m.events.length = 0;
  }
  libs.dungeon.partyReturn(b, a.id, party.of(a).id, b.ch.id, 'stale');
  assert.equal(b.by(1, 75).length, 0);
  libs.dungeon.afterClear(a, 1, 2);
  libs.dungeon.afterClear(a, 1, 2); drain();
  for (const m of team) {
    assert.deepEqual(m.by(1, 75), [[1, 1, 2]]);
    assert.equal(m.by(0, 24).length, 0);
    const cb = m.timers.get(1); assert.ok(cb); cb(); cb();
  }
  drain();
  for (const m of team) {
    assert.equal(m.by(0, 24).length, 1); assert.equal(m.by(0, 6).length, 0);
    assert.ok(libs.town.presenceOf(m.id)); assert.equal(party.memberCount(party.of(m)), count);
    assert.equal(m.by(0, 9).length, 0);
    assert.equal(m.ch.fatigueUsed, 8);
  }
  console.log('PASS', count, 'member IDs, UI/detail order, observer, selected, room, no re-registration, simultaneous return, duplicate and stale events');
}
