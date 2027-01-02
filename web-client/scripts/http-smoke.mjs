// 服务端 HTTP 冒烟：验证 /webplay/ 页面、静态资源、清单与 Range 协议是否可用。
// 只读探测，不修改服务端状态、不登录、不打印任何凭据。
// 用法：node web-client/scripts/http-smoke.mjs [--base http://127.0.0.1:8080] [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const WEB_CLIENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const out = { base: process.env.DNF_BASE_URL || 'http://127.0.0.1:8080', json: '', timeoutMs: 30000 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--base') out.base = argv[++i]
    else if (a === '--json') out.json = argv[++i]
    else if (a === '--timeout-ms') out.timeoutMs = Number(argv[++i])
  }
  out.base = out.base.replace(/\/+$/, '')
  return out
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

async function fetchWithTimeout(url, init = {}, timeoutMs = 30000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const resp = await fetch(url, { ...init, signal: ctrl.signal, redirect: 'manual' })
    return resp
  } finally {
    clearTimeout(timer)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const checks = []
  const facts = {}
  const add = (name, ok, detail) => {
    checks.push({ name, ok: !!ok, detail })
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  }

  // 1) /webplay/ 页面
  let indexText = ''
  try {
    const r = await fetchWithTimeout(`${args.base}/webplay/`, {}, args.timeoutMs)
    const buf = Buffer.from(await r.arrayBuffer())
    indexText = buf.toString('utf8')
    const ct = r.headers.get('content-type') || ''
    add('GET /webplay/ 返回 200 且为 HTML', r.status === 200 && ct.includes('text/html'), `status=${r.status} bytes=${buf.length} type=${ct}`)
  } catch (err) {
    add('GET /webplay/ 可达', false, err instanceof Error ? err.message : String(err))
  }

  // 2) 页面引用的入口脚本/样式
  const refs = [
    ...indexText.matchAll(/src="\.\/(assets\/[^"]+\.js)"/g),
    ...indexText.matchAll(/href="\.\/(assets\/[^"]+\.css)"/g),
  ].map((m) => m[1])
  if (refs.length === 0) {
    add('index.html 含构建后的入口资源引用', false, '未解析到 assets/*.js|css 引用')
  } else {
    for (const rel of [...new Set(refs)]) {
      try {
        const r = await fetchWithTimeout(`${args.base}/webplay/${rel}`, {}, args.timeoutMs)
        const buf = Buffer.from(await r.arrayBuffer())
        add(`GET /webplay/${rel} 返回 200`, r.status === 200 && buf.length > 0, `status=${r.status} bytes=${buf.length}`)
      } catch (err) {
        add(`GET /webplay/${rel} 可达`, false, err instanceof Error ? err.message : String(err))
      }
    }
  }

  // 3) 页面必备 DOM 标记（确认拿到的是 web-client 页面而不是 SPA 壳）
  add(
    'index.html 含 web-client 特征标记',
    /id="game-canvas"/.test(indexText) && /id="loading-overlay"/.test(indexText) && /id="login-overlay"/.test(indexText),
    '',
  )

  // 4) wasm 资源与 public/wasm 一致性（dist 与源码是否同步）
  for (const rel of ['wasm/core.wasm', 'wasm/wasm_exec.js']) {
    const localPath = path.join(WEB_CLIENT_DIR, 'public', rel)
    try {
      const r = await fetchWithTimeout(`${args.base}/webplay/${rel}`, {}, args.timeoutMs)
      const buf = Buffer.from(await r.arrayBuffer())
      let same = 'local-missing'
      if (fs.existsSync(localPath)) {
        const local = fs.readFileSync(localPath)
        same = sha256(local) === sha256(buf)
      }
      add(
        `GET /webplay/${rel} 返回 200 且与 public 一致`,
        r.status === 200 && buf.length > 0 && same === true,
        `status=${r.status} bytes=${buf.length} sha256=${sha256(buf).slice(0, 16)} sameAsPublic=${same}`,
      )
    } catch (err) {
      add(`GET /webplay/${rel} 可达`, false, err instanceof Error ? err.message : String(err))
    }
  }

  // 5) 启动物理接口
  for (const ep of ['/api/portal/status', '/api/launcher/config', '/api/patch/info']) {
    try {
      const r = await fetchWithTimeout(`${args.base}${ep}`, {}, args.timeoutMs)
      const txt = await r.text()
      let json = null
      try {
        json = JSON.parse(txt)
      } catch {
        // 非 JSON 由断言处理
      }
      const ok = r.status === 200 && json !== null
      add(`GET ${ep} 返回 200 JSON`, ok, `status=${r.status} bytes=${txt.length}`)
      if (json) facts[ep] = json
    } catch (err) {
      add(`GET ${ep} 可达`, false, err instanceof Error ? err.message : String(err))
    }
  }

  // 6) 更新清单与 PVF 条目
  let pvfSize = null
  try {
    const r = await fetchWithTimeout(`${args.base}/api/update/manifest`, {}, 60000)
    const json = await r.json()
    const files = Array.isArray(json.files) ? json.files : []
    const pvf = files.find((f) => String(f.path).toLowerCase() === 'script.pvf')
    pvfSize = pvf ? pvf.size : null
    add(
      'GET /api/update/manifest 含 Script.pvf 与版本号',
      r.status === 200 && files.length > 0 && !!json.version && !!pvf,
      `version=${json.version} files=${files.length} pvfSize=${pvfSize}`,
    )
    facts.manifestVersion = json.version
    facts.manifestFileCount = files.length
    facts.pvfSize = pvfSize
  } catch (err) {
    add('GET /api/update/manifest 可达', false, err instanceof Error ? err.message : String(err))
  }

  // 7) Range（206）支持：web-client 的 PVF/NPK 按需拉取完全依赖它
  if (pvfSize) {
    try {
      const r = await fetchWithTimeout(
        `${args.base}/api/update/file?path=Script.pvf`,
        { headers: { Range: 'bytes=0-127' } },
        60000,
      )
      const buf = Buffer.from(await r.arrayBuffer())
      const cr = r.headers.get('content-range') || ''
      const ar = r.headers.get('accept-ranges') || ''
      const ok = r.status === 206 && buf.length === 128 && cr === `bytes 0-127/${pvfSize}`
      add('Script.pvf Range 返回 206 与完整 Content-Range', ok, `status=${r.status} bytes=${buf.length} content-range="${cr}" accept-ranges="${ar}"`)
    } catch (err) {
      add('Script.pvf Range 可达', false, err instanceof Error ? err.message : String(err))
    }
  } else {
    add('Script.pvf Range 检查（缺少清单中的 pvfSize，跳过）', false, 'manifest 未给出 Script.pvf 大小')
  }
  try {
    const r = await fetchWithTimeout(`${args.base}/api/update/file?path=audio.xml`, { headers: { Range: 'bytes=0-255' } }, 60000)
    const buf = Buffer.from(await r.arrayBuffer())
    add('audio.xml Range 返回 206/200 且非空', (r.status === 206 || r.status === 200) && buf.length > 0, `status=${r.status} bytes=${buf.length}`)
  } catch (err) {
    add('audio.xml Range 可达', false, err instanceof Error ? err.message : String(err))
  }

  // 8) /webplay 无斜杠重定向
  try {
    const r = await fetchWithTimeout(`${args.base}/webplay`, {}, args.timeoutMs)
    const loc = r.headers.get('location') || ''
    add('GET /webplay 重定向到 /webplay/', (r.status === 302 || r.status === 301) && loc.endsWith('/webplay/'), `status=${r.status} location=${loc}`)
  } catch (err) {
    add('GET /webplay 可达', false, err instanceof Error ? err.message : String(err))
  }

  const failed = checks.filter((c) => !c.ok)
  const result = {
    ok: failed.length === 0,
    base: args.base,
    checkedAt: new Date().toISOString(),
    passed: checks.length - failed.length,
    failed: failed.length,
    checks,
    facts,
  }
  if (args.json) {
    fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true })
    fs.writeFileSync(args.json, JSON.stringify(result, null, 2))
    console.log(`报告已写入 ${args.json}`)
  }
  console.log(`HTTP_SMOKE ${result.ok ? 'PASSED' : 'FAILED'}: ${result.passed}/${checks.length}`)
  process.exit(result.ok ? 0 : 1)
}

main().catch((err) => {
  console.error('http-smoke 未捕获异常:', err)
  process.exit(2)
})
