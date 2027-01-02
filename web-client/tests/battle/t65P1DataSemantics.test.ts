// t65 P1 语义批（战斗层消费视角，数据/时序纯函数）：
//   A-08 技能倍率 row 存在告警；A-09 2 值×maxLevel=5 与 maxLevel 缺省回退第 1 值；B-09 近战 Y 容差回退/告警/边界；
//   B-01 decide move 分支输出 moveYScale/moveStopDxPx/moveStopDyPx；A-05 hitPoint 跨帧恰一次；A-12 hitStopRaw uncertain 明示。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t65P1DataSemantics.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCooldown, resolveMpCost, resolveSkillMultiplierFromLevelInfo } from '../../src/data-pvf/combat.ts'
import { decideMonsterAction, resolveMonsterReach, parseMobScript, A12_BASELINE_PROFILE as P } from '../../src/data-pvf/index.ts'
import { resolveMeleeYTolerance, meleeAttackYHalfDepth, resolvePlayerHurtFeedback, skillCastingBaseMs } from '../../src/data/battleTiming.ts'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const goblin = parseMobScript(
  fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/goblin.mob.txt', import.meta.url)), 'utf8'),
  'monster/goblin/goblin.mob',
)

test('t65/BATTLE-A08/A09：技能倍率 row 存在告警；2 值序列 maxLevel=5 插值告警、缺失回退第 1 值', () => {
  const w: string[] = []
  const f: string[] = []
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([150, 350, 100, 20], w, f), { multiplier: 1.5, flatBonus: 20 })
  assert.ok(w.some((x) => x.includes('t65/A-08') && x.includes('provisional')))
  assert.ok(f.includes('ext:combat.skillMultiplier.levelInfoRow'))
  const cd = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3, maxLevel: 5 })
  assert.equal(cd.cooldownMs, 6000)
  assert.ok(cd.warnings.some((x) => x.includes('t65/A-09') && x.includes('twoValueInterpolation')))
  const cdMissing = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3 })
  assert.equal(cdMissing.cooldownMs, 2000, 'maxLevel 缺失 → 回退第 1 值（A-09 行为修复）')
  assert.ok(cdMissing.fallbackUsed.includes('ext:combat.skillSeries.maxLevelMissing'))
  const mp = resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 3, maxLevel: 5 })
  assert.equal(mp.mpCost, 23)
  const w2: string[] = []
  const f2: string[] = []
  assert.equal(skillCastingBaseMs([600, 1000], 3, 5, w2, f2), 800)
  assert.ok(w2.some((x) => x.includes('t65/A-09')))
  assert.ok(f2.includes('ext:combat.skillSeries.twoValueInterpolation'))
  const w3: string[] = []
  assert.equal(skillCastingBaseMs([600, 1000], 3, undefined, w3), 600, 'maxLevel 缺失 → 第 1 值')
  assert.ok(w3.some((x) => x.includes('maxLevel')))
})

test('t65/BATTLE-B09：meleeAttackYHalfDepth 默认 42 回退 + 告警；边界 42/43 命中、44 不命中；profile verified 覆盖', () => {
  const w: string[] = []
  const f: string[] = []
  const tol = resolveMeleeYTolerance({ warnings: w, fallbackUsed: f })
  assert.equal(tol.tolerancePx, 42)
  assert.equal(tol.source, 'fallback')
  assert.ok(w.some((x) => x.includes('ext:player.melee.verticalTolerancePx') && x.includes('42')))
  assert.ok(f.includes('ext:player.melee.verticalTolerancePx'))
  const w2: string[] = []
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }, { warnings: w2 }), 39)
  assert.ok(w2.some((x) => x.includes('ext:player.melee.verticalTolerancePx')))
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 10 }), 34)
  const pv: any = structuredClone(P)
  pv.combat.meleeAttack = { verticalTolerancePx: { status: 'verified', value: 30, source: 'unit-test' } }
  const w3: string[] = []
  assert.equal(resolveMeleeYTolerance({ profile: pv, warnings: w3 }).tolerancePx, 30)
  assert.deepEqual(w3, [])
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }, { profile: pv }), 27)
})

test('t65/BATTLE-B01：decide move 分支输出 0.65/12/6 + 告警 + 登记；profile 覆盖 verified 生效无回退登记；attack 分支不输出', () => {
  const stay: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit: false }
  const mv = decideMonsterAction({ profile: P, mob: goblin, state: stay, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv.action, 'move')
  assert.equal(mv.moveYScale, 0.65)
  assert.equal(mv.moveStopDxPx, 12)
  assert.equal(mv.moveStopDyPx, 6)
  assert.ok(mv.fallbackUsed.includes('ext:monster.moveSpeed.yScale'))
  const pv: any = structuredClone(P)
  pv.monster.moveSpeed.yScale = { status: 'verified', value: 0.5, source: 'unit-test' }
  pv.monster.attack = {
    moveStopDxPx: { status: 'verified', value: 20, source: 'unit-test' },
    moveStopDyPx: { status: 'verified', value: 10, source: 'unit-test' },
  }
  const mv2 = decideMonsterAction({ profile: pv, mob: goblin, state: stay, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(mv2.moveYScale, 0.5)
  assert.equal(mv2.moveStopDxPx, 20)
  assert.equal(mv2.moveStopDyPx, 10)
  assert.equal(mv2.fallbackUsed.includes('ext:monster.moveSpeed.yScale'), false)
  const start = decideMonsterAction({ profile: { ...P, monster: { ...P.monster, attackSpeed: undefined } } as any, mob: { ...goblin, attackSpeed: 1000 }, state: { ...stay, x: 20, y: 0 }, target: { x: 0, y: 0, z: 0 }, dtMs: 16.7, rng: () => 0.5 })
  assert.equal(start.action, 'attack')
  assert.equal('moveYScale' in start, false)
  assert.equal('moveStopDxPx' in start, false)
  assert.equal('moveStopDyPx' in start, false)
})

test('t65/BATTLE-A05：.ani 帧时序 hitPoint 在跨过 windup 后恰一次（含大步长）；ani reach 候选带 A-06 告警', () => {
  const mob = { ...goblin, attackSpeed: 1000 }
  const attackAni = { totalDurationMs: 520, hitFrameStartMs: 220, source: 'ani' as const }
  let st: any = { state: 'attack', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: false }
  let hits = 0
  let warns: string[] = []
  for (let i = 0; i < 50; i++) {
    const r = decideMonsterAction({ profile: P, mob, state: st, target: { x: 500, y: 0, z: 0 }, dtMs: 100, rng: () => 0.5, attackAni })
    warns = r.warnings
    if (r.attack?.hitPoint) hits++
    st = { ...st, stateMs: r.nextStateMs, attackDidHit: r.attack?.hitPoint ? true : st.attackDidHit }
    if (r.nextState !== 'attack') break
  }
  assert.equal(hits, 1, 'dt=100 大步长也恰好命中一次')
  assert.ok(warns.some((w) => w.includes('t65/A-05')))
  const reach = resolveMonsterReach(P, goblin, { aniAttackReachPx: 147 })
  assert.equal(reach.reachPx, 147)
  assert.ok(reach.warnings.some((w) => w.includes('t65/A-06')))
})

test('t65/BATTLE-A12：resolvePlayerHurtFeedback 明确 hitStopRaw=60 uncertain 与 accel=2010', () => {
  const fb = resolvePlayerHurtFeedback(
    { damage: 30, hitstunMs: 199, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: true },
    { knockbackDecelPerMs: 1000 },
  )
  assert.equal(fb.hitstunMs, 199)
  assert.equal(fb.knockbackAccel, 2010)
  assert.ok(fb.warnings.some((w) => w.includes('t65/A-12') && w.includes('hitStopRaw=60') && w.includes('uncertain')))
  const fb2 = resolvePlayerHurtFeedback(
    { damage: 30, hitstunMs: 333, knockbackPxPerSec: 400, hitStopRaw: 100 },
    { knockbackDecelPerMs: 1000 },
  )
  assert.equal(fb2.knockbackAccel, 1201)
  assert.ok(fb2.warnings.some((w) => w.includes('hitStopRaw=100')))
})
