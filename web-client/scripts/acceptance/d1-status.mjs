// D1 子项（0:29 重访 8 字节）状态检测：只判 D1 子项，不把 ROOM-02 整项判 passed（整项口径见 room02-status.mjs）。
// 依据 t11 定稿 v1.2 §4.3 D1 条与 §9 #14。
//
// 证据口径（captain 2027-01-01 裁决）：
//   · 协议层：a12Client.ts case 29 识别 mode=0 / remaining()<4 → onDungeonRoomRevisit（不再读 mapId/mobCnt）
//   · 引擎层：dungeonEngine / main 重访分支（保留本地状态，不调用 loadDungeonRoomMap(0)）
//   · 测试输出：真实运行 tests/acceptance/d1-revisit-acceptance.test.ts（3 项必须全部执行并通过、无 skip），结果写入 artifacts/d1-test-output.json
//   · 真实产物：analysis/e2e-run2/**（t20 §F 约定新证据目录）中交叉核对——
//       服务端日志含 MOVE_MAP ... revisit true、WS 0:29 帧为 8 字节、monitor summary 0 异常/错误/失败请求、存在截图；
//       并保留快照哈希/时点
//   · 文档措辞（final-report.md 等）仅作辅助（docAux），不能单独令 verdict=passed
//
// 状态口径：blocked（协议未修）/ partial（协议已修但引擎、测试输出或真实产物缺）/ passed（全部满足）。
// 用法：node web-client/scripts/acceptance/d1-status.mjs [----json out.json]；直接运行会先执行 D1 回归测试再判定。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(here, '..', '..', '..')
const WEB = path.join(REPO_ROOT, 'web-client')
const ARTIFACTS = path.join(here, 'artifacts')

const readText = (abs) => (fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null)
const sha = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex')
const sha16 = (bufOrStr) => sha(bufOrStr).slice(0, 16)
const lineOf = (src, needle) => {
  if (!src) return null
  const idx = src.indexOf(needle)
  if (idx < 0) return null
  return src.slice(0, idx).split(/\r?\n/).length
}

function case29Block(src) {
  const i = src.indexOf('case 29:')
  if (i < 0) return ''
  const j = src.indexOf('case 30:', i)
  return src.slice(i, j > i ? j : i + 4000)
}

function onDungeonRoomBlock(src) {
  const i = src.indexOf('async onDungeonRoom(')
  if (i < 0) return ''
  return src.slice(i, i + 9000)
}

const D1_TEST_REL = 'tests/acceptance/d1-revisit-acceptance.test.ts'
const D1_TEST_OUT = path.join(ARTIFACTS, 'd1-test-output.json')

// ---------------- 测试输出证据 ----------------

/** 直接运行 D1 回归测试（仅在 CLI 直接运行 d1-status.mjs 时调用，避免被测试文件导入时递归）。 */
export function runD1Regression() {
  const started = Date.now()
  const res = spawnSync(
    process.execPath,
    ['--experimental-transform-types', '--import', './tests/acceptance/ts-resolve-hook.mjs', '--test', D1_TEST_REL],
    { cwd: WEB, encoding: 'utf8', timeout: 120000, env: { ...process.env, NO_COLOR: '1' } },
  )
  const out = `${res.stdout || ''}\n${res.stderr || ''}`
  const num = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : null
  }
  const tests = num(/ℹ tests (\d+)/)
  const pass = num(/ℹ pass (\d+)/)
  const fail = num(/ℹ fail (\d+)/)
  const skipped = num(/ℹ skipped (\d+)/)
  const ok = res.status === 0 && tests != null && tests >= 3 && fail === 0 && skipped === 0 && pass === tests
  const record = {
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    exitCode: res.status,
    command: `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test ${D1_TEST_REL}`,
    tests,
    pass,
    fail,
    skipped,
    ok,
    testFileSha256: sha(readText(path.join(WEB, D1_TEST_REL)) ?? ''),
    outputSha256: sha(out),
    outputTail: out.trim().split(/\r?\n/).slice(-12),
  }
  return record
}

/** 读最近一次 D1 测试输出，并校验新鲜度（测试文件/相关源码改动后视为 stale）。 */
function readTestEvidence() {
  const ev = { available: false, ok: false, stale: null, reason: '', path: 'web-client/scripts/acceptance/artifacts/d1-test-output.json' }
  if (!fs.existsSync(D1_TEST_OUT)) {
    ev.reason = '尚无 D1 回归测试输出（运行 node web-client/scripts/acceptance/d1-status.mjs 生成）'
    return ev
  }
  try {
    const rec = JSON.parse(fs.readFileSync(D1_TEST_OUT, 'utf8'))
    const testNow = sha(readText(path.join(WEB, D1_TEST_REL)) ?? '')
    const srcFiles = ['src/a12Client.ts', 'src/dungeonEngine.ts', 'src/main.ts']
    const maxMtime = Math.max(
      ...srcFiles.map((f) => {
        const p = path.join(WEB, f)
        return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0
      }),
      fs.existsSync(path.join(WEB, D1_TEST_REL)) ? fs.statSync(path.join(WEB, D1_TEST_REL)).mtimeMs : 0,
    )
    const ranMs = Date.parse(rec.ranAt || '')
    const stale = !Number.isFinite(ranMs) || ranMs < maxMtime
    const shaMatch = rec.testFileSha256 === testNow
    Object.assign(ev, {
      available: true,
      ranAt: rec.ranAt,
      durationMs: rec.durationMs,
      exitCode: rec.exitCode,
      tests: rec.tests,
      pass: rec.pass,
      fail: rec.fail,
      skipped: rec.skipped,
      stale,
      testShaMatch: shaMatch,
      outputSha256: rec.outputSha256,
      ok: rec.ok === true && !stale && shaMatch,
    })
    if (!ev.ok) ev.reason = stale ? 'D1 测试输出早于源码/测试的最后修改（需重跑）' : !shaMatch ? 'D1 测试文件已变更（需重跑）' : 'D1 回归测试未全部执行通过（可能 skipped）'
  } catch (err) {
    ev.reason = `读取 D1 测试输出失败：${err instanceof Error ? err.message : String(err)}`
  }
  return ev
}

// ---------------- 真实产物证据（analysis/e2e-run2） ----------------

function walkFiles(dir, acc = [], prefix = '', depth = 0) {
  if (depth > 6) return acc
  let ents
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return acc
  }
  for (const ent of ents) {
    if (ent.name === 'profile' || ent.name === 'node_modules' || ent.name === '.git') continue
    const full = path.join(dir, ent.name)
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    if (ent.isDirectory()) walkFiles(full, acc, rel, depth + 1)
    else {
      try {
        const st = fs.statSync(full)
        acc.push({ rel, full, size: st.size, mtimeMs: st.mtimeMs })
      } catch {
        /* ignore */
      }
    }
  }
  return acc
}

/** 扫描 analysis/e2e-run2 真实产物并交叉核对 D1 证据；返回信号、命中行与快照哈希/时点。 */
function scanE2eRun2() {
  const dir = path.join(REPO_ROOT, 'analysis', 'e2e-run2')
  const base = { dir: 'analysis/e2e-run2', available: false, passed: false, checks: {}, matches: {}, snapshot: null, note: '' }
  if (!fs.existsSync(dir)) {
    base.note = 'analysis/e2e-run2 不存在（t20 F 节约定新证据目录，尚未产出）'
    return base
  }
  const files = walkFiles(dir)
  const textExt = /\.(jsonl|json|txt|log|md|csv|ndjson)$/i
  const images = files.filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f.rel))
  const textFiles = files.filter((f) => f.size <= 4 * 1024 * 1024 && textExt.test(f.rel))

  const checks = {
    revisitLog: { ok: false, detail: [] }, // 服务端日志 MOVE_MAP … revisit true
    ws029_8: { ok: false, detail: [] }, // WS 0:29 帧 8 字节
    monitorClean: { ok: false, detail: [] }, // monitor summary 0 异常/错误/失败请求
    screenshots: { ok: images.length > 0, count: images.length, sample: images.slice(0, 6).map((f) => f.rel) },
  }
  const matchedFiles = new Set()
  const record = (bucket, file, line) => {
    if (bucket.detail.length < 4) bucket.detail.push({ file: file.rel, line: line.slice(0, 260) })
    matchedFiles.add(file.full)
    bucket.ok = true
  }
  for (const f of textFiles) {
    let txt
    try {
      txt = fs.readFileSync(f.full, 'utf8')
    } catch {
      continue
    }
    const lines = txt.split(/\r?\n/)
    for (const ln of lines) {
      if (!checks.revisitLog.ok && /MOVE_MAP/i.test(ln) && /revisit\s*(?:=|:)?\s*true/i.test(ln)) record(checks.revisitLog, f, ln)
      if (!checks.ws029_8.ok && /ws\.recv/i.test(ln) && /"id"\s*:\s*29\b/.test(ln) && /"bytes"\s*:\s*8\b/.test(ln)) record(checks.ws029_8, f, ln)
      if (!checks.monitorClean.ok && /"kind"\s*:\s*"monitor\.summary"/.test(ln)) {
        try {
          const o = JSON.parse(ln)
          if (o.consoleErrors === 0 && o.exceptions === 0 && (o.logErrors === 0 || o.logErrors == null) && o.failedRequests === 0 && o.httpErrors === 0) {
            record(checks.monitorClean, f, ln)
          }
        } catch {
          /* 非 JSON 行忽略 */
        }
      }
    }
  }
  // 单独 *.summary.json 文件（无 kind 字段）也认
  if (!checks.monitorClean.ok) {
    for (const f of textFiles.filter((x) => /\.summary\.json$/i.test(x.rel))) {
      try {
        const o = JSON.parse(fs.readFileSync(f.full, 'utf8'))
        if (o.consoleErrors === 0 && o.exceptions === 0 && (o.logErrors === 0 || o.logErrors == null) && o.failedRequests === 0 && o.httpErrors === 0) {
          record(checks.monitorClean, f, JSON.stringify(o).slice(0, 240))
        }
      } catch {
        /* ignore */
      }
    }
  }

  // 快照哈希/时点：全量文件清单摘要（路径+大小+mtime）+ 命中文件内容 sha256
  const listing = files
    .map((f) => `${f.rel}\t${f.size}\t${Math.round(f.mtimeMs)}`)
    .sort()
    .join('\n')
  const snapshot = {
    scannedAt: new Date().toISOString(),
    fileCount: files.length,
    imageCount: images.length,
    textCount: textFiles.length,
    totalBytes: files.reduce((n, f) => n + f.size, 0),
    latestMtime: files.length ? new Date(Math.max(...files.map((f) => f.mtimeMs))).toISOString() : null,
    listingSha256: sha(listing),
    matchedFileHashes: [...matchedFiles].slice(0, 12).map((full) => {
      const f = files.find((x) => x.full === full)
      return { rel: f?.rel || path.basename(full), sha256: sha(fs.readFileSync(full)), mtime: f ? new Date(f.mtimeMs).toISOString() : null }
    }),
  }
  const passed = checks.revisitLog.ok && checks.ws029_8.ok && checks.monitorClean.ok && checks.screenshots.ok
  base.available = true
  base.passed = passed
  base.checks = checks
  base.matches = {
    revisitLog: checks.revisitLog.detail[0] || null,
    ws029_8: checks.ws029_8.detail[0] || null,
    monitorClean: checks.monitorClean.detail[0] || null,
  }
  base.snapshot = snapshot
  if (!passed) {
    base.note = `analysis/e2e-run2 存在但不满足全部信号：revisitLog=${checks.revisitLog.ok} ws029_8=${checks.ws029_8.ok} monitorClean=${checks.monitorClean.ok} screenshots=${checks.screenshots.ok}`
  }
  return base
}

// ---------------- 文档辅助（仅参考，不参与 passed 判定） ----------------
function scanDocAux() {
  const out = { mentioned: false, path: null, line: null, excerpt: '', note: '文档措辞仅作辅助，不能单独令 verdict=passed' }
  const candidates = ['docs/integration/final-report.md', 'docs/test/browser-e2e.md', 'docs/verify/final-acceptance.md']
  const positiveRe = /D1[^\n]{0,60}(已修复|修复完成|已解决|复测通过|二次验证通过|验证通过|\bPASS\b)|(已修复|修复完成|复测通过|二次验证通过|验证通过)[^\n]{0,40}D1/
  const negativeRe = /修复前|修复后|必修|未达成|未修复|待修|未通过|阻塞|无法走完|再补|重跑|修复 D1 后|待 t20/
  for (const rel of candidates) {
    const txt = readText(path.join(REPO_ROOT, rel))
    if (!txt) continue
    const lines = txt.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (!/D1/.test(line) || !/重访|0:29|8\s*字节/.test(line)) continue
      if (!positiveRe.test(line) || negativeRe.test(line)) continue
      out.mentioned = true
      out.path = rel
      out.line = i + 1
      out.excerpt = line.trim().slice(0, 240)
      return out
    }
  }
  return out
}

export function detectD1() {
  const a12 = readText(path.join(WEB, 'src/a12Client.ts'))
  const cb = readText(path.join(WEB, 'src/protocol/callbacks.ts'))
  const eng = readText(path.join(WEB, 'src/dungeonEngine.ts'))
  const main = readText(path.join(WEB, 'src/main.ts'))
  const block29 = case29Block(a12 || '')
  const roomBlock = onDungeonRoomBlock(eng || '')

  // ---- 协议层 ----
  const protocolSignals = []
  if (/onDungeonRoomRevisit/.test(block29)) protocolSignals.push('case29 调用 onDungeonRoomRevisit')
  if (/remaining\(\)\s*<\s*4/.test(block29)) protocolSignals.push('case29 remaining()<4 重访判定')
  if (/mode\s*===?\s*0/.test(block29)) protocolSignals.push('case29 mode===0 分支')
  if (/state\s*===?\s*0/.test(block29)) protocolSignals.push('case29 state===0 分支')
  if (/revisit/i.test(block29)) protocolSignals.push('case29 revisit 关键字')
  const revisitCbDefined =
    /onDungeonRoomRevisit\??\s*[:(]/.test(cb || '') || /onDungeonRoomRevisit\??\s*[:(]/.test(a12 || '')
  const protocolOldHeadRead = /const\s+mapId\s*=\s*r\.u16\(\)/.test(block29) && !/mode\s*===?\s*0|onDungeonRoomRevisit|remaining\(\)\s*<\s*4/.test(block29)
  const protocolFixed = !protocolOldHeadRead && protocolSignals.length > 0 && revisitCbDefined

  // ---- 引擎层 ----
  const engineSignals = []
  if (/onDungeonRoomRevisit/.test(roomBlock)) engineSignals.push('onDungeonRoomRevisit 处理')
  if (/revisit/i.test(roomBlock)) engineSignals.push('onDungeonRoom 内 revisit 分支')
  if (/onDungeonRoomRevisit/.test(main || '')) engineSignals.push('main.ts 接线 onDungeonRoomRevisit')
  if (/onDungeonRoomRevisit\s*\(/.test(eng || '')) engineSignals.push('dungeonEngine 定义/调用 onDungeonRoomRevisit')
  const engineFixed = engineSignals.length > 0

  const testEvidence = readTestEvidence()
  const e2e = scanE2eRun2()
  const docAux = scanDocAux()

  let verdict = 'blocked'
  let reason = ''
  const gaps = []
  if (!protocolFixed) {
    verdict = 'blocked'
    reason = 'D1 未修：a12Client.ts case 29 仍按首访完整包读（无 mode=0 / state=0 / remaining()<4 / onDungeonRoomRevisit），8 字节重访包仍被解析为 cleared=false,mapId=0,monsters=[]；t20 修复后本条自动重判。'
    gaps.push('protocol-not-fixed')
  } else if (!engineFixed) {
    verdict = 'partial'
    reason = '协议层已识别重访，但 dungeonEngine/main 未见重访分支（onDungeonRoomRevisit 接线/保留本地状态）→ 仍可能走 loadDungeonRoomMap(0)。'
    gaps.push('engine-not-fixed')
  } else if (!testEvidence.ok) {
    verdict = 'partial'
    reason = `协议+引擎层已修（${engineSignals.join('、')}），但 D1 回归测试输出未通过/缺失/过期：${testEvidence.reason || '需运行 d1-revisit-acceptance.test.ts 且 3 项全部执行通过（skipped 必须 0）'}。`
    gaps.push('test-output-not-passed')
  } else if (!e2e.passed) {
    verdict = 'partial'
    reason = `协议+引擎层已修且 D1 回归测试通过，但真实浏览器复测产物 analysis/e2e-run2 未满足全部信号：${e2e.note || '缺少 revisit true 服务端日志 / WS 0:29 8 字节帧 / monitor 0 错误 / 截图'}。`
    gaps.push('e2e-artifacts-not-satisfied')
  } else {
    verdict = 'passed'
    reason = `D1 子项通过：协议层 ${protocolSignals.join('、')}；引擎层 ${engineSignals.join('、')}；D1 回归测试 3/3 通过（无 skip）；analysis/e2e-run2 真实产物满足（revisit 日志/WS 0:29 8B/monitor 0 错误/截图，快照见 d1-status.json）。`
  }

  return {
    checkedAt: new Date().toISOString(),
    scope: 'D1 子项（0:29 重访 8 字节）；ROOM-02 整项口径见 room02-status.mjs',
    files: {
      'src/a12Client.ts': sha16(a12 ?? ''),
      'src/protocol/callbacks.ts': sha16(cb ?? ''),
      'src/dungeonEngine.ts': sha16(eng ?? ''),
      'src/main.ts': sha16(main ?? ''),
    },
    protocol: {
      fixed: protocolFixed,
      oldHeadReadOnly: protocolOldHeadRead,
      signals: protocolSignals,
      revisitCallbackDefined: revisitCbDefined,
      case29Line: lineOf(a12, 'case 29:'),
    },
    engine: { fixed: engineFixed, signals: engineSignals },
    testEvidence,
    e2eArtifacts: e2e,
    docAux,
    regressionTest: { exists: fs.existsSync(path.join(WEB, D1_TEST_REL)), path: `web-client/${D1_TEST_REL}` },
    verdict,
    statusForMatrix: verdict,
    gaps,
    reason,
  }
}

// 直接运行：先真实执行 D1 回归测试并写 artifacts/d1-test-output.json，再做判定
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  // 仅在协议已修时测试才有意义（未修时 3 项会 skip）；仍照常运行并记录（skipped=3 → ok=false）
  const rec = runD1Regression()
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  fs.writeFileSync(D1_TEST_OUT, JSON.stringify(rec, null, 2))
  const result = detectD1()
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') {
      const out = path.resolve(args[++i])
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, JSON.stringify(result, null, 2))
    }
  }
  console.log(`D1_STATUS verdict=${result.verdict}`)
  console.log(`  protocol: fixed=${result.protocol.fixed} oldHeadReadOnly=${result.protocol.oldHeadReadOnly} signals=[${result.protocol.signals.join(', ')}] revisitCbDefined=${result.protocol.revisitCallbackDefined} case29Line=${result.protocol.case29Line ?? '—'}`)
  console.log(`  engine  : fixed=${result.engine.fixed} signals=[${result.engine.signals.join(', ')}]`)
  console.log(`  tests   : available=${result.testEvidence.available} ok=${result.testEvidence.ok} tests=${result.testEvidence.tests ?? '—'} pass=${result.testEvidence.pass ?? '—'} fail=${result.testEvidence.fail ?? '—'} skipped=${result.testEvidence.skipped ?? '—'} stale=${result.testEvidence.stale}`)
  console.log(`  e2e-run2: available=${result.e2eArtifacts.available} passed=${result.e2eArtifacts.passed}${result.e2eArtifacts.note ? ' — ' + result.e2eArtifacts.note : ''}`)
  console.log(`  docAux  : mentioned=${result.docAux.mentioned} (仅辅助)` + (result.docAux.path ? ` ${result.docAux.path}:${result.docAux.line}` : ''))
  console.log(`  reason  : ${result.reason}`)
  process.exit(0)
}