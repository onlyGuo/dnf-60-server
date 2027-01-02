// OPFS / IndexedDB 缓存命名与 manifest 缓存槽的纯函数（可 node:test，不依赖 DOM）。
// 裁决（t11 §5.4）：
//  - A12/ch12 沿用旧根 dnf-a12-pvf-opfs-v1 与旧 IDB dnf-a12-pvf-idb-v1（兼容既有缓存，零重拉）；
//  - 非 A12 用 dnf-pvf-opfs-v2-<safeProfileId> / dnf-pvf-idb-v2-<safeProfileId>；
//  - manifest_latest.json 兼容保留，同时写 manifest_<version>.json 槽 + 每 profile 的指针槽；
//    回退读取时必须校验 Script.pvf 指纹/profile 匹配，绝不跨版本回退到旧 A12 manifest。
import type { VersionProfile } from './types.ts'

export const LEGACY_A12_OPFS_ROOT = 'dnf-a12-pvf-opfs-v1'
export const LEGACY_A12_IDB_NAME = 'dnf-a12-pvf-idb-v1'
export const OPFS_V2_PREFIX = 'dnf-pvf-opfs-v2-'
export const IDB_V2_PREFIX = 'dnf-pvf-idb-v2-'
export const MANIFEST_LATEST_KEY = 'manifest_latest.json'
export const A12_PROFILE_ID = 'ch12'

/** 仅保留 [a-z0-9_-]，其余替换为 '_'（限制长度 40）；空串回退为 'unknown'。 */
export function safeProfileToken(profileId: string | null | undefined): string {
  const t = (profileId ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+/, '').slice(0, 40)
  return t || 'unknown'
}

/** profileId → OPFS 根目录名（ch12 沿用旧根，其余走 v2 隔离根）。 */
export function opfsRootForProfile(profileId: string | null | undefined): string {
  const token = safeProfileToken(profileId)
  if (token === A12_PROFILE_ID) return LEGACY_A12_OPFS_ROOT
  return `${OPFS_V2_PREFIX}${token}`
}

export function idbNameForProfile(profileId: string | null | undefined): string {
  const token = safeProfileToken(profileId)
  if (token === A12_PROFILE_ID) return LEGACY_A12_IDB_NAME
  return `${IDB_V2_PREFIX}${token}`
}

/** manifest 版本槽键（sanitize 后），如 manifest_c09ef03c5178c861.json。 */
export function manifestSlotKey(manifestVersion: string): string {
  const safe = (manifestVersion || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
  return `manifest_${safe}.json`
}

/** 每个 profile 最近一次成功拉取的 manifest 指针槽（用于离线回退时按 profile 找槽，不读全局 latest）。 */
export function manifestPointerKey(profileId: string | null | undefined): string {
  return `manifest_slot_${safeProfileToken(profileId)}.json`
}

export interface CachedManifestPointer {
  profileId: string
  manifestVersion: string
  pvfSha256: string
  pvfSize: number
  exeFile?: string
  exeSha256?: string
}

export interface ManifestFileLike {
  path: string
  size?: number
  sha256?: string
}

export interface ManifestLike {
  version?: string
  files?: ManifestFileLike[]
  /** 新格式追加字段（旧格式没有仍兼容）。 */
  profileId?: string
  pvfSha256?: string
}

function findManifestFile(manifest: ManifestLike, predicate: (lowerPath: string, base: string) => boolean): ManifestFileLike | undefined {
  const files = Array.isArray(manifest.files) ? manifest.files : []
  for (const f of files) {
    if (!f || typeof f.path !== 'string') continue
    const lower = f.path.replace(/\\/g, '/').toLowerCase()
    const base = lower.slice(lower.lastIndexOf('/') + 1)
    if (predicate(lower, base)) return f
  }
  return undefined
}

export function findManifestPvf(manifest: ManifestLike): ManifestFileLike | undefined {
  return findManifestFile(manifest, (_l, base) => base === 'script.pvf')
}

export function findManifestExe(manifest: ManifestLike, exeFile: string): ManifestFileLike | undefined {
  const want = exeFile.toLowerCase()
  return findManifestFile(manifest, (_l, base) => base === want)
}

/**
 * 校验缓存的 manifest 是否属于给定 profile（用于离线回退；防跨版本串用）。
 *  - manifest 必须含 Script.pvf 条目；
 *  - profile.detect.pvf 非 null 时：Script.pvf 的 sha256/size 必须相等；
 *  - profile.detect.exe 非 null 时：manifest 中存在同名 exe 且 sha256/size 相等；
 *  - profile 两者都为 null（无任何指纹）→ 不可校验，返回 false。
 */
export function manifestMatchesProfile(manifest: unknown, profile: VersionProfile | null | undefined): boolean {
  if (!profile || !manifest || typeof manifest !== 'object') return false
  const mf = manifest as ManifestLike
  const pvf = findManifestPvf(mf)
  if (!pvf || !pvf.sha256) return false
  const detPvf = profile.detect.pvf
  const detExe = profile.detect.exe
  if (!detPvf && !detExe) return false
  if (detPvf) {
    if (pvf.sha256.toLowerCase() !== detPvf.sha256.toLowerCase()) return false
    if (typeof pvf.size === 'number' && pvf.size !== detPvf.size) return false
  }
  if (detExe) {
    const exe = findManifestExe(mf, detExe.file)
    if (!exe || !exe.sha256) return false
    if (exe.sha256.toLowerCase() !== detExe.sha256.toLowerCase()) return false
    if (typeof exe.size === 'number' && exe.size !== detExe.size) return false
  }
  // 新格式带 profileId 时必须与目标一致
  if (typeof mf.profileId === 'string' && mf.profileId && mf.profileId !== profile.profileId) return false
  return true
}

/** 从 manifest 取 Script.pvf 指纹（size 缺省 0 表示未声明）。 */
export function manifestPvfFingerprint(manifest: ManifestLike): { sha256: string; size?: number } | null {
  const pvf = findManifestPvf(manifest)
  if (!pvf || !pvf.sha256) return null
  return { sha256: pvf.sha256.toLowerCase(), ...(typeof pvf.size === 'number' ? { size: pvf.size } : {}) }
}

/** 从 manifest 按 exe 文件名（DNF.exe/DNF_test.exe）查指纹。 */
export function manifestExeFingerprint(manifest: ManifestLike, exeFile: string): { file: string; sha256: string; size?: number } | null {
  const exe = findManifestExe(manifest, exeFile)
  if (!exe || !exe.sha256) return null
  return { file: exeFile, sha256: exe.sha256.toLowerCase(), ...(typeof exe.size === 'number' ? { size: exe.size } : {}) }
}
