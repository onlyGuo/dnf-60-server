// RB-09 / RB-01 生产路径回归：在 Node 中加载真实 web-client/src/pvfWorker.ts（模拟 self + fetch），
// 驱动真实 initEngine：A12 manifest + 真实 Script.pvf/audio.xml → exact；结构损坏/ exe 不符 → rejected 抛错；
// 离线且无校验通过的缓存 manifest → 不回退旧 A12 manifest。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB_CLIENT = path.resolve(HERE, '..', '..')
const REPO = path.resolve(WEB_CLIENT, '..')
const PVF_PATH = path.join(REPO, 'game-files', 'ch12', 'Script.pvf')
const AUDIO_PATH = path.join(REPO, 'game-files', 'ch12', 'audio.xml')

// pvfWorker.ts 使用无扩展名相对导入（tsconfig bundler 习惯）；给 Node 补一个解析 hook（不干扰已带 .ts 的导入）
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL && context.parentURL.startsWith('file:')) {
      try {
        const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
        for (const cand of [base, `${base}.ts`]) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile() && cand.endsWith('.ts')) {
            return { url: pathToFileURL(cand).href, shortCircuit: true }
          }
        }
      } catch { /* 交给默认解析 */ }
    }
    return nextResolve(specifier, context)
  },
})

// ---- 全局模拟：Worker self / fetch ----
const posted: Array<Record<string, unknown>> = []
;(globalThis as any).self = {
  navigator: {}, // 无 OPFS（getDirectory 缺失 → opfsRead/Write 返回 null）
  postMessage(payload: Record<string, unknown>) {
    posted.push(payload)
  },
}

type MfFile = { path: string; size: number; sha256: string; required: boolean }
type Manifest = { version: string; files: MfFile[] }

let scenario: { kind: 'ok' | 'badStructure' | 'wrongExe' | 'offline'; manifest: Manifest }
let pvfBuf: Uint8Array | null = null
let audioBuf: Uint8Array | null = null

function makeFetch(): typeof fetch {
  return (async (input: any, init?: any) => {
    const url = String(input)
    if (url.includes('/api/update/manifest')) {
      if (scenario.kind === 'offline') throw new Error('network offline (mock)')
      const body = JSON.stringify(scenario.manifest)
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (url.includes('/api/update/file')) {
      const u = new URL(url, 'http://mock')
      const p = (u.searchParams.get('path') ?? '').replace(/\\/g, '/').toLowerCase()
      const range = init?.headers?.Range as string | undefined
      let m = range?.match(/^bytes=(\d+)-(\d+)$/)
      let data: Uint8Array
      if (p.endsWith('script.pvf')) {
        if (!pvfBuf) pvfBuf = new Uint8Array(fs.readFileSync(PVF_PATH))
        data = pvfBuf
        if (scenario.kind === 'badStructure' && m) {
          // 篡改目录头 formatVersion（offset 4+guidLen=40）→ headerOk=false；指纹仍为 A12（manifest sha 未改）
          const copy = data.slice(0, Math.max(128, Number(m[2]) + 1))
          new DataView(copy.buffer).setUint32(40, 1, true)
          data = copy
        }
      } else if (p.endsWith('audio.xml')) {
        if (!audioBuf) audioBuf = new Uint8Array(fs.readFileSync(AUDIO_PATH))
        data = audioBuf
      } else {
        throw new Error(`unexpected file request in test: ${p}`)
      }
      const bytes = m
        ? data.slice(Number(m[1]), Number(m[2]) + 1)
        : data
      return new Response(bytes as unknown as BodyInit, { status: m ? 206 : 200, headers: { 'content-type': 'application/octet-stream' } })
    }
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
}

;(globalThis as any).fetch = makeFetch()

// 每个用例重新加载一份独立的 pvfWorker 模块实例（模块内 pvfTree/currentProfileId 等状态互不影响；
// 首次 init 成功后再次 init 会走早退缓存路径，故不能用同一实例连续测多个场景）。
let caseSeq = 0
async function loadFreshWorker(): Promise<(ev: { data: any }) => Promise<void>> {
  const url = pathToFileURL(path.join(WEB_CLIENT, 'src', 'pvfWorker.ts')).href + `?case=${++caseSeq}`
  await import(url)
  const fn = (globalThis as any).self.onmessage
  assert.equal(typeof fn, 'function', 'pvfWorker 模块加载后应注册 self.onmessage')
  return fn as (ev: { data: any }) => Promise<void>
}

function send(onmessage: (ev: { data: any }) => Promise<void>, msg: Record<string, unknown>): Promise<Record<string, unknown>> {
  return (async () => {
    posted.length = 0
    await onmessage({ data: msg })
    const final = posted.filter((p) => !p.progress).pop()
    assert.ok(final, 'worker 必须回复最终消息')
    return final!
  })()
}

// 真实 A12 manifest（从内置档案构造，避免依赖网络）
const profilesMod = await import(pathToFileURL(path.join(WEB_CLIENT, 'src', 'data-pvf', 'profiles.ts')).href)
const A = profilesMod.A12_BASELINE_PROFILE
const pvfSize = fs.statSync(PVF_PATH).size
const audioSize = fs.statSync(AUDIO_PATH).size
const a12Manifest: Manifest = {
  version: 'c09ef03c5178c861',
  files: [
    { path: 'Script.pvf', size: pvfSize, sha256: A.detect.pvf.sha256, required: true },
    { path: 'DNF.exe', size: A.detect.exe.size, sha256: A.detect.exe.sha256, required: true },
    { path: 'audio.xml', size: audioSize, sha256: 'a'.repeat(64), required: true },
  ],
}
assert.ok(fs.existsSync(PVF_PATH), `需要真实 A12 Script.pvf 夹具：${PVF_PATH}`)

test('worker 生产路径：A12 真实结构 → init 成功，返回 exact/ch12/allow=true 与结构校验结果', async () => {
  const onmessage = await loadFreshWorker()
  scenario = { kind: 'ok', manifest: a12Manifest }
  const res = await send(onmessage, { id: 1, op: 'init', profileId: 'ch12' })
  assert.equal(res.ok, true, `init 应成功：${res.error ?? ''}`)
  const result = res.result as any
  assert.equal(result.version.mode, 'exact')
  assert.equal(result.version.profileId, 'ch12')
  assert.equal(result.version.engineConstantsAllowed, true)
  assert.equal(result.manifestFromCache, null)
  assert.ok(result.pvfEntries > 200000)
})

test('worker 生产路径：PVF 指纹命中但目录头损坏（structure.headerOk=false）→ init 失败并给出 rejected 说明（不进入玩法）', async () => {
  const onmessage = await loadFreshWorker()
  scenario = { kind: 'badStructure', manifest: a12Manifest }
  const res = await send(onmessage, { id: 2, op: 'init', profileId: 'ch12' })
  assert.equal(res.ok, false)
  assert.ok(String(res.error).includes('rejected'), `错误应说明 rejected：${res.error}`)
  assert.ok(String(res.error).includes('profile=null'))
  assert.ok(String(res.error).includes('结构') || String(res.error).includes('header'), `错误应带结构失败原因：${res.error}`)
})

test('worker 生产路径：PVF 精确但 exe 不符 → init 失败（rejected，不得 exact / 不得 drifted）', async () => {
  const onmessage = await loadFreshWorker()
  const wrongExe: Manifest = {
    version: a12Manifest.version,
    files: a12Manifest.files.map((f) => (f.path === 'DNF.exe' ? { ...f, sha256: '7'.repeat(64) } : f)),
  }
  scenario = { kind: 'wrongExe', manifest: wrongExe }
  const res = await send(onmessage, { id: 3, op: 'init', profileId: 'ch12' })
  assert.equal(res.ok, false)
  assert.ok(String(res.error).includes('rejected'), `错误应说明 rejected：${res.error}`)
})

test('worker 离线回退：无校验通过的缓存 manifest → 不回退旧 A12 manifest，init 失败（可观测网络错误）', async () => {
  const onmessage = await loadFreshWorker()
  scenario = { kind: 'offline', manifest: a12Manifest }
  const res = await send(onmessage, { id: 4, op: 'init', profileId: 'ch12' })
  assert.equal(res.ok, false)
  assert.ok(String(res.error).length > 0)
})

test('worker 命名空间隔离：请求 profileId=ch5 但指纹解析为 ch12 → 拒绝（detected != requested，禁止跨版本复用缓存）', async () => {
  const onmessage = await loadFreshWorker()
  scenario = { kind: 'ok', manifest: a12Manifest }
  const res = await send(onmessage, { id: 5, op: 'init', profileId: 'ch5' })
  assert.equal(res.ok, false)
  const err = String(res.error)
  assert.ok(err.includes('ch12') && err.includes('ch5'), `错误应说明检测到的档案与请求命名空间不一致：${err}`)
  assert.ok(err.includes('不一致') || err.includes('重新初始化'))
})
