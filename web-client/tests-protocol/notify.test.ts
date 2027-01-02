// 下行通知（cls=0）解码器与 scripts-ch12/lib/*.js 的 writer() 顺序对拍。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ByteWriter, ByteReader } from '../src/protocol/codec'
import * as dec from '../src/protocol/notify'

const rd = (u: Uint8Array) => new ByteReader(u)

test('组队 0:3/0:7/0:8/0:9/0:10/0:11/0:26', () => {
  const st = dec.decodePartySelection(rd(new ByteWriter().u8(2).u16(100).u8(1).u16(200).u8(0).toBytes()))
  assert.deepEqual(st, { members: [{ actor: 100, ready: true }, { actor: 200, ready: false }] })

  // t35 RV-01：组队邀请（party.js:278）u16 actor + u8 0 + u32 arg + u16 fatigueUsed + u16 stamina，11 字节
  const inv = dec.decodePartyInvite(rd(new ByteWriter().u16(100).u8(0).u32(7).u16(12).u16(88).toBytes()))
  assert.deepEqual(inv, { type: 0, actor: 100, arg: 7, fatigueUsed: 12, stamina: 88 })
  const inv2 = dec.decodePartyInvite(rd(new ByteWriter().u16(100).u8(0).u32(7).u16(12).toBytes()))
  assert.equal(inv2.stamina, 100)
  // t35 RV-02：组队接受（party.js:327）u16 actor + u8 0 + u32 inviterActor，7 字节
  assert.deepEqual(dec.decodePartyAccepted(rd(new ByteWriter().u16(200).u8(0).u32(100).toBytes())),
    { type: 0, actor: 200, inviterActor: 100 })

  // 0:9 模式 0（全量）：u16 1 + u16 队伍号 + u8 0 + title(0) + u32 0 + cap + 0 + u16 0xFFFF + 0 + 4×(actor,flag) + leader + 0
  const m0 = new ByteWriter().u16(1).u16(9).u8(0).u8(0).u32(0).u8(4).u8(0).u16(0xffff).u8(0)
  m0.u16(100).u8(1).u16(0xffff).u8(0xff).u16(0xffff).u8(0xff).u16(0xffff).u8(0xff)
  m0.u8(0).u8(0)
  const p0 = dec.decodePartyInfo(rd(m0.toBytes()))
  assert.equal(p0.mode, 0)
  assert.equal(p0.partyId, 9)
  assert.equal(p0.capacity, 4)
  assert.equal(p0.leader, 0)
  assert.deepEqual(p0.members[0], { seat: 0, actor: 100, present: true })
  assert.equal(p0.members[1].present, false)

  // 模式 1（仅标题与上限）
  const m1 = new ByteWriter().u16(1).u16(9).u8(1).u8(3).u8(2).u8(0).u16(0xffff).u8(0).toBytes()
  const p1 = dec.decodePartyInfo(rd(m1))
  assert.equal(p1.mode, 1)
  assert.equal(p1.title, 3)
  assert.equal(p1.capacity, 2)
  assert.deepEqual(p1.members, [])

  // 模式 3（解散）：无后续字段
  const p3 = dec.decodePartyInfo(rd(new ByteWriter().u16(1).u16(9).u8(3).toBytes()))
  assert.equal(p3.mode, 3)

  assert.deepEqual(dec.decodePartyKick(rd(new ByteWriter().u8(2).u8(0).toBytes())), { seat: 2 })
  const ips = dec.decodePartyIpInfo(rd(new ByteWriter().u8(1).u16(100).u32(1).u32(2).u16(3).u32(4).u8(1).u32(1400).u8(90).toBytes()))
  assert.deepEqual(ips, [{ actor: 100, innerIp: 1, outerIp: 2, port: 3, accountId: 4, nat: 1, mtu: 1400, stamina: 90 }])
  assert.equal(dec.decodePartyHost(rd(new ByteWriter().u8(2).toBytes())), 2)
})

test('交易 0:15/0:16/0:17/0:18', () => {
  const offer = dec.decodeTradeOffer(rd(new ByteWriter().u16(3).u32(1001).u32(5).u8(7).u16(300).u32(0).u8(0).u16(0).u32(1234).toBytes()))
  assert.deepEqual(offer, { tslot: 3, itemId: 1001, count: 5, upgrade: 7, durability: 300, avgPrice: 1234 })
  assert.deepEqual(dec.decodeTradeClose(rd(new ByteWriter().u8(0).u8(0).toBytes())), { code: 0, reason: 0 })
  assert.deepEqual(dec.decodeTradeState(rd(new ByteWriter().u16(100).u8(2).toBytes())), { actor: 100, state: 2 })
  const done = dec.decodeTradeDone(rd(new ByteWriter().u16(2).u16(3).u16(30).u16(4).u16(31).toBytes()))
  assert.deepEqual(done, [{ tradeSlot: 3, bagSlot: 30 }, { tradeSlot: 4, bagSlot: 31 }])
})

test('决斗 0:41–0:49', () => {
  const roomW = new ByteWriter().u16(1).u16(5).u8(0).lenStrGbk('房').u8(1).u8(2).u16(3).u8(4)
  for (let i = 0; i < 8; i++) roomW.u8(i === 0 ? 1 : 255).u16(i === 0 ? 100 : 0xffff)
  roomW.u8(1).u32(0)
  const rooms = dec.decodePvpRooms(rd(roomW.toBytes()))
  assert.equal(rooms.length, 1)
  assert.equal(rooms[0].id, 5)
  assert.equal(rooms[0].name, '房')
  assert.equal(rooms[0].hasPassword, true)
  assert.equal(rooms[0].seats[0].actor, 100)

  const rs = dec.decodePvpRoomState(rd(new ByteWriter().u16(5).u8(1).u8(2).u16(3).u8(4).u32(9).toBytes()))
  assert.deepEqual(rs, { id: 5, state: 1, host: 2, map: 3, mode: 4, extra: 9 })

  const seatsW = new ByteWriter().u16(5).u8(1).u8(8)
  for (let i = 0; i < 8; i++) seatsW.u8(i).u8(i % 2).u16(i === 0 ? 100 : 0xffff)
  const seats = dec.decodePvpSeats(rd(seatsW.toBytes()))
  assert.equal(seats.seats.length, 8)
  assert.deepEqual(seats.seats[1], { seat: 1, team: 1, actor: 0xffff })

  assert.deepEqual(dec.decodePvpReady(rd(new ByteWriter().u8(1).u8(1).toBytes())), { seat: 1, ready: true })
  assert.deepEqual(dec.decodePvpStart(rd(new ByteWriter().u8(3).u8(2).toBytes())), { map: 3, mode: 2 })
  assert.deepEqual(dec.decodePvpDeath(rd(new ByteWriter().u8(2).u8(255).toBytes())), { seat: 2, killerSeat: 255 })

  const rec = dec.decodePvpRecord(rd(new ByteWriter().u32(10).u32(2).u32(500).u32(0).u32(2000).u8(3).u8(0).toBytes()))
  assert.deepEqual(rec, { wins: 10, losses: 2, exp: 500, lower: 0, upper: 2000, grade: 3 })

  const resW = new ByteWriter().u8(1).u32(50).u8(4).u32(0xfffffffe | 0).u8(1)
  resW.u16(100).u32(900).u8(4).u32(5000).u32(0).u32(2000).u32(3).u32(1)
  resW.u16(100).u16(0xffff).u32(0).u8(1)
  const res = dec.decodePvpResult(rd(resW.toBytes()))
  assert.equal(res.winnerSeat, 1)
  assert.equal(res.winPoint, 50)
  assert.equal(res.expDelta, -2)
  assert.equal(res.rows.length, 1)
  assert.equal(res.rows[0].score, 900)
  assert.equal(res.firstActor, 100)
  assert.equal(res.draw, true)
})

test('好友/黑名单/师徒 0:54/0:55/0:56/0:65/0:130/0:73/0:74/1:82', () => {
  const on = dec.decodeFriendStatus(rd(new ByteWriter().u8(11).lenStrGbk('甲').u8(0).toBytes()), true)
  assert.deepEqual(on, { online: true, channel: 11, name: '甲', blocksMe: false })
  const off = dec.decodeFriendStatus(rd(new ByteWriter().u8(255).lenStrGbk('乙').u8(1).toBytes()), false)
  assert.equal(off.online, false)
  assert.equal(off.blocksMe, true)

  const flW = new ByteWriter().u8(1).u8(11).u8(0).u8(1).fixedGbk('甲', 30).u16(60).u8(0).u8(1).u32(12345).u8(11)
  const list = dec.decodeFriendList(rd(flW.toBytes()))
  assert.equal(list.length, 1)
  assert.equal(list[0].name, '甲')
  assert.equal(list[0].level, 60)
  assert.equal(list[0].characterId, 12345)

  const wh = dec.decodeWhisper(rd(new ByteWriter().u8(1).u8(0).lenStrGbk('甲').u8(1).lenStrGbk('你好').toBytes()))
  assert.deepEqual(wh, { type: 1, error: 0, name: '甲', text: '你好' })
  const mega = dec.decodeMegaphone(rd(new ByteWriter().u8(13).u8(11).u16(100).lenStrGbk('甲').lenStrGbk('公告').toBytes()))
  assert.deepEqual(mega, { type: 13, channel: 11, actor: 100, name: '甲', text: '公告' })

  assert.deepEqual(dec.decodeMentorInvite(rd(new ByteWriter().u16(60).lenStrGbk('甲').toBytes())), { level: 60, name: '甲' })
  assert.deepEqual(dec.decodeMentorResult(rd(new ByteWriter().u8(1).u8(1).u8(60).lenStrGbk('甲').toBytes())),
    { decision: 1, relation: 1, level: 60, name: '甲' })

  const mlW = new ByteWriter().u8(1)
  mlW.u8(255).u8(0).lenStrGbk('').u8(0).u8(0).u32(0).u32(0)
  mlW.u8(1).u8(11).u8(30).lenStrGbk('徒').u8(0).u8(2).u32(100).u32(200)
  const ml = dec.decodeMentorList(rd(mlW.toBytes()))
  assert.equal(ml.master?.channel, 255)
  assert.equal(ml.students.length, 1)
  assert.equal(ml.students[0].name, '徒')
  assert.equal(ml.students[0].expSpan, 200)

  const bl = dec.decodeBlacklist(rd(new ByteWriter().u8(1).u8(1).lenStrGbk('黑').u8(126).u8(0).u8(5).toBytes()))
  assert.equal(bl.ok, true)
  assert.deepEqual(bl.entries, [{ name: '黑', year: 126, month: 0, day: 5 }])
})

test('公会 0:70/0:71/0:59/0:139/0:152/0:153/0:159/0:160/0:161/1:70/1:150', () => {
  const gi = dec.decodeGuildInfo(rd(new ByteWriter().lenStrGbk('会').u8(1).u8(5).u8(1).u16(10).u8(2).u32(100).u8(3).u32(5000).u16(7).u8(0).lenStrGbk('公告').u8(0).u8(0).u32(0).toBytes()))
  assert.deepEqual(gi, { name: '会', isMaster: true, level: 5, levelActive: true, members: 10, points: 100, rank: 3, experience: 5000, skillPoints: 7, message: '公告' })

  assert.deepEqual(dec.decodeGuildCreated(rd(new ByteWriter().u32(7).lenStrGbk('会').toBytes())), { guildId: 7, name: '会' })
  const left = dec.decodeGuildMemberLeft(rd(new ByteWriter().u32(7).u32(99).u8(1).lenStrGbk('会').lenStrGbk('甲').toBytes()))
  assert.deepEqual(left, { guildId: 7, characterId: 99, action: 1, guildName: '会', name: '甲' })
  assert.equal(dec.decodeGuildGrade(rd(new ByteWriter().u8(2).toBytes())), 2)
  assert.equal(dec.decodeGuildMessage(rd(new ByteWriter().lenStrGbk('公告').toBytes())), '公告')
  assert.deepEqual(dec.decodeGuildInvitation(rd(new ByteWriter().lenStrGbk('会').lenStrGbk('甲').toBytes())), { guildName: '会', inviterName: '甲' })
  assert.deepEqual(dec.decodeGuildInvitationResult(rd(new ByteWriter().u8(1).lenStrGbk('甲').toBytes())), { decision: 1, name: '甲' })
  assert.deepEqual(dec.decodeGuildInvitationResult(rd(new ByteWriter().u8(0).toBytes())), { decision: 0, name: '' })
  assert.equal(dec.decodeGuildDelegated(rd(new ByteWriter().lenStrGbk('乙').toBytes())), '乙')

  const pageW = new ByteWriter().u8(1).u32(7).lenStrGbk('会').u32(100).u16(2).u8(2)
  pageW.lenStrGbk('甲').lenStrGbk('备注').u16(60).u8(0).u8(1).u8(11).u8(0).u8(0).u8(1).u32(0)
  pageW.lenStrGbk('乙').lenStrGbk('').u16(50).u8(1).u8(2).u8(255).u8(0).u8(0).u8(0).u32(0)
  const page = dec.decodeGuildMembers(rd(pageW.toBytes()), 70)
  assert.deepEqual(page, {
    cmd: 70, guildId: 7, guildName: '会', points: 100, totalMembers: 2, append: false,
    members: [
      { name: '甲', memo: '备注', level: 60, job: 0, growByte: 1, channel: 11, grade: 1 },
      { name: '乙', memo: '', level: 50, job: 1, growByte: 2, channel: 255, grade: 0 },
    ],
  })
  // 续页 1:151：无名字/积分/总数
  const nextW = new ByteWriter().u8(1).u32(7).u8(1).lenStrGbk('丙').lenStrGbk('').u16(40).u8(0).u8(1).u8(11).u8(0).u8(0).u8(0).u32(0)
  const next = dec.decodeGuildMembers(rd(nextW.toBytes()), 151)
  assert.equal(next.append, true)
  assert.equal(next.members[0].name, '丙')
})

test('拍卖行 1:196/1:198/1:199 与 1:192', () => {
  // 物品块（auction.writeItem）：u8 封印 + u32 物品 + u8 强化 + u32 数量 + u16 耐久 + u32 0 + u8 0 + u16 0 + 4×u32 0
  const itemBlock = (w: ByteWriter, itemId: number) => {
    w.u8(0).u32(itemId).u8(1).u32(5).u16(300).u32(0).u8(0).u16(0).u32(0).u32(0).u32(0).u32(0)
  }
  // search：{1, u32 total, u16 count, row：u64 id(lo,hi) + u32 当前价 + u32 一口价 + u32 0xFFFFFFFF + 21B 名 + u8 小时 + 物品块 + u32 0}
  const sW = new ByteWriter().u8(1).u32(5).u16(1)
  sW.u32(42).u32(0).u32(100).u32(200).u32(0xffffffff).fixedGbk('卖家', 21).u8(12)
  itemBlock(sW, 1001)
  sW.u32(0)
  const sl = dec.decodeAuctionList(rd(sW.toBytes()), 'search')
  assert.equal(sl.ok, true)
  assert.equal(sl.total, 5)
  assert.equal(sl.rows.length, 1)
  assert.deepEqual(sl.rows[0], {
    auctionId: 42, price: 100, buyout: 200, sellerName: '卖家', highestBid: 0, hoursLeft: 12,
    item: { seal: false, itemId: 1001, upgrade: 1, count: 5, durability: 300 },
  })

  // mine：{1, u8 数, 行：u64 + u32 + u32 + 13B 名 + u8 小时 + 物品块}
  const mW = new ByteWriter().u8(1).u8(1)
  mW.u32(43).u32(0).u32(110).u32(220).fixedGbk('我', 13).u8(24)
  itemBlock(mW, 1002)
  const ml = dec.decodeAuctionList(rd(mW.toBytes()), 'mine')
  assert.equal(ml.rows.length, 1)
  assert.equal(ml.rows[0].auctionId, 43)
  assert.equal(ml.rows[0].sellerName, '我')
  assert.equal(ml.rows[0].hoursLeft, 24)

  // bids：{1, u16 数, 行：u64 + u32 + u32 + 13B 名 + u32 最高价 + u32 0 + u8 小时 + 物品块}
  const bW = new ByteWriter().u8(1).u16(1)
  bW.u32(44).u32(0).u32(120).u32(240).fixedGbk('卖', 13).u32(130).u32(0).u8(5)
  itemBlock(bW, 1003)
  const bl = dec.decodeAuctionList(rd(bW.toBytes()), 'bids')
  assert.equal(bl.rows[0].highestBid, 130)
  assert.equal(bl.total, 1)

  assert.deepEqual(dec.decodeAuctionAverage(rd(new ByteWriter().u8(1).u32(999).toBytes())), { ok: true, price: 999 })
  assert.equal(dec.decodeAuctionServiceState(rd(new ByteWriter().u8(1).toBytes())), true)
})

test('个人商店 1:86/1:85/0:81/0:82/0:83', () => {
  const br = dec.decodePrivateStoreBrowse(rd(new ByteWriter().u8(1).u16(100).u8(1).u16(3).u32(500).u32(1001).u32(2).u8(1).u16(300).u32(0).u8(0).u16(0).toBytes()))
  assert.equal(br.ok, true)
  assert.equal(br.sellerActor, 100)
  assert.deepEqual(br.listings, [{ slot: 3, price: 500, itemId: 1001, count: 2, upgrade: 1, durability: 300, enchant: 0, amplifyType: 0, amplifyValue: 0 }])
  const brFail = dec.decodePrivateStoreBrowse(rd(new ByteWriter().u8(0).u8(3).toBytes()))
  assert.deepEqual([brFail.ok, brFail.error], [false, 3])

  const bought = dec.decodePrivateStoreBuy(rd(new ByteWriter().u8(1).u32(1).u32(2).u32(3).u16(4).u32(5).u32(6).u8(7).u16(8).u32(9).u8(10).u16(11).toBytes()))
  assert.deepEqual(bought, { ok: true, error: 0, gold: 1, winPoint: 2, cera: 3, slot: 4, itemId: 5, count: 6, upgrade: 7, durability: 8, enchant: 9, amplifyType: 10, amplifyValue: 11 })
  const sold = dec.decodeStoreSold(rd(new ByteWriter().u8(1).u32(1000).u32(77).u16(3).u32(2).lenStrGbk('买家').u32(500).u32(0).toBytes()))
  assert.equal(sold.itemId, 77)
  assert.equal(sold.buyerName, '买家')
  assert.equal(sold.amount, 500)
  assert.deepEqual(dec.decodeStoreStock(rd(new ByteWriter().u16(3).u32(0).toBytes())), { slot: 3, left: 0 })
  assert.deepEqual(dec.decodeStoreTitle(rd(new ByteWriter().u16(100).lenStrGbk('摊').toBytes())), { actor: 100, title: '摊' })
  assert.equal(dec.decodeStoreTitle(rd(new ByteWriter().u16(100).u32(0).toBytes())).title, '')
})

test('物品/商城/副职业/好感/塔/祭坛/结算/系统', () => {
  const locks = dec.decodeItemLockList(rd(new ByteWriter().u16(1).u8(0).u16(5).u8(1).u32(0).toBytes()))
  assert.deepEqual(locks, [{ space: 0, slot: 5, locked: true, unlockSeconds: 0 }])
  assert.deepEqual(dec.decodeCashShopStatus(rd(new ByteWriter().u16(2).u8(4).u32(100).toBytes())), { kind: 4, remainSeconds: 100, cargoCapacity: 0 })
  assert.deepEqual(dec.decodeCashShopStatus(rd(new ByteWriter().u16(7).u16(120).toBytes())), { kind: 7, remainSeconds: 0, cargoCapacity: 120 })
  const ex = dec.decodeExpertInfo(rd(new ByteWriter().u8(1).u8(2).u32(3).u32(400).u8(2).u32(10).u32(20).toBytes()))
  assert.deepEqual(ex, { giveups: 1, expertJob: 2, machineLevel: 3, endurance: 400, recipes: [10, 20] })
  assert.deepEqual(dec.decodeDisjointStoreInfo(rd(new ByteWriter().u16(100).lenStrGbk('店').u32(50).u16(1).u16(2).toBytes())),
    { actor: 100, title: '店', fee: 50, x: 1, y: 2 })
  assert.equal(dec.decodeDisjointStoreClosed(rd(new ByteWriter().u16(100).toBytes())), 100)
  assert.deepEqual(dec.decodeSharedEffect(rd(new ByteWriter().u16(100).u32(7).toBytes())), { actor: 100, itemId: 7 })
  assert.deepEqual(dec.decodeNpcFavor(rd(new ByteWriter().u16(1).u16(10).u16(50).toBytes())), [{ npc: 10, favor: 50 }])
  assert.deepEqual(dec.decodeNpcMood(rd(new ByteWriter().u16(1).u16(10).u8(0).toBytes())), [10])
  const ss = dec.decodeSecretShop(rd(new ByteWriter().u32(1).u32(77).u8(1).u32(100).u32(5).u32(88).u32(2).u8(0).toBytes()))
  assert.deepEqual(ss, [{ itemId: 77, type: 1, price: 100, limit: 5, material: 88, materialCount: 2 }])

  assert.deepEqual(dec.decodeTowerInfo(rd(new ByteWriter().u32(9000).u16(50).u8(0).toBytes())), { dungeonId: 9000, totalFloors: 50 })
  const tfW = new ByteWriter().u16(5).u32(1).u16(2).u8(1).u32(9).u16(11).u16(12).u8(60).u8(1).u8(0).u8(0).u8(0)
  const tf = dec.decodeTowerFloor(rd(tfW.toBytes()))
  assert.equal(tf.floor, 5)
  assert.deepEqual(tf.monsters, [{ spawnIndex: 9, objId: 11, monsterId: 12, level: 60, kind: 1 }])

  const trW = new ByteWriter().u32(1000).u32(5).u8(1).u32(1).u8(1)
  trW.lenStrGbk('甲').u8(0).u8(1).u32(0).u8(0).u8(0).u32(0).u8(0).u8(0).u32(0).u8(0).u8(0).u16(5).u32(1000).u32(1)
  for (let i = 0; i < 5; i++) trW.u32(0).u8(0).u8(0).u32(0).u8(0).u8(0).u32(0).u8(0).u8(0).u32(0).u8(0).u8(0).u16(0).u32(0).u32(0)
  const tr = dec.decodeTowerRanking(rd(trW.toBytes()))
  assert.equal(tr.elapsed, 1000)
  assert.equal(tr.floor, 5)
  assert.equal(tr.entries.length, 6)
  assert.equal(tr.entries[0].name, '甲')

  const rw = dec.decodeTowerReward(rd(new ByteWriter().u32(100).u8(1).u32(7).u32(2).u8(0).u8(0).u8(0).toBytes()))
  assert.deepEqual(rw, { exp: 100, cards: [{ itemId: 7, addInfo: 2 }] })
  assert.equal(dec.decodeTowerEplp(rd(new ByteWriter().u8(1).toBytes())), true)

  const ar = dec.decodeAltarResult(rd(new ByteWriter().u32(1).u32(2).u32(3).u32(4).u32(5).u32(6).toBytes()))
  assert.deepEqual(ar, { time: 1, rounds: 2, bestTime: 3, bestRound: 4, maxRounds: 5, exp: 6 })
  const ai = dec.decodeAltarItems(rd(new ByteWriter().u8(3).u8(15).u8(1).u32(7).u32(2).u8(0).u8(0).u8(0).toBytes()))
  assert.equal(ai.rounds, 3)
  assert.deepEqual(ai.seats[0], [{ itemId: 7, addInfo: 2 }])
  assert.equal(ai.seats.length, 4)
  const asp = dec.decodeAltarSpawn(rd(new ByteWriter().u16(1).u8(19).u16(1).u16(2).u8(0).u8(60).u16(100).u16(200).u16(300).u16(0).u16(5000).toBytes()))
  assert.equal(asp.monsters.length, 1)
  assert.deepEqual(asp.monsters[0], { attr: 19, uid: 1, monsterId: 2, kind: 0, level: 60, scale: 100, x: 200, y: 300, z: 0 })
  assert.equal(asp.interval, 5000)
  assert.deepEqual(dec.decodeAltarStartMap(rd(new ByteWriter().u8(1).u8(2).u32(3).u8(0).u8(1).u16(61000).u8(0).u8(0).u8(0).toBytes())),
    { x: 1, y: 2, seed: 3, hellDiff: 0, mode: 1, mapId: 61000 })
  assert.equal(dec.decodeAltarCountdown(rd(new ByteWriter().u8(2).u32(5000).toBytes())).countdownMs, 5000)
  assert.deepEqual(dec.decodeAltarCrazy(rd(new ByteWriter().u32(7).u8(19).toBytes())), { monsterId: 7, attr: 19 })

  assert.deepEqual(dec.decodePlayResult(rd(new ByteWriter().u8(99).u32(123456).u8(5).u8(80).toBytes())),
    { rankByte: 99, clearMs: 123456, timeBonus: 5, rawScore: 80 })
  const dn = dec.decodeDropNotice(rd(new ByteWriter().u16(100).i16(-5).i16(6).u16(7).u32(1001).u8(2).u32(3).u16(300).u32(0).u8(0).u16(0).u32(0).toBytes()))
  assert.deepEqual(dn, { actorId: 100, x: -5, y: 6, obj: 7, itemId: 1001, upgrade: 2, count: 3, durability: 300, enchant: 0, amplifyType: 0, amplifyValue: 0 })
  assert.deepEqual(dec.decodeStoryPause(rd(new ByteWriter().u16(100).u8(1).toBytes())), { actorId: 100, pause: true })

  const go = dec.decodeGameOptions(rd(new ByteWriter().u32(48).bytes(new Uint8Array(48).fill(1)).u32(4).bytes([1, 2, 3, 4]).u32(0).u32(0).toBytes()))
  assert.equal(go.options.length, 48)
  assert.deepEqual(Array.from(go.keyBindings), [1, 2, 3, 4])
  const ga = dec.decodeGmAuth(rd(new ByteWriter().u8(1).u32(2).u32(3).fixedGbk('tok', 32).toBytes()))
  assert.deepEqual(ga, { isGm: true, accountId: 2, characterId: 3, token: 'tok' })
  assert.deepEqual(dec.decodeGmQueryAccount(rd(new ByteWriter().u32(2).lenStrGbk('甲').toBytes())), { accountId: 2, name: '甲' })
  assert.deepEqual(dec.decodeGmQueryAccount(rd(new ByteWriter().u32(0xffffffff).toBytes())), { accountId: 0xffffffff, name: '' })
  assert.equal(dec.decodeFreeCoinEligibility(rd(new ByteWriter().u8(0).toBytes())), true)
  assert.equal(dec.decodeFreeCoinEligibility(rd(new ByteWriter().u8(1).toBytes())), false)
})

// ---- t35 RV-01 / RV-07：0:7 真实交易邀请体（trade.js:60）与组队体逐字节对拍 ----
test('0:7 邀请两体：type=0 组队（11 字节）与 type=1 交易（10 字节，u32 createdAt）', () => {
  // trade.js:60 → writer().u16(actor).u8(1).u32(arg).u32(createdAt)
  const tradeBody = new ByteWriter().u16(0x1234).u8(1).u32(0x01020304).u32(0x6b31a1c0).toBytes()
  assert.equal(tradeBody.length, 11) // u16 + u8 + u32 + u32
  const ti = dec.decodePartyInvite(rd(tradeBody))
  assert.equal(ti.type, 1)
  assert.equal(ti.actor, 0x1234)
  assert.equal(ti.arg, 0x01020304)
  assert.equal(ti.createdAt, 0x6b31a1c0)
  assert.equal(ti.fatigueUsed, 0) // 交易体没有疲劳/健康度字段，不把 createdAt 误读成它们
  assert.equal(ti.stamina, 0)

  // party.js:278 → writer().u16(actor).u8(0).u32(arg).u16(fatigueUsed).u16(stamina)
  const partyBody = new ByteWriter().u16(0x1234).u8(0).u32(0x01020304).u16(0x0102).u16(0x0064).toBytes()
  assert.equal(partyBody.length, 11)
  const pi = dec.decodePartyInvite(rd(partyBody))
  assert.equal(pi.type, 0)
  assert.equal(pi.actor, 0x1234)
  assert.equal(pi.arg, 0x01020304)
  assert.equal(pi.fatigueUsed, 0x0102)
  assert.equal(pi.stamina, 0x0064)
  assert.equal(pi.createdAt, undefined)

  // createdAt 低位为 0 时也不能被启发式误判：type 才是唯一依据
  const ti0 = dec.decodePartyInvite(rd(new ByteWriter().u16(7).u8(1).u32(0).u32(0).toBytes()))
  assert.equal(ti0.type, 1)
  assert.equal(ti0.createdAt, 0)
  const ti1 = dec.decodePartyInvite(rd(new ByteWriter().u16(7).u8(1).u32(0).u32(1).toBytes()))
  assert.equal(ti1.createdAt, 1)
  const ti65k = dec.decodePartyInvite(rd(new ByteWriter().u16(7).u8(1).u32(0).u32(65536).toBytes()))
  assert.equal(ti65k.createdAt, 65536)
})

// ---- t35 RV-02 / RV-07：0:8 真实交易接受体（trade.js beginPeer）与组队体逐字节对拍 ----
test('0:8 接受两体：type=0 组队（7 字节）与 type=1 交易（12 字节，arg + u8 0 + u32 createdAt）', () => {
  // trade.js beginPeer → writer().u16(accepter.actor).u8(1).u32(arg).u8(0).u32(created)
  const accBody = new ByteWriter().u16(0x1234).u8(1).u32(0x01020304).u8(0).u32(0x6b31a1c0).toBytes()
  assert.equal(accBody.length, 12)
  const ta = dec.decodePartyAccepted(rd(accBody))
  assert.equal(ta.type, 1)
  assert.equal(ta.actor, 0x1234)
  assert.equal(ta.inviterActor, 0)
  assert.equal(ta.arg, 0x01020304)
  assert.equal(ta.createdAt, 0x6b31a1c0)
  const after = new ByteReader(accBody)
  dec.decodePartyAccepted(after)
  assert.equal(after.remaining(), 0) // 12 字节全部消费

  // party.js:327 → writer().u16(actor).u8(0).u32(pending.actor)
  const pAcc = new ByteWriter().u16(0x1234).u8(0).u32(0x00000064).toBytes()
  assert.equal(pAcc.length, 7)
  const pa = dec.decodePartyAccepted(rd(pAcc))
  assert.equal(pa.type, 0)
  assert.equal(pa.actor, 0x1234)
  assert.equal(pa.inviterActor, 100)
  assert.equal(pa.arg, undefined)
  assert.equal(pa.createdAt, undefined)
})
