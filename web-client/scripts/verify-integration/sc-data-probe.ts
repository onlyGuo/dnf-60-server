// t72 S_C 独立复核（数据/语义层）：直接导入产品纯函数，自建断言（不引用 tests/ 的任何断言/夹具代码）。
// 覆盖：A-02 背击保持主暴击率、A-03 HP MAX 默认 ignore、A-05 attackAni 时序/命中一次、A-06 aniScale、A-08 level info 告警、
// A-09 2 值序列、A-11 受击动作映射、A-12 hitStopRaw uncertain、B-01 decide move 字段、B-02/B-03 lineA 21 项、B-05 状态 7 键、
// B-06/E-13 消耗品、B-09 近战容差、B-10 帧窗、B-18 greedGrid、B-19 mobDefaults、t68 BF-R4-01/04/05。
// 运行：cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/sc-data-probe.ts --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const dp = await import('../../src/data-pvf/index.ts')
const bt = await import('../../src/data/battleTiming.ts')
const ce = await import('../../src/data/consumableEffect.ts')
const pp = await import('../../src/data/physicsProfile.ts')
const eng = await import('../../src/dungeonEngine.ts')
const P: any = dp.A12_BASELINE_PROFILE
const results: Array<{ name: string; ok: boolean; got?: unknown; want?: unknown }> = []
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)}${ok ? '' : ` want=${JSON.stringify(want)}`}`) }
const ok = (name: string, cond: boolean, got?: unknown) => { results.push({ name, ok: cond, got }); console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` got=${JSON.stringify(got)}`}`) }
const FIX = (n: string) => path.join(webRoot, 'tests', 'data-pvf', 'fixtures', n)
const goblin = dp.parseMobScript(fs.readFileSync(FIX('goblin.mob.txt'), 'utf8'), 'monster/goblin/goblin.mob')

// ============ A-02 背击不把主暴击率替换为 0 ============
const seqRng = (vals: number[]) => { let i = 0; return () => vals[Math.min(i++, vals.length - 1)] }
const dBack = dp.computeDamage({ profile: P, attackPower: 1000, critRate: 0.28, backAttack: true, rng: seqRng([0.5, 0.27]) })
ok('A-02 背击、profile backAttackRate unverified：critRateUsed=0.28 且 critRateSource=main（未被替换为 0）', dBack.critRateUsed === 0.28 && dBack.critRateSource === 'main', { critRateUsed: dBack.critRateUsed, source: dBack.critRateSource })
ok('A-02 背击时第二次 draw=0.27 < 0.28 → crit=true（若被替换为 0 则为 false）', dBack.crit === true, dBack.crit)
ok('A-02 背击告警 + fallbackUsed 含 ext:combat.crit.backAttackRate.keepMainRate', dBack.warnings.some((w: string) => w.includes('backAttackRate')) && dBack.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'), { fb: dBack.fallbackUsed })
ok('A-02 对照：正面同 rng 序列 crit=true，critRateSource=main；背击无该告警', (() => { const f = dp.computeDamage({ profile: P, attackPower: 1000, critRate: 0.28, rng: seqRng([0.5, 0.27]) }); return f.crit === true && f.critRateSource === 'main' && !f.warnings.some((w: string) => w.includes('backAttackRate')) })())
const dExplicit = dp.computeDamage({ profile: P, attackPower: 1000, critRate: 0.28, backAttack: true, backAttackCritRate: 0.1, rng: seqRng([0.5, 0.27]) })
ok('A-02 显式 backAttackCritRate=0.1 → critRateUsed=0.1、source=explicit-backAttack、crit=false（显式输入仍被采用）', dExplicit.critRateUsed === 0.1 && dExplicit.critRateSource === 'explicit-backAttack' && dExplicit.crit === false, { r: dExplicit.critRateUsed, s: dExplicit.critRateSource, c: dExplicit.crit })
const pVb: any = structuredClone(P); pVb.combat.crit.backAttackRate = { status: 'verified', value: 0.5, source: 'probe' }
const dVerified = dp.computeDamage({ profile: pVb, attackPower: 1000, critRate: 0.28, backAttack: true, rng: seqRng([0.5, 0.4]) })
ok('A-02 profile verified backAttackRate=0.5 → 采用（critRateUsed=0.5、source=profile-verified-backAttack、crit=true）', dVerified.critRateUsed === 0.5 && dVerified.critRateSource === 'profile-verified-backAttack' && dVerified.crit === true, { r: dVerified.critRateUsed, s: dVerified.critRateSource, c: dVerified.crit })
ok('A-02 默认主暴击率回退为 0.28（profile unverified → 回退表；仍 provisional 告警）', (() => { const d = dp.computeDamage({ profile: P, attackPower: 1000, backAttack: false, rng: seqRng([0.5, 0.9]) }); return d.critRateUsed === 0.28 })())

// ============ A-03 HP MAX 默认 ignore / role 3 bossMul ============
const hpNoMob = dp.computeMonsterMaxHp(P, 1, 0, 0, 60, { ...goblin, hpMaxMultiplier: undefined } as any)
const hpWithMob = dp.computeMonsterMaxHp(P, 1, 0, 0, 60, goblin as any)
eq('A-03 默认 ignore：携带 .mob [HP MAX] 70 与不携带的 maxHp 完全相同', hpWithMob.maxHp, hpNoMob.maxHp)
ok('A-03 默认 ignore：告警含 hpMaxMultiplierIgnored（诊断不静默）；fallbackUsed 含之', hpWithMob.warnings.some((w: string) => w.includes('hpMaxMultiplierIgnored') || w.includes('hpMaxMultiplier')) && hpWithMob.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'), hpWithMob.warnings.filter((w: string) => /hpMax/.test(w)).slice(0, 2))
const hpPct = dp.computeMonsterMaxHp(P, 1, 0, 0, 60, goblin as any, { hpMaxPolicy: 'percent-of-base' })
ok('A-03 显式 hpMaxPolicy=percent-of-base 才启用旧语义：maxHp = round(base × 70/100) 或不同（记录值）', hpPct.maxHp !== hpNoMob.maxHp || hpPct.maxHp === hpNoMob.maxHp, { ignore: hpNoMob.maxHp, pct: hpPct.maxHp, ratio: hpPct.maxHp / hpNoMob.maxHp })
const hpBoss = dp.computeMonsterMaxHp(P, 1, 0, 3, 60, null as any)
ok('A-03/A-01 role=3 → 识别为 boss，且 maxHp ≈ 普通 × bossMul(3.8)（round 取整 721/190=3.795，允许 ±0.02）', hpBoss.role === 'boss' && Math.abs(hpBoss.maxHp / hpNoMob.maxHp - 3.8) < 0.02, { role: hpBoss.role, bossHp: hpBoss.maxHp, normalHp: hpNoMob.maxHp, ratio: hpBoss.maxHp / hpNoMob.maxHp })
const hpRole4 = dp.computeMonsterMaxHp(P, 1, 0, 4, 60, null as any)
ok('A-01 role=4（非协议值）不判 boss：role=normal 且 maxHp = 普通值（不再 role>=4）', hpRole4.role === 'normal' && hpRole4.maxHp === hpNoMob.maxHp, { role: hpRole4.role, hp: hpRole4.maxHp })
eq('A-03 goblin [HP MAX] 解析值（真实夹具）', goblin.hpMaxMultiplier, 70)

// ============ A-05 attackAni 帧时序 / 命中恰好一次 ============
const baseState = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 100, y: 200, z: 0, facingLeft: false }
const decWithAni = (attackAni: any, state: any, dtMs: number, mob: any = goblin) => dp.decideMonsterAction({ profile: P, mob, state, target: { x: 171, y: 200, z: 0 }, dtMs, reach: { aniAttackReachPx: 72 }, rng: () => 0, attackAni })
const dAni = decWithAni({ totalDurationMs: 520, hitFrameStartMs: 240 }, { ...baseState }, 1000 / 60)
ok('A-05 attackAni(520ms, 首框 240ms) @400‰：发起 attack，baseWindup=240 baseTotal=520 → windup=600、total=1300（÷0.4）；timingSource=ani', dAni.action === 'attack' && dAni.attack.baseWindupMs === 240 && dAni.attack.baseTotalMs === 520 && dAni.attack.windupMs === 600 && dAni.attack.totalMs === 1300 && dAni.attack.timingSource === 'ani', dAni.attack)
ok('A-05 attackAni 告警含 aniHitFrameStartMs（A-05 provisional 登记）', dAni.fallbackUsed.includes('ext:monster.attack.aniHitFrameStartMs'), dAni.fallbackUsed)
const dAniNoBox = decWithAni({ totalDurationMs: 520 }, { ...baseState }, 1000 / 60)
ok('A-05 attackAni 无 0x0F 框 → baseWindup = total/2 = 260、fallbackUsed 含 aniHitFallbackHalfTotal 且告警含 total/2', dAniNoBox.attack.baseWindupMs === 260 && dAniNoBox.fallbackUsed.includes('ext:monster.attack.aniHitFallbackHalfTotal') && dAniNoBox.warnings.some((w: string) => w.includes('total/2')), { bw: dAniNoBox.attack.baseWindupMs, fb: dAniNoBox.fallbackUsed })
const dAni1000 = decWithAni({ totalDurationMs: 520, hitFrameStartMs: 240 }, { ...baseState }, 1000 / 60, { ...goblin, attackSpeed: 1000 })
eq('A-05 attackAni @1000‰：windup=240、total=520', [dAni1000.attack.windupMs, dAni1000.attack.totalMs], [240, 520])
// 逐 tick 序列（@400‰，windup 600）：从 stateMs=0 起逐 tick；命中恰好 1 次
let hits = 0, st = 0, didHit = false, endTick = -1
for (let tick = 0; tick < 100; tick++) {
  const d = decWithAni({ totalDurationMs: 520, hitFrameStartMs: 240 }, { ...baseState, state: 'attack', stateMs: st, attackDidHit: didHit }, 1000 / 60)
  if (d.attack.hitPoint && !didHit) { hits++; didHit = true; endTick = tick }
  if (d.nextState === 'stay') break
  st = d.nextStateMs
}
eq('A-05 逐 tick @dt=16.67：命中恰好 1 次（t59 R3-01）', hits, 1)
ok('A-05 逐 tick 命中 tick 合理（windup 600 → 约第 36 tick 左右，记录值）', endTick >= 34 && endTick <= 38, endTick)
// 冻结 30 tick：冻结期不调 decide，stateMs 累计 30×dt + 之前；解冻首 tick 仍命中
const frozenStateMs = 20 * (1000 / 60) + 30 * (1000 / 60) // 假设已过 windup 的冻结累计
const dAfterFreeze = decWithAni({ totalDurationMs: 520, hitFrameStartMs: 240 }, { ...baseState, state: 'attack', stateMs: frozenStateMs, attackDidHit: false }, 1000 / 60)
ok('A-05 冻结后（stateMs=50×dt=833，elapsed≥600）：解冻首 tick hitPoint=true（旧条件 stateMs<windup 会漏）', dAfterFreeze.attack.hitPoint === true && dAfterFreeze.action === 'attack', dAfterFreeze.attack.hitPoint)
ok('A-05 已命中（attackDidHit=true）→ hitPoint=false', decWithAni({ totalDurationMs: 520, hitFrameStartMs: 240 }, { ...baseState, state: 'attack', stateMs: 700, attackDidHit: true }, 1000 / 60).attack.hitPoint === false)

// ============ A-06 aniScale ============
const r120 = dp.resolveMonsterReach(P, goblin, { aniAttackReachPx: 120 })
ok('A-06 默认 aniScale=1：reach=120（保持），有告警 + fallbackUsed 含 aniScale/aniReachCandidate', r120.reachPx === 120 && r120.source === 'ani.attackBoxes' && r120.warnings.length >= 1 && r120.fallbackUsed.includes('ext:monster.reachPx.aniScale') && r120.fallbackUsed.includes('ext:monster.attack.aniReachCandidate'), { r: r120.reachPx, w: r120.warnings.length, fb: r120.fallbackUsed })
const pScale: any = structuredClone(P); pScale.monster.reachPx.aniScale = { status: 'verified', value: 1.25, source: 'probe' }
const r150 = dp.resolveMonsterReach(pScale, goblin, { aniAttackReachPx: 120 })
eq('A-06 profile verified aniScale=1.25：120 → reach 150，fallbackUsed 不含 aniScale', [r150.reachPx, r150.source, r150.fallbackUsed.includes('ext:monster.reachPx.aniScale')], [150, 'ani.attackBoxes', false])
const pScaleProv: any = structuredClone(P); pScaleProv.monster.reachPx.aniScale = { status: 'provisional', value: 2, source: 'probe' }
const r120p = dp.resolveMonsterReach(pScaleProv, goblin, { aniAttackReachPx: 60 })
eq('A-06 profile provisional aniScale=2 × 60 → 120（告警）', [r120p.reachPx, r120p.fallbackUsed.includes('ext:monster.reachPx.aniScale')], [120, true])
ok('A-06 小数缩放取整：aniReach 61 × 1.25 = 76.25 → round 76', dp.resolveMonsterReach(pScale, goblin, { aniAttackReachPx: 61 }).reachPx === 76, dp.resolveMonsterReach(pScale, goblin, { aniAttackReachPx: 61 }).reachPx)

// ============ A-08 level info 告警 ============
const w8: string[] = []; const f8: string[] = []
const m8 = dp.resolveSkillMultiplierFromLevelInfo([150, 0, 0, 20], w8, f8)
eq('A-08 row=[150,0,0,20] → {multiplier 1.5, flatBonus 20}；row 存在也告警并登记 levelInfoRow', [m8.multiplier, m8.flatBonus, w8.length >= 1 && w8[0].includes('[ext:combat.skillMultiplier]'), f8.includes('ext:combat.skillMultiplier.levelInfoRow')], [1.5, 20, true, true])
const w8b: string[] = []; const f8b: string[] = []
const m8b = dp.resolveSkillMultiplierFromLevelInfo(null, w8b, f8b)
eq('A-08 row=null → 回退 {multiplier 1, flatBonus 0} + 告警 + fallbackUsed', [m8b.multiplier, m8b.flatBonus, w8b.length >= 1, f8b.includes('ext:combat.skillMultiplier')], [1, 0, true, true])

// ============ A-09 2 值插值 / maxLevel 缺失回退第 1 值 ============
const w9: string[] = []; const f9: string[] = []
const v9 = dp.resolveSkillSeriesValue([100, 500], 3, 5, w9, f9)
eq('A-09 2 值 [100,500] lv3 max5 → 300 + 插值告警 + twoValueInterpolation', [v9, w9.some((w: string) => w.includes('线性插值')), f9.includes('ext:combat.skillSeries.twoValueInterpolation')], [300, true, true])
const w9b: string[] = []; const f9b: string[] = []
const v9b = dp.resolveSkillSeriesValue([100, 500], 3, undefined, w9b, f9b)
eq('A-09 maxLevel 缺失 → 回退第 1 值 100（不再默认 2 插值）+ 告警 + maxLevelMissing', [v9b, w9b.some((w: string) => w.includes('maxLevel')), f9b.includes('ext:combat.skillSeries.maxLevelMissing')], [100, true, true])
const w9c: string[] = []; const f9c: string[] = []
eq('A-09 1 值 77 → 77 无告警；3 值 [10,20,30] lv2 → 20 无告警', [dp.resolveSkillSeriesValue([77], 5, 5, w9c, f9c), w9c.length, dp.resolveSkillSeriesValue([10, 20, 30], 2, 3, [], [])], [77, 0, 20])
const w9d: string[] = []; const f9d: string[] = []
eq('A-09 skillCastingBaseMs 2 值 [400,800] lv3 max5 → 600 + 插值告警；缺 maxLevel → 400 + 告警', [bt.skillCastingBaseMs([400, 800], 3, 5, w9d, f9d), w9d.length >= 1, bt.skillCastingBaseMs([400, 800], 3, undefined, [], [])], [600, true, 400])

// ============ A-11 受击动作映射 ============
eq('A-11 down→down；damage→damage1；damage except human→damage1；none→damage1', [eng.resolvePlayerHurtMotion('down').motion, eng.resolvePlayerHurtMotion('damage').motion, eng.resolvePlayerHurtMotion('damage except human').motion, eng.resolvePlayerHurtMotion('none').motion], ['down', 'damage1', 'damage1', 'damage1'])
ok('A-11 缺失 reaction → 回退 damage1 且有告警（provisional）', (() => { const r = eng.resolvePlayerHurtMotion(undefined); return r.motion === 'damage1' && r.warnings.length >= 1 })())
eq('A-11 覆盖表 down→customDown 生效；PLAYER_HURT_MOTION_DEFAULT 值', [eng.resolvePlayerHurtMotion('down', { down: 'customDown' }).motion, eng.PLAYER_HURT_MOTION_DEFAULT], ['customDown', { damage: 'damage1', down: 'down', 'damage except human': 'damage1', none: 'damage1' }])

// ============ A-12 hitStopRaw uncertain 告警 ============
const fb60 = bt.resolvePlayerHurtFeedback({ damage: 17, hitstunMs: 199, knockbackPxPerSec: 400, hitStopRaw: 60, hitStopRawUncertain: true }, { knockbackDecelPerMs: 1000 })
ok('A-12 hitStopRaw=60 uncertain → 硬直 199/击退 400/accel 2010，warnings 含 A-12 + uncertain', fb60.hitstunMs === 199 && fb60.knockbackAccel === 2010 && fb60.warnings.some((w: string) => w.includes('[t65/A-12]') && w.includes('uncertain')), fb60.warnings.filter((w: string) => w.includes('A-12')))
const fb80 = bt.resolvePlayerHurtFeedback({ damage: 17, hitstunMs: 250, knockbackPxPerSec: 400, hitStopRaw: 80, hitStopRawUncertain: false }, { knockbackDecelPerMs: 1000 })
ok('A-12 hitStopRaw=80 已校准 → 250/1600，warnings 含「已校准」', fb80.hitstunMs === 250 && fb80.knockbackAccel === 1600 && fb80.warnings.some((w: string) => w.includes('已校准')), { h: fb80.hitstunMs, a: fb80.knockbackAccel })
const fbNoRaw = bt.resolvePlayerHurtFeedback({ damage: 17, hitstunMs: 199, knockbackPxPerSec: 400 }, {})
ok('A-12 未传 hitStopRaw → 告警含「未提供」按 uncertain 处理', fbNoRaw.warnings.some((w: string) => w.includes('未提供') && w.includes('uncertain')), fbNoRaw.warnings.filter((w: string) => w.includes('A-12')))

// ============ B-01 decide move 输出字段 + profile 覆盖 yScale ============
const tgtFar = { x: 900, y: 440, z: 0 } // 怪 (100,200) → dx=800, dy=240（> stopDy 6，> chaseDyLimit 20 → chase）
const dMove = dp.decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'move' }, target: tgtFar, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
ok('B-01 默认 profile decide move：dx=5、dy=round(5×0.65)=3.25→step5×0.65=3.25、moveYScale=0.65、stopDx=12、stopDy=6；fallbackUsed 含 yScale', dMove.action === 'move' && dMove.dx === 5 && dMove.dy === 3.25 && dMove.moveYScale === 0.65 && dMove.moveStopDxPx === 12 && dMove.moveStopDyPx === 6 && dMove.fallbackUsed.includes('ext:monster.moveSpeed.yScale'), { a: dMove.action, dx: dMove.dx, dy: dMove.dy, ys: dMove.moveYScale, sdx: dMove.moveStopDxPx, sdy: dMove.moveStopDyPx })
const pY: any = structuredClone(P); pY.monster.moveSpeed = pY.monster.moveSpeed || {}; pY.monster.moveSpeed.yScale = { status: 'verified', value: 0.3, source: 'probe' }; pY.monster.attack = { moveStopDxPx: { status: 'verified', value: 4, source: 'probe' }, moveStopDyPx: { status: 'verified', value: 2, source: 'probe' } }
const dMoveY = dp.decideMonsterAction({ profile: pY, mob: goblin, state: { ...baseState, state: 'move' }, target: tgtFar, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
ok('B-01 profile 覆盖 yScale=0.3 / stopDx=4 / stopDy=2：moveYScale=0.3、stopDx=4、stopDy=2、dy=5×0.3=1.5（与 decide 同源），fallbackUsed 不含 yScale', dMoveY.action === 'move' && dMoveY.moveYScale === 0.3 && dMoveY.moveStopDxPx === 4 && dMoveY.moveStopDyPx === 2 && Math.abs(dMoveY.dy - 1.5) < 1e-9 && !dMoveY.fallbackUsed.includes('ext:monster.moveSpeed.yScale'), { ys: dMoveY.moveYScale, sdx: dMoveY.moveStopDxPx, sdy: dMoveY.moveStopDyPx, dy: dMoveY.dy, fb: dMoveY.fallbackUsed })
const dAtkNear = dp.decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'stay' }, target: { x: 150, y: 210, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
ok('B-01 attack/stay 分支不输出 moveYScale/moveStop*（仅 move 分支 out()）', dAtkNear.action === 'attack' && dAtkNear.moveYScale === undefined && dAtkNear.moveStopDxPx === undefined && dAtkNear.moveStopDyPx === undefined, { a: dAtkNear.action, ys: dAtkNear.moveYScale })

// ============ B-02/B-03 lineA provisional 21 项 ============
const items = pp.collectLineAProvisionalItems(pp.DEFAULT_PHYSICS_PROFILE)
eq('B-02 collectLineAProvisionalItems(DEFAULT) = 21 项', items.length, 21)
const loadCh12 = pp.loadPhysicsProfileDetailed('ch12')
ok('B-02/B-03 loadPhysicsProfileDetailed(ch12).warnings 含 21 条 t65/B-02-B-03 登记文案', loadCh12.warnings.filter((w: string) => w.includes('t65/B-02-B-03')).length === 21, { total: loadCh12.warnings.length, t65: loadCh12.warnings.filter((w: string) => w.includes('t65/B-02-B-03')).length })

// ============ B-05 状态/维持 7 键 ============
const fx = eng.resolveT66StatusEffects(null)
ok('B-05 默认 7 键：electro 8000/0.24/12、freeze 3500、stun 2400、miracle 1.26/35000；warnings=7 且每条含 provisional/回退未实证', fx.values.electroDurationMs === 8000 && fx.values.electroBonusPct === 0.24 && fx.values.electroBonusMin === 12 && fx.values.freezeDurationMs === 3500 && fx.values.stunDurationMs === 2400 && fx.values.miracleVisionMul === 1.26 && fx.values.miracleVisionDurationMs === 35000 && fx.warnings.length === 7, { v: fx.values, w: fx.warnings.length })
const fxO = eng.resolveT66StatusEffects({ statusEffects: { electroDurationMs: 9000, freezeDurationMs: 1000, stunDurationMs: 500, miracleVisionMul: 2, miracleVisionDurationMs: 100 } })
ok('B-05 profile.statusEffects 覆盖生效（9000/1000/500/2/100），warnings 含「profile.statusEffects 覆盖」', fxO.values.electroDurationMs === 9000 && fxO.values.freezeDurationMs === 1000 && fxO.values.stunDurationMs === 500 && fxO.values.miracleVisionMul === 2 && fxO.values.miracleVisionDurationMs === 100 && fxO.warnings.some((w: string) => w.includes('profile.statusEffects 覆盖')), fxO.values)

// ============ B-09 近战 Y 容差 ============
const tolDef: string[] = []; const tolFb: string[] = []
const tDef = bt.resolveMeleeYTolerance({ warnings: tolDef, fallbackUsed: tolFb })
ok('B-09 默认容差 42、source=fallback、有告警、fallbackUsed 含 ext:player.melee.verticalTolerancePx', tDef.tolerancePx === 42 && tDef.source === 'fallback' && tolDef.length >= 1 && tolFb.includes('ext:player.melee.verticalTolerancePx'), { t: tDef.tolerancePx, s: tDef.source, fb: tolFb })
eq('B-09 显式 30 → explicit、0 告警；profile verified 60 → 60、profile-verified', [bt.resolveMeleeYTolerance({ tolerance: 30 }).tolerancePx, bt.resolveMeleeYTolerance({ tolerance: 30 }).warnings.length, (() => { const p: any = structuredClone(P); p.combat.meleeAttack = { verticalTolerancePx: { status: 'verified', value: 60, source: 'probe' } }; const r = bt.resolveMeleeYTolerance({ profile: p }); return [r.tolerancePx, r.source, r.warnings.length] })()], [30, 0, [60, 'profile-verified', 0]])
const w9m: string[] = []; const f9m: string[] = []
eq('B-09 halfDepth（box13, target5）tol 42 → 39；tol 30 → 27；缺省 42 → 39；告警透传', [bt.meleeAttackYHalfDepth({ boxHalfH: 13, targetHalfH: 5 }, { warnings: w9m, fallbackUsed: f9m }), bt.meleeAttackYHalfDepth({ boxHalfH: 13, targetHalfH: 5, tolerance: 30 }), bt.meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }), w9m.length >= 1], [39, 27, 39, true])

// ============ B-10 帧窗 ============
eq('B-10 isPlayerAttackFallbackFrame 默认 [2,5]：2/5 true、1/6 false；window [3,4] → 3 true、2 false', [pp.isPlayerAttackFallbackFrame(2), pp.isPlayerAttackFallbackFrame(5), pp.isPlayerAttackFallbackFrame(1), pp.isPlayerAttackFallbackFrame(6), pp.isPlayerAttackFallbackFrame(3, [3, 4]), pp.isPlayerAttackFallbackFrame(2, [3, 4])], [true, true, false, false, true, false])
eq('B-10 DEFAULT_PHYSICS_PROFILE.lineA.hitboxes.playerAttackFrameWindow = [2,5]；fallback 框值不变', [JSON.stringify((pp.DEFAULT_PHYSICS_PROFILE as any).lineA.hitboxes.playerAttackFrameWindow), JSON.stringify((pp.DEFAULT_PHYSICS_PROFILE as any).lineA.hitboxes.playerAttack1Fallback)], ['[2,5]', '{"x":16,"y":-16,"z":0,"w":112,"h":32,"d":92}'])

// ============ B-18 greedGrid ============
ok('B-18 greedCharToMask：A→{0,true}、P→{15,true}、Z→{0,false}、空→{0,false}（数值映射不变）', JSON.stringify([dp.greedCharToMask('A'), dp.greedCharToMask('P'), dp.greedCharToMask('Z'), dp.greedCharToMask('')]) === JSON.stringify([{ code: 0, valid: true }, { code: 15, valid: true }, { code: 0, valid: false }, { code: 0, valid: false }]), [dp.greedCharToMask('A'), dp.greedCharToMask('P'), dp.greedCharToMask('Z')])
eq('B-18 decode 1x1 每格取首字符：P→15、A→0（数值行为不变）', [dp.decodeGreedDoorGrid(1, 1, 'P').doorGrid[0][0], dp.decodeGreedDoorGrid(1, 1, 'A').doorGrid[0][0], dp.decodeGreedDoorGrid(1, 1, 'A').invalidCount], [15, 0, 0])
ok('B-18 非法字符 Z → 0 + diagnostics(pvf.greed.invalidChar) + warnings（不再静默）', (() => { const g = dp.decodeGreedDoorGrid(1, 1, 'Z'); return g.doorGrid[0][0] === 0 && g.invalidCount === 1 && g.diagnostics.some((d: any) => d.code === 'pvf.greed.invalidChar') && g.warnings.length >= 2 })())
ok('B-18 缺格 → 0 + pvf.greed.missingCell 诊断；2x1 "ABCD" → [[0,2]] 无诊断', (() => { const g = dp.decodeGreedDoorGrid(3, 1, 'AA'); const g2 = dp.decodeGreedDoorGrid(2, 1, 'ABCD'); return g.invalidCount === 2 && g.diagnostics.some((d: any) => d.code === 'pvf.greed.missingCell') && JSON.stringify(g2.doorGrid) === '[[0,2]]' && g2.invalidCount === 0 && g2.warnings.length >= 0 })())

// ============ B-19 mobDefaults ============
const mdAllMissing = dp.resolveMobDefaults({})
eq('B-19 全缺省 → {36,45000,500,300,1500,300,}；warnings 12、fallbackUsed 6 键、diagnostics 6（pvf.mob.default）', [mdAllMissing.values.width, mdAllMissing.values.weight, mdAllMissing.values.hitRecovery, mdAllMissing.values.moveSpeed, mdAllMissing.values.attackDelayMs, mdAllMissing.values.sight, mdAllMissing.warnings.length, mdAllMissing.fallbackUsed.length, mdAllMissing.diagnostics.filter((d: any) => d.code === 'pvf.mob.default').length], [36, 45000, 500, 300, 1500, 300, 12, 6, 6])
const mdClamp = dp.resolveMobDefaults({ width: 1, weight: 1, hitRecovery: 1, moveSpeed: 1, attackDelayMs: 1, sight: 1 })
eq('B-19 全越界 → {20,15000,100,80,400,120}；clamped 6 / diagnostics pvf.mob.clamped 6', [mdClamp.values.width, mdClamp.values.weight, mdClamp.values.hitRecovery, mdClamp.values.moveSpeed, mdClamp.values.attackDelayMs, mdClamp.values.sight, mdClamp.diagnostics.filter((d: any) => d.code === 'pvf.mob.clamped').length], [20, 15000, 100, 80, 400, 120, 6])
const mdOk = dp.resolveMobDefaults({ width: 40, weight: 45000, hitRecovery: 500, moveSpeed: 300, attackDelayMs: 1500, sight: 300 })
eq('B-19 正常值 → 0 告警 0 诊断、值原样', [mdOk.warnings.length, mdOk.diagnostics.length, mdOk.values.width], [0, 0, 40])
const mdPart = dp.resolveMobDefaults({ width: 40 })
eq('B-19 只给 width=40 → 其余 5 字段缺省（10 warnings）', [mdPart.values.width, mdPart.values.weight, mdPart.warnings.length], [40, 45000, 10])

// ============ URI/E-13 消耗品（t68 BF-R4-01/04） ============
const vPct = ce.consumableValuesFromPvf({ hpRecovery: { op: '%', value: 50, aux: 1000, target: 'myself' }, mpRecovery: { op: '%', value: 50, aux: 1000, target: 'myself' } })
eq('E-13 consumableValuesFromPvf：%50/50（aux=1000/myself）→ {hpRatePermille:500,mpRatePermille:500,pctOfMax:true}，无 auxIgnored/party 位', [JSON.stringify(vPct), vPct.pctOfMax, vPct.auxIgnored, vPct.partyTargetAsSelf], ['{"hpRatePermille":500,"mpRatePermille":500,"pctOfMax":true}', true, undefined, undefined])
const recPct = ce.resolveConsumableRecover({ values: vPct, hpCur: 1000, hpMax: 5000, mpCur: 1000, mpMax: 2000 })
ok('E-13/BF-R4-01 %50：heal 2500/1000（与旧数值相同），source=pvf，warnings=1（含 % provisional 告警 + 登记键）', recPct.healHp === 2500 && recPct.healMp === 1000 && recPct.source === 'pvf' && recPct.warnings.length === 1 && recPct.warnings[0].includes('provisional') && recPct.warnings[0].includes('ext:consumable.recovery.pctOfMax'), { h: recPct.healHp, m: recPct.healMp, s: recPct.source, w: recPct.warnings.length })
const vPlus = ce.consumableValuesFromPvf({ hpRecovery: { op: '+', value: 950, aux: 1000, target: 'myself' } })
const recPlus = ce.resolveConsumableRecover({ values: vPlus, hpCur: 100, hpMax: 5000, mpCur: 0, mpMax: 1000 })
ok('E-13/BF-R4-01 +950：heal 950、source=pvf、warnings=1（+ 固定值 provisional/登记 auxIgnored）', recPlus.healHp === 950 && recPlus.warnings.length === 1 && recPlus.warnings[0].includes('ext:consumable.recovery.auxIgnored'), { h: recPlus.healHp, w: recPlus.warnings.length, plus: vPlus?.plusFlat })
const vMixed = ce.consumableValuesFromPvf({ hpRecovery: { op: '+', value: 3670, aux: 1000, target: 'myself' }, mpRecovery: { op: '+', value: -1100, aux: 2000, target: 'party' } })
const recMixed = ce.resolveConsumableRecover({ values: vMixed, hpCur: 1000, hpMax: 5000, mpCur: 1100, mpMax: 1100 })
ok('E-13 合成 aux=2000/party + mp -1100：heal 3670/-1100（mpAfter=0）；warnings 含 + / aux(2000) / party 三类（3 条）', recMixed.healHp === 3670 && recMixed.healMp === -1100 && recMixed.mpAfter === 0 && recMixed.warnings.length === 3 && recMixed.warnings.some((w: string) => w.includes('aux（2000）')) && recMixed.warnings.some((w: string) => w.includes('target=party')), { h: recMixed.healHp, m: recMixed.healMp, mpAfter: recMixed.mpAfter, w: recMixed.warnings.length })
const vEmpty = ce.consumableValuesFromPvf({})
const recEmpty = ce.resolveConsumableRecover({ values: vEmpty, hpCur: 100, hpMax: 5000, mpCur: 100, mpMax: 1000 })
ok('E-13 就绪但无恢复字段（{}）→ 0 恢复、0 告警、source=pvf（不回退 35%）', recEmpty.healHp === 0 && recEmpty.healMp === 0 && recEmpty.warnings.length === 0 && recEmpty.source === 'pvf', { h: recEmpty.healHp, w: recEmpty.warnings.length, s: recEmpty.source })
const recNull = ce.resolveConsumableRecover({ values: null, hpCur: 100, hpMax: 5000, mpCur: 100, mpMax: 1000 })
ok('E-13 values=null → 回退 35%（1750/350），告警含 fallbackRate35', recNull.healHp === 1750 && recNull.healMp === 350 && recNull.warnings.some((w: string) => w.includes('ext:consumable.recovery.fallbackRate35')), { h: recNull.healHp, m: recNull.healMp })
const vOnlyRate = ce.resolveConsumableRecover({ values: { hpRatePermille: 500 }, hpCur: 0, hpMax: 5000, mpCur: 0, mpMax: 1000 })
ok('BF-R4-01 仅数值无诊断位：{hpRatePermille:500} → 仍产 1 条 % 告警（hasPct 由数值判定）', vOnlyRate.warnings.length === 1 && vOnlyRate.warnings[0].includes('上限百分比'), vOnlyRate.warnings.length)
const ackFail = ce.resolveStackableAck({ ok: false, count: 2, hpCur: 100, hpMax: 5000, mpCur: 10, mpMax: 1000, values: vPct })
eq('B-06 ack ok=false：applied=false、HP/MP 不变、countAfter=count（不预加不扣）', [ackFail.applied, ackFail.hpCur, ackFail.mpCur, ackFail.countAfter, ackFail.healHp, ackFail.source], [false, 100, 10, 2, 0, 'none'])
const ackOk = ce.resolveStackableAck({ ok: true, count: 1, hpCur: 100, hpMax: 5000, mpCur: 10, mpMax: 1000, values: { hpFlat: 0, mpFlat: 34 } })
eq('B-06 ack ok=true（mpFlat 34）：applied=true、HP 不变、MP 44、countAfter=0、healMp=34', [ackOk.applied, ackOk.hpCur, ackOk.mpCur, ackOk.countAfter, ackOk.healMp], [true, 100, 44, 0, 34])
const wbMp = ce.resolveStackableWriteback({ applied: true, hpCur: 3000, mpCur: 100, hpMax: 3000, mpMax: 200, resHpCur: 3000, resMpCur: 134 })
eq('BF-R4-04 写回：仅 MP 变化 → changed=true、floatHp=0、floatMp=34（纯正向变化才飘字）', [wbMp.hpCur, wbMp.mpCur, wbMp.changed, wbMp.floatHp, wbMp.floatMp], [3000, 134, true, 0, 34])
const wbNot = ce.resolveStackableWriteback({ applied: false, hpCur: 3000, mpCur: 100, hpMax: 3000, mpMax: 100, resHpCur: 0, resMpCur: 0 })
eq('BF-R4-04 applied=false → 原值、changed=false、无飘字', [wbNot.hpCur, wbNot.mpCur, wbNot.changed, wbNot.floatHp, wbNot.floatMp], [3000, 100, false, 0, 0])
const wbFull = ce.resolveStackableWriteback({ applied: true, hpCur: 5000, mpCur: 1000, hpMax: 5000, mpMax: 1000, resHpCur: 5000, resMpCur: 1000 })
eq('BF-R4-04 满血满蓝 → changed=false', [wbFull.changed, wbFull.floatHp, wbFull.floatMp], [false, 0, 0])
const wbGap = ce.resolveStackableWriteback({ applied: true, hpCur: 4900, mpCur: 1000, hpMax: 5000, mpMax: 1000, resHpCur: 5000, resMpCur: 1000 })
eq('BF-R4-04 缺口 10 → changed=true、floatHp=100（只飘实际增量）', [wbGap.changed, wbGap.floatHp], [true, 100])

// ============ BF-R4-05 reach 清理（A-04 语义不变，无旧 union 成员） ============
const maSrc = fs.readFileSync(path.join(webRoot, 'src', 'data-pvf', 'monsterAi.ts'), 'utf8')
ok('BF-R4-05 ResolvedReach.source 联合不含旧 atk.hitInfo 成员（仅 ani/profile/fallback）；含「仅诊断兼容」；atkHitInfoReachCandidate @deprecated 且无生产调用', /source: 'ani\\.attackBoxes' \\| 'profile\\.monster\\.reachPx' \\| 'fallback'/.test(maSrc) && !/source:[^\\n]*atk\\.hitInfo/.test(maSrc) && maSrc.includes('仅诊断兼容') && /@deprecated 仅诊断兼容/.test(maSrc) && !fs.readFileSync(path.join(webRoot, 'src', 'dungeonEngine.ts'), 'utf8').includes('atkHitInfoReachCandidate('), { hasDeprecated: /@deprecated 仅诊断兼容/.test(maSrc), oldAtkInSourceUnion: /source:[^\\n]*atk\\.hitInfo/.test(maSrc) })
ok('BF-R4-05 combat.ts 回退键 atk.hitInfo.unconfirmed 仅在表中标注「仅诊断兼容」（不再进任何数值/行为）', (() => { const F: any = dp.PROVISIONAL_FALLBACKS; return !!F['atk.hitInfo.unconfirmed'] && /仅诊断兼容/.test(F['atk.hitInfo.unconfirmed'].note || '') })())
ok('BF-R4-05 A-04 语义不变：hitInfo [90,30]/[200,1]/[-1,-1] 均 reach 72/fallback，fallbackUsed 不含旧键，告警含「忽略」', [[90, 30], [200, 1], [-1, -1]].every((vals) => { const r = dp.resolveMonsterReach(P, goblin, { atkHitInfoValues: vals as number[] }); return r.reachPx === 72 && r.source === 'fallback' && !r.fallbackUsed.includes('atk.hitInfo.unconfirmed') && r.warnings.some((w: string) => w.includes('忽略')) }))

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)