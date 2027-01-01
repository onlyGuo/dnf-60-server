// Local-only. No network, real login, player data or client process.
'use strict';
const fs = require('node:fs'), assert = require('node:assert/strict'), path = require('node:path');
const src = path.resolve(__dirname, '../../../main/resources/scripts-ch12') + path.sep;
const read = f => fs.readFileSync(f, 'utf8');
function writer() {
  const data = [];
  return {
    u8(x) { data.push(x & 255); return this }, u16(x) { return this.u8(x).u8(x >>> 8) }, u32(x) { return this.u16(x).u16(x >>> 16) },
    i16(x) { return this.u16(x) }, lenStr(s) { const b = Buffer.from(s); return this.u32(b.length).bytes(b) }, bytes(b) { data.push(...b); return this }, toBytes() { return Buffer.from(data) }
  };
}
function reader(body, id = 0) {
  const b = Buffer.from(body); let p = 0;
  function val(k) { if (p + k > b.length) { p = b.length; return 0 } const x = b.readUIntLE(p, k); p += k; return x }
  return {
    id: () => id, length: () => b.length, remaining: () => b.length - p, u8: () => val(1), u16: () => val(2), u32: () => val(4),
    peek: k => b[k] || 0, seek: k => p = Math.min(b.length, k), bytes: n => b.subarray(p, p += n), raw: () => b, hex: () => ''
  };
}
const util = { utf8: s => Buffer.from(s), fromGbk: b => b.toString(), aesEncrypt: b => b, aesDecrypt: b => b };
const log = { debug() { }, info() { }, warn() { }, error(e) { throw Error(e) } };
const pvf = { towns: { gateArea: () => ({ area: 0 }), normalizeVillage: v => v, safeReturn: (v, a, x, y) => ({ x, y }) }, dungeons: { buildInstance: () => ({ basisLevel: 31, expIncreasingPoint: 1, bossX: 2, bossY: 3, rooms: [], startRoom: () => ({ x: 1, y: 2, mapId: 9, aliveMonsters: [] }) }), get: () => ({ id: 31, minLevel: 30, usesFatigue: true }) } };
function world() {
  const queue = [], kv = new Map(), sessions = [];
  const server = {
    now: 1234567, sharedSet(k, v) { if (v == null) kv.delete(k); else kv.set(k, JSON.stringify(v)) },
    sharedCompareAndSet(k, old, next) { const cur = this.sharedGet(k); if (JSON.stringify(cur) !== JSON.stringify(old)) return false; this.sharedSet(k, next); return true }, sharedGet(k, d = null) { return kv.has(k) ? JSON.parse(kv.get(k)) : d },
    sessions: () => sessions.filter(s => !s.closed && s.ch).map(s => remote(s)),
    session: sid => remote(sessions.find(s => s.id === sid)),
    post: (sid, name, fn, ...args) => {
      if (!sessions.some(s => s.id === sid && !s.closed)) return false;
      queue.push([sid, name, fn, JSON.parse(JSON.stringify(args))]);
      return true;
    }
  };
  function remote(s) {
    if (!s) return null; return {
      id: s.id, channelId: s.channelId, accountId: s.accountId, characterId: s.ch?.id || 0,
      characterName: s.ch?.name, closed: s.closed, notify: s.notify, reply: s.reply, raw: s.raw, post: (...args) => server.post(s.id, ...args)
    }
  }
  function drain() {
    while (queue.length) {
      const [sid, name, fn, args] = queue.shift(), s = sessions.find(x => x.id === sid);
      if (s && !s.closed) libs[name][fn](s, ...args);
    }
  }
  const libs = {
    drops: { rollRoomObjectDrops: () => [] }, quests: { sendDungeonList() { }, activeRows: () => [], sendQuestList() { } }, inventory: { clearTowerItems: () => 0, sendFull() { } }, skills: { sendSkillList() { } }, charlist: { send() { }, frame: () => Buffer.alloc(0) }, charstats: { send() { }, buildStats: ch => writer().u8(1).u16(1).u16(ch.id) }, fatigue: { sendFatigue() { }, sendStamina() { }, maxOf: () => 156, consume: s => s.ch.fatigueUsed++ },
    shop: { enterSecret() {} }, // Optional post-entry shop hook (tested separately).
    trade: { handlePeer() { throw Error('unexpected trade dispatch') } }
  };
  const load = (file, ret = 'module.exports') => Function('module', 'require', 'writer', 'reader', 'util', 'log', 'pvf', 'server', read(file) + '\nreturn ' + ret)(
    {}, name => { assert.ok(libs[name], name); return libs[name] }, writer, reader, util, log, pvf, server);
  for (const n of ['proto', 'party', 'town', 'dungeon', 'relay']) libs[n] = load(src + 'lib/' + n + '.js');
  const handlers = {};
  for (const id of [2, 10, 11, 12, 13, 14, 15, 16, 131]) {
    const name = fs.readdirSync(src + 'channel').find(f => f.startsWith('1_' + id + '_'));
    const file = src + 'channel/' + name;
    handlers[id] = load(file, 'handle');
  }
  function player(index) {
    const events = [];
    const capture = cls => (code, w) => events.push([cls, code, Array.from(w?.toBytes ? w.toBytes() : w || [])]);
    const s = {
      id: 100 + index, accountId: 20 + index, channelId: 11, closed: false, data: {}, remoteIp: [192, 0, 2, index].join('.'),
      timers: new Map(), setTimeout(fn) { this.timers.set(1, fn); return 1 }, clearTimer(id) { this.timers.delete(id) }, ch: { flags: { has: () => true }, dungeons: { has: () => true, get: () => null }, id: 70000 + index, name: 'P' + index, level: 60, tutorialDone: true, fatigueUsed: 7, stamina: 79, village: 1, area: 1, posX: 10, posY: 10, direction: 5 },
      reply: capture(1), notify: capture(0), raw: capture(2), events, by: (cls, id) => events.filter(x => x[0] === cls && x[1] === id).map(x => x[2])
    };
    sessions.push(s);
    server.sharedSet('town.p.' + s.id, { c: 11, actor: libs.proto.actorId(s.ch.id), v: 1, a: 1 });
    return s;
  }
  function send(s, cmd, w = writer()) {
    const b = w.toBytes(), p = reader(b, cmd);
    const n = s.by(1, cmd).length;
    handlers[cmd](s, p); return s.by(1, cmd)[n];
  }
  const actor = s => libs.proto.actorId(s.ch.id), invite = (s, t) => send(s, 10, writer().u16(actor(t)).u8(0).u32(123)),
    respond = (s, t, flag = 0) => send(s, 11, writer().u16(actor(t)).u8(0).u32(123).u8(flag)),
    register = s => {
      const bytes = Buffer.from(s.remoteIp.split('.').map(Number)), ip = bytes.readUInt32LE();
      return send(s, 2, writer().u8(1).u32(ip).u32(ip).u16(5063).u32(1500).u32(0))
    };
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(player);
  return { load, pvf, queue, util, handlers, a, b, c, d, e, server, libs, invite, respond, register, send, drain, party: libs.party };
}
module.exports = { world, writer, reader };
