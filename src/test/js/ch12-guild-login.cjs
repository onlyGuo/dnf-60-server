'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = path.join(__dirname, '../../main/resources/scripts-ch12/lib/');
const read = f => fs.readFileSync(f, 'utf8');
const gbk = s => Buffer.concat([...s].map(c => {
  if (c.charCodeAt(0) < 128) return Buffer.from(c);
  return Buffer.from(({ 公: 'b9ab', 会: 'bbe1', 名: 'c3fb', 字: 'd7d6', 好: 'bac3' })[c], 'hex');
}));
const decoder = new TextDecoder('gbk', { fatal: true });
function writer() {
  const buf = [];
  return {
    u8(n) { buf.push(n & 255); return this }, u16(n) { return this.u8(n).u8(n >>> 8) },
    u32(n) { return this.u16(n).u16(n >>> 16) }, bytes(b) { buf.push(...b); return this },
    zero(n) { return this.bytes(Buffer.alloc(n)) }, toBytes() { return Buffer.from(buf) },
    lenStr(s) { const b = gbk(s); return this.u32(b.length).bytes(b) }
  };
}
function decodeInfo(payload, expected, id) {
  let p = 0;
  const byte = () => payload.readUInt8(p++);
  const word = () => payload.readUInt16LE((p += 2) - 2);
  const dword = () => payload.readUInt32LE((p += 4) - 4);
  const str = () => { const n = dword(); assert(p + n <= payload.length); return decoder.decode(payload.subarray(p, p += n)) };
  assert.equal(str(), expected.name);
  assert.deepEqual([byte(), byte(), byte(), word(), byte(), dword(), byte(), dword(), word(), byte()],
    [+(expected.master_id === id), expected.level, +!!expected.level, expected.members, 2, expected.points, 0, expected.experience, expected.skill_points, 0]);
  assert.equal(str(), expected.message);
  assert.deepEqual([byte(), byte(), byte(), dword(), str(), str()], [0, 0, 0, 0, '', '']);
  assert.equal(payload.length, p);
}
const chars = [1, 2, 3, 4].map(id => ({ id, name: 'Char' + id, level: 60, job: 1, growType: 3, awakening: 1, stamina: 57, expertJob: 2, expertExp: 481 }));
const rows = chars.slice(0, 3).map((c, i) => ({ ...c, grade: [1, 0, 2][i], memo: '', grow_type: c.growType }));
const byId = new Map();
let calls = 0, errors = 0, fail = false;
const db = {
  queryOne(q, id) {
    calls++;
    assert.match(q, /^SELECT .*FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = \?$/);
    if (fail) throw Error('mock unavailable');
    return byId.get(id) || null;
  },
  query(q, id) {
    assert.match(q, /^SELECT .*FROM guild_members m JOIN characters c /);
    assert.equal(id, byId.get(1).id); return rows;
  },
  characters() { return chars }, items() { return [] },
  exec() { assert.fail('login must not write') }
};
const libs = {};
function load(path) {
  return Function('module', 'require', 'writer', 'db', 'server', 'log', 'util', read(path) + '\nreturn module.exports')(
    {}, k => libs[k], writer, db, { config: { serverGroup: 1 } }, { info() { }, error() { errors++ } }, { utf8: t => Buffer.from(t) });
}
libs.proto = load(base + 'proto.js');
libs.social = { ...load(base + 'social.js'), onlineByCid: id => id === 3 ? null : { channelId: 11 } };
const fix = { guild: load(base + 'guild.js'), charlist: load(base + 'charlist.js') };
function expectedMembers(g) {
  const w = writer().u8(1).u32(g.id).lenStr(g.name).u32(g.points).u16(rows.length).u8(2);
  for (const r of rows.slice(0, 2)) {
    w.lenStr(r.name).lenStr('').u16(r.level).u8(r.job)
      .u8(r.grow_type | (r.awakening << 4)).u8(11).zero(2).u8(r.grade).u32(0);
  }
  return w.toBytes();
}
function session(id, n) {
  const gear = Array.from({ length: n }, (_, slot) => ({ slot, itemId: 21780 + slot, upgrade: 7 }));
  return {
    accountId: 7, ch: { ...chars[id - 1], items: { where: () => gear } }, packets: [],
    notify(code, b) { this.packets.push([0, code, b.toBytes()]) }, reply(code, b) { this.packets.push([1, code, b.toBytes()]) }
  };
}
let passes = 0, short = 0, opposite = 0;
for (const level of [0, 1, 10]) for (const message of ['', '好'.repeat(50)]) for (const name of ['A', '公会名字', '会'.repeat(11)]) {
  rows.forEach(r => byId.set(r.id, { id: 0xf123, level, name, message, members: 3, grade: r.grade, master_id: 1, experience: 30241, points: 21672, skill_points: 5 }));
  for (const n of [0, 1, 23]) for (const id of [1, 2, 3, 4]) {
    const b = session(id, n);
    const g = byId.get(id);
    const before = calls;
    const roster = fix.charlist.build(b, 2).toBytes();
    assert.equal(roster[0], 2);
    assert.equal(roster.readUInt16LE(1), 4);
    assert.equal(calls, before);
    // Construct a no-membership control using the same character and gear.
    byId.delete(id);
    const user = fix.charlist.build(b, 0).toBytes();
    if (g) byId.set(id, g);
    assert.deepEqual(fix.charlist.build(b, 2).toBytes(), roster);
    fix.charlist.send(b, 0);
    assert.equal(calls, before + 2);
    const patched = b.packets[0][2];
    const guildIdOffset = 17 + gbk(b.ch.name).length + 14 * n;
    const guildLevelOffset = guildIdOffset + 24;
    const head = Buffer.from(user.subarray(0, guildLevelOffset));
    head.writeUInt32LE(g ? g.id : 0, guildIdOffset);
    const want = Buffer.concat([head, writer().u8(g ? g.level : 0).lenStr(g ? g.name : '').toBytes(), user.subarray(guildLevelOffset + 5)]);
    assert.deepEqual(patched, want);
    const frame = fix.charlist.frame(b, 0);
    const framed = Buffer.from(libs.proto.obfuscate(Buffer.concat([want, Buffer.alloc(4)])));
    assert.equal(frame.readUInt32LE(3), frame.length);
    assert.deepEqual(frame.subarray(0, 3), Buffer.from([0, 2, 0]));
    assert.deepEqual(frame.subarray(7), framed);
    fix.guild.sync(b);
    assert.equal(errors, 0);
    if (g) {
      assert.deepEqual(b.packets.map(([cls, num]) => [cls, num]), [[0, 2], [0, 139], [0, 70], [1, 70]]);
      assert.equal(b.packets[1][2][0], g.grade);
      assert.deepEqual(b.packets[1], [0, 139, Buffer.from([g.grade])]);
      assert.deepEqual(b.packets[3], [1, 70, expectedMembers(g)]);
      const updated = b.packets[2][2];
      // Legacy 0:70 ended after six bytes following the announcement.
      const prev = updated.subarray(0, updated.length - 9);
      assert.throws(() => decodeInfo(prev, g, id), RangeError);
      assert.throws(() => decodeInfo(Buffer.concat([prev, Buffer.alloc(4)]), g, id), RangeError);
      short++;
      assert.deepEqual(updated, Buffer.concat([prev, Buffer.alloc(9)]));
      decodeInfo(updated, g, id);
    } else {
      assert.equal(b.packets.length, 2);
      assert.deepEqual(patched, user);
      assert.deepEqual(b.packets[1], [0, 139, Buffer.from([5])]);
      opposite++;
    }
    passes++;
  }
}
const s = session(1, 2);

const live = fix.charlist.build(s, 0).toBytes();

const saved = byId.get(1);
byId.delete(1);
const orig = fix.charlist.build(s, 0).toBytes();
assert.notDeepEqual(live, orig);
byId.set(1, saved);
assert.deepEqual(fix.charlist.build(s, 0).toBytes(), live);
fail = true;
assert.deepEqual(fix.charlist.build(s, 0).toBytes(), orig);
assert.equal(errors, 1);
console.log({ passes, shortTailRejected: short, noGuildUnchanged: opposite, rosterUnchanged: passes, peerFrames: passes, membershipRefresh: true, readFailureFallback: true });
