// t72 S_C 独立复核（引擎行为层）：真实 PvfDungeonEngine + stepDungeon，自建最小桩（不复制 tests/ 的断言）。
// 覆盖：A-01 Boss 仅 role===3 且 HP 同源；A-14 每 tick 按 decision（切目标立即改向、不追旧目的地、ai* 仅诊断）；
// B-01 意图块与 decide 同源（默认 dx5/dy3.25；profile yScale=0.3 → dy=1.5）；B-04 低属性不被自造下限托底（普攻）；
// A-11 引擎受击动作/告警；R5-02 lineA 告警可达性（只读观察）。
// 运行：cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/sc-engine-probe.ts --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]
const dp = await import('../../src/data-pvf/index.ts')
const ppMod = await import('../../src/data/physicsProfile.ts')
const engMod = await import('../../src/dungeonEngine.ts')
const P: any = dp.A12_BASELINE_PROFILE
const PvfDungeonEngine = engMod.PvfDungeonEngine
const DT = 1000 / 60
const results: Array<{ name: string; ok: boolean; got?: unknown; want?: unknown }> = []
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)}${ok ? '' : ` want=${JSON.stringify(want)}`}`) }
const ok = (name: string, cond: boolean, got?: unknown) => { results.push({ name, ok: cond, got }); console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` got=${JSON.stringify(got)}`}`) }

const goblin = dp.parseMobScript(fs.readFileSync(path.join(webRoot, 'tests', 'data-pvf', 'fixtures', 'goblin.mob.txt'), 'utf8'), 'monster/goblin/goblin.mob')

function makeHarness(passProfile?: any) {
  const anis = new Map<string, any>()
  const map: any = {
    width: 896, minY: 0, maxY: 480, walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 100, x: 100, y: 250, z: 0, isBoss: false, spawnIndex: 0, tags: ['normal'] }],
    breakables: [], sounds: [],
  }
  const res: any = { getCachedAni: () => undefined, readAnis: async () => new Map(), loadImg: async () => null, readPvfText: async () => '' }
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map, loadMonsterDef: async () => null,
    ensureMonsterIndex: async () => new Map([[100, 'monster/goblin/goblin.mob']]),
    loadPvfAtk: async () => null, peekPvfAtk: () => null, loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined, ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: () => null, loadSkillCombatSpec: async () => null, getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null, loadItem: async () => null, peekItem: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const client: any = { sendFinishLoading: () => {}, sendDieMonster: () => {}, sendDieCharacter: () => {}, sendMoveMap: () => {}, sendPlayResult: () => {}, sendScoreScrollState: () => {}, sendCardSelectRightState: () => {}, sendGetItem: () => {}, sendUseCoin: () => {}, sendUseStackable: () => {}, sendSelectCard: () => {}, sendTutorialFlag: () => {} }
  const rig: any = { key: 'k', job: 0, titleName: '', weaponKey: '', layers: [{ order: 1050, partType: 'body', layerDir: 'character/swordman/animation', anis: {}, varCode: 0, varA: 0, varB: 0 }], loadedMotions: new Set(), readyMotions: new Set() }
  const hpEvents: number[] = []
  const pctx: any = {
    selfActorId: 10002, selfName: 'P', selfJob: 0, selfGrowType: 0, selfAwakening: 0, selfLevel: 60, selfMoveSpeed: 850,
    selfAttackSpeed: 850, selfCastSpeed: 700, selfHitRecovery: 500, selfJumpPower: 430, selfRig: rig,
    physAtk: 3000, magAtk: 3000, hpCur: 5000, hpMax: 5000, mpCur: 2000, mpMax: 2000, gold: 0, coins: 10,
    fatigueUsed: 0, fatigueMax: 0, bagItems: new Map(), quickSkills: new Map(), activeSlots: new Map(), allSkillSlots: new Map(), activeQuests: new Set(),
    onModifyHpMp: (hp: number, mp: number) => { pctx.hpCur = hp; if (typeof mp === 'number') pctx.mpCur = mp; hpEvents.push(hp) }, onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => { warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' ')) }
  const engine = passProfile ? new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client, passProfile) : new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P)
  return { engine: engine as any, pctx, warns, hpEvents, restore: () => { console.warn = origWarn }, map }
}
const snap = () => ({ mask: 0, justPressedCodes: new Set<string>(), heldCodes: new Set<string>(), mouseX: 0, mouseY: 0, mouseDownX: 0, mouseDownY: 0, mouseDown: false, mousePressed: false, mouseClicked: false, mouseJustReleased: false, mouseDoubleClicked: false, mouseRightClicked: false, wheelDelta: 0 }) as any

async function boot(h: any, room: any, bossX = 1, bossY = 2) {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX, bossY })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom({ ...room, cleared: false, objects: [], hellEnabled: false }, 60)
  return h.engine.monsters[0]
}

// ============ A-01 Boss 仅 role===3 + HP 同源 ============
{
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    // Boss 房 (1,2) 末位普通怪 role=0：不标 Boss、无 bossMul
    const mNormal = await boot(h, { x: 1, y: 2, mapId: 4, monsters: [{ spawnIndex: 0, objId: 601, monsterId: 100, level: 1, role: 0 }] })
    const hNormal = dp.computeMonsterMaxHp(P, 1, 0, 0, 60, null)
    eq('A-01 Boss 房 (1,2) 末位普通怪 role=0：LiveMonster.role 保持 0（不标 Boss），HP = 普通 HP（无 bossMul）', [mNormal.role, mNormal.hp, hNormal.maxHp], [0, hNormal.maxHp, hNormal.maxHp])
  } finally { h.restore() }
}
{
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    const mBoss = await boot(h, { x: 1, y: 2, mapId: 4, monsters: [{ spawnIndex: 0, objId: 602, monsterId: 100, level: 1, role: 3 }] })
    const hBoss = dp.computeMonsterMaxHp(P, 1, 0, 3, 60, null)
    const hNormal = dp.computeMonsterMaxHp(P, 1, 0, 0, 60, null)
    eq('A-01 role=3 → LiveMonster.role=4（内部 Boss）且 HP = computeMonsterMaxHp(role=3)（有 bossMul；> 普通 HP）', [mBoss.role, mBoss.hp, hBoss.maxHp, mBoss.hp > hNormal.maxHp], [4, hBoss.maxHp, hBoss.maxHp, true])
  } finally { h.restore() }
}

// ============ B-01 意图块与 decide 同源 ============
const moveBy = async (profileOverride: boolean) => {
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    const m = await boot(h, { x: 1, y: 0, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 100, level: 1, role: 0 }] })
    m.x = 100; m.y = 250; m.state = 'stay'; m.stateMs = 0; m.aiCooldownMs = 999999; m.attackDidHit = false; m.hitstunMs = 0; m.z = 0; m.vx = 0; m.vz = 0
    const pp = structuredClone(P)
    if (profileOverride) { pp.monster.moveSpeed = pp.monster.moveSpeed || {}; pp.monster.moveSpeed.yScale = { status: 'verified', value: 0.3, source: 'probe' } }
    h.engine.setVersionProfile(pp)
    h.engine.px = 500; h.engine.py = 300
    const before = { x: m.x, y: m.y }
    h.engine.stepDungeon(DT, snap(), h.pctx)
    const dec = dp.decideMonsterAction({ profile: pp, mob: null, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x: 100, y: 250, z: 0, facingLeft: false }, target: { x: 500, y: 300, z: 0 }, dtMs: DT, rng: () => 0 })
    return { dx: +(m.x - before.x).toFixed(3), dy: +(m.y - before.y).toFixed(3), aiDestX: m.aiDestX, aiThinkMs: m.aiThinkMs, aiDestMs: m.aiDestMs, aiChasing: m.aiChasing, decDx: dec.dx, decDy: +Number(dec.dy).toFixed(3), decAction: dec.action, warns: h.warns.slice() }
  } finally { h.restore() }
}
{
  const r = await moveBy(false)
  eq('B-01 引擎默认 profile：怪 (100,250)→玩家 (500,300) 一 tick 位移 dx=5、dy=3.25；与 decide 同参 dx=5、dy=3.25 完全一致', [r.dx, r.dy, r.decDx, r.decDy, r.decAction, r.aiChasing, r.aiDestX, r.aiThinkMs, r.aiDestMs], [5, 3.25, 5, 3.25, 'move', true, 500, 0, 0])
  ok('A-14 引擎告警含 [t66] 占位节拍说明（think/dest 语义未实证，占位未启用）', r.warns.some((w: string) => w.includes('[t66]') && w.includes('占位节拍')), r.warns.filter((w: string) => w.includes('[t66]')).slice(0, 2))
  const r2 = await moveBy(true)
  eq('B-01 引擎 profile 覆盖 yScale=0.3：dx=5、dy=1.5；与 decide 同参 dx=5、dy=1.5 一致（意图块与 decide 同源、不分叉）', [r2.dx, r2.dy, r2.decDx, r2.decDy], [5, 1.5, 5, 1.5])
}

// ============ A-14 每 tick 按 decision；切目标立即改向；不追旧目的地 ============
{
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    const m = await boot(h, { x: 1, y: 0, mapId: 4, monsters: [{ spawnIndex: 0, objId: 503, monsterId: 100, level: 1, role: 0 }] })
    m.x = 100; m.y = 250; m.state = 'stay'; m.stateMs = 0; m.aiCooldownMs = 999999; m.attackDidHit = false; m.hitstunMs = 0; m.z = 0; m.vx = 0; m.vz = 0
    const xsRight: number[] = []
    for (let i = 0; i < 5; i++) { h.engine.px = 700; h.engine.py = 250; h.engine.stepDungeon(DT, snap(), h.pctx); xsRight.push(+m.x.toFixed(2)) }
    const xsLeft: number[] = []
    for (let i = 0; i < 5; i++) { h.engine.px = 16; h.engine.py = 250; h.engine.stepDungeon(DT, snap(), h.pctx); xsLeft.push(+m.x.toFixed(2)) }
    const xAfterRight = xsRight[4]
    ok('A-14 玩家在右 5 tick：x 递增（每 tick +5）', JSON.stringify(xsRight) === JSON.stringify([105, 110, 115, 120, 125]), xsRight)
    ok('A-14 玩家切到左侧远处（px=16，|dx|=109>reach 72）后 5 tick：x 立即递减 [x-5, x-10, …, x-25]（不追旧目的地 700，无冻结）', JSON.stringify(xsLeft) === JSON.stringify([xAfterRight - 5, xAfterRight - 10, xAfterRight - 15, xAfterRight - 20, xAfterRight - 25]), { xAfterRight, xsLeft })
    eq('A-14 ai* 仅诊断快照：aiDestX=当前玩家 x(16)、aiThinkMs=0、aiDestMs=0、aiChasing=true（move 分支）', [m.aiDestX, m.aiThinkMs, m.aiDestMs, m.aiChasing], [16, 0, 0, true])
    const src = fs.readFileSync(path.join(webRoot, 'src', 'dungeonEngine.ts'), 'utf8')
    const callsAdvance = (src.match(/advanceMonsterIntentTimers\s*\(/g) || []).length
    const callsChase = (src.match(/monsterChaseStep\s*\(/g) || []).length
    ok('A-14/R5-01 源码：advanceMonsterIntentTimers / monsterChaseStep 仅 import（无调用点）；旧目的地快照冻结已撤销', callsAdvance === 0 && callsChase === 0, { advanceCalls: callsAdvance, chaseCalls: callsChase })
  } finally { h.restore() }
}

// ============ B-04 去自造下限（普攻低属性不被 45+18Lv 托底） ============
{
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    const m = await boot(h, { x: 1, y: 0, mapId: 4, monsters: [{ spawnIndex: 0, objId: 504, monsterId: 100, level: 1, role: 0 }] })
    m.x = 300; m.y = 250; m.state = 'stay'; m.aiCooldownMs = 999999
    h.engine.px = 100; h.engine.py = 250
    h.pctx.physAtk = 10; h.pctx.magAtk = 10; h.pctx.selfLevel = 60
    const snapX = snap(); snapX.justPressedCodes = new Set(['KeyX'])
    h.engine.stepDungeon(DT, snapX, h.pctx)
    const act = h.engine.activeAction
    const dmg = act?.melee?.damage ?? act?.baseDamage
    ok('B-04 普攻：physAtk=magAtk=10、Lv60 → melee.damage 约 9（= composeBasicAttackDamageTs(10, 1, damageBonus)，远小于旧下限 45+18×60=1125 → 自造下限已移除、不托底）', h.engine.pMotion === 'attack1' && typeof dmg === 'number' && dmg >= 1 && dmg <= 10, { pMotion: h.engine.pMotion, dmg })
    ok('B-04 引擎告警含 t66:attack-floor-removed（去下限明确告警）', h.warns.some((w: string) => w.includes('去自造下限') || w.includes('t66') && w.includes('floor') || w.includes('attack-floor') || w.includes('下限')), h.warns.filter((w: string) => w.includes('t66')).slice(0, 3))
  } finally { h.restore() }
}
{
  const src = fs.readFileSync(path.join(webRoot, 'src', 'dungeonEngine.ts'), 'utf8')
  ok('B-04 源码：普攻 baseAtk/技能 rawAtk 不再含 45+18Lv / 65+22Lv 自造下限；else 走 resolveSkillMultiplierFromLevelInfo(null) + warnOnce t66:B04-skill-fallback', !/45\s*\+\s*18\s*\*?\s*.*selfLevel/.test(src) && !/65\s*\+\s*22/.test(src) && src.includes('const baseAtk = Math.max(pctx.physAtk, pctx.magAtk)') && src.includes('const rawAtk = Math.max(pctx.physAtk, pctx.magAtk)') && src.includes('resolveSkillMultiplierFromLevelInfo(null, mulW, mulF)') && src.includes('t66:B04-skill-fallback'))
}

// ============ A-11 引擎受击动作映射（怪物命中玩家 → damage1 + 告警） ============
{
  const h = makeHarness(); h.engine.setVersionProfile(P)
  try {
    const m = await boot(h, { x: 1, y: 0, mapId: 4, monsters: [{ spawnIndex: 0, objId: 505, monsterId: 100, level: 1, role: 0 }] })
    m.x = 300; m.y = 250; m.state = 'stay'; m.stateMs = 0; m.aiCooldownMs = 0; m.attackDidHit = false; m.invulnMs = 0; m.hitstunMs = 0; m.z = 0
    let hpDropped = false
    for (let i = 0; i < 140 && !hpDropped; i++) {
      h.engine.px = m.x + 30; h.engine.py = m.y - 20; h.engine.pz = 0
      const hp0 = h.pctx.hpCur
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (h.pctx.hpCur < hp0) hpDropped = true
      if (!hpDropped && m.state === 'stay' && m.stateMs === 0 && i > 5) m.aiCooldownMs = 0
    }
    ok('A-11 怪物命中玩家：HP 实际减少（|dy|=20 命中，BF-R1-01 行为）；受击动作 = damage1（默认缺省；无 damageReaction 时回退）且告警含 t66/A-11', hpDropped && h.engine.pMotion === 'damage1' && h.warns.some((w: string) => w.includes('[t66/A-11]') || w.includes('A-11')), { hpDropped, pMotion: h.engine.pMotion, pHitstunMs: h.engine.pHitstunMs, fb: h.engine.pHurtFeedback && h.engine.pHurtFeedback.source, warns: h.warns.filter((w: string) => w.includes('A-11')).slice(0, 2) })
  } finally { h.restore() }
}

// ============ R5-02 lineA 告警可达性（只读观察，low） ============
{
  const h1 = makeHarness(ppMod.DEFAULT_PHYSICS_PROFILE); const h2 = makeHarness()
  try {
    const ctorWarns = h1.warns.some((w: string) => w.includes('t65/B-02-B-03'))
    h2.engine.setPhysicsProfile(ppMod.DEFAULT_PHYSICS_PROFILE)
    const setWarns = h2.warns.some((w: string) => w.includes('t65/B-02-B-03'))
    const n = h2.warns.filter((w: string) => w.includes('t65/B-02-B-03')).length
    const ld = ppMod.loadPhysicsProfileDetailed('ch12')
    const loadN = ld.warnings.filter((w: string) => w.includes('t65/B-02-B-03')).length
    eq('R5-02 观察：构造器传 profile → lineA t65/B-02-B-03 告警未输出（false）；调 setPhysicsProfile 后输出 21 条（与 round-5 一致）', [ctorWarns, setWarns, n], [false, true, 21])
    eq('R5-02 观察：loadPhysicsProfileDetailed(ch12).warnings 含 21 条 t65/B-02-B-03（main.ts:516 逐条 console.warn 仍保证可见）', loadN, 21)
  } finally { h1.restore(); h2.restore() }
}

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)