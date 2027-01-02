// t73（用户实机反馈「怪物移动速度/行为异常」）：
//  1) 速度回退旧 Web 显式 provisional 包络：perTick=clamp(moveSpeed/260, 0.85, 2.1)（60Hz tick），moveSpeedPxPerSec = perTick × tickHz（profile.engine.tickHz 或 60）；
//     goblin 300→≈69.23 px/s、800/2000→126（封顶）、moveSpeed<=0→0（不移动，不再被 0.85 下限抬起）；
//     profile.monster.moveSpeed.toPxPerSec 仅 verified/provisional 且 value 为数值时才走 moveSpeed × value px/s 显式覆盖（unverified → legacy）；
//     告警明确「t73：.mob [move speed] 直接按 px/s 未实证（t3 U4）→ 回退旧 Web clamp(moveSpeed/260,0.85,2.1) px/tick（provisional）」+ 登记键。
//  2) 步进限幅：clampMonsterChaseStep / decideMonsterAction 的 dx/dy 不越过停步阈值（13/33/62px 逐 tick 不越过、facing 不翻转抖动）。
//  3) 根因 4：clampMonsterMoveToWalkRect 出生点在 walkRect 外不拉回边界（不瞬移）；界内仍正常钳制；朝界内可走、朝界外不动。
// t78（round-6 R6-02..06）：R6-02 X 轴每 tick 步长单位修正（perTick×60×(DT/1000)=perTick，旧 *DT 放宽 16.67 倍）+ 首步精确断言；
//   R6-04 tickHz≠60 说明性告警断言；R6-05 界外朝外不动的设计语义（见下测试注释与 monsterAi clamp 注释）；R6-06 helper 读 PROVISIONAL_FALLBACKS。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  parseMobScript,
  resolveMonsterProgression,
  decideMonsterAction,
  clampMonsterChaseStep,
  clampMonsterMoveToWalkRect,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const readFileSync = (p: string, _enc?: string): string => fs.readFileSync(p, 'utf8')
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const DT = 1000 / 60
// t78/R6-06：helper 不再硬编码 260/0.85/2.1 —— 从 PROVISIONAL_FALLBACKS 读回退表（t74 校准/替换回退键后此处自动跟随；
// 下方测试仍显式断言 69.230769/126/51/0 等期望值，故回退表数值若被改动测试会失败并提示同步期望）。
const LEGACY_DIVISOR = PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickDivisor'].value as number
const LEGACY_MIN = PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMin'].value as number
const LEGACY_MAX = PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMax'].value as number
const perTick = (raw: number): number => Math.min(LEGACY_MAX, Math.max(LEGACY_MIN, raw / LEGACY_DIVISOR))

/* ============================== 1. 速度回退（legacy 包络） ============================== */

test('t73 速度回退：goblin 300 → clamp(300/260,0.85,2.1)×60 ≈ 69.23 px/s；800/2000 → 126 封顶；1 → 51（下限）；告警+登记', () => {
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickDivisor']?.value === 260)
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMin']?.value === 0.85)
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMax']?.value === 2.1)
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyEnvelope'])
  for (const k of ['ext:monster.moveSpeed.legacyPerTickDivisor', 'ext:monster.moveSpeed.legacyPerTickMin', 'ext:monster.moveSpeed.legacyPerTickMax', 'ext:monster.moveSpeed.legacyEnvelope']) {
    assert.ok(PROVISIONAL_FALLBACKS[k].source.length > 0 && PROVISIONAL_FALLBACKS[k].note.length > 0)
    assert.ok(/t73|旧 Web|旧 web/.test(PROVISIONAL_FALLBACKS[k].source + PROVISIONAL_FALLBACKS[k].note), `${k} 说明应注明 t73/旧 Web`)
  }
  const g = resolveMonsterProgression(P, goblin)
  assert.ok(Math.abs(g.moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9, 'goblin 300 → ≈69.2308 px/s')
  assert.ok(Math.abs(g.moveSpeedPxPerSec - 69.23076923076923) < 1e-9)
  assert.equal(g.moveSpeedMode, 'legacy-envelope-fallback')
  assert.equal(g.moveSpeedPerTickPx, 300 / 260)
  assert.equal(g.moveSpeedSource, 'mob')
  assert.ok(g.provisional)
  for (const k of ['ext:monster.moveSpeed.legacyEnvelope', 'ext:monster.moveSpeed.legacyPerTickDivisor', 'ext:monster.moveSpeed.legacyPerTickMin', 'ext:monster.moveSpeed.legacyPerTickMax']) {
    assert.ok(g.fallbackUsed.includes(k), `应登记 ${k}`)
  }
  assert.ok(g.warnings.some((w) => w.includes('t73') && w.includes('未实证') && w.includes('clamp(moveSpeed/260, 0.85, 2.1)')))
  // 800（foreman）与 2000 → 封顶 2.1px/tick × 60 = 126 px/s；1 → 下限 0.85 × 60 = 51
  for (const raw of [800, 2000]) {
    const r = resolveMonsterProgression(P, { ...goblin, moveSpeed: raw })
    assert.equal(r.moveSpeedPxPerSec, 126, `moveSpeed=${raw} → 126 px/s（封顶）`)
    assert.equal(r.moveSpeedPerTickPx, 2.1)
  }
  assert.ok(Math.abs(resolveMonsterProgression(P, { ...goblin, moveSpeed: 1 }).moveSpeedPxPerSec - 51) < 1e-9)
  // tickHz 取 profile.engine.tickHz（同一主循环来源）：30Hz 时 300 → (300/260)×30 = 34.615；缺失/engine null → 60
  const p30: any = structuredClone(P)
  p30.engine.tickHz = 30
  const r30 = resolveMonsterProgression(p30, goblin)
  assert.ok(Math.abs(r30.moveSpeedPxPerSec - (300 / 260) * 30) < 1e-9)
  // t78/R6-04：tickHz≠60 时追加一条说明性告警（A12=60 与 main.ts 固定 60Hz 主循环一致；非 60 有两义）——只加告警不改行为、不新增回退登记
  assert.ok(r30.warnings.some((w) => w.includes('t78/R6-04') && w.includes('tickHz=30') && w.includes('60Hz')), 'tickHz≠60 应有说明性告警')
  assert.equal(r30.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), true, 'legacy 登记不变')
  assert.equal(r30.fallbackUsed.some((k) => k.includes('R6-04') || k.includes('tickHz')), false, 'tickHz≠60 不新增回退登记')
  // A12 默认 tickHz=60：不应出现该告警
  assert.equal(g.warnings.some((w) => w.includes('t78/R6-04')), false, 'tickHz=60 时无 R6-04 告警')
  const p60: any = structuredClone(P)
  p60.engine.tickHz = 60
  const r60 = resolveMonsterProgression(p60, goblin)
  assert.ok(Math.abs(r60.moveSpeedPxPerSec - g.moveSpeedPxPerSec) < 1e-12, 'tickHz=60 与 A12 默认速度一致')
  assert.equal(r60.warnings.some((w) => w.includes('t78/R6-04')), false)
  const pNull: any = structuredClone(P)
  pNull.engine = null
  assert.ok(Math.abs(resolveMonsterProgression(pNull, goblin).moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9)
})

test('t73 moveSpeed <= 0（固定炮台/不可移动）→ 0，不再被旧 0.85 px/tick 下限抬起（旧 bug 一并修）', () => {
  for (const raw of [0, -50, -1]) {
    const r = resolveMonsterProgression(P, { ...goblin, moveSpeed: raw })
    assert.equal(r.moveSpeedPxPerSec, 0, `moveSpeed=${raw} → 0`)
    assert.equal(r.moveSpeedPxPerMs, 0)
    assert.equal(r.moveSpeedMode, 'non-positive-zero')
    assert.equal(r.moveSpeedPerTickPx, 0)
    assert.ok(r.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
    assert.ok(r.warnings.some((w) => w.includes('t73') && w.includes('non-positive') || (w.includes('t73') && w.includes('<= 0') && w.includes('速度 0'))))
    // 即使 profile toPxPerSec 有 verified 覆盖，也保持 0
    const pv: any = structuredClone(P)
    pv.monster.moveSpeed.toPxPerSec = { status: 'verified', value: 2, source: 'unit-test' }
    assert.equal(resolveMonsterProgression(pv, { ...goblin, moveSpeed: raw }).moveSpeedPxPerSec, 0)
  }
  // decide：不可移动怪 → dx=dy=0（不产生位移；实体不移动）
  const z = decideMonsterAction({ profile: P, mob: { ...goblin, moveSpeed: 0 }, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x: 600, y: 300, z: 0, facingLeft: false }, target: { x: 0, y: 0, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(z.dx, 0)
  assert.equal(z.dy, 0)
  assert.equal(z.speedPxPerSec, 0)
})

test('t73 profile toPxPerSec 覆盖：仅 verified/provisional 数值走 moveSpeed×value px/s；provisional 告警+登记；unverified 仍 legacy', () => {
  const pv: any = structuredClone(P)
  pv.monster.moveSpeed.toPxPerSec = { status: 'verified', value: 2, source: 'unit-test' }
  const v = resolveMonsterProgression(pv, goblin)
  assert.equal(v.moveSpeedPxPerSec, 600)
  assert.equal(v.moveSpeedMode, 'profile-toPxPerSec')
  assert.equal(v.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), false)
  assert.equal(v.warnings.some((w) => w.includes('t73') && w.includes('clamp(moveSpeed/260')), false)
  const pp: any = structuredClone(P)
  pp.monster.moveSpeed.toPxPerSec = { status: 'provisional', value: 0.5, source: 'unit-test' }
  const p = resolveMonsterProgression(pp, goblin)
  assert.equal(p.moveSpeedPxPerSec, 150)
  assert.equal(p.moveSpeedMode, 'profile-toPxPerSec')
  assert.ok(p.fallbackUsed.includes('monster.moveSpeed.toPxPerSec'))
  assert.ok(p.warnings.some((w) => w.includes('monster.moveSpeed.toPxPerSec') && w.includes('provisional')))
  const pu: any = structuredClone(P)
  pu.monster.moveSpeed.toPxPerSec = { status: 'unverified', value: 2, source: 'unit-test' }
  assert.ok(Math.abs(resolveMonsterProgression(pu, goblin).moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9, 'unverified（即使带 value）不采用 → legacy')
  // 缺省（无 toPxPerSec 配置）→ legacy
  const pnone: any = structuredClone(P)
  pnone.monster.moveSpeed = {}
  assert.equal(resolveMonsterProgression(pnone, goblin).moveSpeedMode, 'legacy-envelope-fallback')
})

/* ============================== 2. 步进限幅 ============================== */

test('t73 clampMonsterChaseStep：按剩余距离截断（不越过 stop 阈值），方向不变', () => {
  // 13px 距（stop 12）→ 剩余 1px；33 → 剩余 21；62 → 剩余 50 > step 33.3 → 不截断（33.3）
  assert.equal(clampMonsterChaseStep(13, 33.3, 12), 1)
  assert.equal(clampMonsterChaseStep(33, 33.3, 12), 21)
  assert.equal(clampMonsterChaseStep(62, 33.3, 12), 33.3, '剩余 50 > step 33.3 → 原样')
  // 步进大于剩余时才截断：62、step 100 → 50；13、step 100 → 1
  assert.equal(clampMonsterChaseStep(62, 100, 12), 50)
  assert.equal(clampMonsterChaseStep(13, 100, 12), 1)
  // 剩余 > step → 原 step；恰等于 stop → 0；小于 stop → 0；step 0 → 0
  assert.equal(clampMonsterChaseStep(100, 6.9, 12), 6.9)
  assert.equal(clampMonsterChaseStep(12, 6.9, 12), 0)
  assert.equal(clampMonsterChaseStep(5, 6.9, 12), 0)
  assert.equal(clampMonsterChaseStep(100, 0, 12), 0)
  // 负方向对称
  assert.equal(clampMonsterChaseStep(-13, 33.3, 12), -1)
  assert.equal(clampMonsterChaseStep(-33, 33.3, 12), -21)
  assert.equal(clampMonsterChaseStep(-12, 33.3, 12), 0)
  // Y 轴同理（stepY = stepPx×yScale，stopDy=6）
  assert.equal(clampMonsterChaseStep(13, 33.3 * 0.65, 6), 7)
  assert.equal(clampMonsterChaseStep(6, 33.3 * 0.65, 6), 0)
  // 非有限输入容错
  assert.equal(clampMonsterChaseStep(Number.NaN, 10, 12), 0)
  assert.equal(clampMonsterChaseStep(50, Number.NaN, 12), 0)
})

function simulateChaseX(moveSpeed: number, startDist: number) {
  // 目标在正上方很远（absDy>chaseDyLimit 恒成立，chase 不因 x 进入 attack 距离而停止）→ 只观察 X 轴逐 tick 追近：
  // dx 必须被截断到 |dxToTarget|-12，最终停在 |dx|=12（阈值），且方向符号不翻转（facingLeft 恒 true）。
  const mob = { ...goblin, moveSpeed }
  let x = startDist
  const y = 0
  const target = { x: 0, y: 1e6, z: 0 }
  const state: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x, y, z: 0, facingLeft: false, attackDidHit: false }
  const dxs: number[] = []
  const facings: boolean[] = []
  let ticks = 0
  for (let i = 0; i < 200; i++) {
    const r = decideMonsterAction({ profile: P, mob, state: state, target, dtMs: DT, rng: () => 0.5 })
    if (r.action !== 'move') break
    ticks++
    facings.push(r.facingLeft)
    if (r.dx !== 0) dxs.push(r.dx)
    // 逐 tick 不越过阈值：新 x 不得 < 0 或跨到另一侧；绝对值不小于 12（未越界）
    x += r.dx
    assert.ok(x >= 12 - 1e-9, `moveSpeed=${moveSpeed} start=${startDist} tick ${i}: x=${x} 越过停步阈值 12`)
    assert.ok(x <= startDist + 1e-9, '不得反向远离')
    if (r.dx !== 0) assert.ok(r.dx < 0, 'dx 方向应始终朝目标（负），不得翻转')
    state.x = x
    if (r.dx === 0) break
  }
  return { x, dxs, facings, ticks }
}

test('t73 步进限幅：goblin 300 / 800 / 2000 从 13px、33px、62px 出发逐 tick 不越过、停在 12px 阈值、facing 不翻转', () => {
  // t78/R6-02：X 轴每 tick 步长单位修正。perTick(speed) 是 px/tick（goblin 300→300/260=1.153846；800/2000→2.1 封顶）；
  // dt=DT=1000/60 ms 时 stepPx = moveSpeedPxPerSec × dt/1000 = perTick×60 × (1000/60)/1000 = perTick（旧写法 `perTick * DT` 把 ms 当倍率 → ≈19.23，放宽 16.67 倍）。
  for (const speed of [300, 800, 2000]) {
    const stepPx = perTick(speed) * 60 * (DT / 1000)
    assert.ok(Math.abs(stepPx - perTick(speed)) < 1e-12, `dt=${DT}ms 时每 tick 步长应恰为 perTick(${speed})=${perTick(speed)}（实际 ${stepPx}）`)
    assert.ok(stepPx > 0 && stepPx <= LEGACY_MAX + 1e-12, 'stepPx 应在 (0, 2.1] px/tick')
    if (speed === 300) assert.ok(Math.abs(stepPx - 300 / 260) < 1e-12, 'goblin 300 → 1.153846 px/tick')
    else assert.equal(stepPx, 2.1, `${speed} → 2.1 px/tick（封顶）`)
    for (const dist of [13, 33, 62]) {
      const r = simulateChaseX(speed, dist)
      assert.ok(Math.abs(r.x - 12) < 1e-9, `speed=${speed} start=${dist}: 最终应停在 12px 阈值（实际 ${r.x}）`)
      assert.ok(r.dxs.length > 0, '应有位移记录')
      // 严格单步上限：|dx| 不得超过真实每 tick 步长（修正后 stepPx=1.153846/2.1，而非放宽后的 ≈19.23/35）。
      for (const d of r.dxs) assert.ok(Math.abs(d) <= stepPx + 1e-9, `单步 |dx|=${Math.abs(d)} 不应超过 stepPx=${stepPx}（speed=${speed} start=${dist}）`)
      // 首步精确值：min(stepPx, |d|-12)。13→1；33→min(stepPx,21)=stepPx；62→min(stepPx,50)=stepPx（300:1.153846；800/2000:2.1）。
      assert.ok(Math.abs(Math.abs(r.dxs[0]) - Math.min(stepPx, dist - 12)) < 1e-9, `speed=${speed} start=${dist}: 首步 |dx| 应为 min(${stepPx}, ${dist - 12})（实际 ${Math.abs(r.dxs[0])}）`)
      assert.ok(r.facings.every((f) => f === true), `speed=${speed} start=${dist}: facing 不应翻转（${r.facings.join(',')}）`)
    }
  }
  // 大步长（dt=100ms）同样不越过：goblin 300 → stepPx=(300/260)*60*0.1≈6.923；从 13 → 一步 1px 到 12 停
  const mob = { ...goblin }
  const st: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 13, y: 0, z: 0, facingLeft: false, attackDidHit: false }
  const r1 = decideMonsterAction({ profile: P, mob, state: st, target: { x: 0, y: 1e6, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(r1.action, 'move')
  assert.equal(r1.dx, -1, '大步长 dt=100：|dx|=13 > 12 → min(6.923, 1) = 1（不越过）')
  const r2 = decideMonsterAction({ profile: P, mob, state: { ...st, x: 12 }, target: { x: 0, y: 1e6, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(r2.dx, 0)
})

test('t73 步进限幅（Y 轴）：目标在正右方极远（chase 恒成立）时 dy 从 13/33/62 出发逐 tick 不越过 6px 阈值', () => {
  for (const speed of [300, 800, 2000]) {
    const mob = { ...goblin, moveSpeed: speed }
    const stepY = perTick(speed) * 0.65
    for (const dist of [13, 33, 62]) {
      let y = dist
      const state: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x: 0, y, z: 0, facingLeft: false, attackDidHit: false }
      let moved = 0
      for (let i = 0; i < 200; i++) {
        const r = decideMonsterAction({ profile: P, mob, state, target: { x: 1e6, y: 0, z: 0 }, dtMs: DT, rng: () => 0.5 })
        assert.equal(r.action, 'move')
        if (r.dy !== 0) {
          moved++
          assert.ok(r.dy < 0, 'dy 方向应始终朝目标 y=0（负方向），不得翻转')
          assert.ok(Math.abs(r.dy) <= stepY + 1e-9, `|dy| 不应超过 stepPx×yScale=${stepY}`)
          if (moved === 1) assert.ok(Math.abs(Math.abs(r.dy) - Math.min(stepY, dist - 6)) < 1e-9, `speed=${speed} start=${dist}: 首步 |dy| 应为 min(${stepY}, ${dist - 6})（实际 ${Math.abs(r.dy)}）`)
        }
        y += r.dy
        assert.ok(y >= 6 - 1e-9, `speed=${speed} start=${dist}: y=${y} 越过 Y 阈值 6`)
        state.y = y
        if (r.dy === 0) break
      }
      assert.ok(moved > 0)
      assert.ok(Math.abs(y - 6) < 1e-9, `speed=${speed} start=${dist}: Y 最终停在 6px（实际 ${y}）`)
    }
  }
})

/* ============================== 3. 根因 4：walkRect 边界钳制（出生越界防瞬移） ============================== */

const RECT = { x: 16, y: 156, w: 864, h: 184 } // x∈[34,862]、y∈[164,332]（halfW=18、halfH=8）

test('t73 clampMonsterMoveToWalkRect：当前在界内/边界 → 正常钳制（与旧行为一致，轴独立）', () => {
  // X 界内：左墙 34、右墙 862
  assert.deepEqual({ x: clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: -100, dy: 0 }, RECT).x, c: clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: -100, dy: 0 }, RECT).clampedX }, { x: 34, c: true })
  assert.equal(clampMonsterMoveToWalkRect({ x: 850, y: 200 }, { dx: 100, dy: 0 }, RECT).x, 862)
  assert.equal(clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: 10, dy: 0 }, RECT).x, 110)
  // 边界上（34/862/164/332）视为界内 → 仍正常钳制
  assert.equal(clampMonsterMoveToWalkRect({ x: 34, y: 200 }, { dx: -10, dy: 0 }, RECT).x, 34)
  assert.equal(clampMonsterMoveToWalkRect({ x: 862, y: 200 }, { dx: 10, dy: 0 }, RECT).x, 862)
  // Y 界内：低侧边界 164、高侧边界 332（y=200 在界内）
  assert.equal(clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: 0, dy: -100 }, RECT).y, 164)
  assert.equal(clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: 0, dy: 200 }, RECT).y, 332, '200+200=400 → 钳到 332')
  assert.equal(clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: 0, dy: 100 }, RECT).y, 300, '200+100=300 未触界 → 原值')
  assert.equal(clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: 0, dy: 10 }, RECT).y, 210)
  // 轴独立：X 越界钳制不影响 Y 正常移动
  const r = clampMonsterMoveToWalkRect({ x: 100, y: 200 }, { dx: -100, dy: 10 }, RECT)
  assert.equal(r.x, 34)
  assert.equal(r.y, 210)
  assert.equal(r.clampedX, true)
  assert.equal(r.clampedY, false)
  // 无 rect → 原样移动
  const raw = clampMonsterMoveToWalkRect({ x: 10, y: 10 }, { dx: 5, dy: -3 }, null)
  assert.deepEqual(raw, { x: 15, y: 7, clampedX: false, clampedY: false })
})

test('t73 clampMonsterMoveToWalkRect：出生/当前在 walkRect 外 → 不拉回边界（不瞬移）；只允许朝界内移动；朝界外不动', () => {
  // X 左界外：cur=10（<34），朝右（dx>0）→ 按 dx 正常移动，不被拉到 34
  const inRight = clampMonsterMoveToWalkRect({ x: 10, y: 200 }, { dx: 1.15, dy: 0 }, RECT)
  assert.ok(Math.abs(inRight.x - 11.15) < 1e-9, '界外朝内：不拉回边界（旧 clamp 会瞬移到 34）')
  assert.equal(inRight.clampedX, false)
  const stepIn = clampMonsterMoveToWalkRect({ x: 10, y: 200 }, { dx: 30, dy: 0 }, RECT)
  assert.equal(stepIn.x, 40, '朝内可一次移动进入界内（不越过另一侧）')
  // 朝外（dx<0）→ 不动（不继续越界）且不拉回
  const outLeft = clampMonsterMoveToWalkRect({ x: 10, y: 200 }, { dx: -5, dy: 0 }, RECT)
  assert.equal(outLeft.x, 10)
  assert.equal(outLeft.clampedX, true)
  // 朝内超大步长不越过另一侧边界（≤862）
  const huge = clampMonsterMoveToWalkRect({ x: 10, y: 200 }, { dx: 5000, dy: 0 }, RECT)
  assert.equal(huge.x, 862)
  // X 右界外：cur=900（>862）→ 朝左移动不拉回；朝右不动
  const inLeft = clampMonsterMoveToWalkRect({ x: 900, y: 200 }, { dx: -4, dy: 0 }, RECT)
  assert.equal(inLeft.x, 896)
  assert.equal(inLeft.clampedX, false)
  const outRight = clampMonsterMoveToWalkRect({ x: 900, y: 200 }, { dx: 4, dy: 0 }, RECT)
  assert.equal(outRight.x, 900)
  assert.equal(outRight.clampedX, true)
  // Y 低侧界外 cur=150（<164）：朝界内（dy>0，y 增大朝 164）正常移动不拉回；朝界外（dy<0）不动
  const yIn = clampMonsterMoveToWalkRect({ x: 100, y: 150 }, { dx: 0, dy: 2 }, RECT)
  assert.equal(yIn.y, 152, '界外朝内：不拉回边界（旧 clamp 会瞬移到 164）')
  assert.equal(yIn.clampedY, false)
  const yOut = clampMonsterMoveToWalkRect({ x: 100, y: 150 }, { dx: 0, dy: -2 }, RECT)
  assert.equal(yOut.y, 150)
  assert.equal(yOut.clampedY, true)
  // 界外 X、界内 Y：X 朝内正常移动，Y 仍按边界钳制
  const mix = clampMonsterMoveToWalkRect({ x: 10, y: 200 }, { dx: 2, dy: 500 }, RECT)
  assert.equal(mix.x, 12)
  assert.equal(mix.y, 332)
  assert.equal(mix.clampedY, true)
  // 界外且 delta=0（某轴无位移）：保持原坐标（不拉回；旧 clamp 会把 10 拉到 34）
  const noMove = clampMonsterMoveToWalkRect({ x: 10, y: 150 }, { dx: 0, dy: 0 }, RECT)
  assert.equal(noMove.x, 10)
  assert.equal(noMove.y, 150)
  assert.equal(noMove.clampedX, false)
  assert.equal(noMove.clampedY, false)
})

test('t73 源码断言：decide move 分支用 clampMonsterChaseStep（非旧 sign×stepPx）；dungeonEngine 用 clampMonsterMoveToWalkRect 替代旧无条件 clamp', () => {
  const ai = readFileSync(fileURLToPath(new URL('../../src/data-pvf/monsterAi.ts', import.meta.url)), 'utf8')
  assert.ok(ai.includes('clampMonsterChaseStep(dxToTarget, stepPx, moveStopDxPx)'))
  assert.ok(ai.includes('clampMonsterChaseStep(dyToTarget, stepPx * yScale, moveStopDyPx)'))
  assert.equal(ai.includes('Math.sign(dxToTarget) * stepPx : 0'), false, '旧未限幅 dx 应已移除')
  assert.equal(ai.includes('Math.sign(dyToTarget) * stepPx * yScale : 0'), false, '旧未限幅 dy 应已移除')
  const de = readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
  assert.ok(de.includes('clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8)'))
  assert.equal(de.includes('m.x = wr ? Math.max(wr.x + 18, Math.min(wr.x + wr.w - 18, nx)) : nx'), false, '旧无条件 clamp 应已移除（出生越界不再拉回）')
  assert.ok(de.includes('clampMonsterMoveToWalkRect'), 'dungeonEngine 应导入并使用 t73 clamp 函数')
  assert.equal(de.includes("advanceMonsterIntentTimers("), false, 'A-14 语义未回退（不再用 think/dest 节拍）')
  assert.ok(ai.includes("t73：.mob [move speed]=${speedRaw} 直接按 px/s 未实证"), 't73 告警文案应保留')
})
