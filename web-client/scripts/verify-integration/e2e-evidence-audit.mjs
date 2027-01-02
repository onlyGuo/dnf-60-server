// t44 阶段 A：独立审计 analysis/e2e-run2 证据（只读）
// 输出：monitor.summary 统计、WS 帧解析、0:29 重访 8 字节帧、是否出现 0:35/0:72/0:73/0:74/0:34/1:49 等 Boss 结算证据、截图清单、服务端日志 revisit 行
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(__dirname, '..', '..', '..')
const raw = path.join(repo, 'analysis', 'e2e-run2', 'raw')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const readJsonl = (p) => fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
const ev = readJsonl(path.join(raw, 'events.jsonl'))
const summaries = ev.filter((x) => x.kind === 'monitor.summary')
const kinds = {}
for (const x of ev) kinds[x.kind] = (kinds[x.kind] || 0) + 1
let anyErr = 0
let maxWsSent = 0
let maxWsRecv = 0
let maxReq = 0
for (const s of summaries) {
  if (s.consoleErrors || s.exceptions || s.logErrors || s.failedRequests || s.httpErrors) anyErr++
  maxWsSent = Math.max(maxWsSent, s.wsSent || 0)
  maxWsRecv = Math.max(maxWsRecv, s.wsRecv || 0)
  maxReq = Math.max(maxReq, s.requests || 0)
}
const requestsEvents = ev.filter((x) => x.kind === 'request').length
const urlStats = {}
for (const x of ev.filter((x) => x.kind === 'request')) {
  const u = String(x.url || x.request?.url || x.req?.url || '')
  const k = u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  urlStats[k] = (urlStats[k] || 0) + 1
}

const wsFramesPath = path.join(raw, 'ws-frames.jsonl')
const wsFrames = fs.existsSync(wsFramesPath) ? readJsonl(wsFramesPath) : []
const wsFullPath = path.join(raw, 'ws-full.jsonl')
const wsFull = fs.existsSync(wsFullPath) ? readJsonl(wsFullPath) : []
const frameIds = {}
for (const f of wsFrames) {
  const k = `${f.kind} ${f.cls}:${f.id}`
  frameIds[k] = (frameIds[k] || 0) + 1
}
const revisit8 = wsFrames.filter((f) => f.kind === 'ws.recv' && f.cls === 0 && f.id === 29)
const bossClearFrames = wsFrames.filter((f) => f.kind === 'ws.recv' && f.cls === 0 && [34, 35, 36, 37, 38, 39, 72, 73, 74].includes(f.id))
const sentFrames = wsFrames.filter((f) => f.kind === 'ws.sent').map((f) => `${f.cls}:${f.id}`)

const pngs = fs.readdirSync(raw).filter((f) => f.toLowerCase().endsWith('.png')).sort()
const keyShots = ['step-59-revisit-00.png', 'step-60-revisit-10.png', 'step-62-hud-menu.png', 'step-63-proto-party.png', 'step-64-panel-closed.png', 'step-66-room-01b.png'].map((n) => {
  const p = path.join(raw, n)
  return { name: n, exists: fs.existsSync(p), bytes: fs.existsSync(p) ? fs.statSync(p).size : 0 }
})

const logLines = fs.readFileSync(path.join(raw, 'server-log-full.txt'), 'utf8').split(/\r?\n/).filter(Boolean)
const revisitLog = logLines.filter((l) => /MOVE_MAP/i.test(l) && /revisit\s*(?:=|:)?\s*true/i.test(l)).map((l) => l.trim())
const moveMapAll = logLines.filter((l) => /MOVE_MAP/i.test(l)).map((l) => l.trim())
const clearRewardLog = logLines.filter((l) => /CLEAR_REWARD|CLEAR_REWARD|CLEAR_REWARD/i.test(l) || /结算|翻牌|0:35|0:72|0:73|0:74|0:34|1:49/.test(l) && /E2EProbe/.test(l)).map((l) => l.trim())
const firstTs = logLines[0]?.slice(0, 35)
const lastTs = logLines[logLines.length - 1]?.slice(0, 35)

const out = {
  rawDir: path.relative(repo, raw),
  eventsTotal: ev.length,
  eventKinds: kinds,
  monitorSummary: {
    count: summaries.length,
    withAnyError: anyErr,
    maxWsSent,
    maxWsRecv,
    maxRequestsField: maxReq,
    requestEvents: requestsEvents,
    firstT: summaries[0]?.t,
    lastT: summaries[summaries.length - 1]?.t,
    urlStats,
  },
  wsFrames: {
    lineCount: wsFrames.length,
    frames: wsFrames,
    frameIds,
    sentFrames,
    recv029: revisit8.map((f) => ({ bodyHex: f.bodyHex, bytes: f.bytes, wireBytes: f.wireBytes, x: f.x, y: f.y, seed: f.seed, hellDifficulty: f.hellDifficulty, mode: f.mode })),
    bossClearFramesPresent: bossClearFrames.length,
  },
  wsFull: { lineCount: wsFull.length, kinds: wsFull.reduce((a, x) => { a[x.kind] = (a[x.kind] || 0) + 1; return a }, {}) },
  screenshots: { pngCount: pngs.length, first: pngs[0], last: pngs[pngs.length - 1], keyShots },
  serverLog: { firstTs, lastTs, revisitTrueCount: revisitLog.length, revisitLog: revisitLog.slice(0, 8), moveMapCount: moveMapAll.length, bossClearLogLines: clearRewardLog.length },
  bossClearEvidence: {
    has035: wsFrames.some((f) => f.id === 35 && f.cls === 0),
    has072: wsFrames.some((f) => f.id === 72 && f.cls === 1) || sentFrames.includes('1:72'),
    has073: wsFrames.some((f) => f.id === 73 && f.cls === 1) || sentFrames.includes('1:73'),
    has074: sentFrames.includes('1:74') || wsFrames.some((f) => f.id === 74 && f.cls === 1),
    has034: wsFrames.some((f) => f.id === 34 && f.cls === 0),
    has149: sentFrames.includes('1:49'),
  },
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2))
const { wsFrames: wf, ...rest } = out
console.log(JSON.stringify({ ...rest, wsFrames: { lineCount: wf.lineCount, frameIds: wf.frameIds, sentFrames: wf.sentFrames, recv029: wf.recv029, bossClearFramesPresent: wf.bossClearFramesPresent } }, null, 2))