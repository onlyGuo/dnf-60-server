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

export interface AudioTagMap {
  music: Record<string, string>         // ID -> Music/*.ogg manifest path
  effects: Record<string, string>       // ID -> sounds/.../*.wav virtual path
  random: Record<string, string[]>      // ID -> list of EFFECT / MUSIC IDs
}

const CP949 = new TextDecoder('euc-kr')
const GBK = new TextDecoder('gbk')
const ASCII = new TextDecoder('ascii')

let manifestVersion = ''
let pvfSha16 = ''
let pvfBodyBase = 0
let pvfLegacyXor = false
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

// ---- OPFS Helpers ----
let opfsRootPromise: Promise<FileSystemDirectoryHandle | null> | null = null

function getOpfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  if (!opfsRootPromise) {
    opfsRootPromise = (async () => {
      try {
        if (!self.navigator?.storage?.getDirectory) return null
        const root = await self.navigator.storage.getDirectory()
        return await root.getDirectoryHandle('dnf-a12-pvf-opfs-v1', { create: true })
      } catch {
        return null
      }
    })()
  }
  return opfsRootPromise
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
  const dir = await getOpfsSubDir(sub)
  if (!dir) return null
  try {
    const fh = await dir.getFileHandle(safeOpfsName(key), { create: false })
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

async function opfsWrite(sub: string, key: string, data: Uint8Array): Promise<void> {
  const dir = await getOpfsSubDir(sub)
  if (!dir) return
  try {
    const fh = await dir.getFileHandle(safeOpfsName(key), { create: true })
    const wr = await fh.createWritable()
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    await wr.write(copy)
    await wr.close()
  } catch {
    // Ignore quota / private window errors
  }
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
async function initEngine(postProgress: (pct: number, msg: string) => void) {
  if (pvfTree.size > 0) {
    return {
      manifestVersion,
      fileCount: manifestByLower.size,
      pvfEntries: pvfTree.size,
      audioTags,
      stats: { cacheHits, networkRequests, networkBytes },
    }
  }

  postProgress(5, '正在从登录器更新接口获取客户端清单 (/api/update/manifest)…')
  let mfJson: { version: string; files: LauncherManifestEntry[] }
  try {
    const resp = await fetch('/api/update/manifest', { cache: 'no-cache' })
    if (!resp.ok) throw new Error(`manifest HTTP ${resp.status}`)
    mfJson = await resp.json()
    void opfsWrite('meta', 'manifest_latest.json', new TextEncoder().encode(JSON.stringify(mfJson)))
  } catch (err) {
    const cachedMf = await opfsRead('meta', 'manifest_latest.json')
    if (!cachedMf) throw err
    mfJson = JSON.parse(new TextDecoder().decode(cachedMf))
  }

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
  await loadAudioXml()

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
  }
}

function parsePvfDirectory(headBuf: Uint8Array): void {
  const dv = new DataView(headBuf.buffer, headBuf.byteOffset, headBuf.byteLength)
  const guidLen = dv.getUint32(0, true)
  const hOff = 4 + guidLen
  const treeLen = dv.getUint32(hOff + 4, true)
  const treeKey = dv.getUint32(hOff + 8, true)
  const fileCount = dv.getUint32(hOff + 12, true)
  const treeStart = hOff + 16
  pvfBodyBase = treeStart + treeLen

  const treeCopy = headBuf.slice(treeStart, treeStart + treeLen)
  pvfDecryptInPlace(treeCopy, treeKey, false)
  if (pvfCrc32(treeCopy, fileCount) === treeKey) {
    pvfLegacyXor = false
  } else {
    pvfLegacyXor = true
    treeCopy.set(headBuf.subarray(treeStart, treeStart + treeLen))
    pvfDecryptInPlace(treeCopy, treeKey, true)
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

async function loadAudioXml(): Promise<void> {
  const entry = manifestByLower.get('audio.xml')
  if (!entry) return
  const cacheKey = `audio_${entry.sha256.slice(0, 16)}.xml`
  let raw = await opfsRead('meta', cacheKey)
  if (!raw) {
    raw = await fetchBytes(fileApiUrl(entry.path))
    void opfsWrite('meta', cacheKey, raw)
  }
  const xml = new TextDecoder('utf-8').decode(raw)
  const music: Record<string, string> = {}
  const effects: Record<string, string> = {}
  const random: Record<string, string[]> = {}

  // Fast regex scan over audio.xml (<MUSIC>, <AMBIENT>, <EFFECT>, <RANDOM>)
  const tagRe = /<(MUSIC|EFFECT|AMBIENT)\s+[^>]*?ID="([^"]+)"[^>]*?FILE="([^"]+)"/gi
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(xml)) !== null) {
    const kind = m[1].toUpperCase()
    const id = m[2].toUpperCase()
    const file = m[3].replace(/\\/g, '/').toLowerCase()
    if (kind === 'MUSIC' || file.endsWith('.ogg')) {
      const mf = manifestByLower.get(file)
      music[id] = mf ? mf.path : m[3].replace(/\\/g, '/')
    } else {
      effects[id] = file
    }
  }

  const randBlockRe = /<RANDOM\s+[^>]*?ID="([^"]+)"[^>]*>([\s\S]*?)<\/RANDOM>/gi
  while ((m = randBlockRe.exec(xml)) !== null) {
    const rid = m[1].toUpperCase()
    const body = m[2]
    const items: string[] = []
    const itemRe = /ID="([^"]+)"/gi
    let im: RegExpExecArray | null
    while ((im = itemRe.exec(body)) !== null) items.push(im[1].toUpperCase())
    if (items.length > 0) random[rid] = items
  }

  audioTags = { music, effects, random }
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

async function loadAudioByTagOrPath(idOrPath: string): Promise<{ kind: 'bgm' | 'sfx'; bytes: Uint8Array } | null> {
  let key = idOrPath.trim().toUpperCase()
  // Resolve RANDOM sound group if needed (pick random variant)
  if (audioTags.random[key]?.length) {
    const list = audioTags.random[key]
    key = list[Math.floor(Math.random() * list.length)]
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
    return { kind: 'bgm', bytes: raw }
  }
  // 2. Check EFFECT map (sounds/.../*.wav inside SoundPacks/*.npk)
  const wavPath = audioTags.effects[key] ?? (idOrPath.toLowerCase().endsWith('.wav') ? normalizePvfPath(idOrPath) : '')
  if (wavPath) {
    const raw = await fetchNpkSubBlob(wavPath, true)
    if (raw) return { kind: 'sfx', bytes: raw }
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
    return { kind: 'bgm', bytes: raw }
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
        const res = await initEngine((pct, text) => {
          ;(self as unknown as Worker).postMessage({ id, progress: true, pct, text })
        })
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
        for (const p of paths) {
          const norm = normalizePvfPath(p)
          const b = bytesMap.get(norm)
          if (!b) continue
          anis[norm] = parseBinaryAni(norm, b)
        }
        reply({ anis })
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
          reply({ audio: { kind: res.kind, buf: copy.buffer } }, [copy.buffer])
        }
        break
      }
      case 'resolveString': {
        const resolved = await resolveStringLinks(String(msg.text || ''))
        reply({ text: resolved })
        break
      }
      default:
        throw new Error(`Unknown worker op: ${msg.op}`)
    }
  } catch (e) {
    fail(e)
  }
}
