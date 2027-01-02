// t66（P1 语义批·引擎层）行为/源码测试：
//  A-14：thinkTerm/destinationChangeTerm 不再当追/停节拍（每 tick 按 decision.action 行动；ai* 仅诊断快照；T55-THINK-DEST 已改写）
//  B-01：意图块不再直读 PROVISIONAL_FALLBACKS（B-01 三键由 decide 的 resolveCoef need() 同源产出 warnings）；attackYTol 回退告警
//  A-11：玩家受击动作按 .atk [damage reaction] 映射（down→down、damage→damage1、未实证 damage2 不采用；profile.lineA.hurtMotionByReaction 可覆盖）
//  A-12：hitStopRaw 变体 → delay/accel 变化 + 运行时 warnings（t65 逐项 warnings 经 warnOnce 去重）
//  B-04：攻击力自造下限已移除（Lv1 physAtk=10 不被 65+22Lv/45+18Lv 托底）；`.skl [level info]` 缺行走 resolveSkillMultiplierFromLevelInfo(null,…) 告警
//  B-05：状态异常时长/附加伤害与潜能爆发倍率/维持移入显式回退表（profile.statusEffects 可覆盖）+ 逐项告警
//  B-07/B-08/B-10：15 处矩形判定/15 处 maxHoldMs 字面量/fallback 帧窗 2..5 及局部框逐处 warnOnce 登记
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t66-p1-engine.test.ts
// 说明：harness 复用 t55-monster.test.ts 的 makeHarness/bootRoom/snap/freezeAttack（同构，pctx.physAtk=3000、goblin 300px/s、attackSpeed 400 等）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine, resolvePlayerHurtMotion, resolveT66StatusEffects, PLAYER_HURT_MOTION_DEFAULT, T66_STATUS_FALLBACKS } from '../../src/dungeonEngine.ts'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  decideMonsterAction,
  parseAniScript,
  parseMobScript,
  resolveSkillMultiplierFromLevelInfo,
} from '../../src/data-pvf/index.ts'
import {
  advanceMonsterIntentTimers,
  monsterAttackAniTiming,
  monsterChaseStep,
  resolvePlayerHurtFeedback,
} from '../../src/data/battleTiming.ts'
import { computeHitReaction, DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'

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
  catalog: any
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
  return { engine, mob: null, dieCalls, warns, pctx, hpEvents, catalog, restore: () => { console.warn = origWarn } }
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


const SRC_ENGINE66 = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')

/* ============================== A-14 / B-01 ============================== */

test('T66-A14：intent 节拍已撤销——源码不再调用 advanceMonsterIntentTimers/monsterChaseStep；每 tick 按 decision.action（decision.dx/dy）行动；ai* 仅诊断快照', () => {
  assert.ok(!SRC_ENGINE66.includes('const intentTick = advanceMonsterIntentTimers('), '引擎不再按 thinkTerm/destTerm 冻结意图（t66/A-14）')
  assert.ok(!SRC_ENGINE66.includes('const step = monsterChaseStep('), '引擎不再用旧目的地快照做 chase step（t66/A-14）')
  assert.ok(!SRC_ENGINE66.includes("decision.action === 'move' || m.aiChasing"), '移动条件不再含 || m.aiChasing 冻结')
  assert.ok(SRC_ENGINE66.includes('const dx = decision.dx') && SRC_ENGINE66.includes('const dy = decision.dy'), '移动直接消费 decision.dx/dy（每 tick 按当前 decision）')
  assert.ok(SRC_ENGINE66.includes("m.aiChasing = decision.action === 'move'"), 'aiChasing 诊断快照每 tick 同步当前 decision')
  assert.ok(SRC_ENGINE66.includes('m.aiDestX = this.px') && SRC_ENGINE66.includes('m.aiDestY = this.py'), 'aiDestX/Y 诊断快照每 tick 同步当前玩家位置')
  assert.ok(SRC_ENGINE66.includes('m.aiThinkMs = 0') && SRC_ENGINE66.includes('m.aiDestMs = 0'), 'aiThinkMs/aiDestMs 占位节拍未启用（置 0）')
  assert.ok(SRC_ENGINE66.includes("'t55:think-intent'") && SRC_ENGINE66.includes('占位节拍'), 't55:think-intent 告警保留并改为说明占位节拍未启用/语义未实证')
})

test('T66-B01：意图块不再直读 PROVISIONAL_FALLBACKS 三键（改由 decide.dx/dy 同源，B-01 三键经 resolveCoef 产出 warnings）；attackYTol 缺省回退有告警', () => {
  assert.ok(!SRC_ENGINE66.includes("PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale']"), '引擎不再直读 moveSpeed.yScale（t66/B-01）')
  assert.ok(!SRC_ENGINE66.includes("PROVISIONAL_FALLBACKS['ext:monster.attack.moveStopDxPx']"), '引擎不再直读 moveStopDxPx')
  assert.ok(!SRC_ENGINE66.includes("PROVISIONAL_FALLBACKS['ext:monster.attack.moveStopDyPx']"), '引擎不再直读 moveStopDyPx')
  assert.ok(!/PROVISIONAL_FALLBACKS\[[^\]]*\]\?\.value \?\?/.test(SRC_ENGINE66), '不再有 PROVISIONAL_FALLBACKS[...]?.value ?? 的静默兜底')
  assert.ok(!SRC_ENGINE66.includes('?? 0.65') && !SRC_ENGINE66.includes('?? 6'), '不再有 ?? 0.65 / ?? 6 静默兜底')
  assert.ok(!SRC_ENGINE66.includes('moveStopDxPx') && !SRC_ENGINE66.includes('moveStopDyPx'), '引擎不直读 moveStopDx/Dy（由 decide 同源输出）')
  assert.ok(SRC_ENGINE66.includes('t66:b01-attack-y-tol-fallback'), 'decision 未回传 attackVerticalTolerancePx 时显式回退 28 并 warnOnce 告警')
  // decide 的 B-01 同源：profile 覆盖 yScale 时 move 分支输出 moveYScale 与 dy 同值 + warnings 通道
  const pv: any = structuredClone(P as any)
  pv.monster = pv.monster ?? {}
  pv.monster.moveSpeed = { ...(pv.monster.moveSpeed ?? {}), yScale: { status: 'verified', value: 0.5, source: 'unit-test', note: 't66 unit' } }
  const mobCapsT: any = { moveSpeed: 300, attackDelayMs: 1500, hitRecovery: 500, width: 40, depth: 10, attackSpeed: 400, isRanged: false }
  const dec = decideMonsterAction({
    profile: pv,
    mob: mobCapsT,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 100, y: 200, z: 0, facingLeft: false } as any,
    target: { x: 600, y: 300, z: 0 },
    dtMs: 1000 / 60,
    rng: () => 0.5,
  })
  assert.equal(dec.action, 'move')
  assert.equal((dec as any).moveYScale, 0.5, 'decide 输出 moveYScale 采用 profile 覆盖值（verified 0.5）')
  // t73：速度改回旧 Web 显式包络（goblin 300 → ≈69.23 px/s = 1.153846 px/tick）；decide.dy = min(stepPx×yScale, |dy|-stopDy)，
  // 这里 |dy|=100 远大于阈值 → 未限幅，dy = stepPx × yScale(0.5)（与 moveYScale 同源）。
  const stepPx73 = Math.min(2.1, Math.max(0.85, 300 / 260)) * 60 * (1000 / 60) / 1000 // = 1.153846px/tick
  assert.ok(Math.abs(dec.dy - stepPx73 * 0.5) < 1e-9, 'decide.dy = stepPx × yScale(0.5)（与 moveYScale 同源；t73 包络速度）')
  assert.ok(Math.abs(dec.dy - (dec as any).moveYScale * stepPx73) < 1e-9, '意图块消费 decision.dy == stepPx × decision.moveYScale')
  // 缺省（无覆盖）→ 回退 0.65 并产出 warnings
  const decFb = decideMonsterAction({
    profile: P as any,
    mob: mobCapsT,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 100, y: 200, z: 0, facingLeft: false } as any,
    target: { x: 600, y: 300, z: 0 },
    dtMs: 1000 / 60,
    rng: () => 0.5,
  })
  assert.equal((decFb as any).moveYScale, 0.65, '无 profile 覆盖 → 回退 0.65（登记在 PROVISIONAL_FALLBACKS ext:monster.moveSpeed.yScale）')
  assert.ok(decFb.warnings.some((w) => w.includes('ext:monster.moveSpeed.yScale')), '回退 0.65 走 warnings 通道（不再静默）')
  assert.ok(decFb.fallbackUsed.includes('ext:monster.moveSpeed.yScale'))
})

/* ============================== A-11 ============================== */

test('T66-A11：玩家受击动作按 .atk [damage reaction] 映射（down→down；damage/缺失→damage1；damage2 未实证不采用；profile.lineA.hurtMotionByReaction 可覆盖）', () => {
  const down = resolvePlayerHurtMotion('down')
  assert.equal(down.motion, 'down', 'reaction=down → 倒地动作 down')
  assert.equal(down.reactionKind, 'down')
  assert.ok(down.warnings.some((w) => w.includes('[t66/A-11]') && w.includes('reaction=down')), 'down 映射产出 provisional 告警')
  const dmg = resolvePlayerHurtMotion('damage')
  assert.equal(dmg.motion, 'damage1')
  assert.equal(dmg.reactionKind, 'damage')
  assert.equal(resolvePlayerHurtMotion('damage except human').motion, 'damage1')
  assert.equal(resolvePlayerHurtMotion('none').motion, 'damage1')
  const missing = resolvePlayerHurtMotion(undefined)
  assert.equal(missing.motion, 'damage1', 'reaction 缺失 → 回退 damage1')
  assert.ok(missing.warnings.some((w) => w.includes('缺失/未就绪')), '缺失反应产出回退告警')
  // 重击 damage2 未实证 → 默认不采用（仅 profile 覆盖时可指定）
  assert.equal(PLAYER_HURT_MOTION_DEFAULT.damage, 'damage1')
  assert.equal(PLAYER_HURT_MOTION_DEFAULT.down, 'down')
  const over = resolvePlayerHurtMotion('damage', { damage: 'damage2' })
  assert.equal(over.motion, 'damage2', 'profile.lineA.hurtMotionByReaction 覆盖生效（可配置动作名）')
  // 引擎接入
  assert.ok(SRC_ENGINE66.includes('resolvePlayerHurtMotion(mobAtkDef?.damageReaction, hurtAnimOverrides)'), '引擎读取 monster .atk damageReaction 并映射')
  assert.ok(SRC_ENGINE66.includes('this.pMotion = hurtAnim.motion'), 'pMotion 写入映射结果（不再无条件 damage1）')
  assert.ok(SRC_ENGINE66.includes("this.pMotion === 'down'"), '硬直结束把 down 动作一并回归 stay')
  assert.ok(SRC_ENGINE66.includes('t66:hurt-anim:'), '受击动作映射逐项 warnOnce 告警')
})

/* ============================== A-12 ============================== */

test('T66-A12：hitStopRaw 变体 → delay/accel 变化；t65 逐项 warnings 经 resolvePlayerHurtFeedback 输出并在引擎 warnOnce 可见', () => {
  const pHit60 = computeHitReaction(DEFAULT_PHYSICS_PROFILE, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 500, mode: 'pve' })
  const pHit120 = computeHitReaction(DEFAULT_PHYSICS_PROFILE, { reactionClass: 1, hitStopRaw: 120, hitRecovery: 500, mode: 'pve' })
  assert.notEqual(pHit60.delayMs, pHit120.delayMs, 'hitStopRaw 60 vs 120 → delayMs 变化（profile.lineA.hitStopRaw 可调）')
  assert.ok(pHit120.delayMs > pHit60.delayMs, 'hitStopRaw 越大 delay 越大')
  const fb60 = resolvePlayerHurtFeedback({ damage: 30, hitstunMs: pHit60.delayMs, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: true }, { knockbackDecelPerMs: 1000 })
  const fb60b = resolvePlayerHurtFeedback({ damage: 30, hitstunMs: pHit60.delayMs, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: true }, { knockbackDecelPerMs: 1000 })
  assert.deepEqual(fb60, fb60b)
  assert.ok(fb60.warnings.some((w) => w.includes('t65/A-12') && w.includes('hitStopRaw=60')), 't65 逐项警告含 hitStopRaw 原值')
  assert.ok(fb60.warnings.some((w) => w.includes('uncertain')), '警告含 uncertain 标记')
  assert.ok(fb60.warnings.some((w) => w.includes('t49')), '保留 t49 玩家受击反馈 provisional 警告')
  const fb120 = resolvePlayerHurtFeedback({ damage: 30, hitstunMs: pHit120.delayMs, knockbackPxPerSec: 400, hitStopRaw: 120, hitStopRawUncertain: false }, { knockbackDecelPerMs: 1000 })
  assert.ok(fb120.warnings.some((w) => w.includes('hitStopRaw=120') && w.includes('已校准')), 'uncertain=false → 已校准标记')
  assert.notEqual(fb120.knockbackAccel, fb60.knockbackAccel, 'hitStopRaw 变体 → accel 变化')
  // 引擎：传 hitStopRaw/uncertain，并以 phitwarn:/t49: 前缀 warnOnce 去重
  assert.ok(SRC_ENGINE66.includes('hitStopRaw: this.profile.lineA.hitStopRaw.value'), '引擎把 profile.lineA.hitStopRaw.value 传入 resolvePlayerHurtFeedback（A-12）')
  assert.ok(SRC_ENGINE66.includes('hitStopRawUncertain: this.profile.lineA.hitStopRaw.uncertain !== false'))
  assert.ok(SRC_ENGINE66.includes('for (const w of pHit.warnings) this.warnOnce(`phitwarn:${w}`'), 'pHit 逐项 warnings 经 warnOnce 去重')
  assert.ok(SRC_ENGINE66.includes('for (const w of fb.warnings) this.warnOnce(`t49:${w}`'), 'fb 逐项 warnings 经 warnOnce 去重')
})

/* ============================== B-04 ============================== */

test('T66-B04：攻击力自造下限移除（Lv1 physAtk=10 不被 45+18Lv/65+22Lv 托底）；缺 .skl [level info] 走 resolveSkillMultiplierFromLevelInfo(null) 告警', () => {
  assert.ok(!SRC_ENGINE66.includes('65 + pctx.selfLevel * 22'), '技能 rawAtk 自造下限 65+22Lv 已移除')
  assert.ok(!SRC_ENGINE66.includes('45 + pctx.selfLevel * 18'), '普攻 baseAtk 自造下限 45+18Lv 已移除')
  assert.ok(SRC_ENGINE66.includes('const rawAtk = Math.max(pctx.physAtk, pctx.magAtk)'), 'rawAtk = max(physAtk, magAtk)（不再托底）')
  assert.ok(SRC_ENGINE66.includes('const baseAtk = Math.max(pctx.physAtk, pctx.magAtk)'), 'baseAtk = max(physAtk, magAtk)（不再托底）')
  assert.ok(SRC_ENGINE66.includes('resolveSkillMultiplierFromLevelInfo(null, mulW, mulF)'), 'else 分支走 resolveSkillMultiplierFromLevelInfo(null,…) 取 warning')
  const w: string[] = []
  const f: string[] = []
  const mul = resolveSkillMultiplierFromLevelInfo(null, w, f)
  assert.equal(mul.multiplier, 1)
  assert.equal(mul.flatBonus, 0)
  assert.ok(w.some((x) => x.includes('无 .skl [level info] 行') || x.includes('ext:combat.skillMultiplier')), '缺行 warning 出现')
  assert.ok(f.includes('ext:combat.skillMultiplier'))
  // 行为：Lv1 physAtk=10 → 普攻 baseDamage = round(10×1.0)=10（旧 45+18=63 托底）
  const h = makeHarness()
  try {
    h.pctx.selfLevel = 1
    h.pctx.physAtk = 10
    h.pctx.magAtk = 10
    ;(h.engine as any).performNormalAttack(h.pctx)
    const act: any = (h.engine as any).activeAction
    assert.ok(act, '普攻 activeAction 已建立')
    assert.equal(act.baseDamage, 10, `Lv1 physAtk=10 → baseDamage=10（不被 63 托底）；实际 ${act.baseDamage}`)
    assert.ok(h.warns.some((w2) => w2.includes('t66/B-04') && w2.includes('自造下限')), '下限移除告警出现')
  } finally {
    h.restore()
  }
})

/* ============================== B-05 ============================== */

test('T66-B05：状态异常时长/附加伤害、潜能爆发倍率/维持移入显式回退表（profile.statusEffects 可覆盖）+ 逐项告警；硬编码 8000/3500/2400/1.26/35000 不再直写', () => {
  const base = resolveT66StatusEffects(P)
  assert.equal(base.values.electroDurationMs, 8000)
  assert.equal(base.values.electroBonusPct, 0.24)
  assert.equal(base.values.electroBonusMin, 12)
  assert.equal(base.values.freezeDurationMs, 3500)
  assert.equal(base.values.stunDurationMs, 2400)
  assert.equal(base.values.miracleVisionMul, 1.26)
  assert.equal(base.values.miracleVisionDurationMs, 35000)
  assert.ok(base.warnings.some((w) => w.includes('ext:status.electro.durationMs') && w.includes('显式回退 8000')), '未覆盖时逐项告警（含键名/值）')
  assert.ok(base.warnings.some((w) => w.includes('ext:buff.miracleVision.mul') && w.includes('显式回退 1.26')))
  assert.ok(base.warnings.some((w) => w.includes('ext:buff.miracleVision.durationMs') && w.includes('显式回退 35000')))
  assert.ok(T66_STATUS_FALLBACKS['ext:status.electro.durationMs'].note.includes('provisional'))
  // profile.statusEffects 覆盖 → 值随之变化 + 覆盖告警
  const pv: any = { ...(P as any), statusEffects: { electroDurationMs: 1234, electroBonusPct: 0.5, electroBonusMin: 7, freezeDurationMs: 444, stunDurationMs: 555, miracleVisionMul: 2.0, miracleVisionDurationMs: 777 } }
  const over = resolveT66StatusEffects(pv)
  assert.equal(over.values.electroDurationMs, 1234)
  assert.equal(over.values.electroBonusPct, 0.5)
  assert.equal(over.values.electroBonusMin, 7)
  assert.equal(over.values.freezeDurationMs, 444)
  assert.equal(over.values.stunDurationMs, 555)
  assert.equal(over.values.miracleVisionMul, 2.0)
  assert.equal(over.values.miracleVisionDurationMs, 777)
  assert.ok(over.warnings.some((w) => w.includes('profile.statusEffects 覆盖') && w.includes('electroDurationMs = 1234')))
  // 引擎消费点外置（不再直写字面量）
  assert.ok(!SRC_ENGINE66.includes('mob.electroMs = 8000'), 'electroMs 8000 不再硬编码')
  assert.ok(!SRC_ENGINE66.includes('mob.freezeMs = 3500'))
  assert.ok(!SRC_ENGINE66.includes('mob.stunMs = 2400'))
  assert.ok(!SRC_ENGINE66.includes('? 1.26 : 1.0'))
  assert.ok(!SRC_ENGINE66.includes('this.miracleVisionMs = 35000'))
  assert.ok(SRC_ENGINE66.includes('mob.electroMs = fx.values.electroDurationMs'))
  assert.ok(SRC_ENGINE66.includes('mob.freezeMs = fx.values.freezeDurationMs'))
  assert.ok(SRC_ENGINE66.includes('mob.stunMs = fx.values.stunDurationMs'))
  assert.ok(SRC_ENGINE66.includes('statFx.values.miracleVisionMul'))
  assert.ok(SRC_ENGINE66.includes('statFx.values.miracleVisionDurationMs'))
})

/* ============================== B-07 / B-08 / B-10 ============================== */

test('T66-B07：15 处 applyHitboxDamage 矩形判定逐处带 skillId/动作名 warnOnce 登记（键 t66:skill-rect），未假称已数据化', () => {
  const calls = (SRC_ENGINE66.match(/this\.applyHitboxDamage\(/g) || []).length
  const keys = (SRC_ENGINE66.match(/'t66:skill-rect:/g) || []).length
  assert.equal(calls, 15, 'applyHitboxDamage 调用 15 处（实测）')
  assert.equal(keys, 15, '15 处逐处对应 warnOnce 登记（t66:skill-rect:*）')
  for (const tag of ['dashattack', 'jumpattack-swordman', 'gunner#4#7#3-no-frame', 'generic-class-skill', 'flamethrower#13#36', 'laser#39#41', 'projectile:quantum_warhead', 'projectile:grenade', 'projectile:cannon']) {
    assert.ok(SRC_ENGINE66.includes('t66:skill-rect:' + tag), `warnOnce 标签 ${tag}`)
  }
})

test('T66-B08：maxHoldMs 12 处字面量（t138 后：原 15 处中 #12/#14/#47 已数据化）逐技能 warnOnce 登记（t66:skill-hold）；已数据化 6 处保持不变', () => {
  const lit = (SRC_ENGINE66.match(/maxHoldMs:\s*(?:\d|isBoost|genDur)/g) || []).length
  const keys = (SRC_ENGINE66.match(/'t66:skill-hold:/g) || []).length
  assert.equal(lit, 12, 'maxHoldMs 字面量/三元 12 处（t138 数据化 #12/#14/#47 后：11 数值含 isBoost 三元 + genDur 三元；实测）')
  assert.equal(keys, 12, '12 处逐技能 warnOnce 登记（t66:skill-hold:*）；#12/#14/#47 的字面量告警已换为 t138 数据驱动登记')
  assert.ok(SRC_ENGINE66.includes('maxHoldMs: dashTiming.baseMs') && SRC_ENGINE66.includes('maxHoldMs: comboTiming.baseMs') && SRC_ENGINE66.includes('maxHoldMs: skTiming.baseMs'), '已数据化 3 处（dash/combo/skTiming）未改')
  assert.ok(SRC_ENGINE66.includes('t66:skill-hold:skill#62-miracle-vision') && SRC_ENGINE66.includes('t66:skill-hold:generic-class-skill'))
  assert.ok(
    SRC_ENGINE66.includes('t138:skill-hold:12-datadriven') &&
      SRC_ENGINE66.includes('t138:skill-hold:14-datadriven') &&
      SRC_ENGINE66.includes('t138:skill-hold:47-datadriven'),
    't138：枪手 #12（.skl 列 2）/ #14（aerialknee.ani）/ #47（attack1.ani）的 maxHoldMs 已数据驱动',
  )
})

test('T66-B10：fallback 帧窗 2..5 与 fallbackBox 局部框逐处带动作名 warnOnce（t66:b10-fallback:*）', () => {
  assert.ok(SRC_ENGINE66.includes('t66:b10-fallback:${stem}:localbox'), 'fallbackBox 局部框分支带动作名告警')
  assert.ok(SRC_ENGINE66.includes('t66:b10-fallback:${stem}:profile'), '.ani 未就绪 profile 回退分支带动作名告警')
  assert.ok(SRC_ENGINE66.includes('t66:b10-fallback:${stem}:frame2to5'), '帧窗 2..5 回退分支带动作名告警')
  assert.ok(SRC_ENGINE66.includes('isPlayerAttackFallbackFrame(frameIdx, hb.playerAttackFrameWindow ?? [2, 5])'), '帧窗改用 t65 的 isPlayerAttackFallbackFrame（profile 可覆盖 playerAttackFrameWindow；缺省 2..5）')
  assert.ok(SRC_ENGINE66.includes('resolveMeleeYTolerance('), 't66/B-09 消费点：近战 Y 容差经 t65 resolveMeleeYTolerance（profile 覆盖/回退 42 + warnOnce）')
  assert.ok(SRC_ENGINE66.includes('collectLineAProvisionalItems'), 't66/B-02/B-03 消费点：profile.lineAProvisional 逐项 warnOnce')
  assert.ok(SRC_ENGINE66.includes('greed:'), 't66/B-18 消费点：dungeonDef.warnings 逐项 warnOnce')
  assert.ok(SRC_ENGINE66.includes('mobdefaults:'), 't66/B-19 消费点：mobDef.warnings 逐项 warnOnce')
})
