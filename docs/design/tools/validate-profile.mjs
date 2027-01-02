#!/usr/bin/env node
// 零依赖版本 Profile 校验器（设计期参考工具，不是生产实现；D2 在 web-client 落地运行时校验时应移植等价规则）。
// 校验内容：
//   1. profile 对 version-profile.schema.json 的 JSON Schema 子集校验（type/enum/const/required/properties/
//      additionalProperties/pattern/minLength/minimum/exclusiveMinimum/minItems/items/oneOf/$ref）。
//   2. 语义规则：status=baseline 时 engine / detect.pvf / detect.exe / detect.scriptVersion 不得为 null。
//   3. provenance：每个键必须解析到 profile 中真实存在的路径；必须覆盖 compat.mustRevalidate 的每一项
//      （通配 * 展开；null 叶子不要求）。
//   4. compat：inheritable 与 mustRevalidate 不得重叠；inherits 必须指向存在的 profile。
//   5. pvf.scriptTypes 的 fieldTable 引用（相对 docs/design）文件存在且 JSON Pointer 命中。
//   6. rev2（t33）：combat / monster 可选段的 coef / coefRange 语义（verified=数字且不得 fallback；
//      provisional=数字且 fallback=true 且 baseline profile 不允许；unverified=null 且不得 fallback=true）；
//   7. rev2：examples/resolution-cases.json 的 matched → mode 统一规则回归（matched: exact|drifted|compatible|unknown；
//      mode: exact|drifted|compatible|pvf-only|rejected；取消 default/fallback）。
// 用法：node docs/design/tools/validate-profile.mjs [profile.json ...]（缺省校验 ../examples/*.profile.json）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DESIGN_ROOT = path.resolve(HERE, '..')
const SCHEMA_PATH = path.join(DESIGN_ROOT, 'schemas', 'version-profile.schema.json')

const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'))

function typeOf(v) {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  return typeof v
}

function typeMatches(v, t) {
  const actual = typeOf(v)
  if (t === 'number') return actual === 'number' || actual === 'integer'
  return actual === t
}

function resolveRef(ref) {
  if (!ref.startsWith('#/')) throw new Error(`unsupported $ref: ${ref}`)
  let cur = schema
  for (const seg of ref.slice(2).split('/')) {
    const key = seg.replace(/~1/g, '/').replace(/~0/g, '~')
    cur = cur?.[key]
    if (cur === undefined) throw new Error(`unresolved $ref: ${ref}`)
  }
  return cur
}

/** 按 schema 校验 node，返回错误数组（空数组=通过）。 */
function validate(node, sch, at, errs) {
  if (sch && sch.$ref) {
    validate(node, resolveRef(sch.$ref), at, errs)
    return
  }
  if (sch && sch.oneOf) {
    const passing = sch.oneOf.filter((sub) => {
      const subErrs = []
      validate(node, sub, at, subErrs)
      return subErrs.length === 0
    })
    if (passing.length !== 1) {
      // 附上各分支的首条错误，便于定位具体字段（例如 walk.x=0 违反 exclusiveMinimum）
      const details = sch.oneOf.map((sub) => {
        const subErrs = []
        validate(node, sub, at, subErrs)
        return subErrs.length ? subErrs[0] : ''
      }).filter(Boolean)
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
    // null 分支不再做值约束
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
    if (sch.items) node.forEach((it, i) => validate(it, sch.items, `${at}[${i}]`, errs))
  }
  if (typeOf(node) === 'object') {
    const props = sch.properties || {}
    for (const r of sch.required || []) {
      if (!(r in node)) errs.push(`${at}: 缺少必填字段 ${r}`)
    }
    for (const [k, v] of Object.entries(node)) {
      if (props[k]) {
        validate(v, props[k], `${at}.${k}`, errs)
      } else if (sch.additionalProperties === false) {
        errs.push(`${at}: 不允许的字段 ${k}`)
      } else if (sch.additionalProperties && typeof sch.additionalProperties === 'object') {
        validate(v, sch.additionalProperties, `${at}.${k}`, errs)
      }
    }
  }
}

/** 解析点分路径，返回 { exists, value }。键本身可含点/斜杠（如 pvf.lists 的 "character/character.lst"），故对 object 逐段尝试前缀合并。 */
function lookup(obj, dotted) {
  if (dotted === '') return { exists: true, value: obj }
  const parts = dotted.split('.')
  let cur = obj
  let i = 0
  while (i < parts.length) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return { exists: false }
    let matched = false
    // 优先尝试最长前缀合并（字段名可能含点或斜杠）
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
        cur = cur[key]
        i = j
        matched = true
        break
      }
    }
    if (!matched) return { exists: false }
  }
  return { exists: true, value: cur }
}

/** 收集 obj 下所有叶子路径（含值为 null 的叶子；对象/数组向下展开，数组元素用 [i] 表达）。 */
function leafPaths(obj, prefix = '') {
  const out = []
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

/** 通配展开：只支持单段 "*"（如 "detect.*"），展开为 profile 中实际存在的一级子路径；无通配则原样返回。 */
function expandPatterns(profile, pattern) {
  if (!pattern.includes('*')) return [pattern]
  const segs = pattern.split('.')
  let current = ['']
  for (const seg of segs) {
    const next = []
    for (const base of current) {
      if (seg === '*') {
        const node = base === '' ? profile : lookup(profile, base).value
        if (node === null || typeof node !== 'object') {
          next.push(base)
        } else if (Array.isArray(node)) {
          node.forEach((_v, i) => next.push(`${base}[${i}]`))
        } else {
          for (const k of Object.keys(node)) next.push(base === '' ? k : `${base}.${k}`)
        }
      } else {
        next.push(base === '' ? seg : `${base}.${seg}`)
      }
    }
    current = next
  }
  return current
}

function loadProfiles(explicit) {
  const dir = path.join(DESIGN_ROOT, 'examples')
  const files = explicit.length
    ? explicit.map((p) => path.resolve(p))
    : fs.readdirSync(dir).filter((f) => f.endsWith('.profile.json')).map((f) => path.join(dir, f))
  return files.map((f) => ({ file: f, profile: JSON.parse(fs.readFileSync(f, 'utf8')) }))
}

function validateOne(file, profile) {
  const errors = []
  const checks = []
  validate(profile, schema, '$', errors)

  const status = profile.status
  if (status === 'baseline') {
    checks.push('status=baseline 完整性')
    if (profile.engine === null) errors.push('status=baseline 时 engine 不得为 null')
    if (!profile.detect || profile.detect.pvf === null) errors.push('status=baseline 时 detect.pvf 不得为 null')
    if (!profile.detect || profile.detect.exe === null) errors.push('status=baseline 时 detect.exe 不得为 null')
    if (!profile.detect || profile.detect.scriptVersion === null) errors.push('status=baseline 时 detect.scriptVersion 不得为 null')
    if (!profile.detect || profile.detect.manifestVersion === null) errors.push('status=baseline 时 detect.manifestVersion 不得为 null')
  }

  // provenance 路径存在性
  checks.push('provenance 路径存在性')
  const prov = profile.provenance || {}
  for (const key of Object.keys(prov)) {
    if (!prov[key] || typeof prov[key] !== 'string' || prov[key].trim() === '') errors.push(`provenance["${key}"] 为空`)
    if (!lookup(profile, key).exists) errors.push(`provenance 键 "${key}" 在 profile 中不存在`)
  }

  // provenance 覆盖 mustRevalidate
  checks.push('mustRevalidate 证据覆盖')
  const must = (profile.compat && profile.compat.mustRevalidate) || []
  const provKeys = Object.keys(prov)
  // 覆盖规则：证据键等于该项，或其子路径（p.xxx / p[0]）。对容器项，要求"整体说明"或"其下每个非空叶子都有证据"，
  // 防止只写一条子证据就冒充整组已核实。
  const covered = (p) => {
    if (provKeys.some((k) => k === p)) return true
    const v = lookup(profile, p)
    if (!v.exists) return false
    if (v.value !== null && typeof v.value === 'object') {
      const leaves = leafPaths(v.value).filter((leaf) => {
        const rel = leaf === '' ? p : (leaf.startsWith('[') ? p + leaf : `${p}.${leaf}`)
        const lv = lookup(profile, rel)
        return lv.exists && lv.value !== null && lv.value !== undefined
      }).filter((leaf) => leaf !== '' || Array.isArray(v.value) || Object.keys(v.value).length === 0)
      if (leaves.length === 0) return false // 空容器/全 null：不视为已核实
      // 叶子可被自身的证据键或任一祖先证据键覆盖（如 engine.hit.recoveryMax 覆盖其 pve/pvp 两个子值）
      const leafCovered = (leaf) => {
        const rel = leaf.startsWith('[') ? p + leaf : `${p}.${leaf}`
        return provKeys.some((k) => rel === k || rel.startsWith(k + '.') || rel.startsWith(k + '['))
      }
      return leaves.every(leafCovered)
    }
    return false
  }
  for (const pat of must) {
    for (const p of expandPatterns(profile, pat)) {
      const v = lookup(profile, p)
      if (v.exists && v.value === null) continue // null 叶子不要求证据
      if (!covered(p)) errors.push(`mustRevalidate 项 "${p}" 缺少 provenance 证据（可用键 "${p}" 或其子路径）`)
    }
  }

  // inheritable / mustRevalidate 不得重叠
  checks.push('继承白名单与重验证项不重叠')
  const inh = (profile.compat && profile.compat.inheritable) || []
  for (const i of inh) {
    for (const pat of must) {
      if (i === pat || i.startsWith(pat + '.') || (pat.endsWith('*') && new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(i))) {
        errors.push(`compat.inheritable 项 "${i}" 与 mustRevalidate "${pat}" 冲突（不得既继承又声明必须重验证）`)
      }
    }
  }

  // inherits 引用存在
  checks.push('inherits 引用存在')
  for (const id of (profile.compat && profile.compat.inherits) || []) {
    const target = [
      path.join(DESIGN_ROOT, 'examples', `${id}.profile.json`),
      ...fs.readdirSync(path.join(DESIGN_ROOT, 'examples')).filter((f) => f.endsWith('.profile.json')).map((f) => path.join(DESIGN_ROOT, 'examples', f)),
    ].find((f) => {
      if (!fs.existsSync(f)) return false
      try { return JSON.parse(fs.readFileSync(f, 'utf8')).profileId === id } catch { return false }
    })
    if (!target) errors.push(`compat.inherits 引用的 profile "${id}" 不存在`)
  }

  // fieldTable 引用
  checks.push('fieldTable 引用可解析')
  for (const [ext, st] of Object.entries(profile.pvf?.scriptTypes || {})) {
    const ref = st.fieldTable
    if (!ref) continue
    const [rel, pointer] = ref.split('#')
    const abs = path.join(DESIGN_ROOT, rel)
    if (!fs.existsSync(abs)) {
      errors.push(`scriptTypes[${ext}].fieldTable 文件不存在: ${rel}`)
      continue
    }
    if (pointer && pointer.startsWith('/')) {
      let doc
      try { doc = JSON.parse(fs.readFileSync(abs, 'utf8')) } catch (e) { errors.push(`fieldTable JSON 解析失败: ${rel}: ${e.message}`); continue }
      let cur = doc
      let ok = true
      for (const seg of pointer.slice(1).split('/')) {
        const key = seg.replace(/~1/g, '/').replace(/~0/g, '~')
        if (cur && typeof cur === 'object' && key in cur) cur = cur[key]
        else { ok = false; break }
      }
      if (!ok) errors.push(`scriptTypes[${ext}].fieldTable 指针未命中: ${ref}`)
    }
  }

  // profileId 与文件名一致性（examples 下）
  if (path.basename(file) !== `${profile.profileId}.profile.json` && path.basename(file) !== `${profile.profileId}-baseline.profile.json` && path.basename(file) !== `${profile.profileId}-draft.profile.json`) {
    // 只提示不作为错误（a12-baseline / a5-draft 约定）
  }

  // rev2：combat / monster 可选段的 coef / coefRange 语义
  checks.push('rev2 combat/monster 系数语义')
  const provisionalPaths = []
  if ('combat' in profile) checkCoefs(profile.combat, 'combat', profile, errors, provisionalPaths)
  if ('monster' in profile) checkCoefs(profile.monster, 'monster', profile, errors, provisionalPaths)

  // rev2：provisional 项必须在 fallback-policy.json.provisionalFallbacks.entries 登记（显式回退必须可追踪并告警）
  checks.push('rev2 provisional 回退登记')
  if (provisionalPaths.length) {
    let entries = []
    try {
      const policy = JSON.parse(fs.readFileSync(path.join(DESIGN_ROOT, 'examples', 'fallback-policy.json'), 'utf8'))
      entries = policy.provisionalFallbacks?.entries || []
    } catch { /* 由主流程报告 */ }
    const registered = new Set(entries.map((e) => e.path))
    for (const p of provisionalPaths) {
      if (!registered.has(p)) errors.push(`${p}: provisional 项未在 examples/fallback-policy.json.provisionalFallbacks 登记（显式回退必须可追踪并告警）`)
    }
  }

  // rev2：engine=null 的 profile 不得携带带数值的 combat/monster 系数（不继承 A12 系数；须重新实测）
  checks.push('rev2 engine=null 不继承 combat/monster')
  if (profile.engine === null) {
    for (const seg of ['combat', 'monster']) {
      if (hasNumericCoef(profile[seg])) {
        errors.push(`engine=null 的 profile 不得携带带数值的 ${seg} 系数（combat/monster 不继承；需 A5 实测后写入）`)
      }
    }
  }

  return { errors, checks }
}

/** rev2：递归检查 coef / coefRange。coef 形如 {status,value,source,fallback?}；coefRange 形如 {status,min,max,source,fallback?}。 */
function checkCoefs(node, at, profile, errors, provisionalOut) {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach((v, i) => checkCoefs(v, `${at}[${i}]`, profile, errors, provisionalOut))
    return
  }
  const isRange = 'min' in node || 'max' in node
  const isCoef = 'status' in node && ('value' in node || isRange)
  if (isCoef) {
    const s = node.status
    if (!['verified', 'provisional', 'unverified'].includes(s)) {
      errors.push(`${at}: coef.status 非法（${s}）`)
      return
    }
    const numsOk = isRange
      ? typeof node.min === 'number' && typeof node.max === 'number'
      : typeof node.value === 'number'
    if (s === 'verified') {
      if (node.fallback === true) errors.push(`${at}: verified 不得 fallback=true`)
      if (!numsOk) errors.push(`${at}: verified 的${isRange ? ' coefRange 必须 min/max 为数字' : ' coef 必须 value 为数字'}`)
      if (isRange && numsOk && node.min > node.max) errors.push(`${at}: coefRange min(${node.min}) > max(${node.max})`)
    } else if (s === 'provisional') {
      if (node.fallback !== true) errors.push(`${at}: provisional 必须 fallback=true（显式回退占位）`)
      if (!numsOk) errors.push(`${at}: provisional 的${isRange ? ' coefRange 必须 min/max 为数字' : ' coef 必须 value 为数字'}`)
      if (profile && profile.status === 'baseline') errors.push(`${at}: status=baseline 的 profile 不允许 provisional 回退项（基线只填实证值；回退占位放 fallback-policy.json.provisionalFallbacks）`)
      if (provisionalOut) provisionalOut.push(at)
    } else if (s === 'unverified') {
      if (isRange && (node.min !== null || node.max !== null)) errors.push(`${at}: unverified 的 coefRange 必须 min=max=null`)
      if (!isRange && node.value !== null) errors.push(`${at}: unverified 的 coef 必须 value=null（无实证值）`)
      if (node.fallback === true) errors.push(`${at}: unverified 不得 fallback=true（无值可回退；显式回退占位用 provisional）`)
    }
    return
  }
  for (const [k, v] of Object.entries(node)) checkCoefs(v, at === '' ? k : `${at}.${k}`, profile, errors, provisionalOut)
}

/** rev2：是否存在带数值（verified/provisional 或非 null value/min/max）的 coef / coefRange。 */
function hasNumericCoef(node) {
  if (node === null || node === undefined || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(hasNumericCoef)
  const isRange = 'min' in node || 'max' in node
  if ('status' in node && ('value' in node || isRange)) {
    return typeof node.value === 'number' || typeof node.min === 'number' || typeof node.max === 'number'
  }
  return Object.values(node).some(hasNumericCoef)
}

/** rev2：按统一规则计算 matched → mode。返回 {mode, engineConstantsAllowed, profileId, warn}；profile 缺失返回 null。 */
function resolveCase(c, profilesById) {
  if (c.matched === 'unknown') {
    return { mode: 'rejected', engineConstantsAllowed: false, profileId: null, warn: true }
  }
  const prof = c.profileId ? profilesById.get(c.profileId) : null
  if (!prof) return null
  const pvfOnly = prof.engine === null || prof.compat?.fallbackPolicy === 'pvf-only'
  if (pvfOnly) return { mode: 'pvf-only', engineConstantsAllowed: false, profileId: c.profileId, warn: true }
  return { mode: c.matched, engineConstantsAllowed: true, profileId: c.profileId, warn: c.matched !== 'exact' }
}

const explicit = process.argv.slice(2)
const list = loadProfiles(explicit)
let failed = 0
for (const { file, profile } of list) {
  const res = validateOne(file, profile)
  const name = path.basename(file)
  if (res.errors.length) {
    failed++
    console.log(`FAIL ${name} (profileId=${profile.profileId}, status=${profile.status})`)
    for (const e of res.errors) console.log(`  - ${e}`)
  } else {
    console.log(`PASS ${name} (profileId=${profile.profileId}, status=${profile.status}; ${res.checks.length} 项语义检查; provenance ${Object.keys(profile.provenance || {}).length} 条)`)
  }
}
console.log(failed ? `\n${failed}/${list.length} 个 profile 未通过` : `\n全部 ${list.length} 个 profile 通过`)

// rev2：resolution-cases 回归（matched → mode 统一规则）
const casesPath = path.join(DESIGN_ROOT, 'examples', 'resolution-cases.json')
let caseFailed = 0
let caseTotal = 0
if (fs.existsSync(casesPath)) {
  const rc = JSON.parse(fs.readFileSync(casesPath, 'utf8'))
  // 用例回归始终以 examples/ 下的完整 profile 集为映射（与显式传入的变异 profile 无关）
  const byId = new Map(loadProfiles([]).map(({ profile }) => [profile.profileId, profile]))
  const allowedMatched = new Set(rc.matchedEnum || ['exact', 'drifted', 'compatible', 'unknown'])
  const allowedMode = new Set(rc.modeEnum || ['exact', 'drifted', 'compatible', 'pvf-only', 'rejected'])
  const cases = rc.cases || []
  caseTotal = cases.length
  for (const c of cases) {
    const errs = []
    if (!allowedMatched.has(c.matched)) errs.push(`matched 不在枚举内: ${JSON.stringify(c.matched)}`)
    if (c.matched === 'default' || c.matched === 'fallback') errs.push(`matched 使用了已取消的旧值: ${c.matched}`)
    const exp = resolveCase(c, byId)
    if (!exp) {
      errs.push(`case 的 profileId=${JSON.stringify(c.profileId)} 未在 examples 中找到`)
    } else {
      if (!allowedMode.has(exp.mode)) errs.push(`mode 不在枚举内: ${exp.mode}`)
      for (const k of ['mode', 'engineConstantsAllowed', 'warn']) {
        if (c.expect && c.expect[k] !== exp[k]) errs.push(`expect.${k}=${JSON.stringify(c.expect[k])}，实际=${JSON.stringify(exp[k])}`)
      }
      if (exp.mode === 'rejected' && exp.engineConstantsAllowed) errs.push('rejected 不得 engineConstantsAllowed=true')
      if (exp.mode === 'pvf-only' && exp.engineConstantsAllowed) errs.push('pvf-only 不得 engineConstantsAllowed=true')
    }
    if (errs.length) {
      caseFailed++
      console.log(`FAIL resolution-case ${c.id}: ${errs.join('；')}`)
    }
  }
  console.log(`${caseFailed ? 'FAIL' : 'PASS'} resolution-cases: ${caseTotal - caseFailed}/${caseTotal} 通过（matched→mode 统一规则）`)
}

process.exit(failed || caseFailed ? 1 : 0)
