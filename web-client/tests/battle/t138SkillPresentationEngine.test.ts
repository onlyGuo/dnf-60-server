// t138（P0 技能表现第一批）引擎级测试（真实 PvfDungeonEngine + 真实 `.ani` 夹具）：
//   - 剑士 4 技能（#46 上挑 / #8 三段斩 / #5 鬼斩 / #77 月光斩）按 Z 施放 → 真实 `.chr [etc motion]` 动作（pMotion）、
//     真实特效（aniVfxs 段首）、真实 `.ani` 帧累计时长（maxHoldMs），不再落回 attack2/fireexplosion；命中仍走原通用矩形（伤害不变）；
//   - 多段切换：动作按段时长依次切换（#8 五段 / #5 两段 / #77 三段），段首触发对应特效；
//   - 剑士普攻（attack1/2/3）命中时追加真实命中特效（common/hiteffect/slashsmall1.ani）；
//   - 枪手 #12/#14/#47 的 maxHoldMs 数据化（#12 读 .skl [level info] 第 2 列；#14/#47 读真实动作 `.ani`；保留原有特效）；
//   - `.skl [shake screen]` 消费：6 处硬编码替换、有标签用数据、无标签回退原值；
//   - preload 扩到非枪手（preloadResultSprites / preloadCombatMotions）。
// 说明：所有 `.ani` 均来自 tests/data-pvf/fixtures/t138（只读 PVF 原字节）；动画时长按 attackSpeed=1000（scale=1）断言，
//       以便逐 tick 对照真实毫秒；测试不断言 PC 上的精确触发帧（[待证]）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t138SkillPresentationEngine.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import { parseBinaryAni } from '../../src/pvfFormat.ts'
import { lookupSkillPresentation, SWORDMAN_SKILL_MOTIONS } from '../../src/data-pvf/skillPresentation.ts'

const P: any = A12_BASELINE_PROFILE
const DT = 1000 / 60
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const FIX_DIR = path.dirname(here('../data-pvf/fixtures/t138/README.md'))
const SRC_ENGINE = fs.readFileSync(here('../../src/dungeonEngine.ts'), 'utf8').replace(/\r\n/g, '\n')
const SRC_CATALOG = fs.readFileSync(here('../../src/pvfCatalog.ts'), 'utf8').replace(/\r\n/g, '\n')

/* ---------- 真实 `.ani` 夹具（产品 parseBinaryAni 解析，无诊断） ---------- */
const anis = new Map<string, any>()
function loadFixtureManifest(file: string): void {
  const man: Record<string, { path: string; missing?: boolean }> = JSON.parse(fs.readFileSync(path.join(FIX_DIR, file), 'utf8'))
  for (const [fn, info] of Object.entries(man)) {
    if (info.missing) continue
    const diag: string[] = []
    const ani = parseBinaryAni(info.path, new Uint8Array(fs.readFileSync(path.join(FIX_DIR, fn))), diag)
    assert.deepEqual(diag, [], `${info.path} 夹具解析应无诊断`)
    anis.set(info.path, ani)
  }
}
loadFixtureManifest('t138-ani-manifest.json')
loadFixtureManifest('t138-hitefx-manifest.json')
// t143（R20-F3）：女枪 atanimation 真实 `.ani`（aerialknee 510ms；subweaponfrontrapid1/2 400/200；attack1 非哨兵 200）
loadFixtureManifest('t143-fem-manifest.json')

// 剑士普攻动作：沿用 t66 harness 的合成帧（无 0x0F 框，帧窗 2..5 走 profile fallback；真实 attack1/2 不在 t138 夹具内）
const swordAttack1 = {
  path: 'character/swordman/animation/attack1.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: Array.from({ length: 10 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 9 ? 150 : 50, attackBoxes: [], damageBoxes: [] })),
  totalMs: 600,
}
const swordAttack2 = {
  path: 'character/swordman/animation/attack2.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: Array.from({ length: 11 }, (_, i) => ({ imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === 10 ? 150 : 50, attackBoxes: [], damageBoxes: [] })),
  totalMs: 650,
}
anis.set(swordAttack1.path, swordAttack1)
anis.set(swordAttack2.path, swordAttack2)

interface Harness {
  engine: any
  mob: any
  pctx: any
  warns: string[]
  preloadCalls: string[][]
  restore: () => void
}

function makeHarness(opts: { selfJob?: number; spec?: (job: number, id: number) => any } = {}): Harness {
  const selfJob = opts.selfJob ?? 0
  const isGunner = selfJob === 2 || selfJob === 5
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
    name: 'goblin_t138',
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
    anis: { stay: '', move: '', attack: '', damage: '', damage2: '', down: '', overturn: '' },
    parsed: { width: 40, depth: 10 },
    attackInfoPaths: [],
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
  const defaultSpec = (job: number, skillId: number): any => ({
    job,
    skillId,
    staticData: [],
    levelInfoCols: 4,
    levelInfoRows: [[100, 0, 0, 0]],
    shakeIntensity: 0,
    shakeMs: 0,
    maxLevel: 60,
    consumeMp: [],
    coolTimeMs: [0],
    castingTimeMs: [],
  })
  const specFor = (job: number, id: number): any => (opts.spec ? opts.spec(job, id) : defaultSpec(job, id))
  const preloadCalls: string[][] = []
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }], [2, { width: 40, depth: 10 }], [5, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[100, 'monster/goblin/goblin.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async (paths: string[]) => {
      preloadCalls.push(paths.slice())
    },
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: (job: number, id: number) => specFor(job, id),
    loadSkillCombatSpec: async (job: number, id: number) => specFor(job, id),
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const client: any = new Proxy(
    {
      sendFinishLoading: () => {},
      sendDieMonster: () => {},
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
    } as any,
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}) },
  )
  // 真实纸娃娃目录：男枪 `character/gunner/animation`；女枪 `character/gunner/atanimation`（JOB_CONFIG[5].aniDir）。
  // t143（R20-F3）：旧 harness 对 job 5 用男枪 animation 目录，掩盖了女枪 aerialknee 实为 510ms（男枪 750ms）的差异。
  const gunnerDir = selfJob === 5 ? 'character/gunner/atanimation' : 'character/gunner/animation'
  const layerAnis: Record<string, string> = isGunner
    ? {
        attack1: `${gunnerDir}/attack1.ani`,
        subweaponfrontrapid1: `${gunnerDir}/subweaponfrontrapid1.ani`,
        subweaponfrontrapid2: `${gunnerDir}/subweaponfrontrapid2.ani`,
        aerialknee: `${gunnerDir}/aerialknee.ani`,
      }
    : {
        attack1: swordAttack1.path,
        attack2: swordAttack2.path,
      }
  if (!isGunner) for (const m of SWORDMAN_SKILL_MOTIONS) layerAnis[m] = `character/swordman/animation/${m}.ani`
  const rig = {
    key: 'k',
    job: selfJob,
    titleName: '',
    weaponKey: isGunner ? 'hcan' : '',
    layers: [
      {
        order: 1050,
        partType: 'body',
        layerDir: isGunner ? gunnerDir : 'character/swordman/animation',
        anis: layerAnis,
        varCode: 0,
        varA: 0,
        varB: 0,
      },
    ],
    loadedMotions: new Set<string>(),
    readyMotions: new Set<string>(),
  }
  const pctx: any = {
    selfActorId: 10002,
    selfName: 'P',
    selfJob,
    selfGrowType: 0,
    selfAwakening: 0,
    selfLevel: 60,
    selfMoveSpeed: 850,
    selfAttackSpeed: 1000,
    selfCastSpeed: 1000,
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
    allSkillSlots: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: (hp: number) => {
      pctx.hpCur = hp
    },
    onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return { engine, mob: null, pctx, warns, preloadCalls, restore: () => (console.warn = origWarn) }
}

async function bootRoom(h: Harness): Promise<any> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom(
    {
      x: 1,
      y: 0,
      cleared: false,
      mapId: 4,
      monsters: [{ spawnIndex: 0, objId: 501, monsterId: 100, level: 1, role: 0 }],
      objects: [],
      hellEnabled: false,
    } as any,
    60,
  )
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

function placeInFront(h: Harness): void {
  const mob = h.mob
  h.engine.px = mob.x - 100
  h.engine.py = mob.y
  h.engine.pz = 0
  h.engine.pFacingLeft = false
  mob.hp = 100000
}

function vfxSet(engine: any): Set<string> {
  const s = new Set<string>()
  for (const v of engine.aniVfxs as any[]) for (const a of v.anis as string[]) s.add(a)
  return s
}

async function castByZ(h: Harness, skillId: number, level = 1): Promise<any> {
  h.pctx.quickSkills = new Map([[0, { skillId, level, icon: null }]])
  h.engine.stepDungeon(DT, snap(['KeyZ']), h.pctx)
  return h.engine.activeAction
}

/* ============================== 1) 剑士 4 技能：Z 施放 → 表驱动动作/特效/时长 ============================== */

test('T138-ENGINE-SWORDMAN-Z：剑士 4 技能按 Z 施放 → 真实动作 pMotion、段首特效、真实 `.ani` 时长、命中特效；无 fireexplosion', async () => {
  for (const id of [46, 8, 5, 77]) {
    const h = makeHarness({ selfJob: 0 })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const pres = lookupSkillPresentation(0, id)!
      const act = await castByZ(h, id)
      assert.ok(act, `#${id} Z 键应施放成功`)
      assert.equal(act.kind, 'melee')
      assert.equal(act.skillId, id)
      assert.equal(h.engine.pMotion, pres.motions[0], `#${id} 动作为技能动作（非 attack2）`)
      const total = pres.fallbackMs.reduce((a, b) => a + b, 0)
      assert.equal(act.maxHoldMs, total, `#${id} maxHoldMs = 真实 .ani 帧累计 ${total}`)
      assert.ok(act.presentation, `#${id} 表现段存在`)
      assert.deepEqual(act.presentation.motions, pres.motions)
      assert.deepEqual(act.presentation.durationsMs, pres.fallbackMs)
      assert.deepEqual(act.overAnis, [], `#${id} 不再落回 fireexplosion`)
      const vfx = vfxSet(h.engine)
      assert.ok(vfx.has(pres.segmentFx[0]!), `#${id} 段首特效应推入 aniVfxs：${pres.segmentFx[0]}`)
      assert.ok(!vfx.has('passiveobject/common/animation/fireexplosion.ani'), `#${id} 无旧通用爆炸特效`)
      assert.ok(pres.hitAni && vfx.has(pres.hitAni), `#${id} 命中特效应推入 aniVfxs：${pres.hitAni}`)
      assert.ok(mob.hp < 100000, `#${id} 命中判定/伤害仍沿用原通用矩形（mob hp 下降）`)
    } finally {
      h.restore()
    }
  }
})

test('T138-ENGINE-MULTISEG：三段斩 #8 / 鬼斩 #5 / 月光斩 #77 按真实 `.ani` 时长依次切换段动作并触发各段特效；总时长与表一致', async () => {
  for (const id of [8, 5, 77]) {
    const h = makeHarness({ selfJob: 0 })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const pres = lookupSkillPresentation(0, id)!
      const total = pres.fallbackMs.reduce((a, b) => a + b, 0)
      await castByZ(h, id)
      assert.equal(h.engine.pMotion, pres.motions[0])
      const seq: string[] = [h.engine.pMotion]
      const seenFx = new Set<string>()
      for (const p of vfxSet(h.engine)) seenFx.add(p)
      let ticks = 1
      let guard = 0
      while (h.engine.activeAction && guard < 400) {
        h.engine.stepDungeon(DT, snap(), h.pctx)
        ticks++
        guard++
        for (const p of vfxSet(h.engine)) seenFx.add(p)
        // 动作结束的同一 tick 引擎会把 pMotion 重置回 stay：只记录动作存活期间的段序列。
        if (!h.engine.activeAction) break
        const pm = h.engine.pMotion
        if (seq[seq.length - 1] !== pm) seq.push(pm)
      }
      assert.equal(h.engine.activeAction, null, `#${id} 动作应按 maxHoldMs 结束`)
      assert.deepEqual(seq, pres.motions, `#${id} 动作段顺序 = 表 motions`)
      for (const fx of pres.segmentFx) if (fx) assert.ok(seenFx.has(fx), `#${id} 段特效出现：${fx}`)
      assert.ok(Math.abs(ticks * DT - total) <= 3 * DT, `#${id} 动作墙钟 ≈ ${total}ms（attackSpeed=1000）；实际 tick ${ticks} → ${(ticks * DT).toFixed(1)}ms`)
    } finally {
      h.restore()
    }
  }
})

/* ============================== 2) 普攻命中特效 ============================== */

test('T138-ENGINE-NORMAL-HIT-FX：剑士普攻命中时追加真实命中特效 slashsmall1.ani（仅命中后；不改判定）', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    mob.hp = 100000
    ;(h.engine as any).performNormalAttack(h.pctx)
    assert.ok(h.engine.activeAction, '普攻动作已建立')
    let hitTick = -1
    let sawFxAtHit = false
    for (let i = 0; i < 60; i++) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      if (mob.hp < 100000 && hitTick < 0) {
        hitTick = i
        sawFxAtHit = vfxSet(h.engine).has('common/hiteffect/animation/slashsmall1.ani')
        break
      }
    }
    assert.ok(hitTick >= 0, '普攻应命中（mob hp 下降）')
    assert.ok(sawFxAtHit, '命中当 tick 推入真实命中特效 common/hiteffect/animation/slashsmall1.ani')
  } finally {
    h.restore()
  }
})

/* ============================== 3) 枪手 3 技能时长数据化 ============================== */

test('T138-ENGINE-GUNNER-DURATION：#12 格林 maxHoldMs 来自 .skl [level info] 第 2 列；#14 BBQ → aerialknee.ani；#47 浮空弹 → attack1.ani（非哨兵）；特效保持', async () => {
  // #12：真实 PVF 值 2000（gatling.skl 第 2 列），并验证换数据即跟随（非写死）
  for (const [infoVal, expect] of [
    [2000, 2000],
    [1234, 1234],
  ] as Array<[number, number]>) {
    const h = makeHarness({
      selfJob: 2,
      spec: () => ({
        job: 2,
        skillId: 12,
        staticData: [],
        levelInfoCols: 4,
        levelInfoRows: [[100, 200, infoVal, 50]],
        shakeIntensity: 0,
        shakeMs: 0,
        maxLevel: 60,
        consumeMp: [],
        coolTimeMs: [0],
        castingTimeMs: [],
      }),
    })
    try {
      await bootRoom(h)
      const act = await castByZ(h, 12)
      assert.ok(act && act.kind === 'gatling', '#12 应创建 gatling 动作')
      assert.equal(act.maxHoldMs, expect, `#12 maxHoldMs 跟随 .skl [level info] 第 2 列（${infoVal}）`)
      assert.equal(h.engine.pMotion, 'subweaponfrontrapid1')
      assert.deepEqual(act.underAnis, ['character/gunner/effect/animation/subweapon/gatling/frontrapid1a.ani'], '#12 underAnis 保持')
      assert.deepEqual(act.overAnis, ['character/gunner/effect/animation/subweapon/gatling/frontrapid1b.ani'], '#12 overAnis 保持')
    } finally {
      h.restore()
    }
  }

  // #14：maxHoldMs = aerialknee.ani 750ms
  {
    const h = makeHarness({ selfJob: 2 })
    try {
      await bootRoom(h)
      const act = await castByZ(h, 14)
      assert.ok(act && act.kind === 'bbq', '#14 应创建 bbq 动作')
      assert.equal(act.maxHoldMs, 750, '#14 maxHoldMs = aerialknee.ani 真实 750ms')
      assert.equal(h.engine.pMotion, 'aerialknee')
      assert.deepEqual(act.overAnis, ['character/gunner/effect/animation/aerialkneekick.ani'], '#14 overAnis 保持')
    } finally {
      h.restore()
    }
  }

  // t143（R20-F3）：女枪 #14 → atanimation/aerialknee.ani 真实 510ms（不是男枪 750ms）；rig.layerDir 为女枪真实目录。
  {
    const h = makeHarness({ selfJob: 5 })
    try {
      assert.equal(h.pctx.selfRig.layers[0].layerDir, 'character/gunner/atanimation', '女枪 rig.layerDir = atanimation（真实目录）')
      await bootRoom(h)
      const act = await castByZ(h, 14)
      assert.ok(act && act.kind === 'bbq', '女枪 #14 应创建 bbq 动作')
      assert.equal(act.maxHoldMs, 510, '女枪 #14 maxHoldMs = atanimation/aerialknee.ani 真实 510ms（原男枪 750 多 240ms 空窗）')
      assert.equal(h.engine.pMotion, 'aerialknee')
      assert.deepEqual(act.overAnis, ['character/gunner/effect/animation/aerialkneekick.ani'], '女枪 #14 overAnis 保持')
    } finally {
      h.restore()
    }
  }

  // t143：女枪 #12（回退 2:12）与 #47（回退 2:47）时长与男枪一致（女枪 atanimation 真实帧累计：400/200、200）
  {
    const h12 = makeHarness({
      selfJob: 5,
      spec: (job, id) => ({
        job,
        skillId: id,
        staticData: [],
        levelInfoCols: 4,
        levelInfoRows: [[100, 200, 2000, 50]],
        shakeIntensity: 0,
        shakeMs: 0,
        maxLevel: 60,
        consumeMp: [],
        coolTimeMs: [0],
        castingTimeMs: [],
      }),
    })
    try {
      await bootRoom(h12)
      const act = await castByZ(h12, 12)
      assert.ok(act && act.kind === 'gatling')
      assert.equal(act.maxHoldMs, 2000, '女枪 #12 maxHoldMs = .skl 列 2（2000），与男枪一致')
    } finally {
      h12.restore()
    }
    const h47 = makeHarness({ selfJob: 5 })
    try {
      await bootRoom(h47)
      const act = await castByZ(h47, 47)
      assert.ok(act && act.kind === 'normal_shot')
      assert.equal(act.maxHoldMs, 200, '女枪 #47 maxHoldMs = attack1 非哨兵 200ms，与男枪一致')
    } finally {
      h47.restore()
    }
  }

  // #47：maxHoldMs = attack1.ani 非哨兵 200ms（attack1.ani total 10200 含 10000 哨兵帧）
  {
    const h = makeHarness({ selfJob: 2 })
    try {
      await bootRoom(h)
      const act = await castByZ(h, 47)
      assert.ok(act && act.kind === 'normal_shot', '#47 应创建 normal_shot 动作')
      assert.equal(act.maxHoldMs, 200, '#47 maxHoldMs = gunner attack1.ani 非哨兵帧累计 200ms')
      assert.equal(h.engine.pMotion, 'attack1')
      assert.deepEqual(act.overAnis, ['character/gunner/effect/animation/liftshotup.ani'], '#47 overAnis 保持')
      const bullet = (h.engine.projectiles as any[]).find((p) => p.kind === 'bullet')
      assert.ok(bullet && bullet.anis.includes('character/gunner/effect/animation/bullet/liftshot.ani'), '#47 子弹特效保持')
    } finally {
      h.restore()
    }
  }
})

/* ============================== 4) [shake screen] 消费 ============================== */

test('T138-ENGINE-SHAKE-DATA：applySkillShake 消费 .skl [shake screen]（有标签用数据、无标签回退原值）；6 处硬编码已替换', async () => {
  const specs: Record<number, any> = {
    71: { shakeIntensity: 5, shakeMs: 100 },
    39: { shakeIntensity: 2, shakeMs: 500 },
    45: { shakeIntensity: 3, shakeMs: 300 },
    40: { shakeIntensity: 0, shakeMs: 0 },
    75: { shakeIntensity: 0, shakeMs: 0 },
  }
  const h = makeHarness({
    selfJob: 2,
    spec: (job, id) => ({
      job,
      skillId: id,
      staticData: [],
      levelInfoCols: 4,
      levelInfoRows: [[100, 0, 0, 0]],
      shakeIntensity: 0,
      shakeMs: 0,
      maxLevel: 60,
      consumeMp: [],
      coolTimeMs: [0],
      castingTimeMs: [],
      ...(specs[id] ?? {}),
    }),
  })
  try {
    await bootRoom(h)
    const call = (id: number, fbMs: number, fbAmp: number, site: string): void => {
      ;(h.engine as any).applySkillShake(id, fbMs, fbAmp, h.pctx, site)
    }
    call(71, 480, 3.5, 'extruder-fire')
    assert.equal(h.engine.shakeMs, 100, '#71 extruder.skl [shake screen] 5 100 → shakeMs=100')
    assert.equal(h.engine.shakeAmp, 5, '#71 强度 5 → shakeAmp=5（强度=像素幅度，待证）')
    call(39, 240, 1.6, 'laser-fire')
    assert.equal(h.engine.shakeMs, 500, '#39 laserrifle.skl [shake screen] 2 500 → shakeMs=500')
    assert.equal(h.engine.shakeAmp, 2)
    call(45, 560, 4.5, 'quantum-warhead')
    assert.equal(h.engine.shakeMs, 300, '#45 uraniumbomb.skl [shake screen] 3 300 → shakeMs=300')
    assert.equal(h.engine.shakeAmp, 3)
    call(40, 260, 2.2, 'steyr-stuck')
    assert.equal(h.engine.shakeMs, 260, '#40 steyrheavyrifle.skl 无标签 → 回退原 260ms')
    assert.equal(h.engine.shakeAmp, 2.2, '#40 回退原 2.2')
    call(75, 240, 2.0, 'stinger-sub')
    assert.equal(h.engine.shakeMs, 240, '#75 stinger.skl 无标签 → 回退原 240ms')
    assert.equal(h.engine.shakeAmp, 2.0)
  } finally {
    h.restore()
  }

  // 真实路径：#39 激光炮 draw 240ms → fireLaserRifle → applySkillShake(act.skillId=39) → 500/2
  const h2 = makeHarness({
    selfJob: 2,
    spec: (job, id) => ({
      job,
      skillId: id,
      staticData: [],
      levelInfoCols: 4,
      levelInfoRows: [[100, 0, 0, 0]],
      shakeIntensity: 2,
      shakeMs: 500,
      maxLevel: 60,
      consumeMp: [],
      coolTimeMs: [0],
      castingTimeMs: [],
    }),
  })
  try {
    await bootRoom(h2)
    const act = await castByZ(h2, 39)
    assert.ok(act && act.kind === 'laser', '#39 应创建 laser 动作')
    let observedMs = -1
    let observedAmp = -1
    for (let i = 0; i < 60 && h2.engine.activeAction; i++) {
      h2.engine.stepDungeon(DT, snap(), h2.pctx)
      if (h2.engine.shakeAmp === 2 && h2.engine.shakeMs > 0) {
        observedMs = h2.engine.shakeMs
        observedAmp = h2.engine.shakeAmp
        break
      }
    }
    assert.equal(observedAmp, 2, '#39 触发 fireLaserRifle 后 shakeAmp=2（来自 .skl）')
    assert.ok(observedMs > 450 && observedMs <= 500, `#39 触发后 shakeMs≈500（实测 ${observedMs.toFixed(1)}）`)
  } finally {
    h2.restore()
  }

  // 源码：6 处调用点、旧硬编码已不在（仅保留递减与 helper 内赋值）
  assert.equal((SRC_ENGINE.match(/this\.applySkillShake\(/g) || []).length, 6, '6 处硬编码已替换为 applySkillShake 调用')
  for (const old of ['this.shakeMs = 480', 'this.shakeMs = isFullCharge ? 460 : 240', 'this.shakeMs = 560', 'this.shakeMs = 260', 'this.shakeMs = 240', 'this.shakeMs = 520']) {
    assert.ok(!SRC_ENGINE.includes(old), `旧硬编码已移除：${old}`)
  }
  assert.ok(SRC_ENGINE.includes('spec.shakeMs') && SRC_ENGINE.includes('spec.shakeIntensity'), '消费解析字段 shakeMs/shakeIntensity')
})

/* ============================== 5) 预载扩展 / 源码锚点 ============================== */

test('T138-ENGINE-PRELOAD：preloadResultSprites 合并 GUNNER_COMBAT_ANIS 与 skillPresentationPreloadAnis；剑士 preloadCombatMotions 追加技能动作', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    await h.engine.preloadResultSprites()
    assert.equal(h.preloadCalls.length, 1, 'preloadResultSprites 触发一次 preloadEffectAnis')
    const list = h.preloadCalls[0]
    assert.ok(list.includes('character/swordman/animation/upperslashafter.ani'), '预载含上挑动作 .ani（非枪手首批用到）')
    assert.ok(list.includes('character/swordman/effect/animation/vaneslash/upper.ani'), '预载含上挑段特效')
    assert.ok(list.includes('common/hiteffect/animation/slashsmall1.ani'), '预载含普攻命中特效')
    assert.ok(list.includes('character/gunner/animation/aerialknee.ani'), '预载含枪手动作（原有 + 表）')
    assert.ok(list.includes('character/gunner/atanimation/aerialknee.ani'), '预载含女枪 atanimation/aerialknee.ani（t143/R20-F3）')
    assert.ok(list.includes('character/gunner/effect/animation/shooteffect/uphandcannon.ani'), '原 GUNNER_COMBAT_ANIS 仍在')
  } finally {
    h.restore()
  }
  assert.ok(
    SRC_ENGINE.includes('void this.catalog.preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])'),
    'preloadResultSprites 合并预载清单',
  )
  assert.ok(
    SRC_CATALOG.includes('const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]'),
    't148：preloadCombatMotions 按职业聚合表内技能动作 stem（含剑士首批 11 个；t138 原式已被 t148 统一取代）',
  )
  assert.ok(SRC_CATALOG.includes("from './data-pvf/skillPresentation.ts'"), 'pvfCatalog 导入表现表常量')
})
