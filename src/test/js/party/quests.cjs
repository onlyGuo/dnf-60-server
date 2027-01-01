'use strict';
// No network or player data. Execute the actual 42 handler, party, dungeon,
// combat, drops, inventory and quests against synthetic Java-style PVF rows.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const src = path.resolve(__dirname, '../../../main/resources/scripts-ch12') + '/';
const read = f => fs.readFileSync(f, 'utf8');
const inv = src + 'lib/inventory.js';
const { world, writer, reader } = require('./fixture.cjs');
const rule = (monsterId, itemId, probPercent, maxCount, count = 1) => ({ monsterId, itemId, probPercent, maxCount, count, dungeonId: 8, difficulty: 1 });
const seeking = (id, n, r) => ({ questType: '[seeking]', intData: [id, n], monsterRewardItems: r ? [r] : [] });
const quests = {
  7: seeking(3079, 1, rule(22, 3079, 100, 1)),
  12: seeking(3104, 3, rule(34, 3104, 20, 3)),
  13: seeking(3106, 1, rule(53, 3106, 100, 1)),
  201: seeking(4110, 4, rule(22, 4110, 100, 3, 2)),
  202: seeking(4111, 2, rule(22, 4111, 100, 0, 5)),
  203: { ...seeking(4223, 4), path: 'apc.qst' },
  204: { questType: '[hunt monster]', intData: [8, -1, 22, 2], monsterRewardItems: [] },
  205: seeking(4224, 5, rule(22, 4224, 100, 5, 3)),
  206: seeking(4225, 5, rule(22, 4225, 100, 5, 1))
};
function setup(n) {
  const w = world(), { a, b, c, d, invite, respond, drain, libs, server } = w;
  const members = [a, b, c, d].slice(0, n);
  for (const s of members.slice(1)) { invite(a, s); assert.equal(respond(s, a)[0], 1); drain() }
  const p = libs.party.of(a), q = [], random = [], stats = { rolls: 0, personalRolls: 0 };
  server.kvGet = () => null;
  server.post = (sid, mod, fn, ...args) => { q.push([sid, mod, fn, JSON.parse(JSON.stringify(args))]); return true };
  const execute = ([sid, mod, fn, args]) => { const s = members.find(x => x.id === sid); if (s && !s.closed) libs[mod][fn](s, ...args) };
  const flush = () => { while (q.length) execute(q.shift()) };
  const pvf = {
    text: path => path === 'apc.qst' ? '[enemy reward item]\n605 2 8 1 4223 2 100 4\n[/enemy reward item]' : '',
    dungeons: { passiveObjectTemplate: () => -1, monsterExp: () => 12 }, monsters: {
      monsterExp: () => 12,
      get: () => ({ items: [{ itemId: 3030, prob: 10000 }] }), rollDrops: () => { stats.rolls++; return [{ itemId: 0, count: 43 }] }
    },
    quests: { get: id => quests[id], availableIds: () => [] }, items: {
      get: id => ({
        isQuestItem: id !== 3030, slotStart: 137, slotEnd: 168,
        isEquipment: () => false, stackLimit: id === 4224 ? 4 : 99
      })
    }
  };
  const util = { random: (lo, hi) => { if (hi === 99) { stats.personalRolls++; return random.shift() ?? 0 } return hi } };
  const load = (file, ret = 'module.exports') => Function('module', 'require', 'writer', 'reader', 'server', 'util', 'pvf', 'log', read(file) + '\nreturn ' + ret)(
    {}, name => libs[name], writer, reader, server, util, pvf, { info() { }, warn() { }, error(e) { throw Error(e) } });
  libs.exp = { addExp: (s, n) => s.exp += n }; libs.quests = load(src + 'lib/quests.js'); libs.inventory = load(inv);
  for (const name of ['combat', 'dungeon', 'drops']) libs[name] = load(src + 'lib/' + name + '.js');
  const handle = load(src + 'channel/1_42_DIE_MONSTER.js', 'handle');
  for (const s of members) {
    const m = new Map(); s.exp = 0; s.events.length = 0; s.rows = []; s.account = { kv: { get: () => null } };
    s.ch.kv = { get: () => 0 }; s.ch.quests = { list: () => s.rows };
    s.ch.items = {
      get: (space, slot) => m.get(space + ':' + slot), has: (space, slot) => m.has(space + ':' + slot),
      list: () => [...m.values()], where: space => [...m.values()].filter(x => x.space === space),
      put: ([space, slot], v) => { const r = { space, slot, ...v }; m.set(space + ':' + slot, r); return r }, remove: (space, slot) => m.delete(space + ':' + slot)
    };
    s.data.inDungeon = true;
    s.data.dg = {
      active: true, dungeonId: 8, difficulty: 1, partyRunKey: '101/1/333', partyId: p?.id || 0, leaderSid: s === a ? 0 : a.id,
      followers: s === a ? members.slice(1).map(x => x.id) : [], roomDone: {}, drops: {}
    };
  }
  const room = {
    aliveMonsters: [], killedMonsters: [], aliveCount: () => 1,
    monster: id => room.aliveMonsters.find(x => x.objId === id),
    killMonster: id => { const m = room.monster(id); room.aliveMonsters = room.aliveMonsters.filter(x => x !== m); room.killedMonsters.push(m); return m }
  };
  a.data.dg.inst = { currentRoom: () => room, killCount: 0, totalScore: 0, expIncreasingPoint: 1 };
  let obj = 100;
  const spawn = (monsterId = 22, kind = 0) => { const id = obj++; room.aliveMonsters.push({ monsterId, kind, objId: id, spawnIndex: id - 100, level: 10, role: 0, isBoss: () => false }); return id };
  const kill = (s, id = spawn()) => handle(s, reader(writer().u16(id).u16(7).toBytes()));
  const active = (s, id, state = 1) => s.rows.push({ questId: id, state, progress: 2 });
  const count = (s, id) => libs.inventory.countOf(s, id);
  const put = (s, id, n) => s.ch.items.put([0, 137], { itemId: id, count: n });
  const full = s => { for (const slot of [...Array.from({ length: 6 }, (_, i) => 3 + i), ...Array.from({ length: 32 }, (_, i) => 137 + i)]) s.ch.items.put([0, slot], { itemId: 9001, count: 1 }) };
  return { ...w, stats, members, active, kill, count, put, full, spawn, random, q, execute, flush, room };
}
for (const n of [2, 3, 4]) {

  const { a, b, members, active, kill, count, spawn, flush, stats } = setup(n);
  for (const s of members) { active(s, 7); active(s, 204) }
  const id = spawn(); kill(b, id); kill(a, id); flush(); kill(b, id); flush();
  assert.deepEqual(members.map(s => count(s, 3079)), members.map(s => 1));
  assert.equal(stats.rolls, 1);
  for (const s of members) {
    assert.equal(s.exp, 12); assert.equal(s.rows[1].progress, 1);
    assert.equal(s.by(0, 38).length, 1); assert.equal(s.by(0, 14).length, 1);
    { const row = Buffer.from(s.by(0, 14)[0]); assert.equal(row.readUInt32LE(5), 3079); assert.equal(row.readUInt32LE(9), 1) }
  }
  assert.equal(b.by(1, 42).length, 2); assert.equal(a.by(1, 42).length, 1);
  console.log('PASS', n, 'players: personal task items and no duplicate XP/hunt on repeated 42');
}
{
  const { a, b, c, d, active, kill, count, flush, spawn, stats } = setup(4);
  active(b, 7); active(c, 7, 2); active(d, 13); kill(b, spawn()); flush();
  assert.deepEqual([a, b, c, d].map(s => count(s, 3079)), [0, 1, 0, 0]);
  kill(d, spawn(53)); flush(); assert.equal(count(d, 3106), 1);
  a.data.dg.difficulty = 0; b.data.dg.difficulty = 0; active(a, 7); kill(a); flush(); assert.equal(count(a, 3079), 0);
  console.log('PASS follower-only, completed, wrong monster/difficulty, #13');
}
{
  const { a, b, c, d, active, random, stats, kill, count, spawn, flush } = setup(4);
  [a, b, c, d].forEach(s => active(s, 12)); random.push(19, 20, 99, 0); kill(a, spawn(34)); flush();
  assert.deepEqual([a, b, c, d].map(s => count(s, 3104)), [1, 0, 0, 1]); assert.equal(stats.personalRolls, 4);
  console.log('PASS #12 separate 20% boundary rolls 19/20/99/0');
}
{
  const { a, b, c, d, put, full, active, kill, count, spawn, flush } = setup(4);
  active(a, 201); active(b, 201); active(c, 202); active(d, 205);
  put(a, 4110, 2); put(b, 4110, 3); full(d); put(d, 4224, 3); kill(a); flush();
  assert.deepEqual([count(a, 4110), count(b, 4110), count(c, 4111), count(d, 4224)], [3, 3, 2, 3]);
  assert.equal(d.by(0, 14).length, 0); assert.equal(b.by(0, 14).length, 0);
  console.log('PASS quantity clipped by maxCount/seeking, full-bag partial stack rolled back, no false delta');
}
{
  const { a, b, active, kill, count, spawn, flush } = setup(2);
  active(b, 203); kill(a, spawn(605, 0)); flush(); assert.equal(count(b, 4223), 0);
  kill(a, spawn(605, 5)); flush(); assert.equal(count(b, 4223), 2); assert.equal(count(a, 4223), 0);
  console.log('PASS enemy reward parser and APC class only');
}
for (const mode of ['replay', 'run', 'room', 'cid', 'party', 'return', 'leave', 'task-cleared', 'closed']) {
  const { a, b, active, kill, count, spawn, flush, q, execute } = setup(2);
  active(b, 206); kill(a); const msg = q.shift();
  if (mode === 'run') b.data.dg.partyRunKey = 'new';
  if (mode === 'room') b.data.dg.lootRoomSeq = 1;
  if (mode === 'cid') b.ch.id++;
  if (mode === 'party') b.data.dg.partyId++;
  if (mode === 'return') b.data.dg.returning = true;
  if (mode === 'leave') b.data.inDungeon = false;
  if (mode === 'task-cleared') b.rows[0].state = 2;
  if (mode === 'closed') b.closed = true;
  execute(msg); execute(msg); flush();
  assert.equal(count(b, 4225), mode === 'replay' ? 1 : 0, mode);
  assert.equal(b.exp, mode === 'replay' || mode === 'task-cleared' ? 12 : 0);
}
console.log('PASS 9 replay/stale post cases including completion before delivery');
for (const mode of ['run', 'room', 'cid', 'return']) {
  const { a, b, active, kill, count, flush, room } = setup(2); active(a, 7); kill(b);
  if (mode === 'run') a.data.dg.partyRunKey = 'new';
  if (mode === 'room') a.data.dg.lootRoomSeq = 1;
  if (mode === 'cid') b.ch.id++;
  if (mode === 'return') a.data.dg.returning = true;
  flush(); assert.equal(room.aliveMonsters.length, 1); assert.equal(count(a, 3079), 0);
}
console.log('PASS delayed source 42 rejected on wrong run, room, role or return');
{
  const one = setup(1);
  one.active(one.a, 7); one.kill(one.a); one.flush(); assert.equal(one.count(one.a, 3079), 1);
  const { a, b, active, kill, count, flush } = setup(2); active(b, 7); a.data.dg.tutorial = true; kill(a); flush(); assert.equal(count(b, 3079), 0);
  console.log('PASS solo quest and tutorial exclusion');
}
