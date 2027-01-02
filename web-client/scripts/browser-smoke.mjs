// 真实浏览器启动冒烟：headless Chrome + 原生 CDP（Node 内置 WebSocket），零第三方依赖。
// 只做「页面加载 → WebGL2/字体/wasm/PVF 初始化 → 出现登录界面」的只读验证，不登录、不提交任何表单。
//
// 用法：
//   node web-client/scripts/browser-smoke.mjs
//   node web-client/scripts/browser-smoke.mjs --url http://127.0.0.1:8080/webplay/ --timeout-ms 180000
//   node web-client/scripts/browser-smoke.mjs --screenshot out.png --report report.json
// 环境变量：CHROME_PATH 可覆盖浏览器可执行文件。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CdpConnection } from './lib/cdp.mjs'

function parseArgs(argv) {
  const out = {
    url: process.env.DNF_WEBPLAY_URL || 'http://127.0.0.1:8080/webplay/',
    timeoutMs: 180000,
    pollMs: 1000,
    chrome: process.env.CHROME_PATH || '',
    profileDir: '',
    report: '',
    screenshot: '',
    headed: false,
    allowMissingBrowser: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--url') out.url = argv[++i]
    else if (a === '--timeout-ms') out.timeoutMs = Number(argv[++i])
    else if (a === '--poll-ms') out.pollMs = Number(argv[++i])
    else if (a === '--chrome') out.chrome = argv[++i]
    else if (a === '--profile-dir') out.profileDir = argv[++i]
    else if (a === '--report') out.report = argv[++i]
    else if (a === '--screenshot') out.screenshot = argv[++i]
    else if (a === '--headed') out.headed = true
    else if (a === '--allow-missing-browser') out.allowMissingBrowser = true
  }
  return out
}

function findChrome(explicit) {
  const candidates = [
    explicit,
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  return null
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function readDevToolsPort(profileDir, child, timeoutMs = 20000) {
  const portFile = path.join(profileDir, 'DevToolsActivePort')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`浏览器提前退出，exitCode=${child.exitCode}`)
    if (fs.existsSync(portFile)) {
      const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
      const port = Number(lines[0])
      if (Number.isFinite(port) && port > 0) return { port, browserPath: lines[1] || '' }
    }
    await sleep(200)
  }
  throw new Error(`等待 DevToolsActivePort 超时（${timeoutMs}ms）`)
}

async function getJson(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`GET ${url} -> ${r.status}`)
  return r.json()
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const chromePath = findChrome(args.chrome)
  if (!chromePath) {
    const msg = '未找到 Chrome/Edge 可执行文件（可用 --chrome 或 CHROME_PATH 指定）'
    if (args.allowMissingBrowser) {
      console.log(`SKIP browser-smoke：${msg}`)
      process.exit(0)
    }
    console.error(`FAIL browser-smoke：${msg}`)
    process.exit(3)
  }

  const startedAt = Date.now()
  const ownProfile = !args.profileDir
  const profileDir = args.profileDir || fs.mkdtempSync(path.join(os.tmpdir(), 'dnf-webplay-smoke-'))
  fs.mkdirSync(profileDir, { recursive: true })
  const chromeArgs = [
    ...(args.headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-features=Translate',
    '--mute-audio',
    '--window-size=1280,720',
    // headless 无 GPU 时用 SwiftShader 软件 WebGL2（Chrome 137+ 需要显式允许）
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    'about:blank',
  ]
  const child = spawn(chromePath, chromeArgs, { stdio: 'ignore', windowsHide: true })
  let conn = null
  let browserConn = null
  const report = {
    ok: false,
    browser: chromePath,
    url: args.url,
    startedAt: new Date(startedAt).toISOString(),
    timeoutMs: args.timeoutMs,
    state: null,
    booted: false,
    bootFailed: false,
    consoleErrors: [],
    consoleWarnings: [],
    exceptions: [],
    logErrors: [],
    failedRequests: [],
    httpErrors: [],
    requests: 0,
    elapsedMs: 0,
  }
  try {
    const { port } = await readDevToolsPort(profileDir, child)
    report.devtoolsPort = port
    const list = await getJson(`http://127.0.0.1:${port}/json/list`)
    const page = list.find((t) => t.type === 'page')
    if (!page || !page.webSocketDebuggerUrl) throw new Error('没有可用的 page target')
    conn = await CdpConnection.connect(page.webSocketDebuggerUrl, 10000)

    const truncate = (v) => String(v ?? '').slice(0, 500)
    conn.on('Runtime.consoleAPICalled', (p) => {
      const text = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type || '')).join(' ')
      if (p.type === 'error') report.consoleErrors.push(truncate(text))
      else if (p.type === 'warning' || p.type === 'warn') report.consoleWarnings.push(truncate(text))
    })
    conn.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {}
      report.exceptions.push(truncate(d.exception?.description || d.text || 'unknown exception'))
    })
    conn.on('Log.entryAdded', (p) => {
      const e = p.entry || {}
      if (e.level === 'error') report.logErrors.push(truncate(`${e.source || ''}: ${e.text || ''}`))
    })
    conn.on('Network.requestWillBeSent', () => {
      report.requests++
    })
    conn.on('Network.loadingFailed', (p) => {
      if (p.canceled) return
      report.failedRequests.push(truncate(`${p.type || ''} ${p.errorText || 'failed'} ${p.requestId || ''}`))
    })
    conn.on('Network.responseReceived', (p) => {
      const resp = p.response || {}
      if (typeof resp.status === 'number' && resp.status >= 400) {
        report.httpErrors.push(truncate(`HTTP ${resp.status} ${resp.url || ''}`))
      }
    })

    await conn.send('Runtime.enable')
    await conn.send('Log.enable')
    await conn.send('Page.enable')
    await conn.send('Network.enable')
    const nav = await conn.send('Page.navigate', { url: args.url })
    report.navigation = { frameId: nav.frameId || null, errorText: nav.errorText || null }

    const stateExpr = `(() => {
      const $ = (id) => document.getElementById(id);
      const loading = $('loading-overlay');
      const login = $('login-overlay');
      const canvas = $('game-canvas');
      return JSON.stringify({
        url: location.href,
        title: document.title,
        readyState: document.readyState,
        loadingHidden: loading ? loading.classList.contains('hidden') : null,
        loginVisible: login ? !login.classList.contains('hidden') : null,
        topStatus: $('top-status') ? $('top-status').textContent : null,
        loadText: $('load-text') ? $('load-text').textContent : null,
        hasDnfCore: typeof window.DnfCore === 'object' && window.DnfCore !== null,
        canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
        webgl2: (() => { try { return !!(canvas && canvas.getContext('webgl2')) } catch (e) { return false } })(),
      });
    })()`

    const pollState = async () => {
      const res = await conn.send('Runtime.evaluate', { expression: stateExpr, returnByValue: true, awaitPromise: false })
      const v = res.result?.value
      if (typeof v !== 'string') return null
      try {
        return JSON.parse(v)
      } catch {
        return null
      }
    }

    const deadline = Date.now() + args.timeoutMs
    let state = null
    while (Date.now() < deadline) {
      try {
        state = await pollState()
      } catch (err) {
        // 页面导航期间 execution context 可能切换，忽略后重试
        report.lastPollError = truncate(err instanceof Error ? err.message : String(err))
      }
      report.state = state
      if (state) {
        if (state.loadText && state.loadText.includes('初始化失败')) {
          report.bootFailed = true
          break
        }
        if (state.loginVisible === true) {
          report.booted = true
          break
        }
      }
      await sleep(args.pollMs)
    }
    report.state = state

    if (args.screenshot) {
      try {
        const shot = await conn.send('Page.captureScreenshot', { format: 'png' }, 30000)
        fs.mkdirSync(path.dirname(path.resolve(args.screenshot)), { recursive: true })
        fs.writeFileSync(args.screenshot, Buffer.from(shot.data, 'base64'))
        report.screenshot = path.resolve(args.screenshot)
      } catch (err) {
        report.screenshotError = truncate(err instanceof Error ? err.message : String(err))
      }
    }
    report.ok = report.booted && !report.bootFailed && report.exceptions.length === 0
    if (report.bootFailed) report.failureReason = `页面报告初始化失败：${state?.loadText || ''}`
    else if (!report.booted) report.failureReason = `在 ${args.timeoutMs}ms 内未进入登录界面（最后状态：${state?.loadText || state?.topStatus || '无状态'}）`
    else if (report.exceptions.length > 0) report.failureReason = `页面出现 ${report.exceptions.length} 个未捕获异常`
    report.elapsedMs = Date.now() - startedAt
  } catch (err) {
    report.failureReason = err instanceof Error ? err.message : String(err)
    report.elapsedMs = Date.now() - startedAt
  } finally {
    // 只关闭本脚本自己启动的 headless 实例与临时 profile，不触碰用户浏览器
    try {
      if (conn) conn.close()
    } catch {
      // 忽略
    }
    try {
      if (report.devtoolsPort) {
        const ver = await getJson(`http://127.0.0.1:${report.devtoolsPort}/json/version`).catch(() => null)
        if (ver?.webSocketDebuggerUrl) {
          browserConn = await CdpConnection.connect(ver.webSocketDebuggerUrl, 5000)
          await browserConn.send('Browser.close', {}, 5000).catch(() => {})
          browserConn.close()
        }
      }
    } catch {
      // 忽略关闭失败，由 kill 兜底
    }
    await sleep(300)
    if (child.exitCode === null) {
      try {
        child.kill()
      } catch {
        // 忽略
      }
    }
    if (ownProfile) {
      for (let i = 0; i < 5; i++) {
        try {
          fs.rmSync(profileDir, { recursive: true, force: true })
          break
        } catch {
          await sleep(300)
        }
      }
    }
  }

  if (args.report) {
    fs.mkdirSync(path.dirname(path.resolve(args.report)), { recursive: true })
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2))
  }
  console.log(
    JSON.stringify(
      {
        ok: report.ok,
        booted: report.booted,
        bootFailed: report.bootFailed,
        failureReason: report.failureReason || null,
        elapsedMs: report.elapsedMs,
        state: report.state,
        exceptions: report.exceptions.length,
        consoleErrors: report.consoleErrors.length,
        failedRequests: report.failedRequests.length,
        httpErrors: report.httpErrors.length,
        requests: report.requests,
        screenshot: report.screenshot || null,
      },
      null,
      2,
    ),
  )
  process.exit(report.ok ? 0 : 1)
}

main().catch((err) => {
  console.error('browser-smoke 未捕获异常:', err)
  process.exit(2)
})
