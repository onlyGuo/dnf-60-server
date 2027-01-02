// 独立复核（线 B / t15）：版本配置 / 缺失回退 / 数据驱动 / 硬编码扫描。
// 不依赖 tests/data-pvf 中的任何测试代码；直接导入产品源码并读取 docs/design 的契约 JSON 与真实 A12 夹具。
// 用法：node scripts/line-b/verify-config-fallbacks.mjs [--json <out.json>]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  A5_DRAFT_PROFILE,
  BUILTIN_PROFILES,
} from '../../src/data-pvf/profiles.ts'
import { VERSION_PROFILE_SCHEMA } from '../../src/data-pvf/schema.ts'
import { validateVersionProfile } from '../../src/data-pvf/profileValidator.ts'
import { resolveVersionProfile, resolveMatchedMode } from '../../src/data-pvf/profileResolver.ts'
import { PROVISIONAL_FALLBACKS, computeDamage, resolveCooldown, resolveMpCost, resolveCoef } from '../../src/data-pvf/combat.ts'
import { resolveMonsterProgression, resolveMonsterReach, decideMonsterAction, computeMonsterMaxHp, computeMonsterAttackDamage, resolveMonsterHitstunMs } from '../../src/data-pvf/monsterAi.ts'
import { parseMobScript } from '../../src/data-pvf/mobParser.ts'
import { parseSklScript } from '../../src/data-pvf/sklParser.ts'
import { parseChrScript } from '../../src/data-pvf/chrParser.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const wc = path.resolve(here, '..', '..')
const root = path.resolve(wc, '..')
const args = process.argv.slice(2)
const jsonIdx = args.indexOf('--json')
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null
const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const examples = path.join(root, 'docs', 'design', 'examples')
const schemaPath = path.join(root, 'docs', 'design', 'schemas', 'version-profile.schema.json')
const fixture = (n) => fs.readFileSync(path.join(wc, 'tests', 'data-pvf', 'fixtures', n), 'utf8')

const stable = (o) => {
  if (Array.isArray(o)) return o.map(stable)
  if (o && typeof o === 'object') { const r = {}; for (const k of Object.keys(o).sort()) r[k] = stable(o[k]); return r }
  return o
}
const eq = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b))

const report = { generatedAt: new Date().toISOString(), node: process.version, checks: [], findings: [] }
const check = (id, ok, detail) => { report.checks.push({ id, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ' — ' + detail : ''}`); return ok }

/* ---------- 1. 版本配置：内置 profile 与 docs/design 契约逐字段一致 ---------- */
const exA12 = loadJson(path.join(examples, 'a12-baseline.profile.json'))
const exA5 = loadJson(path.join(examples, 'a5-draft.profile.json'))
check('profile.a12-builtin-equals-contract', eq(A12_BASELINE_PROFILE, exA12), 'A12_BASELINE_PROFILE vs docs/design/examples/a12-baseline.profile.json')
check('profile.a5-builtin-equals-contract', eq(A5_DRAFT_PROFILE, exA5), 'A5_DRAFT_PROFILE vs a5-draft.profile.json')
check('profile.builtin-set', BUILTIN_PROFILES.length === 2 && BUILTIN_PROFILES.map((p) => p.profileId).sort().join(',') === 'ch12,ch5', `profileIds=${BUILTIN_PROFILES.map((p) => p.profileId).join(',')}`)
if (fs.existsSync(schemaPath)) {
  const exSchema = loadJson(schemaPath)
  check('schema.ts-equals-contract', eq(VERSION_PROFILE_SCHEMA, exSchema), 'VERSION_PROFILE_SCHEMA vs docs/design/schemas/version-profile.schema.json')
} else {
  report.findings.push({ id: 'schema-contract-missing', severity: 'info', note: `未找到 ${path.relative(root, schemaPath)}，跳过 schema 逐字段对比` })
  console.log('SKIP schema.ts-equals-contract — schema 契约文件不存在')
}

/* ---------- 2. 校验器正向 + 变异拦截 ---------- */
const vA12 = validateVersionProfile(A12_BASELINE_PROFILE, ['ch12', 'ch5'])
const vA5 = validateVersionProfile(A5_DRAFT_PROFILE, ['ch12', 'ch5'])
check('validator.builtin-pass', vA12.ok && vA5.ok, `ch12.ok=${vA12.ok} ch5.ok=${vA5.ok}; ch12.errors=${vA12.errors.length} ch5.errors=${vA5.errors.length}`)
// 变异样例：每个都必须被 validator 拦截（ok=false）。provenance 按父路径登记（如 detect.pvf.sha256），
// 因而删除该键是有效变异；删除未被登记的叶子键不会触发——见下方观察项。
const mutants = {
  'walk.x=0': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.engine.movement.walk.x = 0; return p })(),
  'baseline.engine=null': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.engine = null; return p })(),
  'verified.rate.value=null': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.combat.crit.rate = { status: 'verified', value: null, source: 'x' }; return p })(),
  'unverified.rate.value=0.28': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.combat.crit.rate.value = 0.28; return p })(),
  'provenance.missing-key': (() => { const p = structuredClone(A12_BASELINE_PROFILE); delete p.provenance['detect.pvf.sha256']; return p })(),
  'inheritable-vs-mustRevalidate': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.compat.inheritable = [...p.compat.inheritable, 'engine.movement.walk']; return p })(),
  'unverified-fallback-true': (() => { const p = structuredClone(A12_BASELINE_PROFILE); p.combat.crit.rate.fallback = true; return p })(),
}
const mutantResults = {}
for (const [name, m] of Object.entries(mutants)) { const r = validateVersionProfile(m, ['ch12', 'ch5']); mutantResults[name] = { ok: r.ok, errors: r.errors.slice(0, 2) } }
check('validator.mutants-rejected', Object.values(mutantResults).every((r) => r.ok === false), JSON.stringify(mutantResults).slice(0, 700))

/* ---------- 3. matched → mode 规则 8 cases（对照 docs/design/examples/resolution-cases.json） ---------- */
const rc = loadJson(path.join(examples, 'resolution-cases.json'))
let casesOk = 0
const caseDetails = []
for (const c of rc.cases) {
  const prof = c.profileId ? BUILTIN_PROFILES.find((p) => p.profileId === c.profileId) ?? null : null
  const m = resolveMatchedMode(c.matched, prof)
  const gotMode = m ? m.mode : 'rejected'
  const gotAllow = m ? m.engineConstantsAllowed : false
  const gotWarn = m ? m.warn : true
  const ok = gotMode === c.expect.mode && gotAllow === c.expect.engineConstantsAllowed && gotWarn === c.expect.warn
  if (ok) casesOk++
  caseDetails.push({ id: c.id, matched: c.matched, profileId: c.profileId, gotMode, gotAllow, gotWarn, expect: c.expect, ok })
}
check('resolver.resolution-cases-8', casesOk === rc.cases.length, `${casesOk}/${rc.cases.length} 与 docs/design/examples/resolution-cases.json 一致`)

const fpA12 = { pvf: { sha256: A12_BASELINE_PROFILE.detect.pvf.sha256, size: A12_BASELINE_PROFILE.detect.pvf.size }, exe: { sha256: A12_BASELINE_PROFILE.detect.exe.sha256, size: A12_BASELINE_PROFILE.detect.exe.size } }
const rExact = resolveVersionProfile(fpA12)
check('resolver.a12-exact', rExact.mode === 'exact' && rExact.profileId === 'ch12' && rExact.engineConstantsAllowed === true, `mode=${rExact.mode} profileId=${rExact.profileId} allow=${rExact.engineConstantsAllowed}`)
const rUnknown = resolveVersionProfile({ pvf: { sha256: 'f'.repeat(64), size: 1 } })
check('resolver.unknown-rejected', rUnknown.mode === 'rejected' && rUnknown.profile === null && rUnknown.engineConstantsAllowed === false, `mode=${rUnknown.mode} profile=${rUnknown.profile}`)
/* ---------- 3a. A5（compatible→pvf-only）用例：t45 起输入补结构校验观测 ---------- */
// 依据当前 web-client/src/data-pvf/profileResolver.ts + types.ts（RB-01 / t37）：
//   VersionFingerprint.structure?: VersionStructureCheck | null
//   VersionStructureCheck = { headerOk: boolean; listsOk: boolean; ruleFilesOk: boolean; samplesOk?: boolean; details?: string[] }
//   structurePassed()：三项核心全 true 且 samplesOk !== false 才算通过；未提供（null/undefined）返回 null。
//   compatible 分支要求 structOk === true（外加密钥指纹命中），否则 matched=null → mode='rejected'。
// 因此本 A5 用例代表「A5 真实且结构校验通过」（head/lists/ruleFiles 全通过）的场景，输入补上合法 structure。
// 断言与用例 id 保持 t15 原样不变（mode=pvf-only、profileId=ch5、allow=false；engine/combat/monster 不继承 A12）。
const A5_EXE_FP = { exe: { file: A5_DRAFT_PROFILE.detect.exe.file, sha256: A5_DRAFT_PROFILE.detect.exe.sha256, size: A5_DRAFT_PROFILE.detect.exe.size } }
const A5_STRUCT_OK = { headerOk: true, listsOk: true, ruleFilesOk: true }
const rA5 = resolveVersionProfile({ ...A5_EXE_FP, structure: A5_STRUCT_OK })
check('resolver.a5-pvf-only', rA5.mode === 'pvf-only' && rA5.profileId === 'ch5' && rA5.engineConstantsAllowed === false, `mode=${rA5.mode} matched=${rA5.matched} allow=${rA5.engineConstantsAllowed}`)
check('resolver.a5-no-a12-inherit', rA5.profile?.engine === null && rA5.profile?.combat === null && rA5.profile?.monster === null, 'A5 draft: engine=null combat=null monster=null')

/* ---------- 3b. RB-01 安全门负向回归（t45 新增）：A5 同指纹下结构校验不通过 / 缺失 → 必须 rejected ---------- */
// 回归 1：缺 structure（null）→ matched=unknown / mode=rejected，profile=null，engineConstantsAllowed=false（防安全门回退）
const rA5NoStruct = resolveVersionProfile({ ...A5_EXE_FP, structure: null })
check(
  'resolver.a5-missing-structure-rejected',
  rA5NoStruct.mode === 'rejected' && rA5NoStruct.profile === null && rA5NoStruct.engineConstantsAllowed === false,
  `mode=${rA5NoStruct.mode} matched=${rA5NoStruct.matched} profile=${rA5NoStruct.profileId} allow=${rA5NoStruct.engineConstantsAllowed}`,
)

// 回归 2：未提供 structure 字段（undefined）→ 同样必须 rejected、allow=false
const rA5UndefinedStruct = resolveVersionProfile({ ...A5_EXE_FP })
check(
  'resolver.a5-undefined-structure-rejected',
  rA5UndefinedStruct.mode === 'rejected' && rA5UndefinedStruct.profile === null && rA5UndefinedStruct.engineConstantsAllowed === false,
  `mode=${rA5UndefinedStruct.mode} matched=${rA5UndefinedStruct.matched} profile=${rA5UndefinedStruct.profileId} allow=${rA5UndefinedStruct.engineConstantsAllowed}`,
)

// 回归 3：结构核心项失败（headerOk=false）→ 必须 rejected、allow=false
const rA5StructFail = resolveVersionProfile({ ...A5_EXE_FP, structure: { ...A5_STRUCT_OK, headerOk: false } })
check(
  'resolver.a5-structure-failed-rejected',
  rA5StructFail.mode === 'rejected' && rA5StructFail.profile === null && rA5StructFail.engineConstantsAllowed === false,
  `mode=${rA5StructFail.mode} matched=${rA5StructFail.matched} profile=${rA5StructFail.profileId} allow=${rA5StructFail.engineConstantsAllowed}`,
)

// 回归 4：structurePassed 否决项 samplesOk === false → 必须 rejected、allow=false（samplesOk 不否决 exact，但否决 compatible）
const rA5SamplesFail = resolveVersionProfile({ ...A5_EXE_FP, structure: { ...A5_STRUCT_OK, samplesOk: false } })
check(
  'resolver.a5-samples-failed-rejected',
  rA5SamplesFail.mode === 'rejected' && rA5SamplesFail.profile === null && rA5SamplesFail.engineConstantsAllowed === false,
  `mode=${rA5SamplesFail.mode} matched=${rA5SamplesFail.matched} profile=${rA5SamplesFail.profileId} allow=${rA5SamplesFail.engineConstantsAllowed}`,
)

/* ---------- 4. 回退表与 fallback-policy 登记项 ---------- */
const fp = loadJson(path.join(examples, 'fallback-policy.json'))
const entries = fp.provisionalFallbacks.entries
const missing = entries.filter((e) => !(e.path in PROVISIONAL_FALLBACKS))
check('fallback.registry-paths-covered', missing.length === 0, `entries=${entries.length} missing=${JSON.stringify(missing.map((e) => e.path))}`)
// 数值型 webValue 与回退表一致；字符串型（范围/公式）人工列出供核对
const numericDiff = []
const stringFormulas = []
for (const e of entries) {
  const fb = PROVISIONAL_FALLBACKS[e.path]
  if (!fb) continue
  if (typeof e.webValue === 'number') {
    if (typeof fb.value === 'number' && Math.abs(fb.value - e.webValue) > 1e-12) numericDiff.push({ path: e.path, registry: e.webValue, table: fb.value })
  } else stringFormulas.push({ path: e.path, webValue: e.webValue, table: { value: fb.value, min: fb.min, max: fb.max } })
}
check('fallback.numeric-values-match-registry', numericDiff.length === 0, `numericDiffs=${JSON.stringify(numericDiff)}`)
const rangeExpected = { 'combat.variance.damageRoll': [0.92, 1.08] }
let rangeOk = true
for (const [p, [mn, mx]] of Object.entries(rangeExpected)) { const fb = PROVISIONAL_FALLBACKS[p]; if (!(fb.min === mn && fb.max === mx)) rangeOk = false }
check('fallback.range-values', rangeOk, 'combat.variance.damageRoll = 0.92..1.08')
// t73：未实证前不再按 px/s 直消费（`monster.moveSpeed.toPxPerSec` 仅作 profile verified/provisional 覆盖的缺省 value=1.0），
// 默认回退旧 Web 显式 provisional 包络 clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz；三键已登记。
const moveSpeedEntry = PROVISIONAL_FALLBACKS['monster.moveSpeed.toPxPerSec']
check('fallback.monster-speed-documented-deviation', moveSpeedEntry?.value === 1.0 && PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickDivisor']?.value === 260 && PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMin']?.value === 0.85 && PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.legacyPerTickMax']?.value === 2.1, `registry=${entries.find((e) => e.path === 'monster.moveSpeed.toPxPerSec').webValue}; toPxPerSec.value=${moveSpeedEntry?.value}; legacy 260/0.85/2.1（t73：默认回退旧 Web 包络，px/s 直消费未实证，不再默认采用）`)

/* ---------- 5. 系数状态：A12 profile 不得把未实证值写成 verified ---------- */
function coefLeaves(node, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) { node.forEach((x) => coefLeaves(x, out)); return out }
  if (typeof node.status === 'string' && ('value' in node || 'min' in node || 'max' in node)) { out.push(node); return out }
  for (const v of Object.values(node)) coefLeaves(v, out)
  return out
}
const a12CombatCoefs = coefLeaves(A12_BASELINE_PROFILE.combat)
const a12MonsterCoefs = coefLeaves(A12_BASELINE_PROFILE.monster)
const statusCount = (arr) => arr.reduce((acc, c) => { acc[c.status] = (acc[c.status] || 0) + 1; return acc }, {})
const a12Status = { combat: statusCount(a12CombatCoefs), monster: statusCount(a12MonsterCoefs) }
const verifiedUnproven = [...a12CombatCoefs, ...a12MonsterCoefs].filter((c) => c.status === 'verified').map((c) => ({ status: c.status, value: c.value ?? c.min, source: String(c.source).slice(0, 80) }))
check('coef.a12-no-provisional-in-baseline', a12Status.combat.provisional === undefined && a12Status.monster.provisional === undefined, JSON.stringify(a12Status))
check('coef.a12-unverified-are-null', [...a12CombatCoefs, ...a12MonsterCoefs].every((c) => c.status !== 'unverified' || (c.value === null && c.min === undefined)), 'unverified 的 coef 全部 value=null')
report.coefSummary = { a12Status, verified: verifiedUnproven }

/* ---------- 6. resolveCoef / computeDamage 数据驱动 ---------- */
const w1 = []; const f1 = []
const verifiedHit = resolveCoef('combat.crit.rate', { status: 'verified', value: 0.5, source: 'unit-test' }, w1, f1)
check('combat.verified-coef-used-directly', verifiedHit.value === 0.5 && verifiedHit.status === 'verified' && w1.length === 0 && f1.length === 0, JSON.stringify(verifiedHit))
const w2 = []; const f2 = []
const fbHit = resolveCoef('combat.crit.rate', { status: 'unverified', value: null, source: 'a12' }, w2, f2)
check('combat.unverified-coef-falls-back-with-warning', fbHit.value === 0.28 && fbHit.status === 'fallback' && f2.includes('combat.crit.rate') && w2.some((s) => s.includes('非 PC 实证')), `value=${fbHit.value} warnings=${w2.length}`)
const dmg1 = computeDamage({ profile: A12_BASELINE_PROFILE, attackPower: 1000, rng: () => 0.5 })
check('combat.a12-damage-provisional-and-warned', dmg1.provisional === true && dmg1.fallbackUsed.includes('combat.crit.rate') && dmg1.fallbackUsed.includes('combat.variance.damageRoll') && dmg1.warnings.length > 0, `damage=${dmg1.damage} fallbackUsed=${dmg1.fallbackUsed.join(',')}`)
// 给 verified 的暴击率 0.75 后，注入同样 rng 应当暴击（数据改变行为 → 数据驱动）
const pVerifiedCrit = structuredClone(A12_BASELINE_PROFILE)
pVerifiedCrit.combat.crit.rate = { status: 'verified', value: 0.75, source: 'unit-test' }
const dmg2 = computeDamage({ profile: pVerifiedCrit, attackPower: 1000, critDamageMultiplier: 1.5, rng: () => 0.5 })
check('combat.behavior-follows-profile-data', dmg2.crit === true && dmg2.critRateUsed === 0.75 && dmg2.fallbackUsed.includes('combat.crit.rate') === false, `crit=${dmg2.crit} critRateUsed=${dmg2.critRateUsed}`)
// A5 pvf-only：combat=null 仍走回退（不继承 A12）
const dmgA5 = computeDamage({ profile: A5_DRAFT_PROFILE, attackPower: 1000, rng: () => 0.5 })
check('combat.a5-null-combat-falls-back', dmgA5.provisional === true && dmgA5.fallbackUsed.includes('combat.crit.rate'), `fallbackUsed=${dmgA5.fallbackUsed.slice(0, 4).join(',')}`)

/* ---------- 7. 技能/怪物：真实夹具值驱动 ---------- */
const goblin = parseMobScript(fixture('goblin.mob.txt'), 'goblin.mob')
const botticelli = parseMobScript(fixture('botticelli.mob.txt'), 'botticelli.mob')
const pGob = resolveMonsterProgression(A12_BASELINE_PROFILE, goblin)
const pBot = resolveMonsterProgression(A12_BASELINE_PROFILE, botticelli)
// t73：`.mob [move speed]` 不再未实证按 px/s 直消费 → 回退旧 Web 显式 provisional 包络 clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz（60）。
// goblin 300 → (300/260)×60 ≈ 69.2308 px/s；botticelli 900 → 封顶 2.1×60 = 126 px/s（旧期望 300/900 已随 t73 更新）。
const legacyPerSec = (raw) => Math.min(2.1, Math.max(0.85, raw / 260)) * 60
check('monster.speed-from-mob-data', Math.abs(pGob.moveSpeedPxPerSec - legacyPerSec(300)) < 1e-9 && Math.abs(pBot.moveSpeedPxPerSec - 126) < 1e-9 && pGob.moveSpeedMode === 'legacy-envelope-fallback', `t73 legacy 包络：goblin=${pGob.moveSpeedPxPerSec} (mob=${goblin.moveSpeed}→${legacyPerSec(300).toFixed(4)}); botticelli=${pBot.moveSpeedPxPerSec} (mob=${botticelli.moveSpeed}→126 封顶)`)
check('monster.speed-t73-legacy-envelope', Math.abs(pGob.moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9 && pGob.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope') && pGob.fallbackUsed.includes('ext:monster.moveSpeed.legacyPerTickDivisor') && pGob.fallbackUsed.includes('ext:monster.moveSpeed.legacyPerTickMin') && pGob.fallbackUsed.includes('ext:monster.moveSpeed.legacyPerTickMax') && pGob.warnings.some((w) => w.includes('t73') && w.includes('未实证') && w.includes('clamp(moveSpeed/260, 0.85, 2.1)')), 't73：旧 Web clamp 包络（provisional）并显式告警 + 登记（非静默）')
const pMissing = resolveMonsterProgression(A12_BASELINE_PROFILE, {})
check('monster.missing-data-fallback-with-warning', pMissing.moveSpeedSource === 'fallback' && pMissing.fallbackUsed.includes('ext:monster.moveSpeed.missingDefault') && pMissing.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope') && pMissing.warnings.some((w) => w.includes('回退 300')) && Math.abs(pMissing.moveSpeedPxPerSec - legacyPerSec(300)) < 1e-9, `source=${pMissing.moveSpeedSource} speed=${pMissing.moveSpeedPxPerSec}（缺省 300 再经 legacy 包络 → ≈69.23 px/s；t73）`)
const reachAni = resolveMonsterReach(A12_BASELINE_PROFILE, goblin, { aniAttackReachPx: 147 })
const reachHit = resolveMonsterReach(A12_BASELINE_PROFILE, goblin, { atkHitInfoValues: [100, -1] })
const reachFb = resolveMonsterReach(A12_BASELINE_PROFILE, goblin, {})
// t61/A-04：.atk [hit info]（t3 §10 U5 含义未确认）不再作攻击距离候选，仅诊断告警；无 .ani 框 + profile 缺 → melee 回退 72
check('monster.reach-chain', reachAni.reachPx === 147 && reachAni.source === 'ani.attackBoxes' && reachHit.reachPx === 72 && reachHit.source === 'fallback' && reachHit.reachPx === reachFb.reachPx && reachHit.source === reachFb.source && reachHit.fallbackUsed.includes('monster.reachPx.melee') && reachHit.warnings.some((w) => w.includes('忽略 .atk [hit info]') && w.includes('A-04')) && reachFb.reachPx === 72 && reachFb.source === 'fallback' && reachFb.fallbackUsed.includes('monster.reachPx.melee') && reachFb.warnings.length > 0, `ani=${reachAni.reachPx}/${reachAni.source}; atk=${reachHit.reachPx}/${reachHit.source}（A-04：hit info 仅诊断，不改变 reach）; fb=${reachFb.reachPx}/${reachFb.source}`)
const actA = decideMonsterAction({ profile: A12_BASELINE_PROFILE, mob: goblin, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false }, target: { x: 500, y: 0, z: 0 }, dtMs: 100, rng: () => 0.5 })
const mobFast = { ...goblin, moveSpeed: 600 }
const actB = decideMonsterAction({ profile: A12_BASELINE_PROFILE, mob: mobFast, state: { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false }, target: { x: 500, y: 0, z: 0 }, dtMs: 100, rng: () => 0.5 })
// t73：dx = 生效速度(px/s)×dt；goblin 300 → 69.2308×0.1=6.923；mob 600 → 封顶 126×0.1=12.6（|dx|=500 远大于 stop 12 → 限幅不截断；旧期望 30/60 已随 t73 更新）
check('monster.action-follows-mob-data', actA.action === 'move' && Math.abs(actA.dx - legacyPerSec(300) * 0.1) < 1e-9 && Math.abs(actB.dx - legacyPerSec(600) * 0.1) < 1e-9, `t73 legacy 包络：goblin(300→${legacyPerSec(300).toFixed(4)} px/s, 100ms) dx=${actA.dx}; mob(600→${legacyPerSec(600)} px/s) dx=${actB.dx}`)
const hpBoss = computeMonsterMaxHp(A12_BASELINE_PROFILE, 10, 0, 3)
const hpRole4 = computeMonsterMaxHp(A12_BASELINE_PROFILE, 10, 0, 4)
check('monster.role3-is-boss-role4-not', hpBoss.role === 'boss' && hpRole4.role === 'normal' && hpBoss.maxHp > hpRole4.maxHp, `role3=${hpBoss.role}/${hpBoss.maxHp}; role4=${hpRole4.role}/${hpRole4.maxHp}`)
check('monster.hp-and-attack-provisional', hpBoss.provisional === true && computeMonsterAttackDamage(A12_BASELINE_PROFILE, 10, 1).provisional === true, 'HP/damage 公式 provisional=true 并带告警')
const hitstun = resolveMonsterHitstunMs(A12_BASELINE_PROFILE, 500)
check('monster.hitstun-provisional-formula', hitstun === 410, `hitRecovery=500 → ${hitstun}（520-500*0.22=410，回退公式）`)

const moon = parseSklScript(fixture('moonlightslash.skl.txt'), 'moonlightslash.skl')
const cd = resolveCooldown({ profile: A12_BASELINE_PROFILE, coolTimeValues: moon.modes.dungeon.coolTimeMs, level: 1, maxLevel: 50 })
const cdPvp = resolveCooldown({ profile: A12_BASELINE_PROFILE, coolTimeValues: moon.modes.pvp.coolTimeMs, level: 1, maxLevel: 50 })
const mp1 = resolveMpCost({ profile: A12_BASELINE_PROFILE, consumeMpValues: moon.modes.dungeon.consumeMp, level: 1, maxLevel: 50 })
const mp50 = resolveMpCost({ profile: A12_BASELINE_PROFILE, consumeMpValues: moon.modes.dungeon.consumeMp, level: 50, maxLevel: 50 })
check('skill.cooldown-from-skl-data', cd.cooldownMs === 4000 && cdPvp.cooldownMs === 5000, `dungeon=${cd.cooldownMs} pvp=${cdPvp.cooldownMs}（来自 .skl [dungeon]/[pvp] [cool time]）`)
check('skill.mp-from-skl-data', mp1.mpCost === 17 && mp50.mpCost === 130, `lv1=${mp1.mpCost} lv50=${mp50.mpCost}（来自 .skl [consume mp] 17 130 线性插值）`)
const cdMissing = resolveCooldown({ profile: A12_BASELINE_PROFILE })
const mpMissing = resolveMpCost({ profile: A12_BASELINE_PROFILE, level: 1 })
check('skill.missing-data-fallback-warned', cdMissing.cooldownMs === 2400 && cdMissing.provisional === true && mpMissing.mpCost === 19 && mpMissing.provisional === true, `cd=${cdMissing.cooldownMs}; mp=${mpMissing.mpCost}`)

const gunner = parseChrScript(fixture('gunner.chr.txt'), 'gunner.chr')
const atfig = parseChrScript(fixture('atfighter.chr.txt'), 'atfighter.chr')
check('chr.initial-values-from-data', gunner.initialValues.moveSpeed === 820 && gunner.initialValues.jumpPower === 490 && atfig.initialValues.moveSpeed === 880 && atfig.initialValues.weight === 50000, `gunner move=${gunner.initialValues.moveSpeed} jumpPower=${gunner.initialValues.jumpPower}; atfighter move=${atfig.initialValues.moveSpeed} weight=${atfig.initialValues.weight}`)
check('chr.weapon-skill-info', gunner.weaponSkillInfo.length === 6 && atfig.weaponSkillInfo.length === 6 && gunner.weaponHitInfo.length === 6, `gunner weaponSkill=${gunner.weaponSkillInfo.length}; atfighter weaponSkill=${atfig.weaponSkillInfo.length}`)

/* ---------- 8. 硬编码扫描：data-pvf 源码中的字面常量 ---------- */
const dataPvfDir = path.join(wc, 'src', 'data-pvf')
const keyNumbers = ['0.28', '1.5', '1.08', '0.92', '1.65', '0.13', '25000', '700', '2400', '1500', '72', '180', '3.8', '1.85', '7.5', '38', '95', '4.5', '0.22', '520', '560', '220', '620', '0.65', '0.75', '0.35', '500', '300']
const hardcodeHits = {}
for (const f of fs.readdirSync(dataPvfDir).filter((n) => n.endsWith('.ts'))) {
  const lines = fs.readFileSync(path.join(dataPvfDir, f), 'utf8').split(/\r?\n/)
  for (const [i, line] of lines.entries()) {
    for (const n of keyNumbers) {
      const re = new RegExp(`(^|[^\\w.])${n.replace('.', '\\.')}(?![\\w.])`)
      if (re.test(line) && !/^\s*(\*|\/\/)/.test(line)) {
        ;(hardcodeHits[n] = hardcodeHits[n] || []).push(`${f}:${i + 1}`)
      }
    }
  }
}
report.hardcodeScan = { scannedDir: 'web-client/src/data-pvf', literalsChecked: keyNumbers, hits: Object.fromEntries(Object.entries(hardcodeHits).map(([k, v]) => [k, v.length])), locations: Object.fromEntries(Object.entries(hardcodeHits).map(([k, v]) => [k, Array.from(new Set(v)).slice(0, 12)])) }

/* ---------- 9. 未登记回退键（fallbackUsed 中的 path 不在 PROVISIONAL_FALLBACKS） ---------- */
const unregistered = []
for (const f of ['combat.ts', 'monsterAi.ts']) {
  const src = fs.readFileSync(path.join(dataPvfDir, f), 'utf8')
  for (const m of src.matchAll(/fallbackUsed\.push\(['"]([^'"]+)['"]/g)) {
    if (!(m[1] in PROVISIONAL_FALLBACKS)) unregistered.push({ file: f, key: m[1] })
  }
  for (const m of src.matchAll(/(?:num|resolveCoef|resolveCoefRange)\(\s*['"]([^'"]+)['"]/g)) {
    if (!(m[1] in PROVISIONAL_FALLBACKS)) unregistered.push({ file: f, key: m[1], via: 'num/resolveCoef' })
  }
}
report.unregisteredFallbackKeys = unregistered
// 观察项（非验收失败）：有些 fallbackUsed 标记是「来源标签」而非数值回退表查询键，未在 PROVISIONAL_FALLBACKS 登记。
// 逐个核对语义后记入 findings，供 captain 决定是否补登记；不影响本次核心验收。
report.observations = report.observations || []
report.observations.push({
  id: 'fallback-unregistered-keys',
  severity: 'low',
  count: unregistered.length,
  keys: unregistered,
  note: '这些键被写入 fallbackUsed 或 warnings，但不在 PROVISIONAL_FALLBACKS 的集中回退表中（来源标签：atk.hitInfo.unconfirmed / ext:combat.skillMultiplier / ext:monster.moveSpeed.missingDefault），可观测性/可配置性略弱；不影响本次验收通过。',
})
console.log(`INFO fallback.unregistered-used-keys — ${JSON.stringify(unregistered)}（低严重度观察项，见报告）`)

/* ---------- 10. 汇总 ---------- */
report.summary = { total: report.checks.length, pass: report.checks.filter((c) => c.ok).length, fail: report.checks.filter((c) => !c.ok).length }
report.caseDetails = caseDetails
report.mutantResults = mutantResults
report.stringFormulasInRegistry = stringFormulas
fs.mkdirSync(path.dirname(jsonOut || path.join(root, 'docs', 'verify', 'line-b', 'evidence', 'x.json')), { recursive: true })
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(`\nSUMMARY ${report.summary.pass}/${report.summary.total} pass, ${report.summary.fail} fail${jsonOut ? ' -> ' + jsonOut : ''}`)
