// t44 S_B 独立复核：战斗问题 5 项数值探针（直接导入产品源码的纯函数/解析器，不引用 tests/battle 的断言与夹具代码）。
// 覆盖：玩家攻速/施放缩放与动作时长（battleTiming）、怪物 attackSpeedScale/reach/单侧攻击盒/容差与半深、[fixed] 解析、受击反馈。
// 运行：cd web-client; node --experimental-transform-types --import ./scripts/verify-integration/ts-resolve-hook.mjs scripts/verify-integration/battle-feel-probe.ts --json out.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const bt = await import('../../src/data/battleTiming.ts')
const dp = await import('../../src/data-pvf/index.ts')
const {
  resolvePlayerSpeedScale, scaledDurationMs, scaledStepMs, aniActionDurationMs, resolveBasicAttackTiming,
  skillCastingBaseMs, resolveSkillActionTiming, mobAttackBoxAt, resolvePlayerHurtFeedback,
  monsterAttackBoxHalfDepth, resolveComboWindowMs, PLAYER_MELEE_VERTICAL_TOLERANCE_PX, meleeAttackYHalfDepth,
} = bt
const { A12_BASELINE_PROFILE: P, parseMobScript, parseChrScript, parseAniScript, parseMapMonsterDataLine, parseMapMonsterSection,
  decideMonsterAction, resolveMonsterProgression, resolveMonsterReach, resolveMobHurtDims, resolvePlayerHurtDims } = dp

const results: Array<{ name: string; ok: boolean; got?: unknown; want?: unknown }> = []
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)}${ok ? '' : ` want=${JSON.stringify(want)}`}`) }
const ok = (name: string, cond: boolean, got?: unknown) => { results.push({ name, ok: cond, got }); console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` got=${JSON.stringify(got)}`}`) }

const FIX = (n: string) => path.join(webRoot, 'tests', 'data-pvf', 'fixtures', n)
const GO = (n: number) => Math.round(n * 1000) / 1000

// ================= A. 玩家攻速/施放 + 动作时长（battleTiming） =================
const a850 = resolvePlayerSpeedScale(850, 'attack')
eq('A1 玩家攻速 850‰ → scale 0.85（不 fallback）', [a850.permille, GO(a850.scale), a850.fellBack], [850, 0.85, false])
ok('A2 有效攻速被消费时也输出 provisional 告警（BF-R1-06）', a850.warnings.length === 1 && /provisional/.test(a850.warnings[0]), a850.warnings)
const aMiss = resolvePlayerSpeedScale(undefined, 'attack')
eq('A3 攻速缺失 → 回退 1000/scale=1 并告警（不回退 A12 常数）', [aMiss.permille, aMiss.scale, aMiss.fellBack, aMiss.warnings.length >= 1], [1000, 1, true, true])
const c700 = resolvePlayerSpeedScale(700, 'cast')
eq('A4 施放 700‰ → scale 0.7（告警含 cast speed）', [GO(c700.scale), /cast speed/.test(c700.warnings[0] || '')], [0.7, true])
eq('A5 scaledDurationMs(600,0.85)=706 / (550,0.85)=647（时长 ÷scale）', [scaledDurationMs(600, 0.85), scaledDurationMs(550, 0.85)], [706, 647])
ok('A6 scaledStepMs(16.6667,0.85)=14.1667（动作时钟按 scale 缩放，BF-R1-02 同一口径）', Math.abs(scaledStepMs(16.6667, 0.85) - 14.1667) < 0.01, scaledStepMs(16.6667, 0.85))

const sw3 = parseAniScript('character/swordman/animation/attack3.ani', new Uint8Array(fs.readFileSync(FIX('swordman-attack3.ani.bin')))).ani
const gun1 = parseAniScript('character/gunner/animation/attack1.ani', new Uint8Array(fs.readFileSync(FIX('gunner-attack1.ani.bin')))).ani
const sw3Dur = aniActionDurationMs(sw3)
const gun1Dur = aniActionDurationMs(gun1)
ok('A7 .ani 动作基时长 = 帧 delay 累加（剑士 attack3 = 550ms，无哨兵帧）', sw3Dur?.durationMs === 550 && sw3Dur?.sentinelMs === 0, sw3Dur)
ok('A8 哨兵帧排除（枪手 attack1 帧总 10200 → 动作基 200ms + 哨兵 10000ms）', gun1Dur?.durationMs === 200 && gun1Dur?.sentinelMs === 10000, gun1Dur)

const t3 = resolveBasicAttackTiming({ motion: 'attack3', ani: sw3, attackSpeed: 850, isGunner: false })
eq('A9 剑士 attack3 @850：基 550ms → 墙钟 647ms（baseSource ani，actionScale 0.85）', [t3.baseMs, t3.durationMs, t3.baseSource, t3.attackScale], [550, 647, 'ani', 0.85])
const tf = resolveBasicAttackTiming({ motion: 'attack1', ani: null, attackSpeed: 850, isGunner: false })
eq('A10 .ani 未就绪回退旧 web 值（attack1 240ms，provisional 告警）', [tf.baseMs, tf.durationMs, tf.baseSource, tf.fellBack, tf.warnings.some((w: string) => /provisional/.test(w))], [240, 282, 'fallback', true, true])
const tg = resolveBasicAttackTiming({ motion: 'attack1', ani: gun1, attackSpeed: 1000, isGunner: true, weaponKey: 'hcan' })
eq('A11 枪手手炮 attack1 @1000：基 200ms（哨兵 10000 排除）', [tg.baseMs, tg.durationMs, tg.sentinelMs], [200, 200, 10000])
const tg2 = resolveBasicAttackTiming({ motion: 'attack1', ani: null, attackSpeed: 1000, isGunner: true, weaponKey: 'hcan' })
ok('A12 枪手手炮 attack1shootdown 回退：无 ani 时 attack1 回退 240（实为 attack1 通用回退）', tg2.baseMs === 240, tg2.baseMs)
const tfShoot = resolveBasicAttackTiming({ motion: 'attack1shootdown', ani: undefined, attackSpeed: 1000, isGunner: true, weaponKey: 'hcan' })
eq('A13 枪手手炮 attack1shootdown 回退 310', tfShoot.baseMs, 310)
const ts3 = resolveSkillActionTiming({ castingTimeMs: [800], level: 1, maxLevel: 5, attackSpeed: 850, castSpeed: 700 })
eq('A14 技能读条 .skl casting 800ms @施放 700 → 1143ms（actionScale=0.7, castSource skl）', [ts3.castMs, GO(ts3.actionScale), ts3.castSource], [1143, 0.7, 'skl'])
const tsN = resolveSkillActionTiming({ castingTimeMs: null, level: 1, attackSpeed: 850, castSpeed: 700 })
eq('A15 无 [casting time] 技能 → 动作时钟按攻速 scale 0.85（castMs=0）', [tsN.castMs, GO(tsN.actionScale), tsN.castSource], [0, 0.85, 'none'])
eq('A16 skillCastingBaseMs 语义：单值 / 两值线性 / 多值按等级', [skillCastingBaseMs([500], 3, 5), skillCastingBaseMs([400, 800], 5, 5), skillCastingBaseMs([300, 400, 500, 600], 3, 4)], [500, 800, 500])
eq('A17 连段窗口 = 缩放后墙钟 + 250ms 容差：706→956（BF-R1-03）', [resolveComboWindowMs(706), resolveComboWindowMs(600 / 0.85) > 600 / 0.85], [956, true])

// ================= B. 怪物 attackSpeedScale / reach / 单侧朝向 / 容差 =================
const goblin = parseMobScript(fs.readFileSync(FIX('goblin.mob.txt'), 'utf8'), 'monster/goblin/goblin.mob')
ok('B1 .mob 解析（真实夹具）：attackSpeed=400、width=40、depth=10、hitRecovery=500、moveSpeed=300、attackDelayMs=1500', goblin.attackSpeed === 400 && goblin.width === 40 && goblin.depth === 10 && goblin.hitRecovery === 500 && goblin.moveSpeed === 300 && goblin.attackDelayMs === 1500, { attackSpeed: goblin.attackSpeed, width: goblin.width, depth: goblin.depth, hitRecovery: goblin.hitRecovery, moveSpeed: goblin.moveSpeed, attackDelayMs: goblin.attackDelayMs })
const prog = resolveMonsterProgression(P, goblin)
eq('B2 攻速 scale = 400/1000 = 0.4（source=mob），移动 = 300×toPxPerSec', [prog.attackSpeedScale, prog.attackSpeedSource, prog.moveSpeedPxPerSec, prog.moveSpeedSource, prog.attackDelayMs], [0.4, 'mob', 300, 'mob', 1500])
const prog1000 = resolveMonsterProgression(P, { ...goblin, attackSpeed: 1000 })
eq('B3 攻速 1000‰ → scale 1', [prog1000.attackSpeedScale, prog1000.attackSpeedSource], [1, 'mob'])
const progMiss = resolveMonsterProgression(P, { ...goblin, attackSpeed: undefined })
ok('B4 攻速缺失 → 回退 1000（scale 1，告警、fallback）', progMiss.attackSpeedScale === 1 && progMiss.attackSpeedSource === 'fallback' && progMiss.warnings.some((w: string) => /attackSpeed/.test(w)), { scale: progMiss.attackSpeedScale, src: progMiss.attackSpeedSource })

const reachAni = resolveMonsterReach(P, goblin, { aniAttackReachPx: 120 })
eq('B5 reach 链：.ani 攻击框优先（120）', [reachAni.reachPx, reachAni.source], [120, 'ani.attackBoxes'])
// t61/A-04（2027-01-01 15:xx 起）：resolveMonsterReach 不再采用 .atk [hit info] 首正数作攻击距离（两数值含义未确认），
// 传入 atkHitInfoValues 仅追加诊断告警；A12 profile 的 monster.reachPx.melee/ranged 为 unverified(null) → 回退默认 72/180。
const reachAtk = resolveMonsterReach(P, goblin, { atkHitInfoValues: [90, 30] })
eq('B6（A-04）reach 链：.atk [hit info] 不再当 reach → 回退 72 / source=fallback（不是 90）', [reachAtk.reachPx, reachAtk.source], [72, 'fallback'])
ok('B6a（A-04）.atk [hit info] 被忽略时输出诊断告警（含「忽略 .atk [hit info]」）', reachAtk.warnings.some((w: string) => w.includes('忽略 .atk [hit info]')), reachAtk.warnings)
ok('B6b（A-04）传入与不传 atkHitInfoValues 的 reach 结果一致（说明未参与计算）', reachAtk.reachPx === resolveMonsterReach(P, goblin, {}).reachPx, { withAtk: reachAtk.reachPx, without: resolveMonsterReach(P, goblin, {}).reachPx })
const reachRanged = resolveMonsterReach(P, { ...goblin, isRanged: true }, { atkHitInfoValues: [300, 120] })
eq('B6c（A-04）远程 isRanged=true：.atk [hit info] 仍忽略 → 回退 180 / source=fallback', [reachRanged.reachPx, reachRanged.source], [180, 'fallback'])
const reachProf = resolveMonsterReach(P, goblin, {})
ok('B7 reach 链：无 ani/atk → profile/fallback（记录值）', reachProf.reachPx > 0 && (reachProf.source === 'profile.monster.reachPx' || reachProf.source === 'fallback'), { reachPx: reachProf.reachPx, source: reachProf.source })

const baseState = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 100, y: 200, z: 0, facingLeft: false }
const dec = (mob: any, target: { x: number; y: number; z: number }, aniReach: number) => decideMonsterAction({ profile: P, mob, state: baseState as any, target, dtMs: 1000 / 60, reach: { aniAttackReachPx: aniReach }, rng: () => 0 })
const dA = dec(goblin, { x: 171, y: 200, z: 0 }, 72)
eq('B8 goblin(攻速400) 发起攻击：attack，windup=550ms / total=1300ms（base 220/520 ÷ 0.4），hitPoint=false', [dA.action, dA.attack?.windupMs, dA.attack?.totalMs, dA.attack?.baseWindupMs, dA.attack?.baseTotalMs, dA.attack?.hitPoint], ['attack', 550, 1300, 220, 520, false])
const d1000 = dec({ ...goblin, attackSpeed: 1000 }, { x: 171, y: 200, z: 0 }, 72)
eq('B9 同敌攻速 1000‰：windup=220 / total=520（缩放生效，攻速越高越短）', [d1000.action, d1000.attack?.windupMs, d1000.attack?.totalMs], ['attack', 220, 520])
const dMid = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 500 } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B10 攻击进行中 @500ms（< windup 550）：未到命中点', [dMid.action, dMid.attack?.hitPoint], ['attack', false])
const dMid2 = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 540 } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B11 攻击进行中 @stateMs=540 → elapsed 556.67 ≥ windup 550：本 tick hitPoint=true（A-05：不再要求 stateMs<windupMs）', [dMid2.action, dMid2.attack?.hitPoint], ['attack', true])
// t65/A-05（2027-01-01 17:xx 起，当前源 monsterAi.ts:454）：hitPoint = !s.attackDidHit && elapsed >= windupMs ——
// 旧条件 `stateMs < windupMs` 已移除：冻结/大步长跨过 windup 后，下一 tick 仍命中恰好一次（t59 R3-01 场景）。
const dMiss = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 560 } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B11b（A-05）综合征：stateMs=560 → elapsed 576.67 ≥ windup 550：hitPoint=true（跨过 windup 后不再丢命中）', [dMiss.action, dMiss.attack?.hitPoint], ['attack', true])
const dDone = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 560, attackDidHit: true } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B11c（A-05）已命中（attackDidHit=true）→ hitPoint=false（恰好一次）', [dDone.action, dDone.attack?.hitPoint], ['attack', false])
const dBigStep = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 0 } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B11d（A-05）大步长 dtMs=1000：elapsed 1000 ≥ windup 550 → 本 tick hitPoint=true', [dBigStep.action, dBigStep.attack?.hitPoint], ['attack', true])
// 单次决策序列模拟：dt=16.67 从 0 起逐 tick，直到命中一次后置 attackDidHit=true；预期恰好 1 次命中（不再有 10–28 死区式的问题）
let hitCount = 0
let stMs = 0
let didHit = false
for (let tick = 0; tick < 80; tick++) {
  const d = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: stMs, attackDidHit: didHit } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
  if (d.attack?.hitPoint === true && !didHit) { hitCount++; didHit = true }
  if (d.nextState === 'stay') break
  stMs = d.nextStateMs
}
eq('B11e（A-05）逐 tick 序列 @dt=16.67：windup 550 内命中恰好 1 次', hitCount, 1)
// 冻结 40 tick 场景：冻结期不调用 decide，调用方 stateMs 继续累计 dt；解冻后第一次 decide 仍应命中一次
const dAfterFreeze = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 40 * (1000 / 60), attackDidHit: false } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
eq('B11f（A-05）冻结 40 tick（stateMs=666.7，elapsed 683.3 ≥ windup 550）：解冻首 tick hitPoint=true（旧条件会漏）', [dAfterFreeze.action, dAfterFreeze.attack?.hitPoint], ['attack', true])
const dEnd = decideMonsterAction({ profile: P, mob: goblin, state: { ...baseState, state: 'attack', stateMs: 1300, attackDidHit: true } as any, target: { x: 171, y: 200, z: 0 }, dtMs: 1000 / 60, reach: { aniAttackReachPx: 72 }, rng: () => 0 })
ok('B12 攻击 @1300ms（≥ total 1300）：回 stay 并设冷却（attackDelay 1500/0.4×(0.75+0)=2812.5）', dEnd.nextState === 'stay' && dEnd.nextAiCooldownMs === 2812.5, { nextState: dEnd.nextState, cooldown: dEnd.nextAiCooldownMs })
const dT28 = dec(goblin, { x: 171, y: 228, z: 0 }, 72)
const dT29 = dec(goblin, { x: 171, y: 229, z: 0 }, 72)
eq('B13 发起攻 Y 容差：dy=28 → attack；dy=29 → 不 attack（move）', [dT28.action, dT29.action], ['attack', 'move'])
eq('B14 朝向：目标在右侧 → facingLeft=false；目标在左侧 → true', [dec(goblin, { x: 30, y: 200, z: 0 }, 72).facingLeft, dec(goblin, { x: 171, y: 200, z: 0 }, 72).facingLeft], [true, false])

// 单侧攻击盒
const rightBox = mobAttackBoxAt({ x: 100, y: 200, z: 0, facingLeft: false, reach: 120, halfDepth: 25, height: 76 })
const leftBox = mobAttackBoxAt({ x: 100, y: 200, z: 0, facingLeft: true, reach: 120, halfDepth: 25, height: 76 })
eq('B15 单侧攻击盒（面右）：x=100,w=120；y=175,h=50；d=76', [rightBox.x, rightBox.y, rightBox.w, rightBox.h, rightBox.d], [100, 175, 120, 50, 76])
eq('B16 单侧攻击盒（面左）：x=100-120=-20,w=120（不再左右对称）', [leftBox.x, leftBox.w], [-20, 120])
const hd = monsterAttackBoxHalfDepth({ mobHalfH: 5, playerHalfH: 5, verticalTolerancePx: 28 })
eq('B17 攻击盒 Y 半深同源（BF-R1-01）：max(5, 28+2-5)=25', hd, 25)
const plDims = resolvePlayerHurtDims(P, { width: 40, depth: 10 })
ok('B18 玩家 hurtbox 维度（.chr 40/10 → halfH 5）', plDims.halfH === 5, plDims)
const overlap = (a: { x: number; y: number; z: number; w: number; h: number; d: number }, b: any) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y && a.z < b.z + b.d && a.z + a.d > b.z
const playerBox = (px: number, py: number) => ({ x: Math.round(px) - plDims.halfW, y: Math.round(py) - plDims.halfH, z: 0, w: plDims.halfW * 2, h: plDims.halfH * 2, d: plDims.height })
const boxTol = (py: number, px: number, facingLeft = false) => mobAttackBoxAt({ x: 100, y: py, z: 0, facingLeft, reach: 72, halfDepth: hd, height: 76 })
ok('B19 |dy|=28 面右：攻击盒与玩家 hurtbox 重叠；面左（背对）不重叠', overlap(boxTol(200, 171), playerBox(171, 228)) === true && overlap(boxTol(200, 171, true), playerBox(171, 228)) === false, { right: overlap(boxTol(200, 171), playerBox(171, 228)), left: overlap(boxTol(200, 171, true), playerBox(171, 228)) })
ok('B20 旧 halfDepth=5 在 |dy|=28 时不相交（死区证据）', overlap(mobAttackBoxAt({ x: 100, y: 200, z: 0, facingLeft: false, reach: 72, halfDepth: 5, height: 76 }), playerBox(171, 228)) === false, true)

// 近战 Y 容差（t52 X 普攻）
eq('B21 玩家近战 Y 容差常量 = 42', PLAYER_MELEE_VERTICAL_TOLERANCE_PX, 42)
eq('B22 meleeAttackYHalfDepth({boxHalfH:16,targetHalfH:5})=39；{13,5}=39；{16,16}=28', [meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 5 }), meleeAttackYHalfDepth({ boxHalfH: 13, targetHalfH: 5 }), meleeAttackYHalfDepth({ boxHalfH: 16, targetHalfH: 16 })], [39, 39, 28])
const meleeHit = (dy: number) => { const atk = { x: 100, y: 300 - 39, z: 0, w: 100, h: 78, d: 92 }; const tgt = { x: 120, y: 300 + dy - 5, z: 0, w: 40, h: 10, d: 66 }; return overlap(atk, tgt) }
const dyHit: Record<number, boolean> = {}
for (const dy of [0, 20, 30, 40, 42, 43, 44, 50]) dyHit[dy] = meleeHit(dy)
eq('B23 独立重叠计算：|dy|≤43 命中（42 保证带，43 因 +2 取整余量命中），44/50 不命中（t53 O1 口径）', [dyHit[0], dyHit[30], dyHit[40], dyHit[42], dyHit[43], dyHit[44], dyHit[50]], [true, true, true, true, true, false, false])

// ================= C. [fixed] 解析 =================
const fixedLine = parseMapMonsterDataLine('5003 1 0 773 184 0 1 1 `[fixed]` `[normal]`', 3)
ok('C1 真实 .map 行解析：isFixed=true、tags 含 fixed/normal、role=0、x=773 y=184', !!fixedLine && fixedLine.isFixed === true && fixedLine.tags.includes('fixed') && fixedLine.tags.includes('normal') && fixedLine.role === 0 && fixedLine.x === 773 && fixedLine.y === 184, fixedLine)
const bossFixed = parseMapMonsterDataLine('5004 1 0 775 254 0 1 1 `[fixed]` `[boss]`', 4)
ok('C2 [fixed]+[boss]：isFixed=true、isBoss=true、role=3', !!bossFixed && bossFixed.isFixed && bossFixed.isBoss && bossFixed.role === 3, bossFixed)
const mapText = fs.readFileSync(FIX('map-b801.map.txt'), 'utf8')
const sec = parseMapMonsterSection(mapText)
ok('C3 .map 夹具 [monster] 段：rows 中 isFixed 计数 > 0，且与源码文本 [fixed] 行数一致', sec.rows.filter((r: any) => r.isFixed).length > 0 && sec.rows.filter((r: any) => r.isFixed).length === (mapText.match(/`\[fixed\]`/g) || []).length, { fixedRows: sec.rows.filter((r: any) => r.isFixed).length, rawFixed: (mapText.match(/`\[fixed\]`/g) || []).length })
const nonFixed = parseMapMonsterDataLine('100 0 1 300 200 0 0 0 `[normal]`', 0)
ok('C4 非 fixed 行 isFixed=false（对照组）', !!nonFixed && nonFixed.isFixed === false && nonFixed.role === 0, nonFixed && { isFixed: nonFixed.isFixed })

// ================= D. 受击反馈（玩家） =================
const fb = resolvePlayerHurtFeedback({ damage: 17, hitstunMs: 199, knockbackPxPerSec: 400 }, { knockbackDecelPerMs: 1000 })
eq('D1 玩家受击反馈：硬直 199ms / 击退 400px/s / accel trunc(1000×400/199)=2010 / provisional', [fb.hitstunMs, fb.knockbackMs, fb.knockbackAccel, fb.provisional], [199, 199, 2010, true])
const fb0 = resolvePlayerHurtFeedback({ damage: 17, hitstunMs: 0, knockbackPxPerSec: 0 }, {})
eq('D2 无伤害/无硬直 → 0/0/0', [fb0.hitstunMs, fb0.knockbackMs, fb0.knockbackAccel], [0, 0, 0])
const fbClamp = resolvePlayerHurtFeedback({ damage: 1, hitstunMs: 99999, knockbackPxPerSec: 400 }, {})
eq('D3 硬直上限 2000ms 钳制', fbClamp.hitstunMs, 2000)

// ================= E. 0x0E 帧框 hurtbox（数据侧） =================
const mobDimsNoAni = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth, floatingHeight: goblin.floatingHeight }, { down: false })
eq('E1 goblin 无 0x0E 帧框：halfW=22 halfH=5 height=76', [mobDimsNoAni.halfW, mobDimsNoAni.halfH, mobDimsNoAni.height], [22, 5, 76])
const mobDimsDown = resolveMobHurtDims(P, { width: goblin.width, depth: goblin.depth, floatingHeight: goblin.floatingHeight }, { down: true })
eq('E2 goblin 倒地 height=28', mobDimsDown.height, 28)

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)