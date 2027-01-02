// t17 验收：线 B（t13）数据驱动契约（DMG-01..06 / SKILL-01,04,10 / AI-01..08 / PVF-08..11）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/data-acceptance.test.ts
// 说明：本文件断言「数据/纯逻辑模块层」契约；运行时（dungeonEngine）尚未接入部分在 docs/test/acceptance-matrix.md 标 partial/blocked（t20 集成）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  A5_DRAFT_PROFILE,
  PROVISIONAL_FALLBACKS,
  computeDamage,
  resolveCooldown,
  resolveMpCost,
  resolveSkillMultiplierFromLevelInfo,
  resolveMonsterProgression,
  resolveMonsterReach,
  resolveMonsterHitstunMs,
  computeMonsterMaxHp,
  computeMonsterAttackDamage,
  decideMonsterAction,
  parseAtkScript,
  parseChrScript,
  parseMobScript,
  parseSklScript,
  parseAniScript,
  validateVersionProfile,
  resolveVersionProfile,
  manifestMatchesProfile,
  opfsRootForProfile,
  manifestSlotKey,
} from '../../src/data-pvf/index.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '..', '..')
const REPO_ROOT = path.resolve(WEB_ROOT, '..')
const FIX = (name: string): string => fs.readFileSync(path.join(WEB_ROOT, 'tests', 'data-pvf', 'fixtures', name), 'utf8')
const readJson = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'))
const P = A12_BASELINE_PROFILE

test('DMG-01/PVF-10：.atk 加载器（真实夹具 attack1 全部标签：damage -15 / physic / damage / push 30 / liftUp 30 / hit down）', () => {
  const a = parseAtkScript(FIX('swordman-attack1.atk.txt'), 'character/swordman/attackinfo/attack1.atk')
  assert.equal(a.damageBonus, -15)
  assert.equal(a.attackType, 'physic')
  assert.equal(a.damageReaction, 'damage')
  assert.equal(a.pushAside, 30)
  assert.equal(a.liftUp, 30)
  assert.equal(a.attackDirection, 'hit down')
  assert.equal(a.hitStop, undefined, 'A12 .atk 无 hit stop 标签；不得从 PVF 解析出 hitStop')
  const c = parseAtkScript(FIX('thief-cutandgrabbackhit.atk.txt'), 'character/thief/attackinfo/cutandgrabbackhit.atk')
  assert.equal(c.forceHitStunTime, 1000)
})

test('DMG-02：普攻三段 .atk 数据（真实 A12 导出 attack1/2/3：damage -15/0/+20，reaction damage/damage/down，liftUp 30/0/300）', () => {
  const exported = readJson(path.join(REPO_ROOT, 'analysis/pvf/params/atk.json'))
  const files = exported.files
  const a1 = files['character/swordman/attackinfo/attack1.atk']
  const a2 = files['character/swordman/attackinfo/attack2.atk']
  const a3 = files['character/swordman/attackinfo/attack3.atk']
  assert.ok(a1 && a2 && a3, '真实导出需包含 swordman attack1/2/3')
  assert.equal(a1.damageBonus, -15)
  // attack2.atk 实际没有 [damage bonus] 标签（缺失 = 0 默认）；不是导出遗漏
  assert.equal(a2.damageBonus ?? 0, 0)
  assert.equal(a3.damageBonus, 20)
  assert.equal(a1.damageReaction, 'damage')
  assert.equal(a2.damageReaction, 'damage')
  assert.equal(a3.damageReaction, 'down')
  assert.equal(a3.liftUp, 300)
  assert.equal(a3.pushAside, 40)
  // core.json 的三段攻击数据与 PVF 一致（非编造）；hitStop 是工具默认值必须标 provisional
  const core = readJson(path.join(WEB_ROOT, 'tests/core.json'))
  assert.equal(core.swordman.attacks.attack1.damageBonus, -15)
  assert.equal(core.swordman.attacks.attack3.reaction, 'down')
  assert.equal(core.swordman.attacks.attack1.hitStop, 60)
})

test('DMG-03/06：computeDamage 确定性 RNG + 暴击/背击/倍率/浮动 + 显式回退表（provisional）', () => {
  const args = { profile: P, attackPower: 200, skillMultiplier: 2, atk: { damageBonus: 0, absoluteDamage: 0, damagePercent: 100 }, critRate: 1, critDamageMultiplier: 1.5, backAttackMultiplier: 1, rng: () => 0.5 }
  const a = computeDamage(args as any)
  const b = computeDamage(args as any)
  assert.equal(a.damage, 600) // 200*2*1.5*1.0
  assert.equal(a.crit, true)
  assert.deepEqual(a.randomDraws, [0.5, 0.5])
  assert.equal(b.damage, a.damage)
  assert.deepEqual(b.randomDraws, a.randomDraws)
  const f = computeDamage({ profile: P, attackPower: 100, skillMultiplier: 1, rng: () => 0.5 })
  assert.equal(f.critRateUsed, 0.28)
  assert.equal(f.critMultiplierUsed, 1.5)
  assert.equal(f.backAttackMultiplierUsed, 1.08)
  assert.equal(f.provisional, true)
  for (const k of ['combat.crit.rate', 'combat.crit.damageMultiplier', 'combat.crit.backAttackMultiplier', 'combat.variance.damageRoll']) {
    assert.ok(f.fallbackUsed.includes(k), `fallbackUsed 应含 ${k}`)
    assert.ok(PROVISIONAL_FALLBACKS[k], `回退表应登记 ${k}`)
  }
  const zero = computeDamage({ profile: P, attackPower: 100, skillMultiplier: 1, atk: { damagePercent: 100, damageBonus: 20, absoluteDamage: 10 }, critRate: 0, critDamageMultiplier: 1, backAttackMultiplier: 1, rng: () => 0 })
  assert.equal(zero.variance, 0.92)
  assert.equal(zero.damage, 121)
})

test('DMG-04/PVF-11：.chr 真实夹具（gunner 820/490/600/80/160/160/6；atfighter 880/470/6 行武器表）', () => {
  const g = parseChrScript(FIX('gunner.chr.txt'), 'character/gunner/gunner.chr')
  assert.equal(g.job, 'gunner')
  assert.equal(g.initialValues.moveSpeed, 820)
  assert.equal(g.initialValues.jumpPower, 490)
  assert.equal(g.initialValues.hitRecovery, 600)
  assert.equal(g.initialValues.jumpSpeed, 80)
  assert.equal(g.initialValues.hpMax, 160)
  assert.equal(g.initialValues.mpMax, 160)
  assert.equal(g.initialValues.physicalAttack, 6)
  const a = parseChrScript(FIX('atfighter.chr.txt'), 'character/fighter/atfighter.chr')
  assert.equal(a.initialValues.moveSpeed, 880)
  assert.equal(a.weaponHitInfo.length, 6)
  assert.equal(a.weaponSkillInfo.length, 6)
  assert.ok(a.growBlocks.some((x: any) => x.growType >= 1))
})

test('SKILL-01/PVF-09：.skl 真实夹具（moonlightslash dungeon consumeMp [17,130]/coolTime [4000,4000]/pvp [5000,5000]/adv 10,20）', () => {
  const s = parseSklScript(FIX('moonlightslash.skl.txt'), 'skill/swordman/moonlightslash.skl')
  assert.equal(s.type, 'active')
  assert.equal(s.skillClass, 3)
  assert.ok((s.maxLevel ?? 0) > 1)
  const dg = s.modes.dungeon!
  assert.deepEqual(dg.consumeMp, [17, 130])
  assert.deepEqual(dg.coolTimeMs, [4000, 4000])
  assert.ok((dg.levelInfoCols ?? 0) >= 2)
  assert.ok((dg.levelInfoRows?.length ?? 0) > 0)
  assert.equal(dg.levelInfoRows![0].length, dg.levelInfoCols)
  assert.deepEqual(s.skillCommandAdvantage, { cooldownRaw: 10, mpRaw: 20 })
  assert.deepEqual(s.modes.pvp!.coolTimeMs, [5000, 5000])
  const j = parseSklScript(FIX('jumppowerup.skl.txt'), 'skill/swordman/jumppowerup.skl')
  assert.equal(j.consumeMp[0], 13)
  assert.equal(j.consumeMp[1], 32)
  assert.equal(j.coolTimeMs[0], 25000)
  assert.equal(j.coolTimeMs[1], 105000)
  assert.equal(j.levelInfoCols, 1)
  assert.equal(j.staticData[0], 200)
  assert.ok(fs.existsSync(path.join(WEB_ROOT, 'tests/data-pvf/fixtures/upperslash.skl.txt')))
})

test('SKILL-04/10：resolveCooldown / resolveMpCost / level-info 倍率（t79/SA2-04：冷却默认直用 PVF [cool time] 真值，不再自造 clamp 700..25000；缺字段仍 2400；1.65+0.13×Lv 已移除）', () => {
  const cd = resolveCooldown({ profile: P, coolTimeValues: [2000, 4000], level: 1, maxLevel: 5 })
  assert.equal(cd.baseMs, 2000)
  assert.equal(cd.cooldownMs, 2000)
  // t79（SA2-04）：默认不再用自造 clampMinMs/clampMaxMs 改写 PVF 真值 → 不登记 clamp 回退键
  assert.ok(!cd.fallbackUsed.includes('combat.cooldown.clampMinMs'), '默认不应用自造冷却下限（t79 已移除 clampMinMs 消费）')
  assert.ok(!cd.fallbackUsed.includes('combat.cooldown.clampMaxMs'), '默认不应用自造冷却上限（t79 已移除 clampMaxMs 消费）')
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [2000, 10000], level: 3, maxLevel: 5 }).cooldownMs, 6000)
  // t79/SA2-04：低于旧下限 700 的 PVF 真值不再被抬高 → 100 保持 100；高于旧上限 25000 不再被截断 → 40000 保持 40000
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [100, 100], level: 1, maxLevel: 1 }).cooldownMs, 100, '[100,100] 保持 100（不被 700 下限抬高）')
  assert.equal(resolveCooldown({ profile: P, coolTimeValues: [40000, 40000], level: 1, maxLevel: 1 }).cooldownMs, 40000, '[40000,40000] 保持 40000（不被 25000 上限截断）')
  assert.equal(resolveCooldown({ profile: P, baseCooldownMs: 4000, weaponCooldownMul: 1.1, commandAdvantageRaw: 10 }).cooldownMs, 4356)
  assert.equal(resolveCooldown({ profile: P }).baseMs, 2400, '缺 [cool time] 仍回退 2400')
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 1, maxLevel: 20 }).mpCost, 13)
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 10, maxLevel: 20 }).mpCost, 22)
  assert.equal(resolveMpCost({ profile: P, consumeMpValues: [13, 32], level: 20, maxLevel: 20 }).mpCost, 32)
  assert.equal(resolveMpCost({ profile: P, baseMpCost: 32, weaponMpMul: 1.2, commandAdvantageRaw: 20 }).mpCost, 38)
  assert.equal(resolveMpCost({ profile: P, level: 3 }).mpCost, 25)
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([100, 350, 100, 25]), { multiplier: 1, flatBonus: 25 })
  assert.deepEqual(resolveSkillMultiplierFromLevelInfo([860, 1167, 100, 215]), { multiplier: 8.6, flatBonus: 215 })
})

test('AI-01/AI-02/PVF-08：.mob 真实夹具与怪物移动/节奏（t73：速度=旧 Web 显式包络 clamp(moveSpeed/260,0.85,2.1)px/tick×60Hz → goblin 300→69.230769、botticelli 900→126 封顶；0/负值→0 不动；attackDelay 1500、thinkTerm 500/200，aiPattern 5 难度 × 4 路径）', () => {
  const g = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  assert.equal(g.moveSpeed, 300)
  assert.equal(g.attackSpeed, 400)
  assert.equal(g.hitRecovery, 500)
  assert.equal(g.weight, 45000)
  assert.equal(g.sight, 300)
  assert.equal(g.warlike, 60)
  assert.equal(g.attackDelayMs, 1500)
  assert.ok(g.category.includes('goblin'))
  assert.equal(g.hitStop, undefined)
  const b = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
  assert.ok(b.aiPattern)
  assert.deepEqual(Object.keys(b.aiPattern!).sort(), ['expert', 'hero', 'king', 'master', 'normal'])
  assert.equal(b.aiPattern!.hero.length, 4)
  assert.ok(b.aiPattern!.hero.every((p: string) => p.endsWith('.ai')))
  assert.ok(b.cooltimeMs.length > 0)
  assert.equal(b.thinkTermMs, 200)
  assert.equal(b.destinationChangeTermMs, 1000)
  // ---- t73：`.mob [move speed]` 直接按 px/s 未实证（t3 §5.2 U4；t56 mob.move_speed=unverified）→ 默认回退旧 Web 显式包络 ----
  // perTickPx = clamp(moveSpeed/260, 0.85, 2.1)；px/s = perTickPx × tickHz(60)
  const envelope = (moveSpeed: number) => Math.max(0.85, Math.min(2.1, moveSpeed / 260)) * 60
  const assertEnvelope = (speed: number, expected: number) => {
    assert.ok(Math.abs(expected - envelope(speed)) < 1e-9, `包络公式自检 ${speed} → ${expected}`)
    assert.ok(expected > 0 || speed <= 0)
  }
  const gp = resolveMonsterProgression(P, g)
  // goblin 300：300/260=1.153846 px/tick ×60 = 69.230769 px/s（不是 300 px/s 直消费）
  assert.equal(gp.moveSpeedPxPerSec, envelope(300), 'goblin 速度 = 旧 Web 包络 clamp(300/260,0.85,2.1)×60 = 69.230769')
  assert.ok(Math.abs(gp.moveSpeedPxPerSec - 69.23076923076923) < 1e-9)
  assert.equal(gp.moveSpeedMode, 'legacy-envelope-fallback', '默认路径显式标记回退旧包络（未实证）')
  assert.equal(gp.moveSpeedSource, 'mob', '[move speed] 来自 .mob 仍为 mob（只是换算路径回退）')
  assert.ok(Math.abs((gp.moveSpeedPerTickPx ?? NaN) - 300 / 260) < 1e-9, 'perTickPx = moveSpeed/260')
  assert.ok(gp.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), '登记 legacyEnvelope')
  for (const k of ['ext:monster.moveSpeed.legacyPerTickDivisor', 'ext:monster.moveSpeed.legacyPerTickMin', 'ext:monster.moveSpeed.legacyPerTickMax']) {
    assert.ok(gp.fallbackUsed.includes(k), `登记 ${k}`)
  }
  assert.ok(!gp.fallbackUsed.includes('monster.moveSpeed.toPxPerSec'), '默认路径不消费未实证的 px/s 直乘系数')
  assert.ok(gp.warnings.some((w: string) => w.includes('t73') && w.includes('moveSpeed/260')), '告警明示 t73 回退旧包络（未实证）')
  assert.equal(gp.attackDelayMs, 1500)
  assert.equal(gp.thinkTermMs, 500)
  const bp = resolveMonsterProgression(P, b)
  // botticelli 900：900/260=3.46 → clamp 上限 2.1 px/tick ×60 = 126 px/s（封顶）
  assertEnvelope(900, envelope(900))
  assert.equal(bp.moveSpeedPxPerSec, envelope(900), 'botticelli 速度 = 包络封顶 2.1×60 = 126')
  assert.equal(bp.moveSpeedPxPerSec, 126)
  assert.equal(bp.moveSpeedMode, 'legacy-envelope-fallback')
  assert.ok(bp.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'))
  assert.equal(bp.attackDelayMs, 1500)
  assert.equal(bp.attackDelaySource, 'fallback')
  assert.ok(bp.fallbackUsed.includes('monster.rhythm.attackDelayFallbackMs'))
  assert.equal(bp.thinkTermMs, 200)
  // ---- t73：moveSpeed <= 0（固定/不可移动怪）→ 0 不移动（旧 clamp 下限 0.85 会抬起，已修）----
  const zero = resolveMonsterProgression(P, { ...g, moveSpeed: 0 })
  assert.equal(zero.moveSpeedPxPerSec, 0, 'moveSpeed=0 → 速度 0（不移动）')
  assert.equal(zero.moveSpeedMode, 'non-positive-zero')
  assert.ok(zero.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
  const neg = resolveMonsterProgression(P, { ...g, moveSpeed: -50 })
  assert.equal(neg.moveSpeedPxPerSec, 0, 'moveSpeed<0 → 速度 0（不移动）')
  assert.equal(neg.moveSpeedMode, 'non-positive-zero')
  // 边界：1 → 下限 0.85 px/tick ×60 = 51；800/2000 → 封顶 126；缺省（无 [move speed]）→ 缺省 300 再经包络 = 69.23
  assert.equal(resolveMonsterProgression(P, { ...g, moveSpeed: 1 }).moveSpeedPxPerSec, envelope(1))
  assert.ok(Math.abs(resolveMonsterProgression(P, { ...g, moveSpeed: 1 }).moveSpeedPxPerSec - 51) < 1e-9)
  assert.equal(resolveMonsterProgression(P, { ...g, moveSpeed: 800 }).moveSpeedPxPerSec, envelope(800))
  assert.equal(resolveMonsterProgression(P, { ...g, moveSpeed: 2000 }).moveSpeedPxPerSec, envelope(2000))
  assert.ok(Math.abs(resolveMonsterProgression(P, { ...g, moveSpeed: 2000 }).moveSpeedPxPerSec - 126) < 1e-9)
  const missing = resolveMonsterProgression(P, { ...g, moveSpeed: undefined })
  assert.equal(missing.moveSpeedSource, 'fallback', '缺 [move speed] → 缺省值回退')
  assert.ok(Math.abs(missing.moveSpeedPxPerSec - envelope(300)) < 1e-9, '缺省 300 再经 t73 包络 = 69.23')
  assert.equal(missing.moveSpeedMode, 'legacy-envelope-fallback')
})

test('AI-03/05/07/08：怪物 HP（role 3=Boss）/攻击伤害/硬直/攻击距离回退链', () => {
  const w: string[] = []
  const f: string[] = []
  assert.equal(resolveMonsterHitstunMs(P, 500, w, f), 410)
  assert.equal(resolveMonsterHitstunMs(P, 2000, [], []), 220)
  assert.ok(f.includes('monster.hitRecovery.formulaScale'))
  const boss = computeMonsterMaxHp(P, 10, 2, 3)
  assert.equal(boss.role, 'boss')
  assert.equal(boss.maxHp, 7914)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 4).role, 'normal')
  assert.equal(computeMonsterMaxHp(P, 10, 2, 4).maxHp, 2083)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 1).maxHp, 3853)
  assert.equal(computeMonsterMaxHp(P, 10, 2, 0, 26).maxHp, Math.round(2083 * 1.35))
  const dmg = computeMonsterAttackDamage(P, 10, 2)
  assert.equal(dmg.damage, 86)
  assert.equal(dmg.provisional, true)
  const g = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  const ani = resolveMonsterReach(P, g, { aniAttackReachPx: 147 })
  assert.equal(ani.reachPx, 147)
  assert.equal(ani.source, 'ani.attackBoxes')
  const fb = resolveMonsterReach(P, g, { atkHitInfoValues: [-1, -1] })
  assert.equal(fb.reachPx, 72)
  assert.equal(fb.source, 'fallback')
  assert.equal(resolveMonsterReach(P, { ...g, isRanged: true }, {}).reachPx, 180)
})

test('AI-06：decideMonsterAction 状态机（t73 追逐包络速度 goblin 69.230769 px/s → 100ms 步进 6.9230769、Y×0.65=4.5、步进限幅不越过、0 速度不动；t102 默认 divide：goblin(400) windup 550/total 1300/冷却 3750、legacy opt-in 才 220/520/1387.5；attackSpeed=1000 基础契约 220/520 → hitPoint/结束/冷却 1500（不乘 jitter）；受击/倒地/死亡/冻结）', () => {
  const g = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  // 基础契约用 [attack speed]=1000（scale=1.0）：保留原测试意图（220ms hitPoint、520ms 结束）；t102 默认不乘 jitter → 冷却 1500
  const g1000 = { ...g, attackSpeed: 1000 }
  const baseState = { state: 'stay' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 600, y: 300, z: 0, facingLeft: false }
  // t73：`.mob [move speed]` 默认走旧 Web 包络 clamp(300/260,0.85,2.1)×60Hz = 69.230769 px/s；100ms 步进 = 6.9230769 px
  const stepPx73 = (300 / 260) * 60 * 0.1
  const move = decideMonsterAction({ profile: P, mob: g, state: baseState, target: { x: 500, y: 330, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(move.action, 'move')
  assert.ok(Math.abs(move.dx - -stepPx73) < 1e-9, `dx = -步进 6.9230769（实际 ${move.dx}）`)
  assert.ok(Math.abs(move.dx - -6.923076923076923) < 1e-9)
  assert.ok(Math.abs(move.dy - stepPx73 * 0.65) < 1e-9, `dy = 步进×Y 缩放 0.65 = 4.5（实际 ${move.dy}）`)
  assert.ok(Math.abs(move.dy - 4.5) < 1e-9)
  assert.ok(Math.abs(move.speedPxPerSec - 69.23076923076923) < 1e-9, '速度 = 旧 Web 包络 69.230769 px/s（不是 300 直消费）')
  // t73：步进限幅——目标远、dt 极大（stepPx 1384.6 ≫ 距离 200）→ 不越过停步阈值（不越过玩家到另一侧）
  const bigDt = decideMonsterAction({ profile: P, mob: g, state: { ...baseState, x: 700 }, target: { x: 500, y: 300, z: 0 }, dtMs: 20000, rng: () => 0.5 })
  assert.equal(bigDt.action, 'move')
  assert.ok(bigDt.dx < 0, '朝左追（dx 为负）')
  assert.ok(Math.abs(bigDt.dx - -(200 - 12)) < 1e-9, `步进被限幅到 |dx|-停步阈值 12 = -188（实际 ${bigDt.dx}）`)
  assert.ok(700 + bigDt.dx > 500, '新位置仍在玩家右侧、不越过玩家')
  assert.ok(Math.abs(700 + bigDt.dx - 512) < 1e-9, '停在距玩家 12px 的停步阈值处')
  // t73：moveSpeed<=0（固定/不可移动怪）→ 速度 0、不移动
  const zeroState = { ...baseState, x: 700 }
  const zeroMove = decideMonsterAction({ profile: P, mob: { ...g, moveSpeed: 0 }, state: zeroState, target: { x: 500, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 })
  assert.equal(zeroMove.speedPxPerSec, 0, 'moveSpeed=0 → 速度 0')
  assert.equal(zeroMove.dx, 0, '0 速度 → dx=0 不移动')
  assert.equal(zeroMove.dy, 0, '0 速度 → dy=0 不移动')
  const near = { ...baseState, x: 550, facingLeft: true }
  const attack = decideMonsterAction({ profile: P, mob: g, state: near, target: { x: 500, y: 300, z: 0 }, dtMs: 16, rng: () => 0.5 })
  assert.equal(attack.action, 'attack')
  const cooling = { ...near, aiCooldownMs: 500 }
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: cooling, target: { x: 500, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 }).action, 'stay')
  const attackState = { state: 'attack' as const, stateMs: 0, hitstunMs: 320, aiCooldownMs: 0, x: 550, y: 300, z: 0, facingLeft: true, attackDidHit: false }
  // ---- 基础契约（attackSpeed=1000 → scale 1）----
  const baseHit = decideMonsterAction({ profile: P, mob: g1000, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(baseHit.attack?.windupMs, 220, 'attackSpeed=1000 时 windup 仍 220ms')
  assert.equal(baseHit.attack?.totalMs, 520, 'attackSpeed=1000 时 total 仍 520ms')
  assert.equal(baseHit.attack?.baseWindupMs, 220)
  assert.equal(baseHit.attack?.baseTotalMs, 520)
  assert.equal(baseHit.attack?.hitPoint, true, '基础契约：220ms 到达命中时点')
  const baseEnd = decideMonsterAction({ profile: P, mob: g1000, state: { ...attackState, stateMs: 500 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(baseEnd.nextState, 'stay', '基础契约：500+30ms 后回到 stay')
  assert.equal(baseEnd.nextAiCooldownMs, 1500, 't102：基础契约冷却 1500（jitter 默认 1.0）')
  // ---- 真实 goblin（[attack speed] 400 → attackSpeedScale 0.4）：t102 默认 divide → ÷scale ----
  const go400Early = decideMonsterAction({ profile: P, mob: g, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(go400Early.attack?.windupMs, 550, 't102 默认 divide go(400)：windup 220/0.4=550')
  assert.equal(go400Early.attack?.totalMs, 1300, 't102 默认 divide go(400)：total 520/0.4=1300')
  assert.equal(go400Early.attack?.hitPoint, false, 't102 默认 divide go(400)：220ms 尚未到 550ms')
  assert.equal(go400Early.attackSpeedScale, 0.4)
  assert.equal(go400Early.attackSpeedScalePolicy, 'divide')
  assert.equal(go400Early.attackSpeedScaleApplied, true)
  assert.ok(go400Early.warnings.some((w: string) => w.includes('t102') && w.includes('divide')), 'divide 告警可见（PVF 语义依据、EXE 消费点待证）')
  assert.ok(go400Early.fallbackUsed.includes('ext:monster.attackSpeed.scalePolicy'), '策略键登记')
  const divEnd = decideMonsterAction({ profile: P, mob: g, state: { ...attackState, stateMs: 1290 }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(divEnd.nextState, 'stay', 'divide：1290+30ms 到 total 1300ms → stay')
  assert.equal(divEnd.nextAiCooldownMs, 1500 / 0.4, 'divide go(400)：冷却 3750（不乘 jitter）')
  // ---- legacy 显式 opt-in：旧 Web 不缩放基线 → 220/520、冷却 1500×0.925 ----
  const pLegacy = structuredClone(P)
  ;(pLegacy.monster as any).attackSpeed.scalePolicy = 'legacy'
  const legEarly = decideMonsterAction({ profile: pLegacy, mob: g, state: attackState, target: { x: 500, y: 300, z: 0 }, dtMs: 220, rng: () => 0.5 })
  assert.equal(legEarly.attackSpeedScalePolicy, 'legacy')
  assert.equal(legEarly.attackSpeedScaleApplied, false)
  assert.equal(legEarly.attack?.hitPoint, true, 'legacy opt-in：220ms 已到命中时点')
  const legEnd = decideMonsterAction({ profile: pLegacy, mob: g, state: { ...attackState, stateMs: 490, attackDidHit: true }, target: { x: 500, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 })
  assert.equal(legEnd.nextState, 'stay', 'legacy：490+30ms 到 total 520ms → stay')
  assert.ok(Math.abs(legEnd.nextAiCooldownMs - 1500 * (0.75 + 0.5 * 0.35)) < 1e-9, 'legacy go(400)：冷却 1500×0.925（不除 scale）')
  const dmg = { ...baseState, state: 'damage' as const, stateMs: 0, hitstunMs: 400 }
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: dmg, target: { x: 400, y: 300, z: 0 }, dtMs: 50, rng: () => 0.5 }).action, 'hit')
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: { ...dmg, stateMs: 380, z: 10 }, target: { x: 400, y: 300, z: 0 }, dtMs: 150, rng: () => 0.5 }).nextState, 'damage')
  const down = { state: 'down' as const, stateMs: 0, hitstunMs: 300, aiCooldownMs: 0, x: 500, y: 300, z: 0, facingLeft: true }
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: down, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 }).nextState, 'down')
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: { ...down, stateMs: 600 }, target: { x: 400, y: 300, z: 0 }, dtMs: 30, rng: () => 0.5 }).nextState, 'stay')
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: { ...dmg, state: 'dead' }, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5 }).action, 'dead')
  assert.equal(decideMonsterAction({ profile: P, mob: g, state: dmg, target: { x: 400, y: 300, z: 0 }, dtMs: 100, rng: () => 0.5, suspended: true }).action, 'frozen')
})

test('PVF-01..05：.ani 4 处缺陷回归（0x0B ge6=4B、文本回退只看首字节误判、缺 tag 0x18/0x1A/0x01、全局 0x12/0x1C）', () => {
  function buildAni(opts: { frames?: Array<{ delay?: number; props?: Array<{ tag: number; payload: number[] }>; attackBox?: number[] }>; globalTags?: Array<{ tag: number; payload: number[] }> }): Uint8Array {
    const bytes: number[] = []
    const u16 = (v: number) => bytes.push(v & 0xff, (v >> 8) & 0xff)
    const u32 = (v: number) => bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff)
    const frames = opts.frames ?? [{ delay: 50 }]
    u16(frames.length)
    u16(1)
    const img = Buffer.from('a.img', 'ascii')
    u32(img.length)
    bytes.push(...img)
    const gt = opts.globalTags ?? []
    u16(gt.length)
    for (const g of gt) { u16(g.tag); bytes.push(...g.payload) }
    for (const f of frames) {
      if (f.attackBox) { u16(1); u16(0x0f); for (const n of f.attackBox) u32(n) } else u16(0)
      bytes.push(0xff, 0xff); u32(0); u32(0)
      const props = [...(f.props ?? []), { tag: 0x0c, payload: [f.delay ?? 100, 0, 0, 0] }]
      u16(props.length)
      for (const p of props) { u16(p.tag); bytes.push(...p.payload) }
    }
    return new Uint8Array(bytes)
  }
  // 0x0b 负载为 graphicEffect u8=6 + 4 字节扩展数据（共 6 字节；t5 §8.1 修正点：ge6 时 +4B）
  const g6 = parseAniScript('g6.ani', buildAni({ frames: [{ delay: 80, props: [{ tag: 0x0b, payload: [6, 0, 0xaa, 0xbb, 0xcc, 0xdd] }] }] }))
  assert.equal(g6.ani.frames.length, 1)
  assert.equal(g6.ani.frames[0].graphicEffect, 6)
  assert.equal(g6.ani.frames[0].delayMs, 80)
  assert.equal(g6.diagnostics.length, 0)
  // 0x01 负载 1B、0x18 负载 2B、0x1A 负载 4B（t5 §8.1 补上的帧属性标签表）
  const tags = parseAniScript('tags.ani', buildAni({ frames: [{ delay: 60, props: [{ tag: 0x01, payload: [1] }, { tag: 0x18, payload: [0x11, 0x22] }, { tag: 0x1a, payload: [1, 2, 3, 4] }] }] }))
  assert.equal(tags.ani.frames[0].delayMs, 60)
  assert.equal(tags.diagnostics.length, 0, '已知帧属性 0x01/0x18/0x1A 不应产生未知 tag 诊断')
  const glob = parseAniScript('glob.ani', buildAni({ globalTags: [{ tag: 0x12, payload: new Array(15).fill(1) }, { tag: 0x1c, payload: [2, 0] }] }))
  assert.equal(glob.ani.frames.length, 1)
  assert.equal(glob.ani.frames[0].delayMs, 50)
  assert.equal(glob.diagnostics.length, 0, '已知全局标签 0x12(15B)/0x1C(u16) 不应产生诊断')
})

test('PVF-13/A5-13..16：版本 profile 契约（A12 exact / A12 漂移 / 未知 rejected / A5 pvf-only 不继承 A12 / 校验器 / 缓存隔离）', () => {
  assert.equal(validateVersionProfile(A12_BASELINE_PROFILE, ['ch12', 'ch5']).ok, true)
  assert.equal(validateVersionProfile(A5_DRAFT_PROFILE, ['ch12', 'ch5']).ok, true)
  const fpA12 = () => ({
    pvf: { sha256: A12_BASELINE_PROFILE.detect.pvf!.sha256, size: A12_BASELINE_PROFILE.detect.pvf!.size },
    exe: { sha256: A12_BASELINE_PROFILE.detect.exe!.sha256, file: A12_BASELINE_PROFILE.detect.exe!.file, size: A12_BASELINE_PROFILE.detect.exe!.size },
  })
  const exact = resolveVersionProfile(fpA12() as any)
  assert.equal(exact.mode, 'exact')
  assert.equal(exact.profileId, 'ch12')
  assert.equal(exact.engineConstantsAllowed, true)
  const unknown = resolveVersionProfile({ pvf: { sha256: '0'.repeat(64), size: 1234 }, exe: { sha256: '1'.repeat(64) } })
  assert.equal(unknown.mode, 'rejected')
  assert.equal(unknown.profile, null)
  assert.equal(unknown.engineConstantsAllowed, false)
  // 当前 profileResolver 契约（并行成员 rev）：compatible 需 exe 命中 + 结构校验通过；
  // 不提供 structure 时视为未校验 → 不匹配(rejected)。两者都应禁止套用 A12 引擎常量。
  const a5NoStructure = resolveVersionProfile({
    pvf: { sha256: 'a'.repeat(64), size: 1 },
    exe: { sha256: A5_DRAFT_PROFILE.detect.exe!.sha256, file: A5_DRAFT_PROFILE.detect.exe!.file, size: A5_DRAFT_PROFILE.detect.exe!.size },
  })
  assert.equal(a5NoStructure.mode, 'rejected')
  assert.equal(a5NoStructure.engineConstantsAllowed, false)
  const structure = { headerOk: true, listsOk: true, ruleFilesOk: true }
  const a5 = resolveVersionProfile({
    pvf: { sha256: 'a'.repeat(64), size: 1 },
    exe: { sha256: A5_DRAFT_PROFILE.detect.exe!.sha256, file: A5_DRAFT_PROFILE.detect.exe!.file, size: A5_DRAFT_PROFILE.detect.exe!.size },
    structure,
  })
  assert.equal(a5.profileId, 'ch5')
  assert.equal(a5.matched, 'compatible')
  assert.equal(a5.mode, 'pvf-only')
  assert.equal(a5.engineConstantsAllowed, false)
  assert.ok(a5.warnings.some((w: string) => w.includes('pvf-only')))
  assert.equal(A5_DRAFT_PROFILE.engine, null)
  // A5 draft 下 computeDamage 只走显式回退表（不继承 A12 系数）
  const r = computeDamage({ profile: A5_DRAFT_PROFILE, attackPower: 100, skillMultiplier: 1, rng: () => 0.5 })
  assert.equal(r.provisional, true)
  assert.ok(r.fallbackUsed.includes('combat.crit.rate'))
  assert.equal(r.critRateUsed, 0.28)
  // 缓存与 manifest 跨版本隔离
  assert.notEqual(opfsRootForProfile('ch12'), opfsRootForProfile('ch5'))
  assert.equal(manifestMatchesProfile({ version: 'x', files: [{ path: 'Script.pvf', sha256: 'a'.repeat(64) }] }, A12_BASELINE_PROFILE), false)
  assert.equal(manifestSlotKey('v1') === manifestSlotKey('v1'), true)
})
