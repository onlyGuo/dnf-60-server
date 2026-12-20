// 冒烟测试（开发用，可选）：用内置的模拟接口启动 dist，再用无头 Edge/Chrome 打开各页面，
// 检查页面能否渲染、是否有运行时错误。不需要后端，不访问外网。
//   npm run build && node scripts/smoke.mjs [浏览器路径]
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const browser = process.argv[2] || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p))
if (!browser) { console.error('找不到 Edge/Chrome'); process.exit(2) }

const now = Date.now()
const typings = (() => {
  const p = path.join(root, '..', 'src', 'main', 'resources', 'scripts', '_typings', 'dnf-api.d.ts')
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') + "\ntype DnfLibraryName = 'gm';\n" : 'declare const log: any;'
})()
const script = (id, o) => ({ id, kind: 'PROTOCOL', scope: 'CHANNEL', cls: 1, packetId: 15, name: 'CS_TEST', title: '测试协议', description: '', category: '角色', enabled: true, version: 3, updatedBy: 'admin', updatedAt: now - 60000, size: 120, builtin: true, modified: false, calls: 12, errors: 0, avgMicros: 230, ...o })
const scripts = [
  script(1, {}),
  script(2, { packetId: 16, name: 'CS_SELECT', title: '选择角色', errors: 2, lastError: 'TypeError: x is undefined @ channel/1_16_CS_SELECT.js:3', lastErrorAt: now, modified: true }),
  script(3, { scope: 'BRIDGE', packetId: 1, name: 'BR_LOGIN', title: '网关登录', category: '登录' }),
  script(4, { kind: 'LIBRARY', scope: '', cls: 0, packetId: 0, name: 'gm', title: 'GM 工具库', category: '' }),
  script(5, { kind: 'EVENT', scope: '', cls: 0, packetId: 0, name: 'server.start', title: '服务端启动', category: '系统' }),
]
const character = {
  character: { id: 10001, accountId: 1, name: '测试角色', job: 0, growType: 1, awakening: 0, level: 45, exp: 123456, gold: 9876543, sp: 10, tp: 2, village: 3, area: 1, posX: 200, posY: 200, fatigueUsed: 20, fatigueMax: 156, fatigueBuff: 0, stamina: 100, winPoint: 1200, pvpGrade: 3, pvpPoint: 50, bonusStr: 0, bonusVit: 0, bonusInt: 0, bonusSpr: 0, tutorialDone: 1, expertJob: 0, expertLevel: 0, expertExp: 0, skillTree: 0, displayOrder: 0, slot: 0, playSeconds: 36000, createdAt: '2026-12-01T10:00:00', lastLoginAt: '2026-12-19T10:00:00', deleted: 0 },
  items: [{ characterId: 10001, space: 0, slot: 1, itemId: 1001, count: 1, upgrade: 7, grade: 4, durability: 30 }, { characterId: 10001, space: 0, slot: 12, itemId: 2001, count: 20, upgrade: 0, grade: 0 }],
  skills: [{ characterId: 10001, tree: 0, skillId: 5, level: 3, slot: 1 }],
  quests: [{ characterId: 10001, questId: 100, state: 1, progress: 2, slot: 0 }, { characterId: 10001, questId: 101, state: 2, progress: 0, slot: -1 }],
  dungeons: [{ characterId: 10001, dungeonId: 1, maxDifficulty: 2, clearCount: 5, bestRank: 3, bestTimeMs: 65000 }],
  flags: { tutorial: [1, 2, 3] },
  kv: { quest_extra: '{"a":1}' },
  online: true, sessionId: 7,
  account: { id: 1, username: 'player1', role: 0, cera: 100, cera_point: 5 },
  mails: [{ id: 1, sender_name: 'GM', title: '欢迎', body: '你好', gold: 1000, item_id: 1001, item_count: 1, item_upgrade: 0, is_read: 0, claimed: 0, created_at: '2026-12-19T09:00:00' }],
}
const item = (id, o) => ({ id, name: '物品' + id, category: 'equipment', equipType: '武器', minLevel: 40, rarity: id % 5, wearSlot: 'weapon', durability: 30, stackLimit: 1, iconImg: 'x.img', iconFrame: 0, ...o })

function api(url, method, body) {
  const u = new URL(url, 'http://x')
  const p = u.pathname
  const R = (o) => ({ status: 200, body: o })
  if (p === '/api/portal/status') return R({ online: 3, channels: [{ id: 11, name: '格兰之森 A', users: 2, maxUsers: 100 }, { id: 21, name: '天空之城 A', users: 90, maxUsers: 100 }], serverTime: now, accounts: 10, characters: 20, manifestVersion: 'v20261219-abc', totalFiles: 1200, totalSize: 3.2e9, patchAvailable: false, allowRegister: true })
  if (p === '/api/portal/news') return R([{ id: 1, title: '欢迎来到 DNF 60 怀旧服', content: '内容\n第二行', category: '公告', pinned: 1, author: 'system', created_at: '2026-12-19T08:00:00' }])
  if (p === '/api/portal/rank') return R([{ name: 'A', job: 0, grow_type: 1, level: 60, win_point: 100, play_seconds: 3600 }, { name: 'B', job: 3, grow_type: 0, level: 55, win_point: 10, play_seconds: 360 }, { name: 'C', job: 5, grow_type: 2, level: 50, win_point: 1, play_seconds: 36 }])
  if (p === '/api/patch/info') return R({ installerAvailable: false, files: [{ path: 'DNF.exe', size: 1234567 }, { path: 'd3d8.dll', size: 12345 }], size: 1246912, serverUrl: 'http://127.0.0.1:8080' })
  if (p === '/api/auth/me') return R({ id: 1, username: 'admin', role: 2, status: 0, cera: 100, cera_point: 5, created_at: '2026-12-01T00:00:00', last_login_at: '2026-12-19T00:00:00', characters: [{ id: 10001, name: '测试角色', job: 0, grow_type: 1, level: 45, gold: 1000000, village: 3, last_login_at: '2026-12-19T00:00:00' }] })
  if (p === '/api/admin/dashboard') return R({ uptimeMs: 3600000, javaVersion: '21', memory: { used: 2e8, total: 5e8, max: 1e9 }, sessions: 4, online: 3, accounts: 10, characters: 20, listeners: [{ scope: 'BRIDGE', port: 7001, up: true, error: null }, { scope: 'CHANNEL', port: 7101, up: false, error: 'Address in use' }], lanes: { 'lane-0': { sessions: 1, contextReady: true, compiled: 10, generation: 2 }, 'lane-1': { sessions: 0, contextReady: false, compiled: 0, generation: 0 } }, scripts: { total: 5, generation: 2, errors: 2, calls: 100 }, pvf: { loaded: true, path: 'D:/x/Script.pvf', entries: 100000, catalogs: ['items', 'quests'], cache: 20 }, files: { version: 'v1', count: 1200, size: 3e9, scanning: false }, config: { publicHost: '127.0.0.1', bridgePorts: [7000, 7001], channels: [{ id: 11, port: 7101, name: '格兰之森 A' }], udpPort: 5063, aesKey: '0214799992158780', notifyPadding: 4 } })
  if (p === '/api/admin/sessions') return R([{ id: 7, scope: 'CHANNEL', port: 7101, channelId: 11, remoteIp: '127.0.0.1', connectedAt: now - 600000, lastActiveAt: now - 5000, rx: 100, tx: 120, lane: 0, timers: 1, accountId: 1, username: 'player1', characterId: 10001, characterName: '测试角色', level: 45, job: 0 }, { id: 8, scope: 'BRIDGE', port: 7001, channelId: null, remoteIp: '127.0.0.2', connectedAt: now - 1000, lastActiveAt: now, rx: 1, tx: 1, lane: 1, timers: 0 }])
  if (p === '/api/admin/accounts') return R({ total: 1, items: [{ id: 1, username: 'player1', role: 0, status: 0, ban_reason: null, cera: 100, cera_point: 5, max_slots: 8, email: null, created_at: '2026-12-01T00:00:00', last_login_at: '2026-12-19T00:00:00', last_login_ip: '127.0.0.1', character_count: 1, online: true }] })
  if (p === '/api/admin/characters') return R({ total: 1, items: [{ id: 10001, account_id: 1, username: 'player1', name: '测试角色', job: 0, grow_type: 1, level: 45, exp: 1, gold: 100000, sp: 0, village: 3, area: 1, fatigue_used: 10, fatigue_max: 156, created_at: '2026-12-01T00:00:00', last_login_at: '2026-12-19T00:00:00', play_seconds: 3600, online: true }] })
  if (/^\/api\/admin\/characters\/\d+$/.test(p)) return R(character)
  if (p === '/api/admin/pvf/items') return R({ total: 2, items: [item(1001), item(2001, { name: '药水', category: 'stackable', equipType: null, wearSlot: null, stackLimit: 99, rarity: 0 })] })
  if (/^\/api\/admin\/pvf\/items\/\d+$/.test(p)) return R(item(Number(p.split('/').pop()), { path: 'equipment/x.equ' }))
  if (p === '/api/admin/pvf/item-categories') return R([{ key: 'equipment', name: '装备', count: 100 }, { key: 'stackable', name: '消耗品', count: 50 }])
  if (p === '/api/admin/pvf/icon') return { status: 404, body: { error: 'no' } }
  if (p === '/api/admin/pvf/quests') return R({ total: 1, items: [{ id: 100, name: '新手任务' }] })
  if (p === '/api/admin/pvf/dungeons') return { status: 404, body: '' }
  if (p === '/api/admin/pvf/list') return R({ dir: u.searchParams.get('dir') || '', dirs: ['equipment', 'character'], files: [{ name: 'a.lst', path: (u.searchParams.get('dir') || '') + 'a.lst', size: 100 }] })
  if (p === '/api/admin/pvf/file') return R({ path: u.searchParams.get('path'), content: '[name]\n<3::name_100>`测试`\n' })
  if (p === '/api/admin/scripts') return R(scripts)
  if (p === '/api/admin/scripts/typings') return { status: 200, body: typings, type: 'text/plain; charset=utf-8' }
  if (p === '/api/admin/scripts/validate') return R([{ line: 2, column: 1, endLine: 2, endColumn: 5, message: '语法错误示例' }])
  if (/^\/api\/admin\/scripts\/\d+$/.test(p)) return R({ ...scripts.find((s) => s.id === Number(p.split('/').pop())), content: 'function handle(s, pkt) {\n  log.info(s.id)\n}\n' })
  if (/^\/api\/admin\/scripts\/\d+\/revisions$/.test(p)) return R([{ id: 9, version: 3, note: '修改', updated_by: 'admin', created_at: '2026-12-19T00:00:00', size: 40 }])
  if (p === '/api/admin/db/tables') return R([{ name: 'accounts', approxRows: 10, bytes: 16384, comment: '游戏账号' }, { name: 'characters', approxRows: 20, bytes: 32768, comment: '游戏角色' }])
  if (/\/rows$/.test(p)) return R({ total: 1, columns: [{ name: 'id', type: 'bigint', nullable: 'NO', key: 'PRI', extra: 'auto_increment' }, { name: 'username', type: 'varchar(32)', nullable: 'NO', key: 'UNI' }, { name: 'ban_reason', type: 'varchar(255)', nullable: 'YES' }, { name: 'extra', type: 'varbinary(255)', nullable: 'YES' }], primaryKey: ['id'], rows: [{ id: 1, username: 'player1', ban_reason: null, extra: '0x0102ff' }] })
  if (p === '/api/admin/files/status') return R({ root: 'D:/game', scanning: true, done: 50, total: 100, version: 'v1', lastScanAt: now - 100000, fileCount: 1200, totalSize: 3e9, patchFiles: 2 })
  if (p === '/api/admin/files') return R({ dir: '', entries: [{ name: 'ImagePacks2', path: 'ImagePacks2', dir: true, children: 3 }, { name: 'DNF.cfg', path: 'DNF.cfg', dir: false, size: 120, mtime: now, sha256: 'ab'.repeat(32), category: 'resource', required: false, tracked: true }] })
  if (p === '/api/admin/logs') return R([{ seq: 1, time: now, level: 'INFO', category: 'packet', session: 'ch11#7', message: '← cls=1 id=15 len=8 01 02 03 04 05 06 07 08 41 42 43 44 45 46 47 48' }, { seq: 2, time: now, level: 'ERROR', category: 'script', session: null, message: 'TypeError @ channel/1_16_CS_SELECT.js:3' }])
  if (p === '/api/admin/news') return R([{ id: 1, title: '公告', content: '内容', category: '公告', pinned: 1, published: 1, author: 'admin', created_at: '2026-12-19T00:00:00' }])
  if (p === '/api/admin/audit') return R({ total: 1, items: [{ id: 1, operator: 'admin', action: '删除脚本', target: 'x', detail: 'd', ip: '127.0.0.1', created_at: '2026-12-19T00:00:00' }] })
  return { status: 404, body: { error: '模拟接口未实现: ' + p } }
}

const INJECT = `<script>
window.__smokeErrors = [];
const _ce = console.error; console.error = function(...a){ window.__smokeErrors.push(a.map(x => x && x.stack ? x.stack : String(x)).join(' ')); _ce.apply(console, a) };
const _cw = console.warn; console.warn = function(...a){ window.__smokeErrors.push('[warn] ' + a.map(String).join(' ')); _cw.apply(console, a) };
window.addEventListener('error', e => window.__smokeErrors.push('onerror: ' + e.message + ' ' + (e.filename||'') + ':' + (e.lineno||'')));
window.addEventListener('unhandledrejection', e => window.__smokeErrors.push('rejection: ' + (e.reason && e.reason.stack || e.reason)));
setInterval(() => { let el = document.getElementById('__smoke'); if (!el) { el = document.createElement('pre'); el.id='__smoke'; document.documentElement.appendChild(el) } el.textContent = JSON.stringify(window.__smokeErrors) }, 200);
if (location.search.includes('__auth')) localStorage.setItem('dnf.auth', JSON.stringify({ token: 't', id: 1, username: 'admin', role: 2, expiresAt: Date.now() + 3600e3 }));
</script>`

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/admin/logs/stream')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('event: log\ndata: ' + JSON.stringify({ seq: 3, time: now, level: 'WARN', category: 'system', session: null, message: 'SSE 测试' }) + '\n\n')
    return
  }
  if (req.url.startsWith('/api/')) {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const r = api(req.url, req.method, body)
      res.writeHead(r.status, { 'Content-Type': r.type || 'application/json; charset=utf-8' })
      res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body))
    })
    return
  }
  const u = new URL(req.url, 'http://x')
  let f = path.join(dist, decodeURIComponent(u.pathname))
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  const ext = path.extname(f)
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' }[ext] || 'application/octet-stream'
  let data = fs.readFileSync(f)
  const extra = process.env.SMOKE_JS ? '<script>' + fs.readFileSync(process.env.SMOKE_JS, 'utf8') + '</script>' : ''
  if (ext === '.html') data = Buffer.from(data.toString().replace('<head>', '<head>' + INJECT + extra))
  res.writeHead(200, { 'Content-Type': type })
  res.end(data)
})

const PAGES = (process.env.SMOKE_PAGES || '/,/download,/rank,/login,/register,/me?__auth,/admin/login,/admin?__auth,/admin/sessions?__auth,/admin/accounts?__auth,/admin/characters?__auth,/admin/characters/10001?__auth,/admin/characters/10001?__auth&tab=items,/admin/characters/10001?__auth&tab=quests,/admin/db?__auth&table=accounts&tab=data,/admin/db?__auth&tab=sql,/admin/db?__auth&table=accounts&tab=structure,/admin/files?__auth,/admin/scripts?__auth,/admin/scripts?__auth&id=2,/admin/scripts?__auth&tab=console,/admin/logs?__auth,/admin/news?__auth,/admin/audit?__auth,/admin/pvf?__auth,/admin/pvf?__auth&tab=items,/nope').split(',')

server.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + server.address().port
  if (process.env.SMOKE_SHOT) {
    // 截图模式：SMOKE_SHOT=输出目录
    fs.mkdirSync(process.env.SMOKE_SHOT, { recursive: true })
    for (const [i, pg] of PAGES.entries()) {
      const file = path.join(process.env.SMOKE_SHOT, String(i).padStart(2, '0') + '-' + pg.replace(/[^a-z0-9]+/gi, '_').slice(0, 60) + '.png')
      await new Promise((resolve) => execFile(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=' + path.join(root, 'node_modules', '.smoke-profile'),
        '--virtual-time-budget=8000', '--window-size=' + (process.env.SMOKE_SIZE || '1440,900'), '--screenshot=' + file, base + pg], { timeout: 60000 }, () => resolve()))
      console.log('截图 ' + file)
    }
    server.close()
    return
  }
  let failed = 0
  for (const pg of PAGES) {
    const html = await new Promise((resolve) => {
      execFile(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(root, 'node_modules', '.smoke-profile'),
        process.env.SMOKE_REALTIME ? '--timeout=' + process.env.SMOKE_REALTIME : '--virtual-time-budget=' + (process.env.SMOKE_BUDGET || 6000), '--window-size=1400,900', '--dump-dom', base + pg], { timeout: 60000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => resolve(stdout || ''))
    })
    const m = html.match(/<pre id="__smoke">([\s\S]*?)<\/pre>/)
    let errors = []
    try { errors = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) : ['未取得错误收集结果'] } catch (e) { errors = ['解析失败 ' + e.message] }
    errors = errors.filter((e) => !/Failed to load resource|模拟接口未实现|\[warn\] \[Vue warn\]: Extraneous non-emits/.test(e))
    const app = html.match(/<div id="app"[^>]*>([\s\S]*)<\/div>/)
    const text = (app ? app[1] : '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const ok = text.length > 20 && !errors.length
    if (!ok) failed++
    console.log((ok ? '✔ ' : '✘ ') + pg + '  文本 ' + text.length + ' 字：' + text.slice(0, 120))
    for (const e of errors.slice(0, 8)) console.log('    ' + e.slice(0, 600))
  }
  server.close()
  console.log(failed ? `\n${failed} 个页面有问题` : '\n全部通过')
  process.exit(failed ? 1 : 0)
})
