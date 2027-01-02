// 版本档案：内置常量与 docs/design/examples 逐字段一致；校验器语义；matched→mode 8/8 回归；指纹解析。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A12_BASELINE_PROFILE,
  A5_DRAFT_PROFILE,
  BUILTIN_PROFILES,
  validateVersionProfile,
  resolveVersionProfile,
  resolveMatchedMode,
  fingerprintFromManifest,
  findBuiltinProfile,
} from '../../src/data-pvf/index.ts'

const EXAMPLES = fileURLToPath(new URL('../../../docs/design/examples/', import.meta.url))
const readJson = (name: string) => JSON.parse(fs.readFileSync(EXAMPLES + name, 'utf8'))

test('内置 profile 与 docs/design/examples 的 JSON 逐字段一致（ch12/ch5）', () => {
  assert.deepStrictEqual(A12_BASELINE_PROFILE, readJson('a12-baseline.profile.json'))
  assert.deepStrictEqual(A5_DRAFT_PROFILE, readJson('a5-draft.profile.json'))
  assert.equal(BUILTIN_PROFILES.length, 2)
  assert.equal(A12_BASELINE_PROFILE.profileId, 'ch12')
  assert.equal(A5_DRAFT_PROFILE.profileId, 'ch5')
})

test('validateVersionProfile：两个内置档案通过（schema 子集 + provenance + coef 语义）', () => {
  const a12 = validateVersionProfile(A12_BASELINE_PROFILE, ['ch12', 'ch5'])
  assert.equal(a12.ok, true, a12.errors.join('\n'))
  assert.ok(a12.checks.includes('rev2 combat/monster 系数语义'))
  const a5 = validateVersionProfile(A5_DRAFT_PROFILE, ['ch12', 'ch5'])
  assert.equal(a5.ok, true, a5.errors.join('\n'))
})

test('validateVersionProfile：变异被拦截（walk.x=0 / baseline engine=null / verified 缺值 / unverified 带值）', () => {
  const badWalk = JSON.parse(JSON.stringify(A12_BASELINE_PROFILE))
  badWalk.engine.movement.walk.x = 0
  assert.equal(validateVersionProfile(badWalk).ok, false)

  const badBaseline = JSON.parse(JSON.stringify(A12_BASELINE_PROFILE))
  badBaseline.engine = null
  const r1 = validateVersionProfile(badBaseline)
  assert.equal(r1.ok, false)
  assert.ok(r1.errors.some((e) => e.includes('status=baseline 时 engine 不得为 null')))

  const badVerified = JSON.parse(JSON.stringify(A12_BASELINE_PROFILE))
  badVerified.combat.crit.rate = { status: 'verified', value: null, source: 'x' }
  assert.equal(validateVersionProfile(badVerified).ok, false)

  const badUnverified = JSON.parse(JSON.stringify(A12_BASELINE_PROFILE))
  badUnverified.combat.crit.rate = { status: 'unverified', value: 0.28, source: 'x' }
  assert.equal(validateVersionProfile(badUnverified).ok, false)
})

test('resolution-cases.json 8/8：matched→mode 统一规则（取消 default/fallback，unknown 不得 pvf-only）', () => {
  const rc = readJson('resolution-cases.json')
  assert.equal(rc.cases.length, 8)
  for (const c of rc.cases) {
    const prof = c.profileId ? findBuiltinProfile(c.profileId) : null
    const got = resolveMatchedMode(c.matched, prof)
    assert.ok(got, `case ${c.id}: 应有结果`)
    assert.equal(got!.mode, c.expect.mode, `${c.id} mode`)
    assert.equal(got!.engineConstantsAllowed, c.expect.engineConstantsAllowed, `${c.id} engineConstantsAllowed`)
    assert.equal(got!.warn, c.expect.warn, `${c.id} warn`)
    assert.equal(got!.profileId, c.expect.mode === 'rejected' ? null : c.profileId, `${c.id} profileId`)
  }
})

function fpA12(extra: Record<string, unknown> = {}) {
  return {
    pvf: { sha256: A12_BASELINE_PROFILE.detect.pvf!.sha256, size: A12_BASELINE_PROFILE.detect.pvf!.size },
    exe: { sha256: A12_BASELINE_PROFILE.detect.exe!.sha256, file: A12_BASELINE_PROFILE.detect.exe!.file, size: A12_BASELINE_PROFILE.detect.exe!.size },
    ...extra,
  }
}

test('resolveVersionProfile：A12 精确指纹 → exact / engineConstantsAllowed=true，无告警', () => {
  const r = resolveVersionProfile(fpA12())
  assert.equal(r.matched, 'exact')
  assert.equal(r.mode, 'exact')
  assert.equal(r.profileId, 'ch12')
  assert.equal(r.profile?.profileId, 'ch12')
  assert.equal(r.engineConstantsAllowed, true)
  assert.deepStrictEqual(r.warnings, [])
  assert.equal(r.resolution.mode, 'exact')
  assert.equal(r.resolution.matched, 'exact')
})

test('resolveVersionProfile：A12 pvf 漂移 + exe 命中 + scriptVersion 软指纹 + 结构校验通过 + driftPolicy=accept-if-structure-ok → drifted（告警）', () => {
  const r = resolveVersionProfile(
    fpA12({
      pvf: { sha256: 'f'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size + 1 },
      scriptVersion: A12_BASELINE_PROFILE.detect.scriptVersion,
      structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
    }),
  )
  assert.equal(r.matched, 'drifted')
  assert.equal(r.mode, 'drifted')
  assert.equal(r.profileId, 'ch12')
  assert.equal(r.engineConstantsAllowed, true)
  assert.ok(r.warnings.some((w) => w.includes('漂移') || w.includes('pvfDrift')))
})

// RB-01：exe 命中（原版 DNF.exe）但 PVF 指纹不同、结构全 true → 无软指纹佐证 → rejected（不得静默 drifted 套用 A12）
test('RB-01：exe 命中 A12 但 pvf sha/大小都不同且 structure 全 true → unknown/rejected（allow=false、profile=null）', () => {
  const r = resolveVersionProfile(
    fpA12({
      pvf: { sha256: '9'.repeat(64), size: 99000000 },
      structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
    }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.profileId, null)
  assert.equal(r.engineConstantsAllowed, false)
  assert.ok(r.warnings.some((w) => w.includes('证据不足') || w.includes('未识别')))
})

// RB-01：只改 Script.pvf sha（结构未提供）→ 不得 drifted，必须 rejected
test('RB-01：只改 Script.pvf sha 且未提供 structure → rejected（drifted 不得绕过结构校验）', () => {
  const r = resolveVersionProfile(
    fpA12({
      pvf: { sha256: 'b'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size + 4096 },
    }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
  assert.ok(r.warnings.some((w) => w.includes('结构校验') && w.includes('未提供')))
})

// RB-01：仅 pvf.size 巧合命中（exe 不命中、无 code、无 structure）→ 不得作为证据
test('RB-01：仅 pvf.size 命中不能单独成立（无 exe/code/结构校验）→ rejected', () => {
  const r = resolveVersionProfile({
    pvf: { sha256: 'c'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size },
    exe: { sha256: 'd'.repeat(64), file: 'DNF.exe' },
    structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
  })
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

// RB-01：structure 全 true 但无 exe、无 code → 仍不匹配（软指纹不能自证）
test('RB-01：无 exe/code 但 structure 全 true（pvf 指纹漂移）→ rejected', () => {
  const r = resolveVersionProfile({
    pvf: { sha256: 'e'.repeat(64), size: 77777777 },
    structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
  })
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

// RB-01：提供 structure 且核心项失败 → 即便证据充分也拒绝
test('RB-01：exe 命中 + 软指纹充分 + structure.headerOk=false → rejected', () => {
  const r = resolveVersionProfile(
    fpA12({
      pvf: { sha256: 'f'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size + 1 },
      scriptVersion: A12_BASELINE_PROFILE.detect.scriptVersion,
      structure: { headerOk: false, listsOk: true, ruleFilesOk: true },
    }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

// RB-02：(a) pvf exact 但 exe 不符 → 不得 exact（rejected），且不存在「仅告警」的死分支
test('RB-02：pvf 精确指纹 + exe 不符 → rejected（不是 exact，也不走 drifted）', () => {
  const r = resolveVersionProfile(
    fpA12({
      exe: { sha256: '7'.repeat(64), file: 'DNF.exe', size: A12_BASELINE_PROFILE.detect.exe!.size },
    }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
  assert.ok(r.warnings.some((w) => w.includes('不得 exact') || w.includes('exe')))
})

// RB-02：exact 且调用方提供结构校验（核心项通过、samples 未通过）→ exact 仍成立（Samples 不否决 exact）
test('RB-02：pvf+exe 全等且 structure 核心项通过 → exact（samplesOk=false 不否决 exact）', () => {
  const r = resolveVersionProfile(
    fpA12({ structure: { headerOk: true, listsOk: true, ruleFilesOk: true, samplesOk: false } }),
  )
  assert.equal(r.matched, 'exact')
  assert.equal(r.mode, 'exact')
  assert.equal(r.profileId, 'ch12')
  assert.equal(r.engineConstantsAllowed, true)
})

// RB-02：exact 但提供 structure 且核心项失败 → 拒绝（t6 §6.3）
test('RB-01：pvf+exe exact 但 structure.headerOk=false → rejected', () => {
  const r = resolveVersionProfile(
    fpA12({ structure: { headerOk: false, listsOk: true, ruleFilesOk: true } }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

// RB-01：仅 exe 命中、无 structure → compatible 不得放行
test('RB-01：仅 exe 命中（无 pvf、无 structure）→ rejected', () => {
  const r = resolveVersionProfile({
    exe: { sha256: A12_BASELINE_PROFILE.detect.exe!.sha256, file: 'DNF.exe' },
  })
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

// RB-01：仅 exe 命中 + structure 全 true → compatible（告警）
test('RB-01：仅 exe 命中 + structure 全 true → compatible/allow=true（必须告警）', () => {
  const r = resolveVersionProfile({
    exe: { sha256: A12_BASELINE_PROFILE.detect.exe!.sha256, file: 'DNF.exe' },
    structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
  })
  assert.equal(r.matched, 'compatible')
  assert.equal(r.mode, 'compatible')
  assert.equal(r.profileId, 'ch12')
  assert.equal(r.engineConstantsAllowed, true)
  assert.ok(r.warnings.some((w) => w.includes('compatible')))
})

test('resolveVersionProfile：A12 pvf 漂移但结构校验失败 → unknown/rejected（不套 A12）', () => {
  const r = resolveVersionProfile(
    fpA12({
      pvf: { sha256: 'f'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size },
      structure: { headerOk: false, listsOk: true, ruleFilesOk: true },
    }),
  )
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.engineConstantsAllowed, false)
})

test('resolveVersionProfile：未知指纹 → unknown/rejected，profile=null，禁止静默套 A12', () => {
  const r = resolveVersionProfile({ pvf: { sha256: '0'.repeat(64), size: 1234 }, exe: { sha256: '1'.repeat(64) } })
  assert.equal(r.matched, 'unknown')
  assert.equal(r.mode, 'rejected')
  assert.equal(r.profile, null)
  assert.equal(r.profileId, null)
  assert.equal(r.engineConstantsAllowed, false)
  assert.ok(r.warnings.length > 0)
  assert.equal(r.resolution.mode, 'rejected')
})

test('resolveVersionProfile：A5 草稿 exe 指纹命中（无 pvf 指纹）+ structure 全 true → compatible + pvf-only（不继承 A12 引擎常量）', () => {
  const r = resolveVersionProfile({
    pvf: { sha256: 'a'.repeat(64), size: 1 },
    exe: { sha256: A5_DRAFT_PROFILE.detect.exe!.sha256, file: A5_DRAFT_PROFILE.detect.exe!.file, size: A5_DRAFT_PROFILE.detect.exe!.size },
    structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
  })
  assert.equal(r.profileId, 'ch5')
  assert.equal(r.matched, 'compatible')
  assert.equal(r.mode, 'pvf-only')
  assert.equal(r.engineConstantsAllowed, false)
  assert.ok(r.warnings.some((w) => w.includes('pvf-only')))
  assert.ok(r.missingFields.includes('engine'))
})

test('resolveVersionProfile：空指纹 → rejected；code 命中 ch12 但 pvf sha 不符且 delPolicy 允许漂移（结构通过）→ drifted', () => {
  const empty = resolveVersionProfile({})
  assert.equal(empty.matched, 'unknown')
  assert.equal(empty.mode, 'rejected')

  const viaCode = resolveVersionProfile({
    code: 'ch12',
    pvf: { sha256: 'e'.repeat(64), size: A12_BASELINE_PROFILE.detect.pvf!.size },
    structure: { headerOk: true, listsOk: true, ruleFilesOk: true },
  })
  assert.equal(viaCode.profileId, 'ch12')
  assert.equal(viaCode.matched, 'drifted')
  assert.equal(viaCode.engineConstantsAllowed, true)
})

test('fingerprintFromManifest：从 manifest files 提取 Script.pvf / DNF.exe 指纹', () => {
  const fp = fingerprintFromManifest({
    version: 'c09ef03c5178c861',
    files: [
      { path: 'Script.pvf', size: 158170460, sha256: A12_BASELINE_PROFILE.detect.pvf!.sha256.toUpperCase() },
      { path: 'DNF.exe', size: 53784576, sha256: A12_BASELINE_PROFILE.detect.exe!.sha256 },
      { path: 'ImagePacks2/a.NPK', size: 1, sha256: 'x' },
    ],
  })
  assert.equal(fp.manifestVersion, 'c09ef03c5178c861')
  assert.equal(fp.pvf?.sha256, A12_BASELINE_PROFILE.detect.pvf!.sha256)
  assert.equal(fp.pvf?.size, 158170460)
  assert.equal(fp.exe?.file, 'DNF.exe')
  assert.equal(fp.exe?.sha256, A12_BASELINE_PROFILE.detect.exe!.sha256)
  const r = resolveVersionProfile(fp)
  assert.equal(r.matched, 'exact')
  assert.equal(r.mode, 'exact')
})
