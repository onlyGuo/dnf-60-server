// t17 后续（t11 v1.2 §4.3 D1 / §9 #14）：ROOM-02 0:29 重访 8 字节回归验收。
// 状态门控：D1 未修（t20 待修）时本文件用 t.skip 明确标注“待 D1 修复后自动激活”，不计为通过；
// t20 修复后 d1-status.mjs 判定 protocol.fixed=true → 以下断言自动执行并成为 ROOM-02 转通过的证据。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/d1-revisit-acceptance.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A12Client, ByteReader } from '../../src/a12Client'
import { ByteWriter } from '../../src/protocol/codec'
import { detectD1 } from '../../scripts/acceptance/d1-status.mjs'

function makeFakeCore(): any {
  return {
    init: () => ({ ok: true }),
    reset: () => {},
    step: () => '',
    snapshot: () => '',
    replayGolden: () => ({ ok: true, frames: 0 }),
    aesEncrypt: (plain: Uint8Array) => plain,
    aesDecrypt: (enc: Uint8Array) => enc,
    zlibDecompress: (data: Uint8Array) => data,
    obfuscate: (d: Uint8Array) => d,
    deobfuscate: (d: Uint8Array) => d,
    checksum: (d: Uint8Array) => d.length,
  }
}

const d1 = detectD1()
const D1_FIXED = d1.protocol.fixed === true
const SKIP_MSG = `D1 未修（ROOM-02 保持 blocked，t20 待修）：a12Client.ts case 29 无 mode=0/remaining()<4/onDungeonRoomRevisit 分支；d1-status=${d1.verdict}`

/** 构造 0:29 首访完整包（与 scripts-ch12/lib/dungeon.js enterRoomBody 首访格式一致）。 */
function firstVisitPacket(): Uint8Array {
  return new ByteWriter()
    .u8(3)
    .u8(4)
    .u32(12345)
    .u8(0) // hellDifficulty
    .u8(1) // state=1 首访未清
    .u16(10) // mapId
    .u8(1) // mobCnt=1
    .u16(0) // hellWave
    .u32(7) // spawnIndex
    .u16(500) // objId
    .u16(600) // monsterId
    .u8(1) // level
    .u8(3) // role/kind (3=Boss)
    .u8(0) // hid
    .u8(0) // hidIdx
    .u8(0) // objectCount
    .u8(0) // hellEnabled
    .toBytes()
}

/** 构造 0:29 重访 8 字节包：u8 x + u8 y + u32 seed + u8 hellDifficulty + u8 mode(0)。 */
function revisitPacket(): Uint8Array {
  return new ByteWriter().u8(3).u8(4).u32(12345).u8(0).u8(0).toBytes()
}

function capture(): { c: A12Client; rooms: any[]; revisits: any[] } {
  const c = new A12Client(makeFakeCore(), 'http://x')
  const rooms: any[] = []
  const revisits: any[] = []
  c.callbacks = {
    onDungeonRoom: (r: any) => rooms.push(r),
    // t11 §4.3 建议的回调名；D1 修复后 A12Callbacks 应包含该字段（这里用动态属性以兼容未修状态）
    onDungeonRoomRevisit: (r: any) => revisits.push(r),
  } as any
  return { c, rooms, revisits }
}

test('ROOM-02/D1（D1 修复后激活）：0:29 重访 8 字节包不得被解析成首访空房间 mapId=0', (t) => {
  if (!D1_FIXED) {
    t.skip(SKIP_MSG)
    return
  }
  const { c, rooms, revisits } = capture()
  const pkt = revisitPacket()
  assert.equal(pkt.length, 8, '重访包必须是 8 字节')
  ;(c as any).dispatch(0, 29, new ByteReader(pkt))
  // 修复要求：不产生 cleared=false/mapId=0/monsters=[] 的首访误包
  const badRoom = rooms.some((r) => r && r.mapId === 0 && r.cleared === false && (r.monsters?.length ?? 0) === 0)
  assert.equal(badRoom, false, '重访 8 字节包仍被解析为首访空房间（mapId=0）→ D1 未修或修错')
  assert.equal(rooms.length, 0, '重访 8 字节包不得走首访 onDungeonRoom（应走重访回调，保留本地状态）')
  assert.ok(revisits.length + rooms.length >= 1, '重访 8 字节包应触发重访回调')
  if (revisits.length > 0) assert.deepEqual({ x: revisits[0].x, y: revisits[0].y }, { x: 3, y: 4 })
})

test('ROOM-02/D1（D1 修复后激活）：首访 0:29 完整包仍按首访布局解析（D1 修复不得破坏首访）', (t) => {
  if (!D1_FIXED) {
    t.skip(SKIP_MSG)
    return
  }
  const { c, rooms } = capture()
  ;(c as any).dispatch(0, 29, new ByteReader(firstVisitPacket()))
  assert.equal(rooms.length, 1, '首访完整包应触发 onDungeonRoom 一次')
  const r = rooms[0]
  assert.equal(r.x, 3)
  assert.equal(r.y, 4)
  assert.equal(r.cleared, false)
  assert.equal(r.mapId, 10)
  assert.equal(r.monsters.length, 1)
  assert.deepEqual(r.monsters[0], { spawnIndex: 7, objId: 500, monsterId: 600, level: 1, role: 3 })
})

test('ROOM-02/D1（D1 修复后激活）：dungeonEngine.onDungeonRoom 存在重访分支（保留本地状态、不调用 loadDungeonRoomMap(0)）', (t) => {
  if (!D1_FIXED) {
    t.skip(SKIP_MSG)
    return
  }
  assert.equal(d1.engine.fixed, true, `引擎层未见重访分支：${d1.reason}`)
  assert.ok(d1.engine.signals.length > 0)
})
