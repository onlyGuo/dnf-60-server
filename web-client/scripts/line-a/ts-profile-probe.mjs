// 线 A 独立验证：TS 侧 physicsProfile 纯函数、版本加载与判定辅助函数（不依赖 tests/physics 的实现文件）。
// 运行：node --experimental-transform-types --import ./scripts/line-a/ts-resolve-hook.mjs scripts/line-a/ts-profile-probe.mjs --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const pp = await import('../../src/data/physicsProfile.ts')
const {
  DEFAULT_PHYSICS_PROFILE: P,
  loadPhysicsProfile,
  loadPhysicsProfileDetailed,
  computeHitReaction,
  computeMoveVelocity,
  bounceHorizontal,
  getMoveSpeedRate,
  moveAttrScale,
  standUpInvincibleTicks,
  liftUpVz,
  integrateVertical,
  integrateKnockbackVx,
  boxesOverlap,
  boxToWorld,
  makeHurtBox,
  sampleFrameBoxes,
  reactionClass,
  parsePhysicsProfile,
} = pp

const results = []
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  results.push({ name, got, want, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}

// ---- 1. 版本加载与「不得静默回退 A12」 ----
const d12 = loadPhysicsProfileDetailed('ch12')
eq('load ch12 mode', d12.mode, 'exact')
eq('load ch12 profileId', d12.profile?.profileId, 'ch12')
const d5 = loadPhysicsProfileDetailed('ch5')
eq('load ch5 → profile=null', d5.profile, null)
eq('load ch5 mode=pvf-only', d5.mode, 'pvf-only')
const da12 = loadPhysicsProfileDetailed('a12')
eq('load unknown a12 → null', da12.profile, null)
eq('load unknown a12 mode=rejected', da12.mode, 'rejected')
eq('loadPhysicsProfile("ch5") === null', loadPhysicsProfile('ch5'), null)

// ---- 2. profile 值与 t6 示例档案/文档一致 ----
const ch12Json = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'profiles', 'ch12.profile.json'), 'utf8'))
eq('walk', P.movement.walk, ch12Json.engine.movement.walk)
eq('dash', P.movement.dash, ch12Json.engine.movement.dash)
eq('airYDivisor', P.movement.airYDivisor, 2)
eq('dashJumpX', P.movement.dashJumpX, 286)
eq('speedRateScale', P.movement.speedRateScale, 0.001)
eq('gravity', P.physics.gravity, 1500)
eq('jumpVzFromPvf', P.physics.jumpVzFromPvf, true)
eq('hit', P.hit, ch12Json.engine.hit)
eq('lineA.hitStopRaw.value=60(provisional)', P.lineA.hitStopRaw.value, 60)
eq('lineA.hitStopRaw.uncertain=true', P.lineA.hitStopRaw.uncertain, true)
eq('lineA.hitstop.ticks=0(未定位)', P.lineA.hitstop.ticks, 0)
eq('lineA.liftUpVz.scale=1.0(provisional)', P.lineA.liftUpVz.scale, 1.0)
eq('lineA.groundBounce.enabled=false', P.lineA.groundBounce.enabled, false)
eq('lineA.jumpVzFallback=430(provisional)', P.lineA.jumpVzFallbackPxPerSec.value, 430)

// ---- 3. 移动公式（t1 §1.2/§2/§3） ----
const mv = (dx, dy, mode, attr = 1) => { const r = computeMoveVelocity(P, { dx, dy, mode }, 1, 1, attr); return [r.vx, r.vy] }
eq('walk right', mv(1, 0, 'walk'), [143, 0])
eq('walk slant', mv(1, 1, 'walk'), [119, 95])
eq('dash right', mv(1, 0, 'dash'), [286, 0])
eq('dash slant left/up', mv(-1, -1, 'dash'), [-238, -114])
eq('air right (X不折半)', mv(1, 0, 'air'), [143, 0])
eq('air slant', mv(1, 1, 'air'), [119, 47])
eq('dashJump', mv(1, 1, 'dashJump'), [286, 0])
eq('attr 850→0.85 walk', mv(1, 0, 'walk', 850 * 0.001), [143 * 0.85, 0])
eq('moveAttrScale(850,0.001)', moveAttrScale(850, 0.001), 0.85)
eq('moveAttrScale(0,...)=1.0 (未收属性包不缩放)', moveAttrScale(0, 0.001), 1.0)
eq('getMoveSpeedRate(null,0)=1', getMoveSpeedRate(null, 0), 1)
const r25 = getMoveSpeedRate([Array.from({ length: 25 }, () => 0.01)], 0)
eq('getMoveSpeedRate 25槽 0.01→1.25(近似)', Math.abs(r25 - 1.25) < 1e-9, true)
const rBig = getMoveSpeedRate([Array.from({ length: 25 }, () => 0.2)], 0)
eq('getMoveSpeedRate 不 clamp 到 1.0 (6.0)', Math.abs(rBig - 6.0) < 1e-9, true)

// ---- 4. 受击公式（sub_5062F0，t1 §5.2/§5.3） ----
const hit = (o) => { const r = computeHitReaction(P, { hitStopRaw: P.lineA.hitStopRaw.value, hitRecovery: 0, mode: 'pve', reactionClass: 0, ...o }); return { speed: r.speed, delayMs: r.delayMs, accel: r.accel, branch: r.branch, warnings: r.warnings.length } }
eq('reaction=1 → 800/199/-4020/reaction1', hit({ reactionClass: 1 }), { speed: 800, delayMs: 199, accel: -4020, branch: 'reaction1', warnings: 0 })
eq('reaction=2 → 400/199/-2010/reaction2', hit({ reactionClass: 2 }), { speed: 400, delayMs: 199, accel: -2010, branch: 'reaction2', warnings: 0 })
eq('else rec=250 → 400/150', hit({ reactionClass: 0, hitRecovery: 250 }), { speed: 400, delayMs: 150, accel: -2666, branch: 'else-base', warnings: 0 })
eq('else rec=2000 → 400/0/0', hit({ reactionClass: 0, hitRecovery: 2000 }), { speed: 400, delayMs: 0, accel: 0, branch: 'else-base', warnings: 0 })
eq('else forceZeroMove → 0/0', hit({ reactionClass: 0, forceZeroMove: 1 }), { speed: 0, delayMs: 0, accel: 0, branch: 'else-zero', warnings: 0 })
eq('else reactionMarker=-1 → 0/30', hit({ reactionClass: 0, reactionMarker: -1 }), { speed: 0, delayMs: 30, accel: 0, branch: 'else-minus1', warnings: 0 })
eq('else explicitDelay=77 → 77', hit({ reactionClass: 0, explicitDelayMs: 77 }).delayMs, 77)
eq('reaction=3 → else-base + warning', hit({ reactionClass: 3 }).branch + '/' + hit({ reactionClass: 3 }).warnings, 'else-base/1')
eq('reactionClass mapping', [reactionClass('none'), reactionClass('damage'), reactionClass('down'), reactionClass('damage except human')], [0, 1, 2, 3])

// ---- 5. 反弹/积分/倒地/无敌 ----
eq('bounce 400→-80', bounceHorizontal(400, -0.2), -80)
eq('bounce -400→80', bounceHorizontal(-400, -0.2), 80)
eq('bounce 333→-66', bounceHorizontal(333, -0.2), -66)
eq('integrateKnockbackVx 800,-4020,1/60 → 733', integrateKnockbackVx(800, -4020, 1 / 60), { vx: 733, done: false })
eq('integrateVertical(0,430,1500,1/60)', integrateVertical(0, 430, 1500, 1 / 60), { z: 0 + (430 - 25) / 60, vz: 405, landed: false })
eq('integrateVertical ground → landed', integrateVertical(0, -10, 1500, 1 / 60), { z: 0, vz: 0, landed: true })
eq('standUpInvincibleTicks pve=30', standUpInvincibleTicks(P, 'pve'), 30)
eq('standUpInvincibleTicks pvp=42', standUpInvincibleTicks(P, 'pvp'), 42)
eq('liftUpVz(300)*1.0=300', liftUpVz(P, 300), 300)

// ---- 6. 3D AABB 与帧框采样（t1 §8.2 / t2 §4） ----
eq('boxesOverlap: 边界相接不算命中', boxesOverlap({ x: 0, y: 0, z: 0, w: 10, h: 10, d: 10 }, { x: 10, y: 0, z: 0, w: 10, h: 10, d: 10 }), false)
eq('boxesOverlap: 轻微重叠算命中', boxesOverlap({ x: 0, y: 0, z: 0, w: 10, h: 10, d: 10 }, { x: 9, y: 0, z: 0, w: 10, h: 10, d: 10 }), true)
eq('boxesOverlap: Z 不重叠不算命中', boxesOverlap({ x: 0, y: 0, z: 0, w: 10, h: 10, d: 10 }, { x: 0, y: 0, z: 10, w: 10, h: 10, d: 10 }), false)
eq('boxToWorld facing +1 (round)', boxToWorld({ x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 }, 10.6, 20, 0, 1), { x: 27, y: 4, z: 0, w: 112, h: 32, d: 92 })
eq('boxToWorld facing -1 镜像', boxToWorld({ x: 15, y: -13, z: 1, w: 137, h: 26, d: 138 }, 100, 50, 0, -1), { x: -52, y: 37, z: 1, w: 137, h: 26, d: 138 })
eq('makeHurtBox', makeHurtBox(100, 50, 27.5, 22, 16, 92), { x: 78, y: 34, z: 28, w: 44, h: 32, d: 92 })

// attack3 帧框：来自 tests/core.json（PVF 实测）；帧 2 = x-32,y-13,z0,w179,h26,d94；帧 3 = x15,y-13,z1,w137,h26,d138
const core = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'core.json'), 'utf8'))
const a3 = core.swordman.animations.attack3.frames
const toCamel = (f) => ({ delayMs: f.delay_ms, attackBoxes: (f.attack_boxes || []).map((b) => ({ x: b.x, y: b.y, z: b.z, w: b.w, h: b.h, d: b.d })) })
const frames3 = a3.map(toCamel)
const f2Start = frames3[0].delayMs + frames3[1].delayMs
const s2 = sampleFrameBoxes(frames3, f2Start + 1)
const s3 = sampleFrameBoxes(frames3, f2Start + frames3[2].delayMs + 1)
eq('attack3 sampleFrameBoxes frame2 boxes', s2.attackBoxes, [{ x: -32, y: -13, z: 0, w: 179, h: 26, d: 94 }])
eq('attack3 sampleFrameBoxes frame3 boxes', s3.attackBoxes, [{ x: 15, y: -13, z: 1, w: 137, h: 26, d: 138 }])
eq('attack3 frames[0] 无 attackBoxes', frames3[0].attackBoxes, [])
eq('attack1/2 .ani 无 0x0F 攻击框（应走 fallback）', core.swordman.animations.attack1.frames.every((f) => (f.attack_boxes || []).length === 0) && core.swordman.animations.attack2.frames.every((f) => (f.attack_boxes || []).length === 0), true)
eq('profile fallback attack1 box', P.lineA.hitboxes.playerAttack1Fallback, { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 })
eq('profile mob hurtbox defaults', [P.lineA.hitboxes.mobHurtHalfW, P.lineA.hitboxes.mobHurtHalfH, P.lineA.hitboxes.mobHurtHeightDefault, P.lineA.hitboxes.mobHurtHeightDown], [22, 16, 76, 28])

// ---- 7. lineA JSON 缺失时的显式 provisional 默认 + warning（不静默） ----
const stripped = parsePhysicsProfile(ch12Json, undefined)
eq('无 lineA JSON → 仍可解析但 warnings 非空', stripped.profile !== null && stripped.warnings.length > 0, true)
eq('无 lineA JSON → hitStopRaw 默认 60 且带告警', stripped.profile.lineA.hitStopRaw.value === 60 && stripped.warnings.some((w) => w.includes('hitStopRaw')), true)
const broken = parsePhysicsProfile({ profileId: 'x', engine: { tickHz: 60 } }, undefined)
eq('engine 缺字段 → profile=null, mode=pvf-only', broken.profile === null && broken.mode === 'pvf-only', true)

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)