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

const coreJson = fs.readFileSync(path.join(root, 'tests', 'core.json'), 'utf-8')
const initRes = globalThis.DnfCore.init(coreJson)
if (!initRes.ok) {
  console.error('FAIL init:', initRes)
  process.exit(1)
}

const goldenDir = path.join(root, 'tests', 'golden')
// 线 A（R2-A8）：递归 tests/golden/**/*.jsonl，子目录（如 line-a/05_wakeup_invuln.jsonl）同样纳入自动对拍；
// 打印名用相对 goldenDir 的 POSIX 路径（顶层文件保持裸文件名，兼容既有 stdout 约定）。
// legacy/ 是 pre-t12 历史快照（旧公式，只作对照留存，不是当前基准）→ 不纳入对拍。
function listGoldenFiles(dir, rel = '') {
  const out = []
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const e of entries) {
    const childRel = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (e.name.toLowerCase() === 'legacy') continue
      out.push(...listGoldenFiles(path.join(dir, e.name), childRel))
    } else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(childRel)
  }
  return out
}
const files = listGoldenFiles(goldenDir).sort()
let total = 0
let allOk = true
for (const f of files) {
  const txt = fs.readFileSync(path.join(goldenDir, ...f.split('/')), 'utf-8')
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
