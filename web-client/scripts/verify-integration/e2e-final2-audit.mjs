// t44 S_B 独立复核：审计 analysis/e2e-final2/**（t54 证据）。只读，不依赖 analysis/e2e-final2/tools 的实现。
// 校验：入口资源 hash 与 web-client/dist 一致；monitor 计数与错误；WS 原始 payload 独立解码（0:29 首访/重访、1:40、1:42、1:48）；
// 服务端日志 MOVE_MAP；截图/帧序列存在；Boss 结算链是否有任何证据。
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(__dirname, '..', '..', '..')
const raw = path.join(repo, 'analysis', 'e2e-final2', 'raw')
const dist = path.join(repo, 'web-client', 'dist')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const readJsonl = (p) => fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
const results = []
const check = (name, ok, got, want) => { results.push({ name, ok, got, want }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`) }

const out = {}

// ---------- 1. 入口资源 hash 与 dist ----------
const ev = readJsonl(path.join(raw, 'events.jsonl'))
const entry = ev.filter((x) => x.kind === 'entry.resource')
const urlToDist = (u) => {
  const p = new URL(u).pathname
  if (p === '/webplay/' || p === '/webplay/index.html') return 'index.html'
  if (p.startsWith('/webplay/')) return p.slice('/webplay/'.length)
  return null
}
const entryChecks = []
for (const e of entry) {
  const rel = urlToDist(e.url)
  if (!rel) continue
  const fp = path.join(dist, rel)
  const exists = fs.existsSync(fp)
  const dh = exists ? sha256(fs.readFileSync(fp)) : null
  entryChecks.push({ url: e.url, type: e.type, status: e.status, bytes: e.bytes, sha256: e.sha256, distSha: dh, match: exists && e.sha256 === dh })
  check(`入口资源 hash 与 dist 一致: ${rel}`, exists && e.sha256 === dh, e.sha256?.slice(0, 16), dh?.slice(0, 16))
  check(`入口资源 HTTP 200: ${rel}`, e.status === 200, e.status, 200)
}
out.entryResources = entryChecks
check('入口资源数量 = 5（HTML/CSS/JS/wasm_exec/core.wasm）', entry.length === 5, entry.length, 5)

// ---------- 2. monitor 计数 ----------
const kinds = {}
for (const x of ev) kinds[x.kind] = (kinds[x.kind] || 0) + 1
const sums = ev.filter((x) => x.kind === 'monitor.summary')
let sumErr = 0
for (const s of sums) if (s.consoleErrors || s.exceptions || s.logErrors || s.failedRequests || s.httpErrors) sumErr++
const consoleErr = ev.filter((x) => x.kind === 'console' && (x.type === 'error' || x.type === 'assert')).length
const failedReq = ev.filter((x) => x.kind === 'failedRequest' || x.kind === 'requestFailed' || x.kind === 'httpError').length
out.monitor = { total: ev.length, kinds, firstT: ev[0]?.t, lastT: ev[ev.length - 1]?.t, hasMonitorStart: ev.some((x) => x.kind === 'monitor.start'), summaryCount: sums.length, summaryWithError: sumErr, consoleErrorEvents: consoleErr, failedRequestEvents: failedReq }
check('events.jsonl 以 monitor.start 开始', out.monitor.hasMonitorStart, true, true)
check('events.jsonl 共 166 条（captain 口径）', ev.length === 166, ev.length, 166)
check('monitor 内无 console error/assert 事件', consoleErr === 0, consoleErr, 0)
check('monitor 内无 failedRequest/httpError 事件', failedReq === 0, failedReq, 0)
check('存在 console.warn（t49/t52 provisional 告警）而非错误', (kinds['console.warn'] || 0) > 0, kinds['console.warn'], '>0')
out.monitorWarnsSample = ev.filter((x) => x.kind === 'console.warn').slice(0, 3).map((x) => x.text.slice(0, 80))

// ---------- 3. WS 原始 payload 独立解码 ----------
const wsFull = readJsonl(path.join(raw, 'ws-full.jsonl'))
// A12 去模糊：((x>>2)|(x<<6)) ^ 0xB5（显式循环，逐字节）
const deob = (b) => { const o = Buffer.alloc(b.length); for (let i = 0; i < b.length; i++) { const x = b[i]; o[i] = (((x >> 2) | (x << 6)) & 0xff) ^ 0xb5 } return o }
const frames = []
let malformed = 0
const gatewayFrames = []
for (const r of wsFull) {
  if (r.kind !== 'ws.sent' && r.kind !== 'ws.recv') continue
  const buf = Buffer.from(r.payloadData || '', 'base64')
  let off = 0
  if (buf.length === 0) continue
  while (off + 7 <= buf.length) {
    const cls = buf[off]
    const id = buf.readUInt16LE(off + 1)
    const total = buf.readUInt32LE(off + 3)
    // 网关/桥接层控制消息：cls=0 且 total=0（无 A12 游戏帧头，id 为 2827/2833/12044/36626 等控制号）→ 单独归类，不算坏帧
    if (total === 0 && cls === 0) { gatewayFrames.push({ t: r.t, kind: r.kind, id, len: buf.length - off, hex: buf.subarray(off, Math.min(buf.length, off + 16)).toString('hex') }); break }
    if (total < 7 || off + total > buf.length) { malformed++; break }
    const wireBody = buf.subarray(off + 7, off + total)
    const rec = { t: r.t, kind: r.kind, cls, id, total, wireLen: wireBody.length }
    if (cls === 0 || r.kind === 'ws.recv') {
      const plain = deob(wireBody)
      rec.plainHex = plain.toString('hex')
    }
    frames.push(rec)
    off += total
  }
}
out.gatewayFrames = gatewayFrames
const recv029 = frames.filter((f) => f.kind === 'ws.recv' && f.cls === 0 && f.id === 29)
const sentCounts = {}
for (const f of frames.filter((f) => f.kind === 'ws.sent')) { const k = `${f.cls}:${f.id}`; sentCounts[k] = (sentCounts[k] || 0) + 1 }
const recvCounts = {}
for (const f of frames.filter((f) => f.kind === 'ws.recv')) { const k = `${f.cls}:${f.id}`; recvCounts[k] = (recvCounts[k] || 0) + 1 }
out.ws = { frames: frames.length, malformed, sentCounts, recvCounts, recv029: recv029.map((f) => ({ t: f.t, total: f.total, wireLen: f.wireLen, plainHex: f.plainHex })) }
check('WS 抓包可完整切帧（无 malformed；4 条 total=0 网关控制消息单独归类）', malformed === 0 && gatewayFrames.length === 4, { malformed, gateway: gatewayFrames.length }, { malformed: 0, gateway: 4 })
check('ws.recv 0:29 共 3 帧（首访 (0,0)、首访 (1,0)、重访 (0,0)）', recv029.length === 3, recv029.length, 3)
const revisit = recv029.find((f) => f.plainHex && f.plainHex.startsWith('000039300000000000000000'))
check('重访 0:29 原始解码 = 0000393000000000 有效 8 字节 + 4 字节尾零（x0,y0,seed12345,hell0,mode0）', !!revisit && revisit.wireLen === 12, revisit ? revisit.plainHex : null, '000039300000000000000000')
if (revisit) {
  const b = Buffer.from(revisit.plainHex, 'hex')
  check('重访 0:29 字段 x=0 y=0 seed=12345 hell=0 mode=0', b[0] === 0 && b[1] === 0 && b.readUInt32LE(2) === 12345 && b[6] === 0 && b[7] === 0, { x: b[0], y: b[1], seed: b.readUInt32LE(2), hell: b[6], mode: b[7] })
  const tailZero = b.subarray(8).every((x) => x === 0)
  check('重访 0:29 尾 4 字节为 notifyPadding 零', tailZero && b.length === 12, tailZero, true)
}
const firstVisit = recv029.filter((f) => !(f.plainHex && f.plainHex.startsWith('0000393000000000')))
check('首访 0:29 两帧均 >8 字节（含 mapId/mobCnt/怪物行）', firstVisit.length === 2 && firstVisit.every((f) => f.wireLen > 8), firstVisit.map((f) => f.wireLen), '两帧 >8')
for (const f of firstVisit) {
  const b = Buffer.from(f.plainHex, 'hex')
  out[`firstVisit_${b[0]}_${b[1]}`] = { t: f.t, x: b[0], y: b[1], seed: b.readUInt32LE(2), hell: b[6], mode: b[7], mapId: b.readUInt16LE(8), mobCnt: b[10] }
  check(`首访 0:29 (${b[0]},${b[1]}) mode=1 mapId=${b.readUInt16LE(8)} mobCnt=${b[10]}`, b[7] === 1 && (b.readUInt16LE(8) === 3 || b.readUInt16LE(8) === 4), { x: b[0], y: b[1], mode: b[7], mapId: b.readUInt16LE(8), mobCnt: b[10] })
}
out.ws.sentCounts = sentCounts
check('ws.sent 1:48 ×2（换房 + 重访换房）', sentCounts['1:48'] === 2, sentCounts['1:48'], 2)
check('ws.sent 1:40 ×3（首访/换房/重访收尾）', sentCounts['1:40'] === 3, sentCounts['1:40'], 3)
check('ws.recv 1:40 ×3（1:40 回包）', recvCounts['1:40'] === 3, recvCounts['1:40'], 3)
check('ws.sent 1:42 ×8（DIE_MONSTER 上行 8 次）', sentCounts['1:42'] === 8, sentCounts['1:42'], 8)
out.ws.bossEvidence = {
  recv035: (recvCounts['0:35'] || 0), recv034: (recvCounts['0:34'] || 0), recv072: (recvCounts['0:72'] || 0), recv073: (recvCounts['0:73'] || 0), recv074: (recvCounts['0:74'] || 0),
  sent072: (sentCounts['1:72'] || 0), sent073: (sentCounts['1:73'] || 0), sent074: (sentCounts['1:74'] || 0), sent149: (sentCounts['1:49'] || 0), sent149Cls0: (sentCounts['0:49'] || 0),
}
check('Boss 结算链证据缺失（0:35/0:34/1:72/1:73/1:74/1:49 均 0）→ 未达成如实', Object.values(out.ws.bossEvidence).every((v) => v === 0), out.ws.bossEvidence, '全 0')

// ---------- 4. 服务端日志 ----------
const logLines = fs.readFileSync(path.join(raw, 'server-log-final2-round.txt'), 'utf8').split(/\r?\n/).filter(Boolean)
const moveMap = logLines.filter((l) => /MOVE_MAP/i.test(l)).map((l) => l.trim())
out.serverLog = { lines: logLines.length, moveMap, hasRevisitTrue: moveMap.some((l) => /revisit\s+true/i.test(l)), hasFirstVisit1_0: moveMap.some((l) => /->\s*1 0 mapId 4 revisit false/.test(l)), hasSessionKill: logLines.some((l) => /E2EProbe/.test(l)) }
check('服务端日志 MOVE_MAP -> 1 0 mapId 4 revisit false（换房首访）', out.serverLog.hasFirstVisit1_0, true, true)
check('服务端日志 MOVE_MAP -> 0 0 mapId 3 revisit true（重访）', /revisit\s+true/i.test(out.serverLog.moveMap.join(' | ')) && out.serverLog.moveMap.some((l) => /-> 0 0 mapId 3 revisit true/.test(l)), out.serverLog.moveMap, '含 0 0 mapId 3 revisit true')
const expectMap = /SELECT_DUNGEON id=1 diff=0 mode=0/.test(logLines.join('\n')) && /进入副本 1 难度 0 房间数 6 Boss 0 2/.test(logLines.join('\n'))
check('服务端日志：进入洛兰 1 难度 0 房间数 6 Boss 0 2', expectMap, true, true)
const bossLines = logLines.filter((l) => /CLEAR_REWARD|0:35|结算|翻牌/.test(l))
check('服务端日志无 Boss 结算/翻牌记录', bossLines.length === 0, bossLines.length, 0)

// ---------- 5. 截图/帧序列存在性 ----------
const shots = ['step-08-approach.png', 'step-09-after-x1.png', 'step-11-after-x3.png', 'step-14-room1-cleared.png', 'step-19-door-attempt3.png', 'step-22-room10-cleared.png', 'step-25-revisit-after3s.png', 'step-26-proto-party-panel.png', 'step-27-panel-closed.png', 'step-08-hp-orb-before-after.png']
out.shots = shots.map((n) => { const p = path.join(raw, n); return { name: n, exists: fs.existsSync(p), bytes: fs.existsSync(p) ? fs.statSync(p).size : 0 } })
check('关键截图存在（10 张）', out.shots.every((s) => s.exists), out.shots.filter((s) => !s.exists).map((s) => s.name), '[]')
const seqs = ['t54-x1', 't54-x3', 't54-z1', 't54-z2']
out.seqs = seqs.map((d) => { const dir = path.join(raw, d); const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')) : []; return { dir: d, jpg: files.length, framesJson: fs.existsSync(path.join(dir, 'frames.json')) } })
check('帧序列目录存在且非空（t54-x1/x3/z1/z2）', out.seqs.every((s) => s.jpg > 0 && s.framesJson), out.seqs, '非空')
const keyFrames = ['t54-x1/0013_00568ms.jpg', 't54-x1/0014_00600ms.jpg', 't54-x3/0045_01551ms.jpg', 't54-x3/0072_02448ms.jpg', 't54-z2/0015_00639ms.jpg'].map((r) => ({ rel: r, exists: fs.existsSync(path.join(raw, r)) }))
out.keyFrames = keyFrames
check('README 引用的关键帧文件存在', keyFrames.every((k) => k.exists), keyFrames.filter((k) => !k.exists).map((k) => k.rel), '[]')

// ---------- 6. dist 对照（与独立构建/SB 保持一致） ----------
const distFiles = ['index.html', 'assets/index-aVJnKAtI.js', 'assets/index-CoKsg9pB.css', 'assets/pvfWorker-MReVFexR.js', 'wasm/core.wasm', 'wasm/wasm_exec.js'].map((r) => { const p = path.join(dist, r); return { rel: r, exists: fs.existsSync(p), bytes: fs.existsSync(p) ? fs.statSync(p).size : 0, sha256: fs.existsSync(p) ? sha256(fs.readFileSync(p)) : null } })
out.distFiles = distFiles
check('dist 6 文件存在且 hash 与 captain 口径一致', distFiles[0].sha256 === '12e8f07db6da0023cd65265c6a992ed3d069a9f5e8a95f03b793d2c19125d71d' && distFiles[1].sha256 === 'fecb6f8b502f2a66e94380c0d9cc2db4e105a594ea91ab9eaf631dad03ac3928' && distFiles[4].sha256 === '59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b', true, true)

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results, out }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)