// 独立复核（线 B / t15）：.ani 全量回放。
// 读取 dump-a12-anis.py 产出的二进制流（path/data），用线 B 修正后的 pvfFormat.parseBinaryAni
// 解析并与 t5 导出的 analysis/pvf/ani.json 对拍（帧数/时长/图片/loop/shadow/攻击框/伤害框/逐帧关键字段）。
// 用法：node scripts/line-b/replay-ani.mjs --bin <a12-anis.bin> --t5 <analysis/pvf/ani.json> --json <out.json>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBinaryAni } from '../../src/pvfFormat.ts'
import { parseAniScript, summarizeAni } from '../../src/data-pvf/aniParser.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const wc = path.resolve(here, '..', '..')
const root = path.resolve(wc, '..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d }
const binPath = opt('--bin', path.join(root, 'docs', 'verify', 'line-b', 'evidence', 'a12-anis.bin'))
const t5Path = opt('--t5', path.join(root, 'analysis', 'pvf', 'ani.json'))
const jsonOut = opt('--json', path.join(root, 'docs', 'verify', 'line-b', 'evidence', 'replay-ani.json'))

const t5 = JSON.parse(fs.readFileSync(t5Path, 'utf8'))
const t5Files = t5.files || {}
const buf = fs.readFileSync(binPath)
const report = {
  generatedAt: new Date().toISOString(), node: process.version,
  sources: { bin: path.relative(root, binPath), t5: path.relative(root, t5Path) },
  total: 0, parsed: 0, threw: 0, withDiagnostics: 0, diagnosticCount: 0,
  t5BinaryCompared: 0, t5Text: 0, t5Empty: 0, binaryMissingInT5: 0,
  mismatches: { frames: 0, totalMs: 0, images: 0, loop: 0, shadow: 0, attackBoxes: 0, damageBoxes: 0, frameFields: 0 },
  samples: {}, diagnosticsTop: {},
}

const num = (v, d) => (typeof v === 'number' ? v : d)
const bool = (v, d) => (typeof v === 'boolean' ? v : d)
const arr = (v) => (Array.isArray(v) ? v : [])
const boxCnt = (frames, key) => frames.reduce((a, f) => a + arr(f[key]).length, 0)
// t5 ani.json 的 box 是数组 [x,y,z,w,h,d]，TS AniBox3D 是对象 {x,y,z,w,h,d}：统一成同一字符串再比。
const boxStr = (b) => (Array.isArray(b) ? b.join(',') : `${b.x},${b.y},${b.z},${b.w},${b.h},${b.d}`)

let pos = 0
let idx = 0
const diagTop = new Map()
const samples = report.samples
function note(field, detail) { report.mismatches[field]++; samples[field] = samples[field] || []; if (samples[field].length < 5) samples[field].push(detail) }

while (pos + 4 <= buf.length) {
  const pathLen = buf.readUInt32LE(pos); pos += 4
  if (pos + pathLen + 4 > buf.length) { report.truncated = pos; break }
  const p = buf.toString('utf8', pos, pos + pathLen); pos += pathLen
  const dataLen = buf.readUInt32LE(pos); pos += 4
  if (pos + dataLen > buf.length) { report.truncated = p; break }
  const data = buf.subarray(pos, pos + dataLen); pos += dataLen
  idx++
  report.total++
  const t = t5Files[p]
  let parsed
  const diag = []
  try {
    parsed = parseBinaryAni(p, data, diag)
    report.parsed++
  } catch (e) {
    report.threw++
    note('frames', { path: p, error: String(e) })
    continue
  }
  if (diag.length) { report.withDiagnostics++; for (const d of diag) { const key = d.replace(/ani\[[^\]]+\]: /, '').replace(/at \d+/, 'at N'); diagTop.set(key, (diagTop.get(key) || 0) + 1) } }
  report.diagnosticCount += diag.length
  if (!t) { report.binaryMissingInT5++; continue }
  if (t.format === 'text') { report.t5Text++; continue }
  if (t.format === 'empty') { report.t5Empty++; continue }
  report.t5BinaryCompared++
  const tFrames = arr(t.frames)
  if (parsed.frames.length !== tFrames.length) note('frames', { path: p, t5: tFrames.length, ts: parsed.frames.length })
  if (parsed.totalMs !== num(t.totalMs, 0)) note('totalMs', { path: p, t5: t.totalMs, ts: parsed.totalMs })
  if (arr(t.images).length !== parsed.images.length) note('images', { path: p, t5: arr(t.images).length, ts: parsed.images.length })
  if (bool(t.loop, false) !== parsed.loop) note('loop', { path: p, t5: t.loop, ts: parsed.loop })
  if (bool(t.shadow, false) !== parsed.shadow) note('shadow', { path: p, t5: t.shadow, ts: parsed.shadow })
  const ta = boxCnt(tFrames, 'attackBoxes'), td = boxCnt(tFrames, 'damageBoxes')
  const sa = boxCnt(parsed.frames, 'attackBoxes'), sd = boxCnt(parsed.frames, 'damageBoxes')
  if (ta !== sa) note('attackBoxes', { path: p, t5: ta, ts: sa })
  if (td !== sd) note('damageBoxes', { path: p, t5: td, ts: sd })
  if (parsed.frames.length === tFrames.length) {
    for (let i = 0; i < tFrames.length; i++) {
      const tf = tFrames[i], sf = parsed.frames[i]
      const checks = [
        ['imageIndex', tf.imageIndex, sf.imageIndex],
        ['spriteIndex', tf.spriteIndex, sf.spriteIndex],
        ['posX', tf.posX, sf.posX], ['posY', tf.posY, sf.posY],
        ['delayMs', num(tf.delayMs, 100), sf.delayMs],
        ['scaleX', num(tf.scaleX, 1), sf.scaleX], ['scaleY', num(tf.scaleY, 1), sf.scaleY],
        ['rotation', num(tf.rotation, 0), sf.rotation],
        ['r', num(tf.r, 255), sf.r], ['g', num(tf.g, 255), sf.g], ['b', num(tf.b, 255), sf.b], ['a', num(tf.a, 255), sf.a],
        ['graphicEffect', num(tf.graphicEffect, 0), sf.graphicEffect],
        ['flipH', bool(tf.flipH, false), sf.flipH], ['flipV', bool(tf.flipV, false), sf.flipV],
      ]
      let bad = false
      for (const [k, a, b] of checks) {
        if (a !== b) {
          // 分类：pvfFormat.ts 的 Math.max(16, delay) 是 HEAD 既有 web 钳制（t5 导出保留原始值，如 15）；
          // 非线 B 引入，归为 web-clamp-preexisting；其余字段差异才记为 frameFields。
          if (k === 'delayMs' && b === 16 && typeof a === 'number' && a < 16) {
            report.frameFieldClass = report.frameFieldClass || {}
            report.frameFieldClass['delayMs-web-clamp-preexisting'] = (report.frameFieldClass['delayMs-web-clamp-preexisting'] || 0) + 1
            continue
          }
          note('frameFields', { path: p, frame: i, field: k, t5: a, ts: b }); bad = true; break
        }
      }
      if (bad) break
      if (arr(tf.attackBoxes).map(boxStr).join('|') !== sf.attackBoxes.map(boxStr).join('|') || arr(tf.damageBoxes).map(boxStr).join('|') !== sf.damageBoxes.map(boxStr).join('|')) {
        note('frameFields', { path: p, frame: i, field: 'boxes' }); break
      }
    }
  }
}
report.diagnosticsTop = Object.fromEntries([...diagTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20))
report.t5Total = Object.keys(t5Files).length
report.t5Formats = Object.entries(t5Files).reduce((acc, [, v]) => { acc[v.format] = (acc[v.format] || 0) + 1; return acc }, {})
report.brief = {
  total: report.total, parsed: report.parsed, threw: report.threw,
  withDiagnostics: report.withDiagnostics, diagnosticCount: report.diagnosticCount,
  t5BinaryCompared: report.t5BinaryCompared, t5Text: report.t5Text, t5Empty: report.t5Empty, binaryMissingInT5: report.binaryMissingInT5,
  t5Total: report.t5Total, t5Formats: report.t5Formats,
  mismatches: report.mismatches, frameFieldClass: report.frameFieldClass || {}, diagnosticsTop: report.diagnosticsTop, samples: report.samples,
}
fs.mkdirSync(path.dirname(jsonOut), { recursive: true })
fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(JSON.stringify(report.brief, null, 1))
console.log(`[written] ${jsonOut}`)
