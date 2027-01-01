const { world, writer } = require('./fixture.cjs'), assert = require('node:assert/strict');
for (const cap of [1, 2, 3, 4]) {
  const { a, b, c, d, e, party, server, send, invite, respond } = world();
  const set = (n) => send(a, 12, writer().u8(1).u8(n).u16(0));
  assert.deepEqual(set(cap), [1]);
  const team = [a, b, c, d];
  for (let i = 1; i < cap; i++) {
    assert.deepEqual(invite(a, team[i]), [1]); assert.equal(respond(team[i], a)[0], 1);
    for (const p of team.slice(0, i + 1)) assert.equal(p.by(0, 9).at(-1)[7], cap);
  }
  assert.equal(party.memberCount(party.of(a)), cap);
  assert.deepEqual(invite(a, e), [0, 4, 0]);
  if (cap > 1) {
    assert.deepEqual(set(cap - 1), [0, 4]);
    assert.deepEqual(send(b, 13), [1]);
    assert.equal(party.memberCount(party.of(a)), cap - 1);
    assert.deepEqual(invite(a, e), [1]); assert.equal(respond(e, a)[0], 1);
    assert.equal(party.memberCount(party.of(a)), cap);
  }
}
{
  const { a, b, c, d, e, party, server, send, invite, respond } = world();
  send(a, 12, writer().u8(1).u8(4).u16(0));
  for (const p of [b, c, d, e]) assert.deepEqual(invite(p, a), [1]);
  assert.equal(invite(b, a)[1], 18);
  for (const p of [d, b, c]) assert.equal(respond(a, p)[0], 1);
  assert.deepEqual(respond(a, e), [0, 4, 0]); assert.equal(party.memberCount(party.of(a)), 4);
  c.closed = true; assert.deepEqual(invite(e, a), [1]); assert.equal(respond(a, e)[0], 1);
  assert.equal(party.memberCount(party.of(a)), 4);
}
{
  const { a, b, c, party, server, send, invite, respond } = world();
  invite(a, c); server.now += 30001; invite(b, c);
  assert.equal(respond(c, a)[1], 19); assert.equal(respond(c, b)[0], 1);
}
console.log('PASS 1-4 limits, slot reuse, concurrent applications, expiration and stale member');
