// Test only the dispatch of decoded, synthetic peer payloads. No sockets or game accounts.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const base = path.join(__dirname, '../../main');
const script = f => fs.readFileSync(path.join(base, 'resources/scripts-ch12', f), 'utf8');
const source = cmd => script('channel/1_' + cmd + '_' + (cmd === 10 ? 'REQ' : 'RES') + '_PEER.js');
function verify() {
  const mem = new Map, replies = [], notices = [], posts = [];
  const writer = () => ({ data: [], u8(n) { this.data.push(n); return this }, u16(n) { return this.u8(n & 255).u8(n >>> 8) }, u32(n) { return this.u16(n & 65535).u16(n >>> 16) } });
  function player(id) { return { id, channelId: 11, characterId: id, characterName: 'p' + id, ch: { id, name: 'p' + id }, reply(n, w) { replies.push([id, n, ...w.data]) }, notify(n, w) { notices.push([id, n, ...w.data]) }, post(...args) { posts.push(args.slice(0, 2)) } } }
  const one = player(1), two = player(2);
  const context = { server: { sharedGet: k => mem.get(k), sharedSet: (k, v) => mem.set(k, v), session: s => [null, one, two][s], now: 100000, unix: 100 }, db: { queryOne: () => ({ t: 1 }) }, writer, module: { exports: {} } };
  const libs = { social: { C2S: { REQ_PEER: 10, RES_PEER: 11 }, S2C: { TRADE_INVITE: 7 }, onlineByActor: id => id === 2 ? two : null }, party: { invite: () => 0, accept: () => 0 }, proto: { actorId: id => id, a12Decrypt: p => p.decoded } };
  context.require = k => libs[k];
  const tr = script('lib/trade.js');
  vm.runInNewContext(tr, context); libs.trade = context.module.exports;
  function send(cmd, s, target, type, flag = 0) {
    const buf = Buffer.from([target, 0, type, 0, 0, 0, 0, flag]); let i = 0;
    const decoded = { id: () => 0, peek: n => buf[n] || 0, length: () => buf.length, u8: () => buf[i++], u16: () => { i += 2; return buf.readUInt16LE(i - 2) }, u32: () => { i += 4; return buf.readUInt32LE(i - 4) }, seek: n => i = n };
    const text = source(cmd);
    vm.runInNewContext(text + '\nhandle', context)(s, { id: () => cmd, decoded });
    return replies.at(-1);
  }
  const result = send(10, one, 2, 1);
  assert.deepEqual(result, [1, 10, 1]); assert.equal(notices[0][1], 7);
  assert.deepEqual(send(10, one, 2, 1), [1, 10, 0, 18, 1]);
  assert.deepEqual(send(11, two, 1, 1, 131), [2, 11, 0, 0, 1]);
  assert.deepEqual(replies.at(-2), [1, 11, 0, 131, 1]);
  assert.deepEqual(send(10, one, 3, 1), [1, 10, 0, 3, 1]);
  assert.deepEqual(send(10, one, 2, 1), [1, 10, 1]);
  assert.deepEqual(send(11, two, 1, 1), [2, 11, 1, 1, 0, 1, 0]); assert.deepEqual(posts, [['trade', 'beginPeer']]);
  assert.deepEqual(send(10, one, 2, 2), [1, 10, 0, 19, 2]);
  assert.deepEqual(send(10, one, 2, 0), [1, 10, 1]);
  assert.deepEqual(send(11, two, 1, 0), [2, 11, 1, 1, 0, 0]);
}
verify();
console.log('PASS: invite, pending duplicate, decline, offline, accept dispatch and unsupported duel');
