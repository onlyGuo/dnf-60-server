// t148（技能表现第二批）引擎级测试（真实 PvfDungeonEngine + 真实 `.ani` 夹具）：
//   - 第二批 20 技能按 Z 键施放（真实 stepDungeon 按键路径）：pMotion = 表内首段动作、maxHoldMs = 真实 `.ani` 非哨兵时长合计、
//     aniVfxs 含段首特效（按第一段）与命中特效、overAnis 为空（无 fireexplosion）、怪物仍被通用矩形命中（hp 下降）；
//   - 多段切换（#58 剑气斩）：pMotion 序列 = [vaneslashtry, vaneslash]，段特效出现，总墙钟 ≈ 表时长；
//   - 含 10000ms 哨兵帧的特效（法师 #14 手刀 handstrike.ani，非哨兵 560ms）作寿命时不超过 560ms（pushPresentationFx / spawnHitFxAt）；
//   - 未映射技能（格斗 #1 ShoulderCharge 等）：不再 fireexplosion 占位（overAnis=[]、aniVfxs 无 fireexplosion），回退职业默认普攻动作
//     attack2（maxHoldMs = 该职业 attack2.ani 非哨兵时长）、warnOnce `[t148]` 一次、仍有命中（hp 下降）；判定/伤害/冷却不变；
//   - t138/t143 锚点：剑士 4 技能、男枪/女枪 BBQ 750/510。
// 说明：`.ani` 来自 tests/data-pvf/fixtures/t138 与 t148（只读 PVF 原字节）；attackSpeed=1000（scale=1）按真实毫秒断言。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t148SkillBatch2Engine.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import { parseBinaryAni } from '../../src/pvfFormat.ts'
import {
  SKILL_PRESENTATION,
  lookupSkillPresentation,
  skillPresentationMotionsForJob,
  skillPresentationPreloadAnis,
} from '../../src/data-pvf/skillPresentation.ts'

const P: any = A12_BASELINE_PROFILE
const DT = 1000 / 60
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const FIX138 = here('../data-pvf/fixtures/t138/')
const FIX148 = here('../data-pvf/fixtures/t148/')
const SRC_ENGINE = fs.readFileSync(here('../../src/dungeonEngine.ts'), 'utf8').replace(/\r\n/g, '\n')
const SRC_CATALOG = fs.readFileSync(here('../../src/pvfCatalog.ts'), 'utf8').replace(/\r\n/g, '\n')

const DIR_OF_JOB: Record<number, string> = {
  0: 'character/swordman/animation',
  1: 'character/fighter/animation',
  2: 'character/gunner/animation',
  3: 'character/mage/animation',
  4: 'character/priest/animation',
  5: 'character/gunner/atanimation',
  6: 'character/thief/animation',
  7: 'character/fighter/animation',
}

/* ---------- 真实 `.ani` 夹具（产品 parseBinaryAni 解析，无诊断） ---------- */
const anis = new Map<string, any>()
function loadFixtureManifest(dir: string, file: string): void {
  const man: Record<string, { path: string; missing?: boolean }> = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  for (const [fn, info] of Object.entries(man)) {
    if (info.missing) continue
    const diag: string[] = []
    const ani = parseBinaryAni(info.path, new Uint8Array(fs.readFileSync(path.join(dir, fn))), diag)
    assert.deepEqual(diag, [], `${info.path} 夹具解析应无诊断`)
    anis.set(info.path, ani)
  }
}
loadFixtureManifest(FIX148, 't148-ani-manifest.json')
loadFixtureManifest(FIX138, 't138-ani-manifest.json')
loadFixtureManifest(FIX138, 't138-hitefx-manifest.json')
loadFixtureManifest(FIX138, 't143-fem-manifest.json')

/** 合成的基础普攻动作（通用分支用 attack2 的职业默认；无 0x0F 框）。 */
function synAttack(job: number, stem: 'attack1' | 'attack2'): any {
  const dir = DIR_OF_JOB[job]
  const p = `${dir}/${stem}.ani`
  if (anis.has(p)) return anis.get(p)
  const frames = Array.from({ length: stem === 'attack1' ? 10 : 11 }, (_, i) => ({
    imageIndex: 0, spriteIndex: i, posX: 0, posY: 0, delayMs: i === (stem === 'attack1' ? 9 : 10) ? 150 : 50, attackBoxes: [], damageBoxes: [],
  }))
  const totalMs = stem === 'attack1' ? 600 : 650
  const ani = { path: p, images: [], loop: false, shadow: true, frames, totalMs }
  anis.set(p, ani)
  return ani
}

interface Harness {
  engine: any
  mob: any
  pctx: any
  warns: string[]
  restore: () => void
}

function makeHarness(opts: { selfJob?: number } = {}): Harness {
  const selfJob = opts.selfJob ?? 0
  const isGunner = selfJob === 2 || selfJob === 5
  const layerDir = DIR_OF_JOB[selfJob]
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
    monsterId: 100, name: 'goblin_t148', width: 40, depth: 10, floatingHeight: 0, isRanged: false,
    weight: 45000, hitRecovery: 500, moveSpeed: 300, attackDelayMs: 1500, sight: 300, faceIcon: null,
    anis: { stay: '', move: '', attack: '', damage: '', damage2: '', down: '', overturn: '' },
    parsed: { width: 40, depth: 10 }, attackInfoPaths: [], attackSpeed: 400, hpMaxMultiplier: 70,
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
  const specFor = (job: number, id: number): any => ({
    job, skillId: id, staticData: [], levelInfoCols: 4, levelInfoRows: [[100, 0, 0, 0]],
    shakeIntensity: 0, shakeMs: 0, maxLevel: 60, consumeMp: [], coolTimeMs: [0], castingTimeMs: [],
  })
  const preloadCalls: string[][] = []
  const catalog: any = {
    jobs: new Map([[0, { width: 40, depth: 10 }], [1, { width: 40, depth: 10 }], [2, { width: 40, depth: 10 }], [3, { width: 40, depth: 10 }], [4, { width: 40, depth: 10 }], [5, { width: 40, depth: 10 }], [6, { width: 40, depth: 10 }], [7, { width: 40, depth: 10 }]]),
    loadDungeonRoomMap: async () => map,
    loadMonsterDef: async () => mobDef,
    ensureMonsterIndex: async () => new Map([[100, 'monster/goblin/goblin.mob']]),
    loadPvfAtk: async () => null,
    peekPvfAtk: () => null,
    loadDungeonDef: async () => null,
    preloadEffectAnis: async (paths: string[]) => { preloadCalls.push(paths.slice()) },
    ensurePaperdollMotion: async () => undefined,
    peekSkillCombatSpec: (job: number, id: number) => specFor(job, id),
    loadSkillCombatSpec: async (job: number, id: number) => specFor(job, id),
    getItemIcon: async () => null,
  }
  const tooltip: any = { peekSkill: () => null }
  const audio: any = { playBgmTag: () => {}, playSfxTag: () => {} }
  const client: any = new Proxy(
    {
      sendFinishLoading: () => {}, sendDieMonster: () => {}, sendDieCharacter: () => {}, sendMoveMap: () => {},
      sendPlayResult: () => {}, sendScoreScrollState: () => {}, sendCardSelectRightState: () => {}, sendGetItem: () => {},
      sendUseCoin: () => {}, sendUseStackable: () => {}, sendSelectCard: () => {}, sendTutorialFlag: () => {},
    } as any,
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}) },
  )
  // 各职业真实动画目录 + 表内技能动作 stem；基础普攻 attack1/attack2 用合成帧（通用分支回退用）
  const layerAnis: Record<string, string> = {}
  for (const m of skillPresentationMotionsForJob(selfJob)) layerAnis[m] = `${layerDir}/${m}.ani`
  layerAnis.attack1 = `${layerDir}/attack1.ani`
  layerAnis.attack2 = `${layerDir}/attack2.ani`
  synAttack(selfJob, 'attack1')
  synAttack(selfJob, 'attack2')
  const rig = {
    key: 'k', job: selfJob, titleName: '', weaponKey: isGunner ? 'hcan' : '',
    layers: [{ order: 1050, partType: 'body', layerDir, anis: layerAnis, varCode: 0, varA: 0, varB: 0 }],
    loadedMotions: new Set<string>(), readyMotions: new Set<string>(),
  }
  const pctx: any = {
    selfActorId: 10002, selfName: 'P', selfJob, selfGrowType: 0, selfAwakening: 0, selfLevel: 60,
    selfMoveSpeed: 850, selfAttackSpeed: 1000, selfCastSpeed: 1000, selfHitRecovery: 500, selfJumpPower: 430,
    selfRig: rig, physAtk: 3000, magAtk: 3000, hpCur: 5000, hpMax: 5000, mpCur: 2000, mpMax: 2000,
    gold: 0, coins: 10, fatigueUsed: 0, fatigueMax: 0, bagItems: new Map(), quickSkills: new Map(), allSkillSlots: new Map(),
    activeQuests: new Set(),
    onModifyHpMp: (hp: number) => { pctx.hpCur = hp }, onToast: () => {},
  }
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map((x) => (typeof x === 'string' ? x : String(x))).join(' '))
  const engine = new PvfDungeonEngine({} as any, {} as any, res, catalog, tooltip, audio, client)
  engine.setVersionProfile(P as any)
  return { engine, mob: null, pctx, warns, restore: () => (console.warn = origWarn) }
}

async function bootRoom(h: Harness): Promise<any> {
  h.engine.onDungeonInfo({ dungeonId: 1, difficulty: 0, bossX: 1, bossY: 2 })
  await new Promise((r) => setTimeout(r, 0))
  await h.engine.onDungeonRoom(
    { x: 1, y: 0, cleared: false, mapId: 4, monsters: [{ spawnIndex: 0, objId: 501, monsterId: 100, level: 1, role: 0 }], objects: [], hellEnabled: false } as any,
    60,
  )
  h.mob = h.engine.monsters[0]
  return h.mob
}

function snap(keys: string[] = []): any {
  return {
    mask: 0, justPressedCodes: new Set(keys), heldCodes: new Set(), mouseX: 0, mouseY: 0, mouseDownX: 0, mouseDownY: 0,
    mouseDown: false, mousePressed: false, mouseClicked: false, mouseJustReleased: false, mouseDoubleClicked: false, mouseRightClicked: false, wheelDelta: 0,
  }
}
function freezeAttack(mob: any): void { mob.aiCooldownMs = 999999; mob.attackDidHit = true }
function placeInFront(h: Harness): void {
  const mob = h.mob
  h.engine.px = mob.x - 100; h.engine.py = mob.y; h.engine.pz = 0; h.engine.pFacingLeft = false; mob.hp = 100000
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

const BATCH2_KEYS = [
  '0:58', '0:60', '0:65', '0:9',
  '1:4', '1:5', '1:19', '1:46', '1:58',
  '3:4', '3:12', '3:13', '3:14',
  '4:1', '4:5', '4:33', '4:56',
  '6:5', '6:24', '6:26',
]

test('T148-ENGINE-BATCH2-Z：第二批 20 技能按 Z 施放 → 表内动作/真实时长合计/段首特效/命中特效；overAnis=[] 无 fireexplosion；怪物仍被命中', async () => {
  for (const key of BATCH2_KEYS) {
    const [job, sid] = key.split(':').map(Number)
    const e = SKILL_PRESENTATION[key]
    const h = makeHarness({ selfJob: job })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const act = await castByZ(h, sid)
      assert.ok(act, `${key} 应按 Z 施放成功`)
      assert.equal(act.kind, 'melee', `${key} kind=melee（通用协程/表驱动分支）`)
      assert.equal(act.skillId, sid)
      assert.equal(h.engine.pMotion, e.motions[0], `${key} pMotion=表内首段动作（非 attack2）`)
      const total = e.fallbackMs.reduce((a, b) => a + b, 0)
      assert.equal(act.maxHoldMs, total, `${key} maxHoldMs=${total}（真实 .ani 非哨兵时长合计）`)
      assert.deepEqual(act.overAnis, [], `${key} 无 fireexplosion/占位 over 特效`)
      assert.ok(act.presentation, `${key} presentation 存在`)
      assert.deepEqual(act.presentation.motions, e.motions)
      assert.deepEqual(act.presentation.durationsMs, e.fallbackMs)
      const vfx = vfxSet(h.engine)
      const fx0 = e.segmentFx[0]
      if (fx0) assert.ok(vfx.has(fx0), `${key} 段首特效推入 aniVfxs：${fx0}`)
      assert.ok(e.hitAni && vfx.has(e.hitAni), `${key} 命中特效推入 aniVfxs：${e.hitAni}`)
      assert.ok(!vfx.has('passiveobject/common/animation/fireexplosion.ani'), `${key} 无旧 fireexplosion 占位`)
      assert.ok(mob.hp < 100000, `${key} 仍被通用矩形命中（hp 下降；判定不变）`)
      assert.equal(act.baseDamage, Math.round(3000 * 2.1), `${key} baseDamage 仍为 round(rawAtk×2.1)（伤害公式不变）`)
    } finally {
      h.restore()
    }
  }
})

test('T148-ENGINE-MULTISEG：剑士 #58 剑气斩两段切换（vaneslashtry→vaneslash），段特效均出现，总墙钟≈1840ms', async () => {
  const h = makeHarness({ selfJob: 0 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    const e = SKILL_PRESENTATION['0:58']
    await castByZ(h, 58)
    assert.equal(h.engine.pMotion, e.motions[0])
    const seq: string[] = [h.engine.pMotion]
    const seenFx = new Set<string>(vfxSet(h.engine))
    let ticks = 1
    let guard = 0
    while (h.engine.activeAction && guard < 400) {
      h.engine.stepDungeon(DT, snap(), h.pctx)
      ticks++
      guard++
      for (const p of vfxSet(h.engine)) seenFx.add(p)
      if (!h.engine.activeAction) break
      if (seq[seq.length - 1] !== h.engine.pMotion) seq.push(h.engine.pMotion)
    }
    assert.equal(h.engine.activeAction, null, '动作按 maxHoldMs 结束')
    assert.deepEqual(seq, e.motions, '段动作顺序 = 表 motions（vaneslashtry→vaneslash）')
    for (const fx of e.segmentFx) if (fx) assert.ok(seenFx.has(fx), `段特效出现：${fx}`)
    const total = e.fallbackMs.reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(ticks * DT - total) <= 3 * DT, `墙钟 ≈ ${total}ms（实际 ${(ticks * DT).toFixed(1)}ms）`)
  } finally {
    h.restore()
  }
})

test('T148-ENGINE-SENTINEL-FX-LIFE：含 10000ms 哨兵帧的特效（法师手刀 handstrike.ani，非哨兵 560ms）作寿命时不超过非哨兵时长', async () => {
  const FX = 'character/mage/effect/animation/handstrike.ani'
  const h = makeHarness({ selfJob: 3 })
  try {
    const mob = await bootRoom(h)
    freezeAttack(mob)
    placeInFront(h)
    // 3:14 手刀：动作非哨兵 620ms、段首特效非哨兵 560ms（totalMs 10560）
    const act = await castByZ(h, 14)
    assert.ok(act)
    assert.equal(act.maxHoldMs, 620, '动作 maxHoldMs=620（非哨兵；不是 10620）')
    const v = (h.engine.aniVfxs as any[]).find((x) => x.anis.includes(FX))
    assert.ok(v, '手刀段首特效已推入 aniVfxs')
    assert.equal(v.maxLifeMs, 560, `手刀特效寿命=560ms（非哨兵；不是 totalMs 10560）；实际 ${v.maxLifeMs}`)
    // 直接调用 spawnHitFxAt（命中特效路径）：同样按非哨兵时长
    ;(h.engine as any).spawnHitFxAt(FX, mob.x, mob.y, mob.z + 30)
    const hits = (h.engine.aniVfxs as any[]).filter((x) => x.anis.includes(FX))
    assert.equal(hits.length, 2, '命中特效路径追加 1 条')
    const hitV = hits[hits.length - 1]
    assert.equal(hitV.maxLifeMs, 560, 'spawnHitFxAt 对含哨兵帧特效也用非哨兵时长 560ms')
    // 源码锚点：两处都用 aniActionDurationMs（不再用 totalMs）
    assert.ok(SRC_ENGINE.includes('const dur = aniActionDurationMs(ani)\n    const lifeMs = dur && dur.durationMs > 0 ? dur.durationMs : fallbackLifeMs'), 'pushPresentationFx 用非哨兵时长')
    assert.ok(SRC_ENGINE.includes('const dur = aniActionDurationMs(ani)\n    const lifeMs = dur && dur.durationMs > 0 ? dur.durationMs : 200'), 'spawnHitFxAt 用非哨兵时长')
  } finally {
    h.restore()
  }
})

test('T148-ENGINE-UNMAPPED：未映射技能（格斗/法师/盗贼/剑士）不再 fireexplosion 占位 → 职业默认普攻 attack2 + 无 overAnis + warnOnce 一次；仍有命中', async () => {
  // 各职业挑一个未登记表（第二批也未收）的核心/基础技能
  const unmapped: Array<[number, number]> = [
    [0, 1], // 剑士 Guard
    [1, 1], // 格斗 ShoulderCharge
    [3, 11], // 法师 MagicMissile（无同名动作候选）
    [4, 2], // 圣职 Ducking
    [6, 1], // 盗贼 RisingCut（无同名动作候选）
  ]
  for (const [job, sid] of unmapped) {
    assert.equal(lookupSkillPresentation(job, sid), undefined, `${job}:${sid} 未登记（走通用分支）`)
    const h = makeHarness({ selfJob: job })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const act = await castByZ(h, sid)
      assert.ok(act, `${job}:${sid} 应施放成功`)
      assert.equal(act.kind, 'melee')
      assert.equal(h.engine.pMotion, 'attack2', `${job}:${sid} 回退职业默认普攻动作 attack2（职业自身 .chr [attack motion]）`)
      assert.deepEqual(act.overAnis, [], `${job}:${sid} overAnis=[]（不再用 fireexplosion 占位）`)
      assert.equal(act.presentation, undefined, '未映射技能无表驱动 presentation')
      assert.equal(act.maxHoldMs, 650, `${job}:${sid} maxHoldMs=该职业 attack2.ani 非哨兵时长 650ms（合成夹具）`)
      assert.equal(act.baseDamage, Math.round(3000 * 2.1), `${job}:${sid} 通用伤害公式不变（rawAtk×2.1）`)
      const vfx = vfxSet(h.engine)
      assert.ok(!vfx.has('passiveobject/common/animation/fireexplosion.ani'), `${job}:${sid} 无 fireexplosion 占位`)
      assert.ok(mob.hp < 100000, `${job}:${sid} 仍被命中（hp 下降；判定不变）`)
      const w = h.warns.filter((x) => x.includes('[t148]') && x.includes('未映射技能表现'))
      assert.equal(w.length, 1, `${job}:${sid} warnOnce 一次「技能表现未映射，回退职业默认」`)
      assert.ok(w[0].includes(`#${sid}`) && w[0].includes(`job ${job}`), '告警含技能 id/job')
      assert.ok(w[0].includes('attack2') && w[0].includes('fireexplosion'), '告警说明回退 attack2/不再 fireexplosion')
      // 再次施放不重复告警（warnOnce 去重）
      while (h.engine.activeAction) h.engine.stepDungeon(DT, snap(), h.pctx)
      await castByZ(h, sid)
      assert.equal(h.warns.filter((x) => x.includes('[t148]') && x.includes('未映射技能表现')).length, 1, '同技能仅告警一次')
    } finally {
      h.restore()
    }
  }
  // 源码锚点：通用分支不再有 fireexplosion overAnis
  assert.ok(!/overAnis:\s*\[\s*'passiveobject\/common\/animation\/fireexplosion\.ani'/.test(SRC_ENGINE), '引擎源码不再把 fireexplosion 当通用技能 over 占位')
  assert.ok(SRC_ENGINE.includes('t148:skill-unmapped:${pctx.selfJob}:${skillId}'), '未映射告警键存在（warnOnce 去重）')
  assert.ok(SRC_ENGINE.includes('未映射技能表现 → 回退职业默认普攻动作 attack2、无 over 特效（不再用 fireexplosion.ani 占位）'), '告警文案')
  // 判定/冷却代码未变：仍调用 applyHitboxDamage（同一处）
  assert.ok(SRC_ENGINE.includes('this.applyHitboxDamage(\n      this.px + (dir > 0 ? -30 : -260),\n      this.px + (dir > 0 ? 260 : 30),\n      this.py - 64,\n      this.py + 64,\n      Math.round(baseSkillDmg * 2.1),'), '通用分支矩形判定/倍率不变')
})

test('T148-ENGINE-PRELOAD：preload 合并含第二批动作/特效（全表 preload 清单 + 按职业聚合预载源码）', async () => {
  const h = makeHarness({ selfJob: 3 })
  try {
    await h.engine.preloadResultSprites()
  } finally {
    h.restore()
  }
  const list = skillPresentationPreloadAnis()
  assert.ok(list.includes('character/mage/animation/handstrike.ani'), '预载含法师手刀动作')
  assert.ok(list.includes('character/mage/effect/animation/handstrike.ani'), '预载含法师手刀特效')
  assert.ok(list.includes('character/fighter/animation/liftupper.ani'), '预载含格斗动作')
  assert.ok(list.includes('character/priest/effect/animation/choppinghammer.ani'), '预载含圣职特效')
  assert.ok(list.includes('character/thief/effect/animation/anklecut/spin1.ani'), '预载含盗贼特效')
  assert.ok(SRC_CATALOG.includes('const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]'), 'preloadCombatMotions 按职业聚合追加技能动作（t148）')
})

test('T148-ENGINE-ANCHORS：t138/t143 锚点保持（剑士 4 技能、男枪/女枪 BBQ 750/510）', async () => {
  for (const key of ['0:46', '0:8', '0:5', '0:77']) {
    const [job, sid] = key.split(':').map(Number)
    const e = SKILL_PRESENTATION[key]
    const h = makeHarness({ selfJob: job })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const act = await castByZ(h, sid)
      assert.ok(act, `${key} 仍可施放`)
      assert.equal(h.engine.pMotion, e.motions[0], `${key} 首段动作`)
      assert.equal(act.maxHoldMs, e.fallbackMs.reduce((a, b) => a + b, 0), `${key} 时长合计`)
      assert.deepEqual(act.overAnis, [], `${key} 无 fireexplosion`)
    } finally {
      h.restore()
    }
  }
  for (const [job, expect] of [[2, 750], [5, 510]] as Array<[number, number]>) {
    const h = makeHarness({ selfJob: job })
    try {
      const mob = await bootRoom(h)
      freezeAttack(mob)
      placeInFront(h)
      const act = await castByZ(h, 14)
      assert.ok(act && act.kind === 'bbq')
      assert.equal(act.maxHoldMs, expect, `BBQ #14 job ${job} maxHoldMs=${expect}（男枪 750 / 女枪 510 保持）`)
      assert.equal(h.engine.pMotion, 'aerialknee')
    } finally {
      h.restore()
    }
  }
})
