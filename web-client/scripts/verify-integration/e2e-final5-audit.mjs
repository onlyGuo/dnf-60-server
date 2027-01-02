// t72 S_C 独立复核：审计 analysis/e2e-final5/**（t71 证据，t65/t66/t67/t68 后最终 dist）。只读。
// 独立实现：不依赖 analysis/e2e-final5/tools 的解析器/汇总器；自行从 ws-full.jsonl payloadData 切帧、去模糊、核对 dist 哈希。
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(__dirname, '..', '..', '..')
const raw = path.join(repo, 'analysis', 'e2e-final5', 'raw')
const dist = path.join(repo, 'web-client', 'dist')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const readJsonl = (p) => fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
const results = []
const check = (name, ok, got, want) => { results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`) }
const out = {}

// ---------- 1. 入口 hash 与 dist ----------
const ev = readJsonl(path.join(raw, 'events.jsonl'))
const entry = ev.filter((x) => x.kind === 'entry.resource')
const relOf = (u) => { const p = new URL(u).pathname; if (p === '/webplay/' || p === '/webplay/index.html') return 'index.html'; if (p.startsWith('/webplay/')) return p.slice('/webplay/'.length); return null }
out.entry = []
for (const e of entry) {
  const rel = relOf(e.url)
  const fp = rel ? path.join(dist, rel) : null
  const dh = fp && fs.existsSync(fp) ? sha256(fs.readFileSync(fp)) : null
  const match = !!dh && e.sha256 === dh
  out.entry.push({ url: e.url, status: e.status, bytes: e.bytes, sha256: e.sha256, distSha: dh, match })
  check(`入口资源 hash=dist & HTTP 200: ${rel || e.url}`, match && e.status === 200, { status: e.status, match }, { status: 200, match: true })
}
check('入口资源数 = 5，且包含 index-BNxuSLRY.js（最终构建）', entry.length === 5 && entry.some((e) => e.url.endsWith('/assets/index-BNxuSLRY.js')), entry.length, 5)
// pvfWorker 的 HTTP 补核文件
const hc = fs.readFileSync(path.join(raw, 'assets-hash-check.txt'), 'utf8')
const pwDist = sha256(fs.readFileSync(path.join(dist, 'assets', 'pvfWorker-MReVFexR.js')))
ok: {
  const line = hc.split(/\r?\n/).find((l) => l.includes('pvfWorker-MReVFexR.js')) || ''
  check('assets-hash-check（HTTP 补核）：pvfWorker 与 dist sha 一致且文件内 dist-sha256 等于我实测', line.includes(pwDist) && /match=True/.test(line), line.slice(0, 160), 'match=True + dist sha 相同')
}

// ---------- 2. monitor ----------
const kinds = {}
for (const x of ev) kinds[x.kind] = (kinds[x.kind] || 0) + 1
const consoleErr = ev.filter((x) => x.kind === 'console' && (x.type === 'error' || x.type === 'assert')).length
const failedReq = ev.filter((x) => x.kind === 'failedRequest' || x.kind === 'requestFailed' || x.kind === 'httpError').length
const warns = ev.filter((x) => x.kind === 'console.warn')
const countWarn = (re) => warns.filter((x) => re.test(x.text || '')).length
out.monitor = { total: ev.length, kinds, firstT: ev[0]?.t, lastT: ev[ev.length - 1]?.t, consoleErrorEvents: consoleErr, failedRequestEvents: failedReq, warns: warns.length, warnA11: countWarn(/\[t66\/A-11\]/), warnA12: countWarn(/\[t65\/A-12\]/), warnT62: countWarn(/\[t62\]/) }
check('events.jsonl 以 monitor.start 开始，共 203 条（t71）', kinds['monitor.start'] === 1 && ev.length === 203, { total: ev.length, start: kinds['monitor.start'] }, { total: 203, start: 1 })
check('monitor 内无 console error/assert、无 failedRequest/httpError 事件', consoleErr === 0 && failedReq === 0, { consoleErr, failedReq }, { consoleErr: 0, failedReq: 0 })
check('console.warn 103 条；A-11=1、A-12=1、[t62]=2（与 t71 摘要一致）', warns.length === 103 && out.monitor.warnA11 === 1 && out.monitor.warnA12 === 1 && out.monitor.warnT62 === 2, { warns: warns.length, a11: out.monitor.warnA11, a12: out.monitor.warnA12, t62: out.monitor.warnT62 }, { warns: 103, a11: 1, a12: 1, t62: 2 })

// ---------- 3. WS 原始 payload 独立切帧/去模糊 ----------
const wsFull = readJsonl(path.join(raw, 'ws-full.jsonl'))
const deob = (b) => { const o = Buffer.alloc(b.length); for (let i = 0; i < b.length; i++) { const x = b[i]; o[i] = (((x >> 2) | (x << 6)) & 0xff) ^ 0xb5 } return o }
const frames = []
const gateway = []
let malformed = 0
for (const r of wsFull) {
  if (r.kind !== 'ws.sent' && r.kind !== 'ws.recv') continue
  const buf = Buffer.from(r.payloadData || '', 'base64')
  let off = 0
  while (off + 7 <= buf.length) {
    const cls = buf[off], id = buf.readUInt16LE(off + 1), total = buf.readUInt32LE(off + 3)
    if (total === 0 && cls === 0) { gateway.push({ t: r.t, kind: r.kind, id, len: buf.length - off }); break }
    if (total < 7 || off + total > buf.length) { malformed++; break }
    const wb = buf.subarray(off + 7, off + total)
    const rec = { t: r.t, kind: r.kind, cls, id, total, wireLen: wb.length }
    if (cls === 0 || r.kind === 'ws.recv') rec.plain = deob(wb)
    frames.push(rec)
    off += total
  }
}
const sentCounts = {}; const recvCounts = {}
for (const f of frames) { const m = f.kind === 'ws.sent' ? sentCounts : recvCounts; const k = `${f.cls}:${f.id}`; m[k] = (m[k] || 0) + 1 }
const recv029 = frames.filter((f) => f.kind === 'ws.recv' && f.cls === 0 && f.id === 29)
out.ws = { frames: frames.length, malformed, gateway: gateway.length, sentCounts, recvCounts, recv029: recv029.map((f) => ({ t: f.t, wireLen: f.wireLen, plainHex: f.plain?.toString('hex') })) }
check('WS 独立切帧：112?（记录值）帧；无 malformed；网关短消息单独归类（记录值）', malformed === 0, { frames: frames.length, gateway: gateway.length, malformed }, 'malformed 0')
const revisit = recv029.find((f) => f.plain && f.plain.toString('hex').startsWith('010039300000000000000000'))
check('recv 0:29 共 3 帧；重访 (1,0) = 12B wire → 有效 8B 0100393000000000（x=1,y=0,seed=12345,hell=0,mode=0）+ 4B 尾零', recv029.length === 3 && !!revisit && revisit.wireLen === 12, { count: recv029.length, revisit: revisit ? revisit.plain.toString('hex') : null }, '3 帧 + 010039300000000000000000')
if (revisit) { const b = revisit.plain; check('重访 0:29 字段：x=1 y=0 seed=12345 hell=0 mode=0，尾 4 字节全零', b[0] === 1 && b[1] === 0 && b.readUInt32LE(2) === 12345 && b[6] === 0 && b[7] === 0 && b.subarray(8).every((x) => x === 0), { x: b[0], y: b[1], seed: b.readUInt32LE(2), hell: b[6], mode: b[7] }, { x: 1, y: 0, seed: 12345, hell: 0, mode: 0 }) }
const firsts = recv029.filter((f) => f !== revisit)
check('首访 0:29 两帧 73B mode=1：mapId=4（(1,0)）与 mapId=3（(0,0)），mobCnt=4', firsts.length === 2 && firsts.every((f) => f.wireLen === 73 && f.plain[7] === 1 && f.plain[10] === 4) && firsts.some((f) => f.plain.readUInt16LE(8) === 4) && firsts.some((f) => f.plain.readUInt16LE(8) === 3), firsts.map((f) => ({ x: f.plain[0], y: f.plain[1], mode: f.plain[7], mapId: f.plain.readUInt16LE(8), mobCnt: f.plain[10] })), 'mapId 4 & 3, mode 1, mobCnt 4')
check('WS：sent 1:42×8（击杀上行）、1:40×3、1:48×2、1:47×1（消耗品）', sentCounts['1:42'] === 8 && sentCounts['1:40'] === 3 && sentCounts['1:48'] === 2 && sentCounts['1:47'] === 1, { s42: sentCounts['1:42'], s40: sentCounts['1:40'], s48: sentCounts['1:48'], s47: sentCounts['1:47'] }, { s42: 8, s40: 3, s48: 2, s47: 1 })
check('WS：recv 1:47×1（消耗品 ack 回包）、1:48×2、1:40×3；recv 0:32 = 0（未收到角色状态帧）', recvCounts['1:47'] === 1 && recvCounts['1:48'] === 2 && (recvCounts['0:32'] || 0) === 0, { r47: recvCounts['1:47'], r48: recvCounts['1:48'], r32: recvCounts['0:32'] || 0 }, { r47: 1, r48: 2, r32: 0 })
const sent147 = frames.find((f) => f.kind === 'ws.sent' && f.cls === 1 && f.id === 47)
const recv147 = frames.find((f) => f.kind === 'ws.recv' && f.cls === 1 && f.id === 47)
ok1: {
  const dt = sent147 && recv147 ? Date.parse(recv147.t) - Date.parse(sent147.t) : null
  out.consumable147 = { sent: sent147 && { t: sent147.t, wireLen: sent147.wireLen }, recv: recv147 && { t: recv147.t, wireLen: recv147.wireLen }, deltaMs: dt }
  check('1:47 往返：ws.sent 22B → ws.recv 4B，间隔 42ms（t71 证据的 ack 时序）', !!sent147 && !!recv147 && sent147.wireLen === 22 && recv147.wireLen === 4 && dt === 42, { sentLen: sent147?.wireLen, recvLen: recv147?.wireLen, deltaMs: dt }, { sentLen: 22, recvLen: 4, deltaMs: 42 })
}
out.bossEvidence = { recv035: recvCounts['0:35'] || 0, recv034: recvCounts['0:34'] || 0, recv072: recvCounts['0:72'] || 0, recv073: recvCounts['0:73'] || 0, recv074: recvCounts['0:74'] || 0, sent149: sentCounts['1:49'] || 0 }
check('Boss 结算链证据缺失（0:35/0:34/0:72/0:73/0:74/1:49 均 0）→ 未达成如实', Object.values(out.bossEvidence).every((v) => v === 0), out.bossEvidence, '0')

// ---------- 4. 服务端日志 ----------
const logLines = fs.readFileSync(path.join(raw, 'server-log-final5-round.txt'), 'utf8').split(/\r?\n/).filter(Boolean)
const moveMap = logLines.filter((l) => /MOVE_MAP/i.test(l)).map((l) => l.trim())
out.serverLog = { lines: logLines.length, moveMap, select: logLines.filter((l) => /SELECT_DUNGEON/.test(l) && /E2EProbe/.test(l)).length, boss: logLines.filter((l) => /进入副本 1 难度 0 房间数 6 Boss 1 2/.test(l)).length, bossSettle: logLines.filter((l) => /CLEAR_REWARD|0:35|结算|翻牌/.test(l)).length }
check('服务端日志：MOVE_MAP -> 0 0 mapId 3 与 -> 1 0 mapId 4 revisit true（换房 + 重访）', moveMap.some((l) => /-> 0 0 mapId 3/.test(l)) && moveMap.some((l) => /-> 1 0 mapId 4 revisit true/.test(l)), moveMap.map((l) => l.slice(0, 160)), '两条')
check('服务端日志：SELECT_DUNGEON 后进入副本 1 难度 0 房间数 6 Boss 1 2；无 CLEAR_REWARD/结算/翻牌行', out.serverLog.select >= 1 && out.serverLog.boss >= 1 && out.serverLog.bossSettle === 0, out.serverLog, 'select>=1 boss>=1 settle=0')

// ---------- 5. 截图/帧目录存在 ----------
const shots = ['step-01-login.png', 'step-07-dungeon-room1-initial.png', 'step-09-charinfo-after-hits.png', 'step-11-after-x1.png', 'step-19-room00.png', 'step-20-after-z2.png', 'step-21-revisit-room10.png', 'step-22-hp-before-consume.png', 'step-23-hp-after-consume.png', 'observe/room1-move-0000_00340ms.png', 'observe/room1-move-0013_14183ms.png', 't71-x1/0019_00761ms.jpg', 't71-z2/0016_00710ms.jpg', 't71-z2/0020_00839ms.jpg', 't71-hurt-idle/0011_00455ms.jpg', 't71-hurt-idle/0013_00521ms.jpg', 't71-hurt-idle/0016_00629ms.jpg', 't71-consume/0010_00448ms.jpg', 't71-consume/0012_00506ms.jpg', 't71-consume/0013_00540ms.jpg', 't71-consume/0014_00575ms.jpg', 't71-consume/zoom-slot1-0010_00448ms.png', 't71-consume/zoom-slot1-0014_00575ms.png']
out.shots = shots.map((s) => ({ rel: s, exists: fs.existsSync(path.join(raw, s)) }))
check('t71 关键截图/帧文件存在（23 个：登录/进本/受击/消耗品/X/Z/重访/观察）', out.shots.every((s) => s.exists), out.shots.filter((s) => !s.exists).map((s) => s.rel), '[]')
const dirs = ['observe', 't71-consume', 't71-hurt-idle', 't71-x1', 't71-z1', 't71-z2']
out.dirs = dirs.map((d) => ({ dir: d, files: fs.existsSync(path.join(raw, d)) ? fs.readdirSync(path.join(raw, d)).filter((f) => f.endsWith('.jpg') || f.endsWith('.png')).length : 0 }))
check('帧序列目录存在且非空（observe/t71-consume/t71-hurt-idle/t71-x1/z1/z2）', out.dirs.every((d) => d.files > 0), out.dirs, '非空')

// ---------- 6. dist 对照（与 S_C 快照一致） ----------
const distFiles = ['index.html', 'assets/index-BNxuSLRY.js', 'assets/index-CoKsg9pB.css', 'assets/pvfWorker-MReVFexR.js', 'wasm/core.wasm', 'wasm/wasm_exec.js'].map((r) => { const p = path.join(dist, r); return { rel: r, bytes: fs.existsSync(p) ? fs.statSync(p).size : 0, sha256: fs.existsSync(p) ? sha256(fs.readFileSync(p)) : null } })
out.distFiles = distFiles
check('dist 6 文件 hash 与 t71 入口清单一致（index.html 4f6acb7c、index-BNxuSLRY.js aac6e3a5、core.wasm 59b75e72）', distFiles[0].sha256 === '4f6acb7c3705780f81c56ad5bab988296bace1f794b83a8c310223403101737f' && distFiles[1].sha256 === 'aac6e3a578518c718112de82b4fd83a3eccbfc93b768551e86ec1b07cbaf48a5' && distFiles[4].sha256 === '59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b', true, true)

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results, out }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)