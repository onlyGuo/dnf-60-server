// t20 集成回归：D1（0:29 重访 8 字节）+ ROOM-02 首访对象条目/hellEnabled/cleared(mode=2) + 跨房间重访本地状态保留。
// 运行：cd web-client; node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test "tests-integration/*.test.ts"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A12Client, ByteReader } from '../src/a12Client'
import { ByteWriter } from '../src/protocol/codec'
import { PvfDungeonEngine } from '../src/dungeonEngine'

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

function capture() {
  const c = new A12Client(makeFakeCore(), 'http://x')
  const rooms: any[] = []
  const revisits: any[] = []
  c.callbacks = {
    onDungeonRoom: (r: any) => rooms.push(r),
    onDungeonRoomRevisit: (r: any) => revisits.push(r),
  }
  return { c, rooms, revisits }
}

/** 0:29 重访 8 字节：u8 x + u8 y + u32 seed + u8 hellDifficulty + u8 mode(0)。 */
function revisitPacket(x = 0, y = 0): Uint8Array {
  return new ByteWriter().u8(x).u8(y).u32(12345).u8(0).u8(0).toBytes()
}

/** 0:29 首访完整包（含 1 怪 14B + 对象条目 + hellEnabled）。 */
function firstVisitPacket(opts: { mode?: number; withObject?: boolean; hellEnabled?: boolean } = {}): Uint8Array {
  const w = new ByteWriter()
  w.u8(0)
  w.u8(0)
  w.u32(12345)
  w.u8(0) // hellDifficulty
  w.u8(opts.mode ?? 1) // mode: 1 未清 / 2 已清
  w.u16(3) // mapId
  w.u8(1) // mobCnt
  // 怪物行 14B：u16 hellWave, u32 spawnIndex, u16 objId, u16 monsterId, u8 level, u8 role, u8 hid, u8 hidIdx
  w.u16(0).u32(7).u16(500).u16(100).u8(1).u8(3).u8(0).u8(0)
  if (opts.withObject) {
    w.u8(1) // objCount
    w.u8(0) // binding
    w.u16(4321) // uid
    w.u32(5001) // itemId
    w.u32(2) // addInfo
    w.u16(0) // durability
    w.u8(0) // upgrade
    w.u16(0) // upgradeValue
  } else {
    w.u8(0)
  }
  w.u8(opts.hellEnabled ? 1 : 0)
  return w.toBytes()
}

test('D1：8 字节重访包触发 onDungeonRoomRevisit，不触发 onDungeonRoom（不产生 mapId=0 误包）', () => {
  const { c, rooms, revisits } = capture()
  const pkt = revisitPacket(0, 0)
  assert.equal(pkt.length, 8)
  ;(c as any).dispatch(0, 29, new ByteReader(pkt))
  assert.equal(rooms.length, 0)
  assert.equal(revisits.length, 1)
  assert.deepEqual({ x: revisits[0].x, y: revisits[0].y }, { x: 0, y: 0 })
})

test('D1：首访 mode=1 完整包仍走 onDungeonRoom（cleared=false、mapId、monsters 五字段形状不变）', () => {
  const { c, rooms, revisits } = capture()
  ;(c as any).dispatch(0, 29, new ByteReader(firstVisitPacket({ mode: 1 })))
  assert.equal(revisits.length, 0)
  assert.equal(rooms.length, 1)
  const r = rooms[0]
  assert.equal(r.cleared, false)
  assert.equal(r.mapId, 3)
  assert.equal(r.monsters.length, 1)
  assert.deepEqual(r.monsters[0], { spawnIndex: 7, objId: 500, monsterId: 100, level: 1, role: 3 })
})

test('D1：首访 mode=2（已清房）→ cleared=true', () => {
  const { c, rooms } = capture()
  ;(c as any).dispatch(0, 29, new ByteReader(firstVisitPacket({ mode: 2 })))
  assert.equal(rooms.length, 1)
  assert.equal(rooms[0].cleared, true)
})

test('D1：截断包（mode=1 但剩余不足完整首访头部）→ 走重访回调，不产生 mapId=0 的 onDungeonRoom', () => {
  const { c, rooms, revisits } = capture()
  // x,y,seed,hell,mode=1 后没有 mapId/mobCnt（只 2 字节头部）
  const pkt = new ByteWriter().u8(5).u8(6).u32(12345).u8(0).u8(1).toBytes()
  ;(c as any).dispatch(0, 29, new ByteReader(pkt))
  assert.equal(rooms.length, 0)
  assert.equal(revisits.length, 1)
  assert.deepEqual({ x: revisits[0].x, y: revisits[0].y }, { x: 5, y: 6 })
})

test('ROOM-02：首访对象条目与 hellEnabled 被解析（objects 字段 / hellEnabled 标志）', () => {
  const { c, rooms } = capture()
  ;(c as any).dispatch(0, 29, new ByteReader(firstVisitPacket({ mode: 1, withObject: true, hellEnabled: true })))
  assert.equal(rooms.length, 1)
  const r = rooms[0]
  assert.equal(r.objects?.length, 1)
  assert.deepEqual(r.objects[0], { binding: 0, uid: 4321, itemId: 5001, addInfo: 2, durability: 0, upgrade: 0, upgradeValue: 0 })
  assert.equal(r.hellEnabled, true)
})

// ---------------- PvfDungeonEngine 跨房间重访（按房间快照） ----------------

function makeEngineStub() {
  const loadCalls: number[] = []
  let finishLoading = 0
  const maps: Record<number, any> = {
    3: {
      width: 896,
      minY: 0,
      maxY: 480,
      walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
      pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
      pvfMonsters: [{ mobId: 100, champType: 0, x: 300, y: 240, z: 0, isBoss: false }],
      breakables: [{ poId: 900, x: 200, y: 250, z: 0, widthX: 40, widthY: 20, hp: 1, canDestroy: true, basicAni: '', hitAni: '', destroyAni: '', hitWav: '', destroyWav: '', specialBinding: 0 }],
      sounds: [],
    },
    4: {
      width: 896,
      minY: 0,
      maxY: 480,
      walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
      pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
      pvfMonsters: [{ mobId: 101, champType: 0, x: 500, y: 240, z: 0, isBoss: false }],
      breakables: [],
      sounds: [],
    },
  }
  const catalog: any = {
    loadDungeonRoomMap: async (mapId: number) => {
      loadCalls.push(mapId)
      return maps[mapId] ?? null
    },
    loadMonsterDef: async () => null,
    getItemIcon: async () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
  }
  const tooltip: any = { loadItem: async () => null, peekItem: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const res: any = { loadImg: async () => null }
  const client: any = { sendFinishLoading: () => { finishLoading++ }, sendDieMonster: () => {} }
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  return { engine, loadCalls, getFinish: () => finishLoading, maps }
}

test('ROOM-02/D1：跨房间重访（A 房杀 1 怪/破坏 1 物 → 离开 → B 房 → 回 A）恢复 A 自己的地图与本地状态', async () => {
  const { engine, loadCalls, getFinish, maps } = makeEngineStub()
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
  // 等 onDungeonInfo 的异步预载（preloadResultSprites / loadDungeonDef）在测试结束前完成，避免 unhandledRejection
  await new Promise((r) => setTimeout(r, 0))

  // 首访 A (0,0) mapId=3，带 1 怪 + 1 个绑定对象
  await engine.onDungeonRoom(
    { x: 0, y: 0, cleared: false, mapId: 3, monsters: [{ spawnIndex: 7, objId: 500, monsterId: 100, level: 1, role: 0 }], objects: [{ binding: 0, uid: 4321, itemId: 5001, addInfo: 2, durability: 0, upgrade: 0, upgradeValue: 0 }], hellEnabled: false },
    10,
  )
  assert.equal(engine.roomMap, maps[3])
  assert.equal(engine.monsters.length, 1)
  assert.equal(engine.breakables.length, 1)
  // 对象条目绑定到可破坏物
  assert.equal((engine.breakables[0] as any).dropObjId, 4321)
  assert.equal((engine.breakables[0] as any).dropItemId, 5001)

  // A 房：杀 1 怪、破坏 1 物（模拟本地状态变化）
  const aMonsters = engine.monsters
  const aBreakables = engine.breakables
  aMonsters[0].state = 'dead'
  aMonsters[0].hp = 0
  aBreakables[0].state = 'destroyed'
  engine.clearedRooms.add('0,0')

  // 首访 B (1,0) mapId=4
  await engine.onDungeonRoom(
    { x: 1, y: 0, cleared: false, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 101, level: 1, role: 0 }], objects: [], hellEnabled: false },
    10,
  )
  assert.equal(engine.roomMap, maps[4])
  assert.equal(engine.roomX, 1)
  assert.equal(engine.monsters[0].objId, 501)

  // 重访 A (0,0)：8 字节 mode=0
  engine.onDungeonRoomRevisit({ x: 0, y: 0, hellDifficulty: 0 })
  assert.equal(engine.roomX, 0)
  assert.equal(engine.roomY, 0)
  assert.equal(engine.roomMap, maps[3], '必须恢复 A 自己的地图（不是 B 的，也不调 mapId=0）')
  assert.equal(engine.monsters[0].state, 'dead', 'A 的已死怪仍为 dead')
  assert.equal(engine.breakables[0].state, 'destroyed', 'A 的已破坏物仍为 destroyed')
  assert.equal(engine.drops.length, 0, '未破坏前无掉落')
  assert.ok(engine.clearedRooms.has('0,0'))
  assert.ok(engine.visitedRooms.has('0,0') && engine.visitedRooms.has('1,0'))
  assert.equal((engine as any).roomDoorCooldownTicks, 45)
  // 位置按从右门进入 A 的方向计算：pg[1][0] - 56 = 880 - 56
  assert.equal(engine.px, 880 - 56)
  assert.ok(!loadCalls.includes(0), '绝不调用 loadDungeonRoomMap(0)')
  assert.deepEqual(loadCalls, [3, 4])
  // 首访 A + 首访 B + 重访 A = 3 次 1:40
  assert.equal(getFinish(), 3)

  // 重访后再次去 B（重访 B）：B 的活怪仍在（本地快照保留）
  engine.onDungeonRoomRevisit({ x: 1, y: 0, hellDifficulty: 0 })
  assert.equal(engine.roomMap, maps[4])
  assert.equal(engine.monsters[0].objId, 501)
  assert.equal(engine.monsters[0].state, 'stay')
  assert.ok(!loadCalls.includes(0))
})

test('ROOM-02：spawnIndex 直接索引 .map [monster] 取坐标（不是按 mobId 猜槽）', async () => {
  const { engine, maps } = makeEngineStub()
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  // mapId=3 的 pvfMonsters 有两个槽（0: mobId 100, x=300,y=240；1: mobId 100, x=500,y=240）
  maps[3].pvfMonsters = [
    { mobId: 100, champType: 0, x: 300, y: 240, z: 0, isBoss: false },
    { mobId: 100, champType: 0, x: 500, y: 240, z: 0, isBoss: false },
  ]
  await engine.onDungeonRoom(
    { x: 0, y: 0, cleared: false, mapId: 3, monsters: [{ spawnIndex: 1, objId: 600, monsterId: 100, level: 1, role: 0 }], objects: [], hellEnabled: false },
    10,
  )
  assert.equal(engine.monsters[0].x, 500, '按 spawnIndex=1 索引 pvfMonsters[1] 的 x=500（在 walkRect 内无需 clamp）')
  assert.equal(engine.monsters[0].y, 240)
})

test('ROOM-02：role===3 判 Boss（内部 role=4 + targetMonster），role 5(APC) 不判 Boss', async () => {
  const { engine } = makeEngineStub()
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await engine.onDungeonRoom(
    {
      x: 0, y: 0, cleared: false, mapId: 3,
      monsters: [
        { spawnIndex: 0, objId: 700, monsterId: 100, level: 3, role: 3 },
        { spawnIndex: 1, objId: 701, monsterId: 100, level: 3, role: 5 },
      ],
      objects: [], hellEnabled: false,
    },
    10,
  )
  const boss = engine.monsters.find((m) => m.objId === 700)!
  const apc = engine.monsters.find((m) => m.objId === 701)!
  assert.equal(boss.role, 4, '协议 role=3 的 Boss 内部统一记为 4（渲染/速度 helper 判定）')
  assert.equal(engine.targetMonster, boss)
  assert.equal(apc.role, 5, 'APC kind 5..8 不判 Boss（保留原 role）')
})

test('ROOM-02：cleared=true(mode=2) 首访仍加载地图与破坏物，但不生成怪', async () => {
  const { engine, loadCalls } = makeEngineStub()
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await engine.onDungeonRoom(
    { x: 0, y: 0, cleared: true, mapId: 3, monsters: [{ spawnIndex: 0, objId: 800, monsterId: 100, level: 1, role: 0 }], objects: [], hellEnabled: false },
    10,
  )
  assert.equal(engine.monsters.length, 0, 'cleared 首访不生成怪')
  assert.equal(engine.roomMap, (engine as any).roomMap)
  assert.ok(loadCalls.includes(3), 'cleared 首访仍按 mapId 加载地图')
  assert.ok(engine.clearedRooms.has('0,0'))
})

test('ROOM-02：可破坏物破坏发 1:42 isObject=true 并生成绑定的预生成掉落', async () => {
  let finish = 0
  const dieCalls: Array<{ obj: number; actor: number; isObject: boolean }> = []
  const loadCalls: number[] = []
  const maps: Record<number, any> = {
    3: {
      width: 896, minY: 0, maxY: 480,
      walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
      pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
      pvfMonsters: [],
      breakables: [{ poId: 900, x: 200, y: 250, z: 0, widthX: 40, widthY: 20, hp: 1, canDestroy: true, basicAni: '', hitAni: '', destroyAni: '', hitWav: '', destroyWav: '', specialBinding: 0 }],
      sounds: [],
    },
  }
  const catalog: any = {
    loadDungeonRoomMap: async (id: number) => { loadCalls.push(id); return maps[id] ?? null },
    loadMonsterDef: async () => null, getItemIcon: async () => null, loadDungeonDef: async () => null, preloadEffectAnis: async () => undefined,
  }
  const engine = new PvfDungeonEngine(
    {} as any, {} as any, { loadImg: async () => null } as any, catalog,
    { loadItem: async () => null, peekItem: () => null } as any,
    { playBgmTag: () => {}, playSfxTag: () => {} } as any,
    { sendFinishLoading: () => { finish++ }, sendDieMonster: (obj: number, actor: number, isObject: boolean) => { dieCalls.push({ obj, actor, isObject }) } } as any,
  )
  engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await engine.onDungeonRoom(
    { x: 0, y: 0, cleared: false, mapId: 3, monsters: [], objects: [{ binding: 0, uid: 4321, itemId: 5001, addInfo: 2, durability: 0, upgrade: 0, upgradeValue: 0 }], hellEnabled: false },
    10,
  )
  assert.equal(engine.breakables.length, 1)
  // 通过私有方法触发破坏（pctx 可选，只需 selfActorId 供 1:42）
  ;(engine as any).damageBreakablesInBox(0, 1000, 0, 1000, { selfActorId: 10001 })
  assert.equal(dieCalls.length, 1)
  assert.deepEqual(dieCalls[0], { obj: 900, actor: 10001, isObject: true }, '可破坏物 1:42 使用 isObject=true 与 poId')
  assert.equal(engine.drops.length, 1)
  assert.equal(engine.drops[0].objId, 4321, '掉落 objId = 0:29 对象条目 uid')
  assert.equal(engine.drops[0].itemId, 5001)
  assert.equal(engine.drops[0].count, 2)
  assert.equal(engine.breakables[0].state, 'destroyed')
  // 再次受击不重复发 1:42（dieSent 去重）
  ;(engine as any).damageBreakablesInBox(0, 1000, 0, 1000, { selfActorId: 10001 })
  assert.equal(dieCalls.length, 1)
})

test('ROOM-02：[special passive object] 解析按服务端同规则给带 [item] 动作条目编号（pvfCatalog 源码契约）', async () => {
  // 真实 PVF 文本解析在浏览器/worker 里做；这里对 pvfCatalog 源码做契约断言（token 流 + binding 自增）。
  const fs = await import('node:fs')
  const src = fs.readFileSync(new URL('../src/pvfCatalog.ts', import.meta.url), 'utf8')
  assert.ok(src.includes("type === '`[item]`' || type === '[item]'"), 'item 动作识别')
  assert.ok(src.includes('specialBinding: po.binding'), 'breakable 带 specialBinding')
  assert.ok(src.includes('specialPoRawLines'), '收集 SPO 原始行按 token 流解析')
})