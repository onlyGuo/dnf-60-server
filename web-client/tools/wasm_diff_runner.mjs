import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

// Load Go's official wasm_exec.js shim
const wasmExecPath = path.join(root, 'public', 'wasm', 'wasm_exec.js')
const wasmExecSrc = fs.readFileSync(wasmExecPath, 'utf-8')
;(0, eval)(wasmExecSrc)

const go = new globalThis.Go()
const wasmBytes = fs.readFileSync(path.join(root, 'public', 'wasm', 'core.wasm'))
const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject)
go.run(instance)

// Wait a microtask for DnfCore to register
await new Promise((r) => setTimeout(r, 20))
if (!globalThis.DnfCore) {
  console.error('FAIL: DnfCore not registered by core.wasm')
  process.exit(1)
}

const coreJson = fs.readFileSync(path.join(root, 'public', 'assets', 'packs', 'core.json'), 'utf-8')
const initRes = globalThis.DnfCore.init(coreJson)
if (!initRes.ok) {
  console.error('FAIL init:', initRes)
  process.exit(1)
}

const goldenDir = path.join(root, 'tests', 'golden')
const files = fs.readdirSync(goldenDir).filter((f) => f.endsWith('.jsonl')).sort()
let total = 0
let allOk = true
for (const f of files) {
  const txt = fs.readFileSync(path.join(goldenDir, f), 'utf-8')
  const res = globalThis.DnfCore.replayGolden(txt)
  if (!res.ok) {
    console.error(`FAIL WASM ${f} frame=${res.frame}\n  want: ${res.want}\n  got : ${res.got}`)
    allOk = false
  } else {
    total += res.frames
    console.log(`PASS WASM ${f} (${res.frames} frames, 0 diff)`)
  }
}
if (!allOk) process.exit(1)
console.log(`ALL WASM GOLDEN PASSED: ${files.length} files, ${total} frames, 100% bit-exact vs native`)
process.exit(0)
