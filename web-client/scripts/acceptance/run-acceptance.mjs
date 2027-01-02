// t17 验收总运行器：一次运行全部验收/回归套件，输出结构化报告（不修改任何产品源码，不写 tracked dist）。
// 用法（在项目根或 web-client 目录均可）：
//   node web-client/scripts/acceptance/run-acceptance.mjs [--skip-build] [--skip-baseline] [--json out.json]
// 覆盖：验收测试（physics/data/protocol）、线 A 物理单测、线 B 数据单测、协议层/协议 UI 单测、集成回归、
//       基线 golden 夹具、wasm golden 对拍、D1/ROOM-02/战斗体验状态、映射对账、运行时接线审计、
//       t43 第 16 阶段未实证语义防复发门禁 + 第 17 阶段行为漂移/量级巡检门禁（t11 v1.3 §9 #16 / t76 R9-R10）、tsc、vite build(临时 outDir)。
// 第 16 阶段无 skip/白名单豁免：G1/G2/G3 任一失败即阶段 FAIL → run-acceptance FAIL。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const NODE = process.execPath
const TSC_BIN = path.join(WEB, 'node_modules', 'typescript', 'bin', 'tsc')
const VITE_BIN = path.join(WEB, 'node_modules', 'vite', 'bin', 'vite.js')

function parseArgs(argv) {
  const out = { skipBuild: false, skipBaseline: false, json: '' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--skip-build') out.skipBuild = true
    else if (argv[i] === '--skip-baseline') out.skipBaseline = true
    else if (argv[i] === '--json') out.json = path.resolve(argv[++i])
  }
  return out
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
    durationMs: m(/ℹ duration_ms ([\d.]+)/),
  }
}

function runStage(name, args, opts = {}) {
  const started = Date.now()
  const res = spawnSync(NODE, args, {
    cwd: opts.cwd || WEB,
    encoding: 'utf8',
    timeout: opts.timeoutMs || 300000,
    env: { ...process.env, NO_COLOR: '1' },
    maxBuffer: 64 * 1024 * 1024,
  })
  const out = `${res.stdout || ''}\n${res.stderr || ''}`
  const parsed = opts.parseNodeTest === false ? { tests: null, pass: null, fail: null, skipped: null, durationMs: null } : parseNodeTest(out)
  // 提取失败的 node:test 用例名（行首 ✖，去掉耗时后缀；排除 "failing tests:" 汇总与加载失败）
  const failedTests = [
    ...new Set(
      out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith('✖'))
        .map((l) => l.replace(/\s*\([\d.]+ms\)\s*$/, ''))
        .filter((l) => l && !/^✖ failing tests:?$/.test(l)),
    ),
  ]
  const stage = {
    name,
    command: [NODE, ...args].join(' '),
    exitCode: res.status,
    durationMs: Date.now() - started,
    tests: parsed.tests,
    pass: parsed.pass,
    fail: parsed.fail,
    skipped: parsed.skipped,
    failedTests,
    timedOut: res.error ? String(res.error.message || res.error) : null,
    outputTail: out.trim().split(/\r?\n/).slice(-12),
  }
  const ok = res.status === 0 && (parsed.fail === null || parsed.fail === 0)
  stage.status = ok ? 'passed' : 'failed'
  const tag = ok ? 'PASS' : 'FAIL'
  const counts =
    parsed.tests != null ? ` (${parsed.pass}/${parsed.tests}${parsed.skipped ? `, skipped ${parsed.skipped}` : ''})` : ''
  console.log(`${tag} ${name}${counts} exit=${res.status} ${stage.durationMs}ms`)
  if (!ok) console.log(stage.outputTail.join('\n'))
  return stage
}

function listFiles(dir, ext) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => path.join(dir, f))
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const stages = []

  // 1) tsc
  if (fs.existsSync(TSC_BIN)) {
    stages.push(runStage('tsc --noEmit', [TSC_BIN, '--noEmit'], { parseNodeTest: false }))
  } else {
    stages.push({ name: 'tsc --noEmit', status: 'failed', exitCode: null, tests: null, pass: null, fail: null, durationMs: 0, outputTail: [`未找到 ${TSC_BIN}`] })
  }

  // 2) 验收测试（t17 新增）
  const accFiles = listFiles(path.join(WEB, 'tests', 'acceptance'), '.test.ts')
  stages.push(
    runStage('验收测试 (tests/acceptance)', [
      '--experimental-transform-types',
      '--import',
      './tests/acceptance/ts-resolve-hook.mjs',
      '--test',
      ...accFiles.map((f) => path.relative(WEB, f)),
    ]),
  )

  // 3) 线 A 物理单测 + 跨内核对拍
  const physFiles = listFiles(path.join(WEB, 'tests', 'physics'), '.test.ts')
  stages.push(
    runStage('线 A 物理单测 (tests/physics)', [
      '--experimental-transform-types',
      '--import',
      './tests/physics/ts-resolve-hook.mjs',
      '--test',
      ...physFiles.map((f) => path.relative(WEB, f)),
    ]),
  )

  // 4) 线 B 数据单测
  const dataFiles = listFiles(path.join(WEB, 'tests', 'data-pvf'), '.test.ts')
  stages.push(
    runStage('线 B 数据单测 (tests/data-pvf)', [
      '--experimental-transform-types',
      '--test',
      ...dataFiles.map((f) => path.relative(WEB, f)),
    ]),
  )

  // 5) 协议层单测
  const protoFiles = listFiles(path.join(WEB, 'tests-protocol'), '.test.ts')
  stages.push(
    runStage('协议层单测 (tests-protocol)', [
      '--experimental-transform-types',
      '--import',
      './tests-protocol/ts-resolve-hook.mjs',
      '--test',
      ...protoFiles.map((f) => path.relative(WEB, f)),
    ]),
  )

  // 6) 协议 UI 单测
  const uiFiles = listFiles(path.join(WEB, 'tests-protocol-ui'), '.test.ts')
  stages.push(
    runStage('协议 UI 单测 (tests-protocol-ui)', [
      '--experimental-transform-types',
      '--import',
      './tests-protocol-ui/ts-resolve-hook.mjs',
      '--test',
      ...uiFiles.map((f) => path.relative(WEB, f)),
    ]),
  )

  // 6.1) 集成回归（t20）：ROOM-02/D1 端到端回归（11 项）—— ROOM-02 子项判定读取其真实输出
  {
    const intFiles = listFiles(path.join(WEB, 'tests-integration'), '.test.ts')
    if (intFiles.length) {
      stages.push(
        runStage('集成回归 (tests-integration)', [
          '--experimental-transform-types',
          '--import',
          './tests-integration/ts-resolve-hook.mjs',
          '--test',
          ...intFiles.map((f) => path.relative(WEB, f)),
        ]),
      )
    }
  }

  // 7) 基线 golden 夹具（t9）
  if (!args.skipBaseline) {
    const baseFiles = listFiles(path.join(WEB, 'tests', 'baseline'), '.test.mjs')
    stages.push(runStage('基线 golden 夹具 (tests/baseline)', ['--test', ...baseFiles.map((f) => path.relative(WEB, f))]))
  }

  // 8) wasm golden 对拍
  stages.push(runStage('wasm golden 对拍 (npm run test:wasm)', ['tools/wasm_diff_runner.mjs']))

  // 9) 状态证据先刷新（D1 子项 + ROOM-02 全项：CLI 会重跑对应测试并写 artifacts），再做映射对账/接线审计
  stages.push(
    runStage('D1 子项状态 (d1-status)', [path.join(here, 'd1-status.mjs'), '--json', path.join(here, 'artifacts', 'd1-status.json')], {
      cwd: REPO_ROOT,
      parseNodeTest: false,
    }),
  )
  stages.push(
    runStage('ROOM-02 全项状态 (room02-status)', [path.join(here, 'room02-status.mjs'), '--json', path.join(here, 'artifacts', 'room02-status.json')], {
      cwd: REPO_ROOT,
      parseNodeTest: false,
    }),
  )
  stages.push(
    runStage('战斗体验状态 (combat-experience-status)', [path.join(here, 'combat-experience-status.mjs'), '--json', path.join(here, 'artifacts', 'combat-experience-status.json')], {
      cwd: REPO_ROOT,
      parseNodeTest: false,
    }),
  )
  stages.push(runStage('映射对账 (check-map)', [path.join(here, 'check-map.mjs')], { cwd: REPO_ROOT, parseNodeTest: false }))
  stages.push(runStage('运行时接线审计 (wiring-audit)', [path.join(here, 'wiring-audit.mjs')], { cwd: REPO_ROOT, parseNodeTest: false }))
  // 9.1) t43 第 16 阶段：未实证语义防复发门禁（t11 v1.3 §9 #16；t66+t67 完成后接入）。
  //   G1 --strict --json（默认 t56/t69 权威表）exit 0、blockers=0、warnings=0
  //   G2 --demo t49 --json exit 2（BLOCKED 且 R1+R2 双报）、t55 段 PASS
  //   G3 node --test scripts/audit/scan-unverified-semantics.test.mjs 全过
  //   任一失败则阶段 FAIL → run-acceptance FAIL；不设 skip/白名单豁免。
  stages.push(
    runStage(
      '未实证语义防复发门禁 (unverified-semantics-gate)',
      [path.join(here, 'unverified-semantics-gate-status.mjs'), '--json', path.join(here, 'artifacts', 'unverified-semantics-gate-status.json')],
      // t85：G3 自检扩为 21 项（约 147s）→ 显式放宽 timeout；G1 记录实测 infos（不硬编码数量）
      { cwd: REPO_ROOT, parseNodeTest: false, timeoutMs: 900000 },
    ),
  )
  // 9.2) t43 第 17 阶段：行为漂移 / 量级巡检门禁（t76；policy §3 R9/R10 + §5.8）。
  //   A scan-behavior-drift.mjs --strict --json：exit 0、blockers=0、warnings=0；stats/sanity 通过
  //   B --demo t48 --json：exit 2、blockers 含 R9-behavior-drift（demo warnings 属预期，不判失败）
  //   C scan-unverified-semantics.mjs --all-src --strict --json：exit 0、blockers=0、warnings=0、coverage.missing.length===0
  //   任一失败则阶段 FAIL → run-acceptance FAIL；不设 skip/白名单豁免。
  stages.push(
    runStage(
      '行为漂移/量级巡检门禁 (behavior-drift-gate)',
      [path.join(here, 'behavior-drift-gate-status.mjs'), '--json', path.join(here, 'artifacts', 'behavior-drift-gate-status.json')],
      { cwd: REPO_ROOT, parseNodeTest: false, timeoutMs: 1200000 },
    ),
  )

  // 10) vite build 到临时 outDir（不改写 tracked dist）
  if (!args.skipBuild && fs.existsSync(VITE_BIN)) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dnf-acceptance-build-'))
    try {
      stages.push(runStage('vite build (临时 outDir)', [VITE_BIN, 'build', '--outDir', tmp, '--emptyOutDir'], { parseNodeTest: false }))
    } finally {
      try {
        fs.rmSync(tmp, { recursive: true, force: true })
      } catch {
        /* 清理失败不影响结论 */
      }
    }
  }

  const failed = stages.filter((s) => s.status !== 'passed')
  const report = {
    generatedAt: new Date().toISOString(),
    root: REPO_ROOT,
    suiteCount: stages.length,
    passedSuites: stages.length - failed.length,
    failedSuites: failed.length,
    totalTests: stages.reduce((n, s) => n + (s.tests || 0), 0),
    totalPass: stages.reduce((n, s) => n + (s.pass || 0), 0),
    totalFail: stages.reduce((n, s) => n + (s.fail || 0), 0),
    totalSkipped: stages.reduce((n, s) => n + (s.skipped || 0), 0),
    stages,
  }
  const outPath = args.json || path.join(here, 'artifacts', 'acceptance-report.json')
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2))
  console.log(
    `\nACCEPTANCE ${failed.length === 0 ? 'PASSED' : 'FAILED'}: suites ${report.passedSuites}/${report.suiteCount}, tests ${report.totalPass}/${report.totalTests}, failed=${report.totalFail}, skipped=${report.totalSkipped}`,
  )
  console.log(`报告：${outPath}`)
  process.exit(failed.length === 0 ? 0 : 1)
}

main()
