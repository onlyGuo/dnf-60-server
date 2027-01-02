// 战斗/技能/怪物纯逻辑测试：computeDamage（provisional 系数、确定性与 rng 注入）、resolveCooldown/MP、
// decideMonsterAction（追逐/攻击/受击/死亡）、移动速度 px/s（不再 /260）、攻击距离回退链。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  computeDamage,
  resolveCoef,
  resolveCoefRange,
  resolveSkillSeriesValue,
  resolveSkillMultiplierFromLevelInfo,
  resolveCooldown,
  resolveMpCost,
  resolveMonsterReach,
  resolveMonsterProgression,
  resolveMonsterHitstunMs,
  computeMonsterMaxHp,
  computeMonsterAttackDamage,
  decideMonsterAction,
  parseMobScript,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE

test('PROVISIONAL_FALLBACKS 覆盖 fallback-policy.json.provisionalFallbacks 登记的全部 path（显式回退可追踪）', () => {
  const policy = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../docs/design/examples/fallback-policy.json', import.meta.url)), 'utf8'))
  const entries: Array<{ path: string }> = policy.provisionalFallbacks?.entries ?? []
  assert.ok(entries.length >= 15)
  for (const e of entries) {
    assert.ok(PROVISIONAL_FALLBACKS[e.path], `缺少回退表项 ${e.path}`)
    assert.ok(PROVISIONAL_FALLBACKS[e.path].source.length > 0, `${e.path} 缺来源`)
  }
})

test('resolveCoef：profile verified → 直用；unverified/null → 回退表 + 告警（不得当实证）', () => {
  const w: string[] = []
  const f: string[] = []
  const verified = resolveCoef('combat.crit.rate', { status: 'verified', value: 0.5, source: 'x' }, w, f)
  assert.equal(verified.value, 0.5)
  assert.equal(verified.status, 'verified')
  assert.equal(w.length, 0)

  const fb = resolveCoef('combat.crit.rate', P.combat?.crit?.rate, w, f)
  assert.equal(fb.status, 'fallback')
  assert.equal(fb.value, 0.28)
  assert.ok(w.some((x) => x.includes('非 PC 实证')))
  assert.ok(f.includes('combat.crit.rate'))
})

test('resolveSkillMultiplierFromLevelInfo：[攻击力% 与 攻击力+] → 倍率/固定加值；缺行回退 1/0', () => {
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([100, 350, 100, 25]), { multiplier: 1, flatBonus: 25 })
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([860, 1167, 100, 215]), { multiplier: 8.6, flatBonus: 215 })
  const w: string[] = []
  const f: string[] = []
  const none = resolveSkillMultiplierFromLevelInfo(null, w, f)
  assert.deepEqual(none, { multiplier: 1, flatBonus: 0 })
  assert.ok(w.length > 0 && f.includes('ext:combat.skillMultiplier'))
})

test('resolveSkillSeriesValue：单值/两值（1级↔满级线性）/多值按等级索引', () => {
  assert.equal(resolveSkillSeriesValue([5], 10, 20), 5)
  assert.equal(resolveSkillSeriesValue([13, 32], 1, 20), 13)
  assert.equal(resolveSkillSeriesValue([13, 32], 20, 20), 32)
  assert.equal(resolveSkillSeriesValue([13, 32], 10, 20), 22)
  assert.equal(resolveSkillSeriesValue([10, 20, 30], 2, 3), 20)
  assert.equal(resolveSkillSeriesValue([10, 20, 30], 99, 3), 30)
  assert.equal(resolveSkillSeriesValue([], 1, 1), undefined)
})

test('computeDamage：确定性（rng 可注入、记录 randomDraws）；暴击/倍率/浮动/背击按公式合成', () => {
  const args = {
    profile: P,
    attackPower: 200,
    skillMultiplier: 1.5,
    atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
    critRate: 1,
    critDamageMultiplier: 2,
    backAttack: false,
    backAttackMultiplier: 1,
    rng: () => 0.5,
  }
  const a = computeDamage(args)
  // draw#1 = variance = 0.92 + 0.5*0.16 = 1.0；draw#2 = crit (0.5 < 1) = true
  assert.equal(a.variance, 1)
  assert.equal(a.crit, true)
  assert.equal(a.damage, 600) // 200 * 1.5 * 1.0 * 2
  assert.deepEqual(a.randomDraws, [0.5, 0.5])
  const b = computeDamage(args)
  assert.equal(b.damage, a.damage)
  assert.deepEqual(b.randomDraws, a.randomDraws)
  // 伤害浮动（未定位）与 damageBonusPercent（A12 unverified→回退 100）走回退 → provisional 且带告警
  assert.deepEqual(a.fallbackUsed, ['combat.multiplier.damageBonusPercent', 'combat.variance.damageRoll'])
  assert.equal(a.provisional, true)
  assert.ok(a.warnings.some((w) => w.includes('combat.variance.damageRoll')))
})

test('computeDamage：.atk damageBonus/absoluteDamage/damagePercent 参与；critRate=0 不暴击；rng=0 → variance=0.92', () => {
  const r = computeDamage({
    profile: P,
    attackPower: 100,
    skillMultiplier: 1,
    atk: { damagePercent: 100, damageBonus: 20, absoluteDamage: 10 },
    critRate: 0,
    critDamageMultiplier: 1,
    backAttackMultiplier: 1,
    rng: () => 0,
  })
  assert.equal(r.crit, false)
  assert.equal(r.variance, 0.92)
  assert.equal(r.damage, 121) // (100 + 10) * 1.2 * 0.92 = 121.44 → round 121
})

test('computeDamage：缺省系数走显式回退表（暴击率 0.28 / 暴击倍率 1.5 / 背击 1.08 / 伤害浮动 0.92..1.08）并逐项告警', () => {
  const r = computeDamage({ profile: P, attackPower: 100, skillMultiplier: 1, rng: () => 0.5 })
  assert.equal(r.critRateUsed, 0.28)
  assert.equal(r.critMultiplierUsed, 1.5)
  assert.equal(r.backAttackMultiplierUsed, 1.08)
  assert.equal(r.variance, 1)
  assert.equal(r.crit, false) // 0.5 < 0.28 false
  assert.equal(r.damage, 100)
  for (const k of ['combat.crit.rate', 'combat.crit.damageMultiplier', 'combat.crit.backAttackMultiplier', 'combat.variance.damageRoll']) {
    assert.ok(r.fallbackUsed.includes(k), `fallbackUsed 应包含 ${k}`)
  }
  assert.equal(r.provisional, true)
  for (const w of r.warnings) assert.ok(w.length > 0)
})

test('computeDamage：背击使用 backAttackCritRate 与 backAttackMultiplier；critRate=0.1 rng=0.1 时暴击触发', () => {
  const back = computeDamage({
    profile: P,
    attackPower: 100,
    skillMultiplier: 1,
    atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
    critRate: 1,
    critDamageMultiplier: 1,
    backAttack: true,
    backAttackCritRate: 0,
    rng: () => 0,
  })
  assert.equal(back.crit, false) // 背击暴击率 0 覆盖 critRate=1
  assert.equal(back.backAttack, true)
  assert.equal(back.backAttackMultiplierUsed, 1.08)
  assert.equal(back.damage, 99) // 100 * 0.92 * 1.08 = 99.36 → 99

  const crit = computeDamage({
    profile: P,
    attackPower: 100,
    skillMultiplier: 1,
    atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
    critDamageMultiplier: 2,
    backAttackMultiplier: 1,
    rng: () => 0.1,
  })
  assert.equal(crit.crit, true) // draw#2 = 0.1 < fallback 0.28（draw#1 用于 variance）
  assert.equal(crit.critRateUsed, 0.28)
  assert.equal(crit.damage, 187) // variance 0.936；100*0.936*2 = 187.2 → 187
})

test('computeDamage：skillLevel 缺技能倍率时走 web 现状回退公式 1.65+0.13×level（provisional）', () => {
  const r = computeDamage({
    profile: P,
    attackPower: 100,
    skillLevel: 1,
    atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
    critRate: 0,
    critDamageMultiplier: 1,
    backAttackMultiplier: 1,
    rng: () => 0.5,
  })
  assert.equal(r.damage, 178) // 100 * (1.65+0.13) * 1.0
  assert.ok(r.fallbackUsed.includes('combat.multiplier.skillLevelBase'))
  assert.ok(r.fallbackUsed.includes('combat.multiplier.skillLevelStep'))
})

test('resolveCooldown（t79/SA2-04）：从 .skl [cool time] 取值（两值插值），应用武器冷却倍率与指令优势；默认不钳制 PVF 真值，仅显式回退/profile 数值才钳制', () => {
  const one = resolveCooldown({ profile: P, coolTimeValues: [2000, 4000], level: 1, maxLevel: 5 })
  assert.equal(one.baseMs, 2000)
  assert.equal(one.cooldownMs, 2000)
  // t79/SA2-04：默认不再消费旧 Web 自造 700..25000 钳制（PC 是否有全局钳制未定位；ch12 profile 两键 unverified/null）
  assert.equal(one.fallbackUsed.includes('combat.cooldown.clampMinMs'), false)
  assert.equal(one.fallbackUsed.includes('combat.cooldown.clampMaxMs'), false)
  assert.equal(one.clampApplied, 'none')
  assert.equal(one.clampSource, 'none')
  assert.equal(one.warnings.some((w) => w.includes('[combat.cooldown.clamp')), false)

  const mid = resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3, maxLevel: 5 })
  assert.equal(mid.baseMs, 6000)
  assert.equal(mid.cooldownMs, 6000)

  // 短冷却不再被抬到 700；长冷却不再被截断到 25000（真实数据 119/300 技能有 >25000ms 值，p75 40000/p90 60000/max 200000）
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [100, 100], level: 1, maxLevel: 1 }).cooldownMs, 100)
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [40000, 40000], level: 1, maxLevel: 1 }).cooldownMs, 40000)
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [45000, 45000], level: 1, maxLevel: 1 }).cooldownMs, 45000)
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [200000, 200000], level: 1, maxLevel: 1 }).cooldownMs, 200000)
  const shortR = resolveCooldown({ profile: P, coolTimeValues: [100, 100], level: 1, maxLevel: 1 })
  assert.equal(shortR.clampApplied, 'none')
  assert.equal(shortR.clampSource, 'none')
  assert.equal(shortR.fallbackUsed.includes('combat.cooldown.clampMinMs'), false)

  const adv = resolveCooldown({ profile: P, baseCooldownMs: 4000, weaponCooldownMul: 1.1, commandAdvantageRaw: 10 })
  // 4000 × 1.1 × (1 - 10×0.001) = 4356
  assert.equal(adv.cooldownMs, 4356)

  const missing = resolveCooldown({ profile: P })
  assert.equal(missing.baseMs, 2400)
  assert.ok(missing.fallbackUsed.includes('ext:combat.cooldown.defaultMs'))
  assert.equal(missing.provisional, true)
  assert.equal(missing.cooldownMs, 2400)
  assert.equal(missing.clampApplied, 'none')
})

test('resolveMpCost：从 .skl [consume mp] 取值 + 武器/指令倍率；缺失回退 16+level×3', () => {
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 1, maxLevel: 20 }).mpCost, 13)
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 20, maxLevel: 20 }).mpCost, 32)
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 10, maxLevel: 20 }).mpCost, 22)
  const adv = resolveMpCost({ profile: P, baseMpCost: 32, weaponMpMul: 1.2, commandAdvantageRaw: 20 })
  assert.equal(adv.mpCost, 38) // 32*1.2*0.98 = 37.632 → ceil 38
  const fb = resolveMpCost({ profile: P, level: 3 })
  assert.equal(fb.mpCost, 25) // 16 + 3*3
  assert.ok(fb.fallbackUsed.includes('ext:combat.mpCost.defaultBase'))
})

// ---------------- 怪物 AI / 属性 ----------------

const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const botticelli = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')

test('t73 resolveMonsterProgression：.mob [move speed] 300 走旧 Web 显式包络 clamp(300/260,0.85,2.1)px/tick×60Hz≈69.23 px/s（不再未实证按 px/s 直消费）；节奏从 .mob 读取，缺失回退+告警', () => {
  const g = resolveMonsterProgression(P, goblin)
  // t73：默认 profile.monster.moveSpeed.toPxPerSec 为 unverified → 回退旧 Web 包络（provisional，告警+登记）
  const expGoblin = Math.min(2.1, Math.max(0.85, 300 / 260)) * 60
  assert.equal(g.moveSpeedPxPerSec, expGoblin)
  assert.ok(Math.abs(g.moveSpeedPxPerSec - 69.23076923076923) < 1e-9)
  assert.equal(g.moveSpeedPxPerMs, expGoblin / 1000)
  assert.equal(g.moveSpeedMode, 'legacy-envelope-fallback')
  assert.equal(g.moveSpeedPerTickPx, 300 / 260)
  assert.equal(g.moveSpeedSource, 'mob')
  assert.equal(g.attackDelayMs, 1500)
  assert.equal(g.attackDelaySource, 'mob')
  assert.equal(g.thinkTermMs, 500)
  assert.equal(g.thinkTermSource, 'fallback') // goblin 旧式 .mob 无 [think term]
  assert.equal(g.destinationChangeTermMs, 500)
  assert.equal(g.destinationChangeTermSource, 'fallback')
  // t73：告警明确写「按 px/s 未实证（t3 U4）→ 回退旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick」
  assert.ok(g.warnings.some((w) => w.includes('t73') && w.includes('未实证') && w.includes('clamp(moveSpeed/260, 0.85, 2.1)')))
  for (const k of ['ext:monster.moveSpeed.legacyEnvelope', 'ext:monster.moveSpeed.legacyPerTickDivisor', 'ext:monster.moveSpeed.legacyPerTickMin', 'ext:monster.moveSpeed.legacyPerTickMax']) {
    assert.ok(g.fallbackUsed.includes(k), `legacy 回退应登记 ${k}`)
    assert.ok(PROVISIONAL_FALLBACKS[k], `${k} 应在 PROVISIONAL_FALLBACKS 登记`)
  }
  assert.equal(g.fallbackUsed.includes('monster.moveSpeed.toPxPerSec'), false, '未 verified 时不再登记 toPxPerSec 回退（走 legacy 包络）')

  const b = resolveMonsterProgression(P, botticelli)
  // botticelli 900 → clamp(900/260, 0.85, 2.1) = 2.1 px/tick × 60 = 126 px/s（封顶）
  assert.equal(b.moveSpeedPxPerSec, 126)
  assert.equal(b.moveSpeedMode, 'legacy-envelope-fallback')
  // 2000 px/s 同样封顶 126；1 → 1/260 < 0.85 → 0.85×60=51
  assert.equal(resolveMonsterProgression(P, { ...goblin, moveSpeed: 2000 }).moveSpeedPxPerSec, 126)
  assert.equal(resolveMonsterProgression(P, { ...goblin, moveSpeed: 1 }).moveSpeedPxPerSec, 0.85 * 60)
  // t73：moveSpeed <= 0 → 0（固定炮台/不可移动），不再被旧下限 0.85 抬起
  for (const raw of [0, -50]) {
    const z = resolveMonsterProgression(P, { ...goblin, moveSpeed: raw })
    assert.equal(z.moveSpeedPxPerSec, 0, `moveSpeed=${raw} → 0（不移动）`)
    assert.equal(z.moveSpeedMode, 'non-positive-zero')
    assert.ok(z.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
    assert.ok(z.warnings.some((w) => w.includes('t73') && w.includes('moveSpeed') && w.includes('0')))
  }
  // botticelli.mob 实测无 [attack delay] → 走回退表 1500（provisional）并告警
  assert.equal(b.attackDelayMs, 1500)
  assert.equal(b.attackDelaySource, 'fallback')
  assert.ok(b.fallbackUsed.includes('monster.rhythm.attackDelayFallbackMs'))
  assert.equal(b.thinkTermMs, 200)
  assert.equal(b.thinkTermSource, 'mob')
  assert.equal(b.destinationChangeTermMs, 1000)
  assert.equal(b.destinationChangeTermSource, 'mob')
  assert.ok(b.cooltimeMs.length > 0)
})

test('t61/A-04 resolveMonsterReach：.ani attackBoxes → profile → 回退默认 72/180；.atk [hit info] 仅诊断不改变 reach', () => {
  const aniReach = resolveMonsterReach(P, goblin, { aniAttackReachPx: 147 })
  assert.equal(aniReach.reachPx, 147)
  assert.equal(aniReach.source, 'ani.attackBoxes')
  // t65/A-06：.ani 0x0F 远端 → reach 是 provisional 语义，采用时必须有告警 + 登记（此前直接 return 无告警）
  assert.ok(aniReach.warnings.some((w) => w.includes('t65/A-06') && w.includes('provisional')))
  assert.ok(aniReach.fallbackUsed.includes('ext:monster.attack.aniReachCandidate'))
  assert.ok(aniReach.fallbackUsed.includes('ext:monster.reachPx.aniScale'))

  // A-04：hit info 数值不再作为 reach 候选；仅诊断告警（t3 §10 U5 两数值含义未确认）
  const hitInfo = resolveMonsterReach(P, goblin, { atkHitInfoValues: [200, 1.0] })
  assert.equal(hitInfo.reachPx, 72, 'hit info 首正数 200 不得改变 reachPx；A12 profile reachPx 未 verified → 回退 72')
  assert.equal(hitInfo.source, 'fallback')
  assert.notEqual(hitInfo.source, 'atk.hitInfo.unconfirmed')
  assert.ok(hitInfo.fallbackUsed.includes('monster.reachPx.melee'))
  assert.ok(hitInfo.warnings.some((w) => w.includes('忽略') && w.includes('hit info')))
  assert.equal(hitInfo.warnings.some((w) => w.includes('使用 .atk [hit info] 数值 200 作为攻击距离候选')), false)

  const fallbackMelee = resolveMonsterReach(P, goblin, { atkHitInfoValues: [-1, -1] })
  assert.equal(fallbackMelee.reachPx, 72)
  assert.equal(fallbackMelee.source, 'fallback')
  assert.ok(fallbackMelee.fallbackUsed.includes('monster.reachPx.melee'))
  assert.ok(fallbackMelee.warnings.some((w) => w.includes('回退')))

  // 与不传 hit info 的结果一致（hit info [a,b] 不改变 reachPx）
  const plain = resolveMonsterReach(P, goblin, {})
  assert.equal(hitInfo.reachPx, plain.reachPx)
  assert.equal(hitInfo.source, plain.source)

  const fallbackRanged = resolveMonsterReach(P, { ...goblin, isRanged: true }, {})
  assert.equal(fallbackRanged.reachPx, 180)
  assert.ok(fallbackRanged.fallbackUsed.includes('monster.reachPx.ranged'))
})

test('t73 decideMonsterAction：追逐按生效速度(旧 Web 包络 goblin≈69.23 px/s)×dt 移动（100ms → stepPx≈6.923，Y 轴 ×0.65 且限幅不越过）；进入攻击距离转 attack', () => {
  const baseState = { state: 'stay' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false }
  const move = decideMonsterAction({ profile: P, mob: goblin, state: baseState, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  const stepPx = (300 / 260) * 60 * 0.1 // t73 legacy 包络：1.153846 px/tick × 60 × 0.1s = 6.9230769 px
  assert.equal(move.action, 'move')
  assert.equal(move.nextState, 'move')
  assert.equal(move.facingLeft, true)
  assert.ok(Math.abs(move.dx - -stepPx) < 1e-12) // |dx|=100 > stop 12 → min(stepPx, 88) = stepPx
  assert.ok(Math.abs(move.dy - stepPx * 0.65) < 1e-12) // |dy|=30 > stop 6 → min(stepPx×0.65, 24) = stepPx×0.65
  assert.ok(Math.abs(move.speedPxPerSec - 69.23076923076923) < 1e-9)
  assert.equal(move.reachPx, 72)
  assert.equal(move.reachSource, 'fallback')

  const near = { ...baseState, x: 550, y: 300 }
  const attack = decideMonsterAction({ profile: P, mob: goblin, state: near, target: { x: 500, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(attack.action, 'attack')
  assert.equal(attack.nextState, 'attack')
  assert.equal(attack.dx, 0)

  const cooling = { ...near, aiCooldownMs: 500 }
  const stay = decideMonsterAction({ profile: P, mob: goblin, state: cooling, target: { x: 500, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(stay.action, 'stay')
  assert.equal(stay.nextAiCooldownMs, 400)
})

test('decideMonsterAction：攻击状态命中时点（220ms）/总时长（520ms）回 stay 并设冷却（base attackSpeed=1000 → scale 1）；t102 默认 divide、冷却不乘 jitter；legacy opt-in 才 0.75+rand×0.35', () => {
  // t48：攻击时序按 attackSpeedScale 缩放（÷ scale）。这里用 attackSpeed=1000 的 goblin 变体验证缩放前基础时序 220/520 与旧契约一致。
  // t80/SA2-02：默认 legacy 不再 ÷scale；÷scale 仅在 profile.monster.attackSpeed.scalePolicy='divide' 时显式 opt-in（下同）。
  const mobBase = { ...goblin, attackSpeed: 1000 }
  const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 550, y: 300, z: 0, facingLeft: true, attackDidHit: false }
  const hit = decideMonsterAction({ profile: P, mob: mobBase, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(hit.action, 'attack')
  assert.equal(hit.nextState, 'attack')
  assert.equal(hit.attack?.hitPoint, true)
  assert.equal(hit.nextStateMs, 220)
  assert.equal(hit.attack?.windupMs, 220)
  assert.equal(hit.attack?.totalMs, 520)
  assert.equal(hit.attack?.baseWindupMs, 220)
  assert.equal(hit.attack?.baseTotalMs, 520)
  assert.equal(hit.attackSpeedScale, 1)

  const endState = { ...attackState, stateMs: 500 }
  const end = decideMonsterAction({ profile: P, mob: mobBase, state: endState, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(end.nextState, 'stay')
  assert.equal(end.nextStateMs, 0)
  assert.equal(end.randomDraws.length, 0, 't102：默认 divide 不乘 jitter，不抽随机数')
  assert.equal(end.nextAiCooldownMs, 1500, 't102：无 cooltime 的旧式怪冷却 = attackDelay（1500）× 1.0（jitter 默认 1.0）')
  assert.equal(end.cooldownSource, 'attackDelay')

  // t102（t95 §2.2/§3.5）：真实 goblin [attack speed]=400 → attackSpeedScale=0.4；默认 divide →
  // 命中时点 220/0.4=550ms、总时长 520/0.4=1300ms、冷却 = 1500/0.4 = 3750ms（不乘 jitter）。
  assert.equal(resolveMonsterProgression(P, goblin).attackSpeedScale, 0.4)
  const slowHitEarly = decideMonsterAction({ profile: P, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(slowHitEarly.attack?.hitPoint, false, 't102 默认 divide：220ms 未到 550ms 命中时点')
  assert.equal(slowHitEarly.attackSpeedScalePolicy, 'divide')
  assert.equal(slowHitEarly.attackSpeedScaleApplied, true)
  const slowHit = decideMonsterAction({ profile: P, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 550, rng: () => 0.5 })
  assert.equal(slowHit.attack?.windupMs, 550)
  assert.equal(slowHit.attack?.totalMs, 1300)
  assert.equal(slowHit.attack?.baseWindupMs, 220)
  assert.equal(slowHit.attack?.baseTotalMs, 520)
  assert.equal(slowHit.attackSpeedScale, 0.4, 'scale 输出不变')
  assert.equal(slowHit.attackSpeedSource, 'mob')
  assert.ok(slowHit.warnings.some((w) => w.includes('t102') && w.includes('divide')), 'divide 告警可见（PVF 语义依据、EXE 消费点待证）')
  assert.ok(slowHit.fallbackUsed.includes('ext:monster.attackSpeed.scalePolicy'), '策略键登记')
  const slowEndStill = decideMonsterAction({ profile: P, mob: goblin, state: { ...attackState, stateMs: 500 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(slowEndStill.nextState, 'attack', 't102 默认 divide：530ms < 1300ms 仍在攻击中')
  const slowEnd = decideMonsterAction({ profile: P, mob: goblin, state: { ...attackState, stateMs: 490, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(slowEnd.nextState, 'attack', '520ms 时仍在 .ani 总时长 1300ms 内')
  const slowEnd2 = decideMonsterAction({ profile: P, mob: goblin, state: { ...attackState, stateMs: 1270, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(slowEnd2.nextState, 'stay')
  assert.equal(slowEnd2.nextStateMs, 0)
  assert.equal(slowEnd2.nextAiCooldownMs, 1500 / 0.4, 't102：冷却 = attackDelay / scale = 3750，不乘 jitter')

  // legacy 显式 opt-in（t102）：旧 Web 不缩放基线 → 220/520，冷却 1500×0.925（jitter 0.75+rand×0.35）
  const pLegacy = structuredClone(P)
  ;(pLegacy.monster as any).attackSpeed.scalePolicy = 'legacy'
  const legEarly = decideMonsterAction({ profile: pLegacy, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(legEarly.attack?.hitPoint, true, 'legacy opt-in：220ms 已到命中时点（不缩放）')
  assert.equal(legEarly.attackSpeedScalePolicy, 'legacy')
  assert.equal(legEarly.attackSpeedScaleApplied, false)
  const legHit = decideMonsterAction({ profile: pLegacy, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 550, rng: () => 0.5 })
  assert.equal(legHit.attack?.windupMs, 220)
  assert.equal(legHit.attack?.totalMs, 520)
  const legEnd = decideMonsterAction({ profile: pLegacy, mob: goblin, state: { ...attackState, stateMs: 490, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(legEnd.nextState, 'stay')
  assert.equal(legEnd.randomDraws.length, 1, 'legacy：jitter 抽 1 个随机数')
  assert.ok(Math.abs(legEnd.nextAiCooldownMs - 1500 * (0.75 + 0.5 * 0.35)) < 1e-9, 'legacy 冷却 1500×0.925')

  // divide 显式（默认同义）：÷scale → 550/1300
  const pDivide = structuredClone(P)
  ;(pDivide.monster as any).attackSpeed.scalePolicy = 'divide'
  const divEarly = decideMonsterAction({ profile: pDivide, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(divEarly.attack?.hitPoint, false, 'divide：220ms 尚未到 550ms')
  assert.equal(divEarly.attackSpeedScalePolicy, 'divide')
  assert.equal(divEarly.attackSpeedScaleApplied, true)
  const divHit = decideMonsterAction({ profile: pDivide, mob: goblin, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 550, rng: () => 0.5 })
  assert.equal(divHit.attack?.windupMs, 550)
  assert.equal(divHit.attack?.totalMs, 1300)
  const divEnd = decideMonsterAction({ profile: pDivide, mob: goblin, state: { ...attackState, stateMs: 1270, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(divEnd.nextState, 'stay')
  assert.equal(divEnd.nextAiCooldownMs, 1500 / 0.4, 'divide：冷却 3750，不乘 jitter')

  // t48：attackSpeed=2000（scale 2）→ t102 默认 divide：110/260；legacy opt-in 才 220/520
  const fast = { ...goblin, attackSpeed: 2000 }
  const fastHit = decideMonsterAction({ profile: P, mob: fast, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 110, rng: () => 0.5 })
  assert.equal(fastHit.attack?.windupMs, 110)
  assert.equal(fastHit.attack?.totalMs, 260)
  assert.equal(fastHit.attack?.hitPoint, true, 'divide：110ms 已到 110ms 命中时点')
  assert.equal(fastHit.attackSpeedScale, 2)
  const fastLegHit = decideMonsterAction({ profile: pLegacy, mob: fast, state: { ...attackState, stateMs: 0 }, target: { x: 500, y: 300, z: 0 }, dtMs: 110, rng: () => 0.5 })
  assert.equal(fastLegHit.attack?.windupMs, 220)
  assert.equal(fastLegHit.attack?.totalMs, 520)
  assert.equal(fastLegHit.attack?.hitPoint, false, 'legacy：110ms 未到 220ms')

  // t48：缺 [attack speed] → 回退 1000‰（scale 1）并告警/登记，不再静默 undefined
  const noSpd = resolveMonsterProgression(P, { ...goblin, attackSpeed: undefined })
  assert.equal(noSpd.attackSpeedScale, 1)
  assert.equal(noSpd.attackSpeedSource, 'fallback')
  assert.ok(noSpd.fallbackUsed.includes('ext:monster.attackSpeed.missingPermille'))
  assert.ok(noSpd.warnings.some((w) => w.includes('missingPermille') || w.includes('回退 1000')))
})

test('decideMonsterAction：受击/倒地按 hitstunMs、down 最短 620ms、须贴地 z=0 才回 stay；死亡/冰冻不行动', () => {
  const dmg = { state: 'damage' as const, stateMs: 300, hitstunMs: 400, aiCooldownMs: 0, x: 500, y: 300, z: 0, facingLeft: true }
  const still = decideMonsterAction({ profile: P, mob: goblin, state: dmg, target: { x: 400, y: 300, z: 0 }, dtMs: 50, rng: () => 0.5 })
  assert.equal(still.action, 'hit')
  assert.equal(still.nextState, 'damage')
  assert.equal(still.nextStateMs, 350)
  const recovered = decideMonsterAction({ profile: P, mob: goblin, state: dmg, target: { x: 400, y: 300, z: 0 }, dtMs: 150, rng: () => 0.5 })
  assert.equal(recovered.nextState, 'stay')
  const airborne = decideMonsterAction({ profile: P, mob: goblin, state: { ...dmg, stateMs: 380, z: 10 }, target: { x: 400, y: 300, z: 0 }, dtMs: 150, rng: () => 0.5 })
  assert.equal(airborne.nextState, 'damage')

  const downState = { state: 'down' as const, stateMs: 0, hitstunMs: 300, aiCooldownMs: 0, x: 500, y: 300, z: 0, facingLeft: true }
  const downEarly = decideMonsterAction({ profile: P, mob: goblin, state: downState, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(downEarly.nextState, 'down')
  const downEnd = decideMonsterAction({ profile: P, mob: goblin, state: { ...downState, stateMs: 600 }, target: { x: 400, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(downEnd.nextState, 'stay')

  const dead = decideMonsterAction({ profile: P, mob: goblin, state: { ...dmg, state: 'dead' }, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(dead.action, 'dead')
  assert.equal(dead.dx, 0)
  const frozen = decideMonsterAction({ profile: P, mob: goblin, state: { ...dmg, stateMs: 0 }, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5, suspended: true })
  assert.equal(frozen.action, 'frozen')
})

test('怪物硬直/血量/伤害：显式回退公式（provisional）；role 3=Boss、role 4 不再当 Boss', () => {
  const w: string[] = []
  const f: string[] = []
  assert.equal(resolveMonsterHitstunMs(P, 500, w, f), 410) // 520 - 500*0.22
  assert.equal(resolveMonsterHitstunMs(P, 2000, [], []), 220) // clamp 下限
  assert.ok(w.length > 0 && f.includes('monster.hitRecovery.formulaScale'))

  const boss = computeMonsterMaxHp(P, 10, 2, 3)
  assert.equal(boss.role, 'boss')
  assert.equal(boss.maxHp, 7914)
  assert.equal(boss.provisional, true)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 4).role, 'normal')
  assert.equal(computeMonsterMaxHp(P, 10, 2, 4).maxHp, 2083)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 1).maxHp, 3853)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0).maxHp, 2083)
  const scaled = computeMonsterMaxHp(P, 10, 2, 0, 26) // playerLevel > lv+15 → ×1.35
  assert.equal(scaled.maxHp, Math.round(2083 * 1.35))

  const dmg = computeMonsterAttackDamage(P, 10, 2)
  assert.equal(dmg.damage, 86) // round((12+45)*1.5)=round(85.5)=86
  assert.equal(dmg.provisional, true)
})

test('A5 draft（pvf-only）：profile.combat/monster 为 null 时仍只走显式回退表并告警（不继承 A12 系数）', async () => {
  const { A5_DRAFT_PROFILE } = await import('../../src/data-pvf/index.ts')
  assert.equal(A5_DRAFT_PROFILE.engine, null)
  assert.equal(A5_DRAFT_PROFILE.combat, null)
  assert.equal(A5_DRAFT_PROFILE.monster, null)
  const r = computeDamage({ profile: A5_DRAFT_PROFILE, attackPower: 100, skillMultiplier: 1, rng: () => 0.5 })
  assert.equal(r.provisional, true)
  assert.ok(r.fallbackUsed.includes('combat.crit.rate'))
  assert.equal(r.critRateUsed, 0.28) // 显式回退表，不是 A12 profile 的实证值
})

// ---------------- RB-04 / RB-05 / RB-06（t37） ----------------
import { applyAttributeReadScale, statusPermilleToRate, applySkillFlatScale, rollHitVariance } from '../../src/data-pvf/combat.ts'

test('RB-04：每个 A12 verified 系数「改 profile 值 → 行为改变」（参数化）', () => {
  // A12 的 verified 键清单（防遗漏：新增 verified 键必须同时补消费者/测试）
  const verifiedPaths = [
    'combat.variance.horizontal',
    'combat.variance.vertical',
    'combat.scales.attributeRead',
    'combat.scales.statusRate',
    'combat.scales.percent',
    'combat.scales.skillFlat',
    'monster.attackSpeed.permilleBase',
  ]
  for (const p of verifiedPaths) {
    const parts = p.split('.')
    let node: any = P
    const coef = parts.reduce((o, k) => (o ? o[k] : undefined), node)
    assert.equal(coef?.status, 'verified', `${p} 在 A12 profile 应为 verified`)
  }
  // 1) t61/A-02 crit.backAttackRate（unverified）：
  //    默认（A12 unverified）→ 不得以回退 0 替换主暴击率：critRateUsed=主暴击率 0.1、critRateSource='main'、告警+登记 keepMainRate；
  //    profile 设 verified 0.9 → 采用 0.9 并记录（critRateSource='profile-verified-backAttack'），不登记回退。
  const pBack = structuredClone(P)
  ;(pBack.combat as any).crit.backAttackRate = { status: 'verified', value: 0.9, source: 'unit-test' }
  const baseDmg = { attackPower: 100, critRate: 0.1, critDamageMultiplier: 1.5, backAttack: true, atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 }, rng: () => 0.5 }
  const back0 = computeDamage({ profile: P, ...baseDmg })
  assert.equal(back0.crit, false)
  assert.equal(back0.critRateUsed, 0.1, 'A-02：背击无 verified backAttackRate → 保持主暴击率 0.1，不得为 0')
  assert.equal(back0.critRateSource, 'main')
  assert.equal(back0.fallbackUsed.includes('combat.crit.backAttackRate'), false, '不得消费回退 0')
  assert.ok(back0.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'))
  assert.ok(back0.warnings.some((w) => w.includes('combat.crit.backAttackRate') && w.includes('保持主暴击率')))
  const back1 = computeDamage({ profile: pBack, ...baseDmg })
  assert.equal(back1.crit, true)
  assert.equal(back1.critRateUsed, 0.9)
  assert.equal(back1.critRateSource, 'profile-verified-backAttack')
  assert.equal(back1.fallbackUsed.includes('combat.crit.backAttackRate'), false)
  assert.equal(back1.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'), false)
  assert.notEqual(back1.damage, back0.damage)

  // 2) scales.percent：verified 50 → damagePercent 100 相当于 ×2
  const pPct = structuredClone(P)
  pPct.combat!.scales!.percent = { status: 'verified', value: 50, source: 'unit-test' }
  const dPct = (prof: any) => computeDamage({ profile: prof, attackPower: 200, skillMultiplier: 1, atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 }, critRate: 0, rng: () => 0.5 })
  assert.equal(dPct(P).damage, 200)
  assert.equal(dPct(pPct).damage, 400)

  // 3) multiplier.damageBonusPercent：verified 200 → damageBonus 50% 变为 +25%
  const pBonus = structuredClone(P)
  ;(pBonus.combat as any).multiplier.damageBonusPercent = { status: 'verified', value: 200, source: 'unit-test' }
  const dBonus = (prof: any) => computeDamage({ profile: prof, attackPower: 100, skillMultiplier: 1, atk: { damagePercent: 100, damageBonus: 50, absoluteDamage: 0 }, critRate: 0, rng: () => 0.5 })
  assert.equal(dBonus(P).damage, 150)
  assert.equal(dBonus(pBonus).damage, 125)

  // 4) scales.attributeRead：12 → 120（默认 10）；verified 20 → 240
  assert.equal(applyAttributeReadScale(12, P), 120)
  const pRead = structuredClone(P)
  pRead.combat!.scales!.attributeRead = { status: 'verified', value: 20, source: 'unit-test' }
  const w4: string[] = []
  const f4: string[] = []
  assert.equal(applyAttributeReadScale(12, pRead, w4, f4), 240)
  assert.equal(w4.length, 0)
  assert.equal(f4.length, 0)

  // 5) scales.statusRate：60‰ → 0.6（默认 0.01）；verified 0.02 → 1.2
  assert.equal(statusPermilleToRate(60, P), 0.6)
  const pRate = structuredClone(P)
  pRate.combat!.scales!.statusRate = { status: 'verified', value: 0.02, source: 'unit-test' }
  assert.equal(statusPermilleToRate(60, pRate), 1.2)

  // 6) scales.skillFlat：10 → 9（默认 0.9）；verified 0.5 → 5
  assert.equal(applySkillFlatScale(10, P), 9)
  const pFlat = structuredClone(P)
  pFlat.combat!.scales!.skillFlat = { status: 'verified', value: 0.5, source: 'unit-test' }
  assert.equal(applySkillFlatScale(10, pFlat), 5)

  // 7) variance.horizontal / vertical：rng=0 → 0.9 / 0.8；改区间后按新值
  const v0 = rollHitVariance(P, () => 0)
  assert.equal(v0.horizontal, 0.9)
  assert.equal(v0.vertical, 0.8)
  assert.equal(v0.provisional, false)
  const pVar = structuredClone(P)
  pVar.combat!.variance!.horizontal = { status: 'verified', min: 0.5, max: 0.6, source: 'unit-test' }
  pVar.combat!.variance!.vertical = { status: 'verified', min: 0.25, max: 0.5, source: 'unit-test' }
  const vHalf = rollHitVariance(pVar, () => 0.5)
  assert.ok(Math.abs(vHalf.horizontal - 0.55) < 1e-12)
  assert.ok(Math.abs(vHalf.vertical - 0.375) < 1e-12)

  // 8) monster.attackSpeed.permilleBase：mob attackSpeed=1000，A12(1000)→scale 1；verified 500 → scale 2
  const mob = { ...goblin, attackSpeed: 1000 }
  assert.equal(resolveMonsterProgression(P, mob).attackSpeedScale, 1)
  const pSpd = structuredClone(P)
  pSpd.monster!.attackSpeed!.permilleBase = { status: 'verified', value: 500, source: 'unit-test' }
  const gSpd = resolveMonsterProgression(pSpd, mob)
  assert.equal(gSpd.attackSpeedScale, 2)
  // 缺 [attack speed] 时 t48 起回退 1000‰（scale=1）并登记 provisional（不再 undefined）
  assert.equal(resolveMonsterProgression(P, goblin).attackSpeedScale, 400 / 1000)
  const noSpd = resolveMonsterProgression(P, { ...goblin, attackSpeed: undefined })
  assert.equal(noSpd.attackSpeedScale, 1)
  assert.equal(noSpd.attackSpeedSource, 'fallback')
  assert.ok(noSpd.fallbackUsed.includes('ext:monster.attackSpeed.missingPermille'))
  assert.equal(noSpd.provisional, true)

  // 9) t61/A-03：hpMaxMultiplier（.mob [ability category][HP MAX]）绝对值不得默认当 ×100 百分比缩放
  //    默认 'ignore'：goblin 70 / foreman 800 等值不再改变 HP（与不传 mob 相同），仅诊断告警 + 登记；
  //    仅显式 options.hpMaxPolicy='percent-of-base' 才启用旧 provisional 占位语义（80/1/10 → 1666/60/208）。
  const baseHpNoMob = computeMonsterMaxHp(P, 10, 2, 0).maxHp
  assert.equal(baseHpNoMob, 2083)
  const hp80Default = computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 80 })
  assert.equal(hp80Default.maxHp, 2083, 'A-03 默认不缩放：80 不改变 HP')
  assert.equal(hp80Default.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'), true)
  assert.ok(hp80Default.warnings.some((w) => w.includes('hpMaxMultiplier') && w.includes('不参与 HP 缩放')))
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 70 }).maxHp, 2083, 'goblin 70 不再 ×0.7')
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 800 }).maxHp, 2083, 'foreman 800 不再 ×8')
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 1 }).maxHp, 2083, '1 不再 ×0.01')
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 10 }).maxHp, 2083)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 0 }).maxHp, 2083, '异常值 0 不参与缩放')
  // 显式启用旧 provisional 占位语义（可配置）：
  const hp80OptIn = computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 80 }, { hpMaxPolicy: 'percent-of-base' })
  assert.equal(hp80OptIn.maxHp, 1666)
  assert.equal(hp80OptIn.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierScale'), true)
  assert.ok(hp80OptIn.warnings.some((w) => w.includes('显式启用') && w.includes('provisional')))
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 1 }, { hpMaxPolicy: 'percent-of-base' }).maxHp, 60) // round(20.83)=21 → 被 hpMin=60 钳制
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 10 }, { hpMaxPolicy: 'percent-of-base' }).maxHp, 208)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 800 }, { hpMaxPolicy: 'percent-of-base' }).maxHp, 16664)

  // 10) skillLevelBase/Step：verified 2 / 0.5 → 2.5 倍
  const pSkill = structuredClone(P)
  ;(pSkill.combat as any).multiplier.skillLevelBase = { status: 'verified', value: 2, source: 'unit-test' }
  ;(pSkill.combat as any).multiplier.skillLevelStep = { status: 'verified', value: 0.5, source: 'unit-test' }
  const s1 = computeDamage({ profile: pSkill, attackPower: 100, skillLevel: 1, atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 }, critRate: 0, rng: () => 0.5 })
  assert.equal(s1.damage, 250)
  assert.equal(s1.fallbackUsed.includes('combat.multiplier.skillLevelBase'), false)
  assert.equal(s1.fallbackUsed.includes('combat.multiplier.skillLevelStep'), false)
})

test('RB-05：decideMonsterAction 每个分支实际消费的未实证阈值都进入 fallbackUsed/warnings，provisional 同步为 true', () => {
  const st = { state: 'stay' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false }
  // 追逐（move）
  const move = decideMonsterAction({ profile: P, mob: goblin, state: st, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(move.action, 'move')
  for (const k of ['ext:monster.attack.chaseFactor', 'ext:monster.attack.moveStopDxPx', 'ext:monster.attack.moveStopDyPx', 'ext:monster.moveSpeed.yScale']) {
    assert.ok(move.fallbackUsed.includes(k), `move 分支应登记 ${k}`)
  }
  assert.ok(move.warnings.some((w) => w.includes('ext:monster.moveSpeed.yScale')))
  assert.equal(move.provisional, true)

  // 进入攻击（stay→attack）
  const enter = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, x: 550 }, target: { x: 500, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(enter.action, 'attack')
  for (const k of ['ext:monster.attack.verticalTolerancePx', 'ext:monster.attack.windupMs', 'ext:monster.attack.totalMs']) {
    assert.ok(enter.fallbackUsed.includes(k), `enter-attack 应登记 ${k}`)
  }
  assert.ok(enter.warnings.some((w) => w.includes('ext:monster.attack.windupMs')))
  assert.equal(enter.provisional, true)

  // 攻击中非结束 tick：仍登记 windup/total（不再只在结束时登记）；t48 起时序按 attackSpeedScale 缩放，用 attackSpeed=1000 保持基础 220/520
  const mobBase = { ...goblin, attackSpeed: 1000 }
  const tick = decideMonsterAction({ profile: P, mob: mobBase, state: { ...st, state: 'attack', x: 550, attackDidHit: false }, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(tick.attack?.hitPoint, true)
  assert.ok(tick.fallbackUsed.includes('ext:monster.attack.windupMs'))
  assert.ok(tick.fallbackUsed.includes('ext:monster.attack.totalMs'))
  assert.equal(tick.fallbackUsed.includes('ext:monster.attack.delayJitterMin'), false, '未结束攻击不消费 jitter')

  // 攻击结束 tick：t102 默认 divide 不乘 jitter → 不登记 jitter 键、不抽随机数；冷却 = attackDelay（scale 1）
  const end = decideMonsterAction({ profile: P, mob: mobBase, state: { ...st, state: 'attack', stateMs: 500, x: 550 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(end.fallbackUsed.includes('ext:monster.attack.delayJitterMin'), false, 't102 默认 divide：不消费 jitter')
  assert.equal(end.fallbackUsed.includes('ext:monster.attack.delayJitterRange'), false)
  assert.equal(end.randomDraws.length, 0)
  assert.equal(end.nextAiCooldownMs, 1500)
  assert.equal(end.provisional, true)
  // legacy 显式 opt-in：jitter 在使用点登记并消耗 1 个随机数
  const pLegacy = structuredClone(P)
  ;(pLegacy.monster as any).attackSpeed.scalePolicy = 'legacy'
  const legEnd = decideMonsterAction({ profile: pLegacy, mob: mobBase, state: { ...st, state: 'attack', stateMs: 500, x: 550 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.ok(legEnd.fallbackUsed.includes('ext:monster.attack.delayJitterMin'))
  assert.ok(legEnd.fallbackUsed.includes('ext:monster.attack.delayJitterRange'))
  assert.equal(legEnd.randomDraws.length, 1)
  // t102（t95 §2.2/§3.5）：真实 goblin(400) 默认 divide → 命中时点 220/0.4=550ms、总时长 520/0.4=1300ms
  const slowTick = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, state: 'attack', x: 550, attackDidHit: false }, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(slowTick.attack?.hitPoint, false, 't102 默认 divide：220ms 未到 550ms')
  assert.equal(slowTick.attack?.windupMs, 550)
  assert.equal(slowTick.attack?.totalMs, 1300)
  assert.equal(slowTick.attackSpeedScalePolicy, 'divide')
  assert.ok(slowTick.fallbackUsed.includes('ext:monster.attackSpeed.scalePolicy'), '策略键登记')

  // 受击/倒地：downMs 与 hitstunFallbackMs 登记
  const dmg = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, state: 'damage', stateMs: 300, hitstunMs: 400 }, target: { x: 400, y: 300, z: 0 }, dtMs: 50, rng: () => 0.5 })
  assert.ok(dmg.fallbackUsed.includes('ext:monster.hitRecovery.downMs'))
  assert.ok(dmg.fallbackUsed.includes('ext:monster.hitRecovery.hitstunFallbackMs'))
  assert.equal(dmg.provisional, true)
  const down = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, state: 'down', stateMs: 0, hitstunMs: 300 }, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.ok(down.fallbackUsed.includes('ext:monster.hitRecovery.downMs'))
  assert.equal(down.provisional, true)

  // 冷却中 stay：不消费 windup/total
  const stay = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, x: 550, aiCooldownMs: 500 }, target: { x: 500, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(stay.action, 'stay')
  assert.equal(stay.fallbackUsed.includes('ext:monster.attack.windupMs'), false)
  assert.equal(stay.provisional, true)

  // provisional 与实际消费一致：每个分支 fallbackUsed 非空 ⇒ provisional=true；死亡分支不消费 AI 阈值但仍有 progression 的 fallback
  const dead = decideMonsterAction({ profile: P, mob: goblin, state: { ...st, state: 'dead' }, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(dead.action, 'dead')
  assert.equal(dead.provisional, dead.fallbackUsed.length > 0)
})

test('RB-06：3 个曾未登记键已进回退表（含 source/note）；所有条目 source/note 非空；AI 内联阈值均已入表', () => {
  for (const k of ['ext:combat.skillMultiplier', 'atk.hitInfo.unconfirmed', 'ext:monster.moveSpeed.missingDefault']) {
    const fb = PROVISIONAL_FALLBACKS[k]
    assert.ok(fb, `缺回退表项 ${k}`)
    assert.ok(fb.source.length > 0 && fb.note.length > 0, `${k} 缺 source/note`)
  }
  for (const [k, fb] of Object.entries(PROVISIONAL_FALLBACKS)) {
    assert.ok(fb.source && fb.source.length > 0, `${k} 缺 source`)
    assert.ok(fb.note && fb.note.length > 0, `${k} 缺 note`)
  }
  for (const k of [
    'ext:monster.attack.windupMs', 'ext:monster.attack.totalMs',
    'ext:monster.attack.delayJitterMin', 'ext:monster.attack.delayJitterRange',
    'ext:monster.attack.chaseFactor', 'ext:monster.attack.chaseDyLimitPx',
    'ext:monster.attack.moveStopDxPx', 'ext:monster.attack.moveStopDyPx',
    'ext:monster.attack.verticalTolerancePx', 'ext:monster.moveSpeed.yScale',
    'ext:monster.hitRecovery.downMs', 'ext:monster.hitRecovery.hitstunFallbackMs',
    'ext:monster.hitRecovery.defaultHitRecovery', 'ext:monster.hitRecovery.minMs', 'ext:monster.hitRecovery.maxMs',
    'ext:monster.damage.hpMaxMultiplierBase', 'ext:monster.damage.difficultyMax',
  ]) {
    assert.ok(PROVISIONAL_FALLBACKS[k], `AI 阈值未集中入表: ${k}`)
  }
  // 缺 .mob [move speed] → 回退 300（旧 web 缺省）且告警、登记；t73 起 300 再经旧 Web 包络 → ≈69.23 px/s（不再 300 px/s 直消费）
  const missing = resolveMonsterProgression(P, {})
  assert.ok(Math.abs(missing.moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9)
  assert.equal(missing.moveSpeedMode, 'legacy-envelope-fallback')
  assert.ok(missing.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault'))
  assert.ok(missing.warnings.some((w) => w.includes('回退 300')))
  // t73：profile 覆盖（verified/provisional 数值）才走显式 moveSpeed × value px/s；unverified 即使带 value 也不采用
  const pv: any = structuredClone(P)
  pv.monster.moveSpeed.toPxPerSec = { status: 'verified', value: 2, source: 'unit-test' }
  const covered = resolveMonsterProgression(pv, goblin)
  assert.equal(covered.moveSpeedPxPerSec, 600)
  assert.equal(covered.moveSpeedMode, 'profile-toPxPerSec')
  assert.equal(covered.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), false)
  const pp: any = structuredClone(P)
  pp.monster.moveSpeed.toPxPerSec = { status: 'provisional', value: 0.5, source: 'unit-test' }
  const prov = resolveMonsterProgression(pp, goblin)
  assert.equal(prov.moveSpeedPxPerSec, 150)
  assert.ok(prov.fallbackUsed.includes('monster.moveSpeed.toPxPerSec'))
  assert.ok(prov.warnings.some((w) => w.includes('monster.moveSpeed.toPxPerSec') && w.includes('provisional')))
  const pu: any = structuredClone(P)
  pu.monster.moveSpeed.toPxPerSec = { status: 'unverified', value: 2, source: 'unit-test' }
  assert.ok(Math.abs(resolveMonsterProgression(pu, goblin).moveSpeedPxPerSec - 69.23076923076923) < 1e-9, 'unverified 带 value 不采用 → 仍走 legacy 包络')
  // moveSpeed<=0 时即使 profile 覆盖也保持 0（不移动）
  const zeroCovered = resolveMonsterProgression(pv, { ...goblin, moveSpeed: 0 })
  assert.equal(zeroCovered.moveSpeedPxPerSec, 0)
})
