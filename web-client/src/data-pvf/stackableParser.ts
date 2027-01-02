// `.stk` 消耗品/可堆叠道具脚本字段解析（t61 E-13 数据侧，PVF 实际字段为准）。
// A12 实测（`stackable/stackable.lst` 9,587 条 → `.stk` 6,710 个；全量 6,696 个 ≤40KB 的 .stk 扫描）：
//  - `[stackable type] `[waste]` 1`（枚举 + 一个数字码；waste/recipe/etc/...）
//  - `[hp recovery] `+` 950 1000 `myself`` / `[hp recovery] `%` 50 1000 `myself``（`+` 固定值 / `%` 百分比；第 3 个数字 aux 实测 1000/2000/3000/5000/10000 等，语义未实证，仅原样保留）
//  - `[mp recovery]` 同上（`+` 有负值样本）；`[active status recovery] `sleep` 70 `myself``
//  - `[cool time] 10000`（数值；按 ms 沿用 .skl 同名字段口径，stackable 侧未逐项实证）
//  - `[cooltime group] 2`、`[cooltime maintenance] 1 1 1`、`[usable period] 16`（语义未实证）
//  - `[stack limit] 1000`、`[minimum level] 1`、`[usable job]` 块（`[all]`/`[fighter]`/...）、`[attach type] `[trade]``、`[item group name] `food``、`[price]`、`[weight]`、`[grade]`、`[rarity]`
//  - **地图限制**：全量 6,696 个 .stk 的标签扫描未发现任何 map/place/zone 类限制字段（无 `[usable map]`/`[apply map]` 等）；
//    如引擎需要「城镇/副本可用」限制，PVF stackable 数据中不存在该字段，只能由服务端规则/显式回退 + 告警处理（t62）。
// 字段缺失 → 对应属性为 undefined（不伪造默认）；非法数值/无法解析的恢复行 → undefined + diagnostics（warn）。
// 全部语义未逐项实证：只做「如实解析」，不在此处臆断换算；消费方（t62）应用时须按未实证/provisional 告警。
import type { PvfDiagnostic } from './types.ts'
import {
  DiagnosticCollector,
  extractEnum,
  extractEnums,
  extractNumbers,
  firstKv,
  firstSec,
  parseFirstNumber,
  parseNumberList,
  parsePvfScript,
  rawTexts,
  unquoteValue,
  type PvfNode,
  type PvfSecNode,
} from './scriptParser.ts'

export interface StackableRecoveryEffect {
  /** 原始操作符：'+' 固定值 / '%' 百分比（A12 实测仅此两种；其他值 → 诊断 + undefined）。 */
  op: '+' | '%'
  /** 恢复数值（原值；`+` 可为负，如 MP `+ -1100` 样本）。 */
  value: number
  /** 行内第 3 个数值（A12 实测多为 1000，也有 2000/3000/5000/10000 等）——语义未实证，原样保留。 */
  aux: number
  /** 目标（`myself` / `party` 等，去反引号小写；缺失为空串）。 */
  target: string
  /** 原始值串（诊断/追溯）。 */
  raw: string
}

export interface StackableStatusRecovery {
  /** 状态枚举（`sleep` 等，小写）。 */
  status: string
  value: number
  target?: string
  raw: string
}

export interface ParsedStackable {
  path: string
  name?: string
  name2?: string
  stackableType?: string
  stackableTypeCode?: number
  attachType?: string
  itemGroupName?: string
  grade?: number
  rarity?: number
  price?: number
  weight?: number
  stackLimit?: number
  minimumLevel?: number
  /** `[usable period]` 原值（语义未实证；不命名为 days/ms）。 */
  usablePeriod?: number
  /** `[cool time]` 数值；沿用 .skl 同名 ms 口径（stackable 侧未逐项实证）。 */
  coolTimeMs?: number
  coolTimeGroup?: number
  cooltimeMaintenance?: number[]
  effectMaintenance?: number[]
  hpRecovery?: StackableRecoveryEffect
  mpRecovery?: StackableRecoveryEffect
  activeStatusRecovery: StackableStatusRecovery[]
  usableJobs: string[]
  diagnostics: PvfDiagnostic[]
}

function readOptNumber(items: PvfNode[], key: string, diag: DiagnosticCollector): number | undefined {
  const kv = firstKv(items, key)
  if (!kv) return undefined
  if (kv.v.trim().length === 0) {
    diag.warn('stackable.badNumber', `[${key}] 值为空`, key, kv.line)
    return undefined
  }
  const n = parseFirstNumber(kv.v)
  if (n === undefined) {
    diag.warn('stackable.badNumber', `[${key}] 值不是数字: ${kv.v}`, key, kv.line)
    return undefined
  }
  return n
}

function parseRecovery(raw: string, key: string, line: number, diag: DiagnosticCollector): StackableRecoveryEffect | undefined {
  const m = /^\s*`?\[?([+%])\]?`?\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*(?:`?\[?([A-Za-z0-9_ -]+?)\]?`?)?\s*$/.exec(raw)
  if (!m) {
    diag.warn('stackable.badRecovery', `[${key}] 无法解析恢复行: ${raw}`, key, line)
    return undefined
  }
  const value = Number(m[2])
  const aux = Number(m[3])
  if (!Number.isFinite(value) || !Number.isFinite(aux)) {
    diag.warn('stackable.badRecovery', `[${key}] 恢复数值非法: ${raw}`, key, line)
    return undefined
  }
  return {
    op: m[1] as '+' | '%',
    value,
    aux,
    target: (m[4] ?? '').trim().toLowerCase(),
    raw,
  }
}

/** stackable 顶层字段名（用于从 `[explain]`/`[flavor text]` 误吞中恢复字段；只认这些已知键，避免误提升文本块内容）。 */
const STACKABLE_TOP_KEYS = new Set([
  'name',
  'name2',
  'grade',
  'attach type',
  'rarity',
  'weight',
  'usable job',
  'minimum level',
  'stack limit',
  'item group name',
  'price',
  'cool time',
  'cooltime group',
  'cooltime maintenance',
  'effect maintenance',
  'usable period',
  'stackable type',
  'hp recovery',
  'mp recovery',
  'active status recovery',
  'currency',
])

/**
 * parsePvfScript 的通用规则：无 `[/key]` 的纯块只有遇到下一个纯 `[xxx]` 块行才结束，因此：
 *  - `[explain]`/`[flavor text]` 这类无闭合文本块（A12 真实 .stk：ade_mana / chaotictrump_apophis / consumption_1233）会吞掉
 *    夹在其后的 `[grade]`/`[attach type]`/`[rarity]`/`[weight]`... 等行内键值；
 *  - 值缺失的行（如只有 `[price]`）被解析为纯块，同样会吞掉后续键值。
 * 这里把这类块里的**已知顶层字段**恢复为顶层候选（不修改通用解析器语义，其它脚本解析不受影响）；
 * 真正的语义块（enchant / package data / ...）不在展开范围。
 */
const STACKABLE_TEXT_BLOCKS = new Set(['explain', 'flavor text'])

function recoverSwallowedKvs(doc: ReturnType<typeof parsePvfScript>): PvfNode[] {
  const out: PvfNode[] = []
  const takeFrom = (sec: PvfSecNode): void => {
    for (const sub of sec.items) {
      if (sub.t === 'kv') {
        if (STACKABLE_TOP_KEYS.has(sub.k)) out.push(sub)
      } else if (STACKABLE_TOP_KEYS.has(sub.k) || STACKABLE_TEXT_BLOCKS.has(sub.k)) {
        takeFrom(sub)
      }
    }
  }
  for (const it of doc.items) {
    out.push(it)
    if (it.t === 'sec' && (STACKABLE_TOP_KEYS.has(it.k) || STACKABLE_TEXT_BLOCKS.has(it.k))) takeFrom(it)
  }
  return out
}

/** 解析 `.stk` 文本。任何缺失/非法字段只记录诊断（warn），不抛异常；缺失字段为 undefined。 */
export function parseStackableScript(text: string, path: string): ParsedStackable {
  const diag = new DiagnosticCollector()
  const doc = parsePvfScript(text)
  for (const d of doc.diagnostics) diag.add(d)
  const items = recoverSwallowedKvs(doc)

  const out: ParsedStackable = {
    path,
    activeStatusRecovery: [],
    usableJobs: [],
    diagnostics: diag.items,
  }

  const nameKv = firstKv(items, 'name')
  if (nameKv) out.name = unquoteValue(nameKv.v)
  const name2Kv = firstKv(items, 'name2')
  if (name2Kv) out.name2 = unquoteValue(name2Kv.v)

  const typeKv = firstKv(items, 'stackable type')
  if (typeKv) {
    const t = extractEnum(typeKv.v)
    if (t) out.stackableType = t
    const nums = extractNumbers(typeKv.v)
    if (nums.length > 0) out.stackableTypeCode = nums[nums.length - 1]
  }
  const attachKv = firstKv(items, 'attach type')
  if (attachKv) {
    const t = extractEnum(attachKv.v)
    if (t) out.attachType = t
  }
  const groupKv = firstKv(items, 'item group name')
  if (groupKv) {
    const g = unquoteValue(groupKv.v)
    if (g) out.itemGroupName = g
  }

  out.grade = readOptNumber(items, 'grade', diag)
  out.rarity = readOptNumber(items, 'rarity', diag)
  out.price = readOptNumber(items, 'price', diag)
  out.weight = readOptNumber(items, 'weight', diag)
  out.stackLimit = readOptNumber(items, 'stack limit', diag)
  out.minimumLevel = readOptNumber(items, 'minimum level', diag)
  out.usablePeriod = readOptNumber(items, 'usable period', diag)
  out.coolTimeMs = readOptNumber(items, 'cool time', diag)
  out.coolTimeGroup = readOptNumber(items, 'cooltime group', diag)

  const cmKv = firstKv(items, 'cooltime maintenance')
  if (cmKv) {
    out.cooltimeMaintenance = parseNumberList(cmKv.v)
    if (out.cooltimeMaintenance.length === 0) diag.warn('stackable.badNumber', `[cooltime maintenance] 无有效数字: ${cmKv.v}`, 'cooltime maintenance', cmKv.line)
  }
  const emKv = firstKv(items, 'effect maintenance')
  if (emKv) {
    out.effectMaintenance = parseNumberList(emKv.v)
    if (out.effectMaintenance.length === 0) diag.warn('stackable.badNumber', `[effect maintenance] 无有效数字: ${emKv.v}`, 'effect maintenance', emKv.line)
  }

  const hpKv = firstKv(items, 'hp recovery')
  if (hpKv) out.hpRecovery = parseRecovery(hpKv.v, 'hp recovery', hpKv.line, diag)
  const mpKv = firstKv(items, 'mp recovery')
  if (mpKv) out.mpRecovery = parseRecovery(mpKv.v, 'mp recovery', mpKv.line, diag)

  for (const kv of items) {
    if (kv.t !== 'kv' || kv.k !== 'active status recovery') continue
    const raw = kv.v
    const enums = extractEnums(raw)
    const nums = extractNumbers(raw)
    if (enums.length === 0 || nums.length === 0) {
      diag.warn('stackable.badActiveStatusRecovery', `[active status recovery] 无法解析: ${raw}`, 'active status recovery', kv.line)
      continue
    }
    let target: string | undefined
    const g = /^\s*`[^`]*`\s*[+-]?\d+(?:\.\d+)?\s+`([^`]*)`/.exec(raw)
    if (g && g[1].trim()) target = g[1].trim().toLowerCase()
    out.activeStatusRecovery.push({ status: enums[0], value: nums[0], ...(target ? { target } : {}), raw })
  }

  // [usable job] 既可能是块（`[all]` 单独行）也可能是同行内联；两者都收集
  const jobs: string[] = []
  const jobSec = firstSec(items, 'usable job')
  if (jobSec) {
    jobs.push(...extractEnums(rawTexts(jobSec).join('\n')))
  }
  const jobKv = firstKv(items, 'usable job')
  if (jobKv) jobs.push(...extractEnums(jobKv.v))
  out.usableJobs = Array.from(new Set(jobs.map((j) => j.toLowerCase())))

  return out
}

/**
 * t61/E-13 可选便捷：把 `[hp recovery]` / `[mp recovery]` 的原值换算为本次恢复量（仅供 t62 参考）。
 *  - op '+'：amount = value（固定值；原值可为负，不在此处 clamp）；
 *  - op '%'：amount = round(maxValue × value / 100)（把 `%` 数值视为「占上限的百分比」——**provisional 语义假设**，PVF 中 aux 第 3 数作用未实证）。
 * 返回 provisional=true 与告警（消费方必须把这些告警并入自身的告警通道）。
 */
export function computeStackableRecoveryDelta(
  effect: StackableRecoveryEffect | undefined | null,
  maxValue: number,
): { amount: number; applied: boolean; provisional: boolean; warnings: string[] } {
  if (!effect) return { amount: 0, applied: false, provisional: false, warnings: [] }
  const warnings: string[] = []
  if (effect.op === '+') {
    warnings.push(`[stackable.recovery] 固定值恢复 ${effect.value}（PVF [hp/mp recovery] '+'；provisional：aux=${effect.aux} 语义未实证）`)
    return { amount: effect.value, applied: true, provisional: true, warnings }
  }
  const base = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 0
  const amount = Math.round((base * effect.value) / 100)
  warnings.push(`[stackable.recovery] 百分比恢复 ${effect.value}% × 上限 ${base} → ${amount}（PVF [hp/mp recovery] '%'；provisional：aux=${effect.aux} 语义未实证）`)
  return { amount, applied: true, provisional: true, warnings }
}
