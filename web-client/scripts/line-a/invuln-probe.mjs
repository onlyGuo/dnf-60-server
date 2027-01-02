// 线 A 独立验证：Go 内核（wasm）起身无敌是否真的拦截命中。
// 做法：重放 golden 04 前 118 帧（第三击命中、石像开始倒地滑行），随后让玩家走近，
// 在石像起身帧（golden 04 第 183 帧）之后的无敌窗口（500ms=30 tick）内再次出 attack1，
// 观察 goblin.hp 是否下降。若下降 → InvulnTicks 只被设置/递减，未在命中检测处消费。
// 用法：node web-client/scripts/line-a/invuln-probe.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const wasmExecSrc = fs.readFileSync(path.join(root, 'public', 'wasm', 'wasm_exec.js'), 'utf8')
;(0, eval)(wasmExecSrc)
const go = new globalThis.Go()
const wasmBytes = fs.readFileSync(path.join(root, 'public', 'wasm', 'core.wasm'))
const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject)
void go.run(instance)
await new Promise((r) => setTimeout(r, 30))
const DnfCore = globalThis.DnfCore
const coreJson = fs.readFileSync(path.join(root, 'tests', 'core.json'), 'utf8')
const initRes = DnfCore.init(coreJson)
if (!initRes.ok) { console.error('init failed', initRes); process.exit(1) }

const rows = fs.readFileSync(path.join(root, 'tests', 'golden', '04_hit_hitstop_juggle.jsonl'), 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))
const INPUT_RIGHT = 2
const INPUT_ATTACK = 32
const trace = []
let snap = null
for (let f = 1; f <= 230; f++) {
  let inp = rows[f - 1] ? rows[f - 1].input : 0
  // 119..182 帧：让玩家走到石像身前；184 帧：出 attack1（此时石像刚起身数帧，处于 30 tick 无敌窗口内）
  if (f >= 119 && f <= 182) inp = INPUT_RIGHT
  if (f === 184) inp = INPUT_ATTACK
  if (f > 184) inp = 0
  snap = JSON.parse(DnfCore.step(inp))
  if (f >= 178 && f <= 226) trace.push({ frame: f, input: inp, px: snap.player.xf, pstate: snap.player.state, gx: snap.goblin.xf, gstate: snap.goblin.state, ghp: snap.goblin.hp, ghitstun: snap.goblin.hitstun, nevents: (snap.events || []).length })
}
const wake = trace.find((t) => t.frame === 183)
const after = trace.filter((t) => t.frame > 183)
const hpDropAfterWake = after.filter((t, i) => t.ghp < (i === 0 ? wake.ghp : after[i - 1].ghp))
const out = {
  note: 'Go 内核（wasm）起身后无敌窗口内再次攻击：若 hpDropAfterWake 非空，则无敌未拦截命中',
  wake,
  hpDropAfterWake,
  trace,
  verdict: hpDropAfterWake.length > 0 ? 'GAP: Go 内核起身无敌未拦截命中（InvulnTicks 仅递减，未在 Step 的命中判定/applyPlayerHit 中消费）' : 'OK: Go 内核在无敌窗口内拦截了命中',
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2))
console.log('wake@183:', JSON.stringify(wake))
for (const t of trace.filter((x) => x.frame >= 183 && x.frame <= 200)) console.log(JSON.stringify(t))
console.log('hpDropAfterWake:', JSON.stringify(hpDropAfterWake))
console.log(out.verdict)
process.exit(hpDropAfterWake.length > 0 ? 2 : 0)