// 线 A（t12）物理/判定单测：
//   运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts
// 覆盖：profile 数据同源（A12 engine 段与 docs 示例一致）、加载/回退语义、速度表与两段缩放（无 clamp）、
//       重力/跳跃积分（与 Go golden 02 peakZ 一致）、sub_5062F0 受击完整分支、击退减速/反弹、
//       3D AABB 相交与玩家/怪物 hurtbox、.ani 帧框时点采样（attack3 帧 2/3 真实 box）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  loadPhysicsProfile,
  loadPhysicsProfileDetailed,
  parsePhysicsProfile,
  computeMoveVelocity,
  getMoveSpeedRate,
  moveAttrScale,
  moveSpeedPxPerSec,
  reactionClass,
  computeHitReaction,
  bounceHorizontal,
  integrateKnockbackVx,
  integrateVertical,
  standUpInvincibleTicks,
  liftUpVz,
  boxesOverlap,
  boxToWorld,
  makeHurtBox,
  mobHurtHalfWidth,
  stepMonsterHurtTick,
  identifyPhysicsProfileId,
  registerPhysicsProfile,
  resolvePhysicsVersion,
  resolveBasicAttackHit,
  composeBasicAttackDamageTs,
  basicAttackAtkPathFor,
  type BasicAttackAtkFields,
  sampleFrameBoxes,
  trunc,
  intDivTrunc,
} from '../../src/data/physicsProfile'
import { CH12_PROFILE, CH12_LINEA, CH5_PROFILE } from '../../src/data/profileData'
import { parseAtkScript, toLegacyAtkDef } from '../../src/data-pvf/atkParser.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '..', '..')
const REPO_ROOT = path.resolve(WEB_ROOT, '..')

const prof = DEFAULT_PHYSICS_PROFILE

test('profile 数据同源：profileData.ts 常量 === src/data/profiles/*.json；ch12 engine 段 === docs 示例', () => {
  const readJson = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'))
  const srcCh12 = readJson(path.join(WEB_ROOT, 'src/data/profiles/ch12.profile.json'))
  const srcLineA = readJson(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json'))
  const srcCh5 = readJson(path.join(WEB_ROOT, 'src/data/profiles/ch5.profile.json'))
  assert.deepEqual(CH12_PROFILE, srcCh12, 'CH12_PROFILE 应与 ch12.profile.json 一致')
  assert.deepEqual(CH12_LINEA, srcLineA, 'CH12_LINEA 应与 ch12.lineA.json 一致')
  assert.deepEqual(CH5_PROFILE, srcCh5, 'CH5_PROFILE 应与 ch5.profile.json 一致')
  const docCh12 = readJson(path.join(REPO_ROOT, 'docs/design/examples/a12-baseline.profile.json'))
  assert.deepEqual(srcCh12.engine, docCh12.engine, 'ch12 engine 段应与 t6 示例档案一致')
  // Go 侧嵌入副本必须与 TS 数据字节一致（core/sim/profiles）
  for (const f of ['ch12.profile.json', 'ch12.lineA.json']) {
    const a = fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles', f))
    const b = fs.readFileSync(path.join(WEB_ROOT, 'core/sim/profiles', f))
    assert.ok(a.equals(b), `${f} 在 src/data/profiles 与 core/sim/profiles 必须字节一致`)
  }
  // docs/design/examples 的 ch5 draft engine=null（未校准）
  const docCh5 = readJson(path.join(REPO_ROOT, 'docs/design/examples/a5-draft.profile.json'))
  assert.equal(docCh5.engine, null)
})

test('profile 加载/回退：ch12 exact；ch5 engine=null → null(pvf-only)；未知 → null(rejected)；不静默回退 A12', () => {
  const ch12 = loadPhysicsProfile('ch12')
  assert.ok(ch12)
  assert.equal(ch12!.profileId, 'ch12')
  assert.equal(loadPhysicsProfile('ch5'), null, 'ch5 示例 engine=null 必须返回 null（不得套用 A12）')
  assert.equal(loadPhysicsProfile('no-such-version'), null)
  const d5 = loadPhysicsProfileDetailed('ch5')
  assert.equal(d5.mode, 'pvf-only')
  assert.equal(d5.profile, null)
  const dUnknown = loadPhysicsProfileDetailed('a12')
  assert.equal(dUnknown.mode, 'rejected', 'profileId 是 ch12/ch5，不是 a12 → 未知版本 rejected')
  assert.match(dUnknown.warnings.join(' '), /未识别|未知/)
  // parsePhysicsProfile 直接解析 JSON 文本
  const res = parsePhysicsProfile(JSON.parse(JSON.stringify(CH5_PROFILE)))
  assert.equal(res.profile, null)
  assert.equal(res.mode, 'pvf-only')
  // engine 缺失字段 → null + warnings（不静默用默认）
  const broken = JSON.parse(JSON.stringify(CH12_PROFILE))
  delete broken.engine.hit.gravity
  delete broken.engine.physics.gravity
  const rb = parsePhysicsProfile(broken, CH12_LINEA)
  assert.equal(rb.profile, null)
  assert.ok(rb.warnings.length > 0)
})

test('PvP 值标 provisional：a12 profile 中 recoveryMax.pvp=3000 / standUpInvincibleMs.pvp=700 为示例档案来源，文档/代码注明', () => {
  assert.equal(prof.hit.recoveryMax.pvp, 3000)
  assert.equal(prof.hit.standUpInvincibleMs.pvp, 700)
  assert.equal(prof.hit.recoveryMax.pve, 2000)
  assert.equal(prof.hit.standUpInvincibleMs.pve, 500)
  // provisional 字段清单存在（hitStopRaw/hitstop/liftUpVz/backstep source 含 provisional 或待校准说明）
  assert.ok(prof.lineA.hitStopRaw.uncertain)
  assert.match(prof.lineA.hitStopRaw.source, /provisional|待.*(t4|校准)/)
})

test('移动表：walk 143/119/114/95、dash 286/238/136/114、air Y 57/47、dashJump 286/0、斜向按轴取表', () => {
  const w = prof.movement.walk
  assert.deepEqual(w, { x: 143, xSlant: 119, y: 114, ySlant: 95 })
  assert.deepEqual(prof.movement.dash, { x: 286, xSlant: 238, y: 136, ySlant: 114 })
  assert.equal(prof.movement.airYDivisor, 2)
  assert.equal(prof.movement.dashJumpX, 286)

  const one = (input: { dx: number; dy: number; mode: 'walk' | 'dash' | 'air' | 'dashJump' }) =>
    computeMoveVelocity(prof, input, 1, 1, 1)

  assert.deepEqual(one({ dx: 1, dy: 0, mode: 'walk' }), { vx: 143, vy: 0 })
  assert.deepEqual(one({ dx: 0, dy: 1, mode: 'walk' }), { vx: 0, vy: 114 })
  // 斜向：X 用 xSlant、Y 用 ySlant（不是 ×0.707）
  assert.deepEqual(one({ dx: 1, dy: 1, mode: 'walk' }), { vx: 119, vy: 95 })
  assert.deepEqual(one({ dx: -1, dy: 1, mode: 'walk' }), { vx: -119, vy: 95 })
  assert.deepEqual(one({ dx: 1, dy: 0, mode: 'dash' }), { vx: 286, vy: 0 })
  assert.deepEqual(one({ dx: 1, dy: 1, mode: 'dash' }), { vx: 238, vy: 114 })
  assert.deepEqual(one({ dx: 0, dy: 1, mode: 'dash' }), { vx: 0, vy: 136 })
  // 普通跳空中：X 仍行走表（不折半），Y = walk.y >> 1（114/2=57、95/2=47）
  assert.deepEqual(one({ dx: 1, dy: 0, mode: 'air' }), { vx: 143, vy: 0 })
  assert.deepEqual(one({ dx: 0, dy: 1, mode: 'air' }), { vx: 0, vy: 57 })
  assert.deepEqual(one({ dx: 1, dy: 1, mode: 'air' }), { vx: 119, vy: 47 })
  // 冲刺跳：X=286（直线/斜向同值）、Y=0
  assert.deepEqual(one({ dx: 1, dy: 1, mode: 'dashJump' }), { vx: 286, vy: 0 })
  assert.deepEqual(one({ dx: 1, dy: 0, mode: 'dashJump' }), { vx: 286, vy: 0 })
})

test('千分比属性缩放：/1000（0.001）而非 /85；850 → 0.85 → 行走 121.55 px/s；初值未收到不启用倍率', () => {
  const s = moveAttrScale(850, prof.movement.speedRateScale)
  assert.ok(Math.abs(s - 0.85) < 1e-12)
  assert.equal(moveAttrScale(1000, 0.001), 1)
  assert.equal(moveAttrScale(0, 0.001), 1, '未收到属性包（0）不启用倍率')
  const v = computeMoveVelocity(prof, { dx: 1, dy: 0, mode: 'walk' }, 1, 1, s)
  assert.ok(Math.abs(v.vx - 121.55) < 1e-9, `143*0.85=121.55 实际 ${v.vx}`)
  const d = computeMoveVelocity(prof, { dx: 1, dy: 0, mode: 'dash' }, 1, 1, s)
  assert.ok(Math.abs(d.vx - 243.1) < 1e-9)
  // 每 tick 位移（60Hz）：121.55/60 ≈ 2.0258 px/tick；旧 /85 在大属性下被 clamp 到 1.45×
  // 1 秒（60 tick）整步位移 = 121.55 px
  let x = 0
  for (let i = 0; i < 60; i++) x += v.vx / prof.tickHz
  assert.ok(Math.abs(x - 121.55) < 1e-9)
})

test('层 A getMoveSpeedRate：默认 1.0；25 槽累加 1+Σ；无上限 clamp（speedRateMax 仅保留字段）', () => {
  assert.equal(getMoveSpeedRate(null, 0), 1)
  assert.equal(getMoveSpeedRate(null, 1), 1)
  assert.equal(getMoveSpeedRate(null, 2), 1, 'axis>1 → 1.0（PC 基类桩行为）')
  const slots = [new Array(25).fill(0.01), new Array(25).fill(0.02)]
  assert.ok(Math.abs(getMoveSpeedRate(slots, 0) - 1.25) < 1e-9)
  assert.ok(Math.abs(getMoveSpeedRate(slots, 1) - 1.5) < 1e-9)
  // 不 clamp：超过 speedRateMax(1.0) 仍生效；并且 attr 段独立相乘
  const big = [new Array(25).fill(0.04), new Array(25).fill(0)]
  const rate = getMoveSpeedRate(big, 0) // 2.0
  assert.ok(rate > prof.movement.speedRateMax, 'rate 可超过 speedRateMax —— 不得实现成 clamp')
  assert.ok(Math.abs(moveSpeedPxPerSec(143, rate, moveAttrScale(850, 0.001)) - 143 * 2 * 0.85) < 1e-9)
  // 25 槽上限：只读前 25 个
  const many = [new Array(30).fill(0.01), []]
  assert.ok(Math.abs(getMoveSpeedRate(many, 0) - 1.25) < 1e-9)
})

test('重力/跳跃：g=1500 px/s²；[jump power] 430 provisional；半隐式 Euler 峰值与 Go golden 02 (58.083) 一致', () => {
  assert.equal(prof.physics.gravity, 1500)
  assert.equal(prof.physics.jumpVzFromPvf, true)
  assert.equal(prof.lineA.jumpVzFallbackPxPerSec.value, 430)
  assert.equal(prof.lineA.jumpVzFallbackPxPerSec.provisional, true)
  const dt = 1 / prof.tickHz
  let z = 0
  let vz = 430
  let peak = 0
  let ticks = 0
  for (let i = 0; i < 200; i++) {
    const r = integrateVertical(z, vz, prof.physics.gravity, dt)
    z = r.z
    vz = r.vz
    ticks++
    if (z > peak) peak = z
    if (r.landed) break
  }
  const peakR = Math.round(peak * 1000) / 1000
  assert.equal(peakR, 58.083, `TS 跳跃峰值 ${peakR} 应等于 Go golden 02 peakZ=58.083（同一半隐式积分）`)
  assert.ok(ticks > 0 && ticks < 60)
  // 2 秒（120 步）半隐式 Euler 自由落体位移 = -g*dt²*N(N+1)/2 = -3025 px；
  // 连续解 -g*t²/2 = -3000 px，离散差 = -g*dt*t/2 = -25 px（积分次序待确认的已知离散口径）。
  let zz = 0
  let vv = 0
  for (let k = 1; k <= 120; k++) {
    vv -= prof.physics.gravity * dt
    zz += vv * dt
  }
  assert.ok(Math.abs(zz - -3025) < 1e-6, `2s 半隐式自由落体 -3025px 实际 ${zz}`)
  assert.ok(Math.abs(zz + 3000 + 25) < 1e-6, '与连续解 -3000 差 -25（半隐式离散差）')
})

test('reaction 映射：[none]0/[damage]1/[down]2/[damage except human]3', () => {
  assert.equal(reactionClass('none'), 0)
  assert.equal(reactionClass('damage'), 1)
  assert.equal(reactionClass('down'), 2)
  assert.equal(reactionClass('damage except human'), 3)
  assert.equal(reactionClass(''), 0)
})

test('sub_5062F0 reaction=1(damage)：初速 800 px/s、delay=trunc(0.6*333)=199ms、accel=-4020（整数截断）', () => {
  const r = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.branch, 'reaction1')
  assert.equal(r.speed, 800)
  assert.equal(r.delayMs, 199)
  assert.equal(r.accel, -4020) // -1000*800/199 = -4020.1005 → trunc -4020
  assert.equal(r.decayEnabled, true)
})

test('sub_5062F0 reaction=2(down)：初速 400 px/s、delay 199ms、accel=-2010', () => {
  const r = computeHitReaction(prof, { reactionClass: 2, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.branch, 'reaction2')
  assert.equal(r.speed, 400)
  assert.equal(r.delayMs, 199)
  assert.equal(r.accel, -2010) // -400000/199 = -2010.05 → -2010
})

test('sub_5062F0 else 分支（none=0）：base=400/150 与插值取 min；t1 §5.3 示例 rec=250,v2[4]=60 → min(150,262)=150', () => {
  const r = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.branch, 'else-base')
  assert.equal(r.speed, 400)
  assert.equal(r.delayMs, 150)
  assert.equal(r.accel, -2666) // -1000*400/150 = -2666.67
  // 插值结果：interp=(2000-250)*(500-0)/2000=437.5; interpDelay=trunc(437.5*0.6)=262 → min(150,262)=150
  const r2 = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2000, mode: 'pve' })
  assert.equal(r2.delayMs, 0, 'rec=rmax → interp=0 → interpDelay=0 → min(150,0)=0')
  // rec 大于 rmax（num<0 → interp=0）
  const r3 = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 4000, mode: 'pve' })
  assert.equal(r3.delayMs, 0)
})

test('sub_5062F0 特殊分支：v2[3]!=0→0/0；v2[2]==-1→0/30ms；v2[6] 显式 delay 覆盖（不受 min）', () => {
  const zero = computeHitReaction(prof, { reactionClass: 0, forceZeroMove: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(zero.branch, 'else-zero')
  assert.equal(zero.speed, 0)
  assert.equal(zero.delayMs, 0)
  assert.equal(zero.accel, 0)

  const m1 = computeHitReaction(prof, { reactionClass: 0, reactionMarker: -1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(m1.branch, 'else-minus1')
  assert.equal(m1.speed, 0)
  assert.equal(m1.delayMs, 30)
  assert.equal(m1.accel, 0)

  const ov = computeHitReaction(prof, { reactionClass: 0, explicitDelayMs: 257, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(ov.branch, 'else-base')
  assert.equal(ov.delayMs, 257, 'v2[6] 非 0 时直接覆盖 delay，不与 base/插值取 min')
  assert.equal(ov.accel, intDivTrunc(-1000 * 400, 257))
})

test('sub_5062F0 reaction=3(damage except human)：sub_56CE30 未反编译，缺省不启用并告警，按 else 分支结果', () => {
  const r = computeHitReaction(prof, { reactionClass: 3, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.branch, 'else-base')
  assert.equal(r.speed, 400)
  assert.equal(r.delayMs, 150)
  assert.ok(r.warnings.some((w) => /reaction=3|sub_56CE30/.test(w)), '应带告警')
})

test('decaySwitch=false → 速度/加速度归零；PvP 模式用 pvp 的 rmax/dmin/dmax（provisional）', () => {
  const mem = JSON.parse(JSON.stringify(CH12_LINEA))
  mem.decaySwitch.value = false
  const p2 = parsePhysicsProfile(CH12_PROFILE, mem).profile
  assert.ok(p2)
  const r = computeHitReaction(p2!, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.decayEnabled, false)
  assert.equal(r.speed, 0)
  assert.equal(r.accel, 0)
  assert.equal(r.delayMs, 199, 'delay 仍由公式返回')

  const pvp = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pvp' })
  // pvp rmax=3000, dmin=0, dmax=500 → interp=(3000-250)*500/3000=458.33 → *0.6=275 → min(150,275)=150
  assert.equal(pvp.delayMs, 150)
  const pvpHigh = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2999, mode: 'pvp' })
  assert.equal(pvpHigh.delayMs, 0)
})

test('击退线性减速：integrateKnockbackVx 跨零归零；总位移符合 v²/(2a) 的离散误差内', () => {
  const r = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  const dt = 1 / prof.tickHz
  let vx = r.speed
  let x = 0
  let ticks = 0
  while (ticks < 100) {
    x += vx * dt
    const next = integrateKnockbackVx(vx, r.accel, dt)
    vx = next.vx
    ticks++
    if (next.done) break
  }
  assert.equal(vx, 0)
  // 与 Go stepGoblin 同序（每 tick 先 X += VX*dt，再 VX += accel*dt，跨零归零）：
  // v 序列 800,733,...,63（12 tick）→ 位移 = dt*Σ(800-67k) = 86.3 px（离散口径，非连续解 79.6）。
  assert.ok(Math.abs(x - 86.3) < 1e-6, `位移 ${x} 应为离散 86.3 px（连续解 79.6）`)
  assert.equal(ticks, 12)
})

test('水平反弹：X 轴 vx = trunc(vx × -0.2)（400 → -80；-400 → 80）', () => {
  assert.equal(prof.hit.bounceFactor, -0.2)
  assert.equal(bounceHorizontal(400, prof.hit.bounceFactor), -80)
  assert.equal(bounceHorizontal(-400, prof.hit.bounceFactor), 80)
  assert.equal(bounceHorizontal(333, prof.hit.bounceFactor), trunc(-66.6)) // -66（向零截断，非 floor -67）
  assert.equal(bounceHorizontal(0, prof.hit.bounceFactor), 0)
  assert.equal(prof.lineA.groundBounce.enabled, false, 'Z 轴落地弹跳无 PC 证据，默认禁用')
})

test('浮空初速与随机配置：liftUpVz = [lift up] × scale（scale=1.0 provisional）；0.8~1.2 / 0.9~1.1 区间存在', () => {
  assert.equal(liftUpVz(prof, 300), 300)
  assert.equal(prof.lineA.liftUpVz.scale, 1.0)
  assert.equal(prof.lineA.liftUpVz.provisional, true)
  assert.deepEqual(prof.lineA.floatRandom.vertical, [0.8, 1.2])
  assert.deepEqual(prof.lineA.floatRandom.horizontal, [0.9, 1.1])
})

test('起身无敌 tick：PvE round(500/16.667)=30；PvP round(700/16.667)=42（provisional）', () => {
  assert.equal(standUpInvincibleTicks(prof, 'pve'), 30)
  assert.equal(standUpInvincibleTicks(prof, 'pvp'), 42)
})

test('3D AABB：boxesOverlap 严格不等（边界相接不算）；boxToWorld 镜像；hurtbox 尺寸', () => {
  const a = { x: 0, y: 0, z: 0, w: 10, h: 10, d: 10 }
  assert.equal(boxesOverlap(a, { x: 9, y: 0, z: 0, w: 10, h: 10, d: 10 }), true)
  assert.equal(boxesOverlap(a, { x: 10, y: 0, z: 0, w: 10, h: 10, d: 10 }), false, '边界相接不算命中')
  assert.equal(boxesOverlap(a, { x: 0, y: 0, z: 10, w: 10, h: 10, d: 10 }), false, 'Z 不相交不算命中')
  assert.equal(boxesOverlap(a, { x: 5, y: 5, z: 5, w: 10, h: 10, d: 10 }), true)
  // 世界坐标：面右 worldX = round(x)+bx.x；面左 = round(x)-(bx.x+bx.w)
  const local = { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 }
  const right = boxToWorld(local, 448.9, 410, 0, 1)
  assert.deepEqual(right, { x: 465, y: 394, z: 0, w: 112, h: 32, d: 92 })
  const left = boxToWorld(local, 448.9, 410, 0, -1)
  assert.deepEqual(left, { x: 321, y: 394, z: 0, w: 112, h: 32, d: 92 })
  const hb = prof.lineA.hitboxes
  const hbBox = makeHurtBox(520, 410, 0, hb.mobHurtHalfW, hb.mobHurtHalfH, hb.mobHurtHeightDefault)
  assert.deepEqual(hbBox, { x: 498, y: 394, z: 0, w: 44, h: 32, d: 76 })
  // attack3 帧 2 真实 .ani 框命中 606.3 的 hurtbox、与 692.6 不命中（Go golden 04 轨迹佐证）
  const mobA = makeHurtBox(606.3, 410, 0, Math.max(hb.mobHurtHalfW, 18), hb.mobHurtHalfH, hb.mobHurtHeightDefault)
  const a1 = boxToWorld(prof.lineA.hitboxes.playerAttack1Fallback, 521.4, 410, 0, 1)
  assert.equal(boxesOverlap(a1, mobA), true)
  const atk3Frame2 = boxToWorld({ x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 }, 529, 410, 0, 1)
  const mobB = makeHurtBox(692.6, 410, 0, 22, hb.mobHurtHalfH, hb.mobHurtHeightDefault)
  assert.equal(boxesOverlap(atk3Frame2, mobB), true, 'attack3 帧 2 框 (x 497..676) 命中 692.6 的 hurtbox (670.6..714.6)')
  const mobC = makeHurtBox(800, 410, 0, 22, hb.mobHurtHalfH, hb.mobHurtHeightDefault)
  assert.equal(boxesOverlap(atk3Frame2, mobC), false)
  // 高浮空（z > 攻击盒深度）不命中
  const mobHigh = makeHurtBox(606.3, 410, 120, 22, hb.mobHurtHalfH, hb.mobHurtHeightDefault)
  assert.equal(boxesOverlap(a1, mobHigh), false)
})

test('.ani 帧框时点：attack3 帧 2/3 有 0x0F 框（t2 §4），帧 0/1 无；非循环停在末帧不回绕', () => {
  // 来自 PVF .ani 实测（t2 §4.3 / Go golden 04）：帧 2 delay 50ms 框 (x-32,y-13,z0,w179,h26,d94)；
  // 帧 3 delay 50ms 框 (x15,y-13,z1,w137,h26,d138)；attack1/2 无 0x0F 攻击框。
  const frames = [
    { delayMs: 90, attackBoxes: [] },
    { delayMs: 90, attackBoxes: [] },
    { delayMs: 50, attackBoxes: [{ x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 }] },
    { delayMs: 50, attackBoxes: [{ x: 15, y: -13, z: 1, w: 137, h: 26, d: 138 }] },
    { delayMs: 150, attackBoxes: [] },
  ]
  assert.equal(sampleFrameBoxes(frames, 0)!.frameIdx, 0)
  assert.equal(sampleFrameBoxes(frames, 89)!.frameIdx, 0)
  assert.equal(sampleFrameBoxes(frames, 90)!.frameIdx, 1)
  const f2 = sampleFrameBoxes(frames, 180)!
  assert.equal(f2.frameIdx, 2)
  assert.deepEqual(f2.attackBoxes[0], { x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 })
  const f3 = sampleFrameBoxes(frames, 230)!
  assert.equal(f3.frameIdx, 3)
  assert.deepEqual(f3.attackBoxes[0], { x: 15, y: -13, z: 1, w: 137, h: 26, d: 138 })
  assert.equal(sampleFrameBoxes(frames, 10000)!.frameIdx, 4, '超过总时长停末帧（不回绕）')
  assert.equal(sampleFrameBoxes(frames, 300)!.attackBoxes.length, 0)
  assert.equal(sampleFrameBoxes([], 0), null)
})

test('hitstop 独立顿帧：profile 默认 ticks=0（未定位，不启用）；旧 Go 4/4/7 与 TS 2 tick 作废', () => {
  assert.equal(prof.lineA.hitstop.ticks, 0)
  assert.equal(prof.lineA.hitstop.uncertain, true)
  assert.match(prof.lineA.hitstop.source, /t4|校准|未定位/)
})

// ---------------------------------------------------------------------------
// t41（repair-round-2）新增：R1-A1/A2/A3/A4/A5/A6/A7/A8 可回归项
// ---------------------------------------------------------------------------

const readGolden = (name: string): Array<{ input: number; snapshot: any }> =>
  fs
    .readFileSync(path.join(WEB_ROOT, 'tests', 'golden', name), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
const r3 = (v: number): number => Math.round(v * 1000) / 1000

test('R1-A4 hurtbox 半宽：.mob width=36/100 → halfW=max(22, round(width/2))，width 越大命中范围越宽（未命中→命中）', () => {
  const r36 = mobHurtHalfWidth(prof, 36)
  assert.equal(r36.halfW, 22, 'width=36 → round(18)=18 < 22 → 22（与旧固定 22 相同）')
  assert.equal(r36.fellBack, false)
  const r100 = mobHurtHalfWidth(prof, 100)
  assert.equal(r100.halfW, 50, 'width=100 → round(50)=50 > 22 → 50（Go/TS 同式）')
  assert.equal(r100.fellBack, false)
  assert.deepEqual(mobHurtHalfWidth(prof, 0), { halfW: 22, fellBack: true }, 'width 缺失 → 回退 profile 并告警')
  // 命中/未命中：玩家 attack1 fallback 框（x 16..128）在 px=100；怪物 x=260
  const atk = { x: 116, y: -16, z: 0, w: 112, h: 32, d: 92 }
  const b36 = makeHurtBox(260, 0, 0, r36.halfW, 16, 76) // x 238..282
  const b100 = makeHurtBox(260, 0, 0, r100.halfW, 16, 76) // x 210..310
  assert.equal(boxesOverlap(atk, b36), false, 'width=36 半宽 22：攻击框 116..228 与 238..282 不相交（未命中）')
  assert.equal(boxesOverlap(atk, b100), true, 'width=100 半宽 50：238→210 扩出，228>210 相交（命中）')
})

test('R2-A1 版本识别：以内容指纹（Script.pvf sha256/size + DNF.exe/DNF_test.exe sha256）为身份；manifestVersion 仅诊断', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.profile.json'), 'utf8'))
  const ch5cfg = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch5.profile.json'), 'utf8'))
  const pvfSha = cfg.detect.pvf.sha256
  const pvfSize = cfg.detect.pvf.size
  const exeSha = cfg.detect.exe.sha256
  const exeFile = cfg.detect.exe.file
  const structOk = { headerOk: true, listsOk: true, ruleFilesOk: true }
  const manifest = (version: string | null, files: Array<{ path: string; size?: number; sha256?: string }>) => ({ version, files })
  const pvfF = { path: 'Script.pvf', size: pvfSize, sha256: pvfSha }
  const exeF = { path: exeFile, size: cfg.detect.exe.size, sha256: exeSha }

  // ① manifestVersion 变化但 PVF/exe 未变 → 仍 ch12 exact（清单摘要不是版本身份），并给出诊断告警
  for (const mv of [cfg.detect.manifestVersion, 'changed-manifest-xyz', null]) {
    const r = resolvePhysicsVersion(manifest(mv, [pvfF, exeF]))
    assert.equal(r.profileId, 'ch12', `manifestVersion=${mv} 仍应识别 ch12`)
    assert.equal(r.matched, 'exact')
    assert.equal(r.mode, 'exact')
    assert.equal(r.engineConstantsAllowed, true)
    if (mv && mv !== cfg.detect.manifestVersion) {
      assert.ok(r.warnings.some((w) => w.includes('manifestVersion 变化') && w.includes('不参与版本身份')), 'manifestVersion 变化必须告警为诊断项')
    }
  }
  // ② PVF sha 漂移 + 结构校验通过 + exe 命中 + 软指纹（size）→ drifted + 告警（driftPolicy=accept-if-structure-ok）
  const driftedPvf = { path: 'Script.pvf', size: pvfSize, sha256: 'deadbeef'.repeat(8) }
  const rDrift = resolvePhysicsVersion(manifest('whatever', [driftedPvf, exeF]), { structure: structOk })
  assert.equal(rDrift.profileId, 'ch12')
  assert.equal(rDrift.matched, 'drifted')
  assert.equal(rDrift.mode, 'drifted')
  assert.ok(rDrift.warnings.some((w) => w.includes('PVF 指纹漂移')), 'drifted 必须告警')
  // PVF 漂移但结构校验未通过（headerOk=false）→ 不得 drifted → rejected
  const rDriftBad = resolvePhysicsVersion(manifest('whatever', [driftedPvf, exeF]), { structure: { ...structOk, headerOk: false } })
  assert.equal(rDriftBad.mode, 'rejected')
  assert.equal(rDriftBad.profileId, null)
  // ③ 任意 manifestVersion + ch5 exe（DNF_test.exe sha256）+ 结构校验通过（无 PVF 精确指纹）→ ch5 compatible → pvf-only
  for (const mv of ['anything-123', ch5cfg.detect.manifestVersion, null]) {
    const exe5 = { path: ch5cfg.detect.exe.file, size: ch5cfg.detect.exe.size, sha256: ch5cfg.detect.exe.sha256 }
    const r5 = resolvePhysicsVersion(manifest(mv, [pvfF, exe5]), { structure: structOk })
    assert.equal(r5.profileId, 'ch5', `manifestVersion=${mv} + ch5 exe → ch5`)
    assert.equal(r5.matched, 'compatible')
    assert.equal(r5.mode, 'pvf-only', 'ch5 engine=null → 只能 pvf-only，不得套 A12 常量')
    assert.equal(r5.engineConstantsAllowed, false)
    assert.ok(r5.warnings.some((w) => w.includes('compatible') || w.includes('pvf-only')), 'compatible/pvf-only 必须告警')
    // 未提供结构校验时 ch5 不得被识别为 compatible（结构校验是硬条件）
    const r5NoStruct = resolvePhysicsVersion(manifest('anything-123', [exe5]))
    assert.equal(r5NoStruct.mode, 'rejected')
  }
  // ④ 未知（PVF/exe 指纹都不命中，manifestVersion 恰好等于 ch12 采集值也不算命中）→ rejected
  const unknownFiles = [
    { path: 'Script.pvf', size: 1, sha256: 'aa'.repeat(32) },
    { path: 'DNF.exe', size: 1, sha256: 'bb'.repeat(32) },
  ]
  const rUnknown = resolvePhysicsVersion(manifest(cfg.detect.manifestVersion, unknownFiles), { structure: structOk })
  assert.equal(rUnknown.matched, 'unknown')
  assert.equal(rUnknown.mode, 'rejected')
  assert.equal(rUnknown.profileId, null)
  assert.equal(identifyPhysicsProfileId(manifest(cfg.detect.manifestVersion, unknownFiles), { structure: structOk }), null)
  assert.equal(resolvePhysicsVersion(manifest('x', [])).mode, 'rejected', '空清单（无任何指纹）→ rejected')

  // 运行时注册：t24 注入外置档案（含 detect 指纹）后即可识别
  const raw = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.profile.json'), 'utf8'))
  const lineA = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json'), 'utf8'))
  raw.profileId = 'ch99'
  // 注意：指纹只从清单的 Script.pvf 与 DNF.exe/DNF_test.exe 提取（fingerprintFromManifest），注册档案的 exe 必须是这两者之一。
  raw.detect = { manifestVersion: 'probe-manifest-99', pvf: null, exe: { file: 'DNF_test.exe', size: 456, sha256: 'cc'.repeat(32) } }
  const probe99 = manifest('probe-manifest-99', [{ path: 'DNF_test.exe', size: 456, sha256: 'cc'.repeat(32) }])
  assert.equal(identifyPhysicsProfileId(probe99, { structure: structOk }), null, '未注册前不可识别（exe sha 不命中 ch5 的 DNF_test.exe 指纹）')
  registerPhysicsProfile('ch99', raw, lineA)
  assert.equal(
    identifyPhysicsProfileId(probe99, { structure: structOk }),
    'ch99',
    '注册后按 detect.exe 内容指纹识别（compatible）',
  )
  const loaded = loadPhysicsProfileDetailed('ch99')
  assert.ok(loaded.profile)
  assert.equal(loaded.profile!.profileId, 'ch99')
  const missing = loadPhysicsProfileDetailed('nope')
  assert.equal(missing.profile, null)
  assert.equal(missing.mode, 'rejected')
  const ch5 = loadPhysicsProfileDetailed('ch5')
  assert.equal(ch5.profile, null)
  assert.equal(ch5.mode, 'pvf-only', 'ch5 engine=null：pvf-only，不静默用 ch12')
})

test('R1-A3 受击-倒地逐帧对拍：118→183 帧 stepMonsterHurtTick 与 golden 04 的 Go 轨迹逐帧一致（hit→落地 down→起身 idle）', () => {
  const g04 = readGolden('04_hit_hitstop_juggle.jsonl')
  // 118 帧 = attack3 命中后的首帧快照（reaction=down：vx=400 px/s、accel=-2010、vz0=300 px/s、Hitstun=12 tick）
  const g118 = g04[117].snapshot.goblin
  assert.equal(g118.state, 'hit')
  assert.equal(g118.vx, 400)
  assert.equal(g118.vz, 300)
  const hr = computeHitReaction(prof, { reactionClass: 2, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(hr.speed, 400)
  assert.equal(hr.accel, -2010)
  let st = {
    state: 'hit' as 'hit' | 'down' | 'idle',
    x: g118.xf,
    z: g118.zf,
    vx: g118.vx,
    vz: g118.vz,
    accel: hr.accel,
    grounded: g118.zf === 0 && g118.vz === 0, // 浮空中：grounded=false（vz=300）
    hitstunTicks: Math.ceil(hr.delayMs / (1000 / prof.tickHz)),
    downTicks: 0,
  }
  assert.equal(st.hitstunTicks, 12)
  for (let f = 119; f <= 183; f++) {
    const prev = st
    const res = stepMonsterHurtTick(prof, {
      state: prev.state === 'idle' ? 'down' : prev.state,
      x: prev.x,
      z: prev.z,
      vx: prev.vx,
      vz: prev.vz,
      accel: prev.accel,
      grounded: prev.grounded,
      hitstunTicks: prev.hitstunTicks,
      downTicks: prev.downTicks,
    })
    st = {
      state: res.state,
      x: res.x,
      z: res.z,
      vx: res.vx,
      vz: res.vz,
      accel: res.accel,
      grounded: res.grounded,
      hitstunTicks: res.hitstunTicks,
      downTicks: res.downTicks,
    }
    const g = g04[f - 1].snapshot.goblin
    // 起身帧（183）Go 已回 idle；纯函数该 tick 返回 idle+wokeUp
    const wantState = g.state === 'idle' ? 'idle' : g.state
    assert.equal(st.state, wantState, `f=${f} state`)
    assert.equal(r3(st.x), g.xf, `f=${f} xf`)
    assert.equal(r3(st.z), g.zf, `f=${f} zf`)
    assert.equal(r3(st.vx), g.vx, `f=${f} vx`)
    assert.equal(r3(st.vz), g.vz, `f=${f} vz`)
  }
  assert.equal(g04[182].snapshot.goblin.state, 'idle', '183 帧（= 141 落地 + 42 downTicks）已起身')
})

test('R1-A2 普攻三段与 Go golden 04 对照：attack1/2 reaction=damage（800 px/s）、attack3 down（400 px/s + liftUp 300）；回退表与 core.json 同值', () => {
  const g04 = readGolden('04_hit_hitstop_juggle.jsonl')
  const core = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'tests/core.json'), 'utf8'))
  for (const k of ['attack1', 'attack2', 'attack3'] as const) {
    const a = core.swordman.attacks[k]
    const fb = prof.lineA.attackFallbacks[k]
    assert.equal(fb.reaction, a.reaction, `${k}.reaction`)
    assert.equal(fb.damageBonus, a.damageBonus, `${k}.damageBonus`)
    assert.equal(fb.pushAside, a.pushAside, `${k}.pushAside`)
    assert.equal(fb.liftUp, a.liftUp, `${k}.liftUp`)
  }
  const h1 = computeHitReaction(prof, { reactionClass: reactionClass('damage'), hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(h1.speed, g04[78].snapshot.goblin.vx, 'attack1 命中帧（79）vx=800 与 golden 一致')
  assert.equal(g04[78].snapshot.goblin.state, 'hit')
  const h3 = computeHitReaction(prof, { reactionClass: reactionClass('down'), hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(h3.speed, g04[117].snapshot.goblin.vx, 'attack3 命中帧（118）vx=400 与 golden 一致')
  assert.equal(liftUpVz(prof, prof.lineA.attackFallbacks.attack3.liftUp), g04[117].snapshot.goblin.vz, 'vz0=300 与 golden 一致')
  assert.equal(liftUpVz(prof, prof.lineA.attackFallbacks.attack1.liftUp), 30, 'attack1 liftUp=30 px/s（liftUpVz.scale=1.0）')
  assert.equal(liftUpVz(prof, prof.lineA.attackFallbacks.attack2.liftUp), 0)
})

test('R1-A5/A7 profile 新字段：掉落物/投掷物重力 px/s²、invuln、fallbacks 登记；floatRandom.source 仅配置记录', () => {
  assert.equal(prof.lineA.droppedItemGravityPxPerSecSq.value, 1980)
  assert.equal(prof.lineA.droppedItemGravityPxPerSecSq.provisional, true)
  assert.equal(prof.lineA.projectileGravityPxPerSecSq.stinger, 900)
  assert.equal(prof.lineA.projectileGravityPxPerSecSq.grenade, 1512)
  assert.equal(prof.lineA.projectileGravityPxPerSecSq.provisional, true)
  assert.deepEqual(
    [prof.lineA.invuln.onCharacterLiveMs, prof.lineA.invuln.grabMs, prof.lineA.invuln.grabLoopMs, prof.lineA.invuln.monsterHitMs],
    [2000, 1500, 1300, 650],
  )
  assert.equal(prof.lineA.invuln.provisional, true)
  assert.equal(prof.lineA.fallbacks.hitRecoveryMs, 500)
  assert.equal(prof.lineA.fallbacks.hitstunAfterHitMs, 320)
  for (const src of [prof.lineA.floatRandom.source, JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json'), 'utf8')).floatRandom.source]) {
    assert.match(src, /仅配置记录/)
    assert.match(src, /未消费/)
    assert.doesNotMatch(src, /本轮仅把 0\.8~1\.2 应用于浮空初速/)
  }
})

test('R2-A2/A3 枪手普攻 .atk 数据驱动（真实 atkParser 解析 → TS 普攻参数）与显式回退对照', () => {
  const fs2 = fs
  // 与 A12 PVF 实测字段一致的 .atk 文本（gunner attack1/attack2、手炮子弹 jumpbullethandcannon）
  const atkText = (reaction: string, lift: number, bonus: number | null, push: number): string =>
    [
      '[attack type] `[physic]`',
      `[damage reaction] \`[${reaction}]\``,
      bonus === null ? '' : `[damage bonus] ${bonus}`,
      `[push aside] ${push}`,
      `[lift up] ${lift}`,
    ]
      .filter((l) => l.length > 0)
      .join('\n')
  const hitOf = (key: 'attack1' | 'attack2' | 'attack3', path: string, text: string | null) =>
    resolveBasicAttackHit({
      key,
      isGunner: true,
      atkPath: path,
      atk: text === null ? null : toLegacyAtkDef(parseAtkScript(text, path)),
      fallbacks: prof.lineA.attackFallbacks,
    })

  // 路径：job 2/5 由 body layerDir 推导；手炮第 3 段没有 attack3.atk（PVF 实测）→ passiveobject 子弹 atk；非手炮 → 空（回退）
  assert.equal(basicAttackAtkPathFor(2, '', 'attack1', 'revolver'), 'character/gunner/attackinfo/attack1.atk')
  assert.equal(basicAttackAtkPathFor(2, 'character/gunner/animation', 'attack2', 'musket'), 'character/gunner/attackinfo/attack2.atk')
  assert.equal(basicAttackAtkPathFor(5, 'character/gunner/atanimation', 'attack1', 'revolver'), 'character/gunner/atattackinfo/attack1.atk')
  assert.equal(
    basicAttackAtkPathFor(2, '', 'attack3', 'hcan'),
    'passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk',
    '手炮第 3 段取真实子弹 atk（PVF 无 character/gunner/attackinfo/attack3.atk）',
  )
  assert.equal(basicAttackAtkPathFor(2, '', 'attack3', 'revolver'), '', '非手炮第 3 段无对应 atk → 显式回退（§9#19）')

  // .atk 就绪：reaction/liftUp(px/s)/damageBonus/pushAside 来自 PVF 字段（不再有硬编码 3.8/down 或 damage）
  const h1 = hitOf('attack1', 'character/gunner/attackinfo/attack1.atk', atkText('down', 100, -30, 150))
  assert.equal(h1.source, 'atk')
  assert.equal(h1.reaction, 'down')
  assert.equal(h1.liftUpPxPerSec, 100)
  assert.equal(h1.damageBonus, -30)
  assert.equal(h1.pushAside, 150)
  assert.equal(h1.fbKey, 'gunner.attack1')
  const h2 = hitOf('attack2', 'character/gunner/attackinfo/attack2.atk', atkText('down', 100, -20, 150))
  assert.deepEqual([h2.source, h2.reaction, h2.liftUpPxPerSec, h2.damageBonus, h2.pushAside], ['atk', 'down', 100, -20, 150])
  const h3 = hitOf('attack3', 'passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk', atkText('down', 200, null, 200))
  assert.deepEqual([h3.source, h3.reaction, h3.liftUpPxPerSec, h3.damageBonus, h3.pushAside], ['atk', 'down', 200, 0, 200], '手炮第 3 段：jumpbullethandcannon.atk（无 damage bonus → 0）')
  // 非手炮第 3 段：atkPath 为空 → 显式回退（provisional，登记 §9#19）
  const h3ff = hitOf('attack3', '', null)
  assert.equal(h3ff.source, 'fallback')
  assert.deepEqual([h3ff.reaction, h3ff.liftUpPxPerSec, h3ff.damageBonus, h3ff.pushAside], ['down', 200, 0, 200])

  // .atk 未就绪：走 profile lineA.attackFallbacks.gunner.*（与 JSON 权威值一致；source=fallback；调用方做去重告警）
  const lineAJson = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.lineA.json'), 'utf8'))
  for (const k of ['attack1', 'attack2', 'attack3'] as const) {
    assert.deepEqual(prof.lineA.attackFallbacks.gunner[k], lineAJson.attackFallbacks.gunner[k], `gunner.${k} 回退表与 JSON 一致`)
    const fb = hitOf(k, '', null)
    assert.equal(fb.source, 'fallback', `gunner.${k} 无 atk → fallback`)
    assert.equal(fb.fbKey, `gunner.${k}`)
    assert.equal(fb.reaction, prof.lineA.attackFallbacks.gunner[k].reaction)
    assert.equal(fb.liftUpPxPerSec, prof.lineA.attackFallbacks.gunner[k].liftUp)
    assert.equal(fb.damageBonus, prof.lineA.attackFallbacks.gunner[k].damageBonus)
    assert.equal(fb.pushAside, prof.lineA.attackFallbacks.gunner[k].pushAside)
  }
  assert.deepEqual(prof.lineA.attackFallbacks.gunner.attack1, { reaction: 'down', damageBonus: -30, pushAside: 150, liftUp: 100 })
  assert.deepEqual(prof.lineA.attackFallbacks.gunner.attack2, { reaction: 'down', damageBonus: -20, pushAside: 150, liftUp: 100 })
  assert.deepEqual(prof.lineA.attackFallbacks.gunner.attack3, { reaction: 'down', damageBonus: 0, pushAside: 200, liftUp: 200 })
  // 剑士回退表保持与 core.json swordman.attacks 同值（R1-A2 回归）
  const core = JSON.parse(fs2.readFileSync(path.join(WEB_ROOT, 'tests/core.json'), 'utf8'))
  for (const k of ['attack1', 'attack2', 'attack3'] as const) {
    assert.equal(prof.lineA.attackFallbacks[k].reaction, core.swordman.attacks[k].reaction)
    assert.equal(prof.lineA.attackFallbacks[k].liftUp, core.swordman.attacks[k].liftUp)
  }
})

test('R2-A4 hitstunAfterHitMs 消费点：dungeonEngine 不再写死 320，改读 profile.lineA.fallbacks.hitstunAfterHitMs', () => {
  const src = fs.readFileSync(path.join(WEB_ROOT, 'src/dungeonEngine.ts'), 'utf8')
  assert.match(src, /hit\.delayMs > 0 \? hit\.delayMs : this\.profile\.lineA\.fallbacks\.hitstunAfterHitMs/)
  assert.doesNotMatch(src, /hit\.delayMs > 0 \? hit\.delayMs : 320\b/, '硬编码 320 已移除')
})

test('R2-A7 两内核普攻伤害合成对照：TS 百分比乘区 baseAtk×mult×(1+bonus/100) vs Go 加法 baseDmg+DamageBonus+RNG(0..14)——差异如实记录，统一归线 B/t20', () => {
  const core = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'tests/core.json'), 'utf8'))
  // TS：baseAtk=100、mult=1.0（attack1）、[damage bonus]=-15 → round(100×1.0×0.85)=85
  assert.equal(composeBasicAttackDamageTs(100, 1.0, -15), 85)
  assert.equal(composeBasicAttackDamageTs(100, 1.0, 0), 100)
  assert.equal(composeBasicAttackDamageTs(100, 1.16, 0), 116)
  assert.equal(composeBasicAttackDamageTs(100, 1.42, 20), Math.round(100 * 1.42 * 1.2))
  assert.equal(composeBasicAttackDamageTs(1, 1.0, -100), 1, '负下限钳到 1')
  // Go（core/sim/sim.go applyPlayerHit）：baseDmg(95/115/165) + DamageBonus + RNG.NextInt(15)，无连段倍率、无百分比乘区
  const goBase: Record<string, number> = { attack1: 95, attack2: 115, attack3: 165 }
  const goRange = (k: 'attack1' | 'attack2' | 'attack3'): [number, number] => {
    const b = goBase[k]
    const bonus = core.swordman.attacks[k].damageBonus as number
    return [b + bonus, b + bonus + 14]
  }
  assert.deepEqual(goRange('attack1'), [80, 94])
  assert.deepEqual(goRange('attack2'), [115, 129])
  assert.deepEqual(goRange('attack3'), [185, 199])
  // 对照（同一 baseAtk=100、mult=1.0、attack1 bonus=-15）：TS 恒 85，Go 区间 80..94 → 两式不同，不得把任一宣称 A12 实证。
  const tsA1 = composeBasicAttackDamageTs(100, 1.0, -15)
  assert.ok(tsA1 >= goRange('attack1')[0] && tsA1 <= goRange('attack1')[1] + 20)
  // 同参数下 TS 与 Go 中值可不等（bonus 为 0 时 Go 95+0..14 vs TS 100×mult，连段倍率不同 → 明确不是同一公式）
  assert.notEqual(composeBasicAttackDamageTs(100, 1.0, 0), goBase.attack1, 'attack2 起 TS 有连段倍率 1.16/1.42，Go 只有固定 baseDmg：两内核公式不同')
  // 源码锚点：Go 仍为加法式、TS 经 composeBasicAttackDamageTs 百分比式（防有人把百分比式写成 A12 实证）
  const simGo = fs.readFileSync(path.join(WEB_ROOT, 'core/sim/sim.go'), 'utf8')
  assert.match(simGo, /dmg := baseDmg \+ info\.DamageBonus \+ w\.RNG\.NextInt\(15\)/, 'Go 内核伤害合成仍为加法式（线 B/t20 统一）')
  const de = fs.readFileSync(path.join(WEB_ROOT, 'src/dungeonEngine.ts'), 'utf8')
  assert.match(de, /composeBasicAttackDamageTs\(baseAtk, mult, hit\.damageBonus\)/, 'TS 普攻（剑士/枪手）统一经 composeBasicAttackDamageTs')
})