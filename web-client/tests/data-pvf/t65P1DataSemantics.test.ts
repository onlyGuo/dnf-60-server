// t65 P1 语义批（数据/物理层，纯逻辑部分）：
//  - A-05：decideMonsterAction hitPoint 改 !attackDidHit && elapsed>=windupMs（跨帧/大步长/冻结跨 windup 恰好一次）+
//          .ani 命中时点（首个 0x0F 帧起点 / 无框 total/2）provisional 告警与登记；
//  - A-06：.ani 0x0F 远端 → reach 候选 provisional 告警 + 登记 + profile.monster.reachPx.aniScale 可配（既有 120/147 保持）；
//  - A-08：resolveSkillMultiplierFromLevelInfo row 存在也输出 provisional 告警（列映射/单位可配）；
//  - A-09：resolveSkillSeriesValue 2 值插值 provisional 告警；maxLevel 缺失/非法 → 回退第 1 值并告警（不再默认 2）；
//  - B-01：decideMonsterAction move 分支输出 moveYScale/moveStopDxPx/moveStopDyPx（profile 可覆盖；仅 move 分支输出）；
//  - B-18：decodeGreedDoorGrid A..P→mask、非法/缺失字符诊断与 provisional 告警；
//  - B-19：resolveMobDefaults 缺字段→缺省+告警+登记；越界→下限+告警+登记；正常不告警。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  computeDamage,
  resolveCooldown,
  resolveMpCost,
  resolveSkillMultiplierFromLevelInfo,
  resolveSkillSeriesValue,
  decideMonsterAction,
  resolveMonsterReach,
  parseMobScript,
  aniAttackReachPx,
  parseAniScript,
  decodeGreedDoorGrid,
  greedCharToMask,
  resolveMobDefaults,
  MOB_DEFAULT_SPECS,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const FIXBIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url))))
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')

/* ============================== A-05 hitPoint ============================== */

const ATK_ANI_TIMING = { totalDurationMs: 520, hitFrameStartMs: 220, hitFrameEndMs: 260, source: 'ani' as const }

interface RunAttackOpts {
  dtMs: number
  totalMs?: number
  hitFrameStartMs?: number
  frames?: number
  suspended?: boolean
  attackDidHit?: boolean
  attackAni?: { totalDurationMs: number; hitFrameStartMs?: number; hitFrameEndMs?: number; source: 'ani' } | null
}

function runAttack(opts: RunAttackOpts) {
  // 用 .mob attackSpeed=1000（scale 1）让时序可直接控制；构造 st.attack 起手态，反复 step 直到离开 attack 或达帧数上限。
  const mob = { ...goblin, attackSpeed: 1000 }
  const dt = opts.dtMs
  const totalMs = opts.totalMs ?? 520
  const hitStart = opts.hitFrameStartMs
  const attackAni = opts.attackAni === undefined ? { totalDurationMs: totalMs, hitFrameStartMs: hitStart, source: 'ani' as const } : opts.attackAni
  let state: any = { state: 'attack', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: opts.attackDidHit ?? false }
  const hitPoints: number[] = []
  const allWarnings: string[] = []
  const frames = opts.frames ?? 200
  for (let i = 0; i < frames; i++) {
    if (opts.suspended && i === 2) {
      // 冻结一帧（suspended），推进 stateMs 但不触发命中判定
      const fr = decideMonsterAction({ profile: P, mob, state, target: { x: 500, y: 0, z: 0 }, dtMs: dt, rng: () => 0.5, suspended: true, attackAni })
      state = { ...state, stateMs: fr.nextStateMs }
      allWarnings.push(...fr.warnings)
      continue
    }
    const r = decideMonsterAction({ profile: P, mob, state, target: { x: 500, y: 0, z: 0 }, dtMs: dt, rng: () => 0.5, attackAni })
    allWarnings.push(...r.warnings)
    if (r.attack?.hitPoint) hitPoints.push(i)
    state = { ...state, stateMs: r.nextStateMs, attackDidHit: r.attack?.hitPoint ? true : state.attackDidHit }
    if (r.nextState !== 'attack') break
  }
  return { hitPoints, allWarnings, state }
}

test('t65/A-05 hitPoint：dt=16.7 / dt=100 大步长 / windup=1ms 均在跨过 windup 后恰好命中一次', () => {
  for (const dt of [16.7, 100]) {
    const r = runAttack({ dtMs: dt, totalMs: 520, hitFrameStartMs: 220 })
    assert.equal(r.hitPoints.length, 1, `dt=${dt} 应恰好 1 次 hitPoint，实际 ${r.hitPoints.length}`)
    assert.ok(r.allWarnings.some((w) => w.includes('t65/A-05') && w.includes('0x0F')), '首个 0x0F 帧起点作命中时点应带 provisional 告警')
  }
  // windup 极小（1ms）：首帧 dt 就跨过 → 命中
  const one = runAttack({ dtMs: 16.7, totalMs: 300, hitFrameStartMs: 1 })
  assert.equal(one.hitPoints.length, 1)
  assert.equal(one.hitPoints[0], 0)
  // 无 0x0F 帧框（hitFrameStartMs undefined）→ total/2 回退 + provisional 告警
  const noFrame = runAttack({ dtMs: 16.7, totalMs: 520, hitFrameStartMs: undefined, attackAni: { totalDurationMs: 520, source: 'ani' } })
  assert.equal(noFrame.hitPoints.length, 1)
  assert.ok(noFrame.allWarnings.some((w) => w.includes('t65/A-05') && w.includes('total/2') && w.includes('provisional')))
  assert.ok(noFrame.allWarnings.some((w) => w.includes('ext:monster.attack.aniHitFallbackHalfTotal')))
})

test('t65/A-05 hitPoint：冻结/眩晕跨过 windup 后恢复仍命中一次（旧条件 stateMs<windupMs 会漏判）', () => {
  // 冻结语句放在第 2 帧（stateMs 约 2*dt），之后恢复；dt=60 → windup 220ms 在冻结期间跨过
  const r = runAttack({ dtMs: 60, totalMs: 520, hitFrameStartMs: 220, suspended: true })
  assert.equal(r.hitPoints.length, 1, '冻结跨 windup 后应恰好命中一次（旧 stateMs<windupMs 条件会漏判为 0）')
  // 复现旧条件语义：一个 tick 前进了 500ms（stateMs 220 → 720，已超过 windup 220 且 stateMs>=windup）
  const mob = { ...goblin, attackSpeed: 1000 }
  const oldState: any = { state: 'attack', stateMs: 700, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: false }
  const r2 = decideMonsterAction({ profile: P, mob, state: oldState, target: { x: 500, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5, attackAni: ATK_ANI_TIMING })
  assert.equal(r2.attack?.hitPoint, true, 'stateMs 已 > windup 但尚未命中 → t65 起仍触发（旧条件 stateMs<windup 为 false 漏判）')
})

test('t65/A-05 timing 告警：无 attackAni → 回退 220ms（ext:monster.attack.windupMs 告警保持）；有 0x0F 帧 → 登记 aniHitFrameStartMs', () => {
  const mob = { ...goblin, attackSpeed: 1000 }
  const st: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: false }
  const fb = decideMonsterAction({ profile: P, mob, state: st, target: { x: 40, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5 })
  assert.equal(fb.action, 'attack')
  assert.equal(fb.attack?.timingSource, 'fallback')
  assert.equal(fb.attack?.baseWindupMs, 220)
  assert.ok(fb.fallbackUsed.includes('ext:monster.attack.windupMs'))
  assert.ok(fb.fallbackUsed.includes('ext:monster.attack.totalMs'))
  // 有 attackAni（0x0F 帧起点 100）→ timingSource='ani'、windup 100、登记 aniHitFrameStartMs
  const ani = decideMonsterAction({ profile: P, mob, state: st, target: { x: 40, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5, attackAni: { totalDurationMs: 400, hitFrameStartMs: 100, source: 'ani' } })
  assert.equal(ani.attack?.timingSource, 'ani')
  assert.equal(ani.attack?.baseWindupMs, 100)
  assert.equal(ani.attack?.baseTotalMs, 400)
  assert.ok(ani.fallbackUsed.includes('ext:monster.attack.aniHitFrameStartMs'))
  assert.ok(ani.warnings.some((w) => w.includes('0x0F') && w.includes('100')))
})

/* ============================== A-06 ani reach ============================== */

test('t65/A-06 resolveMonsterReach：.ani 远端候选输出 provisional 告警 + 登记；既有 ani 120/147 数值保持', () => {
  const r = resolveMonsterReach(P, goblin, { aniAttackReachPx: 120 })
  assert.equal(r.reachPx, 120, '默认 aniScale=1 → 数值不变（既有 ani 120 期望保持）')
  assert.equal(r.source, 'ani.attackBoxes')
  assert.ok(r.warnings.some((w) => w.includes('t65/A-06') && w.includes('provisional') && w.includes('120')))
  assert.ok(r.fallbackUsed.includes('ext:monster.attack.aniReachCandidate'))
  assert.ok(r.fallbackUsed.includes('ext:monster.reachPx.aniScale'))
  // 真实 .ani：剑士 attack3 → 152（既有 max abs 远端），带告警
  const sw = parseAniScript('character/swordman/animation/attack3.ani', FIXBIN('swordman-attack3.ani.bin'))
  const aniReach = aniAttackReachPx(sw.ani)
  assert.equal(aniReach, 152)
  const rSw = resolveMonsterReach(P, goblin, { aniAttackReachPx: aniReach })
  assert.equal(rSw.reachPx, 152)
  assert.ok(rSw.warnings.some((w) => w.includes('t65/A-06')))
  // 未提供 ani → 不出现 A-06 告警（走 profile/回退链）
  const none = resolveMonsterReach(P, goblin, {})
  assert.equal(none.warnings.some((w) => w.includes('t65/A-06')), false)
})

test('t65/A-06 aniScale profile 覆盖：verified 值生效且无回退告警；provisional 值告警采用；非法 profile 回退 1', () => {
  const pv = structuredClone(P)
  ;(pv.monster as any).reachPx.aniScale = { status: 'verified', value: 0.5, source: 'unit-test' }
  const r = resolveMonsterReach(pv, goblin, { aniAttackReachPx: 200 })
  assert.equal(r.reachPx, 100, '200 × 0.5 = 100（profile 覆盖阈值）')
  assert.equal(r.source, 'ani.attackBoxes')
  assert.ok(r.fallbackUsed.includes('ext:monster.attack.aniReachCandidate'), 'provisional 语义登记仍在')
  assert.equal(r.fallbackUsed.includes('ext:monster.reachPx.aniScale'), false, 'verified 覆盖不应登记回退键')
  assert.equal(r.warnings.some((w) => w.includes('ext:monster.reachPx.aniScale')), false, 'verified 覆盖无回退告警')
  assert.ok(r.warnings.some((w) => w.includes('t65/A-06') && w.includes('0.5')))
  // provisional 值：告警采用
  const pp = structuredClone(P)
  ;(pp.monster as any).reachPx.aniScale = { status: 'provisional', value: 2, source: 'unit-test' }
  const r2 = resolveMonsterReach(pp, goblin, { aniAttackReachPx: 60 })
  assert.equal(r2.reachPx, 120)
  assert.ok(r2.fallbackUsed.includes('ext:monster.reachPx.aniScale'))
  assert.ok(r2.warnings.some((w) => w.includes('provisional')))
  // 回退键已登记在 PROVISIONAL_FALLBACKS（source/note 非空）
  for (const k of ['ext:monster.attack.aniReachCandidate', 'ext:monster.reachPx.aniScale']) {
    assert.ok(PROVISIONAL_FALLBACKS[k], `${k} 应已登记`)
    assert.ok(PROVISIONAL_FALLBACKS[k].source.length > 0 && PROVISIONAL_FALLBACKS[k].note.length > 0)
  }
})

/* ============================== A-08 skill multiplier ============================== */

test('t65/A-08 resolveSkillMultiplierFromLevelInfo：row 存在也输出 provisional 告警 + 登记；150/20 → ×1.5 + 20；缺行回退 1/0 照旧', () => {
  const w: string[] = []
  const f: string[] = []
  const r = resolveSkillMultiplierFromLevelInfo([150, 350, 100, 20], w, f)
  assert.deepEqual(r, { multiplier: 1.5, flatBonus: 20 })
  assert.ok(w.some((x) => x.includes('t65/A-08') && x.includes('provisional') && x.includes('150') && x.includes('20')))
  assert.ok(f.includes('ext:combat.skillMultiplier.levelInfoRow'))
  // 与 computeDamage 组合：attackPower 1000、skillMultiplier 1.5、skillFlatBonus 20 → base = 1000*1.5 + 20 = 1520
  // rng=0.5（不暴击，variance 0.92+0.5*0.16=1.0 取中点 1.0）、backAttack false → 1520
  const hit = computeDamage({
    profile: P,
    attackPower: 1000,
    skillMultiplier: r.multiplier,
    skillFlatBonus: r.flatBonus,
    atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
    critRate: 0.1,
    backAttack: false,
    rng: () => 0.5,
  })
  assert.equal(hit.damage, 1520, 'row[0]=150 → ×1.5、row[3]=20 → +20 → 1520')
  // 缺行：回退 1/0 + ext:combat.skillMultiplier 告警（旧语义保持）
  const w2: string[] = []
  const f2: string[] = []
  const none = resolveSkillMultiplierFromLevelInfo(null, w2, f2)
  assert.deepEqual(none, { multiplier: 1, flatBonus: 0 })
  assert.ok(w2.some((x) => x.includes('ext:combat.skillMultiplier')))
  assert.ok(f2.includes('ext:combat.skillMultiplier'))
  // 列映射/单位可配：percentCol=1、flatCol=2、percentScale=10 → [150, 350, 100, 20] → 350/10=35、flat=100
  const cfg = resolveSkillMultiplierFromLevelInfo([150, 350, 100, 20], [], [], { percentCol: 1, flatCol: 2, percentScale: 10 })
  assert.deepEqual(cfg, { multiplier: 35, flatBonus: 100 })
  // 默认（不传 opts）与旧行为逐值一致
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([100, 350, 100, 25]), { multiplier: 1, flatBonus: 25 })
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([860, 1167, 100, 215]), { multiplier: 8.6, flatBonus: 215 })
  assert.ok(PROVISIONAL_FALLBACKS['ext:combat.skillMultiplier.levelInfoRow'])
})

/* ============================== A-09 skill series ============================== */

test('t65/A-09 resolveSkillSeriesValue：2 值 × maxLevel=5 线性插值 + provisional 告警；1 值/≥3 值不告警', () => {
  const w: string[] = []
  const f: string[] = []
  assert.equal(resolveSkillSeriesValue([13, 32], 1, 5, w, f), 13)
  assert.equal(resolveSkillSeriesValue([13, 32], 5, 5, w, f), 32)
  assert.equal(resolveSkillSeriesValue([13, 32], 3, 5, w, f), 22.5, '(3-1)/(5-1)=0.5 → 13+9.5=22.5')
  assert.ok(w.some((x) => x.includes('t65/A-09') && x.includes('线性插值') && x.includes('[1..5]')))
  assert.ok(f.includes('ext:combat.skillSeries.twoValueInterpolation'))
  // 缺失 maxLevel / 非法 maxLevel / maxLevel=1 → 不再默认 2：回退第 1 值 + maxLevelMissing 告警
  for (const ml of [undefined, Number.NaN, 1, 0, -3]) {
    const w2: string[] = []
    const f2: string[] = []
    const v = resolveSkillSeriesValue([13, 32], 3, ml as number | undefined, w2, f2)
    assert.equal(v, 13, `maxLevel=${String(ml)} → 回退第 1 值 13（不再默认 2 插值）`)
    assert.ok(f2.includes('ext:combat.skillSeries.maxLevelMissing'), `maxLevel=${String(ml)} 应登记 maxLevelMissing`)
    assert.ok(w2.some((x) => x.includes('t65/A-09') && x.includes('maxLevel')))
    assert.equal(f2.includes('ext:combat.skillSeries.twoValueInterpolation'), false)
  }
  // 1 值 / ≥3 值：数据布局，不告警
  const w3: string[] = []
  const f3: string[] = []
  assert.equal(resolveSkillSeriesValue([5], 10, 20, w3, f3), 5)
  assert.equal(resolveSkillSeriesValue([10, 20, 30], 2, 3, w3, f3), 20)
  assert.deepEqual(w3, [])
  assert.deepEqual(f3, [])
  assert.equal(resolveSkillSeriesValue([], 1, 1), undefined)
})

test('t65/A-09 resolveCooldown / resolveMpCost：2 值 × maxLevel=5 生效并告警；maxLevel 缺失回退第 1 值（行为修复）', () => {
  // maxLevel=5：cd [2000, 10000] level 3 → 2000+8000*0.5=6000 → clamp(700..25000) → 6000
  const cd = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3, maxLevel: 5 })
  assert.equal(cd.cooldownMs, 6000)
  assert.equal(cd.provisional, true)
  assert.ok(cd.fallbackUsed.includes('ext:combat.skillSeries.twoValueInterpolation'))
  assert.ok(cd.warnings.some((w) => w.includes('t65/A-09')))
  // maxLevel 缺失：cd 2 值 level 3 → 回退第 1 值 2000（旧：默认 maxLevel=2 → t=(3-1)/(2-1)=1 → 夹到 10000）
  const cdMissing = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3 })
  assert.equal(cdMissing.cooldownMs, 2000, 'maxLevel 缺失 → 回退第 1 值（不再默认 2 插值）')
  assert.ok(cdMissing.fallbackUsed.includes('ext:combat.skillSeries.maxLevelMissing'))
  assert.ok(cdMissing.warnings.some((w) => w.includes('maxLevel')))
  // MP：[13, 32] level 3 maxLevel 5 → 22.5 → ceil 23
  const mp = resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 3, maxLevel: 5 })
  assert.equal(mp.mpCost, 23)
  assert.ok(mp.fallbackUsed.includes('ext:combat.skillSeries.twoValueInterpolation'))
  const mpMissing = resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 3 })
  assert.equal(mpMissing.mpCost, 13, 'maxLevel 缺失 → 回退第 1 值 13')
  assert.ok(mpMissing.fallbackUsed.includes('ext:combat.skillSeries.maxLevelMissing'))
  // 1 值不告警不登记（只走既有 clamp 告警等）
  const one = resolveCooldown({ profile: P, baseCooldownMs: 4000 })
  assert.equal(one.cooldownMs, 4000)
  for (const k of ['ext:combat.skillSeries.twoValueInterpolation', 'ext:combat.skillSeries.maxLevelMissing']) {
    assert.ok(PROVISIONAL_FALLBACKS[k], `${k} 应已登记`)
  }
})

/* ============================== B-01 decide move 输出 ============================== */

const STAY: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit: false }

test('t65/B-01 decideMonsterAction move 分支输出 moveYScale/moveStopDxPx/moveStopDyPx（默认回退 0.65/12/6 + 告警 + 登记）', () => {
  const mv = decideMonsterAction({ profile: P, mob: goblin, state: STAY, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv.action, 'move')
  assert.equal(mv.moveYScale, 0.65)
  assert.equal(mv.moveStopDxPx, 12)
  assert.equal(mv.moveStopDyPx, 6)
  // 值与位移一致（t73 起速度=旧 Web 显式包络 goblin≈69.23 px/s）：dt=100ms → stepPx≈6.923；
  // dx=-stepPx（-100 的剩余距离 > 12 阈值）；dy=+stepPx×0.65（|dyTarget|=30 > 6，限幅不越过）
  const stepPx73 = (300 / 260) * 60 * 0.1
  assert.ok(Math.abs(mv.dx - -stepPx73) < 1e-12)
  assert.ok(Math.abs(mv.dy - stepPx73 * 0.65) < 1e-12)
  for (const k of ['ext:monster.moveSpeed.yScale', 'ext:monster.attack.moveStopDxPx', 'ext:monster.attack.moveStopDyPx']) {
    assert.ok(mv.fallbackUsed.includes(k), `move 分支应登记 ${k}`)
    assert.ok(mv.warnings.some((w) => w.includes(k)), `move 分支应告警 ${k}`)
  }
  // dy 目标恰为 6（不 > 6）→ dy=0（阈值语义不变）
  const mvStop = decideMonsterAction({ profile: P, mob: goblin, state: { ...STAY, y: 306 }, target: { x: 500, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mvStop.action, 'move')
  assert.equal(mvStop.dy, 0, '|dy|=6 不触发 Y 移动（严格大于）')
})

test('t65/B-01 profile 覆盖：verified 的 yScale/stopDx/stopDy 生效、同值输出、无回退告警/登记；provisional 告警采用', () => {
  const pv = structuredClone(P)
  ;(pv.monster as any).moveSpeed.yScale = { status: 'verified', value: 0.5, source: 'unit-test' }
  ;(pv.monster as any).attack = {
    moveStopDxPx: { status: 'verified', value: 20, source: 'unit-test' },
    moveStopDyPx: { status: 'verified', value: 10, source: 'unit-test' },
  }
  const mv = decideMonsterAction({ profile: pv, mob: goblin, state: STAY, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv.action, 'move')
  assert.equal(mv.moveYScale, 0.5)
  assert.equal(mv.moveStopDxPx, 20)
  assert.equal(mv.moveStopDyPx, 10)
  // t73 速度包络：stepPx=(300/260)*60*0.1≈6.923；|dy|=30 > stop 10 → dy=min(stepPx×0.5, 20)=stepPx×0.5（限幅不越过）
  const stepPx73b = (300 / 260) * 60 * 0.1
  assert.ok(Math.abs(mv.dy - stepPx73b * 0.5) < 1e-12)
  for (const k of ['ext:monster.moveSpeed.yScale', 'ext:monster.attack.moveStopDxPx', 'ext:monster.attack.moveStopDyPx']) {
    assert.equal(mv.fallbackUsed.includes(k), false, `verified 覆盖不应登记 ${k}`)
    assert.equal(mv.warnings.some((w) => w.includes(k)), false, `verified 覆盖不应告警 ${k}`)
  }
  // provisional：告警并采用
  const pp = structuredClone(P)
  ;(pp.monster as any).moveSpeed.yScale = { status: 'provisional', value: 1, source: 'unit-test' }
  const mv2 = decideMonsterAction({ profile: pp, mob: goblin, state: STAY, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv2.moveYScale, 1)
  assert.ok(mv2.fallbackUsed.includes('ext:monster.moveSpeed.yScale'))
  assert.ok(mv2.warnings.some((w) => w.includes('ext:monster.moveSpeed.yScale') && w.includes('provisional')))
  // 混合：yScale 覆盖、stop 默认 → 仅 stop 两键登记
  const pm = structuredClone(P)
  ;(pm.monster as any).moveSpeed.yScale = { status: 'verified', value: 0.8, source: 'unit-test' }
  const mv3 = decideMonsterAction({ profile: pm, mob: goblin, state: STAY, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv3.moveYScale, 0.8)
  assert.equal(mv3.fallbackUsed.includes('ext:monster.moveSpeed.yScale'), false)
  assert.ok(mv3.fallbackUsed.includes('ext:monster.attack.moveStopDxPx'))
  assert.ok(mv3.fallbackUsed.includes('ext:monster.attack.moveStopDyPx'))
})

test('t65/B-01 仅 move 分支输出三字段：attack（发起/进行中）与 stay 分支不含 moveYScale/moveStopDxPx/moveStopDyPx', () => {
  const mob = { ...goblin, attackSpeed: 1000 }
  // stay（距离在 reach 内但冷却没好；也不满足 chase 条件）→ stay
  const stay = decideMonsterAction({ profile: P, mob: goblin, state: { ...STAY, x: 20, y: 0, aiCooldownMs: 500 }, target: { x: 0, y: 0, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(stay.action, 'stay')
  // 发起 attack（在 reach 内且冷却好）
  const start = decideMonsterAction({ profile: P, mob, state: { ...STAY, x: 20, y: 0 }, target: { x: 0, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5 })
  assert.equal(start.action, 'attack')
  // 进行中 attack
  const mid = decideMonsterAction({ profile: P, mob, state: { state: 'attack', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: false }, target: { x: 500, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5, attackAni: ATK_ANI_TIMING })
  assert.equal(mid.action, 'attack')
  for (const [name, r] of [['stay', stay], ['attack-start', start], ['attack-mid', mid]] as const) {
    assert.equal('moveYScale' in r, false, `${name} 不应输出 moveYScale`)
    assert.equal('moveStopDxPx' in r, false, `${name} 不应输出 moveStopDxPx`)
    assert.equal('moveStopDyPx' in r, false, `${name} 不应输出 moveStopDyPx`)
    for (const k of ['ext:monster.moveSpeed.yScale', 'ext:monster.attack.moveStopDxPx', 'ext:monster.attack.moveStopDyPx']) {
      assert.equal(r.fallbackUsed.includes(k), false, `${name} 不应登记 ${k}（既有快照/告警不新增）`)
      assert.equal(r.warnings.some((w) => w.includes(`[${k}]`)), false, `${name} 不应告警 ${k}`)
    }
  }
})

/* ============================== B-18 greed 门掩码 ============================== */

test('t65/B-18 greedCharToMask / decodeGreedDoorGrid：A..P→0..15、每格 2 字符、行优先 [y][x]', () => {
  assert.deepEqual(greedCharToMask('A'), { code: 0, valid: true })
  assert.deepEqual(greedCharToMask('B'), { code: 1, valid: true })
  assert.deepEqual(greedCharToMask('F'), { code: 5, valid: true })
  assert.deepEqual(greedCharToMask('P'), { code: 15, valid: true })
  assert.deepEqual(greedCharToMask('Q'), { code: 0, valid: false })
  assert.deepEqual(greedCharToMask('a'), { code: 0, valid: false }, '小写非 A..P（旧行为静默 0，现诊断）')
  assert.deepEqual(greedCharToMask('@'), { code: 0, valid: false })
  assert.deepEqual(greedCharToMask(undefined), { code: 0, valid: false })
  // 2×2：每格 2 字符（首字符有效、次字符占位），串行 = 行优先： (0,0)=A→0,(1,0)=B→1,(0,1)=C→2,(1,1)=P→15
  // tokens 位置 off=(ry*w+rx)*2：0→A,2→B,4→C,6→P（次字符任意占位）
  const dec = decodeGreedDoorGrid(2, 2, 'A?B?C?P?')
  assert.deepEqual(dec.doorGrid, [
    [0, 1],
    [2, 15],
  ])
  assert.equal(dec.invalidCount, 0)
  assert.equal(dec.totalCells, 4)
  // 至少一条 provisional 总告警 + 登记键；无非法/缺失字符时无 UnknownCode 告警
  assert.ok(dec.warnings.some((w) => w.includes('t65/B-18') && w.includes('provisional') && w.includes('ext:map.greedDoorMask')))
  assert.equal(dec.warnings.some((w) => w.includes('ext:map.greedUnknownCode')), false)
})

test('t65/B-18 非法字符 / 缺失格：按 0 解码（数值行为不变）+ 逐格诊断 + 汇总告警（不再静默）', () => {
  // 2×2 网格，tokens 位置 0='A'（有效→0）、2='?'（非法）、4 缺失、6 缺失；tokens 串 = 'A??P'（idx0=A,idx2=?,idx4/6 缺）
  const dec = decodeGreedDoorGrid(2, 2, 'A??P')
  assert.deepEqual(dec.doorGrid, [
    [0, 0],
    [0, 0],
  ])
  assert.equal(dec.invalidCount, 3, '一格非法字符 + 两格缺失')
  assert.ok(dec.invalidCells.some((c) => c.reason === 'invalid' && c.ch === '?' && c.x === 1 && c.y === 0))
  assert.ok(dec.invalidCells.some((c) => c.reason === 'missing' && c.x === 0 && c.y === 1))
  assert.ok(dec.invalidCells.some((c) => c.reason === 'missing' && c.x === 1 && c.y === 1))
  assert.ok(dec.diagnostics.some((d) => d.code === 'pvf.greed.invalidChar' && d.level === 'warn' && d.key === '1,0'))
  assert.ok(dec.diagnostics.some((d) => d.code === 'pvf.greed.missingCell' && d.key === '0,1'))
  assert.ok(dec.diagnostics.some((d) => d.code === 'pvf.greed.missingCell' && d.key === '1,1'))
  assert.ok(dec.diagnostics.every((d) => d.level === 'warn'))
  assert.ok(dec.warnings.some((w) => w.includes('ext:map.greedUnknownCode') && w.includes('t65/B-18') && w.includes('3 格')))
  // @ 占位（旧行为静默 0/@）
  const at = decodeGreedDoorGrid(1, 1, '@')
  assert.deepEqual(at.doorGrid, [[0]])
  assert.equal(at.invalidCount, 1)
  assert.ok(at.warnings.some((w) => w.includes('ext:map.greedUnknownCode')))
})

/* ============================== B-19 .mob defaults ============================== */

test('t65/B-19 resolveMobDefaults：全缺 → 六字段缺省 36/45000/500/300/1500/300 + 告警 + 登记（数值同旧实现）', () => {
  const r = resolveMobDefaults({})
  assert.deepEqual(r.values, { width: 36, weight: 45000, hitRecovery: 500, moveSpeed: 300, attackDelayMs: 1500, sight: 300 })
  for (const f of ['width', 'weight', 'hitRecovery', 'moveSpeed', 'attackDelayMs', 'sight']) {
    assert.equal(r.sources[f as keyof typeof r.sources], 'default')
  }
  // 每字段 2 条：resolveCoef 标准回退告警（[ext:mob.*.default] …）+ 带字段名的 t65/B-19 告警
  assert.equal(r.warnings.length, 12, '6 字段 ×（标准回退告警 + 字段名告警）')
  assert.equal(r.warnings.filter((w) => w.startsWith('[mob.defaults]')).length, 6, '每字段 1 条带字段名告警（[mob.defaults] 前缀）')
  assert.equal(r.warnings.filter((w) => w.includes('t65/B-19')).length, 10, '6 条字段告警 + 4 个新键的标准 resolveCoef 告警（另 2 键为既有键，文案不含 t65/B-19）')
  for (const spec of MOB_DEFAULT_SPECS) {
    assert.ok(r.fallbackUsed.includes(spec.defaultKey), `应登记 ${spec.defaultKey}`)
    assert.ok(r.warnings.some((w) => w.includes('t65/B-19') && w.includes(spec.field) && w.includes(String(r.values[spec.field]))))
    assert.ok(r.diagnostics.some((d) => d.code === 'pvf.mob.default' && d.key === spec.field))
  }
  // 缺省键均登记于 PROVISIONAL_FALLBACKS
  for (const spec of MOB_DEFAULT_SPECS) {
    assert.ok(PROVISIONAL_FALLBACKS[spec.defaultKey], `${spec.defaultKey} 应已登记`)
    assert.ok(PROVISIONAL_FALLBACKS[spec.minKey], `${spec.minKey} 应已登记`)
  }
})

test('t65/B-19 越界 → 下限 20/15000/100/80/400/120 + 告警 + 登记（min 键）；正常值原样不告警', () => {
  const r = resolveMobDefaults({ width: 5, weight: 100, hitRecovery: 10, moveSpeed: 10, attackDelayMs: 50, sight: 30 })
  assert.deepEqual(r.values, { width: 20, weight: 15000, hitRecovery: 100, moveSpeed: 80, attackDelayMs: 400, sight: 120 })
  for (const f of ['width', 'weight', 'hitRecovery', 'moveSpeed', 'attackDelayMs', 'sight']) {
    assert.equal(r.sources[f as keyof typeof r.sources], 'clamped')
  }
  for (const spec of MOB_DEFAULT_SPECS) {
    assert.ok(r.fallbackUsed.includes(spec.minKey), `越界应登记 ${spec.minKey}`)
    assert.equal(r.fallbackUsed.includes(spec.defaultKey), false, '越界不是缺失')
    assert.ok(r.warnings.some((w) => w.includes('下限') && w.includes(spec.field) && w.includes(String(r.values[spec.field]))))
    assert.ok(r.diagnostics.some((d) => d.code === 'pvf.mob.clamped' && d.key === spec.field))
  }
  // 正常（≥下限）：原值、不告警不登记
  const ok = resolveMobDefaults({ width: 40, weight: 45000, hitRecovery: 500, moveSpeed: 300, attackDelayMs: 1500, sight: 300 })
  assert.deepEqual(ok.values, { width: 40, weight: 45000, hitRecovery: 500, moveSpeed: 300, attackDelayMs: 1500, sight: 300 })
  assert.deepEqual(ok.warnings, [])
  assert.deepEqual(ok.fallbackUsed, [])
  assert.deepEqual(ok.diagnostics, [])
  // 与旧实现一致：truthy 且 ≥下限 → 原值；0/NaN → 缺省（不是夹到下限）
  const zero = resolveMobDefaults({ width: 0, weight: Number.NaN, hitRecovery: 19, moveSpeed: 80, attackDelayMs: 401, sight: 121 })
  assert.equal(zero.values.width, 36, '0 → 缺省（旧 ?: 三目）')
  assert.equal(zero.values.weight, 45000)
  assert.equal(zero.values.hitRecovery, 100, '19 < 100 → 夹 100')
  assert.equal(zero.values.moveSpeed, 80, '= 下限 → 原值')
  assert.equal(zero.values.attackDelayMs, 401)
  assert.equal(zero.values.sight, 121)
})
