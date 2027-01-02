// t84（round-7 F2）线 A：lineA.hitRecoveryPolicy / pushAsidePolicy 经真实 profile JSON 解析路径生效（修复「白名单丢弃 → 只有手工克隆对象才生效」）。
//  - LineAExtras 新增可选字段；parsePhysicsProfile 读取并保留；非法/非字符串 → 告警并取默认；缺失 → 默认（兼容旧 profile，不告警）。
//  - 默认值显式写入 ch12.lineA.json 与 DEFAULT_PHYSICS_PROFILE：hitRecoveryPolicy='pc-evidence'（199ms 不消费 hitRecovery）、
//    pushAsidePolicy='reaction'（reaction 初速 800/400，不消费 knockbackX）；仅显式合法枚举才 opt-in（web-formula / legacy-go-times-3.6）。
//  - 覆盖 parsePhysicsProfile(直接 JSON) 与 registerPhysicsProfile + loadPhysicsProfileDetailed 两条真实路径。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  parsePhysicsProfile,
  registerPhysicsProfile,
  loadPhysicsProfileDetailed,
  collectLineAProvisionalItems,
} from '../../src/data/physicsProfile'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(HERE, '..', '..')
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'))
const lineAFiles = ['src/data/profiles/ch12.lineA.json', 'core/sim/profiles/ch12.lineA.json'] as const

test('t84/F2 默认值落在 ch12.lineA.json 与 DEFAULT_PHYSICS_PROFILE：hitRecoveryPolicy=pc-evidence、pushAsidePolicy=reaction', () => {
  for (const f of lineAFiles) {
    const raw = readJson(path.join(WEB_ROOT, ...f.split('/')))
    assert.equal(raw.hitRecoveryPolicy, 'pc-evidence', `${f}: hitRecoveryPolicy 默认 pc-evidence`)
    assert.equal(raw.pushAsidePolicy, 'reaction', `${f}: pushAsidePolicy 默认 reaction`)
  }
  // profileData.ts（由 JSON 机械生成）与 DEFAULT_PHYSICS_PROFILE（由 ch12 JSON 解析）
  assert.equal((CH12_LINEA as any).hitRecoveryPolicy, 'pc-evidence')
  assert.equal((CH12_LINEA as any).pushAsidePolicy, 'reaction')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.hitRecoveryPolicy, 'pc-evidence', '默认 profile 显式 pc-evidence')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.pushAsidePolicy, 'reaction', '默认 profile 显式 reaction')
  // 策略字段不进 provisional 清单（默认值是已实证基线，非 provisional 数值）
  assert.equal(collectLineAProvisionalItems(DEFAULT_PHYSICS_PROFILE).some((i) => i.name.includes('Policy')), false)
  assert.equal(DEFAULT_PHYSICS_PROFILE.warnings.some((w) => w.includes('hitRecoveryPolicy') || w.includes('pushAsidePolicy')), false, '默认合法值不产生策略告警')
})

test('t84/F2 JSON 注入策略生效（parsePhysicsProfile）：pc-evidence/reaction 默认；web-formula/legacy-go-times-3.6 被保留（不再 undefined）', () => {
  // 默认 JSON：解析后仍为默认值（显式保留，不是 undefined）
  const def = parsePhysicsProfile(CH12_PROFILE, CH12_LINEA)
  assert.ok(def.profile)
  assert.equal(def.profile!.lineA.hitRecoveryPolicy, 'pc-evidence')
  assert.equal(def.profile!.lineA.pushAsidePolicy, 'reaction')

  // 注入（JSON 对象，不手工克隆 DEFAULT_PHYSICS_PROFILE）：两个 opt-in 必须被 parsePhysicsProfile 保留
  const lineA: any = JSON.parse(JSON.stringify(CH12_LINEA))
  lineA.hitRecoveryPolicy = 'web-formula'
  lineA.pushAsidePolicy = 'legacy-go-times-3.6'
  const res = parsePhysicsProfile(CH12_PROFILE, lineA)
  assert.ok(res.profile)
  assert.equal(res.profile!.lineA.hitRecoveryPolicy, 'web-formula', 'JSON 解析后 hitRecoveryPolicy 应保留 web-formula（修复前 undefined）')
  assert.equal(res.profile!.lineA.pushAsidePolicy, 'legacy-go-times-3.6', 'JSON 解析后 pushAsidePolicy 应保留 legacy-go-times-3.6（修复前 undefined）')
  assert.equal(res.warnings.some((w) => w.includes('hitRecoveryPolicy') || w.includes('pushAsidePolicy')), false, '合法 opt-in 不产生非法值告警')
  // 显式 'pc-evidence' / 'reaction' 也合法
  const explicit: any = JSON.parse(JSON.stringify(CH12_LINEA))
  explicit.hitRecoveryPolicy = 'pc-evidence'
  explicit.pushAsidePolicy = 'reaction'
  const res2 = parsePhysicsProfile(CH12_PROFILE, explicit)
  assert.equal(res2.profile!.lineA.hitRecoveryPolicy, 'pc-evidence')
  assert.equal(res2.profile!.lineA.pushAsidePolicy, 'reaction')
})

test('t84/F2 registerPhysicsProfile + loadPhysicsProfileDetailed 路径：注入的 policy 字段经真实解析后保留并生效', () => {
  const raw = JSON.parse(JSON.stringify(CH12_PROFILE))
  const lineA: any = JSON.parse(JSON.stringify(CH12_LINEA))
  lineA.hitRecoveryPolicy = 'web-formula'
  lineA.pushAsidePolicy = 'legacy-go-times-3.6'
  registerPhysicsProfile('t84json', raw, lineA)
  const loaded = loadPhysicsProfileDetailed('t84json')
  assert.ok(loaded.profile, '注册后 loadPhysicsProfileDetailed 应返回 profile')
  assert.equal(loaded.mode, 'exact')
  assert.equal(loaded.profile!.lineA.hitRecoveryPolicy, 'web-formula', '经 register+load 路径 hitRecoveryPolicy 生效')
  assert.equal(loaded.profile!.lineA.pushAsidePolicy, 'legacy-go-times-3.6', '经 register+load 路径 pushAsidePolicy 生效')
  // ch12 本身加载路径仍为默认
  const ch12 = loadPhysicsProfileDetailed('ch12')
  assert.ok(ch12.profile)
  assert.equal(ch12.profile!.lineA.hitRecoveryPolicy, 'pc-evidence')
  assert.equal(ch12.profile!.lineA.pushAsidePolicy, 'reaction')
})

test('t84/F2 非法值：告警并取默认（字符串非法 / 非字符串 / null）；缺失 → 默认且不告警（兼容旧 profile）', () => {
  for (const [label, hr, pa] of [
    ['非法字符串', 'bogus', 'go-times-3.6'],
    ['非字符串数字', 123, 456],
    ['null', null, null],
    ['布尔', true, false],
  ] as const) {
    const lineA: any = JSON.parse(JSON.stringify(CH12_LINEA))
    lineA.hitRecoveryPolicy = hr
    lineA.pushAsidePolicy = pa
    const res = parsePhysicsProfile(CH12_PROFILE, lineA)
    assert.ok(res.profile)
    assert.equal(res.profile!.lineA.hitRecoveryPolicy, 'pc-evidence', `${label}: 非法 hitRecoveryPolicy 取默认 pc-evidence`)
    assert.equal(res.profile!.lineA.pushAsidePolicy, 'reaction', `${label}: 非法 pushAsidePolicy 取默认 reaction`)
    assert.ok(res.warnings.some((w) => w.includes('lineA.hitRecoveryPolicy 非法') && w.includes('pc-evidence') && w.includes(label === '非法字符串' ? 'bogus' : '')), `${label}: 应有 hitRecoveryPolicy 非法告警`)
    assert.ok(res.warnings.some((w) => w.includes('lineA.pushAsidePolicy 非法') && w.includes('reaction')), `${label}: 应有 pushAsidePolicy 非法告警`)
  }
  // 缺失 → 默认不告警（旧 profile 无这两个字段仍可用）
  const missing: any = JSON.parse(JSON.stringify(CH12_LINEA))
  delete missing.hitRecoveryPolicy
  delete missing.pushAsidePolicy
  const resMissing = parsePhysicsProfile(CH12_PROFILE, missing)
  assert.equal(resMissing.profile!.lineA.hitRecoveryPolicy, 'pc-evidence')
  assert.equal(resMissing.profile!.lineA.pushAsidePolicy, 'reaction')
  assert.equal(resMissing.warnings.some((w) => w.includes('hitRecoveryPolicy') || w.includes('pushAsidePolicy')), false, '缺失 → 默认，不告警')
})
