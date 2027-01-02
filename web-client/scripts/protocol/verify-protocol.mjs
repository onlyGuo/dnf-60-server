// t26 协议补齐独立验证脚本（protocol-verifier）。只读产品源码与服务端脚本，不修改任何产品文件。
// 运行（web-client 目录下）：
//   node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs scripts/protocol/verify-protocol.mjs --out docs/verify/protocol/evidence/protocol-independent.json
// 对照来源：
//   - docs/reverse/protocol-boundary.md（t8）：P0/P1/P2 协议号列表、§4 的 66 个下行号与建议回调
//   - src/main/resources/scripts-ch12/channel/1_*.js（157 个协议脚本）
//   - web-client/src/protocol/**、web-client/src/a12Client.ts、web-client/src/protocol-ui/**
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const webRoot = path.resolve(here, '..', '..')
const repoRoot = path.resolve(webRoot, '..')
const channelDir = path.join(repoRoot, 'src', 'main', 'resources', 'scripts-ch12', 'channel')
const t8Path = path.join(repoRoot, 'docs', 'reverse', 'protocol-boundary.md')
const protocolSrc = path.join(webRoot, 'src', 'protocol')
const uiSrc = path.join(webRoot, 'src', 'protocol-ui')
const clientSrcPath = path.join(webRoot, 'src', 'a12Client.ts')

function read(p) { return fs.readFileSync(p, 'utf-8') }
function listTs(dir, filter = () => true) {
  return fs.readdirSync(dir).filter(f => f.endsWith('.ts') && filter(f)).map(f => path.join(dir, f))
}

// ---------- 1. 服务端脚本 157 ----------
const scripts = []
for (const f of fs.readdirSync(channelDir)) {
  if (!f.endsWith('.js')) continue
  const m = /^1_(\d+)_.*\.js$/.exec(f)
  if (!m) continue
  const text = read(path.join(channelDir, f))
  scripts.push({
    id: Number(m[1]),
    name: /@name\s+([^\r\n]+)/.exec(text)?.[1]?.trim() || '',
    category: /@category\s+([^\r\n]+)/.exec(text)?.[1]?.trim() || '',
  })
}
scripts.sort((a, b) => a.id - b.id)
const scriptIds = scripts.map(s => s.id)

// ---------- 2. t8 文档清单（P0/P1/P2 与 §4 下行表） ----------
const t8Text = read(t8Path)
function parseList(label) {
  // t8 §3 尾部清单行形如：`- P0（46）：\`3,10,...\``；`- P2（12，含边界）：\`...\``
  const line = t8Text.split(/\r?\n/).find(l => l.startsWith('- ' + label + '（'))
  if (!line) throw new Error('t8 列表行未找到：' + label)
  const m = /`([0-9,]+)`/.exec(line)
  if (!m) throw new Error('t8 列表反引号内容解析失败：' + label)
  return m[1].split(',').map(s => Number(s.trim()))
}
const t8P0 = parseList('P0')
const t8P1 = parseList('P1')
const t8P2 = parseList('P2')
const t8Missing = [...t8P0, ...t8P1, ...t8P2].sort((a, b) => a - b)

// §4 表格：行形如 `| 组队 | 3 | USER_STATE ... | ... | onPartySelectionState |`
const t8NotifyRows = []
let inSec4 = false
let sec4HeaderSeen = false
for (const line of t8Text.split(/\r?\n/)) {
  if (/^## 4\. /.test(line)) { inSec4 = true; sec4HeaderSeen = false; continue }
  if (/^## 5\. /.test(line)) break
  if (!inSec4) continue
  if (!line.startsWith('|')) continue
  if (/^\|\s*-/.test(line)) continue
  const cols = line.split('|').slice(1, -1).map(c => c.trim())
  if (cols[0] === '组') { sec4HeaderSeen = true; continue }
  if (!sec4HeaderSeen || cols.length < 5) continue
  const ids = cols[1].split('/').map(x => Number(x.trim())).filter(n => Number.isFinite(n))
  t8NotifyRows.push({ group: cols[0], ids, name: cols[2], callback: cols[4] })
}
const t8NotifyIds = [...new Set(t8NotifyRows.flatMap(r => r.ids))].sort((a, b) => a - b)

// ---------- 3. 加载被测 TS（Node 24 --experimental-transform-types） ----------
const ids = await import('../../src/protocol/ids.ts')
const codec = await import('../../src/protocol/codec.ts')
const enc = await import('../../src/protocol/encode.ts')
const dispatch = await import('../../src/protocol/dispatch.ts')
const notify = await import('../../src/protocol/notify.ts')
const { ProtocolCommands } = await import('../../src/protocol/commands.ts')

const { ByteReader, ByteWriter } = codec
const result = { generatedAt: new Date().toISOString(), repoHead: null, checks: {}, findings: [] }
try {
  result.repoHead = (await import('node:child_process')).execSync('git rev-parse HEAD', { cwd: repoRoot }).toString().trim()
} catch { /* ignore */ }

// ---------- A. 命令表 157 与脚本一致 ----------
const c2sEntries = Object.entries(ids.C2S)
const c2sValues = c2sEntries.map(([, v]) => v).sort((a, b) => a - b)
const nameMismatch = scripts.filter(s => {
  const e = c2sEntries.find(([, v]) => v === s.id)
  return !e || e[0] !== s.name
}).map(s => s.id)
result.checks.A = {
  scriptCount: scripts.length,
  uniqueScriptIds: new Set(scriptIds).size,
  c2sCount: c2sEntries.length,
  idsEqual: JSON.stringify(c2sValues) === JSON.stringify(scriptIds),
  nameMismatch,
}

// ---------- B. 112 缺口与 t8 P0/P1/P2 对照 ----------
const clientSrc = read(clientSrcPath)
const existingIds = [...new Set([...clientSrc.matchAll(/sendCmd\(\s*(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => a - b)
const missingIds = scriptIds.filter(id => !existingIds.includes(id))
const cmp = (a, b) => JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify([...b].sort((x, y) => x - y))
result.checks.B = {
  existingCount: existingIds.length,
  existingMatchesConst: cmp(existingIds, ids.EXISTING_C2S_IDS),
  missingCount: missingIds.length,
  t8MissingCount: t8Missing.length,
  missingMatchesT8: cmp(missingIds, t8Missing),
  p0: { t8: t8P0.length, impl: ids.PRIORITY_P0.length, equal: cmp(t8P0, ids.PRIORITY_P0) },
  p1: { t8: t8P1.length, impl: ids.PRIORITY_P1.length, equal: cmp(t8P1, ids.PRIORITY_P1) },
  p2: { t8: t8P2.length, impl: ids.PRIORITY_P2.length, equal: cmp(t8P2, ids.PRIORITY_P2) },
  groupMismatch: missingIds.filter(id => {
    const s = scripts.find(x => x.id === id)
    return ids.groupOf(id) !== s.category
  }),
}

// ---------- C. 112 命令的 ProtocolCommands 发送方法与 C2S 映射 ----------
const cmdSrc = read(path.join(protocolSrc, 'commands.ts'))
const methodToId = {}
const methodEncoder = {}
for (const m of cmdSrc.matchAll(/(\w+)\(((?:[^()]|\([^()]*\))*)\)\s*:\s*void\s*\{([\s\S]*?)\n\s{2}\}/g)) {
  const [, name, , body] = m
  const key = /this\.send\(\s*(?:C2S\.(\w+)|(id))\b/.exec(body) || /this\.send\(\s*(\w+)\s*,/.exec(body)
  if (key && key[1] && ids.C2S[key[1]] !== undefined) methodToId[name] = ids.C2S[key[1]]
  else if (key && key[2] === 'id') { /* sendTelemetry 等动态 id，单独处理 */ }
  const e = /enc\.(\w+)\s*\(/.exec(body)
  if (e) methodEncoder[name] = e[1]
}
// 手工处理带动态 id 的遥测方法：sendTelemetry / sendTelemetry211
methodToId.sendTelemetry = null
methodToId.sendTelemetry211 = ids.C2S.SAVE_GAME_OPTION_2
const cmdIdsCovered = new Set(Object.values(methodToId).filter(v => typeof v === 'number'))
// 遥测 39/41/127/133/207 由 sendTelemetry(id, payload) 动态发号（commands.ts 的签名显式列这 5 个 id）。
const telemetryIds = [39, 41, 127, 133, 207]
const telemetryDynamicCovered =
  /sendTelemetry\(\s*id:\s*39\s*\|\s*41\s*\|\s*127\s*\|\s*133\s*\|\s*207/.test(cmdSrc) &&
  /this\.send\(\s*id\s*,\s*enc\.encodeTelemetry\(/.test(cmdSrc)
const cmdMissing = missingIds.filter(id => !cmdIdsCovered.has(id) && !(telemetryDynamicCovered && telemetryIds.includes(id)))
// 动态发送面：直接以 ProtocolCommands 调用可发送方法数
const rawSent = []
const cmds = new ProtocolCommands((id, body) => rawSent.push({ id, body }))
result.checks.C = {
  methodsParsed: Object.keys(methodToId).length,
  idsCoveredCount: cmdIdsCovered.size,
  missingNotSent: cmdMissing,
  telemetryDynamicCovered,
  coverCount: cmdIdsCovered.size + (telemetryDynamicCovered ? telemetryIds.length : 0),
  commandsProtoMethods: Object.getOwnPropertyNames(ProtocolCommands.prototype).filter(n => n !== 'constructor').length,
}

// ---------- D. 112 缺口回包分发（空体 fuzz 调用，确认登记且不抛） ----------
const replyResults = []
for (const id of missingIds) {
  let ok = false, err = null
  try { ok = dispatch.dispatchProtocolReply({}, id, new ByteReader(new Uint8Array(0))) } catch (e) { err = String(e && e.message || e) }
  replyResults.push({ id, ok, err })
}
result.checks.D = {
  total: missingIds.length,
  returnedTrue: replyResults.filter(r => r.ok).length,
  notTrue: replyResults.filter(r => !r.ok).map(r => r.id),
  threw: replyResults.filter(r => r.err).map(r => ({ id: r.id, err: r.err })),
  isProtocolReplyIdAll: missingIds.every(id => dispatch.isProtocolReplyId(id)),
}

// ---------- E. 66 下行通知（t8 §4）与实现 ----------
const notifyResults = []
for (const id of t8NotifyIds) {
  let ok = false, err = null
  try { ok = dispatch.dispatchProtocolNotify({}, id, new ByteReader(new Uint8Array(0))) } catch (e) { err = String(e && e.message || e) }
  notifyResults.push({ id, ok, err })
}
const implMissingS2C = [...ids.MISSING_S2C_IDS].sort((a, b) => a - b)
result.checks.E = {
  t8NotifyIdsCount: t8NotifyIds.length,
  t8NotifyRowsCount: t8NotifyRows.length,
  implMissingCount: ids.MISSING_S2C_IDS.length,
  t8VsImplMissingEqual: cmp(t8NotifyIds, implMissingS2C),
  t8Only: t8NotifyIds.filter(x => !implMissingS2C.includes(x)),
  implOnly: implMissingS2C.filter(x => !t8NotifyIds.includes(x)),
  returnedTrue: notifyResults.filter(r => r.ok).length,
  notTrue: notifyResults.filter(r => !r.ok).map(r => r.id),
  threw: notifyResults.filter(r => r.err).map(r => ({ id: r.id, err: r.err })),
  implExtraS2C: ids.EXTRA_S2C_IDS,
}

// ---------- F. 回调声明 vs 实际触发（静态） ----------
const cbText = read(path.join(protocolSrc, 'callbacks.ts'))
const declaredCbs = [...new Set([...cbText.matchAll(/^\s+(on\w+)\?:/gm)].map(m => m[1]))]
const dispatchText = read(path.join(protocolSrc, 'dispatch.ts'))
const triggeredCbs = new Set([...dispatchText.matchAll(/cb\.(on\w+)\?\./g)].map(m => m[1]))
const declaredNotTriggered = declaredCbs.filter(c => !triggeredCbs.has(c))
const triggeredNotDeclared = [...triggeredCbs].filter(c => !declaredCbs.includes(c))
// a12Client 中额外触发的回调（既有 45 项修复：onStartGameResult/onGetItemResult/onMoveMapResult/onPlayResultAck 在 a12Client.ts 分支里）
const clientTriggered = new Set([...clientSrc.matchAll(/\.(on[A-Z]\w+)\?\.\(/g)].map(m => m[1]))
const stillNever = declaredNotTriggered.filter(c => !clientTriggered.has(c))
// t8 §4 建议回调 vs dispatch 触发
const t8CbNames = [...new Set(t8NotifyRows.flatMap(r => [...r.callback.matchAll(/\b(on[A-Z]\w+)\b/g)].map(m => m[1])))]
const t8CbNotTriggered = t8CbNames.filter(c => !triggeredCbs.has(c) && !['onStamina'].includes(c))
result.checks.F = {
  declaredCount: declaredCbs.length,
  triggeredCount: triggeredCbs.size,
  declaredNotTriggered,
  triggeredNotDeclared,
  declaredNeverTriggeredAnywhere: stillNever,
  t8SuggestedCallbacks: t8CbNames.length,
  t8SuggestedNotTriggered: t8CbNotTriggered,
}

// ---------- G. t8 §4 每行 id→建议回调 vs 实际触发的回调（动态：全零 256B 体 + Proxy 捕获） ----------
// 说明：t8 建议回调有简写/通配（onAltar*、onTowerRanking/Reward/Eplp、onStamina 复用既有）。
// 这里以「decode 能跑完且实际调用了哪个 cb.onXxx」为准（全零体使数量=0 的循环不展开，回调仍会触发）。
function captureCallbackNames(id, bytes) {
  const fired = []
  const proxy = new Proxy({}, { get(t, k) { return (...a) => { fired.push(String(k)) } } })
  let handled = false, err = null
  try { handled = dispatch.dispatchProtocolNotify(proxy, id, new ByteReader(bytes)) } catch (e) { err = String(e && e.message || e) }
  return { handled, err, fired: [...new Set(fired)].sort() }
}
const zeroBody = new Uint8Array(256)
const t8RowsReport = t8NotifyRows.flatMap(row => row.ids.map(id => {
  // 解析建议回调：onAltar* → 前缀 onAltar；onTowerRanking/Reward/Eplp → onTowerRanking/onTowerReward/onTowerEplp
  const suggested = []
  for (const m of row.callback.matchAll(/\b(on[A-Z]\w*(?:\/[A-Z]\w*)*)(\*?)/g)) {
    const segs = m[1].split('/')
    suggested.push({ name: segs[0], wildcard: m[2] === '*' || /^onAltar\*?$/.test(m[1]) })
    for (const s of segs.slice(1)) suggested.push({ name: 'on' + s, wildcard: false })
  }
  const actual = captureCallbackNames(id, zeroBody)
  const covered = suggested.length === 0 || suggested.some(s => s.wildcard
    ? actual.fired.some(f => f.startsWith(s.name.replace(/\*$/, '')))
    : actual.fired.includes(s.name))
  return { id, name: row.name, suggested: suggested.map(s => s.name + (s.wildcard ? '*' : '')), actual: actual.fired, handled: actual.handled, err: actual.err, covered }
}))
result.checks.G = {
  rows: t8RowsReport.length,
  covered: t8RowsReport.filter(r => r.covered).length,
  uncovered: t8RowsReport.filter(r => !r.covered).map(r => ({ id: r.id, name: r.name, suggested: r.suggested, actual: r.actual })),
  throwOrNotHandled: t8RowsReport.filter(r => r.err || !r.handled).map(r => ({ id: r.id, err: r.err, handled: r.handled })),
  list: t8RowsReport.map(r => ({ id: r.id, name: r.name, suggested: r.suggested, actual: r.actual, covered: r.covered })),
}

// ---------- H. t22 UI actions 的命令覆盖（静态解析 p.sendXxx 调用） ----------
const actionsText = read(path.join(uiSrc, 'actions.ts'))
const stateText = read(path.join(uiSrc, 'state.ts'))
const uiCallMethods = [...new Set([...actionsText.matchAll(/\bp\.(send\w+)\(/g)].map(m => m[1]))]
const uiIds = new Set(uiCallMethods.map(m => methodToId[m]).filter(v => typeof v === 'number'))
const uiUnmapped = uiCallMethods.filter(m => typeof methodToId[m] !== 'number')
// state.ts 的自动链（回调驱动）：h.client.protocol.sendCreateGuild()（166+167 查重通过后自动 71）
const stateSendMethods = [...new Set([...stateText.matchAll(/protocol\.(send\w+)\(/g)].map(m => m[1]))]
const stateIds = new Set(stateSendMethods.map(m => methodToId[m]).filter(v => typeof v === 'number'))
const p0NotInUi = ids.PRIORITY_P0.filter(id => !uiIds.has(id) && !stateIds.has(id))
const p0UiOnlyActions = ids.PRIORITY_P0.filter(id => uiIds.has(id) && !stateIds.has(id))
const p1Covered = ids.PRIORITY_P1.filter(id => uiIds.has(id) || stateIds.has(id))
const p2Covered = ids.PRIORITY_P2.filter(id => uiIds.has(id) || stateIds.has(id))
const wrappedCbs = [...new Set([...stateText.matchAll(/wrap\('(on\w+)'/g)].map(m => m[1]))]
result.checks.H = {
  uiCallMethods: uiCallMethods.length,
  uiIds: uiIds.size,
  uiUnmapped,
  stateSendMethods: stateSendMethods.sort(),
  stateIds: [...stateIds].sort((a, b) => a - b),
  uiActionsIds: [...uiIds].sort((a, b) => a - b),
  p0Covered: ids.PRIORITY_P0.filter(id => uiIds.has(id) || stateIds.has(id)).length,
  p0Total: ids.PRIORITY_P0.length,
  p0ViaActionsOnly: p0UiOnlyActions.length,
  p0ViaStateAuto: ids.PRIORITY_P0.filter(id => stateIds.has(id)),
  p0NotInUi,
  p1Covered: p1Covered.length,
  p2Covered: p2Covered.length,
  stateWrappedCallbacks: wrappedCbs.length,
  wrappedNotDeclared: wrappedCbs.filter(c => !declaredCbs.includes(c)),
}

// ---------- I. 0:7 / 0:8 交易邀请 vs 组队邀请（动态字节对照；t35 RV-01/02 后按 type 分派） ----------
function callNotify(id, bytes, cb) {
  const fired = []
  const proxy = new Proxy(cb, { get(t, k) { return (...a) => { fired.push({ cb: k, args: a }); } } })
  const handled = dispatch.dispatchProtocolNotify(proxy, id, new ByteReader(bytes))
  return { handled, fired }
}
const unix = 1790000000 // 2027-01-01 附近 unix 秒，占 createdAt 高 16 位
const partyInviteBody = new ByteWriter().u16(1234).u8(0).u32(42).u16(30).u16(77).toBytes()
const tradeInviteBody = new ByteWriter().u16(1234).u8(1).u32(42).u32(unix).toBytes()
const partyAccBody = new ByteWriter().u16(1234).u8(0).u32(5678).toBytes()
const tradeAccBody = new ByteWriter().u16(1234).u8(1).u32(42).u8(0).u32(unix).toBytes()
const rPartyInv = callNotify(7, partyInviteBody, {})
const rTradeInv = callNotify(7, tradeInviteBody, {})
const rPartyAcc = callNotify(8, partyAccBody, {})
const rTradeAcc = callNotify(8, tradeAccBody, {})
const tradeInviteDecoded = rTradeInv.fired[0]?.args[0]
const tradeInviteDispatched = rTradeInv.fired.map(f => f.cb).join() === 'onTradeInvite' && tradeInviteDecoded?.createdAt === unix
const tradeAcceptedDecoded = rTradeAcc.fired[0]?.args[0]
const tradeAcceptedDispatched = rTradeAcc.fired.map(f => f.cb).join() === 'onTradeAccepted' && tradeAcceptedDecoded?.arg === 42 && tradeAcceptedDecoded?.createdAt === unix
// t35 RV-01 后不再靠 createdAt 大小推断：type=1 即使 createdAt 为小值（0/1/65536）也必须走 onTradeInvite 且还原 createdAt。
const smallCreatedAt = [0, 1, 65535, 65536, 1000].map(createdAt => {
  const body = new ByteWriter().u16(9).u8(1).u32(7).u32(createdAt).toBytes()
  const r = callNotify(7, body, {})
  const v = r.fired[0]?.args[0]
  return { createdAt, firedCbs: r.fired.map(f => f.cb), decoded: v ?? null, dispatchedAsTrade: r.fired[0]?.cb === 'onTradeInvite' && v?.createdAt === createdAt }
})
result.checks.I = {
  partyInvite: rPartyInv,
  tradeInvite: { handled: rTradeInv.handled, firedCbs: rTradeInv.fired.map(f => f.cb), decoded: tradeInviteDecoded ?? null, dispatchedAsTrade: tradeInviteDispatched },
  partyAccepted: rPartyAcc.fired.map(f => f.cb),
  tradeAccepted: { handled: rTradeAcc.handled, firedCbs: rTradeAcc.fired.map(f => f.cb), decodedAs: tradeAcceptedDecoded ?? null, dispatchedAsTrade: tradeAcceptedDispatched },
  expectedTradeBodyHex: [...tradeInviteBody].map(b => b.toString(16).padStart(2, '0')).join(' '),
  expectedTradeAccBodyHex: [...tradeAccBody].map(b => b.toString(16).padStart(2, '0')).join(' '),
  smallCreatedAt,
  pass: tradeInviteDispatched && tradeAcceptedDispatched && rPartyInv.fired[0]?.cb === 'onPartyInvite' && rPartyAcc.fired[0]?.cb === 'onPartyAccepted' && smallCreatedAt.every(h => h.dispatchedAsTrade),
}

// ---------- J. 关键编码器独立字节对拍（期望值按服务端脚本独立手算） ----------
function hex(u8) { return [...u8].map(b => b.toString(16).padStart(2, '0')).join(' ') }
const encCases = [
  { name: '1:10 REQ_PEER（目标 0x1234, type 1, arg 0x01020304）', got: enc.encodeReqPeer(0x1234, 1, 0x01020304), want: [0x34, 0x12, 0x01, 0x04, 0x03, 0x02, 0x01] },
  { name: '1:11 RES_PEER 接受（actor 0x1234, type 0, arg 0, extra 0）', got: enc.encodeResPeer(0x1234, 0, true, 0), want: [0x34, 0x12, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00] },
  { name: '1:11 RES_PEER 拒绝（[7]=0x83）', got: enc.encodeResPeer(0x1234, 0, false, 0), want: [0x34, 0x12, 0x00, 0x00, 0x00, 0x00, 0x00, 0x83] },
  { name: '1:12 SET_PARTY_INFO 预设标题=1 上限=4（6 字节：01 04 00 00）', got: enc.encodeSetPartyInfo(1, 4), want: [0x01, 0x04, 0x00, 0x00] },
  { name: '1:30 CHANGE_SKILLSLOT（tree 0, A 1, B 2）→ 01 02 三个字节带 tree=0', got: enc.encodeChangeSkillSlot(0, 1, 2), want: [0x00, 0x01, 0x02] },
  { name: '1:49 SET_PLAY_RESULT 55 → 单字节 0x37', got: enc.encodePlayResult(55, 85), want: [0x37] },
  { name: '1:49 SET_PLAY_RESULT 8000(>100) + rankCode 85 → 0x5F(95)', got: enc.encodePlayResult(8000, 85), want: [0x5f] },
  { name: '1:194 AUCTION_REGIST_CANCEL id 0x01020304 → 低 u32 + 高 u32 0', got: enc.encodeAuctionCancel(0x01020304), want: [0x04, 0x03, 0x02, 0x01, 0, 0, 0, 0] },
  { name: '1:195 AUCTION_BIDDING amount 500 + id 0x01020304 → 8 字节（u32+u64 低高）', got: enc.encodeAuctionBid(500, 0x01020304), want: [0xf4, 0x01, 0x00, 0x00, 0x04, 0x03, 0x02, 0x01, 0, 0, 0, 0] },
  { name: '1:221 MULTI_BOX_LOTTERY kind 0, box 3, key 4', got: enc.encodeMultiBoxLottery(0, 3, 4), want: [0x00, 0x03, 0x00, 0x04, 0x00] },
  { name: '1:65 GM LEVEL 7 → 07 0x07', got: enc.encodeGmCommand(7, { level: 7 }), want: [0x07, 0x07] },
  { name: '1:286 REQUEST_ITEM_LOCK wire 0 slot 0x0102', got: enc.encodeItemLock(0, 0x0102), want: [0x00, 0x02, 0x01] },
  { name: '1:61 RES_PVP_RANK 66 字节：score[0]=5 写 offset22、elapsed=1000 写 offset58', got: enc.encodePvpReport([5, 0, 0, 0, 0, 0, 0, 0], 1000), want: null },
]
const encFailed = []
for (const c of encCases) {
  if (c.want) {
    c.hex = hex(c.got)
    c.expectHex = hex(new Uint8Array(c.want))
    c.pass = JSON.stringify([...c.got]) === JSON.stringify(c.want)
    if (!c.pass) encFailed.push(c.name)
  } else {
    const dv = new DataView(c.got.buffer)
    c.pass = c.got.length === 66 && dv.getUint32(22, true) === 5 && dv.getUint32(58, true) === 1000
    if (!c.pass) encFailed.push(c.name)
    c.len = c.got.length
  }
}
result.checks.J = { cases: encCases.map(({ got, want, ...rest }) => rest), failed: encFailed }

// ---------- J2. 1:234 售货机回包字节对拍（服务端 1_234 + inventory.writeRow；t35 RV-03 后） ----------
// 服务端布局：u8 1 + u16 slot + u32 remaining + u32 rewardItem + u32 rewardCount + u32 0xFFFFFFFF + u32 0
//            + u16 n + N×(u8 0 + writeRow 25 字节) → 每条变化项 26 字节。
// 2027-01-01 04:30 修正：旧版 J2 用「r.bytes(24) / 25 字节每项」的静态模拟产出 F-PROTO-234-ROW-SIZE，
// 那是脚本自身未同步 t35 的假阳性（不是产品行为）。现改为真正调用产品 dispatchProtocolReply，
// 用服务端真实字节（N=2 条）验证：changes 条数=2、每段 25 字节且内容等于服务端 writeRow、reader 无剩余字节。
function writeRowBytes(slot, itemId, count, durability) {
  return new ByteWriter().u16(slot).u32(itemId).u32(count).u8(0).u16(durability).u8(0).u32(0).u8(0).u16(0).u32(0).toBytes() // 2+4+4+1+2+1+4+1+2+4 = 25
}
function bytesEqual(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]) }
{
  const rowA = writeRowBytes(10, 1001, 5, 100)
  const rowB = writeRowBytes(20, 2002, 7, 250)
  const body = new ByteWriter()
    .u8(1).u16(0x0003).u32(9).u32(1001).u32(5).u32(0xffffffff).u32(0)
    .u16(2).u8(0).bytes(rowA).u8(0).bytes(rowB)
    .toBytes()
  void notify
  const fired = []
  const cb = new Proxy({}, { get(t, k) { return (...a) => fired.push({ k: String(k), args: a }) } })
  const rd = new ByteReader(body)
  const handled = dispatch.dispatchProtocolReply(cb, 234, rd)
  const res = fired.find(f => f.k === 'onVendingMachineResult')?.args[0]
  const changes = res?.changes || []
  // 旧脚本的静态模拟仅作对照（不参与产品判定）：按 25 字节/项读会剩 1 字节、首段仅 24 字节。
  const legacySim = (() => {
    const r = new ByteReader(body)
    r.skip(1 + 2 + 4 + 4 + 4 + 4 + 4 + 2)
    r.u8()
    const c = r.bytes(24)
    return { simulatedBytesPerRow: 25, simulatedChangeLen: c.length, simulatedLeftover: r.remaining() }
  })()
  result.checks.J2 = {
    serverRowBytes: 1 + rowA.length,
    dispatchHandled: handled,
    changesCount: changes.length,
    changesLens: changes.map(c => c.length),
    rowAContentMatches: changes[0] ? bytesEqual(changes[0], rowA) : false,
    rowBContentMatches: changes[1] ? bytesEqual(changes[1], rowB) : false,
    readerRemainingAfterDispatch: rd.remaining(),
    header: res ? { ok: res.ok, slot: res.slot, materialLeft: res.materialLeft, rewardItemId: res.rewardItemId, rewardCount: res.rewardCount } : null,
    serverWriteRowBytes: rowA.length,
    legacyStaticSimulation: legacySim,
    pass: handled && changes.length === 2 && changes.every(c => c.length === 25) && res?.ok === true && res?.slot === 3 && res?.materialLeft === 9
      && res?.rewardItemId === 1001 && res?.rewardCount === 5 && changes[0] && changes[1] && bytesEqual(changes[0], rowA) && bytesEqual(changes[1], rowB) && rd.remaining() === 0,
  }
}

// ---------- J3. 1:49 评分映射的版本配置（t35 RV-05）：默认表 / PVF 注入 / 重置 ----------
{
  const rankConfig = await import('../../src/protocol/rankConfig.ts')
  const defaultGrades = rankConfig.getPlayResultRankGrades()
  const defaultByte = enc.encodePlayResult(8000, 85)
  const cfg = rankConfig.parseA12RankConfig('[rank grade]\n90 85 80 75 70 65 60 55\n')
  rankConfig.setPlayResultRankConfig(cfg)
  const injectedGrades = rankConfig.getPlayResultRankGrades()
  const injectedByte = enc.encodePlayResult(8000, 85)
  const injectedTopByte = enc.encodePlayResult(8000, 105)
  rankConfig.resetPlayResultRankConfig()
  const resetGrades = rankConfig.getPlayResultRankGrades()
  const resetByte = enc.encodePlayResult(8000, 85)
  result.checks.J3 = {
    defaultGrades, defaultByte: defaultByte[0],
    injectedGrades, injectedByte: injectedByte[0], injectedTopByte: injectedTopByte[0],
    resetGrades, resetByte: resetByte[0],
    pass: JSON.stringify(defaultGrades) === JSON.stringify([99, 97, 95, 81, 76, 71, 66, 61]) && defaultByte.length === 1 && defaultByte[0] === 95
      && JSON.stringify(injectedGrades) === JSON.stringify([90, 85, 80, 75, 70, 65, 60, 55]) && injectedByte.length === 1 && injectedByte[0] === 80 && injectedTopByte[0] === 90
      && JSON.stringify(resetGrades) === JSON.stringify(defaultGrades) && resetByte[0] === 95,
  }
}

// ---------- K. 范围/接线状态（只读检查） ----------
const mainSrc = read(path.join(webRoot, 'src', 'main.ts'))
const uiFiles = listTs(uiSrc)
const uiImports = uiFiles.flatMap(f => [...read(f).matchAll(/from\s+'([^']+)'/g)].map(m => m[1])).filter(s => !s.startsWith('.'))
result.checks.K = {
  mainTsProtocolUiRefs: /protocol-ui|protocolUi|ProtocolUiModule/.test(mainSrc),
  mainTsProtocolRefs: /from '\.\/protocol\//.test(mainSrc),
  uiExternalImports: [...new Set(uiImports)],
  uiFiles: uiFiles.map(f => path.relative(webRoot, f)).map(p => p.replaceAll('\\', '/')),
  a12ClientHasProtocolUi: /protocol-ui/.test(clientSrc),
}

// ---------- L. 逐项覆盖明细（112 缺口；供 coverage-matrix.md 生成） ----------
const idToMethod = {}
for (const [name, id] of Object.entries(methodToId)) if (typeof id === 'number') idToMethod[id] = name
const scriptFileOf = {}
for (const f of fs.readdirSync(channelDir)) {
  const m = /^1_(\d+)_.*\.js$/.exec(f)
  if (m) scriptFileOf[Number(m[1])] = f
}
const telemetryMethod = { 39: 'sendTelemetry', 41: 'sendTelemetry', 127: 'sendTelemetry', 133: 'sendTelemetry', 207: 'sendTelemetry' }
result.checks.L = missingIds.map(id => {
  const s = scripts.find(x => x.id === id)
  const method = idToMethod[id] || telemetryMethod[id] || null
  const encName = method ? (methodEncoder[method] || (id === 39 || id === 41 || id === 127 || id === 133 || id === 207 ? 'encodeTelemetry' : null)) : null
  let replyHandled = false
  try { replyHandled = dispatch.dispatchProtocolReply({}, id, new ByteReader(new Uint8Array(0))) } catch { /* 已在 D 记录 */ }
  const uiBy = uiIds.has(id) ? 'actions' : stateIds.has(id) ? 'state-auto' : null
  return {
    id, name: s.name, group: ids.groupOf(id), priority: ids.priorityOf(id), script: scriptFileOf[id],
    method, encoder: encName, replyHandled, ui: uiBy,
  }
})

// ---------- M. t22 UI 动态行为（t35 RV-01/02 后按 type 分派：0:7 交易→tradeInvite；0:8 交易→tradeAccepted+tradeOpen） ----------
{
  const { ProtocolUiModule } = await import('../../src/protocol-ui/module.ts')
  function makeUi() {
    const mod = new ProtocolUiModule()
    const cbs = {}
    mod.init({
      client: { protocol: new ProtocolCommands(() => {}), callbacks: cbs },
      getScreen: () => 'town',
      getSelfName: () => '测试者',
      getSelfActorId: () => 100,
      prompt: () => null,
      now: () => 1000,
    })
    return { mod, cbs }
  }
  const u1 = makeUi()
  dispatch.dispatchProtocolNotify(u1.cbs, 7, new ByteReader(partyInviteBody))
  dispatch.dispatchProtocolNotify(u1.cbs, 7, new ByteReader(tradeInviteBody))
  const u2 = makeUi()
  dispatch.dispatchProtocolNotify(u2.cbs, 8, new ByteReader(tradeAccBody))
  const u3 = makeUi()
  const smallCreatedAt = new ByteWriter().u16(9).u8(1).u32(7).u32(1000).toBytes()
  dispatch.dispatchProtocolNotify(u3.cbs, 7, new ByteReader(smallCreatedAt))
  const u4 = makeUi()
  dispatch.dispatchProtocolNotify(u4.cbs, 7, new ByteReader(tradeInviteBody))
  const u5 = makeUi()
  dispatch.dispatchProtocolNotify(u5.cbs, 8, new ByteReader(partyAccBody))
  result.checks.M = {
    afterPartyThenTradeInvite: {
      partyInviteActor: u1.mod.state.partyInvite?.actor ?? null,
      tradeInviteActor: u1.mod.state.tradeInvite?.actor ?? null,
      tradeInviteCreatedAt: u1.mod.state.tradeInvite?.createdAt ?? null,
    },
    afterTradeAccepted_0_8: {
      partyResult: u2.mod.state.partyResult,
      partyInvitePending: u2.mod.state.partyInvitePending,
      tradeAccepted: u2.mod.state.tradeAccepted,
      tradeOpen: u2.mod.state.tradeOpen,
    },
    createdAtSmall_1000: {
      partyInviteActor: u3.mod.state.partyInvite?.actor ?? null,
      tradeInviteActor: u3.mod.state.tradeInvite?.actor ?? null,
    },
    tradeInviteOnly_0_7: {
      partyInviteActor: u4.mod.state.partyInvite?.actor ?? null,
      tradeInviteActor: u4.mod.state.tradeInvite?.actor ?? null,
      tradeInviteCreatedAt: u4.mod.state.tradeInvite?.createdAt ?? null,
    },
    partyAcceptedOnly_0_8: {
      partyInvitePending: u5.mod.state.partyInvitePending,
      partyResult: u5.mod.state.partyResult,
      tradeAccepted: u5.mod.state.tradeAccepted,
      tradeOpen: u5.mod.state.tradeOpen,
    },
    pass: u2.mod.state.tradeAccepted?.actor === 1234 && u2.mod.state.tradeAccepted?.arg === 42 && u2.mod.state.tradeAccepted?.createdAt === unix
      && u2.mod.state.tradeOpen === true && u2.mod.state.partyResult === '' && u2.mod.state.partyInvitePending === false
      && u4.mod.state.partyInvite === null && u4.mod.state.tradeInvite?.actor === 1234 && u4.mod.state.tradeInvite?.createdAt === unix
      && u5.mod.state.partyResult === '队员 1234 已接受邀请' && u5.mod.state.tradeOpen === false,
  }
}

// ---------- 汇总 findings（人工判读前的事实项） ----------
if (stillNever.length) result.findings.push({ id: 'F-PROTO-TRADE-CB', severity: 'medium', fact: `ProtocolCallbacks 声明但 dispatch 与 a12Client 从未触发的回调：${stillNever.join(', ')}` })
if (result.checks.I.tradeInvite.firedCbs.join() === 'onPartyInvite') result.findings.push({ id: 'F-PROTO-07-TYPE', severity: 'medium', fact: '0:7 交易邀请(type=1)被解码为 PartyInvite，type 字节被丢弃，onTradeInvite 未触发；t22 只能靠启发式区分' })
if (result.checks.I.tradeAccepted.firedCbs.join() === 'onPartyAccepted') result.findings.push({ id: 'F-PROTO-08-TYPE', severity: 'medium', fact: '0:8 交易接受(type=1,12 字节)被 decodePartyAccepted 按 7 字节组队体解码，onTradeAccepted 未触发；t22 会把 0:8 交易接受误报为「队员已接受邀请」' })
if (result.checks.I.tradeInvite.firedCbs.join() !== 'onTradeInvite') result.findings.push({ id: 'F-I-07-DISPATCH', severity: 'medium', fact: `0:7 交易邀请(type=1)未触发 onTradeInvite（实际：${result.checks.I.tradeInvite.firedCbs.join(', ') || '无'}）` })
if (result.checks.I.tradeAccepted.firedCbs.join() !== 'onTradeAccepted') result.findings.push({ id: 'F-I-08-DISPATCH', severity: 'medium', fact: `0:8 交易接受(type=1)未触发 onTradeAccepted（实际：${result.checks.I.tradeAccepted.firedCbs.join(', ') || '无'}）` })
if (!result.checks.I.pass) result.findings.push({ id: 'F-I-TYPE', severity: 'medium', fact: '0:7/0:8 type 分派或小 createdAt 边界验证未通过（详见 checks.I）' })
if (!result.checks.J2.pass) {
  result.findings.push({
    id: 'F-PROTO-234-ROW-SIZE', severity: 'medium',
    fact: `1:234 售货机回包：服务端每条 u8 空间 + inventory.writeRow(${result.checks.J2.serverWriteRowBytes} 字节) = ${result.checks.J2.serverRowBytes} 字节；产品 changes 实际长度=[${(result.checks.J2.changesLens || []).join(',')}]、条数=${result.checks.J2.changesCount}、读后剩余=${result.checks.J2.readerRemainingAfterDispatch}（应为 25×2 且剩 0）`,
  })
}
if (!result.checks.J3.pass) result.findings.push({ id: 'F-J3-RANKCONFIG', severity: 'medium', fact: '1:49 评分映射的版本配置验证未通过（默认表/PVF 注入/重置，详见 checks.J3）' })
if (!result.checks.M.pass) result.findings.push({ id: 'F-M-UI-TRADE', severity: 'medium', fact: 't22 UI 对 0:7 交易邀请/0:8 交易接受的状态聚合验证未通过（详见 checks.M）' })
for (const k of ['A', 'B', 'C', 'D', 'E', 'J']) {
  const c = result.checks[k]
  if (k === 'A' && (!c.idsEqual || c.scriptCount !== 157 || c.uniqueScriptIds !== 157)) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '命令表与脚本不一致' })
  if (k === 'B' && (!c.missingMatchesT8 || !c.p0.equal || !c.p1.equal || !c.p2.equal || !c.existingMatchesConst)) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '缺口/优先级与 t8 不一致' })
  if (k === 'C' && c.missingNotSent.length) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '缺口命令无发送方法：' + c.missingNotSent.join(',') })
  if (k === 'D' && (c.notTrue.length || c.threw.length)) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '回包分发缺失/抛异常' })
  if (k === 'E' && (c.notTrue.length || c.threw.length)) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '下行分发缺失/抛异常' })
  if (k === 'J' && c.failed.length) result.findings.push({ id: `F-${k}`, severity: 'high', fact: '编码字节对拍失败：' + c.failed.join('；') })
}

const outIdx = process.argv.indexOf('--out')
if (outIdx > 0) {
  const p = path.resolve(process.argv[outIdx + 1])
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(result, null, 2), 'utf-8')
  console.log('written: ' + p)
} else {
  console.log(JSON.stringify(result, null, 2))
}
const failedHigh = result.findings.filter(f => f.severity === 'high' || f.id === 'F-A' || f.id === 'F-B' || f.id === 'F-C' || f.id === 'F-D' || f.id === 'F-E' || f.id === 'F-J')
console.log(`SUMMARY ids=${result.checks.A.c2sCount}/${result.checks.B.missingCount} notSent=${result.checks.C.missingNotSent.length} replyNotTrue=${result.checks.D.notTrue.length} notifyNotTrue=${result.checks.E.notTrue.length} declaredNotTriggered=${done(result.checks.F.declaredNotTriggered)} uiP0=${result.checks.H.p0Covered}/${ids.PRIORITY_P0.length} highFindings=${failedHigh.length}`)
function done(a) { return a.length }
process.exit(failedHigh.length ? 1 : 0)
