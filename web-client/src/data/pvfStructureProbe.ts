// 线 A（t46/R2-A1）：main 线程的 PVF 结构观测探针。
// 仅在内容指纹无法 exact（PVF sha 漂移 / 无 PVF 精确指纹如 ch5）时运行：通过 /api/update/file Range
// 读取 Script.pvf 的头部 + 目录树 + 核心 .lst / ruleFile 文本 + 样本（.chr/.mob/.skl/.atk/.map/.ani），
// 产出 PvfStructureMaterials（不含 expected 期望值），再交给 physicsProfile.resolvePhysicsVersion 按候选档案
// 各自期望评估结构校验（复用 t13 的 evaluatePvfStructure 规则，不修改 pvfWorker / pvfFormat）。
import { normalizePvfPath, pvfCrc32, pvfDecryptInPlace } from '../pvfFormat'
import type { PvfStructureMaterials } from './physicsProfile'

const CP949 = new TextDecoder('euc-kr')
const GBK = new TextDecoder('gbk')
const ASCII = new TextDecoder('ascii')

/** 结构观测需要的核心 lists（A12/A5 档案 pvf.lists 的键；只做存在性 + 条目数统计）。 */
const CORE_LISTS = [
  'character/character.lst',
  'npc/npc.lst',
  'town/town.lst',
  'region/region.lst',
  'quest/quest.lst',
  'monster/monster.lst',
  'itemshop/itemshop.lst',
  'passiveobject/passiveobject.lst',
]
const CORE_RULE_FILES = ['etc/etcparameter.etc', 'etc/serverparameter.etc']
const SAMPLE_PICKS: Record<string, number> = { '.chr': 3, '.mob': 3, '.skl': 3, '.atk': 6, '.map': 3, '.ani': 3 }

export interface PvfStructureProbeResult {
  ok: boolean
  /** 网络/HTTP 获取失败（区别于「结构校验不通过」：后者会返回 ok=true + 不通过的 materials）。 */
  fetchFailed?: boolean
  error?: string
  materials?: PvfStructureMaterials
}

interface PvfEntryMetaLite {
  num: number
  len: number
  key: number
  off: number
}

interface ManifestFileLite {
  path?: string
  size?: number
  sha256?: string
}

function baseNameLower(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase().split('/').pop() ?? ''
}

function fileApiUrl(relPath: string): string {
  return `/api/update/file?path=${encodeURIComponent(relPath)}`
}

/** 读取 [start, end] 字节（HTTP Range）；服务器忽略 Range（200）时从整文件切片。 */
async function fetchRange(fetchImpl: typeof fetch, url: string, start: number, end: number): Promise<Uint8Array> {
  const resp = await fetchImpl(url, { headers: { Range: `bytes=${start}-${end}` } })
  if (!resp.ok && resp.status !== 206) throw new Error(`HTTP ${resp.status} for ${url}`)
  const ab = await resp.arrayBuffer()
  const all = new Uint8Array(ab)
  if (resp.status === 206) return all
  // 200：服务器不支持 Range，返回整文件——切片到请求区间
  if (all.byteLength <= end) return all.subarray(start)
  return all.subarray(start, end + 1)
}

function u32(dv: DataView, off: number): number {
  return dv.getUint32(off, true)
}

/**
 * 探测 Script.pvf 的真实结构观测。成功返回 materials（即便结构校验不通过也返回 ok=true，由评估器判定失败）；
 * 网络/HTTP 失败返回 { ok:false, fetchFailed:true }。
 */
export async function probePvfStructureFromManifest(
  manifest: { files?: Array<{ path?: string; size?: number; sha256?: string }> | null },
  fetchImpl: typeof fetch = fetch,
): Promise<PvfStructureProbeResult> {
  const files: ManifestFileLite[] = Array.isArray(manifest?.files) ? manifest.files : []
  const pvfFile = files.find((f) => typeof f?.path === 'string' && baseNameLower(f.path) === 'script.pvf')
  const audioFile = files.find((f) => typeof f?.path === 'string' && baseNameLower(f.path) === 'audio.xml')
  const hasExe = files.some((f) => typeof f?.path === 'string' && ['dnf.exe', 'dnf_test.exe'].includes(baseNameLower(f.path)))
  const emptyMaterials = (h: PvfStructureMaterials['header'], crcOk = false): PvfStructureMaterials => ({
    header: h,
    crcOk,
    legacyXor: false,
    listExists: {},
    ruleFileTexts: {},
    samples: {},
    audioXmlReadable: false,
    manifestHasPvf: !!pvfFile,
    manifestHasExe: hasExe,
  })
  if (!pvfFile || !pvfFile.path) {
    return { ok: true, materials: emptyMaterials({ guidLen: 0, guid: '', formatVersion: 0, treeLength: 0, treeKey: 0, fileCount: 0, bodyBase: 0, headByteLength: 0 }) }
  }
  const url = fileApiUrl(pvfFile.path)
  let head: Uint8Array
  let byteLength = 0
  let treeStart = 0
  let bodyBase = 0
  let header: PvfStructureMaterials['header']
  let legacyXor = false
  let crcOk = false
  let tree: Map<string, PvfEntryMetaLite>
  try {
    const probe = await fetchRange(fetchImpl, url, 0, 127)
    const pdv = new DataView(probe.buffer, probe.byteOffset, probe.byteLength)
    if (probe.byteLength < 4) throw new Error('PVF 头不足 4 字节')
    const guidLen = pdv.getUint32(0, true)
    if (guidLen <= 0 || guidLen > 4096) throw new Error(`PVF 头 guidLen 非法（${guidLen}）`)
    // 补读 4+guidLen+16 字节以取 formatVersion/treeLen/treeKey/fileCount
    let hdrPart = probe
    if (probe.byteLength < 4 + guidLen + 16) hdrPart = await fetchRange(fetchImpl, url, 0, 4 + guidLen + 16 - 1)
    const hdv = new DataView(hdrPart.buffer, hdrPart.byteOffset, hdrPart.byteLength)
    const hOff = 4 + guidLen
    const formatVersion = hdv.getUint32(hOff, true)
    const treeLen = hdv.getUint32(hOff + 4, true)
    const treeKey = hdv.getUint32(hOff + 8, true)
    const fileCount = hdv.getUint32(hOff + 12, true)
    if (treeLen <= 0 || treeLen > 512 * 1024 * 1024) throw new Error(`PVF 目录树长度非法（${treeLen}）`)
    treeStart = hOff + 16
    bodyBase = treeStart + treeLen
    byteLength = 4 + guidLen + 16 + treeLen
    head = await fetchRange(fetchImpl, url, 0, byteLength - 1)
    let guid = ''
    if (probe.byteLength >= 4 + guidLen) guid = ASCII.decode(probe.subarray(4, 4 + guidLen)).replace(/\0+$/, '').trim()
    header = { guidLen, guid, formatVersion, treeLength: treeLen, treeKey, fileCount, bodyBase, headByteLength: head.byteLength }

    // 解密目录树（标准 rotr6-xor；失败再试 legacy 变体）并注意与 head 对照
    if (head.byteLength < treeStart + treeLen) throw new Error('PVF 头读取不足（目录树被截断）')
    const rawTree = head.subarray(treeStart, treeStart + treeLen)
    const t1 = new Uint8Array(rawTree)
    pvfDecryptInPlace(t1, treeKey, false)
    if (pvfCrc32(t1, fileCount) === treeKey) {
      legacyXor = false
      crcOk = true
      tree = parseTree(t1, fileCount)
    } else {
      const t2 = new Uint8Array(rawTree)
      pvfDecryptInPlace(t2, treeKey, true)
      legacyXor = true
      crcOk = pvfCrc32(t2, fileCount) === treeKey
      tree = parseTree(t2, fileCount)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/^HTTP \d+/.test(msg) || /fetch|network|Failed|ECONN|timeout/i.test(msg)) {
      return { ok: false, fetchFailed: true, error: msg }
    }
    // 头/树解析失败：结构校验必然不通过（headerOk=false / crcOk=false），交给评估器判 rejected
    return {
      ok: true,
      materials: emptyMaterials(
        { guidLen: 0, guid: '', formatVersion: 0, treeLength: 0, treeKey: 0, fileCount: 0, bodyBase: 0, headByteLength: 0 },
        false,
      ),
      error: msg,
    }
  }

  const fetchFailedError = (err: unknown): PvfStructureProbeResult => ({ ok: false, fetchFailed: true, error: err instanceof Error ? err.message : String(err) })
  const fetchEntryBytes = async (paths: string[]): Promise<Map<string, Uint8Array>> => {
    const want: Array<{ p: string; meta: PvfEntryMetaLite }> = []
    const seen = new Set<string>()
    for (const p of paths) {
      const norm = normalizePvfPath(p)
      if (!norm || seen.has(norm)) continue
      seen.add(norm)
      const m = tree.get(norm)
      if (m) want.push({ p: norm, meta: m })
    }
    const out = new Map<string, Uint8Array>()
    if (want.length === 0) return out
    want.sort((a, b) => a.meta.off - b.meta.off)
    // 合并相邻区间（gap ≤ 96KB、span ≤ 1.5MB）减少 Range 往返（同 pvfWorker 策略）
    const MAX_GAP = 96 * 1024
    const MAX_SPAN = 1536 * 1024
    let i = 0
    while (i < want.length) {
      const first = want[i]
      let rangeStart = bodyBase + first.meta.off
      let rangeEnd = rangeStart + ((first.meta.len + 3) & ~3) - 1
      let j = i + 1
      while (j < want.length) {
        const nx = want[j]
        const nStart = bodyBase + nx.meta.off
        const nEnd = nStart + ((nx.meta.len + 3) & ~3) - 1
        if (nStart - rangeEnd <= MAX_GAP && nEnd - rangeStart <= MAX_SPAN) {
          rangeEnd = Math.max(rangeEnd, nEnd)
          j++
        } else break
      }
      const slice = await fetchRange(fetchImpl, url, rangeStart, rangeEnd)
      for (let k = i; k < j; k++) {
        const it = want[k]
        const padded = (it.meta.len + 3) & ~3
        const rel = bodyBase + it.meta.off - rangeStart
        if (rel < 0 || rel + padded > slice.byteLength) continue
        const enc = new Uint8Array(slice.subarray(rel, rel + padded))
        if (it.meta.len > 0) pvfDecryptInPlace(enc, it.meta.key, legacyXor)
        out.set(it.p, it.meta.len === 0 ? new Uint8Array(0) : enc.subarray(0, it.meta.len))
      }
      i = j
    }
    return out
  }
  const decodeText = (normPath: string, b: Uint8Array): string => (normPath.includes('.chn.') ? GBK.decode(b) : CP949.decode(b))

  try {
    // 核心 .lst 文本与规则文件
    const textBytes = await fetchEntryBytes([...CORE_LISTS, ...CORE_RULE_FILES])
    const listExists: Record<string, boolean> = {}
    const listEntryCounts: Record<string, number> = {}
    for (const p of CORE_LISTS) {
      const norm = normalizePvfPath(p)
      const b = textBytes.get(norm)
      listExists[norm] = !!b
      if (b) {
        const txt = decodeText(norm, b)
        listEntryCounts[norm] = txt.split(/\r?\n/).filter((l) => l.trim() && !/^\s*\/\//.test(l)).length
      }
    }
    const ruleFileTexts: Record<string, string | null> = {}
    for (const p of CORE_RULE_FILES) {
      const b = textBytes.get(normalizePvfPath(p))
      ruleFileTexts[p] = b ? decodeText(normalizePvfPath(p), b) : null
    }

    // 样本：按扩展名取最大的若干（同 pvfWorker 的 picks；.ani 过滤 len<=4 空文件）
    const buckets: Record<string, Array<{ p: string; len: number }>> = { '.chr': [], '.mob': [], '.skl': [], '.atk': [], '.map': [], '.ani': [] }
    for (const [p, meta] of tree) {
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
      for (const c of cands.slice(0, SAMPLE_PICKS[ext])) selected.push({ p: c.p, ext })
    }
    const sampleBytes = await fetchEntryBytes(selected.map((s) => s.p))
    const textsOf = (ext: string): string[] =>
      selected
        .filter((s) => s.ext === ext)
        .map((s) => {
          const norm = normalizePvfPath(s.p)
          const b = sampleBytes.get(norm)
          return b ? decodeText(norm, b) : ''
        })
        .filter((t) => t.length > 0)
    const aniBytes = selected
      .filter((s) => s.ext === '.ani')
      .map((s) => sampleBytes.get(normalizePvfPath(s.p)))
      .filter((b): b is Uint8Array => !!b)

    // audio.xml 可读性（manifest 中存在且可读、含标签）
    let audioXmlReadable = false
    if (audioFile && audioFile.path) {
      let ax: Uint8Array
      try {
        ax = await fetchRange(fetchImpl, fileApiUrl(audioFile.path), 0, Math.max(0, (audioFile.size ?? 0) - 1 || 0))
      } catch (err) {
        return fetchFailedError(err)
      }
      const xml = new TextDecoder('utf-8').decode(ax)
      audioXmlReadable = xml.length > 0 && /<MUSIC|<EFFECT|<AMBIENT|<RANDOM/i.test(xml)
    }

    const materials: PvfStructureMaterials = {
      header,
      crcOk,
      legacyXor,
      listExists,
      listEntryCounts,
      ruleFileTexts,
      samples: {
        chrTexts: textsOf('.chr'),
        mobTexts: textsOf('.mob'),
        sklTexts: textsOf('.skl'),
        atkTexts: textsOf('.atk'),
        mapTexts: textsOf('.map'),
        aniBytes,
      },
      audioXmlReadable,
      manifestHasPvf: true,
      manifestHasExe: hasExe,
    }
    return { ok: true, materials }
  } catch (err) {
    return fetchFailedError(err)
  }
}

function parseTree(treeBytes: Uint8Array, fileCount: number): Map<string, PvfEntryMetaLite> {
  const out = new Map<string, PvfEntryMetaLite>()
  const dv = new DataView(treeBytes.buffer, treeBytes.byteOffset, treeBytes.byteLength)
  let tc = 0
  for (let i = 0; i < fileCount && tc + 8 <= treeBytes.byteLength; i++) {
    const num = dv.getUint32(tc, true)
    const pathLen = dv.getUint32(tc + 4, true)
    tc += 8
    if (pathLen === 0 || pathLen > 2048 || tc + pathLen + 12 > treeBytes.byteLength) break
    let end = tc + pathLen
    while (end > tc && treeBytes[end - 1] === 0) end--
    const rawPath = CP949.decode(treeBytes.subarray(tc, end)).replace(/\\/g, '/').toLowerCase()
    tc += pathLen
    const len = dv.getUint32(tc, true)
    const key = dv.getUint32(tc + 4, true)
    const off = dv.getUint32(tc + 8, true)
    tc += 12
    out.set(normalizePvfPath(rawPath), { num, len, key, off })
  }
  return out
}
