// t52 行为级测试（BF-R1-01/02/03/04/05 + t50 X 普攻未命中排查）：
// 不用字符串锚点，而是实例化 PvfDungeonEngine（最小桩）真实跑 stepDungeon 循环，验证：
//  - X 普攻完整命中链路（伤害/击杀上行 1:42 语义）与近战 Y 容差同源；
//  - BF-R1-03 连段窗口与缩放后动作时长联动（850 攻速 attack1 结束后按 X → attack2）；
//  - BF-R1-02 跳跃普攻 remainMs 与缩放动作时钟一致；
//  - BF-R1-01 怪物发起容差 ↔ 攻击盒 Y 同源（decideMonsterAction × mobAttackBoxAt × hurtBoxAt 交叉断言 + 引擎实际命中玩家）；
//  - BF-R1-04 读条首击等待（spec 延迟就绪时不丢 [casting time]）；
//  - BF-R1-05 monsterReachInput 的 readAnis reject 不产生 unhandled rejection。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/battle-behavior.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  decideMonsterAction,
  hurtBoxAt,
  parseAniScript,
  parseMobScript,
  resolveMobHurtDims,
  resolvePlayerHurtDims,
} from '../../src/data-pvf/index.ts'
import {
  PLAYER_MELEE_VERTICAL_TOLERANCE_PX,
  meleeAttackYHalfDepth,
  monsterAttackBoxHalfDepth,
  mobAttackBoxAt,
  resolveComboWindowMs,
} from '../../src/data/battleTiming.ts'

const FIX_PATH = (name: string): string => fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url))
const FIX = (name: string): string => fs.readFileSync(FIX_PATH(name), 'utf8')
const FIX_BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(FIX_PATH(name)))
const P = A12_BASELINE_PROFILE

const swordmanAttack3 = parseAniScript('character/swordman/animation/attack3.ani', FIX_BIN('swordman-attack3.ani.bin')).ani
const goblinAttackAni = (() => {
  // A12 analysis/pvf/ani.json → monster/goblin/animation_goblin2/attack1.ani（5 帧 520ms；帧3 有 0x0F 框 → reach 54；0x0E → 42/5/66）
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
    frames: raw.map((f, i) => ({
      imageIndex: 0,
      spriteIndex: i,
      posX: 0,
      posY: 0,
      delayMs: f.delayMs,
      attackBoxes: f.atk.map(box),
      damageBoxes: f.dmg.map(box),
    })),
    totalMs: 520,
  } as any
})()
function framesAni(path: string, delays: number[]): any {
  return {
    path,
    images: [],
    loop: false,
    shadow: true,
    frames: delays.map((d, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: d, attackBoxes: [], damageBoxes: [] })),
    totalMs: delays.reduce((a, b) => a + b, 0),
  }
}
// 剑士地面三段真实帧 delay（attack1 10 帧 600ms、attack2 11 帧 650ms、attack3 真实 fixture 9 帧 550ms）
const swordAttack1 = framesAni('character/swordman/animation/attack1.ani', [50, 50, 50, 50, 50, 50, 50, 50, 50, 150])
const swordAttack2 = framesAni('character/swordman/animation/attack2.ani', [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 150])
// 剑士 jumpattack 真实帧（6 帧 300ms；帧 2 有 0x0F 框 [13,-13,-11,88,26,167]）
const swordJumpAttack = (() => {
  const delays = [100, 50, 50, 40, 30, 30]
  return {
    path: 'character/swordman/animation/jumpattack.ani',
    images: [],
    loop: false,
    shadow: true,
    frames: delays.map((d, i) => ({
      imageIndex: 0,
      spriteIndex: i,
      posX: 0,
      posY: 0,
      delayMs: d,
      attackBoxes: i === 2 ? [{ x: 13, y: -13, z: -11, w: 88, h: 26, d: 167 }] : [],
      damageBoxes: [],
    })),
    totalMs: 300,
  } as any
})()
// 剑士 dashattack 真实帧（10 帧 630ms；帧 2..8 有 0x0F 框）
const swordDashAttack = (() => {
  const delays = [100, 80, 50, 100, 60, 60, 60, 60, 30, 30]
  return {
    path: 'character/swordman/animation/dashattack.ani',
    images: [],
    loop: false,
    shadow: true,
    frames: delays.map((d, i) => ({
      imageIndex: 0,
      spriteIndex: i,
      posX: 0,
      posY: 0,
      delayMs: d,
      attackBoxes: i >= 2 && i <= 8 ? [{ x: 10, y: -13, z: 0, w: 120, h: 26, d: 100 }] : [],
      damageBoxes: [],
    })),
    totalMs: 630,
  } as any
})()

const goblinScript = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const gunnerChr = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob') // 占位（玩家 chr 尺寸用手工 40/10）
void gunnerChr
const goblinCaps = {
  moveSpeed: goblinScript.moveSpeed,
  attackDelayMs: goblinScript.attackDelayMs,
  hitRecovery: goblinScript.hitRecovery,
  width: goblinScript.width,
  depth: goblinScript.depth,
  floatingHeight: goblinScript.floatingHeight,
  attackSpeed: goblinScript.attackSpeed,
  isRanged: false,
}

interface Harness {
  engine: PvfDungeonEngine
  mob: any
  dieCalls: Array<{ objId: number; actor: number; isObject: boolean }>
  warns: string[]
  pctx: any
  hpEvents: number[]
  restore: () => void
}

function makeHarness(opts: { attackSpeed?: number; hitRecovery?: number; selfJob?: number; mobDef?: any; anisExtra?: any[] } = {}): Harness {
  const anis = new Map<string, any>()
  for (const a of [swordmanAttack3, goblinAttackAni, swordAttack1, swordAttack2, swordJumpAttack, swordDashAttack, ...(opts.anisExtra ?? [])]) anis.set(a.path, a)
  const map = {
    width: 896,
    minY: 0,
    maxY: 480,
    walkRects: [{ x: 16, y: 156, w: 864, h: 184 }],
    pathgatePos: [[16, 234], [880, 234], [448, 156], [448, 340]],
    pvfMonsters: [{ mobId: 100, champType: 0, x: 320, y: 240, z: 0, isBoss: false, spawnIndex: 0, tags: [] }],
    breakables: [],
    sounds: [],
  }
  const mobDef = opts.mobDef ?? {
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
    anis: {
      stay: 'monster/goblin/animation_goblin2/stay.ani',
      move: '',
      attack: 'monster/goblin/animation_goblin2/attack1.ani',
      damage: '',
      damage2: '',
      down: '',
      overturn: '',
    },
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
  const dieCalls: Harness['dieCalls'] = []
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
        anis: {
          attack1: swordAttack1.path,
          attack2: swordAttack2.path,
          attack3: swordmanAttack3.path,
          jumpattack: swordJumpAttack.path,
          dashattack: swordDashAttack.path,
        },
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
    selfHitRecovery: opts.hitRecovery ?? 500,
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
  console.warn = (...a: any[]) => {
    warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  }
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return {
    engine,
    mob: null,
    dieCalls,
    warns,
    pctx,
    hpEvents,
    restore: () => {
      console.warn = origWarn
    },
  }
}

async function bootRoom(h: Harness, room: { x: number; y: number; mapId: number; monsters: any[] } = { x: 1, y: 0, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 100, level: 1, role: 0 }] }): Promise<any> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom({ ...room, cleared: false, objects: [], hellEnabled: false }, 60)
  const mob = h.engine.monsters[0]
  h.mob = mob
  return mob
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
/** 冻结怪物（不攻击/不移动/不转向），便于只测玩家侧行为。 */
function pinMob(mob: any): void {
  mob.aiCooldownMs = 999999
  mob.attackDidHit = true
  mob.state = 'stay'
  mob.stateMs = 0
  mob.facingLeft = false
}
const DT = 1000 / 60

test('T52-X-HIT：X 普攻完整命中链路（真实 goblin `.mob`/0x0E + 剑士 attack1 帧）→ 伤害/击杀上行 1:42 语义', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    pinMob(mob)
    // 玩家在怪物左侧 30px、面朝右（与 t50 截图一致的贴身站位）
    h.engine.px = mob.x - 30
    h.engine.py = mob.y
    h.engine.pz = 0
    h.engine.pFacingLeft = false
    const hp0 = mob.hp
    const dieBefore = h.dieCalls.length
    let firstHitTick = -1
    for (let i = 0; i < 80; i++) {
      pinMob(mob)
      h.engine.px = mob.x - 30
      h.engine.py = mob.y
      h.engine.pFacingLeft = false
      h.engine.stepDungeon(DT, snap(i === 1 ? ['KeyX'] : []), h.pctx)
      if (mob.hp < hp0 && firstHitTick < 0) firstHitTick = i
    }
    assert.ok(mob.hp < hp0, `X 普攻必须造成伤害（hp ${hp0} → ${mob.hp}）`)
    assert.ok(firstHitTick >= 0, '命中发生')
    // 伤害数字（dmgTexts）或击杀上行（1:42 sendDieMonster）至少其一；hp 足够低时应击杀并上行（t50 用 1:42 计数判命中）
    const died = h.engine.monsters[0].state === 'dead'
    assert.ok(h.engine.totalHitsDealt >= 1, 'totalHitsDealt 增加（1:42 语义的本地计数）')
    assert.ok(died || mob.hp < hp0)
    if (died) assert.ok(h.dieCalls.length > dieBefore, '怪物死亡 → sendDieMonster（1:42 上行）被调用')
  } finally {
    h.restore()
  }
})

test('T52-X-YTOL：近战 Y 容差与 hurtbox 同源（|dy| ≤ 42 命中；旧 18–21px 死区消除）', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    pinMob(mob)
    // mobHurtDims 带 0x0E → halfH 5；boxHalfH（attack1 fallback h=32/2=16）→ 旧有效 |dy| ≤ 20；新容差 42
    assert.equal(PLAYER_MELEE_VERTICAL_TOLERANCE_PX, 42)
    assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }), 39, '42+2-5=39 → halfH 39，攻击盒 Y 半深 39（旧 16）')
    const hits: Record<number, boolean> = {}
    for (const dy of [0, 20, 21, 30, 40, 42, 43, 44, 50]) {
      const m = h.engine.monsters[0]
      m.hp = m.hpMax
      m.state = 'stay'
      m.stateMs = 0
      m.deadSent = false
      m.invulnMs = 0
      m.vx = 0
      m.vz = 0
      m.z = 0
      ;(h.engine as any).activeAction = null
      ;(h.engine as any).comboResetMs = 0
      ;(h.engine as any).comboStep = 0
      ;(h.engine as any).hitstopTicks = 0
      h.engine.pDashing = false
      const hp0 = m.hp
      for (let i = 0; i < 80; i++) {
        pinMob(m)
        m.x = mob.x
        m.y = mob.y
        h.engine.px = m.x - 30
        h.engine.py = m.y + dy
        h.engine.pz = 0
        h.engine.pFacingLeft = false
        h.engine.stepDungeon(DT, snap(i === 1 ? ['KeyX'] : []), h.pctx)
      }
      hits[dy] = m.hp < hp0
    }
    // 容差 42 为「保证内」；meleeAttackYHalfDepth 的 +2 兜 round 边界 → 实际命中带 |dy| ≤ 43（42+1 取整余量）
    for (const dy of [0, 20, 21, 30, 40, 42, 43]) assert.equal(hits[dy], true, `|dy|=${dy} 应命中（容差 42 内，含 round 余量）`)
    for (const dy of [44, 50]) assert.equal(hits[dy], false, `|dy|=${dy} 应不命中（容差 42 外）`)
  } finally {
    h.restore()
  }
})

test('T52-COMBO-WINDOW（BF-R1-03）：850 攻速 attack1 墙钟 ~706ms 结束后按 X 进入 attack2（连段 2/3 不丢）', async () => {
  const h = makeHarness({ attackSpeed: 850 })
  try {
    const mob = await bootRoom(h)
    pinMob(mob)
    h.engine.px = mob.x - 30
    h.engine.py = mob.y
    h.engine.pFacingLeft = false
    // 第一次按 X → attack1
    for (let i = 0; i < 3; i++) {
      pinMob(mob)
      h.engine.stepDungeon(DT, snap(i === 1 ? ['KeyX'] : []), h.pctx)
    }
    let act: any = (h.engine as any).activeAction
    assert.ok(act, 'attack1 动作已创建')
    assert.equal(h.engine.pMotion, 'attack1')
    assert.equal(act.maxHoldMs, 600, 'attack1 基时长 = .ani 600ms')
    assert.ok(Math.abs(act.actionScale - 0.85) < 1e-12)
    const window0 = (h.engine as any).comboResetMs
    assert.ok(window0 >= Math.round(600 / 0.85) + 1, `连段窗口 ${window0} ≥ attack1 墙钟 ${Math.round(600 / 0.85)}ms`)
    // 等待动作自然结束（不按 X）；墙钟需 ≥ 600/0.85 ≈ 706ms ≈ 43 tick
    let ticks = 3
    while ((h.engine as any).activeAction && ticks < 200) {
      pinMob(mob)
      h.engine.stepDungeon(DT, snap([]), h.pctx)
      ticks++
    }
    assert.equal((h.engine as any).activeAction, null, 'attack1 动作自然结束')
    assert.ok(Math.abs(ticks * DT - 600 / 0.85) <= 2 * DT, `attack1 墙钟 ≈ 600/0.85 (${ticks} tick)`)
    // 动作结束后（未超过窗口）立即按 X：连段应进入 attack2（旧固定 700ms 窗口此时 comboStep 已清零 → 又是 attack1）
    assert.equal((h.engine as any).comboStep, 1, 'comboStep 仍为 1（窗口未过期）')
    pinMob(mob)
    h.engine.stepDungeon(DT, snap(['KeyX']), h.pctx)
    act = (h.engine as any).activeAction
    assert.ok(act, '第二段动作已创建')
    assert.equal(h.engine.pMotion, 'attack2', 'attack1 结束后按 X → attack2（自然连段 2 生效）')
    assert.equal(act.maxHoldMs, 650, 'attack2 基时长 = .ani 650ms')
    // 读完 attack2 并第三次按 X → attack3（.ani 550ms）
    ticks = 0
    while ((h.engine as any).activeAction && ticks < 200) {
      pinMob(mob)
      h.engine.stepDungeon(DT, snap([]), h.pctx)
      ticks++
    }
    pinMob(mob)
    h.engine.stepDungeon(DT, snap(['KeyX']), h.pctx)
    act = (h.engine as any).activeAction
    assert.equal(h.engine.pMotion, 'attack3', 'attack2 结束后按 X → attack3')
    assert.equal(act.maxHoldMs, 550)
    // 纯函数窗口口径
    assert.equal(resolveComboWindowMs(706, 250), 956)
    assert.ok(resolveComboWindowMs(600 / 0.85) > 600 / 0.85)
  } finally {
    h.restore()
  }
})

test('T52-JUMP-TIMING（BF-R1-02）：跳跃普攻 remainMs 按缩放时钟（850 攻速 ≈ 353ms 存活；高攻速不拖长）', async () => {
  for (const attackSpeed of [850, 1700]) {
    const h = makeHarness({ attackSpeed })
    try {
      const mob = await bootRoom(h)
      pinMob(mob)
      h.engine.px = mob.x - 30
      h.engine.py = mob.y
      h.engine.pz = 200
      h.engine.pvz = 0
      h.engine.pFacingLeft = false
      let aliveTicks = 0
      for (let i = 0; i < 120; i++) {
        pinMob(mob)
        h.engine.pz = 200 // 固定在空中，只测 remainMs 时钟（不让落地清空）
        h.engine.pvz = 0
        h.engine.stepDungeon(DT, snap(i === 1 ? ['KeyX'] : []), h.pctx)
        if ((h.engine as any).jumpAttack) aliveTicks++
        else if (i > 2) break
      }
      const expected = 300 / (attackSpeed / 1000)
      const actualMs = aliveTicks * DT
      assert.ok(Math.abs(actualMs - expected) <= 2.5 * DT, `attackSpeed=${attackSpeed}: jumpAttack 存活 ${actualMs.toFixed(1)}ms ≈ ${expected.toFixed(1)}ms（旧实现固定 300ms）`)
    } finally {
      h.restore()
    }
  }
})

test('T52-MOB-TOLERANCE（BF-R1-01）：发起容差(28) 与攻击盒 Y 半深同源 → 容差内必重叠、容差外不发起；旧值有 10–28 死区', () => {
  const tol = PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value!
  assert.equal(tol, 28)
  // 真实 goblin + 真实 .ani 0x0E：mobHurtDims halfH=5；玩家 gunner .chr 40/10 → halfH=5
  const goblinDims = resolveMobHurtDims(P, { width: goblinScript.width, depth: goblinScript.depth, floatingHeight: goblinScript.floatingHeight }, { down: false })
  const playerDims = resolvePlayerHurtDims(P, { width: 40, depth: 10 }, { down: false })
  assert.equal(goblinDims.halfH, 5)
  assert.equal(playerDims.halfH, 5)
  const halfDepth = monsterAttackBoxHalfDepth({ mobHalfH: goblinDims.halfH, playerHalfH: playerDims.halfH, verticalTolerancePx: tol })
  assert.equal(halfDepth, 25, '28 + 2 - 5 = 25（> 28+5-... 保证 |dy|≤28 两盒 Y 严格相交）')
  const mobX = 320
  const mobY = 240
  for (let dy = 0; dy <= tol; dy++) {
    // 玩家在怪物右侧 30px（|dx| ≤ reach 54 → decide 会 attack）、上方 dy
    const px = mobX + 30
    const py = mobY - dy
    const dec = decideMonsterAction({
      profile: P as any,
      mob: goblinCaps as any,
      state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: mobX, y: mobY, z: 0, facingLeft: false },
      target: { x: px, y: py, z: 0 },
      dtMs: DT,
      reach: { isRanged: false, aniAttackReachPx: 54 },
      rng: () => 0.5,
    })
    // |dx| 30 ≤ 54 → 发起；容差内 → attack
    if (dy <= tol) {
      assert.equal(dec.action, 'attack', `dy=${dy} 容差内应发起攻击（reach=${dec.reachPx}）`)
      assert.equal(dec.facingLeft, false)
      const box = mobAttackBoxAt({ x: mobX, y: mobY, z: 0, facingLeft: dec.facingLeft, reach: dec.reachPx, halfDepth, height: goblinDims.height })
      const playerBox = hurtBoxAt(px, py, 0, playerDims)
      const overlap = box.x < playerBox.x + playerBox.w && box.x + box.w > playerBox.x && box.y < playerBox.y + playerBox.h && box.y + box.h > playerBox.y && box.z < playerBox.z + playerBox.d && box.z + box.d > playerBox.z
      assert.equal(overlap, true, `dy=${dy}：容差内攻击盒必须与玩家 hurtbox 重叠（修复后 halfDepth=${halfDepth}）`)
      // 证明旧值（halfDepth=mobDims.halfH=5）在 dy∈[10,28] 必然落空 → 死区真实存在
      if (dy >= 10) {
        const oldBox = mobAttackBoxAt({ x: mobX, y: mobY, z: 0, facingLeft: dec.facingLeft, reach: dec.reachPx, halfDepth: goblinDims.halfH, height: goblinDims.height })
        const oldOverlap = oldBox.x < playerBox.x + playerBox.w && oldBox.x + oldBox.w > playerBox.x && oldBox.y < playerBox.y + playerBox.h && oldBox.y + oldBox.h > playerBox.y
        assert.equal(oldOverlap, false, `dy=${dy}：旧 halfDepth=5 时不相交（BF-R1-01 死区）`)
      }
    }
  }
  // 容差外不发起
  const outside = decideMonsterAction({
    profile: P as any,
    mob: goblinCaps as any,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: mobX, y: mobY, z: 0, facingLeft: false },
    target: { x: mobX + 30, y: mobY - (tol + 1), z: 0 },
    dtMs: DT,
    reach: { isRanged: false, aniAttackReachPx: 54 },
    rng: () => 0.5,
  })
  assert.notEqual(outside.action, 'attack', '容差外不发起攻击')
})

test('T52-MOB-HIT（BF-R1-01 行为）：goblin 在 |dy|=20（旧 10–28 死区）发起攻击 → 实际命中玩家（HP 减少/受击反馈）', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    mob.state = 'stay'
    mob.stateMs = 0
    mob.aiCooldownMs = 0
    mob.attackDidHit = false
    mob.invulnMs = 0
    // 玩家在怪物右侧 30px、上方 20px（旧 halfDepth=5 时攻击盒不重叠 → 永不打中）
    for (let i = 0; i < 120; i++) {
      h.engine.px = mob.x + 30
      h.engine.py = mob.y - 20
      h.engine.pz = 0
      h.engine.facingLeft = undefined as any
      h.engine.pFacingLeft = false
      h.engine.stepDungeon(DT, snap([]), h.pctx)
      if (h.hpEvents.length > 0) break
      // 怪物攻击后状态回 stay 时重新给冷却 0（只驱动第一次攻击）
      if (mob.state === 'stay' && mob.stateMs === 0 && i > 5 && h.hpEvents.length === 0) mob.aiCooldownMs = 0
    }
    assert.ok(h.hpEvents.length > 0, '玩家 HP 被扣（怪物攻击命中）')
    assert.ok(h.hpEvents[h.hpEvents.length - 1] < 5000)
    // 受击反馈：硬直/击退/动作
    assert.ok((h.engine as any).pHitstunMs > 0, '受击硬直计时 > 0')
    assert.equal(h.engine.pMotion, 'damage1', '受击动作 damage1')
    assert.ok(h.engine.pHurtFeedback && h.engine.pHurtFeedback.source === 'monster')
    // 受击硬直期间不能普攻
    const actionBefore = (h.engine as any).activeAction
    h.engine.stepDungeon(DT, snap(['KeyX']), h.pctx)
    assert.equal((h.engine as any).activeAction, actionBefore, '硬直期间 X 不触发普攻')
  } finally {
    h.restore()
  }
})

test('T52-CAST-FIRST（BF-R1-04）：读条技能首击 spec 延迟就绪仍等到（不丢 [casting time]）；超时才按无读条告警', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    pinMob(mob)
    h.engine.px = mob.x - 30
    h.engine.py = mob.y
    h.engine.pFacingLeft = false
    let specCalls = 0
    let specReady = false
    const spec = { job: 0, skillId: 39, staticData: [], levelInfoCols: 0, levelInfoRows: [], shakeIntensity: 0, shakeMs: 0, castingTimeMs: [600], maxLevel: 20 }
    ;(h.engine as any).catalog.peekSkillCombatSpec = () => (specReady ? spec : null)
    ;(h.engine as any).catalog.loadSkillCombatSpec = async () => {
      specCalls++
      if (specCalls >= 8) specReady = true
      return specReady ? spec : null
    }
    // 手工挂一个读条技能动作（kind melee，skillId 39）——模拟 castPlayerSkill 已创建 action（懒初始化在 stepActiveSkillAction 首 tick）
    ;(h.engine as any).activeAction = {
      kind: 'melee',
      skillId: 39,
      level: 1,
      holdKey: 'KeyZ',
      phase: 'fire',
      phaseMs: 0,
      chargeMs: 0,
      fullChargeMs: 0,
      maxHoldMs: 360,
      canCharge: false,
      allowWalk: false,
      aimUp: false,
      isBoostFlame: false,
      baseDamage: 100,
      tickAccumMs: 0,
      shotsFired: 0,
      grabTarget: null,
      underAnis: [],
      overAnis: [],
    }
    let waited = 0
    for (let i = 0; i < 30; i++) {
      pinMob(mob)
      h.engine.stepDungeon(DT, snap([]), h.pctx)
      const act: any = (h.engine as any).activeAction
      if (!act) break
      if (act.actionScale === undefined) waited++
      else break
    }
    const act: any = (h.engine as any).activeAction
    assert.ok(act, '动作仍在')
    assert.ok(waited >= 8, `spec 未就绪时等待（waited=${waited} tick，旧实现 2 tick 就放弃）`)
    assert.ok(act.actionScale !== undefined, 'spec 就绪后完成时序初始化')
    assert.ok(Math.abs(act.actionScale - 0.7) < 1e-12, '读条技能 actionScale = castScale（castSpeed 700）')
    // castMs = round(600 / 0.7) = 857；初始化当 tick 立即扣一个 dt（读条开始即计时）
    assert.ok(Math.abs(act.castRemainMs - (Math.round(600 / 0.7) - DT)) < 1e-6, `castRemainMs=${act.castRemainMs} ≈ ${Math.round(600 / 0.7)} - dt`)
    assert.ok(act.castRemainMs > 800, '读条墙钟 ≈ 857ms（castSpeed 700）')
    assert.equal(specCalls >= 8, true, '等待期间主动触发 loadSkillCombatSpec')
    // 读条期间 phase 不推进
    const phase0 = act.phaseMs
    pinMob(mob)
    h.engine.stepDungeon(DT, snap([]), h.pctx)
    assert.equal((h.engine as any).activeAction.phaseMs, phase0, '读条期间冻结动作时钟')
  } finally {
    h.restore()
  }
})

test('T52-READ-ANIS-REJECT（BF-R1-05）：monsterReachInput 的 readAnis reject 不产生 unhandled rejection', async () => {
  const h = makeHarness()
  try {
    const mob = await bootRoom(h)
    // 移除缓存 + 让 readAnis 拒绝（worker 失败场景）
    let rejections = 0
    const onRej = () => rejections++
    process.on('unhandledRejection', onRej)
    const res: any = (h.engine as any).res
    const origGet = res.getCachedAni
    res.getCachedAni = () => undefined
    res.readAnis = () => Promise.reject(new Error('worker failed'))
    ;(h.engine as any).warnedKeys.delete(`mobani:${mob.def.anis.attack}`)
    const input = (h.engine as any).monsterReachInput(mob)
    assert.equal(input.isRanged, false)
    assert.equal(input.aniAttackReachPx, undefined)
    await new Promise((r) => setTimeout(r, 30))
    process.removeListener('unhandledRejection', onRej)
    res.getCachedAni = origGet
    assert.equal(rejections, 0, 'readAnis reject 被 catch（无 unhandledRejection）')
  } finally {
    h.restore()
  }
})
