// Dedicated Web Worker:
// 1. Dynamically fetches /api/update/manifest, audio.xml, Script.pvf (via HTTP Range),
//    ImagePacks2/4/*.NPK (via HTTP Range), SoundPacks/*.npk, and Music/*.ogg from the live server's
//    Launcher Update API (/api/update/file?path=...).
// 2. Persists all downloaded PVF headers, PVF entries, NPK index headers, raw .img slices,
//    and audio files in browser OPFS (keyed by server SHA-256) so second visits hit 100% local cache.
// 3. Decrypts PVF scripts, resolves <tableId::key> string links, parses binary .ani files,
//    and decodes NImgF .img sprites into RGBA8 buffers completely off the main UI thread.

import {
  NPK_NAME_KEY,
  decodeNImgF,
  normalizeImgPath,
  normalizePvfPath,
  parseBinaryAni,
  pvfCrc32,
  pvfDecryptInPlace,
  type AniDef,
  type DecodedImg,
  type PvfEntryMeta,
} from './pvfFormat'
import {
  A12_PROFILE_ID,
  MANIFEST_LATEST_KEY,
  idbNameForProfile,
  manifestMatchesProfile,
  manifestPointerKey,
  manifestPvfFingerprint,
  manifestSlotKey,
  opfsRootForProfile,
  type CachedManifestPointer,
  type ManifestLike,
} from './data-pvf/cacheKeys.ts'
import { A12_BASELINE_PROFILE, BUILTIN_PROFILES } from './data-pvf/profiles.ts'
import { evaluatePvfStructure, fingerprintFromManifest, resolveVersionProfile } from './data-pvf/profileResolver.ts'
import type { VersionResolution, VersionStructureCheck } from './data-pvf/types.ts'
// t137：audio.xml 解析（RANDOM 按 PROB 加权、GROUP、属性）改为纯函数模块，便于单测（旧实现把 RANDOM 子项按 ID= 抽 → 0/1298）。
import { parseAudioXml, resolveAudioTagVariant, resolveGroupPlayback, type AudioTagMap } from './data-pvf/audioXml.ts'
export type { AudioTagMap } from './data-pvf/audioXml.ts'

interface LauncherManifestEntry {
  path: string
  size: number
  sha256: string
  required: boolean
}

interface NpkSubEntry {
  npkPath: string
  npkSha16: string
  offset: number
  size: number
}

const CP949 = new TextDecoder('euc-kr')
const GBK = new TextDecoder('gbk')
const ASCII = new TextDecoder('ascii')

let manifestVersion = ''
let pvfSha16 = ''
let pvfBodyBase = 0
let pvfLegacyXor = false
/** PVF 头观测（t6 §6.3 结构校验用；parsePvfDirectory 填充）。 */
let pvfHeaderInfo: {
  guidLen: number
  guid: string
  formatVersion: number
  treeLength: number
  treeKey: number
  fileCount: number
  bodyBase: number
  headByteLength: number
} | null = null
/** 目录 CRC32（标准 rotr6-xor 或 legacy 变体）是否匹配 treeKey。 */
let pvfCrcOk = false
let lastVersionResolution: VersionResolution | null = null
/** .ani 解析诊断（未知标签/损坏文件的安全降级记录；最多保留 200 条）。 */
const aniDiagnostics: string[] = []
const manifestByLower = new Map<string, LauncherManifestEntry>()
const npkByStem = new Map<string, LauncherManifestEntry[]>()
const allImageNpks: Array<{ stem: string; entry: LauncherManifestEntry }> = []
const soundNpkByStem = new Map<string, LauncherManifestEntry[]>()
const allSoundNpks: Array<{ stem: string; entry: LauncherManifestEntry }> = []

const pvfTree = new Map<string, PvfEntryMeta>()
const pvfMemCache = new Map<string, Uint8Array>()
const stringFiles = new Map<number, string>()
const stringTables = new Map<number, Map<string, string>>()
const npkIndexCache = new Map<string, Map<string, NpkSubEntry>>()

let audioTags: AudioTagMap = { music: {}, effects: {}, random: {} }

let cacheHits = 0
let networkRequests = 0
let networkBytes = 0

// ---- Persistent Cache Helpers (OPFS on HTTPS/localhost, IndexedDB fallback on plain HTTP) ----
// 版本隔离（t11 §5.4 裁决）：ch12（A12）沿用旧根 dnf-a12-pvf-opfs-v1 / dnf-a12-pvf-idb-v1（兼容既有缓存零重拉）；
// 非 ch12 使用 dnf-pvf-opfs-v2-<safeProfileId> / dnf-pvf-idb-v2-<safeProfileId>；命名由 data-pvf/cacheKeys 纯函数决定。
let currentProfileId: string = A12_PROFILE_ID
let opfsRootPromise: Promise<FileSystemDirectoryHandle | null> | null = null
let idbPromise: Promise<IDBDatabase | null> | null = null

function getOpfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  if (!opfsRootPromise) {
    const rootName = opfsRootForProfile(currentProfileId)
    opfsRootPromise = (async () => {
      try {
        if (!self.navigator?.storage?.getDirectory) return null
        const root = await self.navigator.storage.getDirectory()
        return await root.getDirectoryHandle(rootName, { create: true })
      } catch {
        return null
      }
    })()
  }
  return opfsRootPromise
}

function getIdb(): Promise<IDBDatabase | null> {
  if (!idbPromise) {
    const dbName = idbNameForProfile(currentProfileId)
    idbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') {
          resolve(null)
          return
        }
        const req = indexedDB.open(dbName, 1)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return idbPromise
}

/** 切换 profile 时重置缓存句柄与 PVF 内存状态（同 Worker 内运行中切版本时调用）。 */
function resetCacheNamespace(profileId: string): void {
  currentProfileId = profileId
  opfsRootPromise = null
  idbPromise = null
  subDirCache.clear()
  pvfTree.clear()
  pvfMemCache.clear()
  stringFiles.clear()
  stringTables.clear()
  npkIndexCache.clear()
  manifestByLower.clear()
  npkByStem.clear()
  allImageNpks.length = 0
  soundNpkByStem.clear()
  allSoundNpks.length = 0
  audioTags = { music: {}, effects: {}, random: {} }
  manifestVersion = ''
  pvfSha16 = ''
  pvfBodyBase = 0
  pvfLegacyXor = false
  pvfHeaderInfo = null
  pvfCrcOk = false
}

/** 把 manifest 填充到内存索引（manifestByLower / NPK stem / 声音包）。切换命名空间后需重新调用。 */
function applyManifestIndex(mfJson: { version: string; files: LauncherManifestEntry[] }): void {
  manifestVersion = mfJson.version
  manifestByLower.clear()
  npkByStem.clear()
  allImageNpks.length = 0
  soundNpkByStem.clear()
  allSoundNpks.length = 0
  for (const f of mfJson.files) {
    const low = f.path.replace(/\\/g, '/').toLowerCase()
    manifestByLower.set(low, f)
    if ((low.startsWith('imagepacks2/') || low.startsWith('imagepacks4/')) && low.endsWith('.npk')) {
      const base = low.slice(low.lastIndexOf('/') + 1, -4)
      let arr = npkByStem.get(base)
      if (!arr) { arr = []; npkByStem.set(base, arr) }
      // Always prefer ImagePacks2 full base sheets before ImagePacks4 EX-skill supplemental sheets
      if (low.startsWith('imagepacks2/')) arr.unshift(f)
      else arr.push(f)
      allImageNpks.push({ stem: base, entry: f })
    } else if (low.startsWith('soundpacks/') && low.endsWith('.npk')) {
      const base = low.slice(low.lastIndexOf('/') + 1, -4)
      let arr = soundNpkByStem.get(base)
      if (!arr) { arr = []; soundNpkByStem.set(base, arr) }
      arr.push(f)
      allSoundNpks.push({ stem: base, entry: f })
    }
  }
}

/** 解析用于校验 manifest 的 profile（内置表；未知 id 返回 null）。 */
function profileForValidation(profileId: string) {
  return BUILTIN_PROFILES.find((p) => p.profileId === profileId) ?? null
}

/**
 * 尝试从 OPFS 读取可用的缓存 manifest（网络失败时回退）。
 * 顺序：profile 指针槽 → manifest_<version>.json 槽 → manifest_latest.json（兼容旧缓存）。
 * 每个候选都必须通过 manifestMatchesProfile 校验（Script.pvf sha256/size + exe 指纹 + profileId），
 * 绝不跨版本回退到旧 A12 manifest；无任何可用缓存返回 null。
 */
async function readValidatedCachedManifest(profileId: string): Promise<{ manifest: ManifestLike; source: string } | null> {
  const profile = profileForValidation(profileId)
  const tried = new Set<string>()
  const candidates: Array<{ key: string; versionHint?: string }> = []

  const ptrRaw = await opfsRead('meta', manifestPointerKey(profileId))
  if (ptrRaw) {
    try {
      const ptr = JSON.parse(new TextDecoder().decode(ptrRaw)) as CachedManifestPointer
      if (ptr && ptr.manifestVersion) {
        candidates.push({ key: manifestSlotKey(ptr.manifestVersion), versionHint: ptr.manifestVersion })
      }
    } catch {
      // 指针损坏：跳过，继续其它候选
    }
  }
  const versionCandidates = new Set<string>()
  for (const c of candidates) if (c.versionHint) versionCandidates.add(c.versionHint)
  // 若 profile 的 detect 记录了历史 manifestVersion，也可尝试该槽
  if (profile?.detect.manifestVersion) versionCandidates.add(profile.detect.manifestVersion)
  for (const v of versionCandidates) candidates.push({ key: manifestSlotKey(v), versionHint: v })
  candidates.push({ key: MANIFEST_LATEST_KEY })

  for (const cand of candidates) {
    if (tried.has(cand.key)) continue
    tried.add(cand.key)
    const raw = await opfsRead('meta', cand.key)
    if (!raw) continue
    let parsed: ManifestLike
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw)) as ManifestLike
    } catch {
      continue
    }
    if (manifestMatchesProfile(parsed, profile)) {
      return { manifest: parsed, source: cand.key }
    }
  }
  return null
}

/** 写入 manifest 缓存：manifest_latest.json（兼容保留）+ 版本槽 + profile 指针槽。 */
function persistManifestCache(mfJson: ManifestLike, profileId: string): void {
  const enc = new TextEncoder()
  const version = mfJson.version || 'unknown'
  void opfsWrite('meta', MANIFEST_LATEST_KEY, enc.encode(JSON.stringify(mfJson)))
  void opfsWrite('meta', manifestSlotKey(version), enc.encode(JSON.stringify(mfJson)))
  const pvfFp = manifestPvfFingerprint(mfJson)
  if (pvfFp) {
    const ptr: CachedManifestPointer = {
      profileId,
      manifestVersion: version,
      pvfSha256: pvfFp.sha256,
      pvfSize: pvfFp.size ?? 0,
    }
    void opfsWrite('meta', manifestPointerKey(profileId), enc.encode(JSON.stringify(ptr)))
  }
}

async function idbRead(fullKey: string): Promise<Uint8Array | null> {
  const db = await getIdb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('blobs', 'readonly')
      const req = tx.objectStore('blobs').get(fullKey)
      req.onsuccess = () => {
        const res = req.result
        if (res instanceof Uint8Array && res.byteLength > 0) {
          cacheHits++
          resolve(res)
        } else if (res instanceof ArrayBuffer && res.byteLength > 0) {
          cacheHits++
          resolve(new Uint8Array(res))
        } else {
          resolve(null)
        }
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function idbWrite(fullKey: string, data: Uint8Array): Promise<void> {
  const db = await getIdb()
  if (!db) return
  try {
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    const tx = db.transaction('blobs', 'readwrite')
    tx.objectStore('blobs').put(copy, fullKey)
  } catch {
    // Ignore quota / private window errors
  }
}

const subDirCache = new Map<string, Promise<FileSystemDirectoryHandle | null>>()

function getOpfsSubDir(sub: string): Promise<FileSystemDirectoryHandle | null> {
  let p = subDirCache.get(sub)
  if (!p) {
    p = (async () => {
      const root = await getOpfsRoot()
      if (!root) return null
      try {
        return await root.getDirectoryHandle(sub, { create: true })
      } catch {
        return null
      }
    })()
    subDirCache.set(sub, p)
  }
  return p
}

function safeOpfsName(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180)
}

async function opfsRead(sub: string, key: string): Promise<Uint8Array | null> {
  const safe = safeOpfsName(key)
  const dir = await getOpfsSubDir(sub)
  if (dir) {
    try {
      const fh = await dir.getFileHandle(safe, { create: false })
      const file = await fh.getFile()
      const ab = await file.arrayBuffer()
      if (ab.byteLength > 0) {
        cacheHits++
        return new Uint8Array(ab)
      }
      return null
    } catch {
      return null
    }
  }
  return idbRead(`${sub}/${safe}`)
}

async function opfsWrite(sub: string, key: string, data: Uint8Array): Promise<void> {
  const safe = safeOpfsName(key)
  const dir = await getOpfsSubDir(sub)
  if (dir) {
    try {
      const fh = await dir.getFileHandle(safe, { create: true })
      const wr = await fh.createWritable()
      const copy = new Uint8Array(data.byteLength)
      copy.set(data)
      await wr.write(copy)
      await wr.close()
    } catch {
      // Ignore quota / private window errors
    }
    return
  }
  await idbWrite(`${sub}/${safe}`, data)
}

// ---- Network Helpers (Launcher Update API + HTTP 206 Range) ----
function fileApiUrl(relPath: string): string {
  return `/api/update/file?path=${encodeURIComponent(relPath)}`
}

async function fetchBytes(url: string, range?: [number, number], retries = 3): Promise<Uint8Array> {
  let lastErr: unknown
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const headers: Record<string, string> = {}
      if (range) headers['Range'] = `bytes=${range[0]}-${range[1]}`
      const resp = await fetch(url, { headers })
      if (!resp.ok && resp.status !== 206) {
        throw new Error(`HTTP ${resp.status} for ${url}`)
      }
      const ab = await resp.arrayBuffer()
      networkRequests++
      networkBytes += ab.byteLength
      let u8 = new Uint8Array(ab)
      // Safety slice in case an intermediary proxy returned 200 full body instead of 206
      if (range && resp.status === 200 && u8.byteLength > range[1] - range[0] + 1) {
        u8 = u8.slice(range[0], range[1] + 1)
      }
      return u8
    } catch (e) {
      lastErr = e
      await new Promise((r) => setTimeout(r, 180 * (attempt + 1)))
    }
  }
  throw lastErr
}

// ---- Initialization: Manifest + PVF Tree + String Tables + audio.xml ----

/**
 * t6 §6.3 结构校验观测收集（RB-01）：核心 .lst 存在/条目数、ruleFiles 文本、各脚本可解析样本、audio.xml 可读性、manifest Script.pvf/exe。
 * 样本按文件大小降序取（真实 A12 最小 .ani 多为 0/6 字节空帧，不能取最小）；任何读取失败只进 details，不抛异常。
 */
async function collectPvfStructure(
  profileId: string,
  audioXmlReadable: boolean,
): Promise<{ check: VersionStructureCheck; scriptVersion: string | null }> {
  const profile = BUILTIN_PROFILES.find((p) => p.profileId === profileId) ?? A12_BASELINE_PROFILE
  const lists = profile.pvf?.lists ?? {}
  const ruleFiles = profile.pvf?.ruleFiles ?? []
  const listPaths = Object.keys(lists)
  const rulePaths = ruleFiles.map((r) => r.path)
  const listExists: Record<string, boolean> = {}
  const listEntryCounts: Record<string, number> = {}
  const ruleFileTexts: Record<string, string | null> = {}

  const textPaths = Array.from(new Set([...listPaths, ...rulePaths]))
  let textBytes = new Map<string, Uint8Array>()
  try {
    textBytes = await readPvfEntriesBytes(textPaths)
  } catch {
    // 读取失败（离线且无缓存）→ 视为缺失，由结构校验判失败
  }
  const readText = (p: string): string | null => {
    const norm = normalizePvfPath(p)
    const b = textBytes.get(norm)
    return b ? decodePvfText(norm, b) : null
  }
  for (const p of listPaths) {
    const key = normalizePvfPath(p)
    const t = readText(p)
    listExists[key] = t !== null
    if (t !== null) {
      // 与 t5 导出 / profile.pvf.lists 期望同口径：非空且非 `//` 注释行
      listEntryCounts[key] = t.split(/\r?\n/).filter((l) => l.trim() && !/^\s*\/\//.test(l)).length
    }
  }
  for (const p of rulePaths) ruleFileTexts[p] = readText(p)

  // 样本：各扩展名按文件大小降序取少量最大样本（避开 0/6 字节空 ANI）
  const picks: Record<string, number> = { '.chr': 3, '.mob': 3, '.skl': 3, '.atk': 6, '.map': 3, '.ani': 3 }
  const buckets: Record<string, Array<{ p: string; len: number }>> = { '.chr': [], '.mob': [], '.skl': [], '.atk': [], '.map': [], '.ani': [] }
  for (const [p, meta] of pvfTree) {
    for (const ext of Object.keys(buckets)) {
      if (p.endsWith(ext)) {
        if (ext === '.ani' && meta.len <= 4) break
        buckets[ext].push({ p, len: meta.len })
        break
      }
    }
  }
  const selected: Array<{ p: string; ext: string }> = []
  for (const [ext, cands] of Object.entries(buckets)) {
    cands.sort((a, b) => b.len - a.len)
    for (const c of cands.slice(0, picks[ext])) selected.push({ p: c.p, ext })
  }
  let sampleBytes = new Map<string, Uint8Array>()
  try {
    sampleBytes = await readPvfEntriesBytes(selected.map((s) => s.p))
  } catch {
    // 读取失败 → samplesOk=false（由结构校验记录 details）
  }
  const textOfExt = (ext: string): string[] =>
    selected
      .filter((s) => s.ext === ext)
      .map((s) => {
        const norm = normalizePvfPath(s.p)
        const b = sampleBytes.get(norm)
        return b ? decodePvfText(norm, b) : ''
      })
      .filter((t) => t.length > 0)
  const aniBytes: Uint8Array[] = selected
    .filter((s) => s.ext === '.ani')
    .map((s) => sampleBytes.get(normalizePvfPath(s.p)))
    .filter((b): b is Uint8Array => !!b)

  return evaluatePvfStructure({
    header: pvfHeaderInfo ?? { guidLen: 0, guid: '', formatVersion: 0, treeLength: 0, treeKey: 0, fileCount: 0, bodyBase: 0, headByteLength: 0 },
    crcOk: pvfCrcOk,
    legacyXor: pvfLegacyXor,
    listExists,
    listEntryCounts,
    ruleFileTexts,
    samples: {
      chrTexts: textOfExt('.chr'),
      mobTexts: textOfExt('.mob'),
      sklTexts: textOfExt('.skl'),
      atkTexts: textOfExt('.atk'),
      mapTexts: textOfExt('.map'),
      aniBytes,
    },
    audioXmlReadable,
    manifestHasPvf: manifestByLower.has('script.pvf'),
    manifestHasExe: manifestByLower.has('dnf.exe') || manifestByLower.has('dnf_test.exe'),
    expectedLists: lists,
    expectedRuleFiles: ruleFiles,
  })
}

async function initEngine(postProgress: (pct: number, msg: string) => void, opts: { profileId?: string } = {}) {
  if (pvfTree.size > 0) {
    return {
      manifestVersion,
      fileCount: manifestByLower.size,
      pvfEntries: pvfTree.size,
      audioTags,
      stats: { cacheHits, networkRequests, networkBytes },
      profileId: currentProfileId,
      manifestFromCache: null as string | null,
      version: lastVersionResolution,
    }
  }

  const requestedProfileId = opts.profileId || A12_PROFILE_ID
  if (currentProfileId !== requestedProfileId) resetCacheNamespace(requestedProfileId)

  postProgress(5, '正在从登录器更新接口获取客户端清单 (/api/update/manifest)…')
  let mfJson: { version: string; files: LauncherManifestEntry[] }
  let manifestFromCache: string | null = null
  try {
    const resp = await fetch('/api/update/manifest', { cache: 'no-cache' })
    if (!resp.ok) throw new Error(`manifest HTTP ${resp.status}`)
    mfJson = await resp.json()
  } catch (err) {
    // 离线回退：只接受按 profile 校验通过的缓存 manifest（绝不跨版本回退到旧 A12 manifest）
    const cached = await readValidatedCachedManifest(requestedProfileId)
    if (!cached) throw err
    mfJson = cached.manifest as { version: string; files: LauncherManifestEntry[] }
    manifestFromCache = cached.source
  }

  applyManifestIndex(mfJson)
  persistManifestCache(mfJson, currentProfileId)

  const pvfEntry = manifestByLower.get('script.pvf')
  if (!pvfEntry) throw new Error('更新清单中未找到 Script.pvf')
  pvfSha16 = pvfEntry.sha256.slice(0, 16)

  // Load or fetch Script.pvf header + encrypted directory tree (~15.5MB)
  postProgress(15, '正在检查 OPFS 本地缓存中的 Script.pvf 目录索引…')
  const treeCacheKey = `pvf_head_${pvfSha16}.bin`
  let headBuf = await opfsRead('pvf_meta', treeCacheKey)

  if (!headBuf) {
    postProgress(22, '首次运行：正在分片拉取 Script.pvf 目录树 (HTTP Range)…')
    const probe = await fetchBytes(fileApiUrl(pvfEntry.path), [0, 127])
    const pdv = new DataView(probe.buffer, probe.byteOffset, probe.byteLength)
    const guidLen = pdv.getUint32(0, true)
    const treeLen = pdv.getUint32(4 + guidLen + 4, true)
    const totalHead = 4 + guidLen + 16 + treeLen
    headBuf = await fetchBytes(fileApiUrl(pvfEntry.path), [0, totalHead - 1])
    void opfsWrite('pvf_meta', treeCacheKey, headBuf)
  }

  postProgress(52, '正在解密 Script.pvf 20.5 万条资源索引…')
  parsePvfDirectory(headBuf)

  // Load audio.xml (cached by sha256)
  postProgress(68, '正在同步 audio.xml 音效与城镇 BGM 映射表…')
  const audioXmlReadable = await loadAudioXml()

  // t6 §6.3 结构校验 + 版本解析（RB-01）：结构校验作为 fingerprint.structure 传入；
  // 非 exact 缺少 structure 一律 rejected（matchProfile 硬条件）；rejected 时清理半初始化状态并抛错，
  // 由主线程 main.ts 的 catch 把错误写到加载遮罩（遮罩保持可见、不进入登录/玩法）。
  postProgress(74, '正在校验 PVF 结构并识别客户端版本…')
  const structureEval = await collectPvfStructure(currentProfileId, audioXmlReadable)
  const header = pvfHeaderInfo
    ? {
        guidLen: pvfHeaderInfo.guidLen,
        guid: pvfHeaderInfo.guid,
        formatVersion: pvfHeaderInfo.formatVersion,
        treeLength: pvfHeaderInfo.treeLength,
        treeKey: pvfHeaderInfo.treeKey,
        fileCount: pvfHeaderInfo.fileCount,
        bodyBase: pvfHeaderInfo.bodyBase,
      }
    : undefined
  const fingerprint = fingerprintFromManifest(mfJson, {
    structure: structureEval.check,
    scriptVersion: structureEval.scriptVersion,
    pvf: {
      entries: pvfTree.size,
      legacyXor: pvfLegacyXor,
      ...(header ? { header } : {}),
    },
  })
  const resolved = resolveVersionProfile(fingerprint)
  lastVersionResolution = resolved

  if (resolved.mode === 'rejected' || !resolved.profile) {
    const why = resolved.warnings.slice(-4).join('；')
    resetCacheNamespace(currentProfileId)
    throw new Error(
      `客户端版本未识别（mode=rejected，profile=null，engineConstantsAllowed=false）：已拒绝加载，避免套用不兼容的引擎常量/数值。${why}`,
    )
  }
  if (resolved.profileId !== currentProfileId) {
    // 检测出的档案与请求命名空间不一致：拒绝隐式跨版本复用缓存；调用方（t20）须以 profileId=<detected> 重新初始化
    const detected = resolved.profileId
    resetCacheNamespace(currentProfileId)
    throw new Error(
      `检测到的版本档案为 ${detected}，与请求的 profileId=${currentProfileId} 不一致；请以 profileId=${detected} 重新初始化（禁止跨版本复用缓存）`,
    )
  }

  // Load string.lst + essential Chinese .str tables
  postProgress(80, '正在加载 PVF 中文字符串表 (*.chn.str)…')
  await preloadCoreStringTables()

  postProgress(100, 'PVF 驱动引擎就绪')
  return {
    manifestVersion,
    fileCount: manifestByLower.size,
    pvfEntries: pvfTree.size,
    audioTags,
    stats: { cacheHits, networkRequests, networkBytes },
    profileId: currentProfileId,
    manifestFromCache,
    // 最后完成存储：离线回退时 manifestFromCache 指向实际读取的缓存槽；网络成功为 null
    version: resolved,
  }
}

function parsePvfDirectory(headBuf: Uint8Array): void {
  const dv = new DataView(headBuf.buffer, headBuf.byteOffset, headBuf.byteLength)
  const guidLen = dv.getUint32(0, true)
  const hOff = 4 + guidLen
  const formatVersion = dv.getUint32(hOff, true)
  const treeLen = dv.getUint32(hOff + 4, true)
  const treeKey = dv.getUint32(hOff + 8, true)
  const fileCount = dv.getUint32(hOff + 12, true)
  const treeStart = hOff + 16
  pvfBodyBase = treeStart + treeLen
  let guid = ''
  if (guidLen > 0 && 4 + guidLen <= headBuf.byteLength) {
    guid = ASCII.decode(headBuf.subarray(4, 4 + guidLen)).replace(/\0+$/, '').trim()
  }
  pvfHeaderInfo = {
    guidLen,
    guid,
    formatVersion,
    treeLength: treeLen,
    treeKey,
    fileCount,
    bodyBase: pvfBodyBase,
    headByteLength: headBuf.byteLength,
  }
  pvfCrcOk = false

  const treeCopy = headBuf.slice(treeStart, treeStart + treeLen)
  pvfDecryptInPlace(treeCopy, treeKey, false)
  if (pvfCrc32(treeCopy, fileCount) === treeKey) {
    pvfLegacyXor = false
    pvfCrcOk = true
  } else {
    pvfLegacyXor = true
    treeCopy.set(headBuf.subarray(treeStart, treeStart + treeLen))
    pvfDecryptInPlace(treeCopy, treeKey, true)
    pvfCrcOk = pvfCrc32(treeCopy, fileCount) === treeKey
  }

  pvfTree.clear()
  const tdv = new DataView(treeCopy.buffer, treeCopy.byteOffset, treeCopy.byteLength)
  let tc = 0
  for (let i = 0; i < fileCount && tc + 8 <= treeCopy.byteLength; i++) {
    const num = tdv.getUint32(tc, true)
    const pathLen = tdv.getUint32(tc + 4, true)
    tc += 8
    if (pathLen === 0 || pathLen > 2048 || tc + pathLen + 12 > treeCopy.byteLength) break
    let end = tc + pathLen
    while (end > tc && treeCopy[end - 1] === 0) end--
    const rawPath = CP949.decode(treeCopy.subarray(tc, end)).replace(/\\/g, '/').toLowerCase()
    tc += pathLen
    const len = tdv.getUint32(tc, true)
    const key = tdv.getUint32(tc + 4, true)
    const off = tdv.getUint32(tc + 8, true)
    tc += 12
    pvfTree.set(rawPath, { num, len, key, off })
  }
}

async function loadAudioXml(): Promise<boolean> {
  const entry = manifestByLower.get('audio.xml')
  if (!entry) return false
  const cacheKey = `audio_${entry.sha256.slice(0, 16)}.xml`
  let raw = await opfsRead('meta', cacheKey)
  if (!raw) {
    raw = await fetchBytes(fileApiUrl(entry.path))
    void opfsWrite('meta', cacheKey, raw)
  }
  const xml = new TextDecoder('utf-8').decode(raw)
  const xmlOk = xml.length > 0 && /<MUSIC|<EFFECT|<AMBIENT|<RANDOM/i.test(xml)
  // t137：真实 audio.xml 结构（t132/t133）：
  //   EFFECT/MUSIC/AMBIENT 单标签 + RANDOM（<ITEM TAG=.. PROB=..>）+ GROUP（<ITEM TAG=.. DELAY=..>）。
  //   旧实现抽 RANDOM 子项用 ID="..." → 真实字段是 TAG，1298 组全部丢失；改用纯函数 parseAudioXml。
  const parsed = parseAudioXml(xml)
  // MUSIC 路径按 manifest 映射（保留旧行为：manifestByLower 命中 → manifest 路径；未命中 → audio.xml 原文的 '/' 形态）
  const music: Record<string, string> = {}
  for (const [id, rel] of Object.entries(parsed.music)) {
    const mf = manifestByLower.get(rel.toLowerCase())
    music[id] = mf ? mf.path : rel
  }
  audioTags = {
    music,
    effects: parsed.effects,
    random: parsed.random,
    randomItems: parsed.randomItems,
    groups: parsed.groups,
    ambient: parsed.ambient,
    attrs: parsed.attrs,
  }
  for (const w of parsed.warnings) console.warn(`[audio.xml] ${w}`)
  return xmlOk
}

/** Coalesced batch reader for Script.pvf entries with OPFS + in-worker LRU caching. */
async function readPvfEntriesBytes(paths: string[]): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>()
  const missing: Array<{ norm: string; meta: PvfEntryMeta }> = []

  for (const p of paths) {
    const norm = normalizePvfPath(p)
    if (!norm || out.has(norm)) continue
    const mem = pvfMemCache.get(norm)
    if (mem) {
      out.set(norm, mem)
      continue
    }
    const meta = pvfTree.get(norm)
    if (!meta) continue
    if (meta.len === 0) {
      const empty = new Uint8Array(0)
      pvfMemCache.set(norm, empty)
      out.set(norm, empty)
      continue
    }
    const cached = await opfsRead('pvf_files', `${pvfSha16}_${meta.num}.bin`)
    if (cached && cached.byteLength === meta.len) {
      pvfMemCache.set(norm, cached)
      out.set(norm, cached)
      continue
    }
    missing.push({ norm, meta })
  }

  if (missing.length === 0) return out

  const pvfEntry = manifestByLower.get('script.pvf')!
  missing.sort((a, b) => a.meta.off - b.meta.off)

  // Coalesce adjacent PVF slices (gap <= 96KB, span <= 1.5MB) to minimize HTTP Range roundtrips
  const MAX_GAP = 96 * 1024
  const MAX_SPAN = 1536 * 1024
  let i = 0
  while (i < missing.length) {
    const first = missing[i]
    const rangeStart = pvfBodyBase + first.meta.off
    let rangeEnd = rangeStart + ((first.meta.len + 3) & ~3) - 1
    let j = i + 1
    while (j < missing.length) {
      const next = missing[j]
      const nStart = pvfBodyBase + next.meta.off
      const nEnd = nStart + ((next.meta.len + 3) & ~3) - 1
      if (nStart - rangeEnd <= MAX_GAP && nEnd - rangeStart <= MAX_SPAN) {
        rangeEnd = Math.max(rangeEnd, nEnd)
        j++
      } else {
        break
      }
    }

    const batchSlice = await fetchBytes(fileApiUrl(pvfEntry.path), [rangeStart, rangeEnd])
    for (let k = i; k < j; k++) {
      const item = missing[k]
      const padded = (item.meta.len + 3) & ~3
      const relOff = pvfBodyBase + item.meta.off - rangeStart
      const enc = batchSlice.slice(relOff, relOff + padded)
      pvfDecryptInPlace(enc, item.meta.key, pvfLegacyXor)
      const plain = enc.byteLength === item.meta.len ? enc : enc.subarray(0, item.meta.len)
      const owned = new Uint8Array(plain.byteLength)
      owned.set(plain)
      if (pvfMemCache.size < 4000) pvfMemCache.set(item.norm, owned)
      void opfsWrite('pvf_files', `${pvfSha16}_${item.meta.num}.bin`, owned)
      out.set(item.norm, owned)
    }
    i = j
  }

  return out
}

function decodePvfText(normPath: string, bytes: Uint8Array): string {
  return normPath.includes('.chn.') ? GBK.decode(bytes) : CP949.decode(bytes)
}

async function preloadCoreStringTables(): Promise<void> {
  const m = await readPvfEntriesBytes(['string.lst'])
  const rawLst = m.get('string.lst')
  if (!rawLst) return
  const txt = CP949.decode(rawLst)
  const toPreload: Array<{ id: number; path: string }> = []
  for (const line of txt.split(/\r?\n/)) {
    const s = line.split('//')[0].trim()
    if (!s) continue
    let sep = 0
    while (sep < s.length && ((s[sep] >= '0' && s[sep] <= '9') || s[sep] === '-')) sep++
    if (sep === 0) continue
    const id = parseInt(s.slice(0, sep), 10)
    const fp = normalizePvfPath(s.slice(sep).replace(/[`"]/g, '').trim())
    if (!Number.isNaN(id) && fp) {
      stringFiles.set(id, fp)
      // Preload core tables needed for UI, towns, maps, NPCs, jobs, equipment/items
      if (
        fp.includes('town') ||
        fp.includes('map') ||
        fp.includes('npc') ||
        fp.includes('etc') ||
        fp.includes('ui') ||
        fp.includes('char') ||
        fp.includes('region') ||
        fp.includes('worldmap') ||
        fp.includes('equipment') ||
        fp.includes('stackable')
      ) {
        toPreload.push({ id, path: fp })
      }
    }
  }

  const loaded = await readPvfEntriesBytes(toPreload.map((x) => x.path))
  for (const { id, path } of toPreload) {
    const b = loaded.get(path)
    if (!b) continue
    parseAndStoreStringTable(id, decodePvfText(path, b))
  }
}

function parseAndStoreStringTable(id: number, txt: string): Map<string, string> {
  const tbl = new Map<string, string>()
  for (const line of txt.split(/\r?\n/)) {
    if (!line || line.startsWith('//')) continue
    const gt = line.indexOf('>')
    if (gt <= 0) continue
    tbl.set(line.slice(0, gt).trim(), line.slice(gt + 1).trim())
  }
  stringTables.set(id, tbl)
  return tbl
}

async function ensureStringTable(id: number): Promise<Map<string, string>> {
  const existing = stringTables.get(id)
  if (existing) return existing
  const fp = stringFiles.get(id)
  if (!fp) return new Map()
  const loaded = await readPvfEntriesBytes([fp])
  const b = loaded.get(fp)
  if (!b) return new Map()
  return parseAndStoreStringTable(id, decodePvfText(fp, b))
}

async function resolveStringLinks(text: string): Promise<string> {
  if (!text.includes('::')) return text
  const re = /<(\d+)::([^>`]+)`?>/g
  const needed = new Set<number>()
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    needed.add(parseInt(m[1], 10))
  }
  for (const id of needed) {
    if (!stringTables.has(id)) await ensureStringTable(id)
  }
  return text.replace(/<(\d+)::([^>`]+)`?>/g, (full, tidStr, rawKey) => {
    const tid = parseInt(tidStr, 10)
    const key = String(rawKey).trim()
    return stringTables.get(tid)?.get(key) ?? full
  })
}

// ---- NPK Index & IMG / WAV On-Demand Range Loader ----
function candidateNpksForImg(normImg: string): LauncherManifestEntry[] {
  const noExt = normImg.endsWith('.img') ? normImg.slice(0, -4) : normImg
  const parts = noExt.split('/')
  const cands: LauncherManifestEntry[] = []
  const seen = new Set<string>()
  const push = (e: LauncherManifestEntry) => {
    if (!seen.has(e.path)) { seen.add(e.path); cands.push(e) }
  }
  for (let k = parts.length; k >= 1; k--) {
    const prefix = parts.slice(0, k).join('_')
    // Prefer ImagePacks4 overrides if any, or ImagePacks2 primary
    const exact = npkByStem.get(prefix)
    if (exact) for (const e of exact) push(e)
    if (k === parts.length - 1) {
      for (const item of allImageNpks) {
        if (item.stem.startsWith(prefix + '_')) push(item.entry)
      }
    }
  }
  return cands
}

function candidateNpksForSound(normWav: string): LauncherManifestEntry[] {
  const p = normalizePvfPath(normWav)
  const noExt = p.replace(/\.[a-z0-9]+$/, '')
  const parts = noExt.split('/')
  const cands: LauncherManifestEntry[] = []
  const seen = new Set<string>()
  const push = (e: LauncherManifestEntry) => {
    if (!seen.has(e.path)) { seen.add(e.path); cands.push(e) }
  }
  for (let k = parts.length; k >= 1; k--) {
    const prefix = parts.slice(0, k).join('_')
    const exact = soundNpkByStem.get(prefix)
    if (exact) for (const e of exact) push(e)
    if (k === parts.length - 1) {
      for (const item of allSoundNpks) {
        if (item.stem.startsWith(prefix + '_')) push(item.entry)
      }
    }
  }
  return cands
}

async function loadNpkHeaderIndex(npkEntry: LauncherManifestEntry): Promise<Map<string, NpkSubEntry>> {
  const cachedMem = npkIndexCache.get(npkEntry.path)
  if (cachedMem) return cachedMem

  const sha16 = npkEntry.sha256.slice(0, 16)
  const opfsKey = `npkhdr_${sha16}.bin`
  let hdrBytes = await opfsRead('npk_hdr', opfsKey)

  if (!hdrBytes) {
    const initialLen = Math.min(npkEntry.size, 65536)
    const firstChunk = await fetchBytes(fileApiUrl(npkEntry.path), [0, initialLen - 1])
    if (firstChunk.byteLength < 20 || ASCII.decode(firstChunk.subarray(0, 15)) !== 'NeoplePack_Bill') {
      const empty = new Map<string, NpkSubEntry>()
      npkIndexCache.set(npkEntry.path, empty)
      return empty
    }
    const dv = new DataView(firstChunk.buffer, firstChunk.byteOffset, firstChunk.byteLength)
    const count = dv.getUint32(16, true)
    const needed = 20 + count * 264
    if (needed <= firstChunk.byteLength) {
      hdrBytes = firstChunk.subarray(0, needed)
    } else {
      const rest = await fetchBytes(fileApiUrl(npkEntry.path), [firstChunk.byteLength, Math.min(npkEntry.size, needed) - 1])
      hdrBytes = new Uint8Array(firstChunk.byteLength + rest.byteLength)
      hdrBytes.set(firstChunk, 0)
      hdrBytes.set(rest, firstChunk.byteLength)
    }
    void opfsWrite('npk_hdr', opfsKey, hdrBytes)
  }

  const map = new Map<string, NpkSubEntry>()
  if (hdrBytes.byteLength >= 20) {
    const dv = new DataView(hdrBytes.buffer, hdrBytes.byteOffset, hdrBytes.byteLength)
    const count = dv.getUint32(16, true)
    const nameBuf = new Uint8Array(256)
    for (let i = 0; i < count; i++) {
      const base = 20 + i * 264
      if (base + 264 > hdrBytes.byteLength) break
      const offset = dv.getUint32(base, true)
      const size = dv.getUint32(base + 4, true)
      let nlen = 0
      for (let k = 0; k < 256; k++) {
        const c = hdrBytes[base + 8 + k] ^ NPK_NAME_KEY[k]
        if (c === 0) break
        nameBuf[nlen++] = c
      }
      const subName = ASCII.decode(nameBuf.subarray(0, nlen)).replace(/\\/g, '/').toLowerCase()
      if (!map.has(subName)) {
        map.set(subName, { npkPath: npkEntry.path, npkSha16: sha16, offset, size })
      }
    }
  }

  npkIndexCache.set(npkEntry.path, map)
  return map
}

async function fetchNpkSubBlob(normSubPath: string, isSound: boolean): Promise<Uint8Array | null> {
  const cands = isSound ? candidateNpksForSound(normSubPath) : candidateNpksForImg(normSubPath)
  for (const npk of cands) {
    const idx = await loadNpkHeaderIndex(npk)
    const sub = idx.get(normSubPath)
    if (!sub || sub.size <= 0) continue
    const cacheKey = `${sub.npkSha16}_${sub.offset}_${sub.size}.bin`
    const bucket = isSound ? 'sfx_raw' : 'img_raw'
    let raw = await opfsRead(bucket, cacheKey)
    if (!raw || raw.byteLength !== sub.size) {
      raw = await fetchBytes(fileApiUrl(sub.npkPath), [sub.offset, sub.offset + sub.size - 1])
      void opfsWrite(bucket, cacheKey, raw)
    }
    return raw
  }
  return null
}

async function loadDecodedImg(imgPath: string): Promise<DecodedImg> {
  const norm = normalizeImgPath(imgPath)
  const blob = await fetchNpkSubBlob(norm, false)
  if (!blob) return { path: norm, version: 0, frames: [] }
  return decodeNImgF(norm, blob)
}

async function loadAudioByTagOrPath(idOrPath: string): Promise<{ kind: 'bgm' | 'sfx'; bytes: Uint8Array; tag: string } | null> {
  let key = idOrPath.trim().toUpperCase()
  // t147：GROUP 兜底——主线程 GameAudio 对 GROUP 走顺序播放计划（resolveGroupPlayback），正常不会把组名传到这里；
  // 若仍传了 GROUP，取计划首成员标签继续解析（同 DELAY 语义 [待证]）。
  if (audioTags.groups?.[key]?.length) {
    const plan = resolveGroupPlayback(audioTags, key)
    if (plan.length > 0) key = plan[0].tag.trim().toUpperCase()
  }
  // t137：RANDOM 按 PROB 加权选变体（支持嵌套，最多 8 层）；主线程 GameAudio 通常已解析出具体变体再传到这里（兜底）。
  // t142（R20-F1）：若 key 同时是「同名具体标签」（effects/music；全库仅 DREAMMAN_DMG_01 这一自引用组），
  //   主线程可能已把它解析成该同名具体变体（选中 01）再传回 → worker 不得再掷一次（否则 01 再 50% 变 02，最终 ~25/75）。
  //   真正的 RANDOM-only 组名（无同名具体标签，如 R_SM_ATK / R_GOBLIN_DMG）仍按 PROB 选。
  if (
    (audioTags.randomItems?.[key]?.length || audioTags.random[key]?.length) &&
    !(audioTags.effects?.[key] || audioTags.music?.[key])
  ) {
    key = resolveAudioTagVariant(audioTags, key).trim().toUpperCase()
  }
  // 1. Check MUSIC map (Music/*.ogg)
  if (audioTags.music[key]) {
    const rel = audioTags.music[key]
    const mf = manifestByLower.get(rel.toLowerCase())
    const path = mf ? mf.path : rel
    const cacheKey = `bgm_${mf ? mf.sha256.slice(0, 16) : safeOpfsName(path)}.ogg`
    let raw = await opfsRead('bgm', cacheKey)
    if (!raw) {
      raw = await fetchBytes(fileApiUrl(path))
      void opfsWrite('bgm', cacheKey, raw)
    }
    return { kind: 'bgm', bytes: raw, tag: key }
  }
  // 2. Check EFFECT map (sounds/.../*.wav inside SoundPacks/*.npk)
  const wavPath = audioTags.effects[key] ?? (idOrPath.toLowerCase().endsWith('.wav') ? normalizePvfPath(idOrPath) : '')
  if (wavPath) {
    const raw = await fetchNpkSubBlob(wavPath, true)
    if (raw) return { kind: 'sfx', bytes: raw, tag: key }
  }
  // 3. Direct manifest Music/*.ogg path fallback
  const low = idOrPath.replace(/\\/g, '/').toLowerCase()
  const mf = manifestByLower.get(low)
  if (mf) {
    const cacheKey = `file_${mf.sha256.slice(0, 16)}`
    let raw = await opfsRead('bgm', cacheKey)
    if (!raw) {
      raw = await fetchBytes(fileApiUrl(mf.path))
      void opfsWrite('bgm', cacheKey, raw)
    }
    return { kind: 'bgm', bytes: raw, tag: key }
  }
  return null
}

// ---- Message Dispatcher ----
self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data
  const id: number = msg.id
  const reply = (payload: Record<string, unknown>, transfer: Transferable[] = []) => {
    ;(self as unknown as Worker).postMessage({ id, ok: true, ...payload, stats: { cacheHits, networkRequests, networkBytes } }, transfer)
  }
  const fail = (err: unknown) => {
    ;(self as unknown as Worker).postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      stats: { cacheHits, networkRequests, networkBytes },
    })
  }

  try {
    switch (msg.op) {
      case 'init': {
        const requestedProfile = typeof msg.profileId === 'string' && msg.profileId ? msg.profileId : A12_PROFILE_ID
        // 同 Worker 内运行中切版本：请求的 profile 与当前命名空间不同 → 重置后重新加载
        if (pvfTree.size > 0 && requestedProfile !== currentProfileId) resetCacheNamespace(requestedProfile)
        const res = await initEngine((pct, text) => {
          ;(self as unknown as Worker).postMessage({ id, progress: true, pct, text })
        }, { profileId: requestedProfile })
        reply({ result: res })
        break
      }
      case 'pvfExists': {
        const paths: string[] = msg.paths || []
        const exists: Record<string, boolean> = {}
        for (const p of paths) exists[p] = pvfTree.has(normalizePvfPath(p))
        reply({ exists })
        break
      }
      case 'pvfListDir': {
        const prefix = normalizePvfPath(msg.prefix || '')
        const pfx = prefix ? (prefix.endsWith('/') ? prefix : prefix + '/') : ''
        const files: string[] = []
        for (const k of pvfTree.keys()) {
          if (k.startsWith(pfx)) files.push(k)
        }
        files.sort()
        reply({ files })
        break
      }
      case 'readPvfTexts': {
        const paths: string[] = msg.paths || []
        const resolveLinks = msg.resolveLinks !== false
        const bytesMap = await readPvfEntriesBytes(paths)
        const texts: Record<string, string> = {}
        for (const p of paths) {
          const norm = normalizePvfPath(p)
          const b = bytesMap.get(norm)
          if (!b) continue
          const rawTxt = decodePvfText(norm, b)
          texts[norm] = resolveLinks ? await resolveStringLinks(rawTxt) : rawTxt
        }
        reply({ texts })
        break
      }
      case 'readAnis': {
        const paths: string[] = msg.paths || []
        const bytesMap = await readPvfEntriesBytes(paths)
        const anis: Record<string, AniDef> = {}
        const diag: string[] = []
        for (const p of paths) {
          const norm = normalizePvfPath(p)
          const b = bytesMap.get(norm)
          if (!b) continue
          anis[norm] = parseBinaryAni(norm, b, diag)
        }
        if (diag.length) aniDiagnostics.push(...diag.slice(0, 20))
        if (aniDiagnostics.length > 200) aniDiagnostics.splice(0, aniDiagnostics.length - 200)
        reply({ anis, aniDiagnostics: diag.slice(0, 20) })
        break
      }
      case 'loadImg': {
        const decoded = await loadDecodedImg(msg.path)
        const transfer: Transferable[] = []
        const seenBufs = new Set<ArrayBufferLike>()
        for (const f of decoded.frames) {
          if (f.rgba && !seenBufs.has(f.rgba.buffer)) {
            seenBufs.add(f.rgba.buffer)
            transfer.push(f.rgba.buffer as ArrayBuffer)
          }
        }
        reply({ img: decoded }, transfer)
        break
      }
      case 'loadAudio': {
        const res = await loadAudioByTagOrPath(msg.tagOrPath)
        if (!res) {
          reply({ audio: null })
        } else {
          const copy = new Uint8Array(res.bytes.byteLength)
          copy.set(res.bytes)
          // t137：回传实际命中的标签（RANDOM 变体解析后）——主线程用它对缓存键去重（同一变体不再重复解码）。
          reply({ audio: { kind: res.kind, buf: copy.buffer, tag: res.tag } }, [copy.buffer])
        }
        break
      }
      case 'resolveString': {
        const resolved = await resolveStringLinks(String(msg.text || ''))
        reply({ text: resolved })
        break
      }
      // t110（t96 §5.1 / t109）：按 string.lst 表号 + key 查 `.str` 原文（如 4/'game_server_msg_133'、4/'tutorial_text_6'）。
      // 表按需懒加载（ensureStringTable：读取并缓存 stringFiles 中的 .chn.str，GBK 解码）；未命中返回 null。
      case 'getPvfStrings': {
        const tableId = Number(msg.table)
        const keys: string[] = Array.isArray(msg.keys) ? msg.keys.map((k: unknown) => String(k)) : []
        const tbl = Number.isFinite(tableId) && tableId >= 0 ? await ensureStringTable(tableId) : new Map<string, string>()
        const values: Record<string, string | null> = {}
        for (const k of keys) values[k] = tbl.get(k) ?? null
        reply({ values, table: tableId, tablePath: stringFiles.get(tableId) ?? null, size: tbl.size })
        break
      }
      default:
        throw new Error(`Unknown worker op: ${msg.op}`)
    }
  } catch (e) {
    fail(e)
  }
}
