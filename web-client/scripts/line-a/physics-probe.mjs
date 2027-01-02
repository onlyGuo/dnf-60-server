// 线 A 独立验证探针：加载 core.wasm 的 physicsProbe，用真实 profile 复算 PC 实证公式，
// 并与 docs/reverse/motion-physics.md §5.2/§5.3 的期望值逐项比对（只读产品代码，不改任何文件）。
// 用法：node web-client/scripts/line-a/physics-probe.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..', '..')
const args = process.argv.slice(2)
let jsonOut = ''
for (let i = 0; i < args.length; i++) if (args[i] === '--json') jsonOut = args[++i]

const profileJson = fs.readFileSync(path.join(root, 'src', 'data', 'profiles', 'ch12.profile.json'), 'utf8')
const lineAJson = fs.readFileSync(path.join(root, 'src', 'data', 'profiles', 'ch12.lineA.json'), 'utf8')

const wasmExecSrc = fs.readFileSync(path.join(root, 'public', 'wasm', 'wasm_exec.js'), 'utf8')
;(0, eval)(wasmExecSrc)
const go = new globalThis.Go()
const wasmBytes = fs.readFileSync(path.join(root, 'public', 'wasm', 'core.wasm'))
const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject)
void go.run(instance)
await new Promise((r) => setTimeout(r, 30))
if (!globalThis.DnfCore) {
  console.error('FAIL: DnfCore not registered')
  process.exit(1)
}

const results = []
const probe = (kind, extra) => {
  const res = JSON.parse(globalThis.DnfCore.physicsProbe(JSON.stringify({ profileJson, lineAJson, kind, ...extra })))
  return res
}
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  results.push({ name, got, want, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}
// 浮点比较（仅用于速率累加，IEEE754 有微小误差）；整数/字符串仍精确比较
const checkApprox = (name, got, want, eps = 1e-9) => {
  const ok = typeof got === 'number' && Math.abs(got - want) <= eps
  results.push({ name, got, want, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got=${got} want=${want}`)
}

// 受击（sub_5062F0，t1 §5.2/§5.3）：hitStopRaw=60（provisional）→ s=0.6
check('hit reaction=1 (damage) → 800 / 199ms / accel -4020', probe('hit', { hit: { reactionClass: 1, hitStopRaw: 60, hitRecovery: 0, mode: 'pve' } }).speed + '/' + probe('hit', { hit: { reactionClass: 1, hitStopRaw: 60, hitRecovery: 0, mode: 'pve' } }).delayMs + '/' + probe('hit', { hit: { reactionClass: 1, hitStopRaw: 60, hitRecovery: 0, mode: 'pve' } }).accel, '800/199/-4020')
check('hit reaction=2 (down) → 400 / 199ms / accel -2010', (() => { const r = probe('hit', { hit: { reactionClass: 2, hitStopRaw: 60, hitRecovery: 0, mode: 'pve' } }); return r.speed + '/' + r.delayMs + '/' + r.accel })(), '400/199/-2010')
check('hit else rec=250 → 400 / min(150,262)=150ms', (() => { const r = probe('hit', { hit: { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' } }); return r.speed + '/' + r.delayMs })(), '400/150')
check('hit else rec=2000 → interp=0 → delay 0', (() => { const r = probe('hit', { hit: { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2000, mode: 'pve' } }); return r.speed + '/' + r.delayMs + '/' + r.accel })(), '400/0/0')
check('hit else forceZeroMove → 0/0', (() => { const r = probe('hit', { hit: { reactionClass: 0, forceZeroMove: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' } }); return r.speed + '/' + r.delayMs + '/' + r.branch })(), '0/0/else-zero')
check('hit else reactionMarker=-1 → 0/30ms', (() => { const r = probe('hit', { hit: { reactionClass: 0, reactionMarker: -1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' } }); return r.speed + '/' + r.delayMs + '/' + r.branch })(), '0/30/else-minus1')
check('hit explicit delay override → 77ms (else)', (() => { const r = probe('hit', { hit: { reactionClass: 0, explicitDelay: 77, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' } }); return r.delayMs })(), 77)
check('hit reaction=3 → else 分支 + warning', (() => { const r = probe('hit', { hit: { reactionClass: 3, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' } }); return r.branch + '/' + (r.warnings && r.warnings.length > 0) })(), 'else-base/true')

// 移动（t1 §1.2/§2/§3）：walk 143/119/114/95；dash 286/238/136/114；air 143,57；dashJump 286,0
const mv = (dx, dy, mode, attr = 1) => { const r = probe('move', { move: { dx, dy, mode, rate0: 1, rate1: 1, attrScale: attr } }); return r.vx + '/' + r.vy }
check('move walk right', mv(1, 0, 'walk'), '143/0')
check('move walk slant (right+down)', mv(1, 1, 'walk'), '119/95')
check('move walk down', mv(0, 1, 'walk'), '0/114')
check('move dash right', mv(1, 0, 'dash'), '286/0')
check('move dash slant', mv(1, -1, 'dash'), '238/-114')
check('move air right (X未折半,Y=57)', mv(1, 0, 'air'), '143/0')
check('move air slant', mv(1, 1, 'air'), '119/47')
check('move dashJump right', mv(1, 1, 'dashJump'), '286/0')
check('move walk right with attr=850*0.001→0.85', mv(1, 0, 'walk', 850 * 0.001), '121.55/0')

// 反弹（t1 §7）：trunc(vx × -0.2)
check('bounce 400 → -80', probe('bounce', { vx: 400 }).bounce, -80)
check('bounce -400 → 80', probe('bounce', { vx: -400 }).bounce, 80)
check('bounce 333 → -66', probe('bounce', { vx: 333 }).bounce, -66)

// 两段缩放（t1 §2.1）：25 槽累加不 clamp；attr=850 → 0.85
// 层 A：1.0 + Σ slots[0..24]；不 clamp（speedRateMax=1.0 仅保留字段）。25 槽各 0.01 → 1.25；各 0.2 → 6.0 仍不截断。
checkApprox('rate 25 slots 0.01 → 1.25', probe('rate', { slots: { '0': Array.from({ length: 25 }, () => 0.01) } }).rate, 1.25)
checkApprox('rate 25 slots 0.2 → 6.0 (不 clamp 到 speedRateMax=1.0)', probe('rate', { slots: { '0': Array.from({ length: 25 }, () => 0.2) } }).rate, 6.0)
check('attr 850 → 0.85', probe('attr', { vx: 850 }).attrScale, 0.85)
check('invuln pve 500ms → 30 ticks', probe('invuln', { mode: 'pve' }).invulnTicks, 30)
check('invuln pvp 700ms → 42 ticks', probe('invuln', { mode: 'pvp' }).invulnTicks, 42)

// 版本配置：ch5 engine=null 必须拒绝（不套 A12 常量）
const ch5 = fs.readFileSync(path.join(root, 'src', 'data', 'profiles', 'ch5.profile.json'), 'utf8')
const ch5Res = JSON.parse(globalThis.DnfCore.physicsProbe(JSON.stringify({ profileJson: ch5, lineAJson: '', kind: 'hit', hit: { reactionClass: 1, hitStopRaw: 60, hitRecovery: 0, mode: 'pve' } })))
check('ch5 engine=null → probe error (pvf-only, 不沿用 A12)', !!ch5Res.error, true)

const failed = results.filter((r) => !r.ok)
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`)
process.exit(failed.length === 0 ? 0 : 1)
