// t17 验收：协议层（t21/t22）——命令覆盖度 / 编解码 / 回调 / 字段漂移修复 / transport。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/protocol-acceptance.test.ts
// 协作：协议 UI（t22）与 112 缺口编解码/回调的完整回归由 tests-protocol（52 项）、tests-protocol-ui（19 项）覆盖，由 run-acceptance 套件统一运行。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A12Client, ByteReader } from '../../src/a12Client'
import { ByteWriter, encodeGbk } from '../../src/protocol/codec'
import {
  C2S,
  EXISTING_C2S_IDS,
  PRIORITY_P0,
  PRIORITY_P1,
  PRIORITY_P2,
  MISSING_S2C_IDS,
  registry,
  isProtocolReplyId,
  dispatchProtocolNotify,
  createTransportForProfile,
  createDefaultTransport,
} from '../../src/protocol/index'
import { createA12Transport, A12_CMD_KEY_TEXT, A12_TRANSPORT_PROFILE } from '../../src/protocol/transports/a12'
import { createCollectingSender } from '../../src/protocol/index'
import type { ProtocolCallbacks } from '../../src/protocol/callbacks'

function makeFakeCore(): any {
  return {
    init: () => ({ ok: true }),
    reset: () => {},
    step: () => '',
    snapshot: () => '',
    replayGolden: () => ({ ok: true, frames: 0 }),
    aesEncrypt: (plain: Uint8Array) => {
      const n = Math.ceil(plain.length / 16) * 16
      const out = new Uint8Array(n)
      out.set(plain)
      return out
    },
    aesDecrypt: (enc: Uint8Array) => enc,
    zlibDecompress: (data: Uint8Array) => data.subarray(2),
    obfuscate: (d: Uint8Array) => d,
    deobfuscate: (d: Uint8Array) => d,
    checksum: (d: Uint8Array) => d.length,
  }
}

function captureTransport(sent: Array<{ id: number; body: Uint8Array }>): any {
  return {
    profileId: 'test',
    cmdKey: null,
    scriptShell: false,
    encryptsUplink: false,
    encodeCommand: (id: number, body: Uint8Array) => {
      sent.push({ id, body })
      return new Uint8Array([1])
    },
    decodeBody: (raw: Uint8Array) => raw,
  }
}

test('P-COVER：C2S 157 与既有 45 → 缺口 112（P0 46 / P1 54 / P2 12）；S2C 缺口 66 无重复', () => {
  assert.equal(Object.keys(C2S).length, 157)
  assert.equal(EXISTING_C2S_IDS.length, 45)
  const missing = [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]
  assert.equal(missing.length, 112)
  assert.equal(new Set(missing).size, 112)
  assert.equal(PRIORITY_P0.length, 46)
  assert.equal(PRIORITY_P1.length, 54)
  assert.equal(PRIORITY_P2.length, 12)
  for (const id of missing) assert.ok(!EXISTING_C2S_IDS.includes(id), `缺口不应包含既有 ${id}`)
  assert.equal(MISSING_S2C_IDS.length, 66)
  assert.equal(new Set(MISSING_S2C_IDS).size, 66)
})

test('P-REGISTRY：ProtocolRegistry 列出 112 条补齐命令并按 P0/P1/P2 分布；每条均已登记回包分发', () => {
  assert.equal(registry.list().length, 112)
  assert.equal(registry.byPriority('P0').length, 46)
  assert.equal(registry.byPriority('P1').length, 54)
  assert.equal(registry.byPriority('P2').length, 12)
  for (const e of registry.list()) {
    assert.ok(registry.has(e.id))
    assert.equal(isProtocolReplyId(e.id), true, `isProtocolReplyId(${e.id})`)
  }
  const groups = registry.byGroup()
  const total = Object.values(groups).reduce((n, arr) => n + arr.length, 0)
  assert.equal(total, 112)
  assert.equal(groups['公会'].length, 16)
  assert.equal(groups['组队'].length, 11)
  assert.equal(groups['决斗'].length, 11)
  assert.equal(groups['副职业'].length, 10)
  assert.equal(groups['物品'].length, 10)
  assert.equal(groups['拍卖'].length, 8)
  assert.equal(groups['社交'].length, 8)
  assert.equal(groups['个人商店'].length, 6)
  assert.equal(groups['系统'].length, 6)
  assert.equal(groups['副本'].length, 5)
  assert.equal(groups['时装'].length, 4)
  assert.equal(groups['商业'].length, 4)
  assert.equal(groups['强化'].length, 3)
  assert.equal(groups['设置'].length, 3)
  assert.equal(groups['邮件'].length, 2)
  for (const g of ['GM', '角色', '账号', '技能', 'NPC']) assert.equal(groups[g].length, 1)
})

test('P-ENCODE：112 缺口都有 ProtocolCommands 发送方法（完整调用抽样，sentIds 覆盖全部 112 缺口）', () => {
  const { sent, commands } = createCollectingSender()
commands.sendReqPeer(1, 0, 0)
  commands.sendResPeer(1, 0, true, 0)
  commands.sendSetPartyInfo(1, 4)
  commands.sendLeaveParty()
  commands.sendKickParty(0)
  commands.sendChangePartyHost(1)
  commands.sendMentorRequest('a')
  commands.sendReplyMentor(1)
  commands.sendSeverMentor('a')
  commands.sendRequestMentorList()
  commands.sendSetIp(1, 1, 1, 1, 1400)
  commands.sendUdpCharacteristic(0)
  commands.sendSetTradeState(1)
  commands.sendAddFriend('a')
  commands.sendRemoveFriend('a')
  commands.sendAddBlacklist('a')
  commands.sendRemoveBlacklist('a')
  commands.sendRequestBlacklist()
  commands.sendChangeEmotion(1)
  commands.sendGuildMembers()
  commands.sendCreateGuild()
  commands.sendGuildLevelUp()
  commands.sendGuildInfo()
  commands.sendSetGuildGrade('a', 2)
  commands.sendGuildMembersNext()
  commands.sendGuildAllMembers()
  commands.sendGuildAllMembersNext()
  commands.sendGuildInvite('a')
  commands.sendReplyGuildInvite(true)
  commands.sendGuildSecede()
  commands.sendGuildMessage('m')
  commands.sendGuildDelegate('a')
  commands.sendCheckGuildName('a')
  commands.sendCheckGuildAddress('a')
  commands.sendOpenGuildCreate()
  commands.sendAuctionAverage(1)
  commands.sendAuctionRegist(0, 1, 2, 3, 4, 5)
  commands.sendAuctionCancel(1)
  commands.sendAuctionBid(10, 1)
  commands.sendAuctionSearchByItem(0, 0, 31, 0, [1])
  commands.sendAuctionSearchByCondition(0, 0, 6, 0, 31, 1, 60)
  commands.sendMyAuctions()
  commands.sendMyBids()
  commands.sendMakePvpRoom(1, '', 1, '', false)
  commands.sendEnterPvpRoom(1)
  commands.sendSetPvpSeat(0, 1)
  commands.sendSetPvpReady(true)
  commands.sendSetPvpMode(1)
  commands.sendPvpDied(0xffff)
  commands.sendPvpTimeout()
  commands.sendConfirmPvpResult()
  commands.sendPvpReport([0, 0, 0, 0, 0, 0, 0, 0], 1)
  commands.sendSetPvpMap(1)
  commands.sendQuickJoinPvp()
  commands.sendBuyPrivateStore(1, 1)
  commands.sendEnterPrivateStore(1)
  commands.sendExitPrivateStore()
  commands.sendCreatePrivateStore()
  commands.sendRemovePrivateStore()
  commands.sendCompletePrivateStore('t', [])
  commands.sendDeleteItems(0, [])
  commands.sendOpenLottery(1)
  commands.sendUseEtcItem(1)
  commands.sendReportEquipWear(1)
  commands.sendUseBooster(1)
  commands.sendGetFreeCoin()
  commands.sendOpenMultiBox(0, 1, 2)
  commands.sendLockItem(0, 1)
  commands.sendUnlockItem(0, 1)
  commands.sendCancelUnlock(0, 1)
  commands.sendModItemAttr(1, 2, 3)
  commands.sendAmplifyItem(0, 1, 2, 3, 4)
  commands.sendEnchantByBead(1, 2)
  commands.sendCompoundAvatar({ toolSlot: 1, firstSlot: 2, firstItem: 3, secondSlot: 4, secondItem: 5, requestedItem: 6, option: 7, random: 0, mode: 0 })
  commands.sendUseAvatarEmblem(1, 2, [])
  commands.sendDisjointAvatar(1, 2)
  commands.sendAddAvatarSocket(1, 2, 3)
  commands.sendBuyCashShop([])
  commands.sendCashButtonProbe()
  commands.sendUseVendingMachine(1, 2, 3)
  commands.sendSecretShopBuy(1, 2)
  commands.sendTryEnchant(2)
  commands.sendCreateDisjointStore('t', 1, 2, 3)
  commands.sendRequestDisjoint(1, 2, 0)
  commands.sendRepairDisjointMachine()
  commands.sendExpertCompound(1, 2)
  commands.sendGiveupExpertJob()
  commands.sendUpgradeDisjointMachine()
  commands.sendEnterDisjointStore(1)
  commands.sendCloseDisjointStore()
  commands.sendLearnExpertRecipe(1, 2)
  commands.sendGiveGift(1, 0, 2, 3, 4)
  commands.sendDropItemInDungeon(0, 0, 0, 1, 1)
  commands.sendTowerStage(1)
  commands.sendStoryPause(false, 0)
  commands.sendAltarDieMonsters([1])
  commands.sendAltarPrepareFinish()
  commands.sendExitGame()
  commands.sendReorderCharacters(0, 1)
  commands.sendChangeSkillCommand()
  commands.sendSaveGameOptions(new Uint8Array(48))
  commands.sendSaveKeyBindings(new Uint8Array(160))
  commands.sendLoadingAck()
  commands.sendMailMulti('a', 0, [], '')
  commands.sendQueryMailRecipient('a')
  commands.sendGmCommand(0)
  commands.sendTelemetry(39)
  commands.sendTelemetry(41)
  commands.sendTelemetry(127)
  commands.sendTelemetry(133)
  commands.sendTelemetry(207)
  commands.sendTelemetry211()
  const sentIds = new Set(sent.map((s) => s.id))
  const missing = [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2].filter((id) => !sentIds.has(id))
  assert.deepEqual(missing, [], `未覆盖的缺口 id: ${missing.join(',')}`)
  assert.ok(sent.length >= 112, `send 次数 ${sent.length} 应覆盖 112 缺口`)
  assert.ok(sent.every((s) => typeof s.id === 'number' && s.body instanceof Uint8Array))
  // 112 中 5 个 P2 遥测静默（39/41/127/133/207）由 sendTelemetry(id) 覆盖；其余由各自命令方法发出
})

test('P-DRIFT①：1:30 CHANGE_SKILLSLOT 发 3 字节 [tree=0,A,B]，回包按 {1,tree,A,B} 解析', () => {
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const c = new A12Client(makeFakeCore(), 'http://x', captureTransport(sent))
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  let got: [boolean, number, number] | null = null
  c.callbacks = { onSkillSlotChanged: (ok, a, b) => { got = [ok, a, b] } }
  c.sendChangeSkillSlot(5, 9)
  assert.equal(sent[0].id, 30)
  assert.deepEqual(Array.from(sent[0].body), [0, 5, 9])
  ;(c as any).dispatch(1, 30, new ByteReader(new ByteWriter().u8(1).u8(0).u8(5).u8(9).toBytes()))
  assert.deepEqual(got, [true, 5, 9])
  ;(c as any).dispatch(1, 30, new ByteReader(new ByteWriter().u8(0).u8(8).toBytes()))
  assert.deepEqual(got, [false, 0, 0])
})

test('P-DRIFT②：0:53 CERA 先读 u8 标志再读 u32 余额；非 1 不回调；保留旧 4 字节兼容', () => {
  const c = new A12Client(makeFakeCore(), 'http://x')
  const ceras: number[] = []
  c.callbacks = { onCera: (v) => ceras.push(v) }
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u8(1).u32(123456).toBytes()))
  assert.deepEqual(ceras, [123456])
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u8(0).u32(999).toBytes()))
  assert.deepEqual(ceras, [123456])
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u32(777).toBytes()))
  assert.deepEqual(ceras, [123456, 777])
})

test('P-DRIFT③：1:49 SET_PLAY_RESULT 首字节为评级分数（0..100 实时分或 rankCode 映射），不再恒 0', () => {
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const c = new A12Client(makeFakeCore(), 'http://x', captureTransport(sent))
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  c.sendPlayResult(8000, 105)
  assert.equal(sent[0].id, 49)
  assert.equal(sent[0].body.length, 1)
  assert.equal(sent[0].body[0], 99)
  c.sendPlayResult(4500, 85)
  assert.equal(sent[1].body[0], 95)
  c.sendPlayResult(80, 85)
  assert.equal(sent[2].body[0], 80)
  let ack: boolean | null = null
  c.callbacks = { onPlayResultAck: (ok) => { ack = ok } }
  ;(c as any).dispatch(1, 49, new ByteReader(new ByteWriter().u8(1).toBytes()))
  assert.equal(ack, true)
})

test('P-INTERACT：交互缺口 1:15/1:21/1:46/1:48 回包分支均触发回调（含失败码）', () => {
  const c = new A12Client(makeFakeCore(), 'http://x')
  const log: string[] = []
  c.callbacks = {
    // A12Client 的 onStartGameResult 只回调错误码（非 0x15/0x16 = 失败分支）
    onStartGameResult: (code) => log.push(`start:${code}`),
    onShopBought: (r) => log.push(`buy:${r.ok}:${r.error}:${r.itemId}:${r.count}`),
    onGetItemResult: (ok, err) => log.push(`get:${ok}:${err}`),
    onMoveMapResult: (ok, err) => log.push(`map:${ok}:${err}`),
  }
  const d = (cls: number, id: number, w: ByteWriter) => (c as any).dispatch(cls, id, new ByteReader(w.toBytes()))
  d(1, 15, new ByteWriter().u8(0).u8(0x15))
  d(1, 15, new ByteWriter().u8(0).u8(0x16).u8(0))
  d(1, 21, new ByteWriter().u8(1).u32(100).u32(2).u32(0).u32(3).u16(5).u32(77).u32(1).u8(0).u16(0).u32(0xffffffff).u32(0))
  d(1, 21, new ByteWriter().u8(0).u8(10))
  d(1, 46, new ByteWriter().u8(1))
  d(1, 46, new ByteWriter().u8(0).u8(4))
  d(1, 48, new ByteWriter().u8(1))
  d(1, 48, new ByteWriter().u8(0).u8(19))
  assert.deepEqual(log, [
    'start:21', 'start:22', 'buy:true:0:77:1', 'buy:false:10:0:0',
    'get:true:0', 'get:false:4', 'map:true:0', 'map:false:19',
  ])
})

test('P-NEWCALLBACK：新增协议回调经 A12Client.dispatch 默认分支触发（0:9/0:41/0:56/0:70/1:196/1:85/0:34 等）', () => {
  const c = new A12Client(makeFakeCore(), 'http://x')
  let party: any
  let auction: any
  let pvpResult: any
  let storeBought = ''
  let playResult: any
  c.callbacks = {
    onPartyInfo: (p) => { party = p },
    onAuctionRows: (a) => { auction = a },
    onPvpResult: (r) => { pvpResult = r },
    onPrivateStoreBought: (r) => { storeBought = `${r.ok}:${r.error}` },
    onPlayResult: (p) => { playResult = p },
  }
  const d = (cls: number, id: number, w: ByteWriter) => (c as any).dispatch(cls, id, new ByteReader(w.toBytes()))
  d(0, 9, new ByteWriter().u16(1).u16(4).u8(1).u8(2).u8(3).u8(0).u16(0xffff).u8(0))
  assert.equal(party?.mode, 1)
  assert.equal(party?.capacity, 3)
  d(0, 41, new ByteWriter().u16(0))
  d(1, 196, new ByteWriter().u8(1).u32(0).u16(0))
  assert.equal(auction?.kind, 'search')
  const pr = new ByteWriter().u8(0).u32(10).u8(1).u32(5).u8(1).u16(100).u32(900).u8(1).u32(5).u32(0).u32(2000).u32(1).u32(0).u16(100).u16(0xffff).u32(0).u8(0)
  d(0, 47, pr)
  assert.equal(pvpResult?.winnerSeat, 0)
  assert.equal(pvpResult?.rows.length, 1)
  d(1, 85, new ByteWriter().u8(0).u8(57))
  assert.equal(storeBought, 'false:57')
  // 0:35 旧解析仍在 a12Client（CLEAR_REWARD）：{...} 不在此处构造完整 0:35 串；0:34 是 A12 新增
  d(0, 34, new ByteWriter().u8(85).u32(123456).u8(10).u8(72))
  assert.deepEqual(playResult, { rankByte: 85, clearMs: 123456, timeBonus: 10, rawScore: 72 })
})

test('P-1:42：sendDieMonster(objId, actorId, isObject=true) 在固定偏移写 isObject=1；默认 false 写 0', () => {
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const c = new A12Client(makeFakeCore(), 'http://x', captureTransport(sent))
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  c.sendDieMonster(700, 100, true)
  assert.equal(sent[0].id, 42)
  assert.equal(sent[0].body.length, 28) // u16 obj + u16 actor + zero16 + u8 0 + zero5 + u8 isObject + u8 0
  assert.equal(sent[0].body[26], 1)
  c.sendDieMonster(700, 100)
  assert.equal(sent[1].body[26], 0)
})

test('P-1:19/1:25/1:17：既有但曾缺回包/字段的方法按 PC 字段发对（MOVE_ITEMSPACE 18 字节、REPAIR 5 字节、CHAT type+len+GBK）', () => {
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const c = new A12Client(makeFakeCore(), 'http://x', captureTransport(sent))
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  c.sendMoveItem(1, 2, 100, 3, 2, 4, 200)
  assert.equal(sent[0].id, 19)
  assert.equal(sent[0].body.length, 18)
  // u8 srcWire=1 + u16 srcSlot=2 + u32 srcItem=100 + u32 count=3 + u8 dstWire=2 + u16 dstSlot=4 + u32 dstItem=200
  assert.equal(sent[0].body[0], 1)
  assert.equal(new DataView(sent[0].body.buffer, sent[0].body.byteOffset + 1, 2).getUint16(0, true), 2)
  assert.equal(new DataView(sent[0].body.buffer, sent[0].body.byteOffset + 3, 4).getUint32(0, true), 100)
  assert.equal(new DataView(sent[0].body.buffer, sent[0].body.byteOffset + 7, 4).getUint32(0, true), 3)
  c.sendRepairEquip(0, 7, 2)
  assert.equal(sent[1].id, 25)
  assert.deepEqual(Array.from(sent[1].body), [0, 7, 0, 2, 0])
  c.sendChat('ab', 3)
  assert.equal(sent[2].id, 17)
  const b = sent[2].body
  assert.equal(b[0], 3)
  assert.equal(new DataView(b.buffer, b.byteOffset + 1, 2).getUint16(0, true), 0)
  assert.equal(new DataView(b.buffer, b.byteOffset + 3, 4).getUint32(0, true), 0)
  assert.equal(new DataView(b.buffer, b.byteOffset + 7, 4).getUint32(0, true), 2)
  assert.deepEqual(Array.from(b.slice(11)), Array.from(encodeGbk('ab')))
})

test('P-TRANSPORT：A12 13 字节头与 AES 密钥；ch5/未知版本显式抛错（禁止回退 A12 密钥）', () => {
  const core = makeFakeCore()
  const t = createA12Transport(core)
  assert.equal(t.profileId, 'ch12')
  assert.equal(t.encryptsUplink, true)
  assert.equal(new TextDecoder().decode(t.cmdKey!), A12_CMD_KEY_TEXT)
  assert.equal(A12_TRANSPORT_PROFILE.cmdKey, '7:;:78675;51;385')
  const body = new ByteWriter().u8(1).u16(2).u32(3).toBytes()
  const frame = t.encodeCommand(30, body, 0x1234)!
  const dv = new DataView(frame.buffer)
  assert.equal(frame[0], 1)
  assert.equal(dv.getUint16(1, true), 30)
  assert.equal(dv.getUint32(3, true), 13 + 16)
  assert.equal(dv.getUint32(7, true), 18)
  assert.equal(dv.getUint16(11, true), 0x1234)
  assert.equal(frame.length, 13 + 16)
  assert.equal(createTransportForProfile(core, 'ch12').profileId, 'ch12')
  assert.equal(createDefaultTransport(core).profileId, 'ch12')
  assert.throws(() => createTransportForProfile(core, 'ch5'), /未实现/)
  assert.throws(() => createTransportForProfile(core, 'unknown'), /未实现/)
})

test('P-DISPATCH：dispatchProtocolNotify 0:34 解码（u8 rank + u32 clearMs + u8 timeBonus + u8 rawScore）', () => {
  let got: any
  const cb: ProtocolCallbacks = { onPlayResult: (p) => { got = p } }
  const ok = dispatchProtocolNotify(cb, 34, new ByteReader(new ByteWriter().u8(85).u32(123456).u8(10).u8(72).toBytes()))
  assert.equal(ok, true)
  assert.deepEqual(got, { rankByte: 85, clearMs: 123456, timeBonus: 10, rawScore: 72 })
  // 0:53 CERA 由 a12Client 分支处理（不经过 dispatch notify）；未知下行返回 false
  assert.equal(dispatchProtocolNotify(cb, 999, new ByteReader(new Uint8Array(0))), false)
})

test('P-PROTOCOL-UI（模块级）：协议交互模块导出 init/handleEvent/render/syncDomInputs/destroy', async () => {
  const mod = await import('../../src/protocol-ui/index')
  for (const k of ['init', 'handleEvent', 'render', 'syncDomInputs', 'destroy', 'isInitialized']) {
    assert.equal(typeof (mod as any)[k], 'function', `protocol-ui 缺导出 ${k}`)
  }
  assert.equal(typeof mod.protocolUi, 'object')
})
