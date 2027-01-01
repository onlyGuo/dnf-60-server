const { world, writer } = require('./fixture.cjs'), assert = require('node:assert/strict');
function decode(data) {
  const b = Buffer.from(data);
  assert.equal(b.readUInt16LE(0), 1);
  let idx = 4; const type = b[idx++]; let capacity, leader, count = 0;
  if (type <= 1) {
    const title = b[idx++];
    if (!title) idx += 4 + b.readUInt32LE(idx);
    idx++;
    capacity = b[idx++];
    idx += 3;
  }
  if (type === 0 || type === 2) {
    for (let i = 0; i < 4; i++) { if (b.readUInt16LE(idx) !== 65535) count++; idx += 3 }
    idx++;
    leader = b[idx++];
  }
  assert.equal(idx, b.length); return { type, capacity, leader, count };
}
const { a, b, c, invite, respond, register, send, drain } = world();
const team = p => decode(p.by(0, 9).at(-1));
for (const p of [a, b, c]) register(p);
send(a, 12, writer().u8(0).u32(3).bytes(Buffer.from('abc')).u8(4).u16(0));
assert.deepEqual(team(a), { type: 0, capacity: 4, leader: 0, count: 1 });
send(a, 12, writer().u8(2).u8(3).u16(0)); assert.equal(team(a).capacity, 3);
invite(a, b); respond(b, a); drain();
for (const p of [a, b]) {
  assert.equal(team(p).capacity, 3); assert.equal(team(p).count, 2);
  const seq = p.events.filter(([cl, n]) => !cl && [9, 11].includes(n)).map(x => x[1]);
  assert.deepEqual(seq.slice(-2), [11, 9]);
}
send(a, 131, writer().u8(1)); assert.equal(team(a).leader, 1);
invite(b, c); respond(c, b); assert.equal(team(c).leader, 1); assert.equal(team(c).capacity, 3);
assert.equal(team(c).count, 3); send(a, 13); assert.equal(team(b).count, 2);
console.log('PASS A12 MemberMax custom/predefined, full/update, order, nonzero master seat, leave');
