// t44 阶段 A：独立解码 analysis/e2e-run2/raw/ws-full.jsonl 原始 base64 payload，验证 0:29 重访 8 字节帧与 1:48/1:40 收尾。
// 帧格式（A12 下行，见 src/a12Client.ts drainFrames）：u8 cls + u16 id(LE) + u32 total(LE) + 模糊包体。
// A12 去模糊：deobfuscate(x) = ((x >> 2) | (x << 6)) ^ 0xB5；cls=0 通知按 total 截断（wire 可能多 4 字节尾零）。
// 上行 1:x：u8 cls=1 + u16 id + u32 total + u32 crc + u16 seq + AES 密文（本脚本只列头，不猜密文）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(__dirname, '..', '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]
const fullPath = path.join(repo, 'analysis', 'e2e-run2', 'raw', 'ws-full.jsonl')
const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
const deob = (b) => Uint8Array.from(b, (x) => ((((x >> 2) | (x << 6)) & 0xff) ^ 0xb5))
const results = []
let capture = null
for (const r of lines) {
  if (r.kind === 'capture.start') { capture = r; continue }
  if (r.kind === 'capture.stop') { results.push({ ...r, note: 'capture.stop' }); continue }
  if (!r.payloadData) continue
  const raw = Buffer.from(r.payloadData, 'base64')
  if (r.kind === 'ws.recv') {
    let o = 0
    while (o + 7 <= raw.length) {
      const cls = raw[o]
      const id = raw.readUInt16LE(o + 1)
      const total = raw.readUInt32LE(o + 3)
      if (total < 7 || o + total > raw.length) break
      const body = raw.subarray(o + 7, o + total)
      const plain = deob(body)
      results.push({ kind: 'ws.recv', t: r.t, cls, id, total, bodyLen: body.length, wireHex: raw.subarray(o, o + total).toString('hex'), plainHex: Buffer.from(plain).toString('hex') })
      o += total
    }
    continue
  }
  if (r.kind === 'ws.sent') {
    if (raw.length >= 13) {
      results.push({ kind: 'ws.sent', t: r.t, cls: raw[0], id: raw.readUInt16LE(1), total: raw.readUInt32LE(3), crc: raw.readUInt32LE(7), seq: raw.readUInt16LE(11), encLen: raw.length - 13, headerHex: raw.subarray(0, 13).toString('hex') })
    } else {
      results.push({ kind: 'ws.sent', t: r.t, bytes: raw.length, note: 'short frame' })
    }
  }
}
const recv029 = results.filter((x) => x.kind === 'ws.recv' && x.cls === 0 && x.id === 29)
const recv029check = recv029.map((x) => ({ plainHex: x.plainHex, bytes: x.plainHex.length / 2, x: parseInt(x.plainHex.slice(0, 2), 16), y: parseInt(x.plainHex.slice(2, 4), 16), seed: parseInt(x.plainHex.slice(4, 12), 16), hell: parseInt(x.plainHex.slice(12, 14), 16), mode: parseInt(x.plainHex.slice(14, 16), 16) }))
const sentIds = results.filter((x) => x.kind === 'ws.sent').map((x) => `${x.cls}:${x.id}`)
const out = { captureStart: capture, frames: results, recv029: recv029check, sentIds, has148sent: sentIds.includes('1:48'), has140sent: sentIds.includes('1:40') }
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))