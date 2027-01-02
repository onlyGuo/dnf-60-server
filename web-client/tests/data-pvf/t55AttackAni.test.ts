// t55（C）：decideMonsterAction 的 attackAni 分支（`.mob [attack motion]` `.ani` 帧时序 → windup/total）。
// 只增：不修改 t48 既有断言。不传 attackAni 时行为/数值保持 t48 原样（220/520 回退、timingSource 'fallback'）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  decideMonsterAction,
  parseMobScript,
  resolveMonsterProgression,
} from '../../src/data-pvf/index.ts'
import { monsterAttackAniTiming } from '../../src/data/battleTiming.ts'

const FIX_PATH = (name: string): string => fileURLToPath(new URL('./fixtures/' + name, import.meta.url))
const FIX = (name: string): string => fs.readFileSync(FIX_PATH(name), 'utf8')
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const botticelli = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')

/** 真实 Goblin Attack1.ani 帧时序（A12 analysis/pvf/ani.json → monster/goblin/animation_goblin2/attack1.ani）：
 *  5 帧 delay 80,80,80,80,200（total 520ms）；首个 0x0F 帧框在帧 3（起点 80+80+80=240，终点 320）。 */
const goblinAni = {
  path: 'monster/goblin/animation_goblin2/attack1.ani',
  images: [],
  loop: false,
  shadow: true,
  frames: [
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [], damageBoxes: [] },
    { delayMs: 80, attackBoxes: [{ x: 23, y: -10, z: 7, w: 31, h: 20, d: 32 }], damageBoxes: [] },
    { delayMs: 200, attackBoxes: [], damageBoxes: [] },
  ],
  totalMs: 520,
} as any

const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 550, y: 300, z: 0, facingLeft: false, attackDidHit: false }

test('t55 attackAni：不传 attackAni → 回退 220/520 基础值；t102 默认 divide → goblin 400 为 550/1300（legacy opt-in 才 220/520）', () => {
  const r = decideMonsterAction({ profile: P as any, mob: goblin as any, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(r.attack?.baseWindupMs, 220)
  assert.equal(r.attack?.baseTotalMs, 520)
  assert.equal(r.attack?.windupMs, 550, 't102 默认 divide：220/0.4=550')
  assert.equal(r.attack?.totalMs, 1300, 't102 默认 divide：520/0.4=1300')
  assert.equal(r.attack?.timingSource, 'fallback')
  assert.equal(r.attackVerticalTolerancePx, 28)
  assert.equal(r.attackSpeedScale, 0.4, 'scale 诊断值保留')
  assert.equal(r.attackSpeedScalePolicy, 'divide')
  assert.equal(r.attackSpeedScaleApplied, true)
  // legacy 显式 opt-in：不除 scale → 220/520
  const pL = structuredClone(P as any)
  ;(pL.monster as any).attackSpeed.scalePolicy = 'legacy'
  const l = decideMonsterAction({ profile: pL, mob: goblin as any, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(l.attack?.windupMs, 220)
  assert.equal(l.attack?.totalMs, 520)
  assert.equal(l.attackSpeedScalePolicy, 'legacy')
  assert.equal(l.attackSpeedScaleApplied, false)
})

test('t55 attackAni：goblin .ani 帧时序 → base 240/520；t102 默认 divide → 600/1300（legacy opt-in 才 240/520）', () => {
  const timing = monsterAttackAniTiming(goblinAni)
  assert.deepEqual(timing, { totalDurationMs: 520, hitFrameStartMs: 240, hitFrameEndMs: 320, source: 'ani' })
  const early = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 500 }, target: { x: 500, y: 300, z: 0 }, dtMs: 50, attackAni: timing, rng: () => 0.5 })
  // stateMs 500 + dt 50 = 550：divide windup=600 → 未命中；600 时命中
  assert.equal(early.attack?.timingSource, 'ani')
  assert.equal(early.attack?.baseWindupMs, 240)
  assert.equal(early.attack?.baseTotalMs, 520)
  assert.equal(early.attack?.windupMs, 600, 't102 默认 divide：240/0.4=600')
  assert.equal(early.attack?.totalMs, 1300, 't102 默认 divide：520/0.4=1300')
  assert.equal(early.attack?.hitPoint, false)
  const hit = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 570 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, attackAni: timing, rng: () => 0.5 })
  assert.equal(hit.attack?.hitPoint, true)
  const end = decideMonsterAction({ profile: P as any, mob: goblin as any, state: { ...attackState, stateMs: 1270, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, attackAni: timing, rng: () => 0.5 })
  assert.equal(end.nextState, 'stay')
  // legacy 显式 opt-in：不除 scale → 240/520（230 未命中，240 命中）
  const pL = structuredClone(P as any)
  ;(pL.monster as any).attackSpeed.scalePolicy = 'legacy'
  const lEarly = decideMonsterAction({ profile: pL, mob: goblin as any, state: { ...attackState, stateMs: 200 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, attackAni: timing, rng: () => 0.5 })
  assert.equal(lEarly.attack?.windupMs, 240)
  assert.equal(lEarly.attack?.totalMs, 520)
  assert.equal(lEarly.attack?.hitPoint, false)
  const lHit = decideMonsterAction({ profile: pL, mob: goblin as any, state: { ...attackState, stateMs: 210 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, attackAni: timing, rng: () => 0.5 })
  assert.equal(lHit.attack?.hitPoint, true)
})

test('t55 attackAni：botticelli（attackSpeed 1000 → scale 1）：有无 attackAni 的 windup/total 差异；无 0x0F 帧框 → windup=total/2', () => {
  assert.equal(resolveMonsterProgression(P as any, botticelli as any).attackSpeedScale, 1)
  const base = { state: { ...attackState, x: 600 }, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 }
  const fb = decideMonsterAction({ profile: P as any, mob: botticelli as any, ...base })
  assert.equal(fb.attack?.baseWindupMs, 220)
  assert.equal(fb.attack?.baseTotalMs, 520)
  assert.equal(fb.attack?.timingSource, 'fallback')
  // botticelli bodyattack.ani 实测（t48 夹具）：4 帧 950ms；帧 2 有框 → 起点需由真实帧算；这里用显式数据（无框→ total/2）
  const noBoxAni = { path: 'x.ani', images: [], loop: false, shadow: true, frames: [{ delayMs: 400, attackBoxes: [], damageBoxes: [] }, { delayMs: 550, attackBoxes: [], damageBoxes: [] }], totalMs: 950 } as any
  const timing = monsterAttackAniTiming(noBoxAni)
  assert.deepEqual(timing, { totalDurationMs: 950, source: 'ani' })
  const withAni = decideMonsterAction({ profile: P as any, mob: botticelli as any, ...base, attackAni: timing })
  assert.equal(withAni.attack?.timingSource, 'ani')
  assert.equal(withAni.attack?.baseTotalMs, 950)
  assert.equal(withAni.attack?.baseWindupMs, 475, '无 0x0F → total/2')
  assert.equal(withAni.attack?.totalMs, 950)
  assert.equal(withAni.attack?.windupMs, 475)
  // 帧 2 有框案例（4 帧：200/200/400/150，帧 2 起点 400）：windup=400
  const withBoxAni = { path: 'y.ani', images: [], loop: false, shadow: true, frames: [{ delayMs: 200, attackBoxes: [], damageBoxes: [] }, { delayMs: 200, attackBoxes: [], damageBoxes: [] }, { delayMs: 400, attackBoxes: [{ x: 0, y: 0, z: 0, w: 120, h: 20, d: 50 }], damageBoxes: [] }, { delayMs: 150, attackBoxes: [], damageBoxes: [] }], totalMs: 950 } as any
  const t2 = monsterAttackAniTiming(withBoxAni)
  assert.deepEqual(t2, { totalDurationMs: 950, hitFrameStartMs: 400, hitFrameEndMs: 800, source: 'ani' })
  const r2 = decideMonsterAction({ profile: P as any, mob: botticelli as any, ...base, attackAni: t2 })
  assert.equal(r2.attack?.baseWindupMs, 400)
  assert.equal(r2.attack?.baseTotalMs, 950)
})

test('t55 attackAni：发起攻击分支（stay→attack）也使用攻击时序（nextStateMs=0、attack.windup/total 来自 .ani）', () => {
  const timing = monsterAttackAniTiming(goblinAni)
  const r = decideMonsterAction({
    profile: P as any, mob: goblin as any,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 320, y: 240, z: 0, facingLeft: false },
    target: { x: 360, y: 240, z: 0 }, dtMs: 16, reach: { isRanged: false, aniAttackReachPx: 54 }, attackAni: timing, rng: () => 0.5,
  })
  assert.equal(r.action, 'attack')
  assert.equal(r.nextState, 'attack')
  assert.equal(r.attack?.timingSource, 'ani')
  assert.equal(r.attack?.baseWindupMs, 240)
  assert.equal(r.attack?.baseTotalMs, 520)
  assert.equal(r.attack?.windupMs, 600, 't102 默认 divide：240/0.4=600')
  assert.equal(r.attack?.totalMs, 1300, 't102 默认 divide：520/0.4=1300')
  assert.equal(r.attackSpeedScalePolicy, 'divide')
  assert.equal(r.attackSpeedScaleApplied, true)
  assert.equal(r.attack?.hitPoint, false, '发起 tick 不命中（后续 attack 状态再判 hitPoint）')
  // 无 attackAni 的发起分支：回退 220/520
  const r2 = decideMonsterAction({
    profile: P as any, mob: goblin as any,
    state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 320, y: 240, z: 0, facingLeft: false },
    target: { x: 360, y: 240, z: 0 }, dtMs: 16, reach: { isRanged: false, aniAttackReachPx: 54 }, rng: () => 0.5,
  })
  assert.equal(r2.action, 'attack')
  assert.equal(r2.attack?.timingSource, 'fallback')
  assert.equal(r2.attack?.windupMs, 550, 't102 默认 divide：220/0.4=550')
  assert.equal(r2.attack?.totalMs, 1300, 't102 默认 divide：520/0.4=1300')
})

test('t55 attackAni：attackVerticalTolerancePx 由 decide 输出（O3 引擎攻击盒 Y 半深同源），goblin/botticelli/缺省一致 = 28', () => {
  for (const mob of [goblin, botticelli, null]) {
    const r = decideMonsterAction({ profile: P as any, mob: mob as any, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 320, y: 240, z: 0, facingLeft: true }, target: { x: 325, y: 240, z: 0 }, dtMs: 16, rng: () => 0.5 })
    assert.equal(r.attackVerticalTolerancePx, 28)
  }
})
