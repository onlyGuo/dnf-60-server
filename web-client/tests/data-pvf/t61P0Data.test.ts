// t61 P0 数据侧单测（t57 审计 A-02/A-03/A-04 + E-13 数据侧）：
//  - A-02：背击暴击率不以 unverified/回退 0 替换主暴击率；显式输入或 profile verified 才采用；
//  - A-03：`.mob [ability category][HP MAX]` 绝对值默认不参与 HP 缩放（仅显式 policy 启用旧占位）；
//  - A-04：reach 链移除 `.atk [hit info]` 候选（仅诊断），hit info [a,b] 不改变 reachPx；
//  - E-13：`.stk` 使用效果解析（真实 A12 夹具）、恢复量换算（provisional）与 StackableLoader 缓存/诊断。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  computeDamage,
  computeMonsterMaxHp,
  resolveMonsterReach,
  atkHitInfoReachCandidate,
  parseMobScript,
  parseStackableScript,
  computeStackableRecoveryDelta,
  StackableLoader,
  type ParsedStackable,
  type StackableRecoveryEffect,
} from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const SRC = (rel: string): string => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE
const goblin = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
const DMG = {
  attackPower: 100,
  skillMultiplier: 1,
  atk: { damagePercent: 100, damageBonus: 0, absoluteDamage: 0 },
}
const warnCodes = (s: ParsedStackable): string[] => s.diagnostics.filter((d) => d.level === 'warn').map((d) => d.code)

/* ============================== A-02 背击暴击率 ============================== */

test('t61/A-02 默认 A12 profile 背击：backAttackRate unverified → 保持主暴击率（不替换为回退 0），告警+登记 keepMainRate', () => {
  assert.equal(PROVISIONAL_FALLBACKS['combat.crit.backAttackRate'].value, 0)
  assert.ok(PROVISIONAL_FALLBACKS['combat.crit.backAttackRate'].note.includes('t61/A-02'))
  assert.ok(PROVISIONAL_FALLBACKS['ext:combat.crit.backAttackRate.keepMainRate'], '登记键应存在')
  const back = computeDamage({ profile: P, ...DMG, critRate: 0.28, backAttack: true, rng: () => 0.2 })
  assert.equal(back.backAttack, true)
  assert.equal(back.critRateUsed, 0.28, 'A-02：未 verified → 保持主暴击率 0.28，不得为回退 0')
  assert.equal(back.critRateSource, 'main')
  assert.equal(back.crit, true)
  assert.equal(back.fallbackUsed.includes('combat.crit.backAttackRate'), false, '不得消费回退 0')
  assert.ok(back.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'))
  assert.ok(
    back.warnings.some((w) => w.includes('[combat.crit.backAttackRate]') && w.includes('t61/A-02') && w.includes('未 verified') && w.includes('保持主暴击率')),
  )
  // 未显式传 critRate：用 profile.combat.crit.rate 回退 0.28，同样作为主暴击率
  const def = computeDamage({ profile: P, ...DMG, backAttack: true, rng: () => 0.2 })
  assert.equal(def.critRateUsed, 0.28)
  assert.equal(def.critRateSource, 'main')
  // 非背击：不登记 keepMainRate、不告警
  const fwd = computeDamage({ profile: P, ...DMG, critRate: 0.28, backAttack: false, rng: () => 0.2 })
  assert.equal(fwd.critRateSource, 'main')
  assert.equal(fwd.critRateUsed, 0.28)
  assert.equal(fwd.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'), false)
  assert.equal(fwd.warnings.some((w) => w.includes('[combat.crit.backAttackRate]')), false)
})

test('t61/A-02 显式 backAttackCritRate 优先；profile verified 才采用；带值 unverified 也不采用', () => {
  const base = { profile: P, ...DMG, critRate: 0.1, backAttack: true }
  const ex = computeDamage({ ...base, backAttackCritRate: 0.9, rng: () => 0.5 })
  assert.equal(ex.critRateSource, 'explicit-backAttack')
  assert.equal(ex.critRateUsed, 0.9)
  assert.equal(ex.crit, true)
  assert.equal(ex.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'), false)
  assert.equal(ex.warnings.some((w) => w.includes('[combat.crit.backAttackRate]')), false)
  // 显式 0 是合法输入（不是回退占位）
  const ex0 = computeDamage({ ...base, backAttackCritRate: 0, rng: () => 0 })
  assert.equal(ex0.crit, false)
  assert.equal(ex0.critRateUsed, 0)
  assert.equal(ex0.critRateSource, 'explicit-backAttack')
  assert.equal(ex0.fallbackUsed.includes('combat.crit.backAttackRate'), false)
  // profile verified 0.9 → 采用
  const pv = structuredClone(P)
  ;(pv.combat as any).crit.backAttackRate = { status: 'verified', value: 0.9, source: 'unit-test' }
  const ver = computeDamage({ profile: pv, ...DMG, critRate: 0.1, backAttack: true, rng: () => 0.5 })
  assert.equal(ver.critRateUsed, 0.9)
  assert.equal(ver.critRateSource, 'profile-verified-backAttack')
  assert.equal(ver.crit, true)
  assert.equal(ver.fallbackUsed.includes('combat.crit.backAttackRate'), false)
  assert.equal(ver.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'), false)
  assert.equal(ver.warnings.some((w) => w.includes('[combat.crit.backAttackRate]')), false)
  // unverified 即使带数值 0.9 也不采用 → 保持主暴击率 0.1；rng 0.5 → 不暴击
  const pu = structuredClone(P)
  ;(pu.combat as any).crit.backAttackRate = { status: 'unverified', value: 0.9, source: 'unit-test' }
  const unv = computeDamage({ profile: pu, ...DMG, critRate: 0.1, backAttack: true, rng: () => 0.5 })
  assert.equal(unv.crit, false)
  assert.equal(unv.critRateUsed, 0.1)
  assert.equal(unv.critRateSource, 'main')
  assert.ok(unv.fallbackUsed.includes('ext:combat.crit.backAttackRate.keepMainRate'))
  assert.ok(unv.warnings.some((w) => w.includes('未 verified')))
  // 显式 backAttackCritRate 优先于 verified profile
  const exOver = computeDamage({ ...base, profile: pv, backAttackCritRate: 0.2, rng: () => 0.5 })
  assert.equal(exOver.critRateSource, 'explicit-backAttack')
  assert.equal(exOver.critRateUsed, 0.2)
  assert.equal(exOver.crit, false)
})

/* ============================== A-03 HP MAX 绝对值 ============================== */

test('t61/A-03 goblin [HP MAX]=70 / foreman 800 默认不参与 HP 缩放（2083，同无 mob）；告警+登记 ignored', () => {
  assert.equal(goblin.hpMaxMultiplier, 70)
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.damage.hpMaxMultiplierIgnored'])
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.damage.hpMaxMultiplierIgnored'].source.includes('t61 A-03'))
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.damage.hpMaxMultiplierIgnored'].note.includes('未实证'))
  assert.ok(PROVISIONAL_FALLBACKS['ext:monster.damage.hpMaxMultiplierScale'])
  const base = computeMonsterMaxHp(P, 10, 2, 0)
  assert.equal(base.maxHp, 2083)
  const g = computeMonsterMaxHp(P, 10, 2, 0, undefined, goblin)
  assert.equal(g.maxHp, 2083, 'goblin 70 不得当 ×0.7 百分比缩放')
  assert.equal(g.maxHp, base.maxHp)
  assert.ok(g.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'))
  assert.equal(g.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierBase'), false)
  assert.equal(g.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierScale'), false)
  assert.ok(
    g.warnings.some(
      (w) => w.includes('[monster.damage.hpMaxMultiplier]') && w.includes('70') && w.includes('t61/A-03') && w.includes('未实证'),
    ),
  )
  const f = computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: 800 })
  assert.equal(f.maxHp, 2083, 'foreman 800 不得当 ×8 百分比缩放')
  assert.ok(f.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'))
  assert.ok(f.warnings.some((w) => w.includes('800') && w.includes('不参与 HP 缩放')))
  // 无 [HP MAX] 字段 → 不告警也不登记
  const none = computeMonsterMaxHp(P, 10, 2, 0, undefined, { ...goblin, hpMaxMultiplier: undefined })
  assert.equal(none.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'), false)
  assert.equal(none.warnings.some((w) => w.includes('[monster.damage.hpMaxMultiplier]')), false)
  // 0（异常值）不参与，且不告警/不登记
  const zero = computeMonsterMaxHp(P, 10, 2, 0, undefined, { ...goblin, hpMaxMultiplier: 0 })
  assert.equal(zero.maxHp, 2083)
  assert.equal(zero.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'), false)
  assert.equal(zero.warnings.some((w) => w.includes('[monster.damage.hpMaxMultiplier]')), false)
})

test('t61/A-03 仅显式 hpMaxPolicy=percent-of-base 才启用旧 provisional 占位（80→1666 / 1→60 / 10→208 / 800→16664）', () => {
  const opt = (m: number) =>
    computeMonsterMaxHp(P, 10, 2, 0, undefined, { hpMaxMultiplier: m }, { hpMaxPolicy: 'percent-of-base' })
  const h80 = opt(80)
  assert.equal(h80.maxHp, 1666)
  assert.ok(h80.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierScale'))
  assert.equal(h80.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierIgnored'), false)
  assert.ok(h80.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierBase'))
  assert.ok(h80.warnings.some((w) => w.includes('显式启用 provisional')))
  assert.equal(opt(1).maxHp, 60) // round(2083×0.01)=21 → 被 hpMin=60 钳制
  assert.equal(opt(10).maxHp, 208)
  assert.equal(opt(800).maxHp, 16664)
  const h0 = opt(0)
  assert.equal(h0.maxHp, 2083)
  assert.equal(h0.fallbackUsed.includes('ext:monster.damage.hpMaxMultiplierScale'), false)
  assert.equal(h0.warnings.some((w) => w.includes('[monster.damage.hpMaxMultiplier]')), false)
})

/* ============================== A-04 reach 链 ============================== */

test('t61/A-04 .atk [hit info] 仅诊断：hit info [a,b] 不改变 reachPx/source（无 ani → 72/180 回退；ani 优先；profile verified 采用）', () => {
  // hit info [a,b] 不改变 reachPx：与不传 hit info 一致
  const plain = resolveMonsterReach(P, goblin)
  assert.equal(plain.reachPx, 72)
  assert.equal(plain.source, 'fallback')
  assert.ok(plain.fallbackUsed.includes('monster.reachPx.melee'))
  const r200 = resolveMonsterReach(P, goblin, { atkHitInfoValues: [200, 1.0] })
  assert.equal(r200.reachPx, 72, 'hit info 首正数 200 不得当 reach')
  assert.equal(r200.source, 'fallback')
  assert.equal(r200.reachPx, plain.reachPx)
  assert.equal(r200.source, plain.source)
  assert.notEqual(r200.source, 'atk.hitInfo.unconfirmed')
  assert.ok(r200.fallbackUsed.includes('monster.reachPx.melee'))
  assert.equal(r200.fallbackUsed.includes('atk.hitInfo.unconfirmed'), false)
  assert.ok(
    r200.warnings.some((w) => w.includes('忽略 .atk [hit info]') && w.includes('t61/A-04') && w.includes('含义未确认')),
  )
  for (const v of [[50, 1], [-1, -1], [1, 1], [999, 0.5]]) {
    const r = resolveMonsterReach(P, goblin, { atkHitInfoValues: v })
    assert.equal(r.reachPx, 72)
    assert.equal(r.source, 'fallback')
    assert.ok(r.warnings.some((w) => w.includes('忽略')))
  }
  // ani 优先；传入 hit info 仍只诊断告警
  const ani = resolveMonsterReach(P, goblin, { aniAttackReachPx: 147, atkHitInfoValues: [50, 1] })
  assert.equal(ani.reachPx, 147)
  assert.equal(ani.source, 'ani.attackBoxes')
  assert.equal(ani.fallbackUsed.includes('atk.hitInfo.unconfirmed'), false)
  assert.ok(ani.warnings.some((w) => w.includes('忽略 .atk [hit info]')))
  // 远程：180 回退，hit info 不参与
  const ranged = resolveMonsterReach(P, { ...goblin, isRanged: true }, { atkHitInfoValues: [999, 1] })
  assert.equal(ranged.reachPx, 180)
  assert.equal(ranged.source, 'fallback')
  assert.ok(ranged.fallbackUsed.includes('monster.reachPx.ranged'))
  // profile verified 时才采用 profile 值，hit info 仍不覆盖
  const pv = structuredClone(P)
  ;(pv.monster as any).reachPx.melee = { status: 'verified', value: 12, source: 'unit-test' }
  const prof = resolveMonsterReach(pv, goblin, { atkHitInfoValues: [50, 1] })
  assert.equal(prof.reachPx, 12)
  assert.equal(prof.source, 'profile.monster.reachPx')
  assert.equal(prof.fallbackUsed.includes('atk.hitInfo.unconfirmed'), false)
  assert.ok(prof.warnings.some((w) => w.includes('忽略 .atk [hit info]')))
  // 纯提取函数仅作诊断（仍可用）
  assert.equal(atkHitInfoReachCandidate([50, 1]), 50)
  assert.equal(atkHitInfoReachCandidate([-1, 2.5]), 2.5)
  assert.equal(atkHitInfoReachCandidate([-1, -1]), undefined)
  // 源码回归：resolveMonsterReach 所在模块不再出现旧 source/登记 'atk.hitInfo.unconfirmed'；
  // t68/BF-R4-05：死联合成员 'atk.hitInfo.diagnostic-only' 已移除（仅诊断语义）——不再作为 source 候选
  const aiSrc = SRC('../../src/data-pvf/monsterAi.ts')
  assert.equal(aiSrc.includes("'atk.hitInfo.unconfirmed'"), false)
  assert.equal(aiSrc.includes("'atk.hitInfo.diagnostic-only'"), false, 't68/BF-R4-05：死联合成员已移除')
  assert.ok(aiSrc.includes('仅诊断兼容'), '死导出仅作诊断兼容保留（@deprecated）')
})

/* ============================== E-13 .stk 解析（真实 A12 夹具） ============================== */

const stkApple = parseStackableScript(FIX('stackable-apple_gold.stk.txt'), 'stackable/apple_gold.stk')
const stkBake = parseStackableScript(FIX('stackable-bake_grilledoctopus.stk.txt'), 'stackable/bake_grilledoctopus.stk')
const stkMana = parseStackableScript(FIX('stackable-ade_mana.stk.txt'), 'stackable/ade_mana.stk')
const stkManagm = parseStackableScript(FIX('stackable-ade_managm.stk.txt'), 'stackable/ade_managm.stk')
const stkAroma = parseStackableScript(FIX('stackable-aroma_elf.stk.txt'), 'stackable/aroma_elf.stk')
const stkApo = parseStackableScript(FIX('stackable-chaotictrump_apophis.stk.txt'), 'stackable/chaotictrump_apophis.stk')
const stk1239 = parseStackableScript(FIX('stackable-consumption_1239.stk.txt'), 'stackable/consumption_1239.stk')
const stk1233 = parseStackableScript(FIX('stackable-consumption_1233.stk.txt'), 'stackable/consumption_1233.stk')

test('t61/E-13 真实 .stk apple_gold：双 % 恢复、冷却/分组/堆叠上限与 usable job', () => {
  assert.equal(stkApple.path, 'stackable/apple_gold.stk')
  assert.equal(stkApple.name, '<13::name_1088>')
  assert.equal(stkApple.name2, '<13::name2_1088>')
  assert.equal(stkApple.stackableType, 'waste')
  assert.equal(stkApple.stackableTypeCode, 1)
  assert.equal(stkApple.attachType, 'trade')
  assert.equal(stkApple.grade, 1)
  assert.equal(stkApple.rarity, 2)
  assert.equal(stkApple.weight, 1)
  assert.equal(stkApple.minimumLevel, 1)
  assert.equal(stkApple.stackLimit, 1000)
  assert.equal(stkApple.price, 10)
  assert.equal(stkApple.coolTimeMs, 10000)
  assert.equal(stkApple.coolTimeGroup, 2)
  assert.equal(stkApple.itemGroupName, undefined)
  assert.deepEqual(stkApple.usableJobs, ['all'])
  assert.equal(stkApple.usablePeriod, undefined)
  assert.equal(stkApple.cooltimeMaintenance, undefined)
  assert.equal(stkApple.effectMaintenance, undefined)
  assert.deepEqual(stkApple.activeStatusRecovery, [])
  assert.deepEqual(stkApple.hpRecovery, { op: '%', value: 50, aux: 1000, target: 'myself', raw: '`%` 50 1000 `myself`' })
  assert.deepEqual(stkApple.mpRecovery, { op: '%', value: 50, aux: 1000, target: 'myself', raw: '`%` 50 1000 `myself`' })
  assert.deepEqual(warnCodes(stkApple), [])
})

test('t61/E-13 真实 .stk bake_grilledoctopus：+950 固定恢复、item group、价格/冷却', () => {
  assert.equal(stkBake.stackableType, 'waste')
  assert.equal(stkBake.stackableTypeCode, 1)
  assert.equal(stkBake.itemGroupName, 'animal stuff')
  assert.equal(stkBake.grade, 35)
  assert.equal(stkBake.rarity, 2)
  assert.equal(stkBake.weight, 20)
  assert.equal(stkBake.minimumLevel, 1)
  assert.equal(stkBake.stackLimit, 1000)
  assert.equal(stkBake.price, 350)
  assert.equal(stkBake.coolTimeMs, 10000)
  assert.equal(stkBake.coolTimeGroup, 2)
  assert.equal(stkBake.attachType, 'trade')
  assert.equal(stkBake.hpRecovery?.op, '+')
  assert.equal(stkBake.hpRecovery?.value, 950)
  assert.equal(stkBake.hpRecovery?.aux, 1000)
  assert.equal(stkBake.hpRecovery?.target, 'myself')
  assert.equal(stkBake.mpRecovery, undefined)
  assert.deepEqual(warnCodes(stkBake), [])
})

test('t61/E-13 真实 .stk：缺字段 undefined 不伪造（ade_mana），[explain] 无闭合不吞字段；ade_managm/aroma_elf MP 恢复', () => {
  assert.equal(stkMana.stackableType, 'waste')
  assert.equal(stkMana.stackableTypeCode, 0)
  assert.equal(stkMana.attachType, 'trade')
  assert.equal(stkMana.grade, 1, 'ade_mana 的 [explain] 无闭合文本块吞掉其后 kv → 由恢复逻辑取回')
  assert.equal(stkMana.rarity, 2)
  assert.equal(stkMana.minimumLevel, 1)
  assert.equal(stkMana.hpRecovery, undefined)
  assert.equal(stkMana.mpRecovery, undefined)
  assert.equal(stkMana.coolTimeMs, undefined)
  assert.equal(stkMana.coolTimeGroup, undefined)
  assert.equal(stkMana.stackLimit, undefined)
  assert.equal(stkMana.price, undefined)
  assert.equal(stkMana.weight, undefined)
  assert.equal(stkMana.itemGroupName, undefined)
  assert.deepEqual(warnCodes(stkMana), [], '缺失字段不伪造默认也不告警')

  assert.equal(stkManagm.attachType, 'free')
  assert.equal(stkManagm.grade, 1)
  assert.equal(stkManagm.rarity, 2)
  assert.equal(stkManagm.stackLimit, 1000)
  assert.equal(stkManagm.price, 10)
  assert.equal(stkManagm.hpRecovery, undefined)
  assert.equal(stkManagm.coolTimeMs, undefined)
  assert.equal(stkManagm.mpRecovery?.op, '%')
  assert.equal(stkManagm.mpRecovery?.value, 30)
  assert.equal(stkManagm.mpRecovery?.aux, 1000)
  assert.equal(stkManagm.mpRecovery?.target, 'myself')

  assert.equal(stkAroma.stackableType, 'waste')
  assert.equal(stkAroma.stackableTypeCode, 4)
  assert.equal(stkAroma.attachType, 'free')
  assert.equal(stkAroma.itemGroupName, 'food')
  assert.equal(stkAroma.grade, 11)
  assert.equal(stkAroma.rarity, 1)
  assert.equal(stkAroma.weight, 20)
  assert.equal(stkAroma.stackLimit, 1000)
  assert.equal(stkAroma.price, 440)
  assert.equal(stkAroma.coolTimeMs, 10000)
  assert.equal(stkAroma.coolTimeGroup, 1)
  assert.equal(stkAroma.hpRecovery, undefined)
  assert.equal(stkAroma.mpRecovery?.op, '+')
  assert.equal(stkAroma.mpRecovery?.value, 160)
  assert.equal(stkAroma.mpRecovery?.aux, 1000)
  assert.equal(stkAroma.mpRecovery?.target, 'myself')
  assert.deepEqual(warnCodes(stkAroma), [])
})

test('t61/E-13 真实 .stk：cooltime maintenance [1,1,1] / active status recovery sleep 70 myself / MP 负值样本', () => {
  assert.equal(stkApo.stackableType, 'unlimited waste')
  assert.equal(stkApo.stackableTypeCode, 0)
  assert.equal(stkApo.attachType, 'trade')
  assert.equal(stkApo.grade, 1)
  assert.equal(stkApo.rarity, 3)
  assert.equal(stkApo.weight, 10)
  assert.equal(stkApo.minimumLevel, 56)
  assert.equal(stkApo.stackLimit, 1)
  assert.equal(stkApo.coolTimeMs, 3600000)
  assert.equal(stkApo.coolTimeGroup, 101)
  assert.deepEqual(stkApo.cooltimeMaintenance, [1, 1, 1])
  assert.equal(stkApo.price, undefined)
  assert.equal(stkApo.hpRecovery, undefined)
  assert.equal(stkApo.mpRecovery, undefined)
  assert.equal(stkApo.itemGroupName, undefined)
  assert.deepEqual(warnCodes(stkApo), [])

  assert.equal(stk1239.itemGroupName, 'potion')
  assert.equal(stk1239.grade, 60)
  assert.equal(stk1239.rarity, 1)
  assert.equal(stk1239.weight, 1)
  assert.equal(stk1239.minimumLevel, 60)
  assert.equal(stk1239.stackLimit, 1000)
  assert.equal(stk1239.price, 600)
  assert.equal(stk1239.coolTimeMs, 1000)
  assert.equal(stk1239.coolTimeGroup, 10)
  assert.equal(stk1239.attachType, 'free')
  assert.equal(stk1239.activeStatusRecovery.length, 1)
  assert.equal(stk1239.activeStatusRecovery[0].status, 'sleep')
  assert.equal(stk1239.activeStatusRecovery[0].value, 70)
  assert.equal(stk1239.activeStatusRecovery[0].target, 'myself')
  assert.equal(stk1239.hpRecovery, undefined)
  assert.equal(stk1239.mpRecovery, undefined)
  assert.deepEqual(warnCodes(stk1239), [])

  assert.equal(stk1233.grade, 60, 'consumption_1233 的 [flavor text] 无闭合吞掉 grade 等 → 恢复逻辑取回')
  assert.equal(stk1233.rarity, 1)
  assert.equal(stk1233.weight, 1)
  assert.equal(stk1233.attachType, 'free')
  assert.equal(stk1233.itemGroupName, 'potion')
  assert.equal(stk1233.price, 600)
  assert.equal(stk1233.coolTimeMs, 10000)
  assert.equal(stk1233.coolTimeGroup, undefined)
  assert.equal(stk1233.hpRecovery?.op, '+')
  assert.equal(stk1233.hpRecovery?.value, 3670)
  assert.equal(stk1233.hpRecovery?.aux, 1000)
  assert.equal(stk1233.hpRecovery?.target, 'myself')
  assert.equal(stk1233.mpRecovery?.op, '+')
  assert.equal(stk1233.mpRecovery?.value, -1100, 'MP recovery 负值保留原值（不 clamp）')
  assert.equal(stk1233.mpRecovery?.aux, 1000)
  assert.equal(stk1233.mpRecovery?.target, 'myself')
  assert.deepEqual(warnCodes(stk1233), [])
})

test('t61/E-13 合成 .stk：非法 recovery/坏数字 → undefined + 诊断；effect maintenance、usable job 块、缺字段', () => {
  const bad = parseStackableScript(
    [
      '[name] `合成坏样本`',
      '[grade] abc',
      '[price] abc',
      '[weight]',
      '[cool time] not-a-number',
      '[hp recovery] `*` 10 1000 `myself`',
      '[mp recovery] broken',
      '[cooltime maintenance] x y',
      '[effect maintenance] 1 2 3',
      '[stackable type] `[waste]` 1',
      '[usable job]',
      '`[fighter]`',
      '`[Mage]`',
      '[/usable job]',
    ].join('\n'),
    'stackable/synthetic-bad.stk',
  )
  assert.equal(bad.name, '合成坏样本')
  assert.equal(bad.grade, undefined)
  assert.equal(bad.price, undefined)
  assert.equal(bad.weight, undefined, '空值 [weight] 被解析成纯块 → 缺字段 undefined（后续 kv 已恢复）')
  assert.equal(bad.coolTimeMs, undefined)
  assert.equal(bad.hpRecovery, undefined)
  assert.equal(bad.mpRecovery, undefined)
  assert.deepEqual(bad.cooltimeMaintenance, [])
  assert.deepEqual(bad.effectMaintenance, [1, 2, 3])
  assert.deepEqual(bad.usableJobs, ['fighter', 'mage'])
  assert.equal(bad.stackableType, 'waste')
  assert.equal(bad.stackableTypeCode, 1)
  const codes = warnCodes(bad)
  assert.ok(codes.includes('stackable.badNumber'), '坏数字 → stackable.badNumber')
  assert.ok(codes.filter((c) => c === 'stackable.badRecovery').length >= 2, '两条非法 recovery → 两条 badRecovery')
  for (const k of ['grade', 'price', 'cool time', 'cooltime maintenance']) {
    assert.ok(bad.diagnostics.some((d) => d.code === 'stackable.badNumber' && d.key === k), `badNumber key=${k}`)
  }

  const good = parseStackableScript(
    [
      '[usable job] `[all]`',
      '[stackable type] `[waste]` 5',
      '[active status recovery] `poison` 50 `party`',
      '[active status recovery] `sleep` 70',
      '[mp recovery] `+` -1100 1000 `myself`',
      '[cooltime maintenance] 1 0 1',
      '[effect maintenance] 2 3',
      '[usable period] 7',
      '[item group name] `food`',
    ].join('\n'),
    'stackable/synthetic-good.stk',
  )
  assert.deepEqual(good.usableJobs, ['all'], '内联 [usable job] `[all]`')
  assert.equal(good.stackableType, 'waste')
  assert.equal(good.stackableTypeCode, 5)
  assert.equal(good.activeStatusRecovery.length, 2)
  assert.equal(good.activeStatusRecovery[0].status, 'poison')
  assert.equal(good.activeStatusRecovery[0].value, 50)
  assert.equal(good.activeStatusRecovery[0].target, 'party')
  assert.equal(good.activeStatusRecovery[1].status, 'sleep')
  assert.equal(good.activeStatusRecovery[1].value, 70)
  assert.equal(good.activeStatusRecovery[1].target, undefined)
  assert.equal(good.mpRecovery?.op, '+')
  assert.equal(good.mpRecovery?.value, -1100)
  assert.deepEqual(good.cooltimeMaintenance, [1, 0, 1])
  assert.deepEqual(good.effectMaintenance, [2, 3])
  assert.equal(good.usablePeriod, 7)
  assert.equal(good.itemGroupName, 'food')
  assert.deepEqual(warnCodes(good), [])

  // 缺失几乎所有字段 → 不抛异常、字段 undefined、无诊断
  const bare = parseStackableScript('[stackable type] `[etc]` 0', 'stackable/bare.stk')
  assert.equal(bare.name, undefined)
  assert.equal(bare.grade, undefined)
  assert.equal(bare.hpRecovery, undefined)
  assert.deepEqual(bare.usableJobs, [])
  assert.deepEqual(bare.activeStatusRecovery, [])
  assert.deepEqual(warnCodes(bare), [])
})

test('t61/E-13 computeStackableRecoveryDelta：+ 固定 / % 上限百分比（provisional 告警），缺省返回 0', () => {
  const plus = computeStackableRecoveryDelta(stkBake.hpRecovery, 2000)
  assert.equal(plus.amount, 950)
  assert.equal(plus.applied, true)
  assert.equal(plus.provisional, true)
  assert.ok(plus.warnings.some((w) => w.includes('[stackable.recovery]') && w.includes('provisional')))
  const pct = computeStackableRecoveryDelta(stkApple.hpRecovery, 2000)
  assert.equal(pct.amount, 1000)
  assert.equal(pct.applied, true)
  assert.equal(pct.provisional, true)
  assert.ok(pct.warnings.some((w) => w.includes('[stackable.recovery]') && w.includes('50%') && w.includes('2000')))
  assert.equal(computeStackableRecoveryDelta(stkManagm.mpRecovery, 1000).amount, 300)
  const zero = computeStackableRecoveryDelta(stkApple.hpRecovery, 0)
  assert.equal(zero.amount, 0)
  assert.equal(zero.applied, true)
  const neg = computeStackableRecoveryDelta(stk1233.mpRecovery, 2000)
  assert.equal(neg.amount, -1100)
  assert.equal(neg.applied, true)
  assert.deepEqual(computeStackableRecoveryDelta(undefined, 1000), { amount: 0, applied: false, provisional: false, warnings: [] })
  assert.deepEqual(computeStackableRecoveryDelta(null, 1000), { amount: 0, applied: false, provisional: false, warnings: [] })
  const fake: StackableRecoveryEffect = { op: '+', value: 120, aux: 1000, target: 'myself', raw: '' }
  assert.equal(computeStackableRecoveryDelta(fake, 500).amount, 120)
})

/* ============================== E-13 StackableLoader（pvfCatalog 委托的纯逻辑） ============================== */

test('t61/E-13 StackableLoader：load/peek 缓存、notFound/readFailed 诊断（读取失败不 reject）、解析诊断带前缀', async () => {
  const lst = new Map<number, string>([
    [1078, 'stackable/bake_grilledoctopus.stk'],
    [1088, 'stackable/apple_gold.stk'],
    [2001, 'stackable/missing.stk'],
    [2002, 'stackable/throw.stk'],
    [2003, 'stackable/bad.stk'],
  ])
  const texts = new Map<string, string>([
    ['stackable/bake_grilledoctopus.stk', FIX('stackable-bake_grilledoctopus.stk.txt')],
    ['stackable/apple_gold.stk', FIX('stackable-apple_gold.stk.txt')],
    ['stackable/bad.stk', '[name] `Bad`\n[stackable type] `[waste]` 1\n[hp recovery] `*` 1 2 `myself`\n'],
  ])
  let lstCalls = 0
  const loader = new StackableLoader({
    async readLst(p: string) {
      lstCalls++
      assert.equal(p, 'stackable/stackable.lst')
      return lst
    },
    async readPvfText(p: string) {
      if (p === 'stackable/throw.stk') throw new Error('boom')
      return texts.get(p) ?? null
    },
  })
  const p1 = loader.load(1078)
  assert.equal(p1, loader.load(1078), '同一 itemId 返回同一 Promise（缓存）')
  const oct = await p1
  assert.ok(oct)
  assert.equal(oct.hpRecovery?.value, 950)
  assert.equal(oct.stackLimit, 1000)
  assert.equal(loader.peek(1078), oct, '就绪后 peek 返回同一对象')
  assert.equal(loader.peek(1088), null, '未加载 → 纯加载器 peek 返回 null（不自行触发）')
  assert.equal(lstCalls, 1, 'stackable.lst 只读一次')
  const apple = await loader.load(1088)
  assert.equal(apple?.mpRecovery?.value, 50)
  assert.equal(loader.peek(1088), apple)
  // 缺 itemId → null + notFound 诊断
  assert.equal(await loader.load(999999), null)
  assert.ok(loader.diagnostics.some((d) => d.code === 'stackable.notFound' && String(d.message).includes('999999')))
  // .stk 读取返回 null → null + readFailed
  assert.equal(await loader.load(2001), null)
  assert.ok(
    loader.diagnostics.some((d) => d.code === 'stackable.readFailed' && String(d.message).includes('stackable/missing.stk')),
  )
  // .stk 读取抛错 → null + readFailed（Promise 不 reject）
  assert.equal(await loader.load(2002), null)
  assert.ok(loader.diagnostics.some((d) => d.code === 'stackable.readFailed' && String(d.message).includes('stackable/throw.stk')))
  // 解析诊断带 `stackable:<path>: ` 前缀
  const bad = await loader.load(2003)
  assert.equal(bad?.hpRecovery, undefined)
  assert.ok(
    loader.diagnostics.some(
      (d) => d.code === 'stackable.badRecovery' && String(d.message).startsWith('stackable:stackable/bad.stk: '),
    ),
  )
  // itemId <= 0 → null 且不产生诊断
  const before = loader.diagnostics.length
  assert.equal(await loader.load(0), null)
  assert.equal(loader.diagnostics.length, before)
})

test('t61/E-13 StackableLoader：readLst 抛错 → null + readFailed（不 reject）', async () => {
  const loader = new StackableLoader({
    async readLst() {
      throw new Error('lst boom')
    },
    async readPvfText() {
      return null
    },
  })
  assert.equal(await loader.load(1), null)
  assert.ok(
    loader.diagnostics.some((d) => d.code === 'stackable.readFailed' && String(d.message).includes('stackable.lst')),
  )
  assert.equal(loader.diagnostics.length, 1)
})
