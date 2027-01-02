// t62（B-06 / E-13，P0）：消耗品恢复量解析（纯函数，可单测）。
//
// 背景（t57 B-06 / E-13）：
//  - 旧 dungeonEngine 在按下 Digit1..6 时先 sendUseStackable(1:47) 随即本地 round(max*0.35) 回血回蓝，
//    1:47 失败也不回滚（服务端才是成功权威，t8 §2.2：收成功后客户端才执行 PVF 效果）。
//  - 恢复量固定 35% 无出处（不是 PVF 数据）。
//
// 本模块只做「给数值 → 算恢复后结果」：
//  - values 由 PVF stackable 数据提供（t61 数据侧；itemId → HP/MP 恢复数值/千分比）；
//  - values 缺失/未就绪 → 显式回退：固定 35% 上限（旧行为保留为 provisional，告警）。
// 调用时序（等 1:47 成功 ack 后才调用）在 engine/main 侧，见 dungeonEngine.onConsumableAck。

/** PVF stackable 消耗品恢复数值（t61 数据侧接口；字段缺失=该维度无恢复）。 */
export interface ConsumableEffectValues {
  /** 固定 HP 恢复（PVF 绝对值）。 */
  hpFlat?: number
  /** HP 恢复千分比（HP 上限的千分比；如 350 = 35%）。 */
  hpRatePermille?: number
  /** 固定 MP 恢复。 */
  mpFlat?: number
  /** MP 恢复千分比。 */
  mpRatePermille?: number
  /**
   * t68/BF-R4-01：诊断字段（不参与数值计算）——本次恢复是否含 `.stk` `%` 数值（语义为 provisional 假设：
   * 「上限百分比、立即全额」；aux 第 3 数语义未实证、服务端命名 durationMs 与之冲突）。为 true 时
   * resolveConsumableRecover 必产 provisional 告警 + 登记键 ext:consumable.recovery.pctOfMax。
   */
  pctOfMax?: boolean
  /**
   * t68/BF-R4-01：诊断字段——被**忽略**的 `.stk` 恢复行 `aux`/第 3 数（t61 实测真实 83 行 ≠1000：2000/3000/5000/10000/30000/500/10/1）。
   * 非空时 resolveConsumableRecover 必产 provisional 告警 + 登记键 ext:consumable.recovery.auxIgnored。
   */
  auxIgnored?: number[]
  /**
   * t68/BF-R4-01：诊断字段——恢复行 `target=party`（真实 3 行；myself 316 不置位）。当前按自身（self）恢复处理，
   * 置位时 resolveConsumableRecover 必产 provisional 告警 + 登记键 ext:consumable.recovery.partyTargetAsSelf。
   */
  partyTargetAsSelf?: boolean
  /**
   * t68/BF-R4-01：诊断字段——是否存在 `.stk` `+` 固定值恢复行。t61 computeStackableRecoveryDelta 对 `+` 也返回
   * provisional=true（aux 语义未实证）；置位时 resolveConsumableRecover 产 provisional 告警（登记 ext:consumable.recovery.auxIgnored）。
   */
  plusFlat?: boolean
}

export interface ConsumableRecoverInput {
  /** PVF 数值；undefined/null/全无效 → 显式回退（告警）。 */
  values?: ConsumableEffectValues | null
  hpCur: number
  hpMax: number
  mpCur: number
  mpMax: number
}

export interface ConsumableRecoverResult {
  /** 实际恢复量（已按当前缺口 clamp 前的理论恢复量，HP/MP 各一）。 */
  healHp: number
  healMp: number
  /** 应用后的 HP/MP（已 clamp 到 [0, max]）。 */
  hpAfter: number
  mpAfter: number
  /** pvf = 按 PVF 数值；fallback = PVF 未就绪/缺失 → 固定 35% 回退（provisional）。 */
  source: 'pvf' | 'fallback'
  /** 告警（fallback 必带一条；供调用方 warnOnce 去重）。 */
  warnings: string[]
}

/**
 * t62 provisional：PVF 数值未就绪/缺失时的回退恢复率（= HP/MP 上限的 35%，t49 旧行为）。
 * 该值无 PVF/PC 出处，仅作显式回退并在缺失时告警；不得视为真实数据。
 */
export const CONSUMABLE_FALLBACK_RATE = 0.35

function finiteOr(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined
  return v
}

/** 允许负值的有限数（t61：PVF '+' 固定恢复可为负，如 MP '+ -1100'）；仅用于 flat 字段。 */
function finiteSigned(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  return v
}

/** values 是否提供任一有效恢复维度（否则视为未就绪 → 回退）。 */
export function hasConsumableValues(values: ConsumableEffectValues | null | undefined): boolean {
  if (!values) return false
  return (
    finiteOr(values.hpFlat) !== undefined ||
    finiteOr(values.hpRatePermille) !== undefined ||
    finiteOr(values.mpFlat) !== undefined ||
    finiteOr(values.mpRatePermille) !== undefined
  )
}

/**
 * 由当前 HP/MP 与 PVF 数值（或回退）计算恢复后的 HP/MP。
 * - HP：healHp = round(hpFlat + hpMax × hpRatePermille/1000)
 * - MP：同理
 * - 应用：hpAfter = min(hpMax, hpCur + healHp)（不低于 0），MP 同。
 */
export function resolveConsumableRecover(input: ConsumableRecoverInput): ConsumableRecoverResult {
  const hpMax = Math.max(0, Number.isFinite(input.hpMax) ? input.hpMax : 0)
  const mpMax = Math.max(0, Number.isFinite(input.mpMax) ? input.mpMax : 0)
  const hpCur = Math.max(0, Math.min(hpMax, Number.isFinite(input.hpCur) ? input.hpCur : 0))
  const mpCur = Math.max(0, Math.min(mpMax, Number.isFinite(input.mpCur) ? input.mpCur : 0))
  const warnings: string[] = []
  const v = input.values
  // t62/E-13：values 非 null 即「PVF stackable 数据就绪」：按其中 hp/mp recovery 字段应用（缺失的维度=0，不回退）。
  // 仅 values==null/undefined（t61 peekStackable 未就绪/无该 itemId）→ 显式回退固定 35% + 告警。
  if (v) {
    const hpFlat = finiteSigned(v!.hpFlat) ?? 0
    const hpRate = finiteOr(v!.hpRatePermille) ?? 0
    const mpFlat = finiteSigned(v!.mpFlat) ?? 0
    const mpRate = finiteOr(v!.mpRatePermille) ?? 0
    // t68（BF-R4-01，high）：PVF 语义为 provisional 假设——**行为数值保持不变**（不返工公式），但必须显式告警，
    // 不得再像 t62 那样在 source='pvf' 时静默（warnings=[]）。三类假设：
    //  1) `%` 视为「上限百分比、立即全额恢复」（aux 语义未实证；服务端 consumable.js 把 aux 命名 durationMs，与之冲突）
    //  2) 忽略第 3 数 aux（真实 83 行 ≠1000，当前完全不消费）
    //  3) target=party 按自身恢复处理（真实 3 行；组队语义未实证）
    // 另：`+` 固定值按原值应用（可为负）；其 aux 同样被忽略 → 走第 2 条。告警按内容去重（Set）。
    // 告警触发按「诊断字段 ∪ 数值本身」判定：即便调用方只传了数值（未带诊断字段），`%`/`+` 语义仍会被显式告警，
    // 避免任何路径把 provisional 语义静默当确定语义（t68/BF-R4-01 的硬要求）。
    const hasPct = v.pctOfMax === true || hpRate > 0 || mpRate > 0
    const hasPlus = v.plusFlat === true || hpFlat !== 0 || mpFlat !== 0
    if (hasPct) {
      warnings.push(
        '[t62] 消耗品恢复量：PVF .stk [hp recovery]/[mp recovery] 的 `%` 按「HP/MP 上限百分比、立即全额恢复」应用（provisional 假设，t68/BF-R4-01；aux 语义未实证、服务端命名为 durationMs 与之冲突；登记 ext:consumable.recovery.pctOfMax）',
      )
    }
    if (hasPlus) {
      warnings.push(
        '[t62] 消耗品恢复量：PVF .stk [hp recovery]/[mp recovery] 的 `+` 固定值按原值立即恢复（t61 标 provisional：aux 语义未实证，t68/BF-R4-01；登记 ext:consumable.recovery.auxIgnored）',
      )
    }
    if (Array.isArray(v.auxIgnored) && v.auxIgnored.length > 0) {
      warnings.push(
        `[t62] 消耗品恢复量：PVF .stk 恢复行第 3 数 aux（${v.auxIgnored.join(',')}）被忽略、未参与数值（provisional，t68/BF-R4-01：aux 语义未实证；登记 ext:consumable.recovery.auxIgnored）`,
      )
    }
    if (v.partyTargetAsSelf === true) {
      warnings.push(
        '[t62] 消耗品恢复量：PVF .stk 恢复行 target=party 按自身（self）恢复处理（provisional，t68/BF-R4-01：组队恢复语义未实证；登记 ext:consumable.recovery.partyTargetAsSelf）',
      )
    }
    // op '+' 可为负（t61：如 MP + -1100 样本）：保留原值，应用时 clamp 到 [0,max]。
    const healHp = Math.round(hpFlat + (hpMax * hpRate) / 1000)
    const healMp = Math.round(mpFlat + (mpMax * mpRate) / 1000)
    return {
      healHp,
      healMp,
      hpAfter: Math.max(0, Math.min(hpMax, hpCur + healHp)),
      mpAfter: Math.max(0, Math.min(mpMax, mpCur + healMp)),
      source: 'pvf',
      warnings: Array.from(new Set(warnings)),
    }
  }
  const healHp = Math.max(0, Math.round(hpMax * CONSUMABLE_FALLBACK_RATE))
  const healMp = Math.max(0, Math.round(mpMax * CONSUMABLE_FALLBACK_RATE))
  warnings.push(
    `[t62] 消耗品恢复量：PVF stackable 数值未就绪/缺失 → 回退固定 35% HP/MP（hpMax ${hpMax}→+${healHp}，mpMax ${mpMax}→+${healMp}，provisional，t57 B-06/E-13；登记键 ext:consumable.recovery.fallbackRate35=0.35）`,
  )
  return {
    healHp,
    healMp,
    hpAfter: Math.max(0, Math.min(hpMax, hpCur + healHp)),
    mpAfter: Math.max(0, Math.min(mpMax, mpCur + healMp)),
    source: 'fallback',
    warnings,
  }
}

/** t62（E-13）：t61 PVF stackable 数据（ParsedStackable）的恢复字段子集（结构兼容）。 */
export interface ConsumablePvfRecoverySource {
  hpRecovery?: { op: '+' | '%'; value: number; aux?: number; target?: string } | null
  mpRecovery?: { op: '+' | '%'; value: number; aux?: number; target?: string } | null
}

/**
 * t62（E-13）：把 t61 的 .stk 恢复字段映射为 ConsumableEffectValues。
 *  - op '+' → hpFlat/mpFlat = value（固定值；可为负）
 *  - op '%' → hpRatePermille/mpRatePermille = value × 10（t61 语义：'%' 为上限的百分比，amount = round(max × value / 100)）
 *  - null/undefined（peekStackable 未就绪/无该物品）→ null（调用方走显式回退 35% + 告警）
 *  - 就绪但无 hp/mp recovery 字段（buff/功能类）→ {}（按 PVF 数值应用=0 恢复，不回退 35%）
 */
export function consumableValuesFromPvf(src: ConsumablePvfRecoverySource | null | undefined): ConsumableEffectValues | null {
  if (!src) return null
  const out: ConsumableEffectValues = {}
  const auxIgnored: number[] = []
  let pctOfMax = false
  let plusFlat = false
  let partyTargetAsSelf = false
  const map = (eff: { op: '+' | '%'; value: number; aux?: number; target?: string } | null | undefined, flat: 'hpFlat' | 'mpFlat', rate: 'hpRatePermille' | 'mpRatePermille'): void => {
    if (!eff || !Number.isFinite(eff.value)) return
    if (eff.op === '+') {
      out[flat] = eff.value
      plusFlat = true // t68/BF-R4-01：t61 对 '+' 也标 provisional（aux 语义未实证）→ 必告警
    } else if (eff.op === '%') {
      out[rate] = eff.value * 10
      pctOfMax = true // t68/BF-R4-01：`%` 当上限百分比是 provisional 假设 → 必告警
    }
    // t68/BF-R4-01：`aux` 完全不消费（t61：真实 83 行 ≠1000；语义未实证）→ 记录以便告警，不再静默忽略。
    if (typeof eff.aux === 'number' && Number.isFinite(eff.aux) && eff.aux !== 1000) auxIgnored.push(eff.aux)
    // 恢复行 target 缺省/空按 myself；只有显式 party 才置位（myself 316 / party 3）。
    if (typeof eff.target === 'string' && eff.target.trim().toLowerCase() === 'party') partyTargetAsSelf = true
  }
  map(src.hpRecovery, 'hpFlat', 'hpRatePermille')
  map(src.mpRecovery, 'mpFlat', 'mpRatePermille')
  if (pctOfMax) out.pctOfMax = true
  if (plusFlat) out.plusFlat = true
  if (auxIgnored.length > 0) out.auxIgnored = Array.from(new Set(auxIgnored))
  if (partyTargetAsSelf) out.partyTargetAsSelf = true
  return out
}

/**
 * t62（B-06）：1:47 消耗品 ack 的纯状态转移（main.ts onStackableUsed 调用）。
 *  - ok=false：不应用（HP/MP 不变、背包数量不变）；调用方只 toast，无需回滚（发送时未预加）。
 *  - ok=true ：应用 resolveConsumableRecover（PVF 数值；缺失 → 显式回退 35% + 告警）并扣 1 个。
 * itemId 仅供调用方取 PVF 数值；本函数不查表。
 */
export interface StackableAckInput {
  ok: boolean
  /** 当前槽位物品数量（≤0 视为本地无该物品 → 不改动）。 */
  count: number
  hpCur: number
  hpMax: number
  mpCur: number
  mpMax: number
  /** PVF stackable 数值（t61 数据侧）；未就绪/缺失 → 回退 35% 并告警。 */
  values?: ConsumableEffectValues | null
}

export interface StackableAckResult {
  /** 是否应用了效果（只有 ok=true 且本地有该物品）。 */
  applied: boolean
  hpCur: number
  mpCur: number
  /** 扣 1 个后的剩余数量（0 = 用尽/应移除；applied=false 时原样返回 count）。 */
  countAfter: number
  /** 恢复量（applied=false 时为 0）。 */
  healHp: number
  healMp: number
  source: 'pvf' | 'fallback' | 'none'
  warnings: string[]
}

export function resolveStackableAck(input: StackableAckInput): StackableAckResult {
  const count = Math.max(0, Number.isFinite(input.count) ? Math.floor(input.count) : 0)
  if (!input.ok || count <= 0) {
    return { applied: false, hpCur: input.hpCur, mpCur: input.mpCur, countAfter: count, healHp: 0, healMp: 0, source: 'none', warnings: [] }
  }
  const rec = resolveConsumableRecover({
    values: input.values,
    hpCur: input.hpCur,
    hpMax: input.hpMax,
    mpCur: input.mpCur,
    mpMax: input.mpMax,
  })
  return {
    applied: true,
    hpCur: rec.hpAfter,
    mpCur: rec.mpAfter,
    countAfter: count - 1,
    healHp: rec.healHp,
    healMp: rec.healMp,
    source: rec.source,
    warnings: rec.warnings,
  }
}
/** t62（E-13）：t61 PVF stackable 的限制/冷却字段子集（诊断消费用）。 */
export interface ConsumablePvfGateSource {
  coolTimeMs?: number
  coolTimeGroup?: number
  minimumLevel?: number
  stackLimit?: number
  usableJobs?: string[]
  usablePeriod?: number
}

/**
 * t62（E-13）：消费 PVF stackable 的冷却/限制字段——**只做诊断记录，不拦截使用**。
 * 依据：t61 数据侧接口注明这些字段语义未实证（coolTimeMs 沿用 .skl 口径、usablePeriod 原值语义未实证），
 * 且 A12 stackable 中不存在地图限制字段（全量 6,696 个 .stk 无 map/place/zone 标签）；「城镇/副本可用性、
 * 冷却」由服务端 1:47 权威判定（失败 ack → toast，本端不预加任何效果）。未实证语义不得用于限制玩法（t58 门禁）。
 */
export function describeStackableGates(src: ConsumablePvfGateSource | null | undefined): string[] {
  if (!src) return []
  const parts: string[] = []
  if (typeof src.coolTimeMs === 'number' && Number.isFinite(src.coolTimeMs)) parts.push(`coolTimeMs=${src.coolTimeMs}`)
  if (typeof src.coolTimeGroup === 'number' && Number.isFinite(src.coolTimeGroup)) parts.push(`coolTimeGroup=${src.coolTimeGroup}`)
  if (typeof src.minimumLevel === 'number' && Number.isFinite(src.minimumLevel)) parts.push(`minimumLevel=${src.minimumLevel}`)
  if (typeof src.stackLimit === 'number' && Number.isFinite(src.stackLimit)) parts.push(`stackLimit=${src.stackLimit}`)
  if (typeof src.usablePeriod === 'number' && Number.isFinite(src.usablePeriod)) parts.push(`usablePeriod=${src.usablePeriod}`)
  if (Array.isArray(src.usableJobs) && src.usableJobs.length > 0) parts.push(`usableJobs=[${src.usableJobs.join(',')}]`)
  if (parts.length === 0) return []
  return [
    `[t62] 消耗品 PVF 限制/冷却字段（诊断消费，不拦截；语义未实证，以服务端 1:47 权威判定为准；A12 stackable 无地图限制字段）：${parts.join(' ')}`,
  ]
}

/**
 * t68（BF-R4-04，low）：1:47 成功 ack 的写回计划（纯函数）。
 * 旧 main.ts 门控 `if (res.healHp > 0 || res.healMp > 0)` 会把「只会扣减/零恢复」的写回丢掉
 * （如仅 `mpFlat=-1100`：healMp<0 不写回 MP，但数量仍扣 1）。
 * 现：applied===true 即写回（res.hpCur/mpCur 已 clamp）；飘字仅正向且实际变化时输出。
 * 纯函数：不做 I/O，不做副作用；调用方负责写入与飘字。
 */
export interface StackableWritebackInput {
  applied: boolean
  hpCur: number
  mpCur: number
  hpMax: number
  mpMax: number
  /** resolveStackableAck().hpCur（已 clamp 的目标值） */
  resHpCur: number
  resMpCur: number
}

export interface StackableWritebackResult {
  hpCur: number
  mpCur: number
  /** 应用后是否有任何数值变化（正向或负向） */
  changed: boolean
  /** 飘字：仅当该维度实际正向变化时 > 0（下降/零变化 → 0） */
  floatHp: number
  floatMp: number
}

export function resolveStackableWriteback(input: StackableWritebackInput): StackableWritebackResult {
  const hpMax = Math.max(0, Number.isFinite(input.hpMax) ? input.hpMax : 0)
  const mpMax = Math.max(0, Number.isFinite(input.mpMax) ? input.mpMax : 0)
  const curHp = Math.max(0, Math.min(hpMax, Number.isFinite(input.hpCur) ? input.hpCur : 0))
  const curMp = Math.max(0, Math.min(mpMax, Number.isFinite(input.mpCur) ? input.mpCur : 0))
  if (!input.applied) {
    return { hpCur: curHp, mpCur: curMp, changed: false, floatHp: 0, floatMp: 0 }
  }
  const nextHp = Math.max(0, Math.min(hpMax, Number.isFinite(input.resHpCur) ? input.resHpCur : curHp))
  const nextMp = Math.max(0, Math.min(mpMax, Number.isFinite(input.resMpCur) ? input.resMpCur : curMp))
  const dHp = nextHp - curHp
  const dMp = nextMp - curMp
  return {
    hpCur: nextHp,
    mpCur: nextMp,
    changed: dHp !== 0 || dMp !== 0,
    floatHp: dHp > 0 ? dHp : 0,
    floatMp: dMp > 0 ? dMp : 0,
  }
}