// WASM golden 对拍（node:test 包装）：通过子进程加载 core.wasm 并逐帧重放 4 个 golden。
// 用子进程是因为 Go wasm 入口以 select{} 常驻（wasm_diff_runner 自行 process.exit），
// 若在本进程直接加载会让测试运行器不退出。
// 运行：node --test web-client/tests/baseline/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB_CLIENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('WASM golden 对拍：递归 tests/golden/**/*.jsonl → 5 文件 1140 帧 0 diff（npm run test:wasm 的底层 runner，含 line-a/05_wakeup_invuln.jsonl）', () => {
  const res = spawnSync(process.execPath, ['tools/wasm_diff_runner.mjs'], {
    cwd: WEB_CLIENT_DIR,
    encoding: 'utf8',
    timeout: 180000,
  })
  const out = `${res.stdout || ''}${res.stderr || ''}`
  assert.equal(res.status, 0, `wasm_diff_runner 退出码 ${res.status}\n${out}`)
  for (const name of [
    '01_move_dash_turn.jsonl',
    '02_jump_air.jsonl',
    '03_combo_buffer_cancel.jsonl',
    '04_hit_hitstop_juggle.jsonl',
    'line-a/05_wakeup_invuln.jsonl',
  ]) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(out, new RegExp(`PASS WASM ${esc} \\(\\d+ frames, 0 diff\\)`), `缺少 ${name} PASS 行\n${out}`)
  }
  assert.match(out, /ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native/, out)
})

test('WASM 入口：DnfCore 导出的对拍/解密接口存在（加载成功）', () => {
  // 复用 runner 的 stdout 约定：它只在加载失败时退出 1；此处通过单独一次性脚本直接检查 API 形状
  const probe = [
    "import fs from 'node:fs'",
    "import path from 'node:path'",
    "const root = process.env.DNF_WEB_CLIENT_DIR",
    ";(0, eval)(fs.readFileSync(path.join(root, 'public/wasm/wasm_exec.js'), 'utf8'))",
    "const go = new globalThis.Go()",
    "const bytes = fs.readFileSync(path.join(root, 'public/wasm/core.wasm'))",
    "const { instance } = await WebAssembly.instantiate(bytes, go.importObject)",
    "go.run(instance)",
    "await new Promise((r) => setTimeout(r, 50))",
    "const api = globalThis.DnfCore",
    "const names = api ? Object.keys(api).sort() : []",
    "const init = api ? api.init(fs.readFileSync(path.join(root, 'tests/core.json'), 'utf8')) : null",
    "const snap = api ? api.snapshot() : ''",
    "console.log(JSON.stringify({ names, init, snapLen: snap.length }))",
    'process.exit(0)',
  ].join('\n')
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: WEB_CLIENT_DIR,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, DNF_WEB_CLIENT_DIR: WEB_CLIENT_DIR },
  })
  const out = `${res.stdout || ''}${res.stderr || ''}`
  assert.equal(res.status, 0, out)
  let parsed
  try {
    parsed = JSON.parse(out.trim().split(/\r?\n/).pop())
  } catch {
    assert.fail(`无法解析 wasm 接口探测输出：${out}`)
  }
  assert.equal(parsed.init.ok, true, JSON.stringify(parsed.init))
  assert.equal(parsed.init.tickHz, 60)
  for (const name of ['init', 'reset', 'step', 'snapshot', 'replayGolden', 'aesEncrypt', 'aesDecrypt', 'zlibDecompress', 'obfuscate', 'deobfuscate', 'checksum']) {
    assert.ok(parsed.names.includes(name), `DnfCore 缺少导出 ${name}，实际：${parsed.names.join(',')}`)
  }
  assert.ok(parsed.snapLen > 100, 'snapshot() 应返回非空 JSON')
})
