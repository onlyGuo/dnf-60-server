// t55（用户实机“怪物不会动、攻击和技能不对”）行为级测试：
//  A. 撤销 [fixed]→不追击：带 .map [fixed] 的普通怪在超出攻击距离时会位移接近玩家（P0）；
//  B. thinkTerm / destinationChangeTerm 意图节拍：think 到点重评意图、destination 到点重选目的地（玩家位置快照）；
//  C. 怪物攻击时序：decideMonsterAction 用 `.mob [attack motion]` `.ani` 帧时序（total=非哨兵时长、windup=首个 0x0F 帧起点）
//     ÷ attackSpeedScale；无 .ani 回退 220/520（timingSource='fallback'）；attackVerticalTolerancePx 随 decision 输出（O3 同源）；
//  D. 技能帧级判定 + 时长数据化：枪手 fastknee（.ani 565ms，帧 1 起有 0x0F 框）从矩形改帧级，命中发生在帧框时点而非施放当 tick。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t55-monster.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  decideMonsterAction,
  parseAniScript,
  parseMobScript,
} from '../../src/data-pvf/index.ts'
import {
  advanceMonsterIntentTimers,
  monsterAttackAniTiming,
  monsterChaseStep,
} from '../../src/data/battleTiming.ts'

const FIX_PATH = (name: string): string => fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url))
const FIX = (name: string): string => fs.readFileSync(FIX_PATH(name), 'utf8')
const FIX_BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(FIX_PATH(name)))
const P = A12_BASELINE_PROFILE
const goblinScript = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const goblinCaps = {
  moveSpeed: goblinScript.moveSpeed,
  attackDelayMs: goblinScript.attackDelayMs,
  hitRecovery: goblinScript.hitRecovery,
  width: goblinScript.width,
  depth: goblinScript.depth,
  attackSpeed: goblinScript.attackSpeed,
  isRanged: false,
}

/** A12 analysis/pvf/ani.json → monster/goblin/animation_goblin2/attack1.ani（5 帧 520ms；首个 0x0F 在帧 3：240–320ms）。 */
const goblinAttackAni = (() => {
  const raw: Array<{ delayMs: number; dmg: number[][]; atk: number[][] }> = [
    { delayMs: 80, dmg: [[-9, -5, -1, 31, 10, 59]], atk: [] },
    { delayMs: 80, dmg: [[-9, -5, -1, 31, 10, 59], [20, -2, 24, 19, 6, 19]], atk: [] },
    { delayMs: 80, dmg: [[-9, -5, -1, 31, 10, 66], [-21, -2, 53, 15, 5, 29]], atk: [] },
    { delayMs: 80, dmg: [[-9, -5, -1, 31, 10, 59], [22, -4, 8, 20, 6, 34]], atk: [[23, -10, 7, 31, 20, 32]] },
    { delayMs: 200, dmg: [[-9, -5, -1, 39, 10, 59]], atk: [] },
  ]
  const box = (a: number[]) => ({ x: a[0], y: a[1], z: a[2], w: a[3], h: a[4], d: a[5] })
  return {
    path: 'monster/goblin/animation_goblin2/attack1.ani',
    images: [],
    loop: false,
    shadow: true,
    frames: raw.map((f, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: f.delayMs, attackBoxes: f.atk.map(box), damageBoxes: f.dmg.map(box) })),
    totalMs: 520,
  } as any
})()

/** A12 analysis/pvf/ani.json → character/gunner/animation/fastknee.ani（5 帧 565ms；帧 1 起有 0x0F 框）。 */
const fastkneeAni = (() => {
  const box = (a: number[]) => ({ x: a[0], y: a[1], z: a[2], w: a[3], h: a[4], d: a[5] })
  const frames = [
    { delayMs: 125, atk: [] as any[] },
    { delayMs: 80, atk: [[0, -25, 0, 135, 50, 94], [-9, -18, -7, 72, 36, 59], [53, -10, 26, 33, 20, 33]] },
    { delayMs: 200, atk: [[14, -25, 22, 130, 50, 62]] },
    { delayMs: 80, atk: [] },
    { delayMs: 80, atk: [] },
  ]
  return {
    path: 'character/gunner/animation/fastknee.ani',
    images: [],
    loop: false,
    shadow: true,
    frames: frames.map((f, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: f.delayMs, attackBoxes: f.atk.map(box), damageBoxes: [] })),
    totalMs: 565,
  } as any
})()

const DT = 1000 / 60

interface Harness {
  engine: PvfDungeonEngine
  mob: any
  dieCalls: any[]
  warns: string[]
  pctx: any
  hpEvents: number[]
  restore: () => void
}

function makeHarness(opts: { attackSpeed?: number; selfJob?: number; anisExtra?: any[] } = {}): Harness {
  const anis = new Map<string, any>()
  const swordAttack1 = { path: 'character/swordman/animation/attack1.ani', images: [], loop: false, shadow: true, frames: Array.from({ length: 10 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 9 ? 150 : 50, attackBoxes: [], damageBoxes: [] })), totalMs: 600 }
  const swordAttack2 = { path: 'character/swordman/animation/attack2.ani', images: [], loop: false, shadow: true, frames: Array.from({ length: 11 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 10 ? 150 : 50, attackBoxes: [], damageBoxes: [] })), totalMs: 650 }
  const swordAttack3 = parseAniScript('character/swordman/animation/attack3.ani', FIX_BIN('swordman-attack3.ani.bin')).ani
  for (const a of [swordAttack1, swordAttack2, swordAttack3, goblinAttackAni, fastkneeAni, ...(opts.anisExtra ?? [])]) anis.set(a.path, a)
  const map = {
    width: 896,
    minY: 0,
    maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 100, champType: 0, x: 320, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: ['fixed', 'normal'] }],
    breakables: [],
    sounds: [],
  }
  const mobDef: any = {
    monsterId: 100,
    name: 'goblin',
    width: 40,
    depth: 10,
    floatingHeight: 0,
    isRanged: false,
    weight: 45000,
    hitRecovery: 500,
    moveSpeed: 300,
    attackDelayMs: 1500,
    sight: 300,
    faceIcon: null,
    anis: { stay: 'monster/goblin/animation_goblin2/stay.ani', move: '', attack: goblinAttackAni.path, damage: '', damage2: '', down: '', overturn: '' },
    parsed: { width: 40, depth: 10 },
    attackInfoPaths: ['AttackInfo/Attack1.atk'],
    attackSpeed: 400,
    hpMaxMultiplier: 70,
  }
  const res: any = {
    getCachedAni: (p: string) => anis.get(p),
    readAnis: async (paths: string[]) => {
      const m = new Map<string, any>()
      for (const p of paths) if (anis.has(p)) m.set(p, anis.get(p))
      return m
    },
    loadImg: async () => null,
    readPvfText: async () => '',
  }
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }], [2, { width: 40, depth: 10 }], [5, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[100, 'monster/goblin/goblin.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async () => undefined,
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: () => null,
    loadSkillCombatSpec: async () => null,
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const dieCalls: any[] = []
  const client: any = {
    sendFinishLoading: () => {},
    sendDieMonster: (objId: number, actor: number, isObject = false) => dieCalls.push({ objId, actor, isObject }),
    sendDieCharacter: () => {},
    sendMoveMap: () => {},
    sendPlayResult: () => {},
    sendScoreScrollState: () => {},
    sendCardSelectRightState: () => {},
    sendGetItem: () => {},
    sendUseCoin: () => {},
    sendUseStackable: () => {},
    sendSelectCard: () => {},
    sendTutorialFlag: () => {},
  }
  const selfJob = opts.selfJob ?? 0
  const rig = {
    key: 'k',
    job: selfJob,
    titleName: '',
    weaponKey: selfJob === 2 || selfJob === 5 ? 'hcan' : '',
    layers: [
      {
        order: 1050,
        partType: 'body',
        layerDir: selfJob === 2 || selfJob === 5 ? 'character/gunner/animation' : 'character/swordman/animation',
        anis: { attack1: swordAttack1.path, attack2: swordAttack2.path, attack3: swordAttack3.path },
        varCode: 0,
        varA: 0,
        varB: 0,
      },
    ],
    loadedMotions: new Set<string>(),
    readyMotions: new Set<string>(),
  }
  const hpEvents: number[] = []
  const pctx: any = {
    selfActorId: 10002,
    selfName: 'P',
    selfJob,
    selfGrowType: 0,
    selfAwakening: 0,
    selfLevel: 60,
    selfMoveSpeed: 850,
    selfAttackSpeed: opts.attackSpeed ?? 850,
    selfCastSpeed: 700,
    selfHitRecovery: 500,
    selfJumpPower: 430,
    selfRig: rig,
    physAtk: 3000,
    magAtk: 3000,
    hpCur: 5000,
    hpMax: 5000,
    mpCur: 2000,
    mpMax: 2000,
    gold: 0,
    coins: 10,
    fatigueUsed: 0,
    fatigueMax: 0,
    bagItems: new Map(),
    quickSkills: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: (hp: number, _mp: number) => {
      pctx.hpCur = hp
      hpEvents.push(hp)
    },
    onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return { engine, mob: null, dieCalls, warns, pctx, hpEvents, restore: () => { console.warn = origWarn } }
}

async function bootRoom(h: Harness): Promise<any> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom({ x: 1, y: 0, cleared: false, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 100, level: 1, role: 0 }], objects: [], hellEnabled: false }, 60)
  h.mob = h.engine.monsters[0]
  return h.mob
}
function snap(keys: string[] = []): any {
  return {
    mask: 0,
    justPressedCodes: new Set(keys),
    heldCodes: new Set(),
    mouseX: 0,
    mouseY: 0,
    mouseDownX: 0,
    mouseDownY: 0,
    mouseDown: false,
    mousePressed: false,
    mouseClicked: false,
    mouseJustReleased: false,
    mouseDoubleClicked: false,
    mouseRightClicked: false,
    wheelDelta: 0,
  }
}
function freezeAttack(mob: any): void {
  mob.aiCooldownMs = 999999
  mob.attackDidHit = true
}

test('T55-FIXED-MOVES（A，P0）：带 .map [fixed] 的普通怪在超出攻击距离时会位移接近玩家（不再站桩）', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    assert.equal(mob.fixed, true, '该怪 .map 行带 [fixed] 标记（tags 含 fixed）')
    assert.equal(mob.fixed, true)
    // 玩家在远处（右侧 380px），超出 reach → 怪物应进入 move 并向玩家移动
    h.engine.px = 700
    h.engine.py = mob.y
    h.engine.pz = 0
    h.engine.pFacingLeft = false
    freezeAttack(mob)
    const x0 = mob.x
    let moved = 0
    for (let i = 0; i < 40; i++) {
      h.engine.px = 700
      h.engine.py = mob.y
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (mob.x !== x0) moved++
    }
    // t73：速度回退旧 Web 显式包络（goblin 300 → clamp(300/260,0.85,2.1)px/tick×60Hz≈69.23 px/s → 1.153846px/tick）；
    // 40 tick 位移 ≈46.15px（旧期望 >50 基于未实证的 300 px/s 直消费，已随 t73 更新）。
    const expMove = Math.min(2.1, Math.max(0.85, 300 / 260)) * 40 // 1.153846 px/tick × 40 tick ≈ 46.15px
    assert.ok(mob.x > x0 + 20, `带 [fixed] 的怪必须移动接近玩家（玩家在右侧 → 怪向右移）：x ${x0} → ${mob.x}（t73 包络 40 tick 期望≈+${expMove.toFixed(2)}px；t49 旧逻辑会原地不动）`)
    assert.ok(Math.abs(mob.x - (x0 + expMove)) < 1.5, `t73 旧 Web 包络位移≈${expMove.toFixed(2)}px（实际 ${(mob.x - x0).toFixed(2)}px；非 300px/s 直消费的 200px）`)
    assert.ok(h.warns.some((w) => w.includes('[fixed] 标记') && w.includes('t55')), '[fixed] 语义未实证的说明性告警输出（文案含 [fixed] 标记 + t55）')
    assert.ok(!h.warns.some((w) => w.includes('原地不追击')), '不再有 t49 的「fixed=不追击」告警')
    assert.ok(mob.state === 'move' || mob.x !== x0)
  } finally {
    h.restore()
  }
})

test('T73-MOVE-SPEED（原 T55-MOVE-SPEED 更新）：怪物位移速率走旧 Web 显式包络（goblin 300 → ≈69.23 px/s = 1.153846 px/tick；不再未实证按 px/s 直消费）；无 player 输入时纯靠 decision.chase', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    h.engine.px = 700
    h.engine.py = mob.y
    const x0 = mob.x
    for (let i = 0; i < 12; i++) {
      h.engine.px = 700
      h.engine.py = mob.y
      h.engine.stepDungeon(DT, snap(), h.pctx)
    }
    // t73：12 tick ≈ 200ms；旧 Web 包络 goblin 300 → clamp(300/260,0.85,2.1)=1.153846px/tick×60Hz≈69.23 px/s → 12 tick ≈13.85px
    // （旧期望 60px 基于未实证的 300 px/s 直消费，已随 t73 更新）
    const exp = Math.min(2.1, Math.max(0.85, 300 / 260)) * 12 // 1.153846 px/tick × 12 tick ≈ 13.846px
    assert.ok(mob.x > x0 + 5 && mob.x < x0 + 25, `12 tick 位移 ≈ ${exp.toFixed(1)}px（t73 旧 Web 包络；玩家在右 → 怪向右）：${(mob.x - x0).toFixed(2)}`)
    assert.ok(Math.abs(mob.x - (x0 + exp)) < 1.0, `t73 包络 12 tick 位移≈${exp.toFixed(2)}px（实际 ${(mob.x - x0).toFixed(2)}px）`)
  } finally {
    h.restore()
  }
})

test('T55-THINK-DEST（t66/A-14 改写）：thinkTerm/destinationChangeTerm 不再当追/停节拍——每 tick 按 decision.action 行动；ai* 仅诊断快照（每 tick 同步当前玩家位置，无旧目的地冻结）', async () => {
  // t66/A-14：t57 审计判定 `.mob [think term]/[destination change term]` 的「重评追/停周期 / 重选目的地周期」语义未实证
  // （PC 由 .ai/CNRDAIThink 驱动、未接）→ t55 占位节拍撤销：回退为每 tick 按 decision.action 行动；ai* 字段仅诊断快照。
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    mob.def.thinkTermMs = 200
    mob.def.destinationChangeTermMs = 300
    h.engine.px = 700
    h.engine.py = mob.y
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.equal(mob.aiDestX, 700, '诊断快照：目的地 = 当前玩家位置')
    assert.equal(mob.aiDestY, mob.y, '诊断快照：aiDestY = 当前玩家 y')
    assert.equal(mob.aiChasing, true, '诊断快照：decision=move → aiChasing=true')
    assert.equal(mob.aiThinkMs, 0, '占位节拍未启用：aiThinkMs=0（不再倒计时）')
    assert.equal(mob.aiDestMs, 0, '占位节拍未启用：aiDestMs=0（不再倒计时）')
    assert.ok(h.warns.some((w) => w.includes('[t66]') && w.includes('占位节拍') && w.includes('未实证')), 't55:think-intent 告警保留并改为说明占位节拍未启用/语义未实证')
    // 玩家立刻换到怪物左侧远处（100）：下一 tick 就朝当前玩家位置追（不再保持旧目的地快照 700 向右）
    const xBefore = mob.x
    for (let i = 0; i < 5; i++) {
      h.engine.px = 100
      h.engine.py = mob.y
      h.engine.stepDungeon(DT, snap(), h.pctx)
    }
    assert.equal(mob.aiDestX, 100, '每 tick 同步当前玩家位置（旧 t55 断言 aiDestX===700 已撤销）')
    assert.ok(mob.x < xBefore, '玩家换到左侧 → 怪立即向左追（不再先跑向旧目的地 700）')
  } finally {
    h.restore()
  }
  // think=500 与 think=3000 行为一致（节拍不影响行为）；怪按当前 decision.action 每 tick 行动
  const run = async (term: number): Promise<number[]> => {
    const hh = makeHarness()
    try {
      const m = await bootRoom(hh)
      freezeAttack(m)
      m.def.thinkTermMs = term
      m.def.destinationChangeTermMs = term
      hh.engine.px = 700
      hh.engine.py = m.y
      const xs: number[] = []
      for (let i = 0; i < 30; i++) {
        hh.engine.px = 700
        hh.engine.py = m.y
        hh.engine.stepDungeon(DT, snap(), hh.pctx)
        xs.push(m.x)
      }
      return xs
    } finally {
      hh.restore()
    }
  }
  const xs500 = await run(500)
  const xs3000 = await run(3000)
  assert.deepEqual(xs500, xs3000, 'think=500 与 think=3000 行为完全一致（占位节拍未启用）')
  assert.ok(xs500[xs500.length - 1] > xs500[0], '怪按 decision.move 每 tick 前进（当前 decision 行动）')
  {
    // 纯函数节拍：think=200/dest=300，dt=100 → 每 2 次 think 到期、每 3 次 dest 到期（battleTiming 纯函数保留，但引擎不再消费）
    let t = { thinkMs: 200, destMs: 300 }
    const thinkDues: boolean[] = []
    const destDues: boolean[] = []
    for (let i = 0; i < 6; i++) {
      const r = advanceMonsterIntentTimers({ timers: t, dtMs: 100, thinkTermMs: 200, destinationChangeTermMs: 300 })
      t = r.timers
      thinkDues.push(r.thinkDue)
      destDues.push(r.destDue)
    }
    assert.deepEqual(thinkDues, [false, true, false, true, false, true])
    assert.deepEqual(destDues, [false, false, true, false, false, true])
    // 纯函数 chase step：阈值 12/6、yscape 0.65
    const s = monsterChaseStep({ x: 0, y: 0, destX: 100, destY: 100, speedPxPerSec: 300, dtMs: DT, yScale: 0.65, stopDxPx: 12, stopDyPx: 6 })
    assert.ok(Math.abs(s.dx - 300 * (DT / 1000)) < 1e-9)
    assert.ok(Math.abs(s.dy - 300 * (DT / 1000) * 0.65) < 1e-9)
    const s0 = monsterChaseStep({ x: 0, y: 0, destX: 5, destY: 3, speedPxPerSec: 300, dtMs: DT, yScale: 0.65, stopDxPx: 12, stopDyPx: 6 })
    assert.deepEqual(s0, { dx: 0, dy: 0 })
  }
})

test('T55-ATTACK-ANI（C）：怪物攻击 windup/total 由 `.mob [attack motion]` 的 `.ani` 帧时序推导（t102 默认 divide：goblin 400 → 600/1300；legacy opt-in 才 240/520）', () => {
  // 纯函数：goblin attack1.ani → total 520、首个 0x0F 帧（帧 3）起点 240、终点 320
  const timing = monsterAttackAniTiming(goblinAttackAni)
  assert.deepEqual(timing, { totalDurationMs: 520, hitFrameStartMs: 240, hitFrameEndMs: 320, source: 'ani' })
  assert.equal(monsterAttackAniTiming(null), undefined)
  // 无 0x0F 帧框的 .ani → 只有 total（windup 缺省 total/2）
  const noBox = { ...goblinAttackAni, frames: goblinAttackAni.frames.map((f: any) => ({ ...f, attackBoxes: [] })) }
  const t2 = monsterAttackAniTiming(noBox)
  assert.equal(t2?.totalDurationMs, 520)
  assert.equal(t2?.hitFrameStartMs, undefined)
  // decide：attackAni → timingSource 'ani'；t102 默认 divide：windup/total = .ani 原值 ÷ attackSpeed scale；goblin attackSpeed 400 → scale 0.4 → 600/1300
  const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 320, y: 240, z: 0, facingLeft: false, attackDidHit: false }
  const withAni = decideMonsterAction({ profile: P as any, mob: goblinCaps as any, state: attackState, target: { x: 380, y: 240, z: 0 }, dtMs: 220, reach: { isRanged: false, aniAttackReachPx: 54 }, attackAni: timing, rng: () => 0.5 })
  assert.equal(withAni.attack?.timingSource, 'ani')
  assert.equal(withAni.attack?.baseWindupMs, 240)
  assert.equal(withAni.attack?.baseTotalMs, 520)
  assert.equal(withAni.attack?.windupMs, 600, 't102 默认 divide：240/0.4=600')
  assert.equal(withAni.attack?.totalMs, 1300, 't102 默认 divide：520/0.4=1300')
  assert.equal(withAni.attack?.hitPoint, false, 'stateMs 0 + dt 220 < 600')
  assert.equal(withAni.attackSpeedScale, 0.4, 'scale 诊断值保留')
  assert.equal(withAni.attackSpeedScalePolicy, 'divide')
  assert.equal(withAni.attackSpeedScaleApplied, true)
  // 无 attackAni → 保持回退 220/520（timingSource 'fallback'）
  const noAni = decideMonsterAction({ profile: P as any, mob: botticelliCaps as any, state: { ...attackState, x: 600 }, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(noAni.attack?.timingSource, 'fallback')
  assert.equal(noAni.attack?.baseWindupMs, 220)
  assert.equal(noAni.attack?.baseTotalMs, 520)
  // 无 hitFrameStart 的 attackAni → baseWindup = total/2；默认 divide → 260/0.4=650
  const half = decideMonsterAction({ profile: P as any, mob: goblinCaps as any, state: attackState, target: { x: 380, y: 240, z: 0 }, dtMs: 100, reach: { isRanged: false, aniAttackReachPx: 54 }, attackAni: t2, rng: () => 0.5 })
  assert.equal(half.attack?.timingSource, 'ani')
  assert.equal(half.attack?.baseWindupMs, 260, '520/2')
  assert.equal(half.attack?.windupMs, 650, 't102 默认 divide：260/0.4=650')
  // legacy 显式 opt-in：旧 Web 不缩放基线 → 240/520
  const pL = structuredClone(P as any)
  ;(pL.monster as any).attackSpeed.scalePolicy = 'legacy'
  const legAni = decideMonsterAction({ profile: pL, mob: goblinCaps as any, state: attackState, target: { x: 380, y: 240, z: 0 }, dtMs: 220, reach: { isRanged: false, aniAttackReachPx: 54 }, attackAni: timing, rng: () => 0.5 })
  assert.equal(legAni.attack?.windupMs, 240)
  assert.equal(legAni.attack?.totalMs, 520)
  assert.equal(legAni.attack?.hitPoint, false, 'stateMs 0 + dt 220 < 240')
  assert.equal(legAni.attackSpeedScalePolicy, 'legacy')
  assert.equal(legAni.attackSpeedScaleApplied, false)
  // O3：attackVerticalTolerancePx 由 decide 输出（与盒 Y 同源；回退表 28）
  assert.equal(withAni.attackVerticalTolerancePx, 28)
  assert.equal(noAni.attackVerticalTolerancePx, 28)
  assert.equal(PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value, 28)
})

const botticelliScript = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
const botticelliCaps = {
  moveSpeed: botticelliScript.moveSpeed,
  attackDelayMs: botticelliScript.attackDelayMs,
  hitRecovery: botticelliScript.hitRecovery,
  width: botticelliScript.width,
  depth: botticelliScript.depth,
  attackSpeed: botticelliScript.attackSpeed,
  isRanged: false,
}

test('T55-ATTACK-ANI-ENGINE（C 行为）：goblin 带 [attack motion] → 引擎命中玩家发生在 `.ani` windup ÷ scale（t102 默认 divide：240/0.4=600ms；legacy 才 240ms）', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    mob.def.attackMotionPaths = ['Attack1.ani']
    mob.state = 'stay'
    mob.stateMs = 0
    mob.aiCooldownMs = 0
    mob.attackDidHit = false
    mob.invulnMs = 0
    h.engine.px = mob.x + 30
    h.engine.py = mob.y
    h.engine.pz = 0
    let firstAttackTick = -1
    let hitTick = -1
    let backToStayTick = -1
    for (let i = 0; i < 160; i++) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (firstAttackTick < 0 && mob.state === 'attack') firstAttackTick = i
      if (hitTick < 0 && h.hpEvents.length > 0) hitTick = i
      if (firstAttackTick >= 0 && backToStayTick < 0 && mob.state === 'stay') backToStayTick = i
    }
    assert.ok(firstAttackTick >= 0, '怪物进入 attack 状态')
    assert.ok(hitTick >= 0, '怪物攻击命中玩家（HP 下降）')
    const hitMs = (hitTick - firstAttackTick + 1) * DT
    // t102 默认 divide：windup 240/0.4=600ms（.ani 帧3 起点 ÷ attackSpeed 0.4）；legacy opt-in 才 240ms
    assert.ok(Math.abs(hitMs - 600) <= 2 * DT, `命中时点 ≈ 600ms（.ani 帧3 起点 240 ÷ 0.4；legacy 才 240ms）；实际 ${hitMs.toFixed(1)}ms`)
    if (backToStayTick >= 0) {
      const totalMs = (backToStayTick - firstAttackTick + 1) * DT
      assert.ok(Math.abs(totalMs - 1300) <= 3 * DT, `attack 持续 ≈ 1300ms（.ani 总时长 520 ÷ 0.4；legacy 才 520ms）；实际 ${totalMs.toFixed(1)}ms`)
    }
  } finally {
    h.restore()
  }
})

test('T55-SKILL-FRAME（D）：枪手膝撞（#4 fastknee）改 `.ani 0x0F` 帧级：时长 565ms 数据化、命中发生在帧 1 框时点（非施放当 tick）', async () => {
  const h = makeHarness({ selfJob: 2, attackSpeed: 950 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    h.engine.px = mob.x - 80
    h.engine.py = mob.y
    h.engine.pz = 0
    h.engine.pFacingLeft = false
    ;(h.engine as any).castPlayerSkill(4, 1, 'KeyZ', h.pctx)
    const act: any = (h.engine as any).activeAction
    assert.ok(act, '技能动作已创建')
    assert.equal(act.kind, 'melee')
    assert.equal(act.maxHoldMs, 565, 'maxHoldMs = fastknee .ani 非哨兵总时长 565ms（旧字面量 320）')
    assert.ok(Math.abs(act.actionScale - 0.95) < 1e-12, 'actionScale = attackSpeed 950 → 0.95')
    assert.ok(act.melee, 'fastknee .ani 有 0x0F 帧框 → melee 帧级判定状态已建（不再只走矩形）')
    assert.equal(h.engine.pMotion, 'fastknee')
    const hp0 = mob.hp
    // 施放当 tick 不应该立即扣血（旧 applyHitboxDamage 矩形会在 cast 时立即命中）
    assert.equal(mob.hp, hp0, 'cast 当 tick 不命中（帧级判定未到帧 1 框 [125,205]ms）')
    let hitPm = -1
    let hitTick = -1
    for (let i = 0; i < 60; i++) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (mob.hp < hp0 && hitTick < 0) {
        hitTick = i
        hitPm = h.engine.pMotionMs
        break
      }
    }
    assert.ok(hitTick >= 0, '帧级判定最终命中（mob hp 下降）')
    // fastknee 帧 1 = 125..205ms（缩放后 pMotionMs 累计）；命中时 pMotionMs 应在框窗内（允许 tick 粒度）
    assert.ok(hitPm >= 125 && hitPm <= 125 + 80 + DT, `命中发生在 fastknee 帧 1 窗口（pMotionMs=${hitPm.toFixed(1)}，帧 1 = 125..205）`)
    // 动作持续时间 ≈ 565/0.95 ≈ 595ms（35 tick）
    let aliveTicks = hitTick + 1
    while ((h.engine as any).activeAction && aliveTicks < 200) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      aliveTicks++
    }
    assert.ok(Math.abs(aliveTicks * DT - 565 / 0.95) <= 3 * DT, `fastknee 动作墙钟 ≈ 595ms；实际 ${(aliveTicks * DT).toFixed(1)}ms`)
  } finally {
    h.restore()
  }
})

test('T73-SPAWN-OUTSIDE：出生点在 walkRect 外时移动分支不把它拉回边界（不瞬移）；首步按 decision.dx 正常增量移动（t49 原坐标语义保留）', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    // walkRect = {x:16,y:156,w:864,h:184} → 可走区 x∈[34,862]、y∈[164,332]；出生在界外（.map 原坐标不 clamp，t49 C-03）
    mob.x = 10
    mob.y = 240
    freezeAttack(mob)
    h.engine.px = 700
    h.engine.py = 240
    h.engine.pz = 0
    h.engine.pFacingLeft = false
    const x0 = mob.x
    h.engine.stepDungeon(DT, snap(), h.pctx)
    const stepPx = Math.min(2.1, Math.max(0.85, 300 / 260)) * 60 * (DT / 1000) // ≈1.153846px（t73 legacy 包络）
    assert.ok(Math.abs(mob.x - (x0 + stepPx)) < 1e-6, `界外出生首步应按 dx 正常移动：${x0} → ${mob.x}（期望 ${x0 + stepPx}；旧 clamp 会瞬移到 34）`)
    assert.ok(mob.x < 34, '未被拉回 walkRect 边界 34（不瞬移）')
    // t49 出生越界告警只在出生时输出（本测试在 bootRoom 之后改坐标，属运行期越界）；确认源码该告警分支仍在（不静默）
    const deSrc = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
    assert.ok(deSrc.includes('超出可走矩形') && deSrc.includes('保留 .map 原坐标不 clamp'), 't49 出生越界告警仍保留（不静默）')
    // Y 轴：出生在 y<164 界外、朝界内（玩家 y 更大）移动 → 不拉回边界 164
    mob.x = 320
    mob.y = 150
    mob.state = 'stay'
    h.engine.px = 700
    h.engine.py = 200
    const y0 = mob.y
    h.engine.stepDungeon(DT, snap(), h.pctx)
    assert.ok(mob.y > y0 && mob.y < 164, `Y 界外朝内首步不拉回（${y0} → ${mob.y}；旧 clamp 会瞬移到 164）`)
  } finally {
    h.restore()
  }
})
