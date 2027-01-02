// t43 第 16 阶段（草稿，待 t66+t67 完成 + dist 统一重建后接入 run-acceptance）：
// 未实证语义防复发门禁（t11 v1.3 §9 #16 / docs/design/unverified-semantics-policy.md）。
// 判定 strict 扫描 / --demo t49 反例回归 / 门禁自检 三步全部通过才算 passed：
//   G1 `scan-unverified-semantics.mjs --strict --json`（默认读 t56 权威表）：exit 0、blockers=0、warnings=0
//   G2 `scan-unverified-semantics.mjs --demo t49 --json`：exit 2、t49=BLOCKED 且同时含 R1 与 R2（R2 高频 blocker）、t55 诊断形态 PASS
//   G3 `node --test scripts/audit/scan-unverified-semantics.test.mjs`：全过（fail=0）
// 只读审计脚本输出（--json 从 stdout 解析）；不带 --out，不依赖 scripts/audit/reports/* 历史内容。
// 用法：node web-client/scripts/acceptance/unverified-semantics-gate-status.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const GATE = path.join(WEB, 'scripts', 'audit', 'scan-unverified-semantics.mjs')
const GATE_TEST = path.join(WEB, 'scripts', 'audit', 'scan-unverified-semantics.test.mjs')
const ARTIFACTS = path.join(here, 'artifacts')
const OUT = path.join(ARTIFACTS, 'unverified-semantics-gate-status.json')

function runNode(args) {
  const started = Date.now()
  const res = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 600000,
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

function parseNodeTest(out) {
  const m = (re) => {
    const r = out.match(re)
    return r ? Number(r[1]) : null
  }
  return {
    tests: m(/ℹ tests (\d+)/),
    pass: m(/ℹ pass (\d+)/),
    fail: m(/ℹ fail (\d+)/),
    skipped: m(/ℹ skipped (\d+)/),
  }
}

export function runGate() {
  const gaps = []

  // G1 strict 扫描（默认 t56 权威表）
  const strictRun = runNode([GATE, '--strict', '--json'])
  const strictReport = parseJsonLoose(strictRun.stdout)
  const strictSummary = strictReport && strictReport.summary ? strictReport.summary : null
  const strictOk =
    strictRun.exitCode === 0 &&
    strictSummary !== null &&
    strictSummary.blockers === 0 &&
    strictSummary.warnings === 0 &&
    strictRun.error === null
  if (!strictOk) {
    gaps.push(
      `G1 --strict 未通过：exit=${strictRun.exitCode} blockers=${strictSummary ? strictSummary.blockers : '—'} warnings=${strictSummary ? strictSummary.warnings : '—'}（期望 exit 0、blockers=0、warnings=0；默认读 t56 权威表）${strictRun.error ? ` error=${strictRun.error}` : ''}`,
    )
  }
  const strict = {
    pass: strictOk,
    exitCode: strictRun.exitCode,
    durationMs: strictRun.durationMs,
    error: strictRun.error,
    evidenceFile: strictReport ? strictReport.evidenceFile || null : null,
    summary: strictSummary
      ? {
          blockers: strictSummary.blockers,
          warnings: strictSummary.warnings,
          infos: strictSummary.infos,
          consumedSemantics: strictSummary.consumedSemantics,
          fallbacks: strictSummary.fallbacks,
          fallbackConsumed: strictSummary.fallbackConsumed,
          codeMagic: strictSummary.codeMagic,
          commentMagic: strictSummary.commentMagic,
        }
      : null,
  }

  // G2 反例回归：--demo t49（t49 旧形态必须 BLOCKED 且 R1+R2 双报；t55 诊断形态 PASS）
  const demoRun = runNode([GATE, '--demo', 't49', '--json'])
  const demo = parseJsonLoose(demoRun.stdout)
  const t49 = demo && demo.t49 ? demo.t49 : null
  const t55 = demo && demo.t55 ? demo.t55 : null
  const rules = t49 && Array.isArray(t49.blockers) ? t49.blockers.map((b) => String(b.rule || '')) : []
  const hasR1 = rules.some((r) => r.startsWith('R1-'))
  const hasR2 = rules.some((r) => r.startsWith('R2-'))
  const t49Blocked = t49 !== null && t49.verdict === 'BLOCKED' && hasR1 && hasR2
  const t55Pass = t55 !== null && t55.verdict === 'PASS'
  const demoOk = demoRun.exitCode === 2 && t49Blocked && t55Pass && demoRun.error === null
  if (!demoOk) {
    gaps.push(
      `G2 --demo t49 未通过：exit=${demoRun.exitCode}（期望 2）t49.verdict=${t49 ? t49.verdict : '—'} rules=[${rules.join(',')}]（期望含 R1 与 R2）t55.verdict=${t55 ? t55.verdict : '—'}（期望 PASS）`,
    )
  }
  const demoReport = {
    pass: demoOk,
    exitCode: demoRun.exitCode,
    durationMs: demoRun.durationMs,
    error: demoRun.error,
    t49: t49
      ? {
          verdict: t49.verdict ?? null,
          exitCode: t49.exitCode ?? null,
          coveragePercent: t49.coveragePercent ?? null,
          blockerRules: rules,
          hasR1,
          hasR2,
          blocked: t49Blocked,
        }
      : null,
    t55: t55
      ? { verdict: t55.verdict ?? null, exitCode: t55.exitCode ?? null, blockers: Array.isArray(t55.blockers) ? t55.blockers.length : null }
      : null,
  }

  // G3 门禁自检（node:test）
  const testRun = runNode(['--test', GATE_TEST])
  const counts = parseNodeTest(testRun.stdout)
  const testOk = testRun.exitCode === 0 && counts.fail === 0 && testRun.error === null
  if (!testOk) {
    gaps.push(
      `G3 门禁自检未通过：exit=${testRun.exitCode} tests=${counts.tests ?? '—'} pass=${counts.pass ?? '—'} fail=${counts.fail ?? '—'}（期望 exit 0、fail=0）`,
    )
  }
  const selfTest = {
    pass: testOk,
    exitCode: testRun.exitCode,
    durationMs: testRun.durationMs,
    error: testRun.error,
    tests: counts.tests,
    passCount: counts.pass,
    failCount: counts.fail,
    skipped: counts.skipped,
    outputTail: `${testRun.stdout}\n${testRun.stderr}`.trim().split(/\r?\n/).slice(-10),
  }

  const verdict = strictOk && demoOk && testOk ? 'passed' : 'failed'
  return {
    schemaVersion: '1.0',
    checkedAt: new Date().toISOString(),
    generator: 'web-client/scripts/acceptance/unverified-semantics-gate-status.mjs',
    inputs: {
      gate: 'web-client/scripts/audit/scan-unverified-semantics.mjs',
      gateTest: 'web-client/scripts/audit/scan-unverified-semantics.test.mjs',
    },
    contract: {
      G1: '--strict --json：exit 0、blockers=0、warnings=0（默认读 t56/t69/t74 权威表 docs/audit/pvf-semantics-evidence.json；infos 记录实测、不判失败）',
      G2: '--demo t49 --json：exit 2、t49.verdict=BLOCKED 且 R1+R2 双报、t55.verdict=PASS（t55 诊断形态由同一 demo 的 t55 段给出）',
      G3: 'node --test scan-unverified-semantics.test.mjs：exit 0、fail=0（t76 后 16 项；数量按 node:test 输出动态读取、不硬编码）',
      note: 'G1 记录实测 summary（infos 数量随证据表/扫描面变化，不硬编码）；warning 逐条答复/修复，不得以白名单/豁免方式改为通过；全量覆盖见第 17 阶段 C（--all-src）',
    },
    verdict,
    passedCount: [strictOk, demoOk, testOk].filter(Boolean).length,
    totalCount: 3,
    items: [
      { id: 'G1', label: 'strict 扫描（默认 t56 权威表；blockers=0、warnings=0）', status: strictOk ? 'passed' : 'failed' },
      { id: 'G2', label: '反例回归 --demo t49（BLOCKED，R1+R2）+ t55 诊断形态 PASS', status: demoOk ? 'passed' : 'failed' },
      { id: 'G3', label: '门禁自检 node:test 全过', status: testOk ? 'passed' : 'failed' },
    ],
    strict,
    demo: demoReport,
    selfTest,
    gaps,
    reason:
      verdict === 'passed'
        ? 'G1/G2/G3 全过：未实证语义防复发门禁达到期望态'
        : `G1/G2/G3 未全过：${gaps.join('；')}`,
  }
}

function main() {
  const result = runGate()
  const args = process.argv.slice(2)
  let outPath = OUT
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') outPath = path.resolve(args[++i])
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n')
  console.log(`UNVERIFIED_SEMANTICS_GATE verdict=${result.verdict} (${result.passedCount}/${result.totalCount} passed)`)
  for (const it of result.items) console.log(`  [${it.status}] ${it.id} — ${it.label}`)
  if (result.strict.summary) {
    console.log(
      `  strict: exit=${result.strict.exitCode} blockers=${result.strict.summary.blockers} warnings=${result.strict.summary.warnings} infos=${result.strict.summary.infos} consumed=${result.strict.summary.consumedSemantics} fallbacks=${result.strict.summary.fallbacks}`,
    )
  }
  if (result.demo.t49) {
    console.log(
      `  demo: exit=${result.demo.exitCode} t49=${result.demo.t49.verdict} rules=[${result.demo.t49.blockerRules.join(',')}] t55=${result.demo.t55 ? result.demo.t55.verdict : '—'}`,
    )
  }
  console.log(`  selfTest: exit=${result.selfTest.exitCode} tests=${result.selfTest.tests ?? '—'} pass=${result.selfTest.passCount ?? '—'} fail=${result.selfTest.failCount ?? '—'}`)
  console.log(`  artifact: ${outPath}`)
  process.exit(result.verdict === 'passed' ? 0 : 1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
