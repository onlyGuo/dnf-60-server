// t100（用户 03:43 实测「城镇双击方向键 PC 不加速」；t93 §5.1 方案 A）回归测试：
//  城镇 stepTown 不消费 INPUT.DASH（TOWN_DASH_ENABLED=false）→ 按住右 / 双击右 / Shift+右 60 tick 均按 walk 表（143/119/114/95），
//  1:37 上报 speed=round(hypot(walk vx,vy))（attr=1000 直线 143 / 斜向 152；attr=850 直线 122 / 斜向 129）；
//  副本 dungeonEngine 的 dash 路径与 input.ts 的双击/Shift→INPUT.DASH 保持不动（t97 再实测真实键位/窗口）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t100-town-movement.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  TOWN_DASH_ENABLED,
  resolveTownDashing,
  computeMoveVelocity,
  getMoveSpeedRate,
  moveAttrScale,
} from '../../src/data/physicsProfile.ts'

const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_INPUT = fs.readFileSync(fileURLToPath(new URL('../../src/input.ts', import.meta.url)), 'utf8')
const prof = DEFAULT_PHYSICS_PROFILE
const DT_MS = 1000 / 60

/** 复刻 main.ts stepTown 的移动分支（同一顺序/同一函数）：isDashing=resolveTownDashing → computeMoveVelocity(mode) → 积分 60 tick。 */
function simulateTown(opts: { attr: number; dx: number; dy: number; dashHeld: boolean; ticks?: number }) {
  const ticks = opts.ticks ?? 60
  const isMoving = opts.dx !== 0 || opts.dy !== 0
  let x = 0
  let y = 0
  let dashingEver = false
  let speed = 0
  for (let i = 0; i < ticks; i++) {
    const isDashing = resolveTownDashing({ isMoving, dashHeld: opts.dashHeld })
    dashingEver = dashingEver || isDashing
    const attrScale = moveAttrScale(opts.attr, prof.movement.speedRateScale)
    const rate0 = getMoveSpeedRate(null, 0)
    const rate1 = getMoveSpeedRate(null, 1)
    const vel = computeMoveVelocity(prof, { dx: opts.dx, dy: opts.dy, mode: isDashing ? 'dash' : 'walk' }, rate0, rate1, attrScale)
    x += vel.vx * (DT_MS / 1000)
    y += vel.vy * (DT_MS / 1000)
    speed = Math.round(Math.hypot(vel.vx, vel.vy))
  }
  return { x, y, dashingEver, speed }
}
const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps

test('T100-MODE：TOWN_DASH_ENABLED=false、resolveTownDashing 默认恒 false（按住/双击/Shift 城镇均 walk）；显式 townDashEnabled=true 才 opt-in dash', () => {
  assert.equal(TOWN_DASH_ENABLED, false, 't100：城镇不消费 DASH（默认常量 false）')
  assert.equal(resolveTownDashing({ isMoving: true, dashHeld: false }), false, '按住方向键（无 DASH）→ walk')
  assert.equal(resolveTownDashing({ isMoving: true, dashHeld: true }), false, 'DASH 按下/双击（双击 16 帧窗/Shift）→ 城镇仍不 dash')
  assert.equal(resolveTownDashing({ isMoving: false, dashHeld: true }), false, '未移动 → 不 dash')
  assert.equal(resolveTownDashing({ isMoving: true, dashHeld: true, townDashEnabled: true }), true, '显式 opt-in（调试/后续实证）可恢复 dash')
  assert.equal(resolveTownDashing({ isMoving: true, dashHeld: true, townDashEnabled: false }), false, '显式 false 覆盖')
  // walk/dash 表未被改动（t93 §5.3 不要改表）
  assert.deepEqual({ ...prof.movement.walk }, { x: 143, xSlant: 119, y: 114, ySlant: 95 }, 'walk 表 143/119/114/95 不变')
  assert.deepEqual({ ...prof.movement.dash }, { x: 286, xSlant: 238, y: 136, ySlant: 114 }, 'dash 表 286/238/136/114 不变')
})

test('T100-WALK：城镇按住右 60 tick 位移 = walk 表（attr=1000 → 143px；attr=850 → 121.55px、1:37 speed 122）', () => {
  const a1000 = simulateTown({ attr: 1000, dx: 1, dy: 0, dashHeld: false })
  assert.ok(near(a1000.x, 143), `attr=1000 按住右 60 tick 位移 143px（实际 ${a1000.x}）`)
  assert.equal(a1000.y, 0)
  assert.equal(a1000.dashingEver, false)
  assert.equal(a1000.speed, 143, '1:37 speed=round(143)=143')
  const a850 = simulateTown({ attr: 850, dx: 1, dy: 0, dashHeld: false })
  assert.ok(near(a850.x, 143 * 0.85), `attr=850 位移 121.55px（实际 ${a850.x}）`)
  assert.equal(a850.speed, 122, '1:37 speed=round(121.55)=122（旧 dash 243）')
})

test('T100-DOUBLETAP/SHIFT：城镇双击右 / Shift+右（dashHeld=true）60 tick 仍 = walk（143px，不是 dash 286）；attr=850 → 121.55/122', () => {
  for (const [label, attr, expectX, expectSpeed] of [
    ['attr=1000', 1000, 143, 143],
    ['attr=850', 850, 143 * 0.85, 122],
  ] as Array<[string, number, number, number]>) {
    const v = simulateTown({ attr, dx: 1, dy: 0, dashHeld: true })
    assert.ok(near(v.x, expectX), `${label}：双击/Shift 下城镇 60 tick 仍 walk 位移 ${expectX}（实际 ${v.x}；dash 应为 ${286 * attr / 1000}）`)
    assert.equal(v.dashingEver, false, `${label}：isDashing 恒 false`)
    assert.equal(v.speed, expectSpeed, `${label}：1:37 报 walk speed ${expectSpeed}`)
    assert.ok(!near(v.x, 286 * (attr / 1000)), `${label}：不得出现 old dash 位移 ${286 * attr / 1000}`)
  }
})

test('T100-DIAGONAL：城镇斜向（dx=1,dy=1）60 tick = walk xSlant/ySlant 119/95（attr=1000）；attr=850 → 101.15/80.75、speed 129；dash 斜向仍 238/114（副本表不变）', () => {
  const d1000 = simulateTown({ attr: 1000, dx: 1, dy: 1, dashHeld: true })
  assert.ok(near(d1000.x, 119), `斜向 X 119px（实际 ${d1000.x}）`)
  assert.ok(near(d1000.y, 95), `斜向 Y 95px（实际 ${d1000.y}）`)
  assert.equal(d1000.dashingEver, false)
  assert.equal(d1000.speed, 152, '斜向 walk speed=round(hypot(119,95))=152（旧 dash 264）')
  const d850 = simulateTown({ attr: 850, dx: 1, dy: 1, dashHeld: false })
  assert.ok(near(d850.x, 119 * 0.85), `attr=850 斜向 X 101.15（实际 ${d850.x}）`)
  assert.ok(near(d850.y, 95 * 0.85), `attr=850 斜向 Y 80.75（实际 ${d850.y}）`)
  assert.equal(d850.speed, 129, 'attr=850 斜向 walk speed=round(hypot(101.15,80.75))=129（旧 dash 224）')
  // 副本 dash 表/公式未改（仅做数值对照，不改 dungeonEngine）
  const dashH = computeMoveVelocity(prof, { dx: 1, dy: 0, mode: 'dash' }, 1, 1, 1)
  const dashD = computeMoveVelocity(prof, { dx: 1, dy: 1, mode: 'dash' }, 1, 1, 1)
  assert.equal(dashH.vx, 286)
  assert.equal(dashD.vx, 238)
  assert.equal(dashD.vy, 114)
  assert.equal(Math.round(Math.hypot(286 * 0.85, 0)), 243, 'attr=850 直线 dash 243（副本保留）')
  assert.equal(Math.round(Math.hypot(238, 114) * 0.85), 224, 'attr=850 斜向 dash 224（副本保留）')
})

test('T100-SPEED：1:37 上报 speed 对照（walk attr=1000 直线 143 / 斜向 152 / 竖直 114；attr=850 直线 122 / 斜向 129 / 竖直 round(96.9)=97）', () => {
  const straight = simulateTown({ attr: 1000, dx: 1, dy: 0, dashHeld: false, ticks: 1 })
  const diag = simulateTown({ attr: 1000, dx: 1, dy: 1, dashHeld: false, ticks: 1 })
  const vert = simulateTown({ attr: 1000, dx: 0, dy: 1, dashHeld: false, ticks: 1 })
  assert.equal(straight.speed, 143)
  assert.equal(diag.speed, 152)
  assert.equal(vert.speed, 114, '竖直 walk Y=114')
  assert.equal(simulateTown({ attr: 850, dx: 1, dy: 0, dashHeld: false, ticks: 1 }).speed, 122)
  assert.equal(simulateTown({ attr: 850, dx: 1, dy: 1, dashHeld: false, ticks: 1 }).speed, 129)
  assert.equal(simulateTown({ attr: 850, dx: 0, dy: 1, dashHeld: false, ticks: 1 }).speed, Math.round(114 * 0.85), 'attr=850 竖直 walk round(96.9)=97')
})

test('T100-ANCHOR：main.ts stepTown 用 resolveTownDashing（不再直接用 (mask & INPUT.DASH) 作 isDashing）；selfDashing/动画×1.55/1:37 speed 连带收敛；副本 dungeonEngine 的 dash 路径与 input.ts DASH 保留', () => {
  assert.ok(SRC_MAIN.includes('const isDashing = resolveTownDashing({ isMoving, dashHeld: (mask & INPUT.DASH) !== 0 })'), 'stepTown：isDashing = resolveTownDashing(...)')
  assert.equal(SRC_MAIN.includes('const isDashing = isMoving && (mask & INPUT.DASH) !== 0'), false, '旧城镇直接消费 INPUT.DASH 的写法已移除')
  assert.ok(SRC_MAIN.includes('this.selfDashing = isDashing'), 'selfDashing = isDashing（恒 false）')
  assert.ok(SRC_MAIN.includes("mode: isDashing ? 'dash' : 'walk'"), 'mode 由 isDashing 决定（恒 walk）')
  assert.ok(SRC_MAIN.includes('const animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs'), '城镇动画 ×1.55 仅在 selfDashing 时生效（恒 false → 不加速）')
  assert.ok(SRC_MAIN.includes('const syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))'), '1:37 speed = round(hypot(vel))（walk 值）')
  assert.ok(SRC_MAIN.includes('computeMoveVelocity('), 'MOVE-06 锚点：main.ts 仍调用 computeMoveVelocity')
  // 副本 dash 未动
  assert.ok(SRC_ENGINE.includes('const isDash = !actionWalk && (mask & INPUT.DASH) !== 0'), '副本 dungeonEngine 仍消费 INPUT.DASH')
  assert.ok(SRC_ENGINE.includes("const mode = this.pz > 0 ? (this.pDashJump ? 'dashJump' : 'air') : isDash ? 'dash' : 'walk'"), '副本 mode 仍可选 dash')
  assert.ok(SRC_ENGINE.includes("this.pDashing = isDash"), '副本 pDashing 仍在')
  assert.ok(SRC_ENGINE.includes('const animClock = this.pDashing ? this.pMotionMs * 1.55 : this.pMotionMs'), '副本 dash 动画 ×1.55 保留')
  // input.ts 双击/Shift 仍产出 DASH（未删；副本仍用）
  assert.ok(SRC_INPUT.includes('m |= INPUT.DASH'), 'input.ts 仍产出 INPUT.DASH')
  assert.ok(SRC_INPUT.includes('K.dashKeys.some(') || SRC_INPUT.includes('dashKeys.some'), 'input.ts Shift/dashKeys 逻辑保留')
  assert.ok(SRC_INPUT.includes('this.dashLatchedDir = 1') && SRC_INPUT.includes('this.dashLatchedDir = -1'), 'input.ts 双击方向检测保留')
})
