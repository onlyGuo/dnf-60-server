// 版本 Profile 运行时校验器：移植 docs/design/tools/validate-profile.mjs（t6 + t33 rev2）的规则。
// 覆盖：JSON Schema 子集校验、status=baseline 完整性、provenance 路径存在性与 mustRevalidate 覆盖、
//       inheritable 与 mustRevalidate 不重叠、inherits 引用存在、rev2 combat/monster coef 语义、
//       engine=null 不得携带数值型 combat/monster 系数。
// 不覆盖：pvf.scriptTypes.fieldTable 的文件存在性（需要 fs；由设计期工具校验）。
import type { VersionProfile } from './types.ts'
import { VERSION_PROFILE_SCHEMA } from './schema.ts'

type Json = unknown

export interface ProfileValidationResult {
  ok: boolean
  errors: string[]
  checks: string[]
}

function typeOf(v: Json): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

function typeMatches(v: Json, t: string): boolean {
  const actual = typeOf(v)
  if (t === 'number') return actual === 'number' || actual === 'integer'
  return actual === t
}

function resolveRef(ref: string): unknown {
  if (!ref.startsWith('#/')) throw new Error(`unsupported $ref: ${ref}`)
  let cur: unknown = VERSION_PROFILE_SCHEMA
  for (const seg of ref.slice(2).split('/')) {
    const key = seg.replace(/~1/g, '/').replace(/~0/g, '~')
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
    if (cur === undefined) throw new Error(`unresolved $ref: ${ref}`)
  }
  return cur
}

interface SchemaNode {
  $ref?: string
  oneOf?: SchemaNode[]
  const?: unknown
  enum?: unknown[]
  type?: string | string[]
  minLength?: number
  pattern?: string
  minimum?: number
  exclusiveMinimum?: number
  maximum?: number
  minItems?: number
  items?: SchemaNode
  required?: string[]
  properties?: Record<string, SchemaNode>
  additionalProperties?: boolean | SchemaNode
}

function validateNode(node: Json, sch: SchemaNode | undefined, at: string, errs: string[]): void {
  if (!sch) return
  if (sch.$ref) {
    validateNode(node, resolveRef(sch.$ref) as SchemaNode, at, errs)
    return
  }
  if (sch.oneOf) {
    const passing = sch.oneOf.filter((sub) => {
      const subErrs: string[] = []
      validateNode(node, sub, at, subErrs)
      return subErrs.length === 0
    })
    if (passing.length !== 1) {
      const details = sch.oneOf
        .map((sub) => {
          const subErrs: string[] = []
          validateNode(node, sub, at, subErrs)
          return subErrs.length ? subErrs[0] : ''
        })
        .filter(Boolean)
      errs.push(`${at}: oneOf 需要恰好匹配 1 个分支，实际 ${passing.length}${details.length ? '；' + details.join('；') : ''}`)
    }
    return
  }
  if ('const' in sch && node !== sch.const) errs.push(`${at}: 必须等于 ${JSON.stringify(sch.const)}`)
  if (sch.enum && !sch.enum.includes(node)) errs.push(`${at}: 不在枚举 ${JSON.stringify(sch.enum)} 内（实际 ${JSON.stringify(node)}）`)
  if (sch.type) {
    const types = Array.isArray(sch.type) ? sch.type : [sch.type]
    if (!types.some((t) => typeMatches(node, t))) {
      errs.push(`${at}: 类型应为 ${types.join('|')}，实际 ${typeOf(node)}`)
      return
    }
  }
  if (node === null) {
    if (!('const' in sch) && !sch.enum && !sch.type) errs.push(`${at}: 该位置不允许 null（未声明 null 类型）`)
    return
  }
  if (typeof node === 'string') {
    if (sch.minLength !== undefined && node.length < sch.minLength) errs.push(`${at}: 长度不足 ${sch.minLength}`)
    if (sch.pattern && !new RegExp(sch.pattern).test(node)) errs.push(`${at}: 不匹配 ${sch.pattern}（实际 ${JSON.stringify(node)}）`)
  }
  if (typeof node === 'number') {
    if (sch.minimum !== undefined && node < sch.minimum) errs.push(`${at}: 应 >= ${sch.minimum}，实际 ${node}`)
    if (sch.exclusiveMinimum !== undefined && node <= sch.exclusiveMinimum) errs.push(`${at}: 应 > ${sch.exclusiveMinimum}，实际 ${node}`)
    if (sch.maximum !== undefined && node > sch.maximum) errs.push(`${at}: 应 <= ${sch.maximum}，实际 ${node}`)
  }
  if (Array.isArray(node)) {
    if (sch.minItems !== undefined && node.length < sch.minItems) errs.push(`${at}: 至少 ${sch.minItems} 项`)
    if (sch.items) node.forEach((it, i) => validateNode(it, sch.items, `${at}[${i}]`, errs))
  }
  if (typeOf(node) === 'object') {
    const obj = node as Record<string, Json>
    const props = sch.properties || {}
    for (const r of sch.required || []) {
      if (!(r in obj)) errs.push(`${at}: 缺少必填字段 ${r}`)
    }
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) validateNode(v, props[k], `${at}.${k}`, errs)
      else if (sch.additionalProperties === false) errs.push(`${at}: 不允许的字段 ${k}`)
      else if (sch.additionalProperties && typeof sch.additionalProperties === 'object') {
        validateNode(v, sch.additionalProperties, `${at}.${k}`, errs)
      }
    }
  }
}

/** 解析点分路径，返回 { exists, value }；键本身可含点/斜杠（如 pvf.lists 的 character/character.lst）时逐段尝试最长前缀合并。 */
export function lookupPath(obj: unknown, dotted: string): { exists: boolean; value?: unknown } {
  if (dotted === '') return { exists: true, value: obj }
  const parts = dotted.split('.')
  let cur: unknown = obj
  let i = 0
  while (i < parts.length) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return { exists: false }
    let matched = false
    for (let j = parts.length; j > i; j--) {
      const key = parts.slice(i, j).join('.')
      if (Array.isArray(cur)) {
        if (/^\d+$/.test(key) && Number(key) < cur.length) {
          cur = cur[Number(key)]
          i = j
          matched = true
          break
        }
      } else if (Object.prototype.hasOwnProperty.call(cur, key)) {
        cur = (cur as Record<string, unknown>)[key]
        i = j
        matched = true
        break
      }
    }
    if (!matched) return { exists: false }
  }
  return { exists: true, value: cur }
}

/** 收集 obj 下所有叶子路径（数组元素用 [i] 表达）。 */
export function leafPaths(obj: unknown, prefix = ''): string[] {
  const out: string[] = []
  if (obj === null || typeof obj !== 'object') {
    out.push(prefix)
    return out
  }
  if (Array.isArray(obj)) {
    if (obj.length === 0) out.push(prefix)
    obj.forEach((v, i) => out.push(...leafPaths(v, prefix === '' ? `[${i}]` : `${prefix}[${i}]`)))
    return out
  }
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix === '' ? k : `${prefix}.${k}`
    if (v !== null && typeof v === 'object' && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0)) {
      out.push(...leafPaths(v, p))
    } else {
      out.push(p)
    }
  }
  return out
}

/** 通配展开：只支持单段 "*"（如 "detect.*"）。 */
export function expandPatterns(obj: unknown, pattern: string): string[] {
  if (!pattern.includes('*')) return [pattern]
  const segs = pattern.split('.')
  let current = ['']
  for (const seg of segs) {
    const next: string[] = []
    for (const base of current) {
      if (seg === '*') {
        const node = base === '' ? obj : lookupPath(obj, base).value
        if (node === null || typeof node !== 'object') next.push(base)
        else if (Array.isArray(node)) node.forEach((_v, i) => next.push(base === '' ? `[${i}]` : `${base}[${i}]`))
        else {
          for (const k of Object.keys(node as Record<string, unknown>)) next.push(base === '' ? k : `${base}.${k}`)
        }
      } else {
        next.push(base === '' ? seg : `${base}.${seg}`)
      }
    }
    current = next
  }
  return current
}

function hasNumericCoef(node: unknown): boolean {
  if (node === null || node === undefined || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(hasNumericCoef)
  const obj = node as Record<string, unknown>
  const isRange = 'min' in obj || 'max' in obj
  if ('status' in obj && ('value' in obj || isRange)) {
    return typeof obj.value === 'number' || typeof obj.min === 'number' || typeof obj.max === 'number'
  }
  return Object.values(obj).some(hasNumericCoef)
}

function checkCoefs(node: unknown, at: string, profile: VersionProfile, errors: string[]): void {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach((v, i) => checkCoefs(v, `${at}[${i}]`, profile, errors))
    return
  }
  const obj = node as Record<string, unknown>
  const isRange = 'min' in obj || 'max' in obj
  const isCoef = 'status' in obj && ('value' in obj || isRange)
  if (isCoef) {
    const s = obj.status
    if (!['verified', 'provisional', 'unverified'].includes(s as string)) {
      errors.push(`${at}: coef.status 非法（${String(s)}）`)
      return
    }
    const numsOk = isRange ? typeof obj.min === 'number' && typeof obj.max === 'number' : typeof obj.value === 'number'
    if (s === 'verified') {
      if (obj.fallback === true) errors.push(`${at}: verified 不得 fallback=true`)
      if (!numsOk) errors.push(`${at}: verified 的${isRange ? ' coefRange 必须 min/max 为数字' : ' coef 必须 value 为数字'}`)
      if (isRange && numsOk && (obj.min as number) > (obj.max as number)) errors.push(`${at}: coefRange min(${obj.min}) > max(${obj.max})`)
    } else if (s === 'provisional') {
      if (obj.fallback !== true) errors.push(`${at}: provisional 必须 fallback=true（显式回退占位）`)
      if (!numsOk) errors.push(`${at}: provisional 的${isRange ? ' coefRange 必须 min/max 为数字' : ' coef 必须 value 为数字'}`)
      if (profile.status === 'baseline') errors.push(`${at}: status=baseline 的 profile 不允许 provisional 回退项`)
    } else {
      if (isRange && (obj.min !== null || obj.max !== null)) errors.push(`${at}: unverified 的 coefRange 必须 min=max=null`)
      if (!isRange && obj.value !== null) errors.push(`${at}: unverified 的 coef 必须 value=null（无实证值）`)
      if (obj.fallback === true) errors.push(`${at}: unverified 不得 fallback=true`)
    }
    return
  }
  for (const [k, v] of Object.entries(obj)) checkCoefs(v, at === '' ? k : `${at}.${k}`, profile, errors)
}

/** 运行时 profile 校验（不查文件系统）。 */
export function validateVersionProfile(profile: VersionProfile, knownProfileIds?: readonly string[]): ProfileValidationResult {
  const errors: string[] = []
  const checks: string[] = []

  validateNode(profile, VERSION_PROFILE_SCHEMA as unknown as SchemaNode, '$', errors)

  checks.push('status=baseline 完整性')
  if (profile.status === 'baseline') {
    if (profile.engine === null) errors.push('status=baseline 时 engine 不得为 null')
    if (!profile.detect || profile.detect.pvf === null) errors.push('status=baseline 时 detect.pvf 不得为 null')
    if (!profile.detect || profile.detect.exe === null) errors.push('status=baseline 时 detect.exe 不得为 null')
    if (!profile.detect || profile.detect.scriptVersion === null) errors.push('status=baseline 时 detect.scriptVersion 不得为 null')
    if (!profile.detect || profile.detect.manifestVersion === null) errors.push('status=baseline 时 detect.manifestVersion 不得为 null')
  }

  checks.push('provenance 路径存在性')
  const prov = profile.provenance || {}
  for (const key of Object.keys(prov)) {
    if (!prov[key] || typeof prov[key] !== 'string' || prov[key].trim() === '') errors.push(`provenance["${key}"] 为空`)
    if (!lookupPath(profile, key).exists) errors.push(`provenance 键 "${key}" 在 profile 中不存在`)
  }

  checks.push('mustRevalidate 证据覆盖')
  const must = profile.compat?.mustRevalidate || []
  const provKeys = Object.keys(prov)
  const covered = (p: string): boolean => {
    if (provKeys.some((k) => k === p)) return true
    const v = lookupPath(profile, p)
    if (!v.exists) return false
    if (v.value !== null && typeof v.value === 'object') {
      const leaves = leafPaths(v.value).filter((leaf) => {
        const rel = leaf === '' ? p : leaf.startsWith('[') ? p + leaf : `${p}.${leaf}`
        const lv = lookupPath(profile, rel)
        return lv.exists && lv.value !== null && lv.value !== undefined
      }).filter((leaf) => leaf !== '' || Array.isArray(v.value) || Object.keys(v.value as object).length === 0)
      if (leaves.length === 0) return false
      const leafCovered = (leaf: string): boolean => {
        const rel = leaf.startsWith('[') ? p + leaf : `${p}.${leaf}`
        return provKeys.some((k) => rel === k || rel.startsWith(k + '.') || rel.startsWith(k + '['))
      }
      return leaves.every(leafCovered)
    }
    return false
  }
  for (const pat of must) {
    for (const p of expandPatterns(profile, pat)) {
      const v = lookupPath(profile, p)
      if (v.exists && v.value === null) continue
      if (!covered(p)) errors.push(`mustRevalidate 项 "${p}" 缺少 provenance 证据（可用键 "${p}" 或其子路径）`)
    }
  }

  checks.push('继承白名单与重验证项不重叠')
  const inh = profile.compat?.inheritable || []
  for (const i of inh) {
    for (const pat of must) {
      if (i === pat || i.startsWith(pat + '.') || (pat.endsWith('*') && new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(i))) {
        errors.push(`compat.inheritable 项 "${i}" 与 mustRevalidate "${pat}" 冲突（不得既继承又声明必须重验证）`)
      }
    }
  }

  checks.push('inherits 引用存在')
  if (knownProfileIds) {
    for (const id of profile.compat?.inherits || []) {
      if (!knownProfileIds.includes(id)) errors.push(`compat.inherits 引用的 profile "${id}" 不存在`)
    }
  }

  checks.push('rev2 combat/monster 系数语义')
  if ('combat' in profile) checkCoefs(profile.combat, 'combat', profile, errors)
  if ('monster' in profile) checkCoefs(profile.monster, 'monster', profile, errors)

  checks.push('rev2 engine=null 不继承 combat/monster')
  if (profile.engine === null) {
    for (const seg of ['combat', 'monster'] as const) {
      if (hasNumericCoef(profile[seg])) {
        errors.push(`engine=null 的 profile 不得携带带数值的 ${seg} 系数（combat/monster 不继承；需 A5 实测后写入）`)
      }
    }
  }

  return { ok: errors.length === 0, errors, checks }
}
