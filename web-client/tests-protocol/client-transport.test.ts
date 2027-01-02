// A12Client 集成与 transport 注入测试（不依赖真实 WebSocket：用假 ws 捕获上行帧，用假 core 提供加密原语）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A12Client, ByteReader } from '../src/a12Client'
import { ByteWriter } from '../src/protocol/codec'
import { createA12Transport, A12_CMD_KEY_TEXT, A12_TRANSPORT_PROFILE } from '../src/protocol/transports/a12'
import { createTransportForProfile, createDefaultTransport, type ProtocolTransport } from '../src/protocol/transport'
import type { DnfCoreWasm } from '../src/types'
import type { AuctionList, PartyInfo, PvpResult } from '../src/protocol/types'

/** 假 core：aesEncrypt 把明文补零到 16 字节对齐后返回（identity 语义），checksum 返回长度；deobfuscate 原样。 */
function makeFakeCore(): DnfCoreWasm & { lastKey: Uint8Array | null } {
  const fake: any = {
    lastKey: null,
    init: () => ({ ok: true }),
    reset: () => {},
    step: () => '',
    snapshot: () => '',
    replayGolden: () => ({ ok: true, frames: 0 }),
    aesEncrypt: (plain: Uint8Array, key: Uint8Array) => {
      fake.lastKey = key
      const n = Math.ceil(plain.length / 16) * 16
      const out = new Uint8Array(n)
      out.set(plain)
      return out
    },
    aesDecrypt: (enc: Uint8Array) => enc,
    zlibDecompress: (data: Uint8Array) => {
      // 标记 0x78 0x9C 的输入：返回去掉 2 字节标记的内容
      return data.subarray(2)
    },
    obfuscate: (d: Uint8Array) => d,
    deobfuscate: (d: Uint8Array) => d,
    checksum: (d: Uint8Array) => d.length,
  }
  return fake
}

test('A12 transport：13 字节头字段与 AES 密钥（默认 A12 cmdKey，仅存在于 transports/a12.ts）', () => {
  const core = makeFakeCore()
  const t = createA12Transport(core)
  assert.equal(t.profileId, 'ch12')
  assert.equal(t.scriptShell, true)
  assert.equal(t.encryptsUplink, true)
  assert.equal(new TextDecoder().decode(t.cmdKey!), A12_CMD_KEY_TEXT)
  assert.equal(A12_TRANSPORT_PROFILE.cmdKey, '7:;:78675;51;385')

  const body = new ByteWriter().u8(1).u16(2).u32(3).toBytes() // 7 字节 → 密文 16 字节
  const frame = t.encodeCommand(30, body, 0x1234)!
  const dv = new DataView(frame.buffer)
  assert.equal(frame[0], 1)
  assert.equal(dv.getUint16(1, true), 30)
  assert.equal(dv.getUint32(3, true), 13 + 16)
  // crc = checksum(seq_lo, seq_hi, body) 的输入缓冲长度 = 2 + 密文长度(16) = 18（假 core 的 checksum 返回输入长度）
  assert.equal(dv.getUint32(7, true), 18)
  assert.equal(dv.getUint16(11, true), 0x1234)
  assert.equal(frame.length, 13 + 16)
  assert.deepEqual(Array.from(frame.subarray(13, 20)), [1, 2, 0, 3, 0, 0, 0])
  assert.deepEqual(Array.from(frame.subarray(20, 29)), new Array(9).fill(0))
  assert.equal(new TextDecoder().decode(core.lastKey!), A12_CMD_KEY_TEXT)
  // 加密失败返回 null
  const failCore = makeFakeCore()
  ;(failCore as any).aesEncrypt = () => null
  assert.equal(createA12Transport(failCore).encodeCommand(1, body, 1), null)
})

test('A12 transport decodeBody：0x78 0x9C/DA 先 zlib 再反混淆；其它直接反混淆', () => {
  const core = makeFakeCore()
  const t = createA12Transport(core)
  const z = new Uint8Array([0x78, 0x9c, 9, 8, 7])
  assert.deepEqual(Array.from(t.decodeBody(z)), [9, 8, 7])
  const z2 = new Uint8Array([0x78, 0xda, 5, 6])
  assert.deepEqual(Array.from(t.decodeBody(z2)), [5, 6])
  const plain = new Uint8Array([1, 2, 3])
  assert.deepEqual(Array.from(t.decodeBody(plain)), [1, 2, 3])
  // zlib 失败时回退原始体
  const c2 = makeFakeCore()
  ;(c2 as any).zlibDecompress = () => null
  assert.deepEqual(Array.from(createA12Transport(c2).decodeBody(z)), [0x78, 0x9c, 9, 8, 7])
})

test('createTransportForProfile：ch12 返回 A12；ch5/未知版本显式抛错（禁止回退 A12 密钥）', () => {
  const core = makeFakeCore()
  assert.equal(createTransportForProfile(core, 'ch12').profileId, 'ch12')
  assert.equal(createTransportForProfile(core, 'a12').profileId, 'ch12')
  assert.equal(createDefaultTransport(core).profileId, 'ch12')
  assert.throws(() => createTransportForProfile(core, 'ch5'), /未实现/)
  assert.throws(() => createTransportForProfile(core, 'unknown'), /未实现/)
})

test('A12Client 可注入自定义 transport（为 ch5 预留）；默认构造为 A12 transport 并暴露 protocol 门面', () => {
  const core = makeFakeCore()
  const def = new A12Client(core, 'http://127.0.0.1:8080')
  assert.equal(def.transportProfileId, 'ch12')
  assert.equal(typeof def.protocol.sendAddFriend, 'function')
  assert.equal(typeof def.protocol.sendMakePvpRoom, 'function')

  const sent: Array<{ id: number; body: Uint8Array }> = []
  const ch5Like: ProtocolTransport = {
    profileId: 'ch5',
    cmdKey: null,
    scriptShell: false,
    encryptsUplink: false,
    encodeCommand: (id, body) => { sent.push({ id, body }); return new Uint8Array([id & 0xff]) },
    decodeBody: (raw) => raw,
  }
  const c = new A12Client(core, 'http://127.0.0.1:8080', ch5Like)
  assert.equal(c.transportProfileId, 'ch5')
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  c.protocol.sendAddFriend('甲')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, 63)
  assert.equal(new ByteReader(sent[0].body).u32(), 2) // GBK 2 字节
})

test('字段漂移修复①：1:30 发 3 字节 [tree=0,A,B]，回包按 {1,tree,A,B} 解析', () => {
  const core = makeFakeCore()
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const capture: ProtocolTransport = {
    profileId: 'test', cmdKey: null, scriptShell: false, encryptsUplink: false,
    encodeCommand: (id, body) => { sent.push({ id, body }); return new Uint8Array([1]) },
    decodeBody: (raw) => raw,
  }
  const c = new A12Client(core, 'http://x', capture)
  ;(c as any).ws = { readyState: (globalThis as any).WebSocket.OPEN, send: () => {} }
  let got: [boolean, number, number] | null = null
  c.callbacks = { onSkillSlotChanged: (ok, a, b) => { got = [ok, a, b] } }
  c.sendChangeSkillSlot(5, 9)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].id, 30)
  assert.deepEqual(Array.from(sent[0].body), [0, 5, 9])
  // 回包 {1, tree=0, A=5, B=9}：旧解析会把 tree 当 slotA
  ;(c as any).dispatch(1, 30, new ByteReader(new ByteWriter().u8(1).u8(0).u8(5).u8(9).toBytes()))
  assert.deepEqual(got, [true, 5, 9])
  // 失败 {0, err}：只有 2 字节，A/B 读到 0（与旧行为一致不崩）
  ;(c as any).dispatch(1, 30, new ByteReader(new ByteWriter().u8(0).u8(8).toBytes()))
  assert.deepEqual(got, [false, 0, 0])
})

test('字段漂移修复②：0:53 先读 u8 标志再读 u32 余额（旧实现把 0x01 混进读数）', () => {
  const core = makeFakeCore()
  const c = new A12Client(core, 'http://x')
  const ceras: number[] = []
  c.callbacks = { onCera: (v) => ceras.push(v) }
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u8(1).u32(123456).toBytes()))
  assert.deepEqual(ceras, [123456])
  // 标志非 1 不回调
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u8(0).u32(999).toBytes()))
  assert.deepEqual(ceras, [123456])
  // 兼容旧的 4 字节帧
  ;(c as any).dispatch(0, 53, new ByteReader(new ByteWriter().u32(777).toBytes()))
  assert.deepEqual(ceras, [123456, 777])
})

test('字段漂移修复③：1:49 首字节为评级分数（0..100），不再发送恒 0 首字节', () => {
  const core = makeFakeCore()
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const capture: ProtocolTransport = {
    profileId: 'test', cmdKey: null, scriptShell: false, encryptsUplink: false,
    encodeCommand: (id, body) => { sent.push({ id, body }); return new Uint8Array([1]) },
    decodeBody: (raw) => raw,
  }
  const c = new A12Client(core, 'http://x', capture)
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

test('交互缺口修复：1:15/1:21/1:46/1:48 的回包分支都触发回调（含失败码）', () => {
  const core = makeFakeCore()
  const c = new A12Client(core, 'http://x')
  const log: string[] = []
  c.callbacks = {
    onStartGameResult: (code) => log.push(`start:${code}`),
    onShopBought: (r) => log.push(`buy:${r.ok}:${r.error}:${r.itemId}:${r.count}`),
    onGetItemResult: (ok, err) => log.push(`get:${ok}:${err}`),
    onMoveMapResult: (ok, err) => log.push(`map:${ok}:${err}`),
  }
  const d = (cls: number, id: number, w: ByteWriter) => (c as any).dispatch(cls, id, new ByteReader(w.toBytes()))
  d(1, 15, new ByteWriter().u8(0).u8(0x15))
  d(1, 15, new ByteWriter().u8(0).u8(0x16).u8(0))
  // 1:21 成功：u8 1 + gold, winPoint, 0, cera, u16 slot, u32 item, u32 count, u8 ampType, u16 ampVal, u32 ffff, u32 0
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

test('新增协议回调经由 A12Client.dispatch 默认分支触发（0:9/0:41/0:56/0:70/1:196/1:85 等）', () => {
  const core = makeFakeCore()
  const c = new A12Client(core, 'http://x')
  let party: PartyInfo | undefined
  let auction: AuctionList | undefined
  let pvpResult: PvpResult | undefined
  let storeBought = ''
  let onSlots: number[] | undefined
  c.callbacks = {
    onPartyInfo: (p) => { party = p },
    onAuctionRows: (a) => { auction = a },
    onPvpResult: (r) => { pvpResult = r },
    onPrivateStoreBought: (r) => { storeBought = `${r.ok}:${r.error}` },
    onItemLockList: (l) => { onSlots = l.map(x => x.slot) },
  }
  const d = (cls: number, id: number, w: ByteWriter) => (c as any).dispatch(cls, id, new ByteReader(w.toBytes()))
  d(0, 9, new ByteWriter().u16(1).u16(4).u8(1).u8(2).u8(3).u8(0).u16(0xffff).u8(0))
  assert.equal(party?.mode, 1)
  assert.equal(party?.capacity, 3)
  // 0:41 空列表
  d(0, 41, new ByteWriter().u16(0))
  // 1:196 search 空
  d(1, 196, new ByteWriter().u8(1).u32(0).u16(0))
  assert.equal(auction?.kind, 'search')
  // 0:47 结算（1 行）
  const pr = new ByteWriter().u8(0).u32(10).u8(1).u32(5).u8(1).u16(100).u32(900).u8(1).u32(5).u32(0).u32(2000).u32(1).u32(0).u16(100).u16(0xffff).u32(0).u8(0)
  d(0, 47, pr)
  assert.equal(pvpResult?.winnerSeat, 0)
  assert.equal(pvpResult?.rows.length, 1)
  // 1:85 失败
  d(1, 85, new ByteWriter().u8(0).u8(57))
  assert.equal(storeBought, 'false:57')
  // 0:270 锁列表
  d(0, 270, new ByteWriter().u16(2).u8(0).u16(3).u8(1).u32(0).u8(1).u16(7).u8(1).u32(0))
  assert.deepEqual(onSlots, [3, 7])
  // 既有回调不被破坏：0:136 仍然触发 onUnlockInput
  let unlocked = false
  c.callbacks.onUnlockInput = () => { unlocked = true }
  d(0, 136, new ByteWriter())
  assert.equal(unlocked, true)
})
