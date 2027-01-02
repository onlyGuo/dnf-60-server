// t65/B-19：`pvfCatalog.loadMonsterDef` 的 `.mob` 缺省/下限 clamp 外置与告警（纯逻辑，可 node:test）。
// 现状（t57 审计 B-19）：`.mob` 缺字段时用旧 web 缺省并下限 clamp（36/45000/500/300/1500/300；下限 20/15000/100/80/400/120），
// 只进 parsed.diagnostics（运行时不输出）。
// 本模块：**数值/语义不变**，但缺字段/越界改为经 PROVISIONAL_FALLBACKS 的 `ext:mob.*` 键（resolveCoef → warnings + fallbackUsed）
// 并额外给出带字段名的告警；返回 `warnings`/`diagnostics`（pvfCatalog → PvfMonsterDef.warnings + dataDiagnostics）。
//
// t79/SA2-01（blocker，t75 全盘审计）：`.mob [move speed]` 的显式 **0 是合法数据**（t3 §5.2：059 只固定/不可移动类，
// 如 chiefmong / skintakeoff / 活动宝箱）→ 旧 `truthy(raw!==0)` 把它当缺失回退 300 再经 t73 legacy 包络 → 69.23 px/s 会走，
// 使 t73 `resolveMonsterProgression` 的 `speedRaw<=0 → 0`（zeroNoMove）分支永远不可达。现：moveSpeed 为有限数值且 <=0 时
// **保留原值**（`values.moveSpeed===0`、`sources.moveSpeed==='pvf'`，不走 default 300、不走 min 80 clamp、不告警——合法数据；
// 0/负值最终由 resolveMonsterProgression 的 `speedRaw<=0 → 0` 处理并登记 ext:monster.moveSpeed.zeroNoMove）；
// 只有 undefined/NaN/Infinity 才走缺省 300 + 告警 + 登记。注意 sources 仍用 'pvf'（值为 0 = 显式零速原值）——不是 'default'/'clamped'。
// t79/SA2-14（medium，评估）：其余字段（width/weight/hitRecovery/attackDelayMs/sight）的显式 0 仍按旧 Web truthy 语义
// 「当作缺失 → 缺省」（0 是否合法/语义未实证，证据不足，暂保留旧行为），但**不再静默**：显式 0 时告警文案明确「原值显式 0 →
// 被当缺失 → 缺省」，并额外输出诊断 `pvf.mob.zeroAsMissing`（warn），列入待校准（hitRecovery=0 17 只等）。
// attackSpeed=0（22 只）不经本模块（走 resolveMonsterProgression 的 attackSpeedRaw<=0 → missingPermille 1000，已有告警）。
import type { PvfDiagnostic } from './types.ts'
import { resolveCoef } from './combat.ts'

export interface MobDefaultFieldInput {
  width?: number
  weight?: number
  hitRecovery?: number
  moveSpeed?: number
  attackDelayMs?: number
  sight?: number
}

export interface MobDefaultFieldSpec {
  field: keyof MobDefaultFieldInput
  /** 展示用 PVF 字段名（告警文案）。 */
  pvfTag: string
  /** 缺省回退键（PROVISIONAL_FALLBACKS）。 */
  defaultKey: string
  /** 下限 clamp 回退键（PROVISIONAL_FALLBACKS）。 */
  minKey: string
  /**
   * t79/SA2-01：该字段的显式 0（及负值）是否作为合法原值保留（不 default、不 min clamp）。
   * 仅 `moveSpeed: true`（0 = 固定/不可移动，t3 §5.2 合法数据）。其余字段显式 0 仍按旧 truthy 当缺失 +
   * `pvf.mob.zeroAsMissing` 明确告警（t79/SA2-14 待校准）。
   */
  zeroIsValue?: boolean
}

/** 六个旧 web 缺省/下限字段（与 t57 审计 B-19 列出的 36/45000/500/300/1500/300 与 20/15000/100/80/400/120 对齐）。 */
export const MOB_DEFAULT_SPECS: MobDefaultFieldSpec[] = [
  { field: 'width', pvfTag: '[width]', defaultKey: 'ext:mob.width.default', minKey: 'ext:mob.width.min' },
  { field: 'weight', pvfTag: '[weight]', defaultKey: 'ext:mob.weight.default', minKey: 'ext:mob.weight.min' },
  { field: 'hitRecovery', pvfTag: '[hit recovery]', defaultKey: 'ext:monster.hitRecovery.defaultHitRecovery', minKey: 'ext:mob.hitRecovery.min' },
  { field: 'moveSpeed', pvfTag: '[move speed]', defaultKey: 'ext:monster.moveSpeed.missingDefault', minKey: 'ext:mob.moveSpeed.min', zeroIsValue: true },
  { field: 'attackDelayMs', pvfTag: '[attack delay]', defaultKey: 'ext:mob.attackDelayMs.default', minKey: 'ext:mob.attackDelayMs.min' },
  { field: 'sight', pvfTag: '[sight]', defaultKey: 'ext:mob.sight.default', minKey: 'ext:mob.sight.min' },
]

export type MobDefaultSource = 'pvf' | 'default' | 'clamped'

export interface ResolvedMobDefaults {
  /**
   * 解析后的六字段。除 t79/SA2-01 外与旧实现 `parsed.x ? Math.max(min, x) : default` 一致：
   *  - `moveSpeed`：显式 0（或负值）**保留原值**（sources.moveSpeed==='pvf'，值为 0 即合法零速）——不再被当缺失回退 300/夹下限 80；
   *  - 其余字段：显式 0 仍按旧「缺失」→ 缺省（t79/SA2-14 待校准；有 pvf.mob.zeroAsMissing 告警/诊断）。
   */
  values: { width: number; weight: number; hitRecovery: number; moveSpeed: number; attackDelayMs: number; sight: number }
  /** 各字段来源：pvf=原值（≥下限；moveSpeed 的显式 0/负值亦为 pvf，t79/SA2-01）；default=缺失用缺省；clamped=越界夹到下限。 */
  sources: Record<keyof MobDefaultFieldInput, MobDefaultSource>
  /** 告警（含 resolveCoef 标准回退告警 + 带字段名的说明；去重）。 */
  warnings: string[]
  /** 登记的 PROVISIONAL_FALLBACKS 键（去重）。 */
  fallbackUsed: string[]
  /**
   * 明细分诊断：pvf.mob.default / pvf.mob.clamped；t79 新增 `pvf.mob.zeroAsMissing`（显式 0 被当缺失，warn）与
   * `pvf.mob.zeroMoveSpeedKept`（moveSpeed 0/负值保留原值，info——合法数据，非回退）。
   */
  diagnostics: PvfDiagnostic[]
}

/**
 * 解析 `.mob` 缺省/下限（t65/B-19；t79/SA2-01/SA2-14 修订）。
 * 规则：
 *  - `moveSpeed` 为有限数且 <=0（显式 0/负值）→ 保留原值，sources='pvf'，不走缺省/下限、不告警（合法数据；
 *    由 resolveMonsterProgression 的 speedRaw<=0 → 0 + zeroNoMove 告警/登记处理）；
 *  - 其余字段 truthy 有限数（含 >0）→ `max(min, raw)`（越界 clamp 20/15000/100/80/400/120 + 告警 + min 键登记）；
 *  - 缺省（undefined/NaN/Infinity）：moveSpeed → 缺省 300（t73 起再经旧 Web 显式包络）；其余原旧缺省；
 *    显式 0（非 moveSpeed）→ 仍走缺省（旧 truthy 语义，t79/SA2-14 待校准）但明确告警「原值显式 0 被当缺失」+ 诊断 zeroAsMissing。
 */
export function resolveMobDefaults(parsed: MobDefaultFieldInput): ResolvedMobDefaults {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const diagnostics: PvfDiagnostic[] = []
  const values = {} as ResolvedMobDefaults['values']
  const sources = {} as ResolvedMobDefaults['sources']

  for (const spec of MOB_DEFAULT_SPECS) {
    const raw = parsed[spec.field]
    const isFiniteNum = typeof raw === 'number' && Number.isFinite(raw)
    // t79/SA2-01：moveSpeed 的显式 0（及负值）是合法数据 → 保留原值（sources='pvf'）。
    if (spec.zeroIsValue && isFiniteNum && (raw as number) <= 0) {
      values[spec.field] = raw as number
      sources[spec.field] = 'pvf'
      diagnostics.push({
        code: 'pvf.mob.zeroMoveSpeedKept',
        level: 'info',
        message: `[mob.defaults] t79/SA2-01：.mob 字段 ${spec.pvfTag}（${spec.field}）原值 ${raw} ≤0 → 保留原值（固定/不可移动类合法数据；不走缺省 300、不走下限 80；由 resolveMonsterProgression 的 speedRaw<=0 → 0 处理）`,
        key: spec.field,
      })
      continue
    }
    // 旧 Web truthy 语义（raw!==0 且非 NaN）；t79 收紧为有限数值（Infinity 也应视为非法 → 缺省）
    const truthy = isFiniteNum && (raw as number) !== 0
    if (!truthy) {
      const res = resolveCoef(spec.defaultKey, undefined, warnings, fallbackUsed)
      values[spec.field] = res.value
      sources[spec.field] = 'default'
      const explicitZero = raw === 0
      const w = explicitZero
        ? `[mob.defaults] .mob 字段 ${spec.pvfTag}（${spec.field}）原值显式 0 → 旧 Web truthy 语义当作缺失 → 使用缺省 ${res.value}（t79/SA2-14 待校准：0 是否合法未实证；保留现状并告警；登记 ${spec.defaultKey}）`
        : `[mob.defaults] .mob 字段 ${spec.pvfTag}（${spec.field}）缺失/非法（${String(raw)}）→ 使用缺省 ${res.value}（t65/B-19 provisional 回退；登记 ${spec.defaultKey}；旧 web 现状非 PC 证据）`
      warnings.push(w)
      diagnostics.push({ code: 'pvf.mob.default', level: 'warn', message: w, key: spec.field })
      if (explicitZero) diagnostics.push({ code: 'pvf.mob.zeroAsMissing', level: 'warn', message: w, key: spec.field })
      continue
    }
    const minRes = resolveCoef(spec.minKey, undefined, [], [])
    const minV = minRes.value
    if ((raw as number) < minV) {
      // 越界：登记下限键（resolveCoef 正式通道）并夹到下限
      const res = resolveCoef(spec.minKey, undefined, warnings, fallbackUsed)
      values[spec.field] = (raw as number) < res.value ? res.value : (raw as number)
      sources[spec.field] = 'clamped'
      const w = `[mob.defaults] .mob 字段 ${spec.pvfTag}（${spec.field}）原值 ${raw} < 下限 ${res.value} → 夹到 ${res.value}（t65/B-19 provisional 下限 clamp；登记 ${spec.minKey}；旧 web 现状非 PC 证据）`
      warnings.push(w)
      diagnostics.push({ code: 'pvf.mob.clamped', level: 'warn', message: w, key: spec.field })
      continue
    }
    values[spec.field] = raw as number
    sources[spec.field] = 'pvf'
  }

  return {
    values,
    sources,
    warnings: Array.from(new Set(warnings)),
    fallbackUsed: Array.from(new Set(fallbackUsed)),
    diagnostics,
  }
}