// 分发器单测：验证 dispatchProtocolNotify / dispatchProtocolReply 的回调接线与错误码分支。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ByteWriter, ByteReader } from '../src/protocol/codec'
import { dispatchProtocolNotify, dispatchProtocolReply, isProtocolReplyId } from '../src/protocol/dispatch'
import { ProtocolDispatcher } from '../src/protocol/index'
import type { ProtocolCallbacks } from '../src/protocol/callbacks'
import type {
  AltarItems, AuctionList, FriendListEntry, GuildMembersPage, ItemLockListEntry, PartyInfo,
  PlayResult, PvpResult, TradeOffer,
} from '../src/protocol/types'
import { PRIORITY_P0, PRIORITY_P1, PRIORITY_P2 } from '../src/protocol/ids'

test('0:9 组队信息 → onPartyInfo；0:56 好友列表 → onFriendList；0:41 → onPvpRooms', () => {
  const seen: string[] = []
  let party: PartyInfo | undefined
  let friends: FriendListEntry[] | undefined
  let pvpRooms: unknown
  const cb: ProtocolCallbacks = {
    onPartyInfo: (i) => { party = i; seen.push('party') },
    onFriendList: (l) => { friends = l; seen.push('friends') },
    onPvpRooms: (r) => { pvpRooms = r; seen.push('pvp') },
  }
  const partyBody = new ByteWriter().u16(1).u16(3).u8(0).u8(1).u8(4).u8(0).u16(0xffff).u8(0)
    .u16(100).u8(1).u16(200).u8(1).u16(0xffff).u8(0xff).u16(0xffff).u8(0xff).u8(0).u8(0).toBytes()
  assert.equal(dispatchProtocolNotify(cb, 9, new ByteReader(partyBody)), true)
  assert.equal(party?.capacity, 4)
  assert.equal(party?.members[1].actor, 200)
  assert.equal(party?.leader, 0)

  const fl = new ByteWriter().u8(1).u8(11).u8(0).u8(1).fixedGbk('甲', 30).u16(60).u8(0).u8(1).u32(9).u8(11).toBytes()
  assert.equal(dispatchProtocolNotify(cb, 56, new ByteReader(fl)), true)
  assert.equal(friends?.length, 1)
  assert.equal(friends?.[0].name, '甲')

  const rooms = new ByteWriter().u16(0).toBytes()
  assert.equal(dispatchProtocolNotify(cb, 41, new ByteReader(rooms)), true)
  assert.deepEqual(pvpRooms, [])
  assert.deepEqual(seen, ['party', 'friends', 'pvp'])
})

test('0:34 通关结算 → onPlayResult；0:49 请求成绩 → onPvpReportRequest；0:65 私聊 → onWhisper；0:130 喇叭 → onMegaphone', () => {
  let pr: PlayResult | undefined
  let reportReq = 0
  let whisper: unknown
  let mega: unknown
  const cb: ProtocolCallbacks = {
    onPlayResult: (p) => { pr = p },
    onPvpReportRequest: () => { reportReq++ },
    onWhisper: (w) => { whisper = w },
    onMegaphone: (m) => { mega = m },
  }
  dispatchProtocolNotify(cb, 34, new ByteReader(new ByteWriter().u8(95).u32(1000).u8(1).u8(88).toBytes()))
  assert.deepEqual(pr, { rankByte: 95, clearMs: 1000, timeBonus: 1, rawScore: 88 })
  dispatchProtocolNotify(cb, 49, new ByteReader(new Uint8Array(0)))
  assert.equal(reportReq, 1)
  dispatchProtocolNotify(cb, 65, new ByteReader(new ByteWriter().u8(1).u8(0).lenStrGbk('甲').u8(1).lenStrGbk('hi').toBytes()))
  assert.deepEqual(whisper, { type: 1, error: 0, name: '甲', text: 'hi' })
  dispatchProtocolNotify(cb, 130, new ByteReader(new ByteWriter().u8(13).u8(11).u16(1).lenStrGbk('甲').lenStrGbk('公告').toBytes()))
  assert.ok(mega)
})

test('0:225 按祭坛 START_MAP 解码（A12：0:225 不再是 ROOM_CLEAR_GATE）', () => {
  let map: unknown
  const cb: ProtocolCallbacks = { onAltarStartMap: (m) => { map = m } }
  const body = new ByteWriter().u8(2).u8(3).u32(77).u8(0).u8(1).u16(61000).u8(0).u8(0).u8(0).toBytes()
  assert.equal(dispatchProtocolNotify(cb, 225, new ByteReader(body)), true)
  assert.deepEqual(map, { x: 2, y: 3, seed: 77, hellDiff: 0, mode: 1, mapId: 61000 })
})

test('0:270 → onItemLockList；0:222 → onAltarResult；0:223 → onAltarItems；0:229 → onAltarCountdown', () => {
  let locks: ItemLockListEntry[] | undefined
  let items: AltarItems | undefined
  let countdown: unknown
  let result: unknown
  const cb: ProtocolCallbacks = {
    onItemLockList: (l) => { locks = l },
    onAltarItems: (i) => { items = i },
    onAltarCountdown: (c) => { countdown = c },
    onAltarResult: (r) => { result = r },
  }
  dispatchProtocolNotify(cb, 270, new ByteReader(new ByteWriter().u16(1).u8(0).u16(3).u8(1).u32(0).toBytes()))
  assert.deepEqual(locks, [{ space: 0, slot: 3, locked: true, unlockSeconds: 0 }])
  dispatchProtocolNotify(cb, 223, new ByteReader(new ByteWriter().u8(2).u8(15).u8(0).u8(0).u8(0).u8(0).toBytes()))
  assert.equal(items?.rounds, 2)
  dispatchProtocolNotify(cb, 229, new ByteReader(new ByteWriter().u8(1).u32(5000).toBytes()))
  assert.deepEqual(countdown, { round: 1, countdownMs: 5000 })
  dispatchProtocolNotify(cb, 222, new ByteReader(new ByteWriter().u32(1).u32(2).u32(3).u32(4).u32(5).u32(6).toBytes()))
  assert.deepEqual(result, { time: 1, rounds: 2, bestTime: 3, bestRound: 4, maxRounds: 5, exp: 6 })
})

test('0:4 服用 A12Callbacks 既有 onStamina；未识别下行返回 false 且不抛异常', () => {
  let stamina = -1
  const cb = { onStamina: (v: number) => { stamina = v } } as ProtocolCallbacks
  assert.equal(dispatchProtocolNotify(cb, 4, new ByteReader(new ByteWriter().u8(77).toBytes())), true)
  assert.equal(stamina, 77)
  assert.equal(dispatchProtocolNotify(cb, 9999, new ByteReader(new Uint8Array(0))), false)
})

test('1:x 回包：组队 10/11/12/13/14/131', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onPartyInviteResult: (ok, err, type) => log.push(`invite:${ok}:${err}:${type}`),
    onPartyRespondResult: (ok, err, type, actor) => log.push(`respond:${ok}:${err}:${type}:${actor}`),
    onPartySetResult: (ok, err) => log.push(`set:${ok}:${err}`),
    onPartyLeaveResult: (ok, err) => log.push(`leave:${ok}:${err}`),
    onPartyKickResult: (ok, err) => log.push(`kick:${ok}:${err}`),
    onPartyHostResult: (ok, err) => log.push(`host:${ok}:${err}`),
  }
  dispatchProtocolReply(cb, 10, new ByteReader(new ByteWriter().u8(1).toBytes()))
  assert.equal(log[0], 'invite:true:0:-1')
  dispatchProtocolReply(cb, 10, new ByteReader(new ByteWriter().u8(0).u8(4).u8(0).toBytes()))
  assert.equal(log[1], 'invite:false:4:0')
  // 11 接受：{1, u16 actor, u8 type, u8 0}
  dispatchProtocolReply(cb, 11, new ByteReader(new ByteWriter().u8(1).u16(100).u8(0).u8(0).toBytes()))
  assert.equal(log[2], 'respond:true:0:0:100')
  // 11 拒绝：{0, 0, 0}
  dispatchProtocolReply(cb, 11, new ByteReader(new ByteWriter().u8(0).u8(0).u8(0).toBytes()))
  assert.equal(log[3], 'respond:false:0:0:0')
  dispatchProtocolReply(cb, 12, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 12, new ByteReader(new ByteWriter().u8(0).u8(8).toBytes()))
  dispatchProtocolReply(cb, 13, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 14, new ByteReader(new ByteWriter().u8(0).u8(8).toBytes()))
  dispatchProtocolReply(cb, 131, new ByteReader(new ByteWriter().u8(1).toBytes()))
  assert.deepEqual(log.slice(4), ['set:true:0', 'set:false:8', 'leave:true:0', 'kick:false:8', 'host:true:0'])
})

test('1:x 回包：交易 26、决斗 54 成功带 8 字节 ready 列表、其余决斗失败码', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onTradeStateResult: (ok, err) => log.push(`trade:${ok}:${err}`),
    onPvpReply: (id, ok, err, detail) => log.push(`pvp:${id}:${ok}:${err}:${detail?.ready ? detail.ready.length : 0}`),
  }
  dispatchProtocolReply(cb, 26, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 26, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  assert.deepEqual(log, ['trade:true:0', 'trade:false:19'])
  log.length = 0
  dispatchProtocolReply(cb, 54, new ByteReader(new ByteWriter().u8(1).bytes([1, 0, 1, 0, 0, 0, 0, 0]).toBytes()))
  dispatchProtocolReply(cb, 54, new ByteReader(new ByteWriter().u8(0).u8(6).toBytes()))
  dispatchProtocolReply(cb, 56, new ByteReader(new ByteWriter().u8(0).u8(22).toBytes()))
  dispatchProtocolReply(cb, 61, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  assert.deepEqual(log, ['pvp:54:true:0:8', 'pvp:54:false:6:0', 'pvp:56:false:22:0', 'pvp:61:false:19:0'])
})

test('1:x 回包：63 好友成功/失败；128/129 黑名单；130 列表；273 表情；80/81 师徒', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onFriendAddResult: (ok, err, e) => log.push(`addfriend:${ok}:${err}:${e?.name ?? ''}`),
    onFriendRemoveResult: (ok, err, n) => log.push(`rmfriend:${ok}:${err}:${n}`),
    onBlacklistResult: (cmd, ok, err, n) => log.push(`bl:${cmd}:${ok}:${err}:${n}`),
    onBlacklistList: (l) => log.push(`bllist:${l.length}`),
    onEmotionResult: (ok, err, e) => log.push(`emo:${ok}:${err}:${e}`),
    onMentorReplyResult: (ok, err, rel, lv, n) => log.push(`mreply:${ok}:${err}:${rel}:${lv}:${n}`),
    onMentorSecedeResult: (ok, err, n) => log.push(`msecede:${ok}:${err}:${n}`),
  }
  dispatchProtocolReply(cb, 63, new ByteReader(new ByteWriter().u8(1).lenStrGbk('甲').u8(60).u8(0).u8(1).u32(12345).u8(11).u8(11).toBytes()))
  dispatchProtocolReply(cb, 63, new ByteReader(new ByteWriter().u8(0).u8(4).toBytes()))
  dispatchProtocolReply(cb, 64, new ByteReader(new ByteWriter().u8(1).lenStrGbk('甲').toBytes()))
  dispatchProtocolReply(cb, 64, new ByteReader(new ByteWriter().u8(0).u8(21).toBytes()))
  dispatchProtocolReply(cb, 128, new ByteReader(new ByteWriter().u8(1).lenStrGbk('甲').toBytes()))
  dispatchProtocolReply(cb, 129, new ByteReader(new ByteWriter().u8(0).u8(75).toBytes()))
  dispatchProtocolReply(cb, 130, new ByteReader(new ByteWriter().u8(1).u8(1).lenStrGbk('甲').u8(126).u8(0).u8(1).toBytes()))
  dispatchProtocolReply(cb, 273, new ByteReader(new ByteWriter().u8(1).u16(5).toBytes()))
  dispatchProtocolReply(cb, 273, new ByteReader(new ByteWriter().u8(0).u8(1).toBytes()))
  dispatchProtocolReply(cb, 80, new ByteReader(new ByteWriter().u8(1).u8(1).u8(60).lenStrGbk('甲').toBytes()))
  dispatchProtocolReply(cb, 81, new ByteReader(new ByteWriter().u8(0).lenStrGbk('甲').u8(21).toBytes()))
  assert.deepEqual(log, [
    'addfriend:true:0:甲', 'addfriend:false:4:', 'rmfriend:true:0:甲', 'rmfriend:false:21:',
    'bl:128:true:0:甲', 'bl:129:false:75:', 'bllist:1', 'emo:true:0:5', 'emo:false:1:0',
    'mreply:true:0:1:60:甲', 'msecede:false:21:甲',
  ])
})

test('1:x 回包：公会发现 1:70/1:150/1:149/1:151，1:71/76/161/162/164/165 通用结果，136/163/166/167', () => {
  let page: GuildMembersPage | undefined
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onGuildMembers: (p) => { page = p },
    onGuildSimpleResult: (id, ok, err) => log.push(`simple:${id}:${ok}:${err}`),
    onGuildGradeResult: (r) => log.push(`grade:${r.ok}:${r.error}:${r.name}:${r.grade}`),
    onGuildSecedeResult: (r) => log.push(`secede:${r.ok}:${r.error}:${r.action}:${r.guildName}:${r.name}`),
    onGuildCheckResult: (kind, ok, err) => log.push(`check:${kind}:${ok}:${err}`),
  }
  dispatchProtocolReply(cb, 70, new ByteReader(new ByteWriter().u8(1).u32(7).lenStrGbk('会').u32(1).u16(1).u8(0).toBytes()))
  assert.equal(page?.guildName, '会')
  dispatchProtocolReply(cb, 76, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 71, new ByteReader(new ByteWriter().u8(0).u8(31).toBytes()))
  dispatchProtocolReply(cb, 136, new ByteReader(new ByteWriter().u8(1).u8(0).lenStrGbk('甲').u8(2).toBytes()))
  dispatchProtocolReply(cb, 136, new ByteReader(new ByteWriter().u8(0).u8(36).toBytes()))
  dispatchProtocolReply(cb, 163, new ByteReader(new ByteWriter().u8(1).u8(1).lenStrGbk('会').lenStrGbk('甲').toBytes()))
  dispatchProtocolReply(cb, 163, new ByteReader(new ByteWriter().u8(0).u8(87).toBytes()))
  dispatchProtocolReply(cb, 166, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 167, new ByteReader(new ByteWriter().u8(0).u8(111).toBytes()))
  assert.deepEqual(log, [
    'simple:76:true:0', 'simple:71:false:31', 'grade:true:0:甲:2', 'grade:false:36::0',
    'secede:true:0:1:会:甲', 'secede:false:87:0::', 'check:name:true:0', 'check:address:false:111',
  ])
})

test('1:x 回包：拍卖 192/193/194/195/196/198/199', () => {
  const log: string[] = []
  let list: AuctionList | undefined
  const cb: ProtocolCallbacks = {
    onAuctionAverage: (p) => log.push(`avg:${p}`),
    onAuctionActionResult: (op, ok, err) => log.push(`act:${op}:${ok}:${err}`),
    onAuctionRows: (l) => { list = l; log.push(`rows:${l.kind}:${l.ok}:${l.total}:${l.rows.length}`) },
  }
  dispatchProtocolReply(cb, 192, new ByteReader(new ByteWriter().u8(1).u32(1234).toBytes()))
  dispatchProtocolReply(cb, 193, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 194, new ByteReader(new ByteWriter().u8(0).u8(151).toBytes()))
  dispatchProtocolReply(cb, 195, new ByteReader(new ByteWriter().u8(0).u8(155).toBytes()))
  dispatchProtocolReply(cb, 196, new ByteReader(new ByteWriter().u8(1).u32(0).u16(0).toBytes()))
  dispatchProtocolReply(cb, 198, new ByteReader(new ByteWriter().u8(1).u8(0).toBytes()))
  dispatchProtocolReply(cb, 199, new ByteReader(new ByteWriter().u8(1).u16(0).toBytes()))
  assert.deepEqual(log, [
    'avg:1234', 'act:regist:true:0', 'act:cancel:false:151', 'act:bid:false:155',
    'rows:search:true:0:0', 'rows:mine:true:0:0', 'rows:bids:true:0:0',
  ])
  assert.equal(list?.kind, 'bids')
})

test('1:x 回包：个人商店 85/86/87/88/89/90', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onPrivateStoreBought: (r) => log.push(`bought:${r.ok}:${r.error}:${r.itemId}:${r.count}`),
    onStoreBrowse: (b) => log.push(`browse:${b.ok}:${b.error}:${b.sellerActor}:${b.listings.length}`),
    onPrivateStoreActionResult: (id, ok, err) => log.push(`act:${id}:${ok}:${err}`),
  }
  dispatchProtocolReply(cb, 85, new ByteReader(new ByteWriter().u8(1).u32(1).u32(2).u32(3).u16(4).u32(5).u32(6).u8(7).u16(8).u32(9).u8(10).u16(11).toBytes()))
  dispatchProtocolReply(cb, 85, new ByteReader(new ByteWriter().u8(0).u8(57).toBytes()))
  dispatchProtocolReply(cb, 86, new ByteReader(new ByteWriter().u8(1).u16(100).u8(0).toBytes()))
  dispatchProtocolReply(cb, 86, new ByteReader(new ByteWriter().u8(0).u8(3).toBytes()))
  for (const id of [87, 88, 89, 90]) dispatchProtocolReply(cb, id, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 90, new ByteReader(new ByteWriter().u8(0).u8(3).toBytes()))
  assert.deepEqual(log, [
    'bought:true:0:5:6', 'bought:false:57:0:0', 'browse:true:0:100:0', 'browse:false:3:0:0',
    'act:87:true:0', 'act:88:true:0', 'act:89:true:0', 'act:90:true:0', 'act:90:false:3',
  ])
})

test('1:x 回包：物品 18/29/32/51/170/220/221/286/287/288/84/218/290', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onDeleteItemsResult: (r) => log.push(`del:${r.ok}:${r.error}:${r.space}:${r.entries.length}`),
    onLotteryResult: (r) => log.push(`lot:${r.ok}:${r.error}:${r.deleteOnly}:${r.itemId}`),
    onEtcItemResult: (r) => log.push(`etc:${r.ok}:${r.error}:${r.slot}:${r.effectType}:${r.amount}:${r.bonusSp}`),
    onEquipWearResult: (ok, err, slot) => log.push(`wear:${ok}:${err}:${slot}`),
    onBoosterResult: (r) => log.push(`boost:${r.ok}:${r.error}:${r.rewards.length}`),
    onFreeCoinResult: (r) => log.push(`free:${r.ok}:${r.granted}`),
    onMultiBoxResult: (r) => log.push(`multi:${r.ok}:${r.error}:${r.entries.length}`),
    onItemLockResult: (r) => log.push(`lock:${r.cmd}:${r.ok}:${r.error}:${r.wire}:${r.slot}:${r.unlockSeconds}`),
    onModItemAttrResult: (r) => log.push(`mod:${r.ok}:${r.error}:${r.waxSlot}:${r.operation}`),
    onAmplifyResult: (r) => log.push(`amp:${r.ok}:${r.error}:${r.mode}:${r.amplifyType}:${r.amplifyValue}`),
    onBeadEnchantResult: (r) => log.push(`bead:${r.ok}:${r.error}`),
  }
  dispatchProtocolReply(cb, 18, new ByteReader(new ByteWriter().u8(1).u8(0).u8(1).u16(5).u32(2).toBytes()))
  dispatchProtocolReply(cb, 18, new ByteReader(new ByteWriter().u8(0).u8(23).u8(0).toBytes()))
  dispatchProtocolReply(cb, 29, new ByteReader(new ByteWriter().u8(1).u16(3).u16(40).u32(1001).u32(2).u16(300).u8(1).u8(0).u16(0).toBytes()))
  dispatchProtocolReply(cb, 29, new ByteReader(new ByteWriter().u8(1).u16(3).toBytes()))
  dispatchProtocolReply(cb, 32, new ByteReader(new ByteWriter().u8(1).u16(4).u8(1).u32(100).u16(5).u16(0).toBytes()))
  dispatchProtocolReply(cb, 51, new ByteReader(new ByteWriter().u8(1).u8(9).toBytes()))
  dispatchProtocolReply(cb, 170, new ByteReader(new ByteWriter().u8(1).u16(4).u32(10).u16(1).u32(7).u32(2).toBytes()))
  dispatchProtocolReply(cb, 220, new ByteReader(new ByteWriter().u8(1).u8(1).toBytes()))
  dispatchProtocolReply(cb, 221, new ByteReader(new ByteWriter().u8(1).u8(0).u16(1).u16(2).u16(1).u16(3).u32(4).u32(5).u16(6).u8(2).toBytes()))
  dispatchProtocolReply(cb, 286, new ByteReader(new ByteWriter().u8(1).u8(0).u16(5).toBytes()))
  dispatchProtocolReply(cb, 287, new ByteReader(new ByteWriter().u8(1).u8(0).u16(5).u32(0).toBytes()))
  dispatchProtocolReply(cb, 288, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  dispatchProtocolReply(cb, 84, new ByteReader(new ByteWriter().u8(1).u16(3).u32(10).u16(1).toBytes()))
  dispatchProtocolReply(cb, 218, new ByteReader(new ByteWriter().u8(1).u8(0).u16(3).u32(9).u16(5).u8(1).u16(100).toBytes()))
  dispatchProtocolReply(cb, 218, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  dispatchProtocolReply(cb, 290, new ByteReader(new ByteWriter().u8(1).toBytes()))
  assert.deepEqual(log, [
    'del:true:0:0:1', 'del:false:23:0:0', 'lot:true:0:false:1001', 'lot:true:0:true:0',
    'etc:true:0:4:1:100:5', 'wear:true:0:9', 'boost:true:0:1', 'free:true:true', 'multi:true:0:1',
    'lock:286:true:0:0:5:0', 'lock:287:true:0:0:5:0', 'lock:288:false:19:0:0:0',
    'mod:true:0:3:1', 'amp:true:0:0:1:100', 'amp:false:19:0:0:0', 'bead:true:0',
  ])
})

test('1:x 回包：时装 102/214/215/219', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onAvatarCompoundResult: (r) => log.push(`comp:${r.ok}:${r.error}:${r.consumed.length}:${r.resultSlot}:${r.itemId}:${r.sockets.length}`),
    onAvatarEmblemResult: (r) => log.push(`emb:${r.ok}:${r.error}:${r.used.length}`),
    onAvatarDisjointResult: (r) => log.push(`dis:${r.ok}:${r.error}:${r.yields.length}`),
    onAvatarSocketResult: (r) => log.push(`sock:${r.ok}:${r.error}:${r.avatarSlot}:${r.toolSlot}`),
  }
  const compW = new ByteWriter().u8(1).u8(1).u8(0).u16(5).u32(1).u16(40).u32(1001).u32(0).u16(300).u32(30).zero(30)
  dispatchProtocolReply(cb, 102, new ByteReader(compW.toBytes()))
  dispatchProtocolReply(cb, 102, new ByteReader(new ByteWriter().u8(0).u8(17).toBytes()))
  dispatchProtocolReply(cb, 214, new ByteReader(new ByteWriter().u8(1).u8(1).u16(3).u32(9).toBytes()))
  dispatchProtocolReply(cb, 215, new ByteReader(new ByteWriter().u8(1).u16(5).u16(1).u8(0).u32(7).u32(2).toBytes()))
  dispatchProtocolReply(cb, 219, new ByteReader(new ByteWriter().u8(1).u16(5).u16(6).toBytes()))
  assert.deepEqual(log, ['comp:true:0:1:40:1001:30', 'comp:false:17:0:0:0:0', 'emb:true:0:1', 'dis:true:0:1', 'sock:true:0:5:6'])
})

test('1:x 回包：商业 67 多条循环 / 68 / 234 / 305；副职业 179/253/254/255/257/258/259/260/261/270；NPC 241', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onCashShopBuyResult: (r) => log.push(`cs:${r.ok}:${r.error}:${r.ordinal}/${r.total}:${r.rewards.length}`),
    onCashButtonProbe: (ok) => log.push(`probe:${ok}`),
    onVendingMachineResult: (r) => log.push(`vend:${r.ok}:${r.error}:${r.rewardItemId}`),
    onSecretShopBuyResult: (r) => log.push(`sec:${r.ok}:${r.error}:${r.itemId}:${r.remaining}`),
    onExpertEnchantResult: (ok, err) => log.push(`ench:${ok}:${err}`),
    onExpertSimpleResult: (id, ok, err) => log.push(`exsimple:${id}:${ok}:${err}`),
    onExpertDisjointResult: (r) => log.push(`exdis:${r.ok}:${r.error}:${r.yields.length}`),
    onExpertManageResult: (id, r) => log.push(`exm:${id}:${r.ok}:${r.value}`),
    onExpertProduceResult: (r) => log.push(`exprod:${r.ok}:${r.successes}:${r.failures}`),
    onExpertStoreEnter: (r) => log.push(`exenter:${r.ok}:${r.level}:${r.fee}:${r.endurance}`),
    onExpertLearnResult: (r) => log.push(`exlearn:${r.ok}:${r.slot}`),
    onNpcGiftResult: (r) => log.push(`gift:${r.ok}:${r.error}:${r.favor}:${r.limited}`),
  }
  // 67 两条：第二条失败
  const csW = new ByteWriter()
  csW.u8(1).u8(0).u32(1).u32(2).u32(1).u32(2).u32(0xffffffff).u16(1).u32(7).u32(2)
  csW.u8(0).u8(10).u8(0).u32(1).u32(3).u32(2).u32(2).u32(0xffffffff)
  dispatchProtocolReply(cb, 67, new ByteReader(csW.toBytes()))
  dispatchProtocolReply(cb, 68, new ByteReader(new ByteWriter().u8(1).u32(0).u32(0).toBytes()))
  dispatchProtocolReply(cb, 234, new ByteReader(new ByteWriter().u8(1).u16(1).u32(9).u32(7).u32(2).u32(0xffffffff).u32(0).u16(0).toBytes()))
  dispatchProtocolReply(cb, 305, new ByteReader(new ByteWriter().u8(1).u32(1).u16(2).u32(3).u32(4).u8(0).u16(0).u32(0).u32(0).u32(5).toBytes()))
  dispatchProtocolReply(cb, 305, new ByteReader(new ByteWriter().u8(0).u8(95).toBytes()))
  dispatchProtocolReply(cb, 179, new ByteReader(new ByteWriter().u8(0).u8(17).toBytes()))
  dispatchProtocolReply(cb, 253, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 261, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  dispatchProtocolReply(cb, 254, new ByteReader(new ByteWriter().u8(1).u16(3).u8(0).u8(1).u16(4).u32(5).u32(6).u32(7).u32(8).toBytes()))
  dispatchProtocolReply(cb, 255, new ByteReader(new ByteWriter().u8(1).u32(9).u32(10).toBytes()))
  dispatchProtocolReply(cb, 258, new ByteReader(new ByteWriter().u8(1).u32(9).u8(1).toBytes()))
  dispatchProtocolReply(cb, 259, new ByteReader(new ByteWriter().u8(1).u32(9).u32(10).toBytes()))
  dispatchProtocolReply(cb, 257, new ByteReader(new ByteWriter().u8(1).u8(1).u32(7).u32(2).u32(1).u32(0).u8(1).u8(0).u16(5).u32(1).u8(0).toBytes()))
  dispatchProtocolReply(cb, 260, new ByteReader(new ByteWriter().u8(1).u8(3).u32(50).u32(400).toBytes()))
  dispatchProtocolReply(cb, 270, new ByteReader(new ByteWriter().u8(1).u16(5).toBytes()))
  dispatchProtocolReply(cb, 241, new ByteReader(new ByteWriter().u8(1).u8(0).u16(10).u8(0).u8(0).u8(0).u16(5).u32(7).u32(1).u8(0).u8(1).u8(1).u8(2).u16(100).u32(0).u32(0).toBytes()))
  dispatchProtocolReply(cb, 241, new ByteReader(new ByteWriter().u8(0).u8(17).toBytes()))
  assert.deepEqual(log, [
    'cs:true:0:1/2:1', 'cs:false:10:2/2:0', 'probe:true', 'vend:true:0:7',
    'sec:true:0:3:5', 'sec:false:95:0:0', 'ench:false:17',
    'exsimple:253:true:0', 'exsimple:261:false:19', 'exdis:true:0:1',
    'exm:255:true:10', 'exm:258:true:1', 'exm:259:true:10',
    'exprod:true:1:0', 'exenter:true:3:50:400', 'exlearn:true:5',
    'gift:true:0:100:2', 'gift:false:17:0:0',
  ])
})

test('1:x 回包：副本/系统/邮件/GM：50/169/204/274/277/3/296/351/297/298/299/65/2/210/235/39 等', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onDropItemResult: (ok, err, tab, slot, count) => log.push(`drop:${ok}:${err}:${tab}:${slot}:${count}`),
    onTowerStageResult: (ok, err) => log.push(`tower:${ok}:${err}`),
    onExitResult: (ok) => log.push(`exit:${ok}`),
    onSkillCommandResult: (ok) => log.push(`skcmd:${ok}`),
    onLoadingAck: (ok) => log.push(`load:${ok}`),
    onMailMultiResult: (ok, err) => log.push(`mmulti:${ok}:${err}`),
    onMailRecipientResult: (r) => log.push(`mto:${r.ok}:${r.error}:${r.name}:${r.level}:${r.job}:${r.growType}`),
    onGmCommandResult: (ok, cmd) => log.push(`gm:${ok}:${cmd}`),
  }
  dispatchProtocolReply(cb, 50, new ByteReader(new ByteWriter().u8(1).u8(0).u16(5).u32(2).toBytes()))
  dispatchProtocolReply(cb, 50, new ByteReader(new ByteWriter().u8(0).u8(0).toBytes()))
  dispatchProtocolReply(cb, 169, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 169, new ByteReader(new ByteWriter().u8(0).u8(19).toBytes()))
  assert.equal(dispatchProtocolReply(cb, 204, new ByteReader(new Uint8Array(0))), true)
  assert.equal(dispatchProtocolReply(cb, 274, new ByteReader(new Uint8Array(0))), true)
  assert.equal(dispatchProtocolReply(cb, 277, new ByteReader(new Uint8Array(0))), true)
  dispatchProtocolReply(cb, 3, new ByteReader(new ByteWriter().u8(1).toBytes()))
  assert.equal(dispatchProtocolReply(cb, 296, new ByteReader(new Uint8Array(0))), true)
  dispatchProtocolReply(cb, 351, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 297, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 298, new ByteReader(new ByteWriter().u8(1).toBytes()))
  dispatchProtocolReply(cb, 298, new ByteReader(new ByteWriter().u8(0).u8(10).toBytes()))
  dispatchProtocolReply(cb, 299, new ByteReader(new ByteWriter().u8(1).lenStrGbk('甲').u16(60).u8(1).u8(2).u8(1).toBytes()))
  dispatchProtocolReply(cb, 299, new ByteReader(new ByteWriter().u8(0).u8(7).toBytes()))
  dispatchProtocolReply(cb, 65, new ByteReader(new ByteWriter().u8(1).u8(6).toBytes()))
  dispatchProtocolReply(cb, 65, new ByteReader(new ByteWriter().u8(0).u8(23).toBytes()))
  for (const id of [2, 210, 235, 39, 41, 127, 133, 207, 211, 59]) {
    assert.equal(dispatchProtocolReply(cb, id, new ByteReader(new Uint8Array(0))), true, `silent ${id}`)
  }
  assert.deepEqual(log, [
    'drop:true:0:0:5:2', 'drop:false:0:0:0:0', 'tower:true:0', 'tower:false:19',
    'exit:true', 'skcmd:true', 'load:true', 'mmulti:true:0', 'mmulti:false:10',
    'mto:true:0:甲:60:1:2', 'mto:false:7::0:0:0', 'gm:true:6', 'gm:false:23',
  ])
})

test('ProtocolDispatcher 对象入口与函数式入口等价；112 个缺口号都返回 true（回包）', () => {
  const log: string[] = []
  const d = new ProtocolDispatcher({ onPartyInfo: () => log.push('party') })
  assert.equal(d.notify(9, new ByteWriter().u16(1).u16(1).u8(3).toBytes()), true)
  assert.deepEqual(log, ['party'])
  // 112 个 id 的最小回包：空体或 {0,0} 也能被消费（不抛异常）
  for (const id of [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]) {
    assert.equal(isProtocolReplyId(id), true)
    const empty = new ByteReader(new Uint8Array(0))
    const ok = dispatchProtocolReply({}, id, empty)
    assert.equal(ok, true, `reply ${id} should be consumed`)
  }
})

// ---- t35 RV-01 / RV-02 / RV-07：0:7 与 0:8 按 type 分派到组队/交易回调 ----
test('0:7 邀请分派：type=0 只触发 onPartyInvite；type=1 只触发 onTradeInvite（带 createdAt）', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onPartyInvite: (i) => log.push(`party:${i.type}:${i.actor}:${i.arg}:${i.fatigueUsed}:${i.stamina}`),
    onTradeInvite: (t) => log.push(`trade:${t.actor}:${t.arg}:${t.createdAt}`),
  }
  // 组队体（party.js:278）：11 字节
  const party = new ByteWriter().u16(0x1234).u8(0).u32(0x01020304).u16(0x0102).u16(0x0064).toBytes()
  assert.equal(dispatchProtocolNotify(cb, 7, new ByteReader(party)), true)
  // 交易体（trade.js:60）：11 字节 u16 + u8 1 + u32 arg + u32 createdAt
  const trade = new ByteWriter().u16(0x1234).u8(1).u32(0x01020304).u32(0x6b31a1c0).toBytes()
  assert.equal(trade.length, 11)
  assert.equal(dispatchProtocolNotify(cb, 7, new ByteReader(trade)), true)
  assert.deepEqual(log, [
    'party:0:4660:16909060:258:100',
    `trade:4660:16909060:${0x6b31a1c0}`,
  ])
})

test('0:8 接受分派：type=0 只触发 onPartyAccepted（7 字节）；type=1 只触发 onTradeAccepted（12 字节）', () => {
  const log: string[] = []
  const cb: ProtocolCallbacks = {
    onPartyAccepted: (a) => log.push(`party:${a.type}:${a.actor}:${a.inviterActor}`),
    onTradeAccepted: (t) => log.push(`trade:${t.actor}:${t.arg}:${t.createdAt}`),
  }
  const party = new ByteWriter().u16(0x1234).u8(0).u32(100).toBytes()
  assert.equal(party.length, 7)
  assert.equal(dispatchProtocolNotify(cb, 8, new ByteReader(party)), true)
  const trade = new ByteWriter().u16(0x1234).u8(1).u32(0x01020304).u8(0).u32(0x6b31a1c0).toBytes()
  assert.equal(trade.length, 12)
  const tr = new ByteReader(trade)
  assert.equal(dispatchProtocolNotify(cb, 8, tr), true)
  assert.equal(tr.remaining(), 0)
  assert.deepEqual(log, [
    'party:0:4660:100',
    `trade:4660:16909060:${0x6b31a1c0}`,
  ])
})

// ---- t35 RV-03 / RV-07③：1:234 售货机回包 N>=2 变化项（每段 u8 0 + 25 字节 writeRow = 26 字节） ----
test('1:234 售货机回包：2 段变化项逐段 25 字节 writeRow、无剩余（t26 J2 的 26 字节/项）', () => {
  let res: { ok: boolean; slot: number; materialLeft: number; rewardItemId: number; rewardCount: number; changes: Uint8Array[] } | null = null
  const cb: ProtocolCallbacks = { onVendingMachineResult: (r) => { res = r } }
  // 按 channel/1_234_USE_VENDING_MACHINE.js + lib/inventory.js writeRow 顺序构造：
  // u16 slot + u32 itemId + u32 dataVal + u8 upgrade + u16 durability + u8 seal + u32 enchantCard + u8 amplifyType + u16 amplifyValue + u32 0
  const row1 = new ByteWriter().u16(11).u32(100001).u32(0x11223344).u8(3).u16(250).u8(1).u32(0x55667788).u8(2).u16(999).u32(0).toBytes()
  const row2 = new ByteWriter().u16(12).u32(100002).u32(0x01020304).u8(0).u16(100).u8(0).u32(0).u8(0).u16(0).u32(0).toBytes()
  assert.equal(row1.length, 25)
  assert.equal(row2.length, 25)
  const body = new ByteWriter()
    .u8(1).u16(5).u32(9).u32(100001).u32(2).u32(0).u32(0)
    .u16(2)
    .u8(0).bytes(row1)
    .u8(0).bytes(row2)
    .toBytes()
  const r = new ByteReader(body)
  assert.equal(dispatchProtocolReply(cb, 234, r), true)
  assert.ok(res)
  assert.equal(res!.ok, true)
  assert.equal(res!.slot, 5)
  assert.equal(res!.materialLeft, 9)
  assert.equal(res!.rewardItemId, 100001)
  assert.equal(res!.rewardCount, 2)
  assert.equal(res!.changes.length, 2)
  assert.equal(res!.changes[0].length, 25)
  assert.equal(res!.changes[1].length, 25)
  assert.deepEqual(Array.from(res!.changes[0]), Array.from(row1))
  assert.deepEqual(Array.from(res!.changes[1]), Array.from(row2))
  assert.equal(r.remaining(), 0) // 两段 26 字节恰好读完，不再剩 1 字节/段
})
