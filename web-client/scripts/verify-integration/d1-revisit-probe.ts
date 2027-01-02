// t44 独立复核：D1（0:29 重访 8 字节）解码 + PvfDungeonEngine 跨房间快照恢复 + 快照缺失兜底。
// 直接导入产品源码（src/a12Client.ts、src/dungeonEngine.ts），不引用 tests-integration 的断言/夹具。
// 运行：cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/d1-revisit-probe.ts --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { A12Client, ByteReader } from '../../src/a12Client'
import { PvfDungeonEngine } from '../../src/dungeonEngine'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const results: Array<{ name: string; ok: boolean; got?: unknown; want?: unknown }> = []
const check = (name: string, ok: boolean, got?: unknown, want?: unknown) => {
  results.push({ name, ok, got, want })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`)
}

function fakeCore(): any {
  return {
    init: () => ({ ok: true }),
    reset: () => {},
    step: () => '',
    snapshot: () => '',
    replayGolden: () => ({ ok: true, frames: 0 }),
    aesEncrypt: (p: Uint8Array) => p,
    aesDecrypt: (p: Uint8Array) => p,
    zlibDecompress: (p: Uint8Array) => p,
    obfuscate: (p: Uint8Array) => p,
    deobfuscate: (p: Uint8Array) => p,
    checksum: (p: Uint8Array) => p.length,
  }
}

// ---------- 1) a12Client.dispatch(0, 29) 字节层解码 ----------
const c: any = new A12Client(fakeCore(), 'http://x')
const seen: { rooms: any[]; revisits: any[] } = { rooms: [], revisits: [] }
c.callbacks = {
  onDungeonRoom: (r: any) => seen.rooms.push(r),
  onDungeonRoomRevisit: (r: any) => seen.revisits.push(r),
}

// 与 t20 证据 ws-frames.jsonl 中 bodyHex 完全相同的 8 字节（0000393000000000）
const bodyHex = '0000393000000000'
const pkt8 = Uint8Array.from(Buffer.from(bodyHex, 'hex'))
check('8 字节重访包长度', pkt8.length === 8)
c.dispatch(0, 29, new ByteReader(pkt8))
check('8 字节 → onDungeonRoomRevisit 触发 1 次', seen.revisits.length === 1, seen.revisits.length, 1)
check('8 字节 → 不触发 onDungeonRoom（无 mapId=0 误包）', seen.rooms.length === 0, seen.rooms.length, 0)
check('8 字节解码 x=0,y=0,hellDifficulty=0', JSON.stringify(seen.revisits[0]) === JSON.stringify({ x: 0, y: 0, hellDifficulty: 0 }), seen.revisits[0], { x: 0, y: 0, hellDifficulty: 0 })
check('seed 字段 = 12345 (0x3039) 与 bodyHex 一致', Buffer.from(bodyHex, 'hex').readUInt32LE(2) === 12345)

// 另一组坐标与 hell=1
const pkt8b = Uint8Array.from(Buffer.from('0b07a1b2c3d40201', 'hex')) // x=11,y=7,seed=0xd4c3b2a1,hell=2,mode=1
// mode=1 且剩余 0 < 4 → 也按重访（截断保护）；这里的 hell=2 原样传回
const seenB = { rooms: [] as any[], revisits: [] as any[] }
const cB: any = new A12Client(fakeCore(), 'http://x')
cB.callbacks = { onDungeonRoom: (r: any) => seenB.rooms.push(r), onDungeonRoomRevisit: (r: any) => seenB.revisits.push(r) }
cB.dispatch(0, 29, new ByteReader(pkt8b))
check('截断/极短包（mode!=0 但余<4）仍走重访回调且坐标/hell 原样', seenB.rooms.length === 0 && seenB.revisits.length === 1 && seenB.revisits[0].x === 11 && seenB.revisits[0].y === 7 && seenB.revisits[0].hellDifficulty === 2, seenB.revisits[0], { x: 11, y: 7, hellDifficulty: 2 })

// 首访 mode=1 完整包（手写字节，非复用产品 ByteWriter）：x=0,y=0,seed=12345,hell=0,mode=1,mapId=3,mobCnt=1,怪 14B,u8 objCount=1,u8 binding=0,u16 uid=4321,u32 itemId=5001,u32 addInfo=2,u16 dur=0,u8 upg=0,u16 upgVal=0,u8 hellEnabled=1
const b = Buffer.alloc(10 + 2 + 1 + 14 + 1 + 16 + 1)
let o = 0
b.writeUInt8(0, o); o += 1; b.writeUInt8(0, o); o += 1; b.writeUInt32LE(12345, o); o += 4; b.writeUInt8(0, o); o += 1; b.writeUInt8(1, o); o += 1
b.writeUInt16LE(3, o); o += 2; b.writeUInt8(1, o); o += 1
b.writeUInt16LE(0, o); o += 2; b.writeUInt32LE(7, o); o += 4; b.writeUInt16LE(500, o); o += 2; b.writeUInt16LE(100, o); o += 2; b.writeUInt8(1, o); o += 1; b.writeUInt8(3, o); o += 1; b.writeUInt8(0, o); o += 1; b.writeUInt8(0, o); o += 1
b.writeUInt8(1, o); o += 1
b.writeUInt8(0, o); o += 1; b.writeUInt16LE(4321, o); o += 2; b.writeUInt32LE(5001, o); o += 4; b.writeUInt32LE(2, o); o += 4; b.writeUInt16LE(0, o); o += 2; b.writeUInt8(0, o); o += 1; b.writeUInt16LE(0, o); o += 2
b.writeUInt8(1, o); o += 1
const cC: any = new A12Client(fakeCore(), 'http://x')
const seenC = { rooms: [] as any[], revisits: [] as any[] }
cC.callbacks = { onDungeonRoom: (r: any) => seenC.rooms.push(r), onDungeonRoomRevisit: (r: any) => seenC.revisits.push(r) }
cC.dispatch(0, 29, new ByteReader(b))
const rC = seenC.rooms[0]
check('首访 mode=1 完整包 → onDungeonRoom（非重访）', seenC.revisits.length === 0 && seenC.rooms.length === 1 && rC.cleared === false && rC.mapId === 3, { revisits: seenC.revisits.length, rooms: seenC.rooms.length, r: rC && { cleared: rC.cleared, mapId: rC.mapId } })
check('首访怪物行解析 spawnIndex=7,objId=500,monsterId=100,level=1,role=3', JSON.stringify(rC.monsters) === JSON.stringify([{ spawnIndex: 7, objId: 500, monsterId: 100, level: 1, role: 3 }]), rC.monsters)
check('首访对象条目解析 + hellEnabled=true', rC.objects.length === 1 && rC.objects[0].uid === 4321 && rC.objects[0].itemId === 5001 && rC.objects[0].addInfo === 2 && rC.hellEnabled === true, { objects: rC.objects, hellEnabled: rC.hellEnabled })
check('首访 mode=1 → 无 onDungeonRoomRevisit', seenC.revisits.length === 0)

// mode=2（cleared）首访
// mode 字节偏移：x(1)+y(1)+seed(4)+hell(1) = 6 → mode 位于索引 6？逐字节：x=0..0，y=1，seed=2..5，hell=6，mode=7。
const b2 = Buffer.from(b)
b2[7] = 2
const cD: any = new A12Client(fakeCore(), 'http://x')
const seenD = { rooms: [] as any[], revisits: [] as any[] }
cD.callbacks = { onDungeonRoom: (r: any) => seenD.rooms.push(r), onDungeonRoomRevisit: (r: any) => seenD.revisits.push(r) }
cD.dispatch(0, 29, new ByteReader(b2))
check('首访 mode=2 → onDungeonRoom cleared=true', seenD.rooms.length === 1 && seenD.rooms[0].cleared === true, seenD.rooms[0] && seenD.rooms[0].cleared)

// ---------- 2) PvfDungeonEngine 跨房间重访 ----------
const loadCalls: number[] = []
let finishLoading = 0
const maps: Record<number, any> = {
  3: {
    width: 896, minY: 0, maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 100, champType: 0, x: 300, y: 240, z: 0, isBoss: false }, { mobId: 100, champType: 0, x: 520, y: 260, z: 0, isBoss: false }],
    breakables: [{ poId: 900, x: 200, y: 250, z: 0, widthX: 40, widthY: 20, hp: 1, canDestroy: true, basicAni: '', hitAni: '', destroyAni: '', hitWav: '', destroyWav: '', specialBinding: 0 }],
    sounds: [],
  },
  4: {
    width: 896, minY: 0, maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 101, champType: 0, x: 460, y: 250, z: 0, isBoss: false }],
    breakables: [],
    sounds: [],
  },
}
const catalog: any = {
  loadDungeonRoomMap: async (mapId: number) => { loadCalls.push(mapId); return maps[mapId] ?? null },
  loadMonsterDef: async () => null,
  getItemIcon: async () => null,
  loadDungeonDef: async () => null,
  preloadEffectAnis: async () => undefined,
}
const tooltip: any = { loadItem: async () => null, peekItem: () => null }
const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
const res: any = { loadImg: async () => null }
const client: any = { sendFinishLoading: () => { finishLoading++ }, sendDieMonster: () => {} }
const engine: any = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
await new Promise((r) => setTimeout(r, 0))

await engine.onDungeonRoom(
  { x: 0, y: 0, cleared: false, mapId: 3, monsters: [{ spawnIndex: 1, objId: 500, monsterId: 100, level: 1, role: 0 }], objects: [{ binding: 0, uid: 4321, itemId: 5001, addInfo: 2, durability: 0, upgrade: 0, upgradeValue: 0 }], hellEnabled: false },
  10,
)
check('首访 A：map[3]、按 spawnIndex=1 取坐标 x=520', engine.roomMap === maps[3] && engine.monsters.length === 1 && engine.monsters[0].x === 520, { x: engine.monsters[0]?.x })
check('首访 A：对象条目绑定到破坏物（dropObjId=4321, dropItemId=5001）', engine.breakables[0]?.dropObjId === 4321 && engine.breakables[0]?.dropItemId === 5001, { dropObjId: engine.breakables[0]?.dropObjId, dropItemId: engine.breakables[0]?.dropItemId })
const aMonsters = engine.monsters
const aBreakables = engine.breakables
const aDrops = engine.drops
const aMap = engine.roomMap
// 本地状态变化：怪死、物毁、加一个掉落、标记已清
aMonsters[0].state = 'dead'; aMonsters[0].hp = 0
aBreakables[0].state = 'destroyed'
aDrops.push({ objId: 777, itemId: 7001, count: 1, x: 210, y: 240 } as any)
engine.clearedRooms.add('0,0')

await engine.onDungeonRoom(
  { x: 1, y: 0, cleared: false, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 101, level: 1, role: 0 }], objects: [], hellEnabled: false },
  10,
)
check('首访 B：map[4]、怪 objId=501', engine.roomMap === maps[4] && engine.monsters[0]?.objId === 501)
check('首访 A/B 后 loadCalls 恰为 [3,4]', JSON.stringify(loadCalls) === '[3,4]', loadCalls, [3, 4])

// 重访 A（8 字节 mode=0 解码出的回调参数）
engine.onDungeonRoomRevisit({ x: 0, y: 0, hellDifficulty: 0 })
check('重访 A：恢复 A 自己的 map（不是 B）', engine.roomMap === maps[3] && engine.roomMap === aMap)
check('重访 A：恢复 A 自己的 monsters 引用且怪仍 dead/hp=0', engine.monsters === aMonsters && engine.monsters[0].state === 'dead' && engine.monsters[0].hp === 0, { state: engine.monsters[0]?.state, hp: engine.monsters[0]?.hp })
check('重访 A：breakables 引用恢复且仍 destroyed', engine.breakables === aBreakables && engine.breakables[0].state === 'destroyed', engine.breakables[0]?.state)
check('重访 A：drops 引用恢复（已拾取/已生成掉落保留）', engine.drops === aDrops && engine.drops.length === 1 && engine.drops[0].objId === 777, { len: engine.drops.length, objId: engine.drops[0]?.objId })
check('重访 A：clearedRooms 保留 0,0；visitedRooms 含 0,0 与 1,0', engine.clearedRooms.has('0,0') && engine.visitedRooms.has('0,0') && engine.visitedRooms.has('1,0'))
check('重访 A：roomLoading 收尾 false 且照常发 1:40', engine.roomLoading === false && finishLoading === 3, { roomLoading: engine.roomLoading, finishLoading })
check('重访 A：绝不调用 loadDungeonRoomMap(0)，loadCalls 仍 [3,4]', !loadCalls.includes(0) && JSON.stringify(loadCalls) === '[3,4]', loadCalls)
check('重访 A：坐标/进入位置按 dx<0 从右门进入（880-56=824）', engine.roomX === 0 && engine.roomY === 0 && engine.px === 824, { x: engine.roomX, y: engine.roomY, px: engine.px })
check('重访 A：门冷却重置 45', engine.roomDoorCooldownTicks === 45, engine.roomDoorCooldownTicks)

// 再重访 B（应从 A 回到 B 的快照）
engine.onDungeonRoomRevisit({ x: 1, y: 0, hellDifficulty: 0 })
check('重访 B：map[4]、怪 objId=501 仍活（stay），不调 mapId=0', engine.roomMap === maps[4] && engine.monsters[0].objId === 501 && engine.monsters[0].state === 'stay' && !loadCalls.includes(0), { map: engine.roomMap === maps[4], state: engine.monsters[0]?.state, loadCalls })
check('重访 B：finishLoading=4（每次重访都发 1:40）', finishLoading === 4, finishLoading)

// ---------- 3) 快照缺失兜底：不卡死 ----------
const finishBefore = finishLoading
const loadBefore = loadCalls.slice()
let threw = false
try {
  engine.onDungeonRoomRevisit({ x: 5, y: 5, hellDifficulty: 0 })
} catch {
  threw = true
}
check('快照缺失（5,5）：不抛异常、roomLoading=false、仍发 1:40', threw === false && engine.roomLoading === false && finishLoading === finishBefore + 1, { threw, roomLoading: engine.roomLoading, finish: finishLoading - finishBefore })
check('快照缺失：不调用 loadDungeonRoomMap(0)，也不新增地图加载调用', JSON.stringify(loadCalls) === JSON.stringify(loadBefore) && !loadCalls.includes(0), loadCalls)
check('快照缺失：保留当前地图（B map[4]）不卡死', engine.roomMap === maps[4])

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)