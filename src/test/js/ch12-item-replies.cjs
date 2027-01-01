// Run with Node. The script handlers below receive synthetic, already decoded payloads.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const src = path.resolve(__dirname, '../../main/resources/scripts-ch12');
function load(file, lookup, entry) {
  const text = fs.readFileSync(path.join(src, file + '.js'), 'utf8');
  return Function('module', 'require', 'writer', 'log', text + '\nreturn ' + entry)(
    {}, lookup, writer, { info() { } });
}
function writer() {
  const out = [];
  return {
    u8(n) { out.push(n & 255); return this }, u16(n) { return this.u8(n).u8(n >>> 8) },
    u32(n) { return this.u16(n).u16(n >>> 16) }, toBytes() { return Buffer.from(out) }
  };
}
function reader(b) {
  let p = 0;
  return {
    u8: () => b.readUInt8(p++), u16: () => b.readUInt16LE((p += 2) - 2), u32: () => b.readUInt32LE((p += 4) - 4),
    length: () => b.length, remaining: () => b.length - p, bytes: n => b.subarray(p, p += n)
  };
}
const makeShop = lookup => load('lib/shop', lookup, 'module.exports');
const makeHandler = lookup => load('channel/1_29_LOTTERY', lookup, 'handle');
function check(value, label) {
  if (!value) throw Error('wire: ' + label);
}
const inv = {
  LIMIT: { CERA: 2147483647 }, SPACE: { BAG: 0 }, gold: s => s.ch.gold,
  wireCount: x => x.grade != null ? 999 : x.count, liveRow: () => ({ slot: 3 }),
  sendChanged(s) { s.changes++; }
};
const proto = { a12Decrypt: x => x };
const shop = makeShop(name => ({ inventory: inv, proto })[name]);
let passed = 0;
for (const id of [0, 1, 1001, 800900]) {
  const r = {
    slot: id === 0 ? 0 : id === 1 ? 1 : 25, itemId: id, count: 65004,
    grade: id === 800900 ? 4 : null, durability: 532, upgrade: 11, amplifyType: 3, amplifyValue: 271
  };
  const s = {
    ch: { gold: 12345678, winPoint: 12345 }, account: { cera: 67890 },
    changes: 0, events: 0, reply(code, w) { check(code === 29, 'reply'); this.data = w.toBytes(); }
  };
  const lottery = { openLottery: () => ({ ok: true, result: r, entries: [], source: 7125 }) };
  const fatigue = { apSpecial() { } };
  const play = makeHandler(name => ({ inventory: inv, proto, lottery, fatigue })[name]);
  play(s, reader(writer().u16(3).toBytes()));
  const b = reader(s.data);
  check(b.length() === 23 && b.u8() === 1 && b.u16() === 3 && b.u16() === r.slot &&
    b.u32() === id && b.u32() === inv.wireCount(r) && b.u16() === 532 && b.u8() === 11 &&
    b.u8() === 3 && b.u16() === 271 && b.u32() === 0 && b.remaining() === 0, 'lottery');
  check(s.changes === 1, 'inventory refresh');
  const a = reader(shop.buyReply(s, r).toBytes());
  check(a.length() === 42 && a.u8() === 1 && a.u32() === 12345678 && a.u32() === 12345 &&
    a.u32() === 0 && a.u32() === 67890 && a.u16() === r.slot && a.u32() === id &&
    a.u32() === (id ? inv.wireCount(r) : 0) && a.u8() === 3 && a.u16() === 271 &&
    a.u32() === 0 && (a.u32() >>> 0) === 0xffffffff && a.u32() === 0 && a.remaining() === 0, 'shop');
  passed += 2;
}
assert.equal(passed, 8);
console.log('PASS 8 checks: lottery 23 bytes, NPC buy 42 bytes');

// 1:21 also refreshes the displayed balance after an account update.
proto.C2S = { BUY_ITEM: 21 };
const gm = load('lib/gm', name => ({ proto, shop })[name], 'module.exports');
assert.equal(gm.syncAccount(null), '账号不在线');
assert.equal(gm.syncAccount({ ch: {} }), '账号不在线');
assert.equal(gm.syncAccount({ account: { cera: 123 } }), '未进入游戏，下次选角时显示');
const max = 2147483647;
for (const [gold, winPoint, cera] of [[0, 0, 0], [123456, 98432, 7654321], [max, max, max], [-1, -23, 15]]) {
  const out = [];
  const s = {
    ch: Object.freeze({ gold, winPoint }), account: Object.freeze({ cera }),
    reply(id, w) { assert.equal(id, 21); out.push(w.toBytes()); }
  };
  for (let n = 0; n < 2; n++) {
    assert.equal(gm.syncAccount(s), '已推送点券 ' + cera);
    assert.equal(out.length, n + 1);
    const b = reader(out[n]);
    assert.equal(b.length(), 42);
    assert.equal(b.u8(), 1);
    assert.deepEqual([b.u32(), b.u32(), b.u32(), b.u32()], [Math.max(0, gold), Math.max(0, winPoint), 0, cera]);
    assert.deepEqual([b.u16(), b.u32(), b.u32(), b.u8(), b.u16()], [0, 0, 0, 0, 0]);
    assert.deepEqual([b.u32(), b.u32(), b.u32(), b.remaining()], [0, 0xffffffff, 0, 0]);
  }
}
console.log('PASS 3 idle and 8 online GM balance updates');
