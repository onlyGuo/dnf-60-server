// Standalone, synthetic A12 market fixtures. No real sessions or database.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, '../../main/resources/scripts-ch12');
const read = name => fs.readFileSync(path.join(src, name + '.js'), 'utf8');
function writer() {
  const data = [];
  return {
    u8(n) { data.push(n & 255); return this }, u16(n) { return this.u8(n).u8(n >>> 8) },
    u32(n) { return this.u16(n).u16(n >>> 16) }, zero(n) { data.push(...Buffer.alloc(n)); return this },
    fixedStr(s, n) { const b = Buffer.alloc(n); b.write(s, 0, n - 1); data.push(...b); return this },
    length: () => data.length, toBytes: () => Buffer.from(data)
  };
}
function reader(bytes) {
  let i = 0;
  return {
    remaining: () => bytes.length - i, u8: () => bytes.readUInt8(i++),
    u16: () => bytes.readUInt16LE((i += 2) - 2), u32: () => bytes.readUInt32LE((i += 4) - 4)
  };
}
const pvf = {
  items: new Map([[3037, { rarity: 1, minLevel: 1 }]]),
  text: () => '3037 ' + '0 '.repeat(10) + '`sample` `name` 13002'
};
function makeLibrary(lookup, db, server, log) {
  return Function('module', 'require', 'writer', 'db', 'server', 'log', 'pvf', read('lib/auction') + '\nreturn module.exports')(
    {}, lookup, writer, db, server, log, pvf);
}
function handler(id, lookup) {
  const file = fs.readdirSync(path.join(src, 'channel')).find(n => n.startsWith('1_' + id + '_'));
  return Function('require', 'writer', read('channel/' + file.slice(0, -3)) + '\nreturn handle')(lookup, writer);
}
function makeHandlers(lookup) {
  return Object.fromEntries(Array.from({ length: 8 }, (_, i) => [192 + i, handler(192 + i, lookup)]));
}
// Run only with synthetic sessions. Dynamic dependencies are injected by the harness.
const check = (ok, tag) => { if (!ok) throw Error('A12 wire ' + tag) };
const list = [], reply = [], server = { unix: 50000 }, log = { warn() { }, info() { } };
const sale = { id: 27, item_id: 3037, count: 10, upgrade: 0, grade: 0, durability: 0, seal: 0, seller_name: '测试员', bid: 5, buyout: 10, highest_bid: 0, deadline: server.unix + 259200 };
const db = {
  queryOne(sql) { if (sql.includes('AVG(')) return { a: 1234 }; if (sql.includes('MAX(id)')) return { top_id: list.length }; throw Error('unexpected query'); },
  query(sql, ...args) { if (!sql.includes('FROM auctions')) throw Error('unexpected query'); return list.filter(x => !sql.includes('item_id IN') || args.slice(3, -2).includes(x.item_id)); }
};
const social = { C2S: { AUCTION_ASK_AVERAGE_PRICE: 192, AUCTION_REGIST_ITEM: 193, AUCTION_REGIST_CANCEL: 194, AUCTION_BIDDING: 195, AUCTION_SEARCH_BY_ITEM_KEY: 196, AUCTION_MY_REGISTED_ITEM_INFO: 198, AUCTION_MY_BIDDING_INFO: 199 }, claimMailsNow() { } };
const modules = { proto: { a12Decrypt: r => r }, inventory: { wireCount: r => r.count }, social, fatigue: { apEvent() { } } };
const load = k => modules[k], s = { ch: { id: 88 }, reply: (id, w) => reply.push([id, Array.from(w.toBytes(), v => v & 255)]) };
modules.auction = makeLibrary(load, db, server, log);
const H = makeHandlers(load);
function ask(id, b) {
  reply.length = 0; H[id](s, reader(b.toBytes()));
  check(reply.length === 1 && reply[0][0] === (id === 197 ? 196 : id), 'id ' + id);
  return reply[0][1];
}
const eq = (a, b) => check(JSON.stringify(a) === JSON.stringify(b), JSON.stringify([a, b]).slice(0, 130));
const hdr = () => writer().u8(0);
const u16 = (b, k) => b[k] + b[k + 1] * 256;
const u32 = (b, k) => u16(b, k) + 65536 * u16(b, k + 2);
const keyed = (c = 0x84de) => hdr().u32(0).u8(0).u8(31).u8(1).u16(c).u32(3037);
const category = (c = 13002, off = 0) => hdr().u32(off).u16(c).u8(6).u8(0).u8(31).u8(0).u8(0);
eq(ask(192, hdr().u32(3037).u8(0)), [1, 0, 210, 4, 0, 0]);
for (let i = 192; i <= 199; i++) {
  eq(ask(i, writer()), [0, 151, 0]); eq(ask(i, writer().u8(1).zero(31)), [0, 151, 1]);
  if (i < 198) eq(ask(i, hdr()), [0, 151, 0]);
}
for (const n of [0, 1, 2, 60, 61]) {
  list.splice(0, list.length, ...Array.from({ length: n }, (_, i) => ({ ...sale, id: i + 1 })));
  for (const [id, buf, h, w, at] of [[196, keyed(), 8, 79, 42], [197, category(), 8, 79, 42], [198, hdr(), 3, 63, 30], [199, hdr(), 4, 71, 38]]) {
    const b = ask(id, buf), k = id < 198 ? Math.min(n, 60) : n;
    eq(b.slice(0, 2), [1, 0]); eq(b.length, h + w * k);
    if (id < 198) { eq(u32(b, 2), n); eq(u16(b, 6), k) } else eq(id === 198 ? b[2] : u16(b, 2), k);
    for (let j = 0; j < k; j++) {
      const o = h + j * w;
      eq([u32(b, o), u32(b, o + 4), u32(b, o + 8), u32(b, o + 12), b[o + at - 1], u32(b, o + at + 1), u32(b, o + at + 6)], [j + 1, 0, 5, 10, 72, 3037, 10]);
    }
  }
}
eq(ask(197, category(13006)), [1, 0, 0, 0, 0, 0, 0, 0]);
eq(ask(196, keyed(13006)), [1, 0, 0, 0, 0, 0, 0, 0]);
eq(ask(197, category(13002, 60)).length, 87);
eq(ask(196, hdr().u32(0).u8(0).u8(31).u8(2).u16(0).u32(3037)), [0, 151, 0]);
eq(ask(194, hdr().u32(1).u32(1)), [0, 151, 0]);
eq(ask(195, hdr().u32(10).u32(1).u32(1)), [0, 154, 0]);
// Use the real register, cancel and bid implementations with a single in-memory order.
const mails = [];
Object.assign(modules.inventory, {
  gold: x => x.ch.gold, isEquipment: () => false,
  addGold(x, delta) { x.ch.gold += delta }, sendDelta() { }
});
modules.proto.randomHex = () => 'fixture';
Object.assign(social, {
  tradable: () => true, MAIL_SENDERS: { AUCTION: 'auction' }, pokeMails() { },
  deliverMail: (id, sender, title, payload) => mails.push([id, payload.itemId, payload.count, payload.gold])
});
server.sharedGet = () => true;
let order = null;
db.queryOne = (sql, id, owner) => {
  if (sql.includes('COUNT(*)')) return { n: 0 };
  if (!sql.includes('FROM auctions WHERE id = ?')) throw Error(sql);
  if (!order || order.id !== id || order.state || (sql.includes('AND seller_id') && owner !== order.seller_id)) return null;
  return { ...order };
};
db.exec = (sql, ...a) => {
  if (sql.startsWith('INSERT INTO auctions')) {
    const [, seller_id, seller_name, item_id, count, upgrade, durability, grade, seal, bid, buyout, fee_percent, deposit, , deadline] = a;
    order = { id: 27, state: 0, revision: 0, seller_id, seller_name, item_id, count, upgrade, durability, grade, seal, bid, buyout, fee_percent, deposit, deadline };
  } else if (sql.startsWith('UPDATE auctions SET bidder_id')) {
    eq(a.slice(3, 5), [order.id, order.revision]); order.revision++;
    order.bidder_id = a[0]; order.highest_bid = a[2];
  } else if (sql.startsWith('UPDATE auctions SET state')) {
    eq(a[3], order.id); order.state = a[0];
  } else throw Error(sql);
  return 1;
};
let stock = { itemId: 3037, count: 20 };
s.ch = { id: 88, name: 'seller', gold: 30000, items: { get: (space, slot) => space === 0 && slot === 78 ? stock : null, remove: () => stock = null } };
s.flush = () => { };
const offer = () => hdr().u8(0).u8(78).u32(3037).u32(10).u32(5).u32(100).zero(13);
const cancel = () => hdr().u32(27).u32(0);
const buy = () => hdr().u32(100).u32(27).u32(0);
eq(ask(193, hdr().zero(18)), [0, 150, 0]);
eq(ask(194, cancel()), [0, 151, 0]); eq(ask(195, buy()), [0, 154, 0]);
eq(ask(193, offer()), [1, 0]);
eq([stock.count, s.ch.gold, order.bid, order.buyout], [10, 20000, 5, 100]);
eq(ask(194, cancel()), [1, 0]); eq(ask(194, cancel()), [0, 151, 0]);
eq(ask(193, offer()), [1, 0]); eq([stock, s.ch.gold], [null, 10000]);
eq(ask(195, buy()), [0, 153, 0]);
s.ch = { id: 89, name: 'buyer', gold: 1000 };
eq(ask(195, buy()), [1, 0]); eq(s.ch.gold, 900);
eq(ask(195, buy()), [0, 154, 0]); eq(s.ch.gold, 900);
eq(mails, [[88, 3037, 10, null], [89, 3037, 10, null], [88, null, null, 10095]]);
console.log('PASS ordinary auction 192–199, market rejection, 79/63/71-byte rows and pagination');
{
  const packets = [];
  const libs = { proto: { inDungeon: s => !!s.data.inDungeon, a12Decrypt: x => x }, town: { move() { } }, guild: { sync() { } }, friends: { onEnterGame() { } }, auction: { ensureTimer() { } }, mail: {}, inventory: {} };
  const lookup = k => libs[k];
  libs.social = Function('module', 'require', 'writer', 'db', 'server', 'log', read('lib/social') + '\nreturn module.exports')(
    {}, lookup, writer, { query: () => [] }, {}, { error(...a) { throw Error(a.join()) } });
  const position = handler(37, lookup);
  const player = { ch: { id: 1 }, data: {}, notify: (id, w) => packets.push([id, ...w.toBytes()]) };
  const move = (len = 7) => position(player, reader(Buffer.alloc(len)));
  const login = () => libs.social.onEnterGame(player);
  move(); login(); move(3); player.data.inDungeon = true; move(); player.data.inDungeon = false;
  player.ch.id = 2; move(); eq(packets, []);
  player.ch.id = 1; move(); for (let k = 0; k < 2000; k++)move();
  eq(packets, [[197, 0, 1]]);
  login(); move(); move(); player.ch.id = 2; login(); move(); move();
  eq(packets, [[197, 0, 1], [197, 0, 1], [197, 0, 1]]);
  console.log('PASS first valid town position only, re-selection, switching, no short or dungeon trigger');
}
