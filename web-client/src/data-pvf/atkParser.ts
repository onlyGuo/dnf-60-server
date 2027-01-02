// `.atk` 攻击脚本字段解析（A12 全量 3,570 个实测 + t2 CAttackInfo::loadAtk 偏移实证）。
// 设计要点：
//  - 所有标签按 t5 实测取值解析；未知/变体值保留原始串并记录诊断，不静默丢弃、不臆造映射；
//  - damageReaction 四值（none/damage/down/damage except human），先匹配 damage except human；
//  - attackType 保持兼容粗分类 'physic'|'magic'，精确语义放 attackKind（含 'ignore defense'/unknown）；
//  - hitStop/knuckBack/bounce/forceHitStunTime 仅字面解析，缺失为 undefined + 诊断，不写死 60；
//  - [pvp] 块单独解析为 overlay，不覆盖主值（兼容旧 pvfCatalog 遇到 [pvp] 即停的行为）。
import type { PvfDiagnostic } from './types.ts'
import {
  DiagnosticCollector,
  extractEnum,
  extractEnums,
  extractNumbers,
  firstKv,
  firstSec,
  parseFirstNumber,
  parsePvfScript,
  topKvs,
  unquoteValue,
  type PvfNode,
} from './scriptParser.ts'

export type AtkAttackType = 'physic' | 'magic'
export type AtkAttackKind = 'physic' | 'magic' | 'ignore defense' | 'unknown'
export type AtkElement = 'none' | 'fire' | 'water' | 'light' | 'dark'
export type AtkDamageReaction = 'none' | 'damage' | 'down' | 'damage except human'

/** `[damage reaction]` 子标签 → CAttackInfo+236 枚举值（t2 §2.2）。 */
export const DAMAGE_REACTION_CODES: Record<AtkDamageReaction, 0 | 1 | 2 | 3> = {
  none: 0,
  damage: 1,
  down: 2,
  'damage except human': 3,
}

export interface AtkHitInfo {
  kind?: string
  blood?: boolean
  values: number[]
}

export interface ParsedAtkFields {
  attackType: AtkAttackType
  attackTypeRaw?: string
  attackKind?: AtkAttackKind
  ignoreDefense?: boolean
  element: AtkElement
  elementRaw?: string
  damageReaction: AtkDamageReaction
  damageReactionCode: 0 | 1 | 2 | 3
  pushAside: number
  liftUp: number
  hitWav: string
  hitStop?: number
  knuckBack?: number
  bounce?: number
  forceHitStunTime?: number
  weaponDamageApply?: boolean
  attackEnemy?: boolean
  attackFriend?: boolean
  attackMyself?: boolean
  attackDirection?: string
  hitDirection?: string
  damageBonus?: number
  damage?: number
  absoluteDamage?: number
  criticalHit?: number
  stuck?: number
  hitInfo?: AtkHitInfo
}

export interface ParsedAtk extends ParsedAtkFields {
  path: string
  pvp?: ParsedAtkFields
  diagnostics: PvfDiagnostic[]
}

const ELEMENT_MAP: Record<string, AtkElement> = {
  'no element': 'none',
  none: 'none',
  'fire element': 'fire',
  fire: 'fire',
  'water element': 'water',
  water: 'water',
  'light element': 'light',
  light: 'light',
  'dark element': 'dark',
  dark: 'dark',
}

/** 解析 `[damage reaction]` 子标签（先匹配 damage except human，避免被 damage 前缀吞掉）。 */
export function parseDamageReaction(raw: string): { value: AtkDamageReaction; known: boolean } {
  const e = (extractEnum(raw) ?? unquoteValue(raw)).toLowerCase()
  if (e === 'damage except human' || e.includes('except human')) return { value: 'damage except human', known: true }
  if (e === 'down') return { value: 'down', known: true }
  if (e === 'none') return { value: 'none', known: true }
  if (e === 'damage') return { value: 'damage', known: true }
  return { value: 'damage', known: false }
}

/** 解析 `[attack type]` 子标签，返回兼容粗分类 + 精确语义 + 原始值。 */
export function parseAttackType(raw: string): {
  attackType: AtkAttackType
  attackKind: AtkAttackKind
  attackTypeRaw: string
  ignoreDefense: boolean
  known: boolean
} {
  const rawVal = extractEnum(raw) ?? unquoteValue(raw)
  const e = rawVal.toLowerCase()
  if (e === 'physic') return { attackType: 'physic', attackKind: 'physic', attackTypeRaw: rawVal, ignoreDefense: false, known: true }
  if (e === 'magic') return { attackType: 'magic', attackKind: 'magic', attackTypeRaw: rawVal, ignoreDefense: false, known: true }
  // t2 §2.2：+24 只有 0=physic / 1=magic / 2=ignore defense；physical/magical/weapon 是变体拼写 → attackKind=unknown + 诊断
  if (e === 'physical') return { attackType: 'physic', attackKind: 'unknown', attackTypeRaw: rawVal, ignoreDefense: false, known: false }
  if (e === 'magical') return { attackType: 'magic', attackKind: 'unknown', attackTypeRaw: rawVal, ignoreDefense: false, known: false }
  if (e === 'ignore defense' || e === 'ignore_defense') {
    // 兼容字段按旧逻辑（不含 magic）归 physic；精确语义由 attackKind='ignore defense' 表达
    return { attackType: 'physic', attackKind: 'ignore defense', attackTypeRaw: rawVal, ignoreDefense: true, known: true }
  }
  if (e === 'weapon') return { attackType: 'physic', attackKind: 'unknown', attackTypeRaw: rawVal, ignoreDefense: false, known: false }
  return { attackType: e.includes('magic') ? 'magic' : 'physic', attackKind: 'unknown', attackTypeRaw: rawVal, ignoreDefense: false, known: false }
}

export function parseElement(raw: string): { value: AtkElement; raw: string; known: boolean } {
  const rawVal = extractEnum(raw) ?? unquoteValue(raw)
  const e = rawVal.toLowerCase()
  const mapped = ELEMENT_MAP[e]
  if (mapped) return { value: mapped, raw: rawVal, known: true }
  // 兼容旧行为：含 fire/water/light/dark 的变体按属性归类，但记录诊断
  for (const k of ['fire', 'water', 'light', 'dark'] as const) {
    if (e.includes(k)) return { value: k, raw: rawVal, known: false }
  }
  return { value: 'none', raw: rawVal, known: false }
}

function parseHitInfo(raw: string): AtkHitInfo {
  const enums = extractEnums(raw)
  const nums = extractNumbers(raw.replace(/`[^`]*`/g, ' '))
  const out: AtkHitInfo = { values: nums }
  for (const e of enums) {
    if (e === 'no blood') out.blood = false
    else if (e === 'blood') out.blood = true
    else if (!out.kind) out.kind = e
  }
  return out
}

function readNumberTag(items: PvfNode[], key: string, diag: DiagnosticCollector, opts: { presentDefault?: number } = {}): number | undefined {
  const kv = firstKv(items, key)
  if (!kv) return undefined
  const n = parseFirstNumber(kv.v)
  if (n === undefined) {
    diag.warn('atk.badNumber', `[${key}] 值不是数字: ${kv.v}`, key, kv.line)
    return opts.presentDefault
  }
  return n
}

function parseFields(items: PvfNode[], path: string, diag: DiagnosticCollector): ParsedAtkFields {
  let attackType: AtkAttackType = 'physic'
  let attackTypeRaw: string | undefined
  let attackKind: AtkAttackKind | undefined
  let ignoreDefense: boolean | undefined
  let element: AtkElement = 'none'
  let elementRaw: string | undefined
  let damageReaction: AtkDamageReaction = 'damage'
  let pushAside = 100
  let liftUp = 0
  let hitWav = ''

  const out: ParsedAtkFields = {
    attackType,
    element,
    damageReaction,
    damageReactionCode: DAMAGE_REACTION_CODES[damageReaction],
    pushAside,
    liftUp,
    hitWav,
  }

  for (const kv of topKvs(items)) {
    const v = kv.v
    switch (kv.k) {
      case 'attack type': {
        const r = parseAttackType(v)
        attackType = r.attackType
        attackKind = r.attackKind
        attackTypeRaw = r.attackTypeRaw
        ignoreDefense = r.ignoreDefense
        if (!r.known) diag.warn('atk.attackTypeVariant', `未知 [attack type] 取值 "${r.attackTypeRaw}"`, 'attack type', kv.line)
        break
      }
      case 'elemental property': {
        const r = parseElement(v)
        element = r.value
        elementRaw = r.raw
        if (!r.known) diag.warn('atk.elementVariant', `未知 [elemental property] 取值 "${r.raw}"`, 'elemental property', kv.line)
        break
      }
      case 'damage reaction': {
        const r = parseDamageReaction(v)
        damageReaction = r.value
        if (!r.known) diag.warn('atk.damageReactionUnknown', `未知 [damage reaction] 取值: ${v}`, 'damage reaction', kv.line)
        break
      }
      case 'push aside': {
        const n = parseFirstNumber(v)
        pushAside = n === undefined ? 0 : n
        if (n === undefined) diag.warn('atk.badNumber', `[push aside] 值不是数字: ${v}`, 'push aside', kv.line)
        break
      }
      case 'lift up': {
        const n = parseFirstNumber(v)
        liftUp = n === undefined ? 0 : n
        if (n === undefined) diag.warn('atk.badNumber', `[lift up] 值不是数字: ${v}`, 'lift up', kv.line)
        break
      }
      case 'hit wav':
        hitWav = unquoteValue(v)
        break
      case 'hit stop':
      case 'hitstop':
      case 'hit delay': {
        const n = parseFirstNumber(v)
        if (n !== undefined) out.hitStop = n
        else diag.warn('atk.badNumber', `[${kv.k}] 值不是数字: ${v}`, kv.k, kv.line)
        break
      }
      case 'knuck back': {
        const n = parseFirstNumber(v)
        if (n !== undefined) out.knuckBack = n
        else diag.warn('atk.badNumber', `[knuck back] 值不是数字: ${v}`, 'knuck back', kv.line)
        break
      }
      case 'bounce': {
        const n = parseFirstNumber(v)
        if (n !== undefined) out.bounce = n
        else diag.warn('atk.badNumber', `[bounce] 值不是数字: ${v}`, 'bounce', kv.line)
        break
      }
      case 'force hit stun time': {
        const n = parseFirstNumber(v)
        if (n !== undefined) out.forceHitStunTime = n
        else diag.warn('atk.badNumber', `[force hit stun time] 值不是数字: ${v}`, 'force hit stun time', kv.line)
        break
      }
      case 'weapon damage apply':
        out.weaponDamageApply = (parseFirstNumber(v) ?? 0) !== 0
        break
      case 'attack enemy':
        out.attackEnemy = (parseFirstNumber(v) ?? 0) !== 0
        break
      case 'attack friend':
        out.attackFriend = (parseFirstNumber(v) ?? 0) !== 0
        break
      case 'attack myself':
        out.attackMyself = (parseFirstNumber(v) ?? 0) !== 0
        break
      case 'attack direction': {
        const e = extractEnum(v)
        if (e) out.attackDirection = e
        break
      }
      case 'hit direction': {
        const e = extractEnum(v)
        if (e) out.hitDirection = e
        break
      }
      case 'damage bonus':
      case 'damage':
      case 'absolute damage':
      case 'critical hit':
      case 'stuck': {
        const n = parseFirstNumber(v)
        if (n === undefined) diag.warn('atk.badNumber', `[${kv.k}] 值不是数字: ${v}`, kv.k, kv.line)
        else if (kv.k === 'damage bonus') out.damageBonus = n
        else if (kv.k === 'damage') out.damage = n
        else if (kv.k === 'absolute damage') out.absoluteDamage = n
        else if (kv.k === 'critical hit') out.criticalHit = n
        else out.stuck = n
        break
      }
      case 'hit info': {
        out.hitInfo = parseHitInfo(v)
        break
      }
      default:
        break
    }
  }

  out.attackType = attackType
  if (attackKind !== undefined) out.attackKind = attackKind
  if (attackTypeRaw !== undefined) out.attackTypeRaw = attackTypeRaw
  if (ignoreDefense !== undefined) out.ignoreDefense = ignoreDefense
  out.element = element
  if (elementRaw !== undefined) out.elementRaw = elementRaw
  out.damageReaction = damageReaction
  out.damageReactionCode = DAMAGE_REACTION_CODES[damageReaction]
  out.pushAside = pushAside
  out.liftUp = liftUp
  out.hitWav = hitWav

  if (out.hitStop === undefined) {
    diag.info('atk.hitStopAbsent', `[${path}] 无 [hit stop] 标签（A12 全量 .atk 均无此标签），hitStop=undefined`, 'hit stop')
  }
  return out
}

/**
 * 解析 `.atk` 脚本文本。容错：任何字段缺失/非法只记录诊断，不抛异常。
 */
export function parseAtkScript(text: string, path: string): ParsedAtk {
  const diag = new DiagnosticCollector()
  const doc = parsePvfScript(text)
  for (const d of doc.diagnostics) diag.add(d)
  const fields = parseFields(doc.items, path, diag)

  // [pvp] 段单独解析为 overlay：不覆盖主字段（PvE）；pvp 的诊断带 #pvp 前缀合并进返回 diagnostics（RB-08）
  let pvp: ParsedAtkFields | undefined
  const pvpSec = firstSec(doc.items, 'pvp')
  if (pvpSec) {
    // 旧 pvfCatalog.loadPvfAtk 遇到 [pvp] 即停止主解析；这里 pvp 块独立，不影响主值
    const pdiag = new DiagnosticCollector()
    const overlay = parseFields(pvpSec.items, `${path}#pvp`, pdiag)
    for (const d of pdiag.items) {
      diag.add({ ...d, message: d.message.includes('#pvp') ? d.message : `[${path}#pvp] ${d.message}` })
    }
    // pvp 块内只覆盖出现了的字段：以“默认值”判断过于粗糙，直接保留 overlay 全字段
    pvp = overlay
  }

  return { path, ...fields, ...(pvp ? { pvp } : {}), diagnostics: diag.items }
}

/**
 * 把 ParsedAtk 映射为 pvfCatalog 的 PvfAtkDef 形状（供 pvfCatalog.loadPvfAtk 调用；可单测）。
 * 可选字段仅在有值时设置；hitStop 缺失保持 undefined（缺失诊断在 diagnostics 中）。
 */
export function toLegacyAtkDef(parsed: ParsedAtk): Omit<ParsedAtk, 'diagnostics'> & { diagnostics: PvfDiagnostic[] } {
  const out: Record<string, unknown> = {
    path: parsed.path,
    attackType: parsed.attackType,
    element: parsed.element,
    damageReaction: parsed.damageReaction,
    damageReactionCode: parsed.damageReactionCode,
    pushAside: parsed.pushAside,
    liftUp: parsed.liftUp,
    hitWav: parsed.hitWav,
    diagnostics: parsed.diagnostics,
  }
  for (const k of [
    'attackTypeRaw',
    'attackKind',
    'ignoreDefense',
    'hitStop',
    'knuckBack',
    'bounce',
    'forceHitStunTime',
    'weaponDamageApply',
    'attackEnemy',
    'attackFriend',
    'attackMyself',
    'attackDirection',
    'hitDirection',
    'damageBonus',
    'damage',
    'absoluteDamage',
    'criticalHit',
    'stuck',
    'hitInfo',
    'pvp',
  ] as const) {
    const v = parsed[k]
    if (v !== undefined) out[k] = v
  }
  return out as unknown as Omit<ParsedAtk, 'diagnostics'> & { diagnostics: PvfDiagnostic[] }
}

/** 从 `[pvp]` 段直接按 tag 读取的原始覆盖（供需要 pvp 变体的调用方）。 */
export function atkPvpOverride(text: string): Record<string, string> | null {
  const doc = parsePvfScript(text)
  const pvpSec = firstSec(doc.items, 'pvp')
  if (!pvpSec) return null
  const out: Record<string, string> = {}
  for (const kv of topKvs(pvpSec.items)) out[kv.k] = kv.v
  return out
}
