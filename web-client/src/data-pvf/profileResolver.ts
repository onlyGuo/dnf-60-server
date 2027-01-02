// 版本 Profile 解析：指纹匹配 + matched→mode 统一规则（t6/t11 §5.3 + t33 rev2 resolution-cases）。
// 关键约束（captain 裁决）：
//  - matched 枚举：exact | drifted | compatible | unknown（取消 default/fallback）；
//  - mode 枚举：exact | drifted | compatible | pvf-only | rejected；
//  - unknown → rejected：不进入依赖引擎常量的玩法，禁止套用 A12 常量，不做「无匹配 pvf-only」；
//  - 仅当 profile 命中（matched∈{exact,drifted,compatible}）且 engine===null 或 fallbackPolicy==='pvf-only'
//    时才 mode='pvf-only'（禁用依赖引擎常量的行为并告警）；
//  - 任何情况都不得静默套用 A12；drifted/compatible 必须告警。
import type {
  VersionFingerprint,
  VersionMatch,
  VersionMode,
  VersionProfile,
  VersionResolution,
  VersionStructureCheck,
} from './types.ts'
import { A12_BASELINE_PROFILE, A5_DRAFT_PROFILE, BUILTIN_PROFILES } from './profiles.ts'
import { parsePvfScript } from './scriptParser.ts'
import { parseAtkScript } from './atkParser.ts'
import { parseChrScript } from './chrParser.ts'
import { parseMobScript } from './mobParser.ts'
import { parseSklScript } from './sklParser.ts'
import { parseBinaryAni } from '../pvfFormat.ts'

export interface ResolveOptions {
  /** 候选档案集合，默认内置 ch12/ch5；t24 可传入覆盖档案。 */
  profiles?: readonly VersionProfile[]
  /** 显式日志回调（诊断可观测；不传时调用方读取返回的 warnings）。 */
  onLog?: (level: 'info' | 'warn', message: string) => void
}

function normSha(s: string | null | undefined): string {
  return (s ?? '').trim().toLowerCase()
}

/** 单条档案的匹配结果（不含 mode 映射）。 */
export type ProfileMatchKind = 'exact' | 'drifted' | 'compatible' | null

export interface ProfileMatchAttempt {
  profile: VersionProfile
  matched: Exclude<VersionMatch, 'unknown'> | null
  warnings: string[]
  reasons: string[]
}

/** 非 exe 的软指纹（exe.sha256 由 exeOk 单独判定，不重复计入，RB-01）。 */
function softFingerprintHits(profile: VersionProfile, fp: VersionFingerprint): string[] {
  const hits: string[] = []
  const det = profile.detect
  const pvf = fp.pvf
  if (det.scriptVersion && fp.scriptVersion && String(fp.scriptVersion).trim() === det.scriptVersion.trim()) hits.push('scriptVersion')
  if (det.pvf && pvf) {
    if (typeof pvf.size === 'number' && pvf.size === det.pvf.size) hits.push('pvf.size')
    if (typeof pvf.entries === 'number' && pvf.entries === det.pvf.entries) hits.push('pvf.entries')
    if (pvf.header && typeof pvf.header.formatVersion === 'number' && pvf.header.formatVersion === det.pvf.header.formatVersion) hits.push('pvf.header.formatVersion')
    if (pvf.header && typeof pvf.header.treeLength === 'number' && pvf.header.treeLength === det.pvf.header.treeLength) hits.push('pvf.header.treeLength')
    if (pvf.header && typeof pvf.header.fileCount === 'number' && pvf.header.fileCount === det.pvf.header.fileCount) hits.push('pvf.header.fileCount')
    if (pvf.header && typeof pvf.header.treeKey === 'number' && pvf.header.treeKey === det.pvf.header.treeKey) hits.push('pvf.header.treeKey')
    if (typeof pvf.legacyXor === 'boolean' && pvf.legacyXor === det.pvf.legacyXor) hits.push('pvf.legacyXor')
  }
  if (fp.entryCounts && det.entryCounts) {
    const keys = Object.keys(det.entryCounts)
    if (keys.length > 0 && keys.every((k) => fp.entryCounts && fp.entryCounts[k] === det.entryCounts![k])) hits.push('entryCounts')
  }
  return hits
}

/**
 * 结构校验结果（t6 §6.3）：headerOk/listsOk/ruleFilesOk 必须全 true；samplesOk/audioXmlOk 若提供则也须 true。
 * 返回 null 表示调用方未提供 structure（非 exact 一律不匹配，RB-01）。
 */
function structurePassed(fp: VersionFingerprint): boolean | null {
  const s: VersionStructureCheck | null | undefined = fp.structure
  if (!s) return null
  return s.headerOk === true && s.listsOk === true && s.ruleFilesOk === true && s.samplesOk !== false
}

/** RB-01 原话：exact 路径下 structure 一旦提供且 headerOk/listsOk/ruleFilesOk 任一 false 必须拒绝（samplesOk 不否决 exact）。 */
function structureCoreFailed(fp: VersionFingerprint): boolean {
  const s = fp.structure
  if (!s) return false
  return s.headerOk !== true || s.listsOk !== true || s.ruleFilesOk !== true
}

function driftPolicyAllows(profile: VersionProfile): boolean {
  return profile.compat.driftPolicy !== 'reject'
}

/**
 * 对单个档案进行指纹匹配（修订版 RB-01/RB-02）：
 *  - exact：profile 声明 detect.pvf 且 observed pvf sha256+size 相等；若 profile 声明 detect.exe，observed exe 必须匹配
 *           （t6 §6.2「detect.pvf.sha256、detect.exe.sha256 全等」；exe 不符不得 exact → 不匹配）；
 *  - drifted：profile 声明 detect.pvf 且 observed pvf sha/size 漂移，须 driftPolicy 允许 + 结构校验通过（structOk === true）
 *             + 证据充分（code 命中 / exe 命中且至少 1 项非 exe 软指纹 / ≥2 项非 exe 软指纹，pvf.size 不单独成立）；
 *  - compatible：无 exact/drifted 命中（profile 无 detect.pvf，或 observed 未给 pvf 指纹）时，须结构校验通过 + exe 指纹命中；
 *               structOk 为 null/false 一律不匹配。
 */
export function matchProfile(profile: VersionProfile, fp: VersionFingerprint): ProfileMatchAttempt {
  const warnings: string[] = []
  const reasons: string[] = []
  const det = profile.detect
  const pvf = fp.pvf ?? null
  const exe = fp.exe ?? null
  const codeMatch = typeof fp.code === 'string' && fp.code.length > 0 && fp.code === profile.profileId
  const structOk = structurePassed(fp)
  const exeOk = !!det.exe && !!exe && !!exe.sha256 && normSha(exe.sha256) === normSha(det.exe.sha256)
  const observedPvfSha = pvf && pvf.sha256 ? normSha(pvf.sha256) : ''
  const softHits = softFingerprintHits(profile, fp)

  // 1) exact / drifted：profile 声明了 detect.pvf 且 observed 给了 pvf 指纹
  if (det.pvf && observedPvfSha) {
    const pvfShaOk = observedPvfSha === normSha(det.pvf.sha256)
    const pvfSizeOk = typeof pvf!.size !== 'number' || pvf!.size === det.pvf.size
    if (pvfShaOk && pvfSizeOk) {
      // t6 §6.3/RB-01：structure 一旦由调用方提供且未通过（header/lists/ruleFiles/samples 任一失败），
      // 即便 PVF 指纹精确匹配也拒绝（防止损坏/不兼容 PVF 套用引擎常量）；未提供 structure 时 exact 仍可命中。
      if (structureCoreFailed(fp)) {
        warnings.push(`[${profile.profileId}] PVF 指纹精确匹配，但结构校验核心项未通过（headerOk/listsOk/ruleFilesOk 任一非 true）→ 拒绝（t6 §6.3/§6.4）`)
        return { profile, matched: null, warnings, reasons }
      }
      if (!det.exe || exeOk) {
        if (!codeMatch && fp.code) warnings.push(`[${profile.profileId}] code ${fp.code} 与 profileId 不一致，但 PVF 指纹精确匹配`)
        reasons.push('pvf.sha256')
        if (exeOk) reasons.push('exe.sha256')
        return { profile, matched: 'exact', warnings, reasons }
      }
      // t6 §6.2：exact 要求 detect.exe.sha256 也相等；exe 不符不得 exact（RB-02 选 (a)：落到 rejected，不走 drifted）
      warnings.push(`[${profile.profileId}] Script.pvf 指纹精确匹配，但 exe 指纹与 detect.exe 不一致（observed=${exe?.sha256 ?? '缺失'}）→ 不得 exact，不匹配（t6 §6.2）`)
      return { profile, matched: null, warnings, reasons }
    }
    // PVF 指纹漂移：必须结构校验通过 + driftPolicy 允许 + 证据充分
    if (!driftPolicyAllows(profile)) {
      warnings.push(`[${profile.profileId}] PVF 指纹漂移但 driftPolicy=reject，不匹配`)
      return { profile, matched: null, warnings, reasons }
    }
    if (structOk !== true) {
      warnings.push(
        `[${profile.profileId}] PVF 指纹漂移，但结构校验${structOk === null ? '未提供（structure 缺省）' : '失败'} → 不匹配（t6 §6.2/§6.3 要求结构校验通过）`,
      )
      return { profile, matched: null, warnings, reasons }
    }
    // RB-01：漂移证据必须有 code 或 exe 命中（exe 命中时还需至少 1 项非 exe 软指纹佐证）；
    // pvf.size 永远不单独成立，软指纹也不能在无 code/exe 时自证。
    const evidence = codeMatch || (exeOk && softHits.length >= 1)
    if (!evidence) {
      warnings.push(`[${profile.profileId}] PVF 指纹漂移且结构校验通过，但证据不足（需 code 命中，或 exe 命中且至少 1 项非 exe 软指纹；pvf.size 不单独成立）→ 不匹配`)
      return { profile, matched: null, warnings, reasons }
    }
    warnings.push(
      `[${profile.profileId}] PVF 指纹漂移（pvfSha 旧=${det.pvf.sha256.slice(0, 12)}… 新=${observedPvfSha.slice(0, 12)}…）；driftPolicy=${profile.compat.driftPolicy}，结构校验通过` +
        (softHits.length ? `，软指纹: ${softHits.join(', ')}` : ''),
    )
    reasons.push('pvfDrift')
    if (codeMatch) reasons.push('code')
    if (exeOk) reasons.push('exe.sha256')
    reasons.push(...softHits)
    return { profile, matched: 'drifted', warnings, reasons }
  }

  // 2) compatible：profile 无 detect.pvf 或 observed 未给 pvf 指纹；必须结构校验通过且 exe 指纹命中
  if (structOk !== true) {
    if (structOk === false) warnings.push(`[${profile.profileId}] 结构校验失败，不匹配`)
    return { profile, matched: null, warnings, reasons }
  }
  if (exeOk) {
    warnings.push(
      `[${profile.profileId}] 无 PVF 精确指纹，exe 指纹命中且结构校验通过${softHits.length ? `（软指纹: ${softHits.join(', ')}）` : ''} → compatible（需告警）`,
    )
    reasons.push('exe.sha256', ...softHits)
    return { profile, matched: 'compatible', warnings, reasons }
  }
  if (codeMatch && !det.pvf && !det.exe) {
    // 无任何指纹可比对的草稿档案：code 命中 + 结构校验通过 → compatible（不能宣称 exact）
    warnings.push(`[${profile.profileId}] 仅凭 code 命中且档案无指纹可比对 → compatible（需告警）`)
    reasons.push('code')
    return { profile, matched: 'compatible', warnings, reasons }
  }

  return { profile, matched: null, warnings, reasons }
}

/** 选择命中最具体的档案：exact > drifted > compatible；同级取软指纹命中更多/首个。 */
function pickBest(attempts: ProfileMatchAttempt[]): ProfileMatchAttempt | null {
  const rank: Record<string, number> = { exact: 3, drifted: 2, compatible: 1 }
  let best: ProfileMatchAttempt | null = null
  for (const a of attempts) {
    if (!a.matched) continue
    if (!best || rank[a.matched] > rank[best.matched!] || (rank[a.matched] === rank[best.matched!] && a.reasons.length > best.reasons.length)) {
      best = a
    }
  }
  return best
}

/**
 * matched → mode 的统一映射（t33 resolution-cases 规则；禁止把 unknown 映射为 pvf-only）。
 * 返回 null 表示 matched 非 unknown 但 profile 缺失（调用方应视为无效输入）。
 */
export function resolveMatchedMode(
  matched: VersionMatch,
  profile: VersionProfile | null | undefined,
): { mode: VersionMode; engineConstantsAllowed: boolean; profileId: string | null; warn: boolean } | null {
  if (matched === 'unknown') {
    return { mode: 'rejected', engineConstantsAllowed: false, profileId: null, warn: true }
  }
  if (!profile) return null
  const pvfOnly = profile.engine === null || profile.compat?.fallbackPolicy === 'pvf-only'
  if (pvfOnly) return { mode: 'pvf-only', engineConstantsAllowed: false, profileId: profile.profileId, warn: true }
  return { mode: matched, engineConstantsAllowed: true, profileId: profile.profileId, warn: matched !== 'exact' }
}

function collectMissingFields(profile: VersionProfile): string[] {
  const missing: string[] = []
  if (profile.engine === null) missing.push('engine')
  if (profile.detect.pvf === null) missing.push('detect.pvf')
  if (profile.detect.exe === null) missing.push('detect.exe')
  if (profile.detect.scriptVersion === null) missing.push('detect.scriptVersion')
  if (profile.detect.manifestVersion === null) missing.push('detect.manifestVersion')
  if (profile.assets.audioIndex === null) missing.push('assets.audioIndex')
  if (profile.authority.protocol.cmdKey === null) missing.push('authority.protocol.cmdKey')
  return missing
}

/**
 * 解析版本档案（主入口）。
 * 返回：{ profile, profileId, matched, mode, engineConstantsAllowed, warnings, fallbackUsed, missingFields, resolution }。
 */
export function resolveVersionProfile(fingerprint: VersionFingerprint, options: ResolveOptions = {}): VersionResolution {
  const profiles = options.profiles ?? BUILTIN_PROFILES
  const log = options.onLog
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const missingFields: string[] = []

  if (!fingerprint || (typeof fingerprint !== 'object')) {
    const res: VersionResolution = {
      profile: null,
      profileId: null,
      matched: 'unknown',
      mode: 'rejected',
      engineConstantsAllowed: false,
      warnings: ['未提供版本指纹，无法识别客户端版本（rejected）'],
      fallbackUsed: [],
      missingFields: [],
      resolution: {
        matched: 'unknown',
        mode: 'rejected',
        profileId: null,
        engineConstantsAllowed: false,
        warnings: ['未提供版本指纹，无法识别客户端版本（rejected）'],
      },
    }
    log?.('warn', res.warnings.join('; '))
    return res
  }

  const attempts = profiles.map((p) => matchProfile(p, fingerprint))
  for (const a of attempts) {
    for (const w of a.warnings) warnings.push(w)
  }
  const best = pickBest(attempts)
  const matched: VersionMatch = best?.matched ?? 'unknown'
  const mapped = resolveMatchedMode(matched, best?.profile ?? null)

  if (!best || !mapped) {
    // unknown：拒绝并提示，不进入依赖引擎常量的玩法；不套用 A12 常量，不做无匹配 pvf-only
    const un = ['未识别的客户端版本（matched=unknown → mode=rejected）：不进入依赖引擎常量的玩法；请在 client_versions 登记并补充 profile']
    warnings.push(...un)
    const uniq = Array.from(new Set(warnings))
    const res: VersionResolution = {
      profile: null,
      profileId: null,
      matched: 'unknown',
      mode: 'rejected',
      engineConstantsAllowed: false,
      warnings: uniq,
      fallbackUsed: [],
      missingFields: [],
      resolution: { matched: 'unknown', mode: 'rejected', profileId: null, engineConstantsAllowed: false, warnings: uniq },
    }
    for (const w of uniq) log?.('warn', w)
    return res
  }

  const profile = best.profile
  if (matched === 'drifted' || matched === 'compatible') {
    warnings.push(`版本匹配为 ${matched}（profileId=${profile.profileId}）：使用该档案但已记录告警`)
  }
  if (matched === 'drifted') fallbackUsed.push('pvfDrift:driftPolicy')

  if (mapped.mode === 'pvf-only') {
    missingFields.push(...collectMissingFields(profile))
    const why =
      profile.engine === null
        ? 'engine=null（引擎常量未逆向/未实测）'
        : 'compat.fallbackPolicy=pvf-only'
    warnings.push(
      `版本 ${profile.profileId} 命中但 ${why} → mode=pvf-only：忽略所有引擎常量（禁止套用 A12 行走/重力/受击数值），仅使用 PVF 数据与资源；依赖引擎常量的物理/战斗行为被禁用`,
    )
  }
  if (mapped.mode === 'rejected') {
    warnings.push('未识别的客户端版本 → rejected')
  }

  const uniqWarnings = Array.from(new Set(warnings))
  const res: VersionResolution = {
    profile,
    profileId: profile.profileId,
    matched,
    mode: mapped.mode,
    engineConstantsAllowed: mapped.engineConstantsAllowed,
    warnings: uniqWarnings,
    fallbackUsed: Array.from(new Set(fallbackUsed)),
    missingFields: Array.from(new Set(missingFields)),
    resolution: {
      matched,
      mode: mapped.mode,
      profileId: profile.profileId,
      engineConstantsAllowed: mapped.engineConstantsAllowed,
      warnings: uniqWarnings,
    },
  }
  for (const w of uniqWarnings) log?.(matched === 'exact' && mapped.mode === 'exact' ? 'info' : 'warn', w)
  return res
}

/**
 * t6 §6.3 结构校验（PB-01/RB-01）：由 pvfWorker 在读取 PVF 头/目录树/样本后收集观测数据，
 * 由本纯函数判定 headerOk / listsOk / ruleFilesOk / samplesOk（samplesOk 含各脚本可解析样本 + audio.xml 可读 + manifest 含 Script.pvf/exe）。
 * 缺失 structure（null）在 matchProfile 中按「非 exact 一律 rejected」处理。未知/损坏只进 details，不抛异常。
 */
export interface PvfStructureObservation {
  header: {
    guidLen: number
    guid?: string
    formatVersion: number
    treeLength: number
    treeKey: number
    fileCount: number
    bodyBase: number
    headByteLength: number
  }
  crcOk: boolean
  legacyXor: boolean
  /** 核心 .lst 存在性（key 小写路径） */
  listExists: Record<string, boolean>
  /** 核心 .lst 条目数（用于非 null 期望值的比对） */
  listEntryCounts?: Record<string, number>
  /** ruleFile 实际文本（path → text | null） */
  ruleFileTexts: Record<string, string | null>
  samples: {
    chrTexts?: string[]
    mobTexts?: string[]
    sklTexts?: string[]
    atkTexts?: string[]
    mapTexts?: string[]
    aniBytes?: Uint8Array[]
  }
  audioXmlReadable: boolean
  manifestHasPvf: boolean
  manifestHasExe: boolean
  /** 期望（默认取 A12_BASELINE_PROFILE.pvf.lists / ruleFiles）；t24 可覆盖 */
  expectedLists?: Record<string, number | null>
  expectedRuleFiles?: Array<{ path: string; required: boolean; tags: string[] }>
  /** PVF 头 formatVersion 期望（默认取 A12 baseline 的 86826） */
  expectedFormatVersion?: number
}

export interface PvfStructureEvaluation {
  check: VersionStructureCheck
  /** etc/etcparameter.etc 的 [script version] 原值（可作软指纹） */
  scriptVersion: string | null
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function evaluatePvfStructure(obs: PvfStructureObservation): PvfStructureEvaluation {
  const details: string[] = []
  const expectedFmt = obs.expectedFormatVersion ?? A12_BASELINE_PROFILE.detect.pvf?.header.formatVersion ?? 86826
  const h = obs.header
  let headerOk = true
  if (!(h.guidLen > 0)) { headerOk = false; details.push(`PVF 头 guidLen<=0（实际 ${h.guidLen}）`) }
  if (h.formatVersion !== expectedFmt) { headerOk = false; details.push(`PVF 头 formatVersion=${h.formatVersion}，期望 ${expectedFmt}`) }
  if (!(h.fileCount > 0)) { headerOk = false; details.push(`PVF 头 fileCount<=0（实际 ${h.fileCount}）`) }
  if (!(h.treeLength > 0) || h.treeLength % 4 !== 0) { headerOk = false; details.push(`PVF 头 treeLength 未 4 字节对齐或为 0（实际 ${h.treeLength}）`) }
  if (h.bodyBase !== 4 + h.guidLen + 16 + h.treeLength) { headerOk = false; details.push('PVF 头 bodyBase 与 guidLen/treeLength 不一致') }
  if (!(h.headByteLength >= h.bodyBase)) { headerOk = false; details.push('PVF 头长度越界（headByteLength < bodyBase）') }
  if (!obs.crcOk) { headerOk = false; details.push('PVF 目录 CRC32 校验未通过（标准 rotr6-xor 与 legacy 变体都不匹配）') }

  const expectedLists = obs.expectedLists ?? A12_BASELINE_PROFILE.pvf.lists
  let listsOk = true
  for (const [p, expected] of Object.entries(expectedLists)) {
    const key = normSha(p)
    if (!obs.listExists[key]) { listsOk = false; details.push(`核心 .lst 缺失: ${p}`); continue }
    const actual = obs.listEntryCounts?.[key]
    if (typeof expected === 'number' && typeof actual === 'number' && actual !== expected) {
      listsOk = false
      details.push(`核心 .lst 条目数不符: ${p} 期望 ${expected} 实际 ${actual}`)
    }
  }

  const ruleFiles = obs.expectedRuleFiles ?? A12_BASELINE_PROFILE.pvf.ruleFiles
  let ruleFilesOk = true
  let scriptVersion: string | null = null
  for (const rf of ruleFiles) {
    const text = obs.ruleFileTexts[rf.path] ?? null
    if (!text) {
      if (rf.required) { ruleFilesOk = false; details.push(`ruleFile 缺失: ${rf.path}`) }
      continue
    }
    for (const tag of rf.tags) {
      const re = new RegExp(`^\\s*\\[${escapeRegExp(tag)}\\]`, 'im')
      if (!re.test(text)) {
        if (rf.required) { ruleFilesOk = false; details.push(`ruleFile ${rf.path} 缺少必填标签 [${tag}]`) }
      }
    }
    if (rf.path === 'etc/etcparameter.etc') {
      // A12 实测该行形如 `20110217\t//real 2011-02-17\t// ...`：先剥 `//` 注释，再取首个空白分隔的 token
      const m = text.match(/^\s*\[script version\]\s*([^\r\n]+)/im)
      if (m) {
        const code = m[1].split('//')[0].trim().split(/\s+/)[0]
        if (code) scriptVersion = code
      }
    }
  }

  // 字段抽样：.chr/.mob/.skl/.atk/.map/.ani 各至少一个可解析样本 + audio.xml + manifest Script.pvf/exe
  let samplesOk = true
  const chrTexts = obs.samples.chrTexts ?? []
  let chrOk = false
  for (const t of chrTexts) {
    if (!t) continue
    try {
      const c = parseChrScript(t, 'sample.chr')
      if (c.job && c.initialValues.moveSpeed !== undefined && c.initialValues.jumpPower !== undefined && /\[body image path\]/i.test(t)) { chrOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!chrOk) { samplesOk = false; details.push('.chr 样本不可解析或缺少 [job]/[initial value]/[body image path]/[jump power]/[move speed]') }

  const mobTexts = obs.samples.mobTexts ?? []
  let mobOk = false
  for (const t of mobTexts) {
    if (!t) continue
    try {
      const m = parseMobScript(t, 'sample.mob')
      if (m.name !== undefined || m.moveSpeed !== undefined || m.width !== undefined) { mobOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!mobOk) { samplesOk = false; details.push('.mob 样本不可解析') }

  const sklTexts = obs.samples.sklTexts ?? []
  let sklOk = false
  for (const t of sklTexts) {
    if (!t) continue
    try {
      const s = parseSklScript(t, 'sample.skl')
      if (s.name !== undefined || s.type !== undefined || s.consumeMp.length > 0 || s.levelInfoCols > 0 || s.staticData.length > 0) { sklOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!sklOk) { samplesOk = false; details.push('.skl 样本不可解析') }

  const atkTexts = obs.samples.atkTexts ?? []
  let atkOk = false
  for (const t of atkTexts) {
    if (!t) continue
    try {
      const a = parseAtkScript(t, 'sample.atk')
      if (a.attackType === 'physic' || a.attackType === 'magic') { atkOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!atkOk) { samplesOk = false; details.push('.atk 样本不可解析') }

  const mapTexts = obs.samples.mapTexts ?? []
  let mapOk = false
  for (const t of mapTexts) {
    if (!t) continue
    try {
      const doc = parsePvfScript(t)
      if (doc.items.length > 0) { mapOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!mapOk) { samplesOk = false; details.push('.map 样本不可解析') }

  const aniBytes = obs.samples.aniBytes ?? []
  let aniOk = false
  for (const b of aniBytes) {
    if (!b || b.byteLength <= 4) continue
    try {
      const ad = parseBinaryAni('sample.ani', b)
      if (ad.frames.length > 0) { aniOk = true; break }
    } catch { /* 尝试下一个样本 */ }
  }
  if (!aniOk) { samplesOk = false; details.push('ANI 样本不可解析（无二进制可解析帧）') }

  if (!obs.audioXmlReadable) { samplesOk = false; details.push('audio.xml 不可读') }
  if (!obs.manifestHasPvf) { samplesOk = false; details.push('manifest 中缺少 Script.pvf') }
  if (!obs.manifestHasExe) { samplesOk = false; details.push('manifest 中缺少 DNF.exe / DNF_test.exe') }

  return {
    check: { headerOk, listsOk, ruleFilesOk, samplesOk, details },
    scriptVersion,
  }
}

/** 便捷：按 profileId 取内置/给定档案（ch12/ch5）。 */
export function getProfileById(id: string, profiles: readonly VersionProfile[] = BUILTIN_PROFILES): VersionProfile | null {
  return profiles.find((p) => p.profileId === id) ?? null
}

/**
 * 从 /api/update/manifest 的 files[] 构造版本指纹（只取 Script.pvf 与候选 exe 文件）。
 * exeCandidates 依版本可能为 DNF.exe / DNF_test.exe；两者都会填入 exe（优先 DNF.exe）。
 */
export function fingerprintFromManifest(
  manifest: { version?: string; files?: Array<{ path: string; size?: number; sha256?: string }> },
  extra: Partial<VersionFingerprint> = {},
): VersionFingerprint {
  const files = Array.isArray(manifest.files) ? manifest.files : []
  const find = (base: string) => files.find((f) => typeof f?.path === 'string' && f.path.replace(/\\/g, '/').toLowerCase().split('/').pop() === base)
  const pvfEntry = find('script.pvf')
  const exeEntry = find('dnf.exe') ?? find('dnf_test.exe')
  const fp: VersionFingerprint = {
    ...extra,
    manifestVersion: manifest.version ?? extra.manifestVersion ?? null,
    pvf: pvfEntry && pvfEntry.sha256 ? { sha256: pvfEntry.sha256.toLowerCase(), ...(typeof pvfEntry.size === 'number' ? { size: pvfEntry.size } : {}), ...(extra.pvf ?? {}) } : extra.pvf ?? null,
    exe: exeEntry && exeEntry.sha256 ? { file: exeEntry.path.replace(/\\/g, '/').split('/').pop()!, sha256: exeEntry.sha256.toLowerCase(), ...(typeof exeEntry.size === 'number' ? { size: exeEntry.size } : {}), ...(extra.exe ?? {}) } : extra.exe ?? null,
  }
  return fp
}

export { A12_BASELINE_PROFILE, A5_DRAFT_PROFILE, BUILTIN_PROFILES }
