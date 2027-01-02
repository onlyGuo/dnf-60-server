// t84（round-7 F7 / F6）数据层策略字段与 clampSource 语义：
//  F7（low）：monster.attackSpeed.scalePolicy 类型落点；t102 起 A12 基线/profile JSON 显式 'divide'（PVF 语义依据；EXE 消费点待证），
//    从 profiles.ts / profileData.ts / 真实 JSON 读取出 'divide'（数据驱动测试，非手工克隆字段），JSON 改成 'legacy' 后旧不缩放基线生效；
//  F6（low）：resolveCooldown 的 clampSource 仅在 clampApplied !== 'none' 时表示实际钳制来源（未夹紧 → 'none'）；
//    fallbackUsed 含 clamp 键仅表示消费/评估了回退表上下界（provisional 告警+登记），不代表实际夹紧。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  PROVISIONAL_FALLBACKS,
  validateVersionProfile,
  decideMonsterAction,
  resolveCooldown,
  parseMobScript,
} from '../../src/data-pvf/index.ts'
import { CH12_PROFILE } from '../../src/data/profileData.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB = path.resolve(HERE, '..', '..')
const ROOT = path.resolve(WEB, '..')
const FIX = (name: string): string => fs.readFileSync(path.join(HERE, 'fixtures', name), 'utf8')
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'))
const P = A12_BASELINE_PROFILE

/* ============================== F7：scalePolicy 落点与数据驱动 ============================== */

test('t102（改自 t84/F7）A12 基线与 profile JSON 显式 monster.attackSpeed.scalePolicy=divide；schema 放行且 validateVersionProfile 通过', () => {
  // 类型/数据层落点（profiles.ts 的 A12_BASELINE_PROFILE）
  assert.equal((P.monster as any)?.attackSpeed?.scalePolicy, 'divide', 'A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy 应显式 divide（t102）')
  // 真实 JSON：web-client/src/data/profiles/ch12.profile.json、Go 侧嵌入副本、docs 契约示例
  const srcJson = readJson(path.join(WEB, 'src', 'data', 'profiles', 'ch12.profile.json'))
  const coreJson = readJson(path.join(WEB, 'core', 'sim', 'profiles', 'ch12.profile.json'))
  const docJson = readJson(path.join(ROOT, 'docs', 'design', 'examples', 'a12-baseline.profile.json'))
  for (const [name, j] of [['src/data/profiles/ch12.profile.json', srcJson], ['core/sim/profiles/ch12.profile.json', coreJson], ['docs/design/examples/a12-baseline.profile.json', docJson]] as const) {
    assert.equal(j.monster.attackSpeed.scalePolicy, 'divide', `${name}: monster.attackSpeed.scalePolicy 应显式 divide（t102）`)
  }
  // profileData.ts（由 JSON 机械生成的 TS 常量）
  assert.equal((CH12_PROFILE as any).monster.attackSpeed.scalePolicy, 'divide', 'CH12_PROFILE 应从 JSON 带出 scalePolicy=divide')
  // schema 已允许该字段（additionalProperties:false 不放行会报「不允许的字段」）；validator 正向通过
  const v = validateVersionProfile(P, ['ch12', 'ch5'])
  assert.equal(v.ok, true, `validateVersionProfile(A12) 应通过；errors=${JSON.stringify(v.errors.slice(0, 4))}`)
  assert.equal(v.errors.some((e) => e.includes('scalePolicy')), false, '不得因 scalePolicy 报 schema 错误')
  // 反例：非法枚举值会被 schema 拒绝（确认 enum 生效，不是放行任意值）
  const bad: any = structuredClone(P)
  bad.monster.attackSpeed.scalePolicy = 'bogus'
  const vb = validateVersionProfile(bad, ['ch12', 'ch5'])
  assert.equal(vb.ok, false)
  assert.ok(vb.errors.some((e) => e.includes('scalePolicy') && e.includes('枚举')), `应报枚举错误：${JSON.stringify(vb.errors.filter((e) => e.includes('scalePolicy')))}`)
})

test('t102（改自 t84/F7）数据驱动：decideMonsterAction 从 A12_BASELINE_PROFILE 读取 divide（÷scale）；JSON 改 legacy 后 opt-in 旧不缩放基线生效', () => {
  const g = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  const state: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x: 600, y: 300, z: 0, facingLeft: false, attackDidHit: false }
  const target = { x: 400, y: 300, z: 0 }
  // ① 直接使用 profiles.ts 的 A12_BASELINE_PROFILE（数据来自 profile，不是手工克隆对象）
  const div = decideMonsterAction({ profile: P, mob: { ...g, attackSpeed: 400 }, state, target, dtMs: 1000 / 60, rng: () => 0.5 })
  assert.equal(div.attackSpeedScalePolicy, 'divide', 't102 A12 基线显式 divide → ÷scale')
  assert.equal(div.attackSpeedScaleApplied, true)
  assert.equal(div.attackSpeedScale, 0.4, 'goblin [attack speed]=400 → scale 0.4（div apply）')
  assert.ok(div.warnings.some((w) => w.includes('t102') && w.includes('divide')), 'divide 默认路径应有告警（PVF 语义依据、EXE 消费点待证）')
  // ② JSON 往返（模拟从 profile JSON 加载）：scalePolicy 仍为 divide → divide
  const fromJson: any = JSON.parse(JSON.stringify(P))
  assert.equal(fromJson.monster.attackSpeed.scalePolicy, 'divide')
  const div2 = decideMonsterAction({ profile: fromJson, mob: { ...g, attackSpeed: 400 }, state, target, dtMs: 1000 / 60, rng: () => 0.5 })
  assert.equal(div2.attackSpeedScalePolicy, 'divide')
  assert.equal(div2.attackSpeedScaleApplied, true)
  // ③ JSON 配置把 scalePolicy 改为 legacy → 显式 opt-in 旧不缩放基线生效（策略字段驱动行为，不是硬编码）
  fromJson.monster.attackSpeed.scalePolicy = 'legacy'
  const legacy = decideMonsterAction({ profile: fromJson, mob: { ...g, attackSpeed: 400 }, state, target, dtMs: 1000 / 60, rng: () => 0.5 })
  assert.equal(legacy.attackSpeedScalePolicy, 'legacy')
  assert.equal(legacy.attackSpeedScaleApplied, false)
  assert.ok(legacy.fallbackUsed.includes('ext:monster.attackSpeed.scalePolicy'), 'legacy opt-in 应登记策略键（provisional）')
  assert.ok(legacy.warnings.some((w) => w.includes("scalePolicy='legacy'")), 'legacy opt-in 应告警（provisional）')
})

/* ============================== F6：clampSource 语义 ============================== */

test('t84/F6 clampSource 仅表示实际钳制来源：未夹紧（默认/profile 已启用未触发/legacy 未触发）→ none；实际夹紧 → 来源', () => {
  // 默认不钳制（A12 profile unverified/null）
  const d = resolveCooldown({ profile: P, baseCooldownMs: 100 })
  assert.equal(d.cooldownMs, 100)
  assert.equal(d.clampApplied, 'none')
  assert.equal(d.clampSource, 'none')
  assert.equal(d.fallbackUsed.includes('combat.cooldown.clampMinMs'), false)

  // profile verified 上下界：夹紧时 clampSource='profile'；未夹紧时 clampSource='none'
  const pv: any = structuredClone(P)
  pv.combat.cooldown.clampMinMs = { status: 'verified', value: 1000, source: 'unit-test' }
  pv.combat.cooldown.clampMaxMs = { status: 'verified', value: 50000, source: 'unit-test' }
  const lo = resolveCooldown({ profile: pv, baseCooldownMs: 500 })
  assert.equal(lo.clampApplied, 'min')
  assert.equal(lo.clampSource, 'profile')
  const hi = resolveCooldown({ profile: pv, baseCooldownMs: 60000 })
  assert.equal(hi.clampApplied, 'max')
  assert.equal(hi.clampSource, 'profile')
  const mid = resolveCooldown({ profile: pv, baseCooldownMs: 40000 })
  assert.equal(mid.clampApplied, 'none')
  assert.equal(mid.clampSource, 'none', 'F6：未实际夹紧 → clampSource=none（不把已启用上下界误读为已钳制）')
  assert.equal(mid.warnings.some((w) => w.includes('[combat.cooldown.clamp]')), false)

  // legacy=true：夹紧时 'legacy-fallback'；未夹紧时 'none'，但 fallbackUsed 仍登记两键（消费回退表上下界）且 provisional
  const legacyLo = resolveCooldown({ profile: P, baseCooldownMs: 100, useLegacyClampFallback: true })
  assert.equal(legacyLo.clampApplied, 'min')
  assert.equal(legacyLo.clampSource, 'legacy-fallback')
  const legacyMid = resolveCooldown({ profile: P, baseCooldownMs: 5000, useLegacyClampFallback: true })
  assert.equal(legacyMid.cooldownMs, 5000)
  assert.equal(legacyMid.clampApplied, 'none')
  assert.equal(legacyMid.clampSource, 'none', 'F6：legacy=true 未实际夹紧 → clampSource=none')
  assert.ok(legacyMid.fallbackUsed.includes('combat.cooldown.clampMinMs'), '消费回退表 → 仍登记 min 键')
  assert.ok(legacyMid.fallbackUsed.includes('combat.cooldown.clampMaxMs'), '消费回退表 → 仍登记 max 键')
  assert.equal(legacyMid.warnings.some((w) => w.includes('[combat.cooldown.clamp]')), false, '未夹紧不产生 clamp 说明告警')
  assert.equal(legacyMid.provisional, true, '消费回退表值 → provisional=true（fallbackUsed 非空；不代表实际夹紧）')

  // provisional profile 钳制：实际夹紧 → 'profile'；未夹紧 → 'none'（仍登记 provisional 键 + 告警）
  const pp: any = structuredClone(P)
  pp.combat.cooldown.clampMinMs = { status: 'provisional', value: 900, source: 'unit-test' }
  const pLo = resolveCooldown({ profile: pp, baseCooldownMs: 100 })
  assert.equal(pLo.clampApplied, 'min')
  assert.equal(pLo.clampSource, 'profile')
  const pNone = resolveCooldown({ profile: pp, baseCooldownMs: 5000 })
  assert.equal(pNone.clampApplied, 'none')
  assert.equal(pNone.clampSource, 'none')
  assert.ok(pNone.fallbackUsed.includes('combat.cooldown.clampMinMs'))
  assert.ok(pNone.warnings.some((w) => w.includes('[combat.cooldown.clampMinMs]') && w.includes('provisional')))
  // 回退表键仍保留数值（供显式 legacy / registry 校验）；默认不消费
  assert.equal(PROVISIONAL_FALLBACKS['combat.cooldown.clampMinMs']?.value, 700)
  assert.equal(PROVISIONAL_FALLBACKS['combat.cooldown.clampMaxMs']?.value, 25000)
})
