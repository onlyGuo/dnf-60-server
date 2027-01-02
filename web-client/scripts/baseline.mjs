// 测试基线总编排：一次运行完成 类型检查 / 构建 / wasm golden / node:test / HTTP 冒烟 / 浏览器冒烟。
// 设计取舍：
//   - npm ci 默认跳过：它会删除并重建 node_modules，团队并行开发时会让其他成员的 tsc/build 失败（实测曾 EBUSY）。
//     需要重建依赖时显式加 --with-ci。
//   - 构建默认输出到临时目录（等价 `npm run build`，仅 outDir 不同），避免改写被 git 跟踪的 web-client/dist。
//     加 --build-in-place 才直接跑 `npm run build`。
//   - 服务/浏览器检查为非阻塞：服务未启动或缺少 Chrome 时记为 skipped 并写明原因，不算失败。
// 用法：node scripts/baseline.mjs [--out report.json] [--with-ci] [--build-in-place] [--skip-browser] [--base URL]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCommand, summarizeOutput } from './lib/process-run.mjs'

const WEB_CLIENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const NODE = process.execPath
const TSC_BIN = path.join(WEB_CLIENT_DIR, 'node_modules', 'typescript', 'bin', 'tsc')
const VITE_BIN = path.join(WEB_CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js')

function parseArgs(argv) {
  const out = {
    out: path.join(WEB_CLIENT_DIR, 'tests', 'baseline', 'artifacts', 'baseline-report.json'),
    withCi: false,
    buildInPlace: false,
    skipBrowser: false,
    base: process.env.DNF_BASE_URL || 'http://127.0.0.1:8080',
    timeoutMs: 180000,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') out.out = path.resolve(argv[++i])
    else if (a === '--with-ci') out.withCi = true
    else if (a === '--build-in-place') out.buildInPlace = true
    else if (a === '--skip-browser') out.skipBrowser = true
    else if (a === '--base') out.base = argv[++i]
    else if (a === '--timeout-ms') out.timeoutMs = Number(argv[++i])
  }
  out.base = out.base.replace(/\/+$/, '')
  return out
}

async function serverReachable(base) {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5000)
    const r = await fetch(`${base}/api/portal/status`, { signal: ctrl.signal })
    clearTimeout(timer)
    return r.ok
  } catch {
    return false
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const report = {
    startedAt: new Date().toISOString(),
    host: { node: process.version, platform: process.platform, arch: process.arch },
    base: args.base,
    steps: [],
  }
  const record = (step) => {
    report.steps.push(step)
    const tag = step.status === 'passed' ? 'PASS' : step.status === 'failed' ? 'FAIL' : 'SKIP'
    console.log(`${tag} ${step.name}${step.detail ? ` — ${step.detail}` : ''} (${step.durationMs}ms)`)
  }
  const pushResult = (name, command, status, exitCode, durationMs, summaryLines, detail) => {
    record({ name, command, status, exitCode, durationMs, summary: summaryLines || [], detail: detail || '' })
  }

  // 1) npm ci（可选）
  if (args.withCi) {
    const r = await runCommand('npm', ['ci'], { cwd: WEB_CLIENT_DIR, timeoutMs: 300000 })
    pushResult(
      'npm ci',
      'npm ci',
      r.exitCode === 0 ? 'passed' : 'failed',
      r.exitCode,
      r.durationMs,
      summarizeOutput(r, 6),
      r.exitCode === 0 ? '' : '依赖重建失败；并行开发时 typescript.js 可能被占用（EBUSY）',
    )
  } else {
    pushResult('npm ci', 'npm ci', 'skipped', null, 0, [], '默认跳过：会重建 node_modules 影响并行开发；需重建依赖时加 --with-ci')
  }

  // 2) npx tsc --noEmit
  if (!fs.existsSync(TSC_BIN)) {
    pushResult('npx tsc --noEmit', 'npx tsc --noEmit', 'failed', null, 0, [], `未找到 ${TSC_BIN}，请先 npm ci`)
  } else {
    const r = await runCommand(NODE, [TSC_BIN, '--noEmit'], { cwd: WEB_CLIENT_DIR, timeoutMs: args.timeoutMs, shell: false })
    pushResult(
      'npx tsc --noEmit',
      'npx tsc --noEmit',
      r.exitCode === 0 ? 'passed' : 'failed',
      r.exitCode,
      r.durationMs,
      summarizeOutput(r, 8),
    )
  }

  // 3) vite build（默认构建到临时目录，避免改写 tracked dist）
  if (!fs.existsSync(VITE_BIN)) {
    pushResult('vite build', 'npm run build', 'failed', null, 0, [], `未找到 ${VITE_BIN}，请先 npm ci`)
  } else {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'dnf-baseline-dist-'))
    try {
      const buildArgs = args.buildInPlace
        ? [VITE_BIN, 'build']
        : [VITE_BIN, 'build', '--outDir', tmpOut, '--emptyOutDir']
      const r = await runCommand(NODE, buildArgs, { cwd: WEB_CLIENT_DIR, timeoutMs: args.timeoutMs, shell: false })
      pushResult(
        'vite build',
        args.buildInPlace ? 'npm run build' : `npm run build (outDir=${tmpOut})`,
        r.exitCode === 0 ? 'passed' : 'failed',
        r.exitCode,
        r.durationMs,
        summarizeOutput(r, 10),
      )
    } finally {
      if (!args.buildInPlace) {
        try {
          fs.rmSync(tmpOut, { recursive: true, force: true })
        } catch {
          // 临时目录清理失败不影响结论
        }
      }
    }
  }

  // 4) wasm golden 对拍（npm run test:wasm 的底层 runner）
  {
    const r = await runCommand(NODE, ['tools/wasm_diff_runner.mjs'], { cwd: WEB_CLIENT_DIR, timeoutMs: args.timeoutMs, shell: false })
    const out = `${r.stdout}\n${r.stderr}`
    const passLines = out
      .split(/\r?\n/)
      .filter((l) => /^(PASS|FAIL) WASM|ALL WASM GOLDEN|ALL GOLDEN/.test(l.trim()))
      .map((l) => l.trim())
    // t20：t46 新增 line-a/05_wakeup_invuln.jsonl 后 golden 为 5 文件 / 1140 帧；不写死文件数/帧数，
    // 改为要求 ALL WASM GOLDEN PASSED 摘要存在、无 FAIL WASM 行，且既有 4 个基线 golden（01..04，共 900 帧）都在。
    const goldenSummary = out.match(/ALL WASM GOLDEN PASSED: (\d+) files, (\d+) frames/)
    const base4Present = ['01_move_dash_turn.jsonl', '02_jump_air.jsonl', '03_combo_buffer_cancel.jsonl', '04_hit_hitstop_juggle.jsonl']
      .every((f) => new RegExp(`^PASS WASM ${f.replace('.', '\\.')} \\(\\d+ frames, 0 diff\\)`, 'm').test(out))
    const ok =
      r.exitCode === 0 &&
      !!goldenSummary &&
      Number(goldenSummary[1]) >= 4 &&
      Number(goldenSummary[2]) >= 900 &&
      base4Present &&
      !/^FAIL WASM/m.test(out)
    pushResult(
      'wasm golden 对拍',
      'npm run test:wasm',
      ok ? 'passed' : 'failed',
      r.exitCode,
      r.durationMs,
      passLines.slice(0, 10),
    )
  }

  // 5) node:test 基线夹具 + data-pvf 模块单测（RB-09：tests/data-pvf 接入 baseline 收集；Node 24 可直接运行 .ts）
  // Node 24 会把 `node --test <dir>` 的目录当模块路径解析（Cannot find module），因此显式列文件。
  {
    const testDir = path.join(WEB_CLIENT_DIR, 'tests', 'baseline')
    const baselineFiles = fs
      .readdirSync(testDir)
      .filter((f) => f.endsWith('.test.mjs'))
      .sort()
      .map((f) => path.join('tests', 'baseline', f))
    const dataPvfDir = path.join(WEB_CLIENT_DIR, 'tests', 'data-pvf')
    const dataPvfFiles = fs
      .readdirSync(dataPvfDir)
      .filter((f) => f.endsWith('.test.ts'))
      .sort()
      .map((f) => path.join('tests', 'data-pvf', f))
    const testFiles = [...baselineFiles, ...dataPvfFiles]
    const r = await runCommand(NODE, ['--test', ...testFiles], { cwd: WEB_CLIENT_DIR, timeoutMs: args.timeoutMs, shell: false })
    const out = `${r.stdout}\n${r.stderr}`
    const summary = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^ℹ (tests|pass|fail|duration_ms)|^✖/.test(l) || /^✔ /.test(l))
      .slice(-40)
    pushResult(
      'node:test 基线夹具',
      `node --test ${testFiles.join(' ')}`,
      r.exitCode === 0 ? 'passed' : 'failed',
      r.exitCode,
      r.durationMs,
      summary,
    )
  }

  // 6) HTTP 冒烟（服务未启动则 skip）
  const reachable = await serverReachable(args.base)
  if (!reachable) {
    pushResult('HTTP 冒烟 (/webplay/)', `node scripts/http-smoke.mjs --base ${args.base}`, 'skipped', null, 0, [], `服务不可达：${args.base}`)
  } else {
    const r = await runCommand(NODE, ['scripts/http-smoke.mjs', '--base', args.base], {
      cwd: WEB_CLIENT_DIR,
      timeoutMs: args.timeoutMs,
      shell: false,
    })
    const lines = `${r.stdout}\n${r.stderr}`
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^(PASS|FAIL|HTTP_SMOKE)/.test(l))
    pushResult(
      'HTTP 冒烟 (/webplay/)',
      `node scripts/http-smoke.mjs --base ${args.base}`,
      r.exitCode === 0 ? 'passed' : 'failed',
      r.exitCode,
      r.durationMs,
      lines,
    )
  }

  // 7) 浏览器冒烟（headless Chrome + CDP；服务不可达或显式跳过则 skip）
  if (args.skipBrowser) {
    pushResult('浏览器冒烟 (headless Chrome)', 'node scripts/browser-smoke.mjs', 'skipped', null, 0, [], '--skip-browser')
  } else if (!reachable) {
    pushResult('浏览器冒烟 (headless Chrome)', 'node scripts/browser-smoke.mjs', 'skipped', null, 0, [], `服务不可达：${args.base}`)
  } else {
    const shot = path.join(WEB_CLIENT_DIR, 'tests', 'baseline', 'artifacts', 'browser-smoke.png')
    const rep = path.join(WEB_CLIENT_DIR, 'tests', 'baseline', 'artifacts', 'browser-smoke.json')
    const r = await runCommand(
      NODE,
      ['scripts/browser-smoke.mjs', '--url', `${args.base}/webplay/`, '--screenshot', shot, '--report', rep],
      { cwd: WEB_CLIENT_DIR, timeoutMs: 240000, shell: false },
    )
    let json = null
    try {
      json = JSON.parse(fs.readFileSync(rep, 'utf8'))
    } catch {
      // 报告缺失由断言处理
    }
    const ok = r.exitCode === 0 && json && json.ok === true
    const lines = json
      ? [
          `booted=${json.booted} elapsedMs=${json.elapsedMs} webgl2=${json.state?.webgl2} hasDnfCore=${json.state?.hasDnfCore}`,
          `exceptions=${json.exceptions.length} consoleErrors=${json.consoleErrors.length} failedRequests=${json.failedRequests.length} httpErrors=${json.httpErrors.length}`,
          `screenshot=${shot}`,
        ]
      : summarizeOutput(r, 8)
    pushResult(
      '浏览器冒烟 (headless Chrome)',
      `node scripts/browser-smoke.mjs --url ${args.base}/webplay/ --screenshot <png> --report <json>`,
      ok ? 'passed' : r.exitCode === 0 ? 'failed' : r.exitCode === 3 ? 'skipped' : 'failed',
      r.exitCode,
      r.durationMs,
      lines,
      r.exitCode === 3 ? '未找到 Chrome/Edge 可执行文件' : '',
    )
  }

  report.finishedAt = new Date().toISOString()
  const failed = report.steps.filter((s) => s.status === 'failed')
  const skipped = report.steps.filter((s) => s.status === 'skipped')
  report.ok = failed.length === 0
  report.summary = {
    passed: report.steps.filter((s) => s.status === 'passed').length,
    failed: failed.length,
    skipped: skipped.length,
    skippedNames: skipped.map((s) => s.name),
  }
  fs.mkdirSync(path.dirname(args.out), { recursive: true })
  fs.writeFileSync(args.out, JSON.stringify(report, null, 2))
  console.log(`\nBASELINE ${report.ok ? 'PASSED' : 'FAILED'}: passed=${report.summary.passed} failed=${report.summary.failed} skipped=${report.summary.skipped}`)
  console.log(`报告：${args.out}`)
  process.exit(report.ok ? 0 : 1)
}

main().catch((err) => {
  console.error('baseline 未捕获异常:', err)
  process.exit(2)
})
