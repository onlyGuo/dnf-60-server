// 构建产物一致性：tracked dist 是否与当前 src 可重建产物等价（按行尾归一比较）。
// 背景：Windows + core.autocrlf 下，`vite build` 会以 LF/CRLF 混合形式重写 dist，git 视为修改；
// 归一化行尾后内容应完全一致。该测试是 t20「dist 与源码一致」的回归门。
// 若 packages 未安装（vite 缺失），测试标记 skip 并说明。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB_CLIENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST_DIR = path.join(WEB_CLIENT_DIR, 'dist')
const VITE_BIN = path.join(WEB_CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js')

// 只忽略行尾与 CR 残留（vite 处理 CRLF 源模板时会在 index.html 中留下 \r\r\n），其余字节必须一致
const normalizeEol = (buf) => buf.toString('latin1').replace(/\r/g, '')
const listFiles = (dir, prefix = '') => {
  const out = []
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    if (ent.isDirectory()) out.push(...listFiles(path.join(dir, ent.name), rel))
    else out.push(rel)
  }
  return out.sort()
}

test('dist 关键资源与 public 源一致（wasm 二进制 / wasm_exec.js）', () => {
  for (const rel of ['wasm/core.wasm', 'wasm/wasm_exec.js']) {
    const a = fs.readFileSync(path.join(WEB_CLIENT_DIR, 'public', rel))
    const b = fs.readFileSync(path.join(DIST_DIR, rel))
    assert.equal(a.length, b.length, `${rel} 大小不一致`)
    assert.ok(a.equals(b), `${rel} 内容不一致：dist 未同步 public/wasm，请重新 npm run build 或复制 wasm`)
  }
})

test('dist/index.html 引用的入口资源均存在', () => {
  const html = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8')
  const refs = [
    ...html.matchAll(/src="\.\/(assets\/[^"]+)"/g),
    ...html.matchAll(/href="\.\/(assets\/[^"]+)"/g),
  ].map((m) => m[1])
  assert.ok(refs.length >= 2, `dist/index.html 应至少引用 js+css 两个入口，实际=${refs.join(',')}`)
  for (const rel of refs) {
    assert.ok(fs.existsSync(path.join(DIST_DIR, rel)), `dist/index.html 引用的 ${rel} 不存在`)
  }
  assert.match(html, /id="game-canvas"/)
  assert.match(html, /id="login-overlay"/)
})

test('dist 与当前 src 重建产物等价（行尾归一后逐文件一致）', (t) => {
  if (!fs.existsSync(VITE_BIN)) {
    t.skip(`未安装 vite（缺 ${VITE_BIN}），跳过重建对比；先执行 npm ci`)
    return
  }
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'dnf-dist-consistency-'))
  try {
    const res = spawnSync(process.execPath, [VITE_BIN, 'build', '--outDir', tmpOut, '--emptyOutDir'], {
      cwd: WEB_CLIENT_DIR,
      encoding: 'utf8',
      timeout: 180000,
      env: { ...process.env, NO_COLOR: '1' },
    })
    assert.equal(res.status, 0, `vite build 失败\n${res.stdout}\n${res.stderr}`)

    const builtFiles = listFiles(tmpOut)
    const trackedFiles = listFiles(DIST_DIR)
    assert.deepEqual(builtFiles, trackedFiles, '重建产物文件清单与 tracked dist 不一致')

    const mismatched = []
    for (const rel of builtFiles) {
      const a = fs.readFileSync(path.join(tmpOut, rel))
      const b = fs.readFileSync(path.join(DIST_DIR, rel))
      if (normalizeEol(a) !== normalizeEol(b)) mismatched.push(rel)
    }
    assert.deepEqual(mismatched, [], `以下文件重建后与 tracked dist 内容不一致（需重新 npm run build 并提交 dist）：${mismatched.join(', ')}`)
  } finally {
    try {
      fs.rmSync(tmpOut, { recursive: true, force: true })
    } catch {
      // 清理失败不影响结论
    }
  }
})
