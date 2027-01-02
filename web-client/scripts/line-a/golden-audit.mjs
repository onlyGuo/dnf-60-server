// 线 A 独立验收：golden 4 文件 900 帧、指标复算（不复用被测度量实现）与 01/02/03 旧版字节一致性。
// 只读 golden 与 git 对象；输出 JSON 到 --json。
// 用法：node web-client/scripts/line-a/golden-audit.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..', '..', '..') // 仓库根
const web = path.join(root, 'web-client')
const goldenDir = path.join(web, 'tests', 'golden')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const readLines = (p) => fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
const norm = (s) => s.replace(/\r\n/g, '\n')

const files = ['01_move_dash_turn.jsonl', '02_jump_air.jsonl', '03_combo_buffer_cancel.jsonl', '04_hit_hitstop_juggle.jsonl']
const report = { files: [], totals: {}, checks: [], legacy: {} }
let totalFrames = 0
let allContiguous = true
const snapsByFile = {}

for (const f of files) {
  const rows = readLines(path.join(goldenDir, f))
  const s = rows.map((r) => r.snapshot)
  snapsByFile[f] = { rows, s }
  const contiguous = s.every((x, i) => x.frame === i + 1)
  allContiguous = allContiguous && contiguous
  totalFrames += rows.length
  report.files.push({ file: f, frames: rows.length, firstFrame: s[0].frame, lastFrame: s[s.length - 1].frame, frameContiguous: contiguous })
}
report.totals = { files: files.length, frames: totalFrames, allFrameContiguous: allContiguous }

// ---- 04 指标独立复算（口径见 docs/test/baseline.md §4 / docs/impl/line-a-physics.md §6）----
const { rows: r04, s: s04 } = snapsByFile['04_hit_hitstop_juggle.jsonl']
const p = s04.map((x) => x.player)
const g = s04.map((x) => x.goblin)
let hpDropFrames = []
let hpDrops = []
for (let i = 1; i < s04.length; i++) if (g[i].hp < g[i - 1].hp) { hpDropFrames.push(i + 1); hpDrops.push({ frame: i + 1, hp: g[i].hp }) }
const hitstopFrames = []
for (let i = 0; i < s04.length; i++) if (p[i].hitstop > 0) hitstopFrames.push(i + 1)
const maxGoblinHitstun = Math.max(...g.map((x) => x.hitstun))
const maxGZ = Math.max(...g.map((x) => x.zf))
const last = s04[s04.length - 1]
const metrics04 = {
  hpDropFrames,
  hpDrops,
  hitstopFrames,
  maxGoblinHitstun,
  maxGZ,
  finalPlayerXf: last.player.xf,
  finalGoblinXf: last.goblin.xf,
  finalGoblinHp: last.goblin.hp,
  finalGoblinState: last.goblin.state,
  finalPlayerState: last.player.state,
  inputMasks: [...new Set(r04.map((x) => x.input))].sort((a, b) => a - b),
  comboMax: Math.max(...p.map((x) => x.combo)),
  states: [...new Set(p.map((x) => x.state))],
  anims: [...new Set(p.map((x) => x.anim))],
  goblinStates: [...new Set(g.map((x) => x.state))],
}
const want04 = {
  hpDropFrames: [79, 97, 118],
  hpDrops: [{ frame: 79, hp: 1109 }, { frame: 97, hp: 989 }, { frame: 118, hp: 802 }],
  hitstopFrames: [],
  maxGoblinHitstun: 12,
  maxGZ: 27.5,
  finalPlayerXf: 532.441,
  finalGoblinXf: 762.671,
  finalGoblinHp: 802,
  finalGoblinState: 'idle',
  finalPlayerState: 'idle',
  inputMasks: [0, 2, 32],
  comboMax: 3,
  states: ['idle', 'walk', 'dash', 'attack1', 'attack2', 'attack3'],
  anims: ['stay', 'move', 'dash', 'attack1', 'attack2', 'attack3'],
  goblinStates: ['idle', 'hit', 'down'],
}
for (const k of Object.keys(want04)) {
  const ok = JSON.stringify(metrics04[k]) === JSON.stringify(want04[k])
  report.checks.push({ name: `04 指标 ${k}`, ok, got: metrics04[k], want: want04[k] })
}
report.metrics04 = metrics04

// ---- 04 物理细节：命中后击退初速/减速/浮空/落地反弹/起身无敌 ----
// 逐帧列出 goblin 的 vx/zf/vz/state/hitstun 在关键窗口的值
const detail = []
for (let i = 76; i <= 124; i++) {
  const x = s04[i - 1]
  detail.push({ frame: i, gstate: x.goblin.state, gx: x.goblin.xf, gvx: x.goblin.vx, gz: x.goblin.zf, gvz: x.goblin.vz, ghstun: x.goblin.hitstun, ghp: x.goblin.hp })
}
report.goblinFrames79to118 = detail

// 落地反弹帧：找到 z 从 >0 回到 0 且 vx 符号变化的帧
const landFrames = []
for (let i = 1; i < s04.length; i++) {
  if (g[i - 1].zf > 0 && g[i].zf === 0) landFrames.push({ frame: i + 1, vxBefore: g[i - 1].vx, vxAfter: g[i].vx, zBefore: g[i - 1].zf, vzBefore: g[i - 1].vz })
}
report.landFrames = landFrames

// 起身无敌：找到 goblin 从 down → idle 的帧，并统计之后 invuln 状态（golden 快照不含 invuln，仅能看状态）
const wakeFrames = []
for (let i = 1; i < s04.length; i++) if (g[i - 1].state === 'down' && g[i].state === 'idle') wakeFrames.push(i + 1)
report.wakeFrames = wakeFrames

// ---- 01/02/03 与 HEAD 旧版逐字节一致（行尾归一）；04 与 legacy 不同（预期重录） ----
const headGet = (rel) => execFileSync('git', ['-c', 'core.quotepath=false', 'show', `HEAD:${rel}`], { cwd: root, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' })
for (const f of ['01_move_dash_turn.jsonl', '02_jump_air.jsonl', '03_combo_buffer_cancel.jsonl']) {
  const cur = norm(fs.readFileSync(path.join(goldenDir, f), 'utf8'))
  const head = norm(headGet(`web-client/tests/golden/${f}`))
  report.legacy[f] = { sameAsHead: cur === head, headLines: head.split('\n').filter(Boolean).length }
}
const legacyPath = path.join(goldenDir, 'legacy', '04_hit_hitstop_juggle.pre-t12.jsonl')
const legacy04 = norm(fs.readFileSync(legacyPath, 'utf8'))
const cur04 = norm(fs.readFileSync(path.join(goldenDir, '04_hit_hitstop_juggle.jsonl'), 'utf8'))
report.legacy['04'] = { sameAsLegacy: cur04 === legacy04, legacyLines: legacy04.split('\n').filter(Boolean).length, legacyExists: true, note: '04 按授权重录，与旧版不同为预期' }

// ---- 与既有度量库交叉核对 ----
const lib = await import('../lib/golden-metrics.mjs')
const libMetrics = lib.readAllGoldenMetrics(goldenDir)
const libCompare = []
for (const f of files) {
  const m = libMetrics[f]
  libCompare.push({ file: f, frames: m.frames, libMaxGZ: m.maxGZ, libMaxGoblinHitstun: m.maxGoblinHitstun, libHpDropFrames: m.hpDropFrames, libHitstopFrames: m.hitstopFrames })
}
report.libCompare = libCompare

if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2))
const failedChecks = report.checks.filter((c) => !c.ok)
for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name}: got=${JSON.stringify(c.got)} want=${JSON.stringify(c.want)}`)
console.log(`\nlegacy: 01/02/03 sameAsHead=${['01_move_dash_turn.jsonl', '02_jump_air.jsonl', '03_combo_buffer_cancel.jsonl'].map((f) => report.legacy[f].sameAsHead).join(',')} ; 04 sameAsLegacy=${report.legacy['04'].sameAsLegacy}`)
console.log(`landFrames=${JSON.stringify(report.landFrames)}`)
console.log(`wakeFrames=${JSON.stringify(report.wakeFrames)}`)
console.log(`SUMMARY frames=${report.totals.frames} files=${report.files.length} contiguous=${report.totals.allFrameContiguous} metricChecks=${report.checks.length} failed=${failedChecks.length}`)
process.exit(failedChecks.length === 0 && report.legacy['04'].legacyExists ? 0 : 1)