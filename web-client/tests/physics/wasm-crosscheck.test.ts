// 线 A 跨内核一致性对拍：TS 纯函数（src/data/physicsProfile.ts） vs Go 内核（core/sim/profile.go 经 core.wasm 的 physicsProbe）。
// 两者读同一份 profile（core/sim/profiles/ch12.* 与 src/data/profiles/ch12.* 字节一致），公式结果必须逐项相等。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/wasm-crosscheck.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PHYSICS_PROFILE,
  computeMoveVelocity,
  getMoveSpeedRate,
  moveAttrScale,
  computeHitReaction,
  bounceHorizontal,
  standUpInvincibleTicks,
  stepMonsterHurtTick,
} from '../../src/data/physicsProfile'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '..', '..')

const probeSrc = [
  "import fs from 'node:fs'",
  "import path from 'node:path'",
  'const root = process.env.DNF_WEB_CLIENT_DIR',
  ";(0, eval)(fs.readFileSync(path.join(root, 'public/wasm/wasm_exec.js'), 'utf8'))",
  'const go = new globalThis.Go()',
  "const bytes = fs.readFileSync(path.join(root, 'public/wasm/core.wasm'))",
  'const { instance } = await WebAssembly.instantiate(bytes, go.importObject)',
  'void go.run(instance)',
  'await new Promise((r) => setTimeout(r, 20))',
  'const api = globalThis.DnfCore',
  'const out = []',
  'for (const a of JSON.parse(process.env.DNF_PROBE_ARGS)) {',
  "  out.push(JSON.parse(api.physicsProbe(JSON.stringify(a))))",
  '}',
  'process.stdout.write(JSON.stringify(out))',
  'process.exit(0)',
].join('\n')

function runProbes(args: unknown[]): Array<Record<string, unknown>> {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', probeSrc], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, DNF_WEB_CLIENT_DIR: WEB_ROOT, DNF_PROBE_ARGS: JSON.stringify(args) },
  })
  assert.equal(res.status, 0, `wasm probe 进程失败：${res.stderr || res.stdout}`)
  return JSON.parse(res.stdout) as Array<Record<string, unknown>>
}

test('跨内核一致性：Go physicsProbe 与 TS 纯函数逐项相等（hit/move/bounce/rate/attr/invuln）', () => {
  const prof = DEFAULT_PHYSICS_PROFILE
  const hitCases: Array<{ reactionClass: number; hitStopRaw: number; hitRecovery: number; mode: 'pve' | 'pvp'; forceZeroMove?: number; reactionMarker?: number; explicitDelay?: number }> = [
    { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' },
    { reactionClass: 2, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2000, mode: 'pve' },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 4000, mode: 'pve' },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve', forceZeroMove: 1 },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve', reactionMarker: -1 },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 250, mode: 'pve', explicitDelay: 257 },
    { reactionClass: 3, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' },
    { reactionClass: 1, hitStopRaw: 100, hitRecovery: 250, mode: 'pve' },
    { reactionClass: 1, hitStopRaw: 60, hitRecovery: 250, mode: 'pvp' },
    { reactionClass: 0, hitStopRaw: 60, hitRecovery: 2999, mode: 'pvp' },
  ]
  const moveCases: Array<{ dx: number; dy: number; mode: string; rate0: number; rate1: number; attrScale: number }> = [
    { dx: 1, dy: 0, mode: 'walk', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 1, mode: 'walk', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: -1, dy: 1, mode: 'walk', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 0, dy: 1, mode: 'walk', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 0, mode: 'dash', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 1, mode: 'dash', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 0, dy: 1, mode: 'dash', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 0, mode: 'air', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 1, mode: 'air', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 0, dy: 1, mode: 'air', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 1, mode: 'dashJump', rate0: 1, rate1: 1, attrScale: 1 },
    { dx: 1, dy: 0, mode: 'walk', rate0: 1, rate1: 1, attrScale: 0.85 },
    { dx: 1, dy: 1, mode: 'dash', rate0: 1.25, rate1: 1.5, attrScale: 0.85 },
  ]

  const args: unknown[] = [
    ...hitCases.map((h) => ({ kind: 'hit', hit: { ...h, forceZeroMove: h.forceZeroMove ?? 0, reactionMarker: h.reactionMarker ?? 0, explicitDelay: h.explicitDelay ?? 0 } })),
    ...moveCases.map((m) => ({ kind: 'move', move: m })),
    ...([400, -400, 333, 0] as number[]).map((vx) => ({ kind: 'bounce', vx })),
    { kind: 'rate' },
    { kind: 'rate', slots: { '0': new Array(25).fill(0.01), '1': new Array(25).fill(0.02) } },
    { kind: 'attr', vx: 850 },
    { kind: 'attr', vx: 0 },
    { kind: 'invuln', mode: 'pve' },
    { kind: 'invuln', mode: 'pvp' },
  ]
  const got = runProbes(args)
  let i = 0

  for (const h of hitCases) {
    const g = got[i++]
    const ts = computeHitReaction(prof, {
      reactionClass: h.reactionClass,
      forceZeroMove: h.forceZeroMove ?? 0,
      reactionMarker: h.reactionMarker ?? 0,
      hitStopRaw: h.hitStopRaw,
      hitRecovery: h.hitRecovery,
      explicitDelayMs: h.explicitDelay ?? 0,
      mode: h.mode,
    })
    assert.equal(g.kind, 'hit')
    assert.equal(g.error, undefined, JSON.stringify(g))
    assert.equal(g.speed, ts.speed, `hit speed case ${JSON.stringify(h)}`)
    assert.equal(g.delayMs, ts.delayMs, `hit delay case ${JSON.stringify(h)}`)
    assert.equal(g.accel, ts.accel, `hit accel case ${JSON.stringify(h)}`)
    assert.equal(g.branch, ts.branch, `hit branch case ${JSON.stringify(h)}`)
    assert.equal(g.decayEnabled, ts.decayEnabled, `hit decay case ${JSON.stringify(h)}`)
    // R1-A8：reaction=3（damage except human）必须在运行时告警（sub_56CE30 未反编译，缺省未启用）；
    // 普通 reaction 1/2 不应产生告警（避免噪声）。
    if (h.reactionClass === 3) {
      assert.ok(Array.isArray(g.warnings) && (g.warnings as string[]).length > 0, 'reaction=3 必须带 warnings')
      assert.match((g.warnings as string[]).join(';'), /damage except human/)
    } else {
      assert.deepEqual(g.warnings, [], `reactionClass=${h.reactionClass} 不应有 warnings`)
    }
    assert.deepEqual(g.warnings, ts.warnings, `warnings 跨内核一致 case ${JSON.stringify(h)}`)
  }
  for (const m of moveCases) {
    const g = got[i++]
    const ts = computeMoveVelocity(prof, { dx: m.dx, dy: m.dy, mode: m.mode as 'walk' | 'dash' | 'air' | 'dashJump' }, m.rate0, m.rate1, m.attrScale)
    assert.equal(g.kind, 'move')
    assert.equal(g.vx, ts.vx, `move vx case ${JSON.stringify(m)}`)
    assert.equal(g.vy, ts.vy, `move vy case ${JSON.stringify(m)}`)
  }
  for (const vx of [400, -400, 333, 0]) {
    const g = got[i++]
    assert.equal(g.kind, 'bounce')
    assert.equal(g.bounce, bounceHorizontal(vx, prof.hit.bounceFactor), `bounce vx=${vx}`)
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'rate')
    assert.equal(g.rate, getMoveSpeedRate(null, 0))
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'rate')
    assert.ok(Math.abs((g.rate as number) - 1.25) < 1e-9, `rate=${g.rate}`)
    assert.ok(Math.abs(getMoveSpeedRate([new Array(25).fill(0.01), new Array(25).fill(0.02)], 0) - (g.rate as number)) < 1e-12)
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'attr')
    assert.equal(g.attrScale, moveAttrScale(850, prof.movement.speedRateScale))
    assert.ok(Math.abs((g.attrScale as number) - 0.85) < 1e-12)
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'attr')
    assert.equal(g.attrScale, 1, 'attr<=0 → 1.0（未收属性包不启用倍率）')
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'invuln')
    assert.equal(g.invulnTicks, standUpInvincibleTicks(prof, 'pve'))
    assert.equal(g.invulnTicks, 30)
  }
  {
    const g = got[i++]
    assert.equal(g.kind, 'invuln')
    assert.equal(g.invulnTicks, standUpInvincibleTicks(prof, 'pvp'))
    assert.equal(g.invulnTicks, 42)
  }
  assert.equal(i, got.length)
})

test('跨内核一致性：wasm init 注入 ch5 draft（engine=null）→ ok:false + mode=pvf-only（禁止套用 A12）', () => {
  const src = [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    'const root = process.env.DNF_WEB_CLIENT_DIR',
    ";(0, eval)(fs.readFileSync(path.join(root, 'public/wasm/wasm_exec.js'), 'utf8'))",
    'const go = new globalThis.Go()',
    "const bytes = fs.readFileSync(path.join(root, 'public/wasm/core.wasm'))",
    'const { instance } = await WebAssembly.instantiate(bytes, go.importObject)',
    'void go.run(instance)',
    'await new Promise((r) => setTimeout(r, 20))',
    'const api = globalThis.DnfCore',
    "const core = fs.readFileSync(path.join(root, 'tests/core.json'), 'utf8')",
    "const ch5 = fs.readFileSync(path.join(root, 'src/data/profiles/ch5.profile.json'), 'utf8')",
    "const ch12 = fs.readFileSync(path.join(root, 'src/data/profiles/ch12.profile.json'), 'utf8')",
    "const lineA = fs.readFileSync(path.join(root, 'src/data/profiles/ch12.lineA.json'), 'utf8')",
    'const out = { ch5: api.init(core, ch5), ch12: api.init(core, ch12, lineA) }',
    'process.stdout.write(JSON.stringify(out))',
    'process.exit(0)',
  ].join('\n')
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', src], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, DNF_WEB_CLIENT_DIR: WEB_ROOT },
  })
  assert.equal(res.status, 0, res.stderr || res.stdout)
  const out = JSON.parse(res.stdout) as { ch5: { ok: boolean; mode?: string }; ch12: { ok: boolean; tickHz?: number } }
  assert.equal(out.ch5.ok, false, 'ch5 engine=null 不得初始化成功（不得套用 A12 常量）')
  assert.equal(out.ch5.mode, 'pvf-only')
  assert.equal(out.ch12.ok, true, 'ch12 profile 注入应成功')
  assert.equal(out.ch12.tickHz, 60)
})

test('跨内核一致性：受击-倒地逐帧对拍（Go wasm step 重放 golden 04 输入轨迹 vs TS stepMonsterHurtTick 同轨迹）', () => {
  // Go 侧：wasm init(tests/core.json) → 按 golden 04 的 input 列逐帧 step → 输出 goblin 每帧快照（state/xf/zf/vx/vz）。
  // TS 侧：从 118 帧（attack3 命中后）状态出发，用 stepMonsters 实际调用的纯函数 stepMonsterHurtTick 逐 tick 推进，
  // 与 Go 轨迹逐帧比对（119..190 帧：浮空 hit → 141 落地 down → 183 起身 idle）。
  const src = [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    'const root = process.env.DNF_WEB_CLIENT_DIR',
    ";(0, eval)(fs.readFileSync(path.join(root, 'public/wasm/wasm_exec.js'), 'utf8'))",
    'const go = new globalThis.Go()',
    'const bytes = fs.readFileSync(path.join(root, "public/wasm/core.wasm"))',
    'const { instance } = await WebAssembly.instantiate(bytes, go.importObject)',
    'void go.run(instance)',
    'await new Promise((r) => setTimeout(r, 20))',
    'const api = globalThis.DnfCore',
    "const core = fs.readFileSync(path.join(root, 'tests/core.json'), 'utf8')",
    'const init = api.init(core)',
    "const rows = fs.readFileSync(path.join(root, 'tests/golden/04_hit_hitstop_juggle.jsonl'), 'utf8').split(/\\r?\\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))",
    'const out = []',
    'for (let f = 1; f <= 190; f++) {',
    '  const snap = JSON.parse(api.step(rows[f - 1].input))',
    '  out.push({ f, state: snap.goblin.state, xf: snap.goblin.xf, zf: snap.goblin.zf, vx: snap.goblin.vx, vz: snap.goblin.vz })',
    '}',
    'process.stdout.write(JSON.stringify({ init, frames: out }))',
    'process.exit(0)',
  ].join('\n')
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', src], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, DNF_WEB_CLIENT_DIR: WEB_ROOT },
  })
  assert.equal(res.status, 0, res.stderr || res.stdout)
  const out = JSON.parse(res.stdout) as { init: { ok: boolean }; frames: Array<{ f: number; state: string; xf: number; zf: number; vx: number; vz: number }> }
  assert.equal(out.init.ok, true)
  const prof = DEFAULT_PHYSICS_PROFILE
  const g118 = out.frames[117]
  assert.equal(g118.state, 'hit')
  const hr = computeHitReaction(prof, { reactionClass: 2, hitStopRaw: 60, hitRecovery: 250, mode: 'pve' })
  let st = {
    state: 'hit' as 'hit' | 'down' | 'idle',
    x: g118.xf,
    z: g118.zf,
    vx: g118.vx,
    vz: g118.vz,
    accel: hr.accel,
    grounded: false,
    hitstunTicks: Math.ceil(hr.delayMs / (1000 / prof.tickHz)),
    downTicks: 0,
  }
  const r3 = (v: number): number => Math.round(v * 1000) / 1000
  for (let f = 119; f <= 190; f++) {
    const res2 = stepMonsterHurtTick(prof, {
      state: st.state === 'idle' ? 'down' : st.state,
      x: st.x,
      z: st.z,
      vx: st.vx,
      vz: st.vz,
      accel: st.accel,
      grounded: st.grounded,
      hitstunTicks: st.hitstunTicks,
      downTicks: st.downTicks,
    })
    st = {
      state: res2.state,
      x: res2.x,
      z: res2.z,
      vx: res2.vx,
      vz: res2.vz,
      accel: res2.accel,
      grounded: res2.grounded,
      hitstunTicks: res2.hitstunTicks,
      downTicks: res2.downTicks,
    }
    const g = out.frames[f - 1]
    assert.equal(st.state, g.state, `f=${f} state`)
    assert.equal(r3(st.x), g.xf, `f=${f} xf`)
    assert.equal(r3(st.z), g.zf, `f=${f} zf`)
    assert.equal(r3(st.vx), g.vx, `f=${f} vx`)
    assert.equal(r3(st.vz), g.vz, `f=${f} vz`)
  }
})

test('R2-A6 wasm World.Reset 清空 Warnings/warnSeen：重放后 warnings() 非空 → reset() → [] → 再次重放可重新告警', () => {
  // 构造 width=0 的 core.json 触发 Go hurtBox 的「mob width 缺失」去重告警；重放 golden 04 的前 90 帧（含命中帧 79）。
  const src = [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    'const root = process.env.DNF_WEB_CLIENT_DIR',
    ";(0, eval)(fs.readFileSync(path.join(root, 'public/wasm/wasm_exec.js'), 'utf8'))",
    'const go = new globalThis.Go()',
    'const bytes = fs.readFileSync(path.join(root, "public/wasm/core.wasm"))',
    'const { instance } = await WebAssembly.instantiate(bytes, go.importObject)',
    'void go.run(instance)',
    'await new Promise((r) => setTimeout(r, 20))',
    'const api = globalThis.DnfCore',
    "const core = JSON.parse(fs.readFileSync(path.join(root, 'tests/core.json'), 'utf8'))",
    'core.goblin.width = 0',
    'const init = api.init(JSON.stringify(core))',
    "const rows = fs.readFileSync(path.join(root, 'tests/golden/04_hit_hitstop_juggle.jsonl'), 'utf8').split(/\\r?\\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))",
    'const play = (n) => { for (let f = 1; f <= n; f++) api.step(rows[f - 1].input) }',
    'const w = () => JSON.parse(api.warnings())',
    'play(90)',
    'const w1 = w()',
    'api.reset()',
    'const w2 = w()',
    'play(90)',
    'const w3 = w()',
    'api.reset()',
    'const w4 = w()',
    'process.stdout.write(JSON.stringify({ init, w1, w2, w3, w4 }))',
    'process.exit(0)',
  ].join('\n')
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', src], {
    cwd: WEB_ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, DNF_WEB_CLIENT_DIR: WEB_ROOT },
  })
  assert.equal(res.status, 0, res.stderr || res.stdout)
  const out = JSON.parse(res.stdout) as { init: { ok: boolean }; w1: string[]; w2: string[]; w3: string[]; w4: string[] }
  assert.equal(out.init.ok, true)
  assert.ok(out.w1.length > 0 && out.w1.some((m) => m.includes('mob width 缺失')), `重放应触发 width 缺失告警：${JSON.stringify(out.w1)}`)
  assert.deepEqual(out.w2, [], 'Reset 后 warnings() 必须为空（R2-A6：Warnings 清空）')
  assert.ok(out.w3.length > 0, 'Reset 后再次重放应重新产生告警（warnSeen 也已清空，去重表不跨局残留）')
  assert.deepEqual(out.w3, out.w1, '两次（各自 Reset 后）重放的告警集合一致')
  assert.deepEqual(out.w4, [], '再次 Reset 后仍为空')
})