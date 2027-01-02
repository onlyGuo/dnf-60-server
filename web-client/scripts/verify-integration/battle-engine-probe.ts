// t44 S_B 独立复核：引擎行为探针——出生点不 clamp（.map 原坐标保留，越界仅告警）、[fixed] 标记传播到 LiveMonster。
// 自建最小桩（不引用 tests-integration/tests/battle 的夹具代码）。
// 运行：cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/battle-engine-probe.ts --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const results: Array<{ name: string; ok: boolean; got?: unknown; want?: unknown }> = []
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)}${ok ? '' : ` want=${JSON.stringify(want)}`}`) }

const loadCalls: number[] = []
let finishLoading = 0
const maps: Record<number, any> = {
  3: {
    width: 896, minY: 0, maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [
      { spawnIndex: 0, mobId: 100, x: 999, y: 60, z: 0, isBoss: false, isFixed: true, tags: ['fixed', 'normal'] },
      { spawnIndex: 1, mobId: 100, x: 520, y: 240, z: 0, isBoss: false, isFixed: false, tags: ['normal'] },
    ],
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
const engine: any = new PvfDungeonEngine({} as any, {} as any, { loadImg: async () => null } as any, catalog, { loadItem: async () => null, peekItem: () => null } as any, { playBgmTag: () => {}, playSfxTag: () => {} } as any, { sendFinishLoading: () => { finishLoading++ }, sendDieMonster: () => {} } as any)
const warns: string[] = []
const origWarn = console.warn
console.warn = (...a: any[]) => { warns.push(a.join(' ')) }
engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 0, bossY: 2 })
await new Promise((r) => setTimeout(r, 0))

// 房间 (0,0) 的 .map 出生点：怪物 0 的 (999,60) 远在 walkRect (16,156,864,184) 之外；怪物 1 (520,240) 在内。
await engine.onDungeonRoom({ x: 0, y: 0, cleared: false, mapId: 3, monsters: [{ spawnIndex: 0, objId: 500, monsterId: 100, level: 1, role: 0 }, { spawnIndex: 1, objId: 501, monsterId: 100, level: 1, role: 0 }], objects: [], hellEnabled: false }, 10)
const m0 = engine.monsters.find((m: any) => m.objId === 500)
const m1 = engine.monsters.find((m: any) => m.objId === 501)
eq('出生点不 clamp：越界 .map 坐标 (999,60) 原样保留（不夹到 [64,860]×[168,330]）', [m0?.x, m0?.y], [999, 60])
eq('在界内坐标 (520,240) 原样保留（对照）', [m1?.x, m1?.y], [520, 240])
console.warn = origWarn
const outWarnHit = warns.some((w) => w.includes('t49mobout') || w.includes('保留 .map 原坐标不 clamp'))
eq('越界出生点产生告警（t49mobout / 保留 .map 原坐标不 clamp），不静默', outWarnHit, true)
eq('[fixed] 标记传播：isFixed=true → LiveMonster.fixed=true；非 fixed → false', [m0?.fixed, m1?.fixed], [true, false])
eq('地图加载：仅调用 loadDungeonRoomMap(3) 一次，roomLoading 收尾、1:40 已发一次', [JSON.stringify(loadCalls), engine.roomLoading, finishLoading], ['[3]', false, 1])

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results, warns }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)