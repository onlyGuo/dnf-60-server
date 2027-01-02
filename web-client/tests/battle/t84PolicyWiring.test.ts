// t84（round-7 F2）引擎消费层：经真实 profile JSON 解析出的 lineA.hitRecoveryPolicy / pushAsidePolicy 驱动 t83 修复后的
//   resolveT80MonsterHitstun（默认 pc-evidence=199ms 不消费 hitRecovery；web-formula 显式 opt-in 才用旧 web 公式）
//   与 resolveT80MonsterKnockbackSpeed（默认 reaction=不消费 knockbackX，保持 reaction 原速 800/400；legacy-go-times-3.6 显式 opt-in 才 ×3.6）。
// 用的是 parsePhysicsProfile / registerPhysicsProfile+loadPhysicsProfileDetailed 解析出的 profile 对象（不是手工克隆字段的 DEFAULT_PHYSICS_PROFILE）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveT80MonsterHitstun, resolveT80MonsterKnockbackSpeed } from '../../src/dungeonEngine.ts'
import { A12_BASELINE_PROFILE } from '../../src/data-pvf/index.ts'
import {
  DEFAULT_PHYSICS_PROFILE,
  parsePhysicsProfile,
  registerPhysicsProfile,
  loadPhysicsProfileDetailed,
} from '../../src/data/physicsProfile.ts'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData.ts'

const P = A12_BASELINE_PROFILE as any
const V = P as any

function withLineA(over: Record<string, unknown>): any {
  const lineA: any = JSON.parse(JSON.stringify(CH12_LINEA))
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete lineA[k]
    else lineA[k] = v
  }
  const res = parsePhysicsProfile(CH12_PROFILE, lineA)
  assert.ok(res.profile, `parsePhysicsProfile 应成功：${JSON.stringify(res.warnings.slice(0, 3))}`)
  return res.profile
}

test('t84/F2 默认 profile（DEFAULT/ch12 JSON 解析）：resolveT80MonsterHitstun 默认 pc-evidence 199ms（不消费 hitRecovery）', () => {
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.hitRecoveryPolicy, 'pc-evidence')
  assert.equal(loadPhysicsProfileDetailed('ch12').profile!.lineA.hitRecoveryPolicy, 'pc-evidence')
  for (const rec of [0, 500, 900, 1400]) {
    const r = resolveT80MonsterHitstun({ profile: DEFAULT_PHYSICS_PROFILE, versionProfile: V, reactionClass: 1, baseDelayMs: 199, hitRecovery: rec })
    assert.equal(r.policy, 'pc-evidence', `hitRecovery=${rec}: 默认策略 pc-evidence`)
    assert.equal(r.delayMs, 199, `hitRecovery=${rec}: 默认不消费 hitRecovery（硬直仍 199ms）`)
    assert.ok(r.warnings.some((w) => w.includes('hitRecovery not consumed')))
  }
})

test('t84/F2 JSON 注入 hitRecoveryPolicy=web-formula → 解析后策略切换到旧 web 公式（provisional 告警+登记）', () => {
  const prof = withLineA({ hitRecoveryPolicy: 'web-formula' })
  assert.equal(prof.lineA.hitRecoveryPolicy, 'web-formula', '经 parsePhysicsProfile 解析后保留 web-formula')
  const r = resolveT80MonsterHitstun({ profile: prof, versionProfile: V, reactionClass: 1, baseDelayMs: 199, hitRecovery: 900 })
  assert.equal(r.policy, 'web-formula')
  assert.equal(r.delayMs, Math.round(520 - 900 * 0.22), '520−0.22×900=322')
  assert.ok(r.warnings.some((w) => w.includes("hitRecoveryPolicy='web-formula'") && w.includes('provisional') && w.includes('322')))
  assert.ok(r.fallbackUsed.length > 0, 'web-formula 走回退表登记')
  // 恢复默认 JSON 后策略回到 pc-evidence
  const profDefault = withLineA({})
  const r2 = resolveT80MonsterHitstun({ profile: profDefault, versionProfile: V, reactionClass: 2, baseDelayMs: 199, hitRecovery: 900 })
  assert.equal(r2.policy, 'pc-evidence')
  assert.equal(r2.delayMs, 199)
})

test('t84/F2 默认 profile（JSON 解析）：resolveT80MonsterKnockbackSpeed 默认 reaction（不消费 knockbackX，reaction 800/400 保持）', () => {
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.pushAsidePolicy, 'reaction')
  for (const kb of [30, 100, 450, 7100]) {
    const r = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: kb, profile: DEFAULT_PHYSICS_PROFILE })
    assert.equal(r.speed, 800, `kb=${kb}: 默认 reaction → 仍 800（不消费）`)
    assert.equal(r.pushApplied, false)
    assert.equal(r.policy, 'reaction')
    assert.ok(r.warnings.some((w) => w.includes('未消费') && w.includes('默认 reaction')))
  }
  const down = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 400, decayEnabled: true, knockbackX: 30, profile: DEFAULT_PHYSICS_PROFILE })
  assert.equal(down.speed, 400, 'down reaction 默认仍 400')
  // reactionClass=1 的初速（reaction 800）在默认策略下保持；负值文案仍区分（t83/F5 保持）
  const neg = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: -850, profile: DEFAULT_PHYSICS_PROFILE })
  assert.equal(neg.speed, 800)
  assert.ok(neg.warnings.some((w) => w.includes('负值（语义未评估）')))
})

test('t84/F2 JSON 注入 pushAsidePolicy=legacy-go-times-3.6 → 解析后 opt-in ×3.6 生效（provisional 告警+登记）', () => {
  const prof = withLineA({ pushAsidePolicy: 'legacy-go-times-3.6' })
  assert.equal(prof.lineA.pushAsidePolicy, 'legacy-go-times-3.6', '经 parsePhysicsProfile 解析后保留 legacy-go-times-3.6')
  const r = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 30, profile: prof })
  assert.equal(r.speed, 108, 'opt-in：30×3.6=108')
  assert.equal(r.pushApplied, true)
  assert.equal(r.policy, 'legacy-go-times-3.6')
  assert.ok(r.warnings.some((w) => w.includes('108') && w.includes('legacy-go-times-3.6') && w.includes('provisional')))
  assert.ok(r.fallbackUsed.includes('ext:t80.pushAside.legacyGoTimes3_6'))
  // 恢复默认
  const profDefault = withLineA({})
  const def = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 30, profile: profDefault })
  assert.equal(def.speed, 800)
  assert.equal(def.policy, 'reaction')
})

test('t84/F2 registerPhysicsProfile + loadPhysicsProfileDetailed 路径：注入的 opt-in policy 经 load 后驱动 resolveT80* 切换', () => {
  const raw = JSON.parse(JSON.stringify(CH12_PROFILE))
  const lineA: any = JSON.parse(JSON.stringify(CH12_LINEA))
  lineA.hitRecoveryPolicy = 'web-formula'
  lineA.pushAsidePolicy = 'legacy-go-times-3.6'
  registerPhysicsProfile('t84wire', raw, lineA)
  const loaded = loadPhysicsProfileDetailed('t84wire')
  assert.ok(loaded.profile)
  assert.equal(loaded.profile!.lineA.hitRecoveryPolicy, 'web-formula')
  assert.equal(loaded.profile!.lineA.pushAsidePolicy, 'legacy-go-times-3.6')
  const h = resolveT80MonsterHitstun({ profile: loaded.profile, versionProfile: V, reactionClass: 1, baseDelayMs: 199, hitRecovery: 900 })
  assert.equal(h.policy, 'web-formula')
  assert.equal(h.delayMs, 322)
  const k = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 30, profile: loaded.profile })
  assert.equal(k.policy, 'legacy-go-times-3.6')
  assert.equal(k.speed, 108)
  // 未注入 opt-in 的 ch12 加载路径仍默认（pc-evidence/reaction）
  const ch12 = loadPhysicsProfileDetailed('ch12')
  assert.ok(ch12.profile)
  const hDef = resolveT80MonsterHitstun({ profile: ch12.profile, versionProfile: V, reactionClass: 1, baseDelayMs: 199, hitRecovery: 900 })
  assert.equal(hDef.policy, 'pc-evidence')
  assert.equal(hDef.delayMs, 199)
  const kDef = resolveT80MonsterKnockbackSpeed({ reactionSpeed: 800, decayEnabled: true, knockbackX: 30, profile: ch12.profile })
  assert.equal(kDef.policy, 'reaction')
  assert.equal(kDef.speed, 800)
})
