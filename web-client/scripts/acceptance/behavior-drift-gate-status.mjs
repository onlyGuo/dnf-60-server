// t43 第 17 阶段：行为漂移 / 量级巡检门禁状态检测（t76 门禁 + t85 四模型升级；t11 v1.3 §9 #16 / policy §3 R9/R10 + §5.8）。
// 三项检查全部通过才算 passed，任一失败则 failed（调用方 run-acceptance 阶段 FAIL；不设 skip/白名单豁免）：
//   A) `scan-behavior-drift.mjs --strict --json`：exit 0、summary.blockers=0、summary.warnings=0；
//      校验 4 个模型（monster.moveSpeed / monster.attackSpeed / monster.hitReaction / monster.hitstun）的 stats 与 9 项 sanity
//      （sanity.monsterHitstunMs 走当前默认路径 current-default 199ms；旧公式 monsterHitstunLegacyWebFormulaMs 仅对照、不计入 R10）
//   B) 四个反例 demo 全部必须 exit 2：--demo t48（blockers 含 R9-behavior-drift）、
//      --demo t80-attack-speed / t80-pushaside / t80-hitstun（blockers 含 R9-opt-in-required + R9-behavior-drift）；
//      t102：monster.attackSpeed 默认翻转为 divide——期望见 modelExpect（expectedDefaultPolicy='divide'、policiesSeen=['divide']、current 范围与 ratioRanges 与 divide 参考一致）；
//      t80-attack-speed 反例夹具语义反转为「强制默认 legacy 不缩放（未 opt-in）」。
//      demo 的 warnings（如 t48 的 R9-step-exceeds-stop / R9-speed-vs-player-dash）属预期，不判失败
//   C) `scan-unverified-semantics.mjs --all-src --strict --json`：exit 0、blockers=0、warnings=0、coverage.missing.length===0（全量覆盖 59/59）
// 只读：均不带 --out（不写 scripts/audit/reports，不依赖其历史内容）；infos 数量等只记录实测、不硬编码。
// 用法：node web-client/scripts/acceptance/behavior-drift-gate-status.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const DRIFT = path.join(WEB, 'scripts', 'audit', 'scan-behavior-drift.mjs')
const SEMANTICS = path.join(WEB, 'scripts', 'audit', 'scan-unverified-semantics.mjs')
const ARTIFACTS = path.join(here, 'artifacts')
const OUT = path.join(ARTIFACTS, 'behavior-drift-gate-status.json')

const SANITY_KEYS = [
  'monsterMaxHp',
  'monsterAttackDamage',
  'attackDelayMs',
  'monsterReachPx',
  'monsterHitstunMs',
  'monsterHitstunLegacyWebFormulaMs',
  'skillMultiplier',
  'skillCooldownMs',
  'skillMpCost',
]

// B) 反例 demo 期望（规则名与模型名以 t85 报告/实际输出为准）
const DEMO_CASES = [
  { id: 't48', expectRules: ['R9-behavior-drift'], expectModel: null },
  { id: 't80-attack-speed', expectRules: ['R9-opt-in-required', 'R9-behavior-drift'], expectModel: 'monster.attackSpeed' },
  { id: 't80-pushaside', expectRules: ['R9-opt-in-required', 'R9-behavior-drift'], expectModel: 'monster.hitReaction' },
  { id: 't80-hitstun', expectRules: ['R9-opt-in-required', 'R9-behavior-drift'], expectModel: 'monster.hitstun' },
]

function runNode(args, timeoutMs = 600000) {
  const started = Date.now()
  const res = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: { ...process.env, NO_COLOR: '1' },
    maxBuffer: 64 * 1024 * 1024,
  })
  return {
    exitCode: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    durationMs: Date.now() - started,
    error: res.error ? String(res.error.message || res.error) : null,
  }
}

/** 门禁 --json 可能混有 Node 警告行；优先整段解析，否则取首个 { 到末个 }。 */
function parseJsonLoose(out) {
  try {
    return JSON.parse(out)
  } catch {
    /* fallthrough */
  }
  const i = out.indexOf('{')
  const j = out.lastIndexOf('}')
  if (i >= 0 && j > i) {
    try {
      return JSON.parse(out.slice(i, j + 1))
    } catch {
      /* ignore */
    }
  }
  return null
}

const rulesOf = (list) => (Array.isArray(list) ? list.map((x) => String(x && x.rule ? x.rule : '')).filter(Boolean) : [])
const modelsOf = (list) => (Array.isArray(list) ? list.map((x) => String(x && x.model ? x.model : '')).filter(Boolean) : [])
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && b.every((x) => a.includes(x))
const num = (v) => typeof v === 'number' && Number.isFinite(v)

/** 校验单个模型的 stats（消费 stats 的实际结构与期望字段；缺失/不符 → 返回 false 并记入 issues）。 */
function checkModelStats(name, stats, expect, issues) {
  const bad = (msg) => issues.push(`${name}: ${msg}`)
  if (!stats || typeof stats !== 'object') {
    bad('stats 缺失')
    return false
  }
  let ok = true
  const need = (cond, msg) => {
    if (!cond) {
      bad(msg)
      ok = false
    }
  }
  if (expect.kind) need(stats.kind === expect.kind, `kind=${stats.kind}（期望 ${expect.kind}）`)
  need(stats.driftSamples === 0, `driftSamples=${stats.driftSamples}（期望 0）`)
  if (expect.total !== undefined) need(stats.total === expect.total, `total=${stats.total}（期望 ${expect.total}）`)
  if (expect.ratioRange) need(eq(stats.ratioRange, expect.ratioRange), `ratioRange=${JSON.stringify(stats.ratioRange)}（期望 ${JSON.stringify(expect.ratioRange)}）`)
  if (expect.policiesSeen) need(sameSet(stats.policiesSeen, expect.policiesSeen), `policiesSeen=${JSON.stringify(stats.policiesSeen)}（期望 ${JSON.stringify(expect.policiesSeen)}）`)
  if (expect.expectedDefaultPolicy !== undefined) need(stats.expectedDefaultPolicy === expect.expectedDefaultPolicy, `expectedDefaultPolicy=${stats.expectedDefaultPolicy}（期望 ${expect.expectedDefaultPolicy}）`)
  if (expect.profilePolicy !== undefined) need(stats.profilePolicy === expect.profilePolicy, `profilePolicy=${stats.profilePolicy}（期望 ${expect.profilePolicy}）`)
  // explicitOptIn / defaultPolicyReplacementSamples 仅对 opt-in 模型（attackSpeed/hitReaction/hitstun）输出；moveSpeed 无此字段
  if (expect.explicitOptIn !== undefined || stats.explicitOptIn !== undefined) {
    need(stats.explicitOptIn === false, `explicitOptIn=${stats.explicitOptIn}（期望 false）`)
  }
  if (expect.defaultPolicyReplacementSamples !== undefined || stats.defaultPolicyReplacementSamples !== undefined) {
    need(stats.defaultPolicyReplacementSamples === 0, `defaultPolicyReplacementSamples=${stats.defaultPolicyReplacementSamples}（期望 0）`)
  }
  if (expect.zeroLiftSamples !== undefined) need(stats.zeroLiftSamples === expect.zeroLiftSamples, `zeroLiftSamples=${stats.zeroLiftSamples}（期望 ${expect.zeroLiftSamples}）`)
  if (expect.overDashSamples !== undefined) need(stats.overDashSamples === expect.overDashSamples, `overDashSamples=${stats.overDashSamples}（期望 ${expect.overDashSamples}）`)
  if (expect.stepOverStopSamples !== undefined) need(stats.stepOverStopSamples === expect.stepOverStopSamples, `stepOverStopSamples=${stats.stepOverStopSamples}（期望 ${expect.stepOverStopSamples}）`)
  if (expect.pipelineApplied !== undefined) need(stats.pipelineApplied === expect.pipelineApplied, `pipelineApplied=${stats.pipelineApplied}（期望 ${expect.pipelineApplied}）`)
  if (expect.clampPresent !== undefined) need(stats.clampPresent === expect.clampPresent, `clampPresent=${stats.clampPresent}（期望 ${expect.clampPresent}）`)
  if (expect.tickHz !== undefined) need(stats.tickHz === expect.tickHz, `tickHz=${stats.tickHz}（期望 ${expect.tickHz}）`)
  if (expect.invalidSamples !== undefined) need(stats.invalidSamples === expect.invalidSamples, `invalidSamples=${stats.invalidSamples}（期望 ${expect.invalidSamples}）`)
  if (expect.driftFraction !== undefined) need(stats.driftFraction === expect.driftFraction, `driftFraction=${stats.driftFraction}（期望 ${expect.driftFraction}）`)
  if (expect.pushAppliedSamples !== undefined) need(stats.pushAppliedSamples === expect.pushAppliedSamples, `pushAppliedSamples=${stats.pushAppliedSamples}（期望 ${expect.pushAppliedSamples}）`)
  if (expect.referenceMode !== undefined) need(stats.referenceMode === expect.referenceMode, `referenceMode=${stats.referenceMode}（期望 ${expect.referenceMode}）`)
  if (expect.windupRange) {
    const v = stats.currentWindupMs
    need(!!v && v.min === expect.windupRange.min && v.max === expect.windupRange.max && v.median === expect.windupRange.median, `currentWindupMs=${JSON.stringify(v)}（期望 min=${expect.windupRange.min}, max=${expect.windupRange.max}, median=${expect.windupRange.median}）`)
  }
  if (expect.totalRange) {
    const v = stats.currentTotalMs
    need(!!v && v.min === expect.totalRange.min && v.max === expect.totalRange.max && v.median === expect.totalRange.median, `currentTotalMs=${JSON.stringify(v)}（期望 min=${expect.totalRange.min}, max=${expect.totalRange.max}, median=${expect.totalRange.median}）`)
  }
  if (expect.ratioRanges) {
    for (const [k, e] of Object.entries(expect.ratioRanges)) {
      const v = stats.ratioRanges && stats.ratioRanges[k]
      need(!!v && v.min === e.min && v.max === e.max && v.median === e.median, `ratioRanges.${k}=${JSON.stringify(v)}（期望 min=${e.min}, max=${e.max}, median=${e.median}）`)
    }
  }
  if (expect.windupMs !== undefined) {
    const v = stats.currentWindupMs
    need(!!v && v.min === expect.windupMs && v.max === expect.windupMs, `currentWindupMs=${JSON.stringify(v)}（期望 min=max=${expect.windupMs}）`)
  }
  if (expect.totalMs !== undefined) {
    const v = stats.currentTotalMs
    need(!!v && v.min === expect.totalMs && v.max === expect.totalMs, `currentTotalMs=${JSON.stringify(v)}（期望 min=max=${expect.totalMs}）`)
  }
  if (expect.cooldownRange) {
    const v = stats.currentCooldownMs
    need(!!v && v.min === expect.cooldownRange.min && v.max === expect.cooldownRange.max, `currentCooldownMs=${JSON.stringify(v)}（期望 min=${expect.cooldownRange.min}, max=${expect.cooldownRange.max}）`)
  }
  if (expect.cooldownMedian !== undefined) need(!!stats.currentCooldownMs && stats.currentCooldownMs.median === expect.cooldownMedian, `currentCooldownMs.median=${stats.currentCooldownMs && stats.currentCooldownMs.median}（期望 ${expect.cooldownMedian}）`)
  if (expect.legacyCooldownRange) {
    const v = stats.legacyCooldownMs
    need(!!v && v.min === expect.legacyCooldownRange.min && v.max === expect.legacyCooldownRange.max && v.median === expect.legacyCooldownRange.median, `legacyCooldownMs=${JSON.stringify(v)}（期望 min=${expect.legacyCooldownRange.min}, max=${expect.legacyCooldownRange.max}, median=${expect.legacyCooldownRange.median}）`)
  }

  if (expect.currentSpeed) {
    const v = stats.currentSpeed
    need(!!v && v.min === expect.currentSpeed.min && v.max === expect.currentSpeed.max && v.median === expect.currentSpeed.median, `currentSpeed=${JSON.stringify(v)}（期望 min=${expect.currentSpeed.min}, max=${expect.currentSpeed.max}, median=${expect.currentSpeed.median}）`)
  }
  if (expect.hitstunDelay !== undefined) {
    const v = stats.currentDelayMs
    need(!!v && v.min === expect.hitstunDelay && v.max === expect.hitstunDelay, `currentDelayMs=${JSON.stringify(v)}（期望 min=max=${expect.hitstunDelay}）`)
    if (stats.legacyDelayMs !== undefined) need(stats.legacyDelayMs === expect.hitstunDelay, `legacyDelayMs=${stats.legacyDelayMs}（期望 ${expect.hitstunDelay}）`)
  }
  if (expect.counts) {
    for (const [k, v] of Object.entries(expect.counts)) need(!!stats.counts && stats.counts[k] === v, `counts.${k}=${stats.counts && stats.counts[k]}（期望 ${v}）`)
  }
  return ok
}

export function runBehaviorDriftGate() {
  const gaps = []

  // A) 行为漂移 + 量级巡检（实际代码）：--strict 必须 exit 0 且 blockers=0、warnings=0
  const strictRun = runNode([DRIFT, '--strict', '--json'])
  const strictReport = parseJsonLoose(strictRun.stdout)
  const strictSummary = strictReport && strictReport.summary ? strictReport.summary : null
  const helper = strictReport && strictReport.helper ? strictReport.helper : null
  const models = strictReport && strictReport.models ? strictReport.models : {}
  const modelExpect = {
    'monster.moveSpeed': {
      kind: 'move-speed',
      total: 1052,
      ratioRange: { min: 1, max: 1 },
      zeroLiftSamples: 0,
      overDashSamples: 0,
      stepOverStopSamples: 0,
      pipelineApplied: true,
      clampPresent: true,
      tickHz: 60,
    },
    // t102（t95 §2.2/§3.5）：attackSpeed 默认由 legacy 翻转为 divide——动作时长/windup ÷ attackSpeedScale（PVF 注释 1000=100% 语义依据；
    // EXE 消费点未定位 → provisional）；legacy 旧 Web 不缩放基线（220/520/277.5..6475）保留为显式 opt-in。
    // 期望保持严格：drift 0/invalid 0、ratioRange 与三项 ratioRanges 全为 {1,1,1}（当前=divide 参考逐项一致）、
    // current windup/total/cooldown 精确范围（median 一并钉死）、policiesSeen=['divide']、referenceMode='divide'、
    // explicitOptIn=false、defaultPolicyReplacementSamples=0；不得放宽成不检查。
    'monster.attackSpeed': {
      kind: 'attack-speed',
      total: 1052,
      driftFraction: 0,
      invalidSamples: 0,
      explicitOptIn: false,
      defaultPolicyReplacementSamples: 0,
      expectedDefaultPolicy: 'divide',
      profilePolicy: 'divide',
      policiesSeen: ['divide'],
      referenceMode: 'divide',
      ratioRange: { min: 1, max: 1 },
      ratioRanges: {
        windup: { min: 1, max: 1, median: 1 },
        total: { min: 1, max: 1, median: 1 },
        cooldown: { min: 1, max: 1, median: 1 },
      },
      windupRange: { min: 110, max: 1100, median: 293 },
      totalRange: { min: 260, max: 2600, median: 693 },
      cooldownRange: { min: 384.615, max: 12500 },
      cooldownMedian: 1904.76,
      legacyCooldownRange: { min: 277.5, max: 6475, median: 1387.5 },
    },
    'monster.hitReaction': {
      kind: 'hit-reaction',
      total: 2537,
      profilePolicy: 'reaction',
      expectedDefaultPolicy: 'reaction',
      policiesSeen: ['reaction'],
      pushAppliedSamples: 0,
      ratioRange: { min: 1, max: 1 },
      currentSpeed: { min: 400, max: 800, median: 800 },
      counts: { atkTotal: 3570, kbPositive: 2537, kbZero: 330, kbNeg: 48, hitstunPreSamples: 292 },
    },
    'monster.hitstun': {
      kind: 'hitstun',
      total: 292,
      profilePolicy: 'pc-evidence',
      expectedDefaultPolicy: 'pc-evidence',
      policiesSeen: ['pc-evidence'],
      ratioRange: { min: 1, max: 1 },
      hitstunDelay: 199,
      counts: { atkTotal: 3570, kbPositive: 2537, kbZero: 330, kbNeg: 48, hitstunPreSamples: 292 },
    },
  }
  const modelIssues = []
  const modelStats = {}
  let modelsOk = true
  for (const [name, expect] of Object.entries(modelExpect)) {
    const m = models[name]
    const stats = m && m.stats ? m.stats : null
    modelStats[name] = stats
    if (!stats) {
      modelIssues.push(`${name}: 模型缺失`)
      modelsOk = false
      continue
    }
    if (!checkModelStats(name, stats, expect, modelIssues)) modelsOk = false
  }
  const helperOk = !!helper && helper.ok === true && !!helper.profilePolicies &&
    helper.profilePolicies.pushAsidePolicy === 'reaction' &&
    helper.profilePolicies.hitRecoveryPolicy === 'pc-evidence' &&
    helper.profilePolicies.hitStopRaw === 60
  if (!helperOk) modelIssues.push(`helper.ok=${helper ? helper.ok : '—'} profilePolicies=${JSON.stringify(helper ? helper.profilePolicies : null)}（期望 ok=true、pushAsidePolicy='reaction'、hitRecoveryPolicy='pc-evidence'、hitStopRaw=60）`)

  const sanityRaw = strictReport && strictReport.sanity ? strictReport.sanity : {}
  const sanity = {}
  const sanityKeys = Object.keys(sanityRaw)
  for (const k of SANITY_KEYS) {
    const v = sanityRaw[k]
    sanity[k] = v
      ? { samples: v.samples ?? null, min: v.min ?? null, max: v.max ?? null, outOfRange: v.outOfRange ?? null, path: v.path ?? null, policy: v.policy ?? null }
      : { samples: null, min: null, max: null, outOfRange: null, path: null, policy: null }
  }
  const sanityIssues = []
  for (const k of SANITY_KEYS) {
    const v = sanity[k]
    if (v.samples === null || v.samples <= 0 || v.outOfRange !== 0) sanityIssues.push(`${k}: samples=${v.samples} outOfRange=${v.outOfRange}（期望 samples>0、outOfRange=0）`)
  }
  const hitstunCurrent = sanity.monsterHitstunMs
  if (!hitstunCurrent || hitstunCurrent.path !== 'current-default' || hitstunCurrent.policy !== 'pc-evidence' || hitstunCurrent.min !== 199 || hitstunCurrent.max !== 199) {
    sanityIssues.push(`monsterHitstunMs 期望走当前默认路径（path=current-default、policy=pc-evidence、min=max=199）；实际 ${JSON.stringify(hitstunCurrent)}`)
  }
  const hitstunLegacy = sanity.monsterHitstunLegacyWebFormulaMs
  if (!hitstunLegacy || hitstunLegacy.path !== 'legacy-web-formula' || hitstunLegacy.min !== 220 || hitstunLegacy.max !== 520) {
    sanityIssues.push(`monsterHitstunLegacyWebFormulaMs 期望为对照（path=legacy-web-formula、min=220、max=520、不计入 R10）；实际 ${JSON.stringify(hitstunLegacy)}`)
  }
  for (const k of SANITY_KEYS) {
    if (sanity[k].samples !== null && sanity[k].outOfRange === 0 && !sanityIssues.some((x) => x.startsWith(k + ':'))) {
      /* ok */
    }
  }
  const sanityOk = sanityIssues.length === 0
  if (!sanityOk) modelIssues.push(...sanityIssues)
  const driftOk =
    strictRun.exitCode === 0 &&
    strictSummary !== null &&
    strictSummary.blockers === 0 &&
    strictSummary.warnings === 0 &&
    strictRun.error === null &&
    helperOk &&
    modelsOk &&
    sanityOk
  if (!driftOk) {
    gaps.push(
      `A 行为漂移 --strict 未通过：exit=${strictRun.exitCode} blockers=${strictSummary ? strictSummary.blockers : '—'} warnings=${strictSummary ? strictSummary.warnings : '—'} modelsOk=${modelsOk} sanityOk=${sanityOk} helperOk=${helperOk}；${modelIssues.slice(0, 8).join('；')}${strictRun.error ? ` error=${strictRun.error}` : ''}`,
    )
  }
  const drift = {
    pass: driftOk,
    exitCode: strictRun.exitCode,
    durationMs: strictRun.durationMs,
    error: strictRun.error,
    schemaVersion: strictReport ? strictReport.schemaVersion ?? null : null,
    summary: strictSummary,
    blockerRules: rulesOf(strictReport && strictReport.blockers),
    warningRules: rulesOf(strictReport && strictReport.warnings),
    helper,
    helperOk,
    modelsOk,
    modelIssues,
    sanityOk,
    sanityCount: sanityKeys.length,
    sanity,
    modelStats,
  }

  // B) 四个反例 demo：全部必须 exit 2，且 blockers 含预期规则与模型（demo warnings 属预期、不判失败）
  const demos = []
  let demoAllOk = true
  for (const dc of DEMO_CASES) {
    const r = runNode([DRIFT, '--demo', dc.id, '--json'])
    const j = parseJsonLoose(r.stdout)
    const rules = rulesOf(j && j.blockers)
    const ruleModels = modelsOf(j && j.blockers)
    const warningRules = rulesOf(j && j.warnings)
    const missingRules = dc.expectRules.filter((x) => !rules.includes(x))
    const modelMatched = dc.expectModel ? ruleModels.includes(dc.expectModel) : true
    const ok = r.exitCode === 2 && j !== null && missingRules.length === 0 && modelMatched && r.error === null
    if (!ok) {
      demoAllOk = false
      gaps.push(
        `B 反例 --demo ${dc.id} 未通过：exit=${r.exitCode}（期望 2）blockers=[${rules.join(',')}]（期望含 ${dc.expectRules.join(' + ')}）model=${ruleModels.join(',') || '—'}（期望 ${dc.expectModel || 'any'}）${r.error ? ` error=${r.error}` : ''}`,
      )
    }
    const dm = j && j.models ? j.models[dc.expectModel || 'monster.moveSpeed'] : null
    const st = dm && dm.stats ? dm.stats : null
    demos.push({
      id: dc.id,
      pass: ok,
      exitCode: r.exitCode,
      durationMs: r.durationMs,
      error: r.error,
      blockerRules: rules,
      warningRules,
      blockerModels: ruleModels,
      expectRules: dc.expectRules,
      expectModel: dc.expectModel,
      summary: j && j.summary ? j.summary : null,
      driftStats: st
        ? {
            kind: st.kind,
            total: st.total,
            driftSamples: st.driftSamples,
            driftFraction: st.driftFraction,
            policiesSeen: st.policiesSeen ?? null,
            ratioRange: st.ratioRange ?? null,
            defaultPolicyReplacementSamples: st.defaultPolicyReplacementSamples ?? null,
            pushAppliedSamples: st.pushAppliedSamples ?? null,
            explicitOptIn: st.explicitOptIn ?? null,
            clampPresent: st.clampPresent ?? null,
          }
        : null,
      note: 'demo 的 warnings 属反例预期，不判失败；只要求 exit 2 且 blockers 含预期规则/模型',
    })
    console.log(`  demo ${dc.id}: exit=${r.exitCode} blockers=[${rules.join(',')}] warnings=[${warningRules.join(',')}] model=${ruleModels.join(',') || '—'}`)
  }
  const demoOk = demoAllOk

  // C) 全量覆盖：--all-src --strict 必须 exit 0、blockers=0、warnings=0、coverage.missing.length===0
  const allRun = runNode([SEMANTICS, '--all-src', '--strict', '--json'], 600000)
  const allReport = parseJsonLoose(allRun.stdout)
  const allSummary = allReport && allReport.summary ? allReport.summary : null
  const allCoverage = allReport && allReport.coverage ? allReport.coverage : null
  const missing = allCoverage && Array.isArray(allCoverage.missing) ? allCoverage.missing : null
  const allOk =
    allRun.exitCode === 0 &&
    allSummary !== null &&
    allSummary.blockers === 0 &&
    allSummary.warnings === 0 &&
    missing !== null &&
    missing.length === 0 &&
    allRun.error === null
  if (!allOk) {
    gaps.push(
      `C 全量覆盖 --all-src --strict 未通过：exit=${allRun.exitCode} blockers=${allSummary ? allSummary.blockers : '—'} warnings=${allSummary ? allSummary.warnings : '—'} coverage.missing=${missing === null ? '—' : missing.length + '（' + missing.slice(0, 5).join(',') + '）'}${allRun.error ? ` error=${allRun.error}` : ''}`,
    )
  }
  const allSrc = {
    pass: allOk,
    exitCode: allRun.exitCode,
    durationMs: allRun.durationMs,
    error: allRun.error,
    summary: allSummary
      ? {
          blockers: allSummary.blockers,
          warnings: allSummary.warnings,
          infos: allSummary.infos,
          consumedSemantics: allSummary.consumedSemantics,
          fallbacks: allSummary.fallbacks,
          fallbackConsumed: allSummary.fallbackConsumed,
          codeMagic: allSummary.codeMagic,
          commentMagic: allSummary.commentMagic,
          ignoredHits: allSummary.ignoredHits,
        }
      : null,
    coverage: allCoverage ? { discovered: allCoverage.discovered, scanned: allCoverage.scanned, missing } : null,
    blockerRules: rulesOf(allReport && allReport.blockers),
    warningRules: rulesOf(allReport && allReport.warnings),
  }

  const verdict = driftOk && demoOk && allOk ? 'passed' : 'failed'
  return {
    schemaVersion: '1.1',
    checkedAt: new Date().toISOString(),
    generator: 'web-client/scripts/acceptance/behavior-drift-gate-status.mjs',
    inputs: {
      driftGate: 'web-client/scripts/audit/scan-behavior-drift.mjs',
      semanticsGate: 'web-client/scripts/audit/scan-unverified-semantics.mjs',
      config: 'web-client/scripts/audit/behavior-models.json',
    },
    contract: {
      A: 'scan-behavior-drift.mjs --strict --json：exit 0、blockers=0、warnings=0、schemaVersion 1.1、helper.ok=true（pushAsidePolicy=reaction、hitRecoveryPolicy=pc-evidence、hitStopRaw=60）；四模型 monster.moveSpeed/monster.attackSpeed/monster.hitReaction/monster.hitstun 的 stats（driftSamples=0、expectedDefaultPolicy/profilePolicy、policiesSeen、explicitOptIn=false、defaultPolicyReplacementSamples=0 等；attackSpeed 按 t102 divide 期望：expectedDefaultPolicy/profilePolicy/policiesSeen=[divide]、referenceMode=divide、ratioRange 与三项 ratioRanges 全 {1,1,1}、current 范围 windup 110..1100 / total 260..2600 / cooldown 384.615..12500（median 293/693/1904.76），legacy 旧基线 220/520/277.5..6475 仍作对照）；sanity 9 项 samples>0 且 outOfRange=0（monsterHitstunMs 走当前默认路径 current-default 199ms；monsterHitstunLegacyWebFormulaMs 仅对照）',
      B: '四个反例 demo 均 exit 2：--demo t48（blockers 含 R9-behavior-drift）、--demo t80-attack-speed / t80-pushaside / t80-hitstun（blockers 含 R9-opt-in-required + R9-behavior-drift，对应模型 monster.attackSpeed / monster.hitReaction / monster.hitstun；t102 起 t80-attack-speed 夹具为「强制默认 legacy 不缩放、未 opt-in」反例）；demo warnings 属预期、不判失败',
      C: 'scan-unverified-semantics.mjs --all-src --strict --json：exit 0、blockers=0、warnings=0、coverage.missing.length===0',
      note: 'A/B/C 任一失败 → failed（run-acceptance 阶段 FAIL）；不设 skip/白名单豁免；均不带 --out（不写 scripts/audit/reports）；infos 数量只记录实测、不硬编码',
    },
    verdict,
    passedCount: [driftOk, demoOk, allOk].filter(Boolean).length,
    totalCount: 3,
    items: [
      { id: 'A', label: '行为漂移+量级巡检 --strict（四模型 stats + 9 项 sanity；exit 0、blockers 0、warnings 0）', status: driftOk ? 'passed' : 'failed' },
      { id: 'B', label: '四个反例 demo（t48 / t80-attack-speed / t80-pushaside / t80-hitstun 均 exit 2，blockers 含预期规则）', status: demoOk ? 'passed' : 'failed' },
      { id: 'C', label: '全量覆盖 --all-src --strict（exit 0、blockers 0、warnings 0、coverage.missing=0）', status: allOk ? 'passed' : 'failed' },
    ],
    behaviorDrift: drift,
    demo: { pass: demoOk, cases: demos },
    allSrc,
    gaps,
    reason:
      verdict === 'passed'
        ? 'A/B/C 全过：行为漂移/量级巡检门禁达到期望态（t85 四模型 + 四反例 + 全量覆盖）'
        : `A/B/C 未全过：${gaps.join('；')}`,
  }
}

function main() {
  const result = runBehaviorDriftGate()
  const args = process.argv.slice(2)
  let outPath = OUT
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') outPath = path.resolve(args[++i])
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n')
  console.log(`BEHAVIOR_DRIFT_GATE verdict=${result.verdict} (${result.passedCount}/${result.totalCount} passed)`)
  for (const it of result.items) console.log(`  [${it.status}] ${it.id} — ${it.label}`)
  if (result.behaviorDrift.summary) {
    console.log(
      `  A strict: exit=${result.behaviorDrift.exitCode} blockers=${result.behaviorDrift.summary.blockers} warnings=${result.behaviorDrift.summary.warnings} infos=${result.behaviorDrift.summary.infos} models=${result.behaviorDrift.summary.models} helperOk=${result.behaviorDrift.helperOk} modelsOk=${result.behaviorDrift.modelsOk} sanityOk=${result.behaviorDrift.sanityOk}`,
    )
  }
  for (const d of result.demo.cases || []) console.log(`  B demo ${d.id}: pass=${d.pass} exit=${d.exitCode} blockers=[${(d.blockerRules || []).join(',')}]`)
  if (result.allSrc.summary) console.log(`  C all-src: exit=${result.allSrc.exitCode} blockers=${result.allSrc.summary.blockers} warnings=${result.allSrc.summary.warnings} missing=${result.allSrc.coverage ? result.allSrc.coverage.missing.length : '—'}`)
  console.log(`  artifact: ${outPath}`)
  if (result.gaps.length) for (const g of result.gaps) console.log(`  gap: ${g}`)
  process.exit(result.verdict === 'passed' ? 0 : 1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
