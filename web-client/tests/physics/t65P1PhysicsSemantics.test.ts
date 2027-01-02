// t65 P1 语义批（物理/时序数据层）：
//  - B-02/B-03：physicsProfile 对 ch12.lineA provisional/uncertain 项逐项输出可见 warnings（去重、含 uncertain 标记、登记键），
//               数值/语义不改；computeHitReaction hitStopRaw 变值 → delay/accel 变化；downTicks/liftUpVz 变值 → 行为变化；
//  - B-09：近战 Y 容差 42 移入回退表 ext:player.melee.verticalTolerancePx / profile.combat.meleeAttack.verticalTolerancePx；
//          meleeAttackYHalfDepth 可配 tolerance（默认 42）+ warnings 输出；|dy|=42/43 边界、不同 targetHalfH、profile 覆盖；
//  - B-10：lineA.hitboxes.playerAttack1/2Fallback 与帧窗 2..5（旧 Go sim.go）provisional 告警 + 帧窗边界；
//  - A-12：resolvePlayerHurtFeedback 明确输出 hitStopRaw 的 provisional/uncertain；hitStopRaw 变体 → delay/accel 变化 + warning。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/t65P1PhysicsSemantics.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PHYSICS_PROFILE,
  parsePhysicsProfile,
  computeHitReaction,
  boxesOverlap,
  boxToWorld,
  makeHurtBox,
  stepMonsterHurtTick,
  liftUpVz,
  collectLineAProvisionalItems,
  collectLineAProvisionalWarnings,
  isPlayerAttackFallbackFrame,
} from '../../src/data/physicsProfile'
import {
  resolveMeleeYTolerance,
  meleeAttackYHalfDepth,
  resolvePlayerHurtFeedback,
  skillCastingBaseMs,
  resolveSkillActionTiming,
  PLAYER_MELEE_VERTICAL_TOLERANCE_PX,
} from '../../src/data/battleTiming.ts'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData'

const prof = DEFAULT_PHYSICS_PROFILE
const cloneLineA = (): any => JSON.parse(JSON.stringify(CH12_LINEA))

/* ============================== B-02 / B-03 逐项清单 ============================== */

test('t65/B-02/B-03 collectLineAProvisionalItems：逐项清单含 uncertain 标记/source/登记键，去重；parsePhysicsProfile warnings 含同一批', () => {
  const items = collectLineAProvisionalItems(prof)
  assert.ok(items.length >= 20, `应覆盖 ch12.lineA 主要 provisional 项（实际 ${items.length}）`)
  const byName = new Map(items.map((i) => [i.name, i]))
  // 关键项（t57 B-02/B-03 点名）
  const mustHave: Array<[string, string]> = [
    ['hitStopRaw', '60'],
    ['hitstop.ticks', '0'],
    ['liftUpVz.scale', '1'],
    ['downTicks', '42'],
    ['fallbacks.hitRecoveryMs', '500'],
    ['fallbacks.hitstunAfterHitMs', '320'],
    ['invuln', '2000/1500/1300/650'],
    ['droppedItemGravityPxPerSecSq', '1980'],
    ['projectileGravityPxPerSecSq', '900/1512'],
    ['backstep', '4.4/4.2'],
    ['jumpVzFallbackPxPerSec', '430'],
    ['decaySwitch', 'true'],
    ['downFriction', '0.82'],
    ['hitGroundedFriction', '0.92'],
    ['hitboxes.playerAttack1Fallback', 'x=16,y=-16,z=0,w=112,h=32,d=92'],
    ['hitboxes.playerAttack2Fallback', 'x=16,y=-16,z=0,w=112,h=32,d=92'],
    ['hitboxes.playerAttackFrameWindow', '[2..5]'],
  ]
  for (const [name, value] of mustHave) {
    const it = byName.get(name)
    assert.ok(it, `清单应含 ${name}`)
    assert.equal(it!.value, value, `${name} 当前值`)
    assert.ok(it!.key.startsWith('ext:'), `${name} 应带登记键（ext:）`)
    assert.ok(it!.source.length > 0, `${name} 应有 source`)
    assert.ok(it!.warning.includes(name) && (it!.warning.includes('provisional') || it!.warning.includes('uncertain')), `${name} warning 应含名字与 provisional/uncertain 标记`)
  }
  // uncertain 标记：hitStopRaw / hitstop 为 uncertain
  assert.equal(byName.get('hitStopRaw')!.uncertain, true)
  assert.equal(byName.get('hitstop.ticks')!.uncertain, true)
  assert.ok(byName.get('hitStopRaw')!.warning.includes('uncertain'))
  // decodeSwitch（语义未确认）不强制 uncertain 字段，但 warning 文案含来源里「未确认」
  assert.ok(byName.get('decaySwitch')!.warning.includes('未确认'))
  // 去重：warning 文案两两不同
  assert.equal(new Set(items.map((i) => i.warning)).size, items.length)
  // parsePhysicsProfile：逐项已并入 warnings（去重）并挂 profile.lineAProvisional
  const res = parsePhysicsProfile(CH12_PROFILE, CH12_LINEA)
  assert.ok(res.profile)
  const w = res.profile!.warnings
  assert.equal(new Set(w).size, w.length, 'warnings 不应有重复文案')
  assert.equal(res.profile!.lineAProvisional?.length, items.length)
  assert.ok(w.some((x) => x.includes('[lineA:hitStopRaw]') && x.includes('uncertain') && x.includes('ext:physics.lineA.hitStopRaw')))
  assert.ok(w.some((x) => x.includes('[lineA:downTicks]') && x.includes('provisional') && x.includes('42')))
  assert.deepEqual(collectLineAProvisionalWarnings(prof), items.map((i) => i.warning))
})

test('t65/B-02 hitStopRaw 变值 → computeHitReaction delay/accel 变化 + 清单 warning 显示新值（uncertain 语义不变）', () => {
  // ch12 默认 hitStopRaw=60 → s=0.6：reactionClass 1 → delay=trunc(0.6*333)=199；accel=trunc(-1000*knockbackHeavy/199)
  const r60 = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r60.delayMs, 199)
  const la2 = cloneLineA()
  la2.hitStopRaw.value = 100
  const p2 = parsePhysicsProfile(CH12_PROFILE, la2).profile!
  const r100 = computeHitReaction(p2, { reactionClass: 1, hitStopRaw: 100, hitRecovery: 250, mode: 'pve' })
  assert.equal(r100.delayMs, 333, 'hitStopRaw=100 → s=1.0 → trunc(333)=333')
  assert.notEqual(r100.accel, r60.accel, 'delay 变 → accel=-1000*speed/delay 也变')
  assert.equal(r100.accel, Math.trunc((p2.hit.knockbackDecelPerMs * p2.hit.knockbackHeavy) / 333) * -1)
  // 清单/warnings 反映改后的值；hitStopRaw 仍 uncertain
  const hitItem2 = collectLineAProvisionalItems(p2).find((i) => i.name === 'hitStopRaw')!
  assert.equal(hitItem2.value, '100')
  assert.equal(hitItem2.uncertain, true)
  assert.ok(hitItem2.warning.includes('100') && hitItem2.warning.includes('uncertain'))
  assert.ok(p2.warnings.some((x) => x.includes('[lineA:hitStopRaw]') && x.includes('当前值 100')))
  // 默认 profile 的清单仍有 hitStopRaw=60（uncertain=true）
  const hitItem60 = collectLineAProvisionalItems(prof).find((i) => i.name === 'hitStopRaw')!
  assert.equal(hitItem60.value, '60')
  assert.equal(hitItem60.uncertain, true)
})

test('t65/B-02 downTicks / liftUpVz 变值 → 行为时长/浮空初速变化 + 清单 warning 显示新值', () => {
  // downTicks：倒地贴地后 downTicks 递减，<=0 醒；改 42 → 5 使醒来提前
  const downState = (p: any) => ({ state: 'down' as const, x: 0, z: 0, vx: 1, vz: 0, accel: 0, grounded: true, hitstunTicks: 0, downTicks: p.lineA.downTicks.value })
  const ticksToWake = (p: any): number => {
    let s: any = downState(p)
    for (let i = 1; i <= 200; i++) {
      const r = stepMonsterHurtTick(p, s)
      s = r
      if (r.wokeUp) return i
    }
    return -1
  }
  assert.equal(ticksToWake(prof), 42, 'ch12 downTicks=42 → 42 tick 后醒')
  const la2 = cloneLineA()
  la2.downTicks.value = 5
  const p2 = parsePhysicsProfile(CH12_PROFILE, la2).profile!
  assert.equal(ticksToWake(p2), 5, '改 downTicks=5 → 5 tick 醒（行为随 profile 变）')
  const dtItem = collectLineAProvisionalItems(p2).find((i) => i.name === 'downTicks')!
  assert.equal(dtItem.value, '5')
  assert.ok(dtItem.warning.includes('5') && dtItem.warning.includes('provisional'))
  assert.ok(p2.warnings.some((x) => x.includes('[lineA:downTicks]') && x.includes('当前值 5')))
  // liftUpVz.scale：vz = liftUp × scale
  assert.equal(liftUpVz(prof, 300), 300)
  const la3 = cloneLineA()
  la3.liftUpVz.scale = 1.5
  const p3 = parsePhysicsProfile(CH12_PROFILE, la3).profile!
  assert.equal(liftUpVz(p3, 300), 450, 'scale=1.5 → [lift up]300 × 1.5 = 450')
  const liftItem = collectLineAProvisionalItems(p3).find((i) => i.name === 'liftUpVz.scale')!
  assert.equal(liftItem.value, '1.5')
  assert.ok(liftItem.warning.includes('1.5'))
})

test('t65/B-03 invuln / 重力 / 后跳 / 摩擦 / decaySwitch 变值 → profile 字段与清单 warning 反映；decaySwitch=false 行为（既有）', () => {
  const la2 = cloneLineA()
  la2.invuln.onCharacterLiveMs = 2500
  la2.droppedItemGravityPxPerSecSq.value = 2400
  la2.projectileGravityPxPerSecSq.stinger = 1200
  la2.backstep.recoilVxPerTick = 5
  la2.jumpVzFallbackPxPerSec.value = 460
  la2.downFriction = 0.7
  la2.hitGroundedFriction = 0.8
  la2.decaySwitch.value = false
  const p2 = parsePhysicsProfile(CH12_PROFILE, la2).profile!
  assert.equal(p2.lineA.invuln.onCharacterLiveMs, 2500)
  assert.equal(p2.lineA.droppedItemGravityPxPerSecSq.value, 2400)
  assert.equal(p2.lineA.projectileGravityPxPerSecSq.stinger, 1200)
  assert.equal(p2.lineA.backstep.recoilVxPerTick, 5)
  assert.equal(p2.lineA.jumpVzFallbackPxPerSec.value, 460)
  assert.equal(p2.lineA.downFriction, 0.7)
  assert.equal(p2.lineA.hitGroundedFriction, 0.8)
  const items = collectLineAProvisionalItems(p2)
  const byName = new Map(items.map((i) => [i.name, i]))
  assert.equal(byName.get('invuln')!.value, '2500/1500/1300/650')
  assert.equal(byName.get('droppedItemGravityPxPerSecSq')!.value, '2400')
  assert.equal(byName.get('projectileGravityPxPerSecSq')!.value, '1200/1512')
  assert.equal(byName.get('backstep')!.value, '5/4.2')
  assert.equal(byName.get('jumpVzFallbackPxPerSec')!.value, '460')
  assert.equal(byName.get('downFriction')!.value, '0.7')
  assert.equal(byName.get('hitGroundedFriction')!.value, '0.8')
  assert.equal(byName.get('decaySwitch')!.value, 'false')
  assert.ok(byName.get('droppedItemGravityPxPerSecSq')!.warning.includes('2400'))
  assert.ok(byName.get('invuln')!.warning.includes('2500'))
  // decaySwitch=false → 既有行为：speed/accel 归零（delay 仍由公式返回），且清单值显示 false
  const r = computeHitReaction(p2, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(r.decayEnabled, false)
  assert.equal(r.speed, 0)
  assert.equal(r.accel, 0)
  assert.equal(r.delayMs, 199)
  // 未改默认时 decaySwitch=true 仍生效
  const rDef = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(rDef.decayEnabled, true)
  assert.notEqual(rDef.accel, 0)
})

/* ============================== B-09 近战 Y 容差 ============================== */

test('t65/B-09 resolveMeleeYTolerance / meleeAttackYHalfDepth：默认回退 42 + 告警 + 登记；显式 tolerance 不告警', () => {
  assert.equal(PLAYER_MELEE_VERTICAL_TOLERANCE_PX, 42, '旧常量保留（向后兼容）')
  const w: string[] = []
  const f: string[] = []
  const res = resolveMeleeYTolerance({ warnings: w, fallbackUsed: f })
  assert.equal(res.tolerancePx, 42)
  assert.equal(res.source, 'fallback')
  assert.ok(w.some((x) => x.includes('ext:player.melee.verticalTolerancePx') && x.includes('42')))
  assert.ok(w.some((x) => x.includes('t65/B-09')))
  assert.ok(f.includes('ext:player.melee.verticalTolerancePx'))
  // 显式 tolerance：不告警不登记
  const wE: string[] = []
  const fE: string[] = []
  const ex = resolveMeleeYTolerance({ tolerance: 30, warnings: wE, fallbackUsed: fE })
  assert.equal(ex.tolerancePx, 30)
  assert.equal(ex.source, 'explicit')
  assert.deepEqual(wE, [])
  assert.deepEqual(fE, [])
  // 旧签名兼容：仅 input → 返回 number
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }), 39, '42+2-5=39（既有期望不变）')
  const w2: string[] = []
  const f2: string[] = []
  const yh = meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }, { warnings: w2, fallbackUsed: f2 })
  assert.equal(yh, 39)
  assert.ok(w2.some((x) => x.includes('ext:player.melee.verticalTolerancePx')))
  assert.ok(f2.includes('ext:player.melee.verticalTolerancePx'))
})

test('t65/B-09 边界：|dy|=42（保证内）命中、43（+2 取整余量边界）命中、44 起不命中；tolerance 阈值本身 42/43 分界', () => {
  // 容差语义：|dy| ≤ 42 视为容差内（42 接受、43 超出）
  const tol = resolveMeleeYTolerance().tolerancePx
  assert.equal(Math.abs(42) <= tol, true)
  assert.equal(Math.abs(43) <= tol, false)
  // 几何：halfDepth = max(16, 42+2-5)=39，目标 hurtbox halfH=5 → |dy| < 39+5=44 相交（+2 兜 round → 保证 42 内必相交，43 仍可能命中）
  const yHalf = meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 })
  assert.equal(yHalf, 39)
  const hurt = makeHurtBox(0, 0, 0, 22, 5, 76)
  const yHit = (dy: number): boolean => {
    const mobBox = makeHurtBox(0, dy, 0, 22, 5, 76)
    const atkBox = { x: -50, y: -yHalf, z: 0, w: 100, h: yHalf * 2, d: 76 }
    return boxesOverlap(atkBox, mobBox)
  }
  assert.equal(yHit(42), true, '|dy|=42 必命中（容差内）')
  assert.equal(yHit(43), true, '|dy|=43 命中（+2 取整余量的边界，t52 既有说明）')
  assert.equal(yHit(44), false, '|dy|=44 起不命中')
  assert.equal(yHit(-42), true, '对称：负方向同样')
  // 不同 targetHalfH：targetHalfH 越大 needed 越小；boxHalfH 兜底
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }), 39)
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 10 }), 34, '42+2-10=34')
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 20 }), 24, '42+2-20=24')
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 50 }), 16, '取 max(boxHalfH=16, -6, 1)')
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 0, targetHalfH: 50 }), 1, '下限 1')
})

test('t65/B-09 profile 覆盖：verified verticalTolerancePx 生效且无告警/登记；provisional 告警采用；yHalf 随覆盖变化', () => {
  const pv: any = structuredClone(CH12_PROFILE)
  pv.combat.meleeAttack = { verticalTolerancePx: { status: 'verified', value: 30, source: 'unit-test' } }
  const w: string[] = []
  const f: string[] = []
  const r = resolveMeleeYTolerance({ profile: pv, warnings: w, fallbackUsed: f })
  assert.equal(r.tolerancePx, 30)
  assert.equal(r.source, 'profile-verified')
  assert.deepEqual(w, [])
  assert.deepEqual(f, [])
  assert.equal(meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }, { profile: pv }), 27, '30+2-5=27')
  // provisional 值 → 告警并采用
  const pp: any = structuredClone(CH12_PROFILE)
  pp.combat.meleeAttack = { verticalTolerancePx: { status: 'provisional', value: 36, source: 'unit-test' } }
  const w2: string[] = []
  const f2: string[] = []
  const r2 = resolveMeleeYTolerance({ profile: pp, warnings: w2, fallbackUsed: f2 })
  assert.equal(r2.tolerancePx, 36)
  assert.equal(r2.source, 'profile-provisional')
  assert.ok(w2.some((x) => x.includes('ext:player.melee.verticalTolerancePx') && x.includes('provisional')))
  assert.ok(f2.includes('ext:player.melee.verticalTolerancePx'))
  // 显式 tolerance 优先于 profile
  assert.equal(resolveMeleeYTolerance({ tolerance: 50, profile: pv }).tolerancePx, 50)
})

/* ============================== B-10 fallback 框 / 帧窗 ============================== */

test('t65/B-10 lineA hitboxes：playerAttack1/2Fallback 框值与帧窗 [2..5] + provisional 告警；帧窗边界与可配', () => {
  const hb = prof.lineA.hitboxes
  assert.deepEqual(hb.playerAttack1Fallback, { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 })
  assert.deepEqual(hb.playerAttack2Fallback, { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 })
  assert.deepEqual(hb.playerAttackFrameWindow, [2, 5], '默认帧窗 2..5（旧 Go sim.go）')
  // 清单/警告
  const items = collectLineAProvisionalItems(prof)
  const byName = new Map(items.map((i) => [i.name, i]))
  const f1 = byName.get('hitboxes.playerAttack1Fallback')!
  const f2 = byName.get('hitboxes.playerAttack2Fallback')!
  const fw = byName.get('hitboxes.playerAttackFrameWindow')!
  assert.equal(f1.value, 'x=16,y=-16,z=0,w=112,h=32,d=92')
  assert.equal(f2.value, 'x=16,y=-16,z=0,w=112,h=32,d=92')
  assert.equal(fw.value, '[2..5]')
  assert.ok(f1.warning.includes('ext:lineA.playerAttack1Fallback') && f1.warning.includes('provisional'))
  assert.ok(f2.warning.includes('ext:lineA.playerAttack2Fallback'))
  assert.ok(fw.warning.includes('ext:lineA.playerAttackFallbackFrameWindow') && fw.warning.includes('2..5'))
  assert.ok(prof.warnings.some((x) => x.includes('[lineA:hitboxes.playerAttackFrameWindow]') && x.includes('provisional')))
  // 帧窗边界：2..5 闭区间
  assert.equal(isPlayerAttackFallbackFrame(1), false)
  assert.equal(isPlayerAttackFallbackFrame(2), true)
  assert.equal(isPlayerAttackFallbackFrame(5), true)
  assert.equal(isPlayerAttackFallbackFrame(6), false)
  assert.equal(isPlayerAttackFallbackFrame(2.9), true, 'floor → 2')
  assert.equal(isPlayerAttackFallbackFrame(Number.NaN), false)
  // 自定义帧窗（可配）
  assert.equal(isPlayerAttackFallbackFrame(3, [1, 3]), true)
  assert.equal(isPlayerAttackFallbackFrame(4, [1, 3]), false)
  const la2 = cloneLineA()
  la2.hitboxes.playerAttackFrameWindow = [0, 1]
  const p2 = parsePhysicsProfile(CH12_PROFILE, la2).profile!
  assert.deepEqual(p2.lineA.hitboxes.playerAttackFrameWindow, [0, 1])
  assert.equal(isPlayerAttackFallbackFrame(1, p2.lineA.hitboxes.playerAttackFrameWindow!), true)
  assert.equal(isPlayerAttackFallbackFrame(2, p2.lineA.hitboxes.playerAttackFrameWindow!), false)
  assert.ok(p2.warnings.some((x) => x.includes('hitboxes.playerAttackFrameWindow') && x.includes('[0..1]')))
  // fallback 框可被消费为 3D 盒（既有工具）
  const w1 = boxToWorld(hb.playerAttack1Fallback, 521.4, 410, 0, 1)
  assert.deepEqual(w1, { x: 537, y: 394, z: 0, w: 112, h: 32, d: 92 })
})

/* ============================== A-12 玩家受击反馈 ============================== */

test('t65/A-12 resolvePlayerHurtFeedback：明确输出 hitStopRaw provisional/uncertain；hitStopRaw 变体 → delay/accel 变化 + warning', () => {
  // hitStopRaw=60 → reactionClass 1 delay=trunc(0.6*333)=199；玩家反馈 accel=trunc(1000*400/199)=2010
  const hit60 = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  assert.equal(hit60.delayMs, 199)
  const fb60 = resolvePlayerHurtFeedback(
    { damage: 30, hitstunMs: hit60.delayMs, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: true },
    { knockbackDecelPerMs: 1000 },
  )
  assert.equal(fb60.hitstunMs, 199)
  assert.equal(fb60.knockbackAccel, 2010)
  assert.ok(fb60.warnings.some((w) => w.includes('t65/A-12') && w.includes('hitStopRaw=60') && w.includes('uncertain')))
  assert.ok(fb60.warnings.some((w) => w.includes('provisional') && w.includes('199') && w.includes('2010')))
  // hitStopRaw=100 → delay=333；accel=trunc(1000*400/333)=1201
  const hit100 = computeHitReaction(prof, { reactionClass: 1, hitStopRaw: 100, hitRecovery: 250, mode: 'pve' })
  assert.equal(hit100.delayMs, 333)
  const fb100 = resolvePlayerHurtFeedback(
    { damage: 30, hitstunMs: hit100.delayMs, knockbackPxPerSec: 400, hitStopRaw: 100, hitStopRawUncertain: true },
    { knockbackDecelPerMs: 1000 },
  )
  assert.equal(fb100.hitstunMs, 333)
  assert.equal(fb100.knockbackAccel, 1201)
  assert.notEqual(fb100.knockbackAccel, fb60.knockbackAccel)
  assert.ok(fb100.warnings.some((w) => w.includes('t65/A-12') && w.includes('hitStopRaw=100')))
  // 未提供 hitStopRaw：仍明确提示未提供 + provisional/uncertain
  const noRaw = resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 100, knockbackPxPerSec: 0 }, { knockbackDecelPerMs: 1000 })
  assert.ok(noRaw.warnings.some((w) => w.includes('t65/A-12') && w.includes('未提供') && w.includes('uncertain')))
  assert.equal(noRaw.knockbackAccel, 0)
  // hitStopRawUncertain=false → 文案标记已校准（不再写 uncertain）
  const cal = resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 199, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: false })
  assert.ok(cal.warnings.some((w) => w.includes('t65/A-12') && w.includes('已校准')))
})

/* ============================== A-09 battleTiming 读条序列 ============================== */

test('t65/A-09 skillCastingBaseMs：2 值 × maxLevel=5 插值 + provisional 告警；maxLevel 缺失回退第 1 值 + 告警；resolveSkillActionTiming 透传', () => {
  const w: string[] = []
  const f: string[] = []
  assert.equal(skillCastingBaseMs([600, 1000], 1, 5, w, f), 600)
  assert.equal(skillCastingBaseMs([600, 1000], 5, 5, w, f), 1000)
  assert.equal(skillCastingBaseMs([600, 1000], 3, 5, w, f), 800)
  assert.ok(w.some((x) => x.includes('t65/A-09') && x.includes('twoValueInterpolation')))
  assert.ok(f.includes('ext:combat.skillSeries.twoValueInterpolation'))
  // maxLevel 缺失：回退第 1 值 600（旧：默认 maxLevel=2 → t=(3-1)/(2-1)=1 → 1000）
  const w2: string[] = []
  const f2: string[] = []
  assert.equal(skillCastingBaseMs([600, 1000], 3, undefined, w2, f2), 600)
  assert.ok(w2.some((x) => x.includes('t65/A-09') && x.includes('maxLevelMissing')))
  assert.ok(f2.includes('ext:combat.skillSeries.maxLevelMissing'))
  // 单值不告警
  const w3: string[] = []
  const f3: string[] = []
  assert.equal(skillCastingBaseMs([600], 1, 20, w3, f3), 600)
  assert.deepEqual(w3, [])
  assert.deepEqual(f3, [])
  // resolveSkillActionTiming 透传：2 值 maxLevel=5 level=3 → 800ms ÷ cast 0.8 = 1000ms，warnings 含 A-09
  const at = resolveSkillActionTiming({ castingTimeMs: [600, 1000], level: 3, maxLevel: 5, attackSpeed: 1000, castSpeed: 800 })
  assert.equal(at.castSource, 'skl')
  assert.equal(at.castMs, 1000)
  assert.ok(at.warnings.some((x) => x.includes('t65/A-09') && x.includes('twoValueInterpolation')))
  // maxLevel 缺失：cast 基 600 ÷ 0.8 = 750ms
  const atMissing = resolveSkillActionTiming({ castingTimeMs: [600, 1000], level: 3, attackSpeed: 1000, castSpeed: 800 })
  assert.equal(atMissing.castMs, 750)
  assert.ok(atMissing.warnings.some((x) => x.includes('t65/A-09') && x.includes('maxLevelMissing')))
})
