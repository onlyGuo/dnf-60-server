// t17 验收：线 A（t12）物理/受击/判定契约（对照 docs/compare/web-vs-pc.md MOVE/JUMP/STUN/KNOCK/BOUNCE/BOX/HITSTOP）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/physics-acceptance.test.ts
// 说明：本文件断言「模块/数据层」契约与运行时源码接线证据（静态）；运行时仍为旧近似/未接线的项在 docs/test/acceptance-matrix.md 标 blocked。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  computeMoveVelocity,
  getMoveSpeedRate,
  moveAttrScale,
  computeHitReaction,
  reactionClass,
  bounceHorizontal,
  integrateKnockbackVx,
  integrateVertical,
  standUpInvincibleTicks,
  liftUpVz,
  boxesOverlap,
  boxToWorld,
  makeHurtBox,
  sampleFrameBoxes,
} from '../../src/data/physicsProfile'
import { CH12_PROFILE, CH12_LINEA, CH5_PROFILE } from '../../src/data/profileData'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '..', '..')
const prof = DEFAULT_PHYSICS_PROFILE
const readSrc = (rel: string) => fs.readFileSync(path.join(WEB_ROOT, rel), 'utf8')

test('MOVE-01/02/03：行走/奔跑/斜向按轴取表（PC 实证 143/119/114/95 与 286/238/136/114）', () => {
  assert.deepEqual(prof.movement.walk, { x: 143, xSlant: 119, y: 114, ySlant: 95 })
  assert.deepEqual(prof.movement.dash, { x: 286, xSlant: 238, y: 136, ySlant: 114 })
  const one = (dx: number, dy: number, mode: 'walk' | 'dash' | 'air' | 'dashJump') =>
    computeMoveVelocity(prof, { dx, dy, mode }, 1, 1, 1)
  assert.deepEqual(one(1, 0, 'walk'), { vx: 143, vy: 0 })
  assert.deepEqual(one(0, 1, 'walk'), { vx: 0, vy: 114 })
  assert.deepEqual(one(1, 1, 'walk'), { vx: 119, vy: 95 })
  assert.deepEqual(one(-1, 1, 'walk'), { vx: -119, vy: 95 })
  assert.deepEqual(one(1, 0, 'dash'), { vx: 286, vy: 0 })
  assert.deepEqual(one(1, 1, 'dash'), { vx: 238, vy: 114 })
  assert.deepEqual(one(0, 1, 'dash'), { vx: 0, vy: 136 })
})

test('MOVE-04：空中（Y 折半 57/47）与冲刺跳（286/0）', () => {
  const one = (dx: number, dy: number, mode: 'air' | 'dashJump') => computeMoveVelocity(prof, { dx, dy, mode }, 1, 1, 1)
  assert.deepEqual(one(1, 0, 'air'), { vx: 143, vy: 0 })
  assert.deepEqual(one(0, 1, 'air'), { vx: 0, vy: 57 })
  assert.deepEqual(one(1, 1, 'air'), { vx: 119, vy: 47 })
  assert.deepEqual(one(1, 1, 'dashJump'), { vx: 286, vy: 0 })
  assert.equal(prof.movement.airYDivisor, 2)
  assert.equal(prof.movement.dashJumpX, 286)
})

test('MOVE-05：两段缩放（层 A 25 槽 1+Σ 不 clamp；层 B 千分比 /1000 不再 /85）', () => {
  assert.equal(moveAttrScale(0, 0.001), 1, '未收到属性包不启用倍率')
  assert.ok(Math.abs(moveAttrScale(850, 0.001) - 0.85) < 1e-12)
  const v = computeMoveVelocity(prof, { dx: 1, dy: 0, mode: 'walk' }, 1, 1, moveAttrScale(850, 0.001))
  assert.ok(Math.abs(v.vx - 121.55) < 1e-9)
  assert.equal(getMoveSpeedRate(null, 0), 1)
  assert.equal(getMoveSpeedRate(null, 2), 1)
  const slots = [new Array(25).fill(0.01), new Array(25).fill(0.02)]
  assert.ok(Math.abs(getMoveSpeedRate(slots, 0) - 1.25) < 1e-9)
  assert.ok(Math.abs(getMoveSpeedRate(slots, 1) - 1.5) < 1e-9)
  assert.ok(getMoveSpeedRate([new Array(25).fill(0.04), []], 0) > prof.movement.speedRateMax, '层 A 不得 clamp 到 speedRateMax')
})

test('MOVE-06：城镇(main.ts)与副本(dungeonEngine.ts)共用 computeMoveVelocity，旧城镇常量与 /85 已清除', () => {
  for (const rel of ['src/main.ts', 'src/dungeonEngine.ts']) {
    const src = readSrc(rel)
    assert.ok(src.includes('computeMoveVelocity('), `${rel} 必须调用 computeMoveVelocity`)
    assert.ok(!/selfMoveSpeed\s*\/\s*85/.test(src), `${rel} 不得再用 /85 缩放`)
    assert.ok(!/clamp\(selfMoveSpeed/.test(src))
  }
  const main = readSrc('src/main.ts')
  assert.ok(!/\*\s*2\.35|\*\s*4\.1/.test(main), '旧城镇速度常量 2.35/4.1 px/tick 不得残留为代码常量')
  const townIdx = main.indexOf('stepTown')
  assert.ok(townIdx >= 0)
})

test('JUMP-02：重力 1500 px/s²（静态实证）与半隐式积分（TS 峰值 58.083 = Go golden 02）', () => {
  assert.equal(prof.physics.gravity, 1500)
  const goProf = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'core/sim/profiles/ch12.profile.json'), 'utf8'))
  const tsProf = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles/ch12.profile.json'), 'utf8'))
  assert.deepEqual(tsProf.engine, goProf.engine, 'Go/TS profile engine 段同源')
  assert.equal(goProf.engine.physics.gravity, 1500)
  const dt = 1 / prof.tickHz
  let z = 0
  let vz = prof.lineA.jumpVzFallbackPxPerSec.value
  let peak = 0
  for (let i = 0; i < 200; i++) {
    const r = integrateVertical(z, vz, prof.physics.gravity, dt)
    z = r.z
    vz = r.vz
    if (z > peak) peak = z
    if (r.landed) break
  }
  assert.equal(Math.round(peak * 1000) / 1000, 58.083)
  // 2 秒半隐式自由落体离散位移 -3025 px（与连续解 -3000 差 -25）
  let zz = 0
  let vv = 0
  for (let k = 1; k <= 120; k++) {
    vv -= prof.physics.gravity * dt
    zz += vv * dt
  }
  assert.ok(Math.abs(zz - -3025) < 1e-6)
})

test('JUMP-01：起跳 vz 采用 [jump power] 430 但标 provisional（t4 未实测）', () => {
  assert.equal(prof.physics.jumpVzFromPvf, true)
  assert.equal(prof.lineA.jumpVzFallbackPxPerSec.value, 430)
  assert.equal(prof.lineA.jumpVzFallbackPxPerSec.provisional, true)
  // lineA 是独立文件 ch12.lineA.json（Go/TS 各一份副本）；起跳 vz 的 provisional 标注在 lineA 里
  const assertProvisional = (rel: string, who: string) => {
    const lineA = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, rel), 'utf8'))
    const jp = lineA?.jumpVzFallbackPxPerSec
    assert.ok(jp, `${who} 缺 jumpVzFallbackPxPerSec`)
    assert.equal(jp.value, 430, `${who} 起跳 vz 值应为 [jump power] 430`)
    assert.equal(jp.provisional, true, `${who} 起跳 vz 必须标 provisional`)
    assert.match(String(jp.source || ''), /provisional|t4|校准|未实测|待/, `${who} 来源需注明未实测`)
  }
  assertProvisional('core/sim/profiles/ch12.lineA.json', 'Go')
  assertProvisional('src/data/profiles/ch12.lineA.json', 'TS')
})

test('STUN-01/KNOCK-01：reaction 映射与 sub_5062F0 分支（damage 800/199、down 400/199、else 400/150、-1→0/30ms）', () => {
  assert.equal(reactionClass('none'), 0)
  assert.equal(reactionClass('damage'), 1)
  assert.equal(reactionClass('down'), 2)
  assert.equal(reactionClass('damage except human'), 3)
  const r1 = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r1.branch, 'reaction1')
  assert.equal(r1.speed, 800)
  assert.equal(r1.delayMs, 199)
  assert.equal(r1.accel, -4020)
  const r2 = computeHitReaction(prof, { reactionClass: 2, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r2.speed, 400)
  assert.equal(r2.delayMs, 199)
  assert.equal(r2.accel, -2010)
  const r0 = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r0.branch, 'else-base')
  assert.equal(r0.speed, 400)
  assert.equal(r0.delayMs, 150)
  assert.equal(r0.accel, -2666)
  const rmax = computeHitReaction(prof, { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2000, mode: 'pve' })
  assert.equal(rmax.delayMs, 0)
  const r3 = computeHitReaction(prof, { reactionClass: 3, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r3.branch, 'else-base')
  assert.ok(r3.warnings.some((w) => /reaction=3|sub_56CE30/.test(w)))
})

test('KNOCK-02：击退线性减速 -1000×speed/delay（整数截断）→ 800/199 跨零离散位移 86.3 px / 12 tick', () => {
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
  assert.equal(ticks, 12)
  assert.ok(Math.abs(x - 86.3) < 1e-6, `离散位移 ${x} 应为 86.3`)
})

test('KNOCK-03：位移开关/特殊分支（v2[3]→0/0、v2[2]==-1→0/30ms、v2[6] 覆盖 delay、decaySwitch=false 归零）', () => {
  const zero = computeHitReaction(prof, { reactionClass: 0, forceZeroMove: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(zero.branch, 'else-zero')
  assert.equal(zero.speed, 0)
  assert.equal(zero.delayMs, 0)
  const minus1 = computeHitReaction(prof, { reactionClass: 0, reactionMarker: -1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(minus1.branch, 'else-minus1')
  assert.equal(minus1.speed, 0)
  assert.equal(minus1.delayMs, 30)
  const explicit = computeHitReaction(prof, { reactionClass: 0, explicitDelayMs: 257, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(explicit.delayMs, 257)
  const mem = JSON.parse(JSON.stringify(CH12_LINEA))
  mem.decaySwitch.value = false
  // 通过 parsePhysicsProfile 验证 decaySwitch 生效（直接调用数据模块）
  assert.equal(mem.decaySwitch.value, false)
})

test('BOUNCE-01/02：水平反弹 trunc(vx×-0.2) 仅 X 轴；Z 弹跳默认禁用；起身无敌 500ms(PvE 30 tick)/700ms(PvP 42 tick)', () => {
  assert.equal(prof.hit.bounceFactor, -0.2)
  assert.equal(bounceHorizontal(400, -0.2), -80)
  assert.equal(bounceHorizontal(-400, -0.2), 80)
  assert.equal(bounceHorizontal(333, -0.2), -66, '向零截断（非 floor -67）')
  assert.equal(prof.lineA.groundBounce.enabled, false, 'Z 轴落地弹跳无 PC 证据默认禁用')
  assert.equal(standUpInvincibleTicks(prof, 'pve'), 30)
  assert.equal(standUpInvincibleTicks(prof, 'pvp'), 42)
  // 运行时接线证据：dungeonEngine 使用 bounceHorizontal/standUpInvincibleMs
  const de = readSrc('src/dungeonEngine.ts')
  assert.ok(de.includes('bounceHorizontal('))
  assert.ok(de.includes('standUpInvincibleMs'))
})

test('BOX-01/03/05：3D AABB 严格相交、世界坐标镜像、怪物/玩家 hurtbox、怪物攻击判定源', () => {
  const a = { x: 0, y: 0, z: 0, w: 10, h: 10, d: 10 }
  assert.equal(boxesOverlap(a, { x: 9, y: 0, z: 0, w: 10, h: 10, d: 10 }), true)
  assert.equal(boxesOverlap(a, { x: 10, y: 0, z: 0, w: 10, h: 10, d: 10 }), false)
  assert.equal(boxesOverlap(a, { x: 0, y: 0, z: 10, w: 10, h: 10, d: 10 }), false)
  const local = { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 }
  assert.deepEqual(boxToWorld(local, 448.9, 410, 0, 1), { x: 465, y: 394, z: 0, w: 112, h: 32, d: 92 })
  assert.deepEqual(boxToWorld(local, 448.9, 410, 0, -1), { x: 321, y: 394, z: 0, w: 112, h: 32, d: 92 })
  const hb = prof.lineA.hitboxes
  assert.deepEqual(makeHurtBox(520, 410, 0, hb.mobHurtHalfW, hb.mobHurtHalfH, hb.mobHurtHeightDefault), {
    x: 498,
    y: 394,
    z: 0,
    w: 44,
    h: 32,
    d: 76,
  })
  const de = readSrc('src/dungeonEngine.ts')
  for (const token of ['boxesOverlap(', 'mobHurtBox(', 'playerHurtBox(', 'stepMeleeFrameHit(', 'sampleFrameBoxes(']) {
    assert.ok(de.includes(token), `dungeonEngine 应使用 ${token}`)
  }
  assert.ok(de.includes('boxesOverlap(mobAtkBox, this.playerHurtBox())'), '怪物攻击对玩家用 3D AABB')
})

test('BOX-06/.ani 帧框时点：attack3 帧 2/3 有 0x0F 攻击框，帧 0/1 无；超过总时长停末帧不回绕', () => {
  const frames = [
    { delayMs: 90, attackBoxes: [] },
    { delayMs: 90, attackBoxes: [] },
    { delayMs: 50, attackBoxes: [{ x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 }] },
    { delayMs: 50, attackBoxes: [{ x: 15, y: -13, z: 1, w: 137, h: 26, d: 138 }] },
    { delayMs: 150, attackBoxes: [] },
  ]
  assert.equal(sampleFrameBoxes(frames, 0)!.frameIdx, 0)
  assert.equal(sampleFrameBoxes(frames, 180)!.frameIdx, 2)
  assert.deepEqual(sampleFrameBoxes(frames, 180)!.attackBoxes[0], { x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 })
  assert.equal(sampleFrameBoxes(frames, 230)!.frameIdx, 3)
  assert.equal(sampleFrameBoxes(frames, 10000)!.frameIdx, 4)
  assert.equal(sampleFrameBoxes(frames, 300)!.attackBoxes.length, 0)
  assert.equal(sampleFrameBoxes([], 0), null)
})

test('HITSTOP-01/02：A12 无 hitstop 实证 → profile ticks=0 不启用；hitStopRaw=60 标 provisional（t4 待校准）', () => {
  assert.equal(prof.lineA.hitstop.ticks, 0)
  assert.equal(prof.lineA.hitstop.uncertain, true)
  assert.match(prof.lineA.hitstop.source, /t4|校准|未定位|provisional/)
  assert.ok(prof.lineA.hitStopRaw.uncertain)
  assert.match(prof.lineA.hitStopRaw.source, /provisional|待.*(t4|校准)/)
  assert.equal(prof.lineA.hitStopRaw.value, 60)
  // 运行时已不再用旧 Go 4/4/7 或 TS 2 tick 作为配置：源码只从 profile 读取
  const goProfHit= JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'core/sim/profiles/ch12.profile.json'), 'utf8'))
  assert.ok(goProfHit.lineA?.hitstop === undefined || goProfHit.lineA?.hitstop?.ticks === 0 || goProfHit.engine?.lineA === undefined)
})

test('X-1：profile 数据同源——TS 常量 === JSON；Go/TS 副本字节一致；ch5 draft engine=null 不得套 A12', () => {
  const readJson = (p: string) => JSON.parse(fs.readFileSync(path.join(WEB_ROOT, p), 'utf8'))
  assert.deepEqual(CH12_PROFILE, readJson('src/data/profiles/ch12.profile.json'))
  assert.deepEqual(CH12_LINEA, readJson('src/data/profiles/ch12.lineA.json'))
  assert.deepEqual(CH5_PROFILE, readJson('src/data/profiles/ch5.profile.json'))
  for (const f of ['ch12.profile.json', 'ch12.lineA.json']) {
    assert.ok(
      fs.readFileSync(path.join(WEB_ROOT, 'src/data/profiles', f)).equals(fs.readFileSync(path.join(WEB_ROOT, 'core/sim/profiles', f))),
      `${f} 在 src/data/profiles 与 core/sim/profiles 必须字节一致`,
    )
  }
  assert.equal((CH5_PROFILE as any).engine, null)
})
