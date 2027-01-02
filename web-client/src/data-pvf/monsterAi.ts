// 线 B 怪物属性/AI 纯逻辑（不依赖 DOM；可 node:test）。
// 依据：t3 §3.1/§4/§5.3/§6.1/§6.4 与 t11 §4.2；权威边界同 combat.ts：怪物行为与判定由客户端本地模拟，
// 服务端只收 1:42 击杀并按自身数据结算掉落/经验（不校验伤害/血量）。
// 数据驱动：
//  - 移动速度（t73 回滚，用户实机反馈「怪物移动速度/行为异常」）：默认走**旧 Web 显式 provisional 包络**
//    perTickPx = clamp(moveSpeed / 260, 0.85, 2.1)（旧 60Hz tick）× tickHz（profile.engine.tickHz 或 60）→ px/s；
//    `.mob [move speed]` 直接按 px/s 消费未实证（t3 §5.2 U4；t56 mob.move_speed=unverified），仅显式回退+告警+登记；
//    moveSpeed <= 0 → 0（固定/不可移动，不移动）；profile.monster.moveSpeed.toPxPerSec 仅当 verified/provisional 且带数值时
//    才走显式 `moveSpeed × value px/s` 覆盖（provisional 告警+登记；unverified 即使带值仍走 legacy 包络）；
//  - 攻击距离：回退链 .ani attackBoxes → .atk hit info（含义未确认）→ profile.monster.reachPx → 回退默认 + 告警；
//  - 节奏：attack delay / think term / destination change term / cooltime 从 .mob 读取，缺失时显式回退 + 告警；
//  - 状态机：stay/move/attack/damage/damage2/down/dead 覆盖追逐/攻击/受击/死亡。
import type { VersionProfile } from './types.ts'
import { resolveCoef, type CoefSource } from './combat.ts'

export type MonsterState = 'stay' | 'move' | 'attack' | 'damage' | 'damage2' | 'down' | 'dead'

/** 从 .mob 解析结果中提取的消费字段（调用方传 ParsedMob 或等价对象）。 */
export interface MonsterCaps {
  moveSpeed?: number
  attackDelayMs?: number
  thinkTermMs?: number
  destinationChangeTermMs?: number
  cooltimeMs?: number[]
  sight?: number
  vision?: number
  warlike?: number
  keepDistanceWithTarget?: number
  hitRecovery?: number
  weight?: number
  isRanged?: boolean
  hpMaxMultiplier?: number
  width?: number
  /** .mob [width] 第 2 值 = depth（纵深；t3 §3.1 实为碰撞尺寸；语义未逐项实证） */
  depth?: number
  /** .mob [floating height]（浮空/悬浮高度，0..180；渲染偏移用，非 hurtbox 高度） */
  floatingHeight?: number
  /** .mob [attack speed] 首值（t3 §3.1：1000=100%） */
  attackSpeed?: number
}

export interface MonsterStateSnapshot {
  state: MonsterState
  stateMs: number
  hitstunMs: number
  aiCooldownMs: number
  x: number
  y: number
  z: number
  facingLeft: boolean
  attackDidHit?: boolean
}

export interface MonsterTargetSnapshot {
  x: number
  y: number
  z: number
}

export interface MonsterReachInput {
  /** 来自 .ani attackBoxes 的帧判定框水平远端距离（px）。 */
  aniAttackReachPx?: number
  /**
   * 来自 .atk [hit info] 的数值。**t61/A-04：不再作为攻击距离候选**（t3 §10 U5 两数值含义未确认）；
   * 仍接收该输入（调用方兼容），但仅当给了值时记一条诊断告警，不改变 reachPx/source。
   */
  atkHitInfoValues?: number[]
  isRanged?: boolean
}

export interface ResolvedReach {
  reachPx: number
  // t68/BF-R4-05：移除从未返回的死联合成员 atk.hitInfo.diagnostic-only（A-04 起 .atk [hit info] 只作诊断告警，
  // 不参与 reach 判定；reach 链=ani.attackBoxes → profile.monster.reachPx → fallback 72/180）。
  source: 'ani.attackBoxes' | 'profile.monster.reachPx' | 'fallback'
  warnings: string[]
  fallbackUsed: string[]
}

/**
 * 攻击距离回退链（t61/A-04 修订）：`.ani attackBoxes`（0x0F 帧框）→ `profile.monster.reachPx.melee/ranged` → 回退默认 72/180 + 告警。
 * **移除**「`.atk [hit info]` 首正数当攻击距离」候选：该两数值语义未确认（t3 §10 U5 / t57 审计 A-04），不得直接决定
 * 发起攻击与命中。传入 `atkHitInfoValues` 时仅追加诊断告警（source 保持为实际采用的来源）。
 */
export function resolveMonsterReach(profile: VersionProfile | null, mob: MonsterCaps | null, input: MonsterReachInput = {}): ResolvedReach {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const isRanged = input.isRanged ?? mob?.isRanged ?? false
  const aniReach = input.aniAttackReachPx
  const hitNums = input.atkHitInfoValues
  // 仅诊断：`.atk [hit info]` 被提供时记录一条告警，证明它未参与 reach 计算
  if (Array.isArray(hitNums) && hitNums.length > 0) {
    warnings.push(
      `[monster.reachPx] 忽略 .atk [hit info] 数值 ${JSON.stringify(hitNums)}：两数值含义未确认（t3 §10 U5），t61/A-04 起不作为攻击距离候选（仅诊断）`,
    )
  }
  if (typeof aniReach === 'number' && Number.isFinite(aniReach) && aniReach > 0) {
    // t65/A-06：`.ani` 0x0F 帧框（max abs 水平远端）被当作「进入攻击距离」阈值是 provisional 语义（PC 如何把 3D 帧框
    // 转为发起阈值未实证，t3 §6.1）；此前 source='ani.attackBoxes' 直接 return 无 warnings/fallbackUsed。
    // 阈值 = aniReach × aniScale（aniScale 经 profile.monster.reachPx.aniScale 可配；缺省回退表 1 = 不缩放，保持既有 120/147/152）。
    const scaleRes = resolveCoef('ext:monster.reachPx.aniScale', profile?.monster?.reachPx?.aniScale, warnings, fallbackUsed)
    const scale = Number.isFinite(scaleRes.value) && scaleRes.value > 0 ? scaleRes.value : 1
    const reachPx = scale === 1 ? aniReach : Math.max(1, Math.round(aniReach * scale))
    warnings.push(
      `[monster.reachPx] .ani 0x0F 帧框 max abs 水平远端 ${aniReach} × aniScale ${scale} → reach ${reachPx}（t65/A-06 provisional：把 3D 帧框远端当「进入攻击距离」阈值未经 PC 实证；登记 ext:monster.attack.aniReachCandidate）`,
    )
    fallbackUsed.push('ext:monster.attack.aniReachCandidate')
    return {
      reachPx,
      source: 'ani.attackBoxes',
      warnings: Array.from(new Set(warnings)),
      fallbackUsed: Array.from(new Set(fallbackUsed)),
    }
  }
  const key = isRanged ? 'monster.reachPx.ranged' : 'monster.reachPx.melee'
  const coef = isRanged ? profile?.monster?.reachPx?.ranged : profile?.monster?.reachPx?.melee
  if (coef && (coef.status === 'verified' || coef.status === 'provisional') && typeof coef.value === 'number' && Number.isFinite(coef.value)) {
    if (coef.status === 'provisional') {
      warnings.push(`[${key}] 使用 profile provisional 攻击距离 ${coef.value}（来源 ${coef.source}；非 PC 实证）`)
      fallbackUsed.push(key)
    }
    return { reachPx: coef.value, source: 'profile.monster.reachPx', warnings, fallbackUsed }
  }
  const res = resolveCoef(key, coef, warnings, fallbackUsed)
  warnings.push(`[${key}] 攻击距离回退到配置默认 ${res.value}（非 PC 实证，t3 §6.1 攻击判定由 .atk/.ani 攻击框驱动）`)
  fallbackUsed.push(key)
  return { reachPx: res.value, source: 'fallback', warnings, fallbackUsed: Array.from(new Set(fallbackUsed)) }
}

/**
 * 由 .atk hitInfo 的 values 取首个正数——**t61/A-04 起仅作诊断/观测提取，不得作为攻击距离**（语义未确认）。
 * t68/BF-R4-05：**仅诊断兼容保留**（无生产调用；`dungeonEngine` 不再调用；保留导出仅因 tests/data-pvf 的
 * t48CombatData/t61P0Data 诊断测试仍引用它，不在 t68 写范围）。任何生产路径不得调用本函数、不得把结果用于 reach/命中。
 * @deprecated 仅诊断兼容；resolveMonsterReach 不消费它；禁止用于 reach/攻击距离。
 */
export function atkHitInfoReachCandidate(values: readonly number[] | undefined | null): number | undefined {
  if (!values || values.length === 0) return undefined
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v
  }
  return undefined
}

export interface MonsterProgression {
  /**
   * t73 实际生效的移动速度（px/s）。默认=旧 Web 显式 provisional 包络：
   * `clamp(moveSpeed/260, 0.85, 2.1) px/tick × tickHz`（tickHz = profile.engine.tickHz 或 60）；
   * profile.monster.moveSpeed.toPxPerSec 为 verified/provisional 且 value 为数值时 → `moveSpeed × value`（显式覆盖）；
   * moveSpeed <= 0 → 0。原始 [move speed] 值仍在 `moveSpeedRaw`（可用 mob.moveSpeed）。
   */
  moveSpeedPxPerSec: number
  /** t73：移动速度模型（诊断/测试） */
  moveSpeedMode?: 'legacy-envelope-fallback' | 'profile-toPxPerSec' | 'non-positive-zero'
  /** t73：legacy 包络下的每 tick px（= clamp(moveSpeed/260, 0.85, 2.1)）；其它模型缺省 */
  moveSpeedPerTickPx?: number
  moveSpeedSource: 'mob' | 'fallback'
  /** 每毫秒移动 px（= moveSpeedPxPerSec / 1000） */
  moveSpeedPxPerMs: number
  attackDelayMs: number
  attackDelaySource: 'mob' | 'profile' | 'fallback'
  thinkTermMs: number
  thinkTermSource: 'mob' | 'profile' | 'fallback'
  destinationChangeTermMs: number
  destinationChangeTermSource: 'mob' | 'profile' | 'fallback'
  cooltimeMs: number[]
  sightPx?: number
  visionPx?: number
  warlike?: number
  keepDistancePx?: number
  /**
   * t48 消费契约：`.mob [attack speed] / profile.monster.attackSpeed.permilleBase`（A12 permilleBase verified=1000，1000=100%）；
   * 缺 [attack speed]/非法值 → 回退 `ext:monster.attackSpeed.missingPermille`（1000）→ scale=1 并登记 provisional 告警。
   * t102（t95 §2.2/§3.5）：默认 `divide` —— 动作时长/windup ÷ scale（PVF 注释「1000=100%，调节动画整体速度」的语义依据；
   * EXE 消费点未定位 → 仍 provisional）。`legacy`（不缩放，t80/SA2-02 旧 Web 基线）仅 profile 显式 opt-in 时启用。
   */
  attackSpeedScale: number
  attackSpeedSource: 'mob' | 'fallback'
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
}

/** 解析怪物移动/节奏参数（数据驱动 + 显式回退）。 */
export function resolveMonsterProgression(profile: VersionProfile | null, mob: MonsterCaps | null): MonsterProgression {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const m = profile?.monster ?? null
  const monster = m

  // t73（用户实机反馈「怪物移动速度/行为异常」）：`.mob [move speed]`（PVF 注释 px/s）直接按 px/s 消费未实证
  // （t3 §5.2 U4：EXE 是否再缩放静态未定位；t56 证据表 mob.move_speed=unverified）。默认回退旧 Web 显式 provisional 包络：
  //   perTickPx = clamp(moveSpeed / 260, 0.85, 2.1)（旧 60Hz tick），moveSpeedPxPerSec = perTickPx × tickHz（profile.engine.tickHz 或 60）。
  // 例外：moveSpeed <= 0（固定炮台/不可移动）→ 0（不移动；旧 clamp 下限 0.85 会把它抬起 → 旧 bug 一并修）；
  //       profile.monster.moveSpeed.toPxPerSec 为 verified/provisional 且 value 为数值 → 走显式 `moveSpeed × value px/s`（provisional 告警+登记）。
  let speedRaw = mob?.moveSpeed
  let moveSpeedSource: 'mob' | 'fallback' = 'mob'
  if (typeof speedRaw !== 'number' || !Number.isFinite(speedRaw)) {
    moveSpeedSource = 'fallback'
    speedRaw = resolveCoef('ext:monster.moveSpeed.missingDefault', undefined, warnings, fallbackUsed).value
    warnings.push(`[monster.moveSpeed] .mob 缺 [move speed] → 回退 ${speedRaw}（旧 web 缺省，provisional；t73 起随后按旧 Web 包络换算，不再按 px/s 直消费）`)
  }
  // t78/R6-04 tickHz 口径：旧 Web 包络是「px/tick @ 60Hz」；这里 perTickPx × tickHz 得到 px/s 供 decide 的 stepPx=v×dt 使用。
  //  - A12：profile.engine.tickHz=60 与 main.ts 主循环固定 STEP_MS=1000/60 一致 → stepPx = perTickPx（语义无歧义）。
  //  - 若未来某 profile 的 tickHz≠60：moveSpeedPxPerSec 成为相对 60Hz 的加速系数（perTickPx×tickHz/60 倍速），
  //    而主循环仍是固定 60Hz → 两义。当前 A12 不触发；如需与主循环一致，应另行适配（把主循环 tick 与 profile.tickHz 统一），
  //    本函数不改变该行为，仅在 tickHz≠60 时追加一条说明性告警（不登记回退、不改变 provisional 判定）。
  const engTickHz = (profile as { engine?: { tickHz?: number } | null } | null)?.engine?.tickHz
  const tickHz = typeof engTickHz === 'number' && Number.isFinite(engTickHz) && engTickHz > 0 ? engTickHz : 60
  if (typeof engTickHz === 'number' && Number.isFinite(engTickHz) && engTickHz > 0 && engTickHz !== 60) {
    warnings.push(
      `[monster.moveSpeed] t78/R6-04：profile.engine.tickHz=${engTickHz} ≠ 60（A12=60，与 main.ts 固定 60Hz 主循环一致）；moveSpeedPxPerSec=perTickPx×${engTickHz} 会表现为相对 60Hz 的 ${engTickHz}/60 倍加速系数（两义，当前不触发）；如需与主循环一致应另行适配 tickHz，行为未改`,
    )
  }
  const toPxCoef = monster?.moveSpeed?.toPxPerSec
  const toPxUsable =
    !!toPxCoef &&
    (toPxCoef.status === 'verified' || toPxCoef.status === 'provisional') &&
    typeof toPxCoef.value === 'number' &&
    Number.isFinite(toPxCoef.value)
  let moveSpeedPxPerSec: number
  let moveSpeedPerTickPx: number | undefined
  let moveSpeedMode: NonNullable<MonsterProgression['moveSpeedMode']>
  if (speedRaw <= 0) {
    // t73：非正值（固定炮台/不可移动）→ 0；不再被旧下限 0.85 px/tick 抬起（旧 bug）。
    moveSpeedPxPerSec = 0
    moveSpeedPerTickPx = 0
    moveSpeedMode = 'non-positive-zero'
    warnings.push(
      `[monster.moveSpeed] t73：.mob [move speed]=${speedRaw} <= 0 → 固定/不可移动怪，速度 0（不移动）；旧 Web clamp 下限 0.85 px/tick 会把 0 抬起为会动（旧 bug，t73 修；登记 ext:monster.moveSpeed.zeroNoMove）`,
    )
    fallbackUsed.push('ext:monster.moveSpeed.zeroNoMove')
  } else if (toPxUsable) {
    // 显式 profile 覆盖路径（仅 verified/provisional 且 value 为数值）：moveSpeed × value px/s。
    const mul = toPxCoef!.value as number
    moveSpeedPxPerSec = speedRaw * mul
    moveSpeedMode = 'profile-toPxPerSec'
    if (toPxCoef!.status === 'provisional') {
      warnings.push(
        `[monster.moveSpeed.toPxPerSec] 使用 profile 的 provisional 系数 ${mul}（来源 ${toPxCoef!.source ?? '?'}；非 PC 实证）→ moveSpeed ${speedRaw} × ${mul} = ${moveSpeedPxPerSec} px/s（t73：px/s 直消费为未实证路径，provisional 覆盖）`,
      )
      fallbackUsed.push('monster.moveSpeed.toPxPerSec')
    }
  } else {
    // 默认（unverified/null/缺失/非数值）：旧 Web 显式包络（provisional）。
    const divisor = resolveCoef('ext:monster.moveSpeed.legacyPerTickDivisor', undefined, warnings, fallbackUsed).value
    const minPerTick = resolveCoef('ext:monster.moveSpeed.legacyPerTickMin', undefined, warnings, fallbackUsed).value
    const maxPerTick = resolveCoef('ext:monster.moveSpeed.legacyPerTickMax', undefined, warnings, fallbackUsed).value
    const safeDiv = divisor > 0 ? divisor : 260
    const perTickPx = Math.max(minPerTick, Math.min(maxPerTick, speedRaw / safeDiv))
    moveSpeedPxPerSec = perTickPx * tickHz
    moveSpeedPerTickPx = perTickPx
    moveSpeedMode = 'legacy-envelope-fallback'
    warnings.push(
      `[monster.moveSpeed] t73：.mob [move speed]=${speedRaw} 直接按 px/s 未实证（t3 §5.2 U4；t56 mob.move_speed=unverified；EXE 是否再缩放未定位）→ 回退旧 Web clamp(moveSpeed/260, 0.85, 2.1) px/tick（provisional；perTickPx=${perTickPx}、tickHz=${tickHz} → ${moveSpeedPxPerSec} px/s；登记 ext:monster.moveSpeed.legacyPerTickDivisor/legacyPerTickMin/legacyPerTickMax/legacyEnvelope）`,
    )
    fallbackUsed.push('ext:monster.moveSpeed.legacyEnvelope')
  }
  // t3 §3.1 .mob [attack speed] 注释 1000=100%；按 profile.monster.attackSpeed.permilleBase（verified 1000）缩放到倍率
  const attackSpeedPermilleBase = resolveCoef('monster.attackSpeed.permilleBase', monster?.attackSpeed?.permilleBase, warnings, fallbackUsed).value
  let attackSpeedRaw = mob?.attackSpeed
  let attackSpeedSource: 'mob' | 'fallback' = 'mob'
  if (typeof attackSpeedRaw !== 'number' || !Number.isFinite(attackSpeedRaw) || attackSpeedRaw <= 0) {
    attackSpeedSource = 'fallback'
    attackSpeedRaw = resolveCoef('ext:monster.attackSpeed.missingPermille', undefined, warnings, fallbackUsed).value
    warnings.push(`[monster.attackSpeed] .mob 缺/非法 [attack speed] → 回退 ${attackSpeedRaw}‰（=100%，provisional）`)
  }
  const attackSpeedScale = attackSpeedPermilleBase > 0 ? attackSpeedRaw / attackSpeedPermilleBase : 1

  // 节奏参数
  const pick = (mobVal: number | undefined, key: string): { v: number; src: 'mob' | 'profile' | 'fallback' } => {
    if (typeof mobVal === 'number' && Number.isFinite(mobVal)) return { v: mobVal, src: 'mob' }
    const coef = (monster?.rhythm as Record<string, unknown> | null | undefined)?.[key.replace('monster.rhythm.', '')] as
      | { status?: string; value?: number | null; source?: string }
      | null
      | undefined
    if (coef && (coef.status === 'verified' || coef.status === 'provisional') && typeof coef.value === 'number' && Number.isFinite(coef.value)) {
      if (coef.status === 'provisional') {
        warnings.push(`[${key}] 使用 profile provisional ${coef.value}（来源 ${coef.source ?? '?'}）`)
        fallbackUsed.push(key)
      }
      return { v: coef.value, src: 'profile' }
    }
    const r = resolveCoef(key, coef as never, warnings, fallbackUsed)
    return { v: r.value, src: 'fallback' }
  }
  const attackDelay = pick(mob?.attackDelayMs, 'monster.rhythm.attackDelayFallbackMs')
  const thinkTerm = pick(mob?.thinkTermMs, 'monster.rhythm.thinkTermFallbackMs')
  const destTerm = pick(mob?.destinationChangeTermMs, 'monster.rhythm.destinationChangeTermFallbackMs')

  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return {
    moveSpeedPxPerSec,
    moveSpeedMode,
    ...(moveSpeedPerTickPx !== undefined ? { moveSpeedPerTickPx } : {}),
    moveSpeedSource,
    moveSpeedPxPerMs: moveSpeedPxPerSec / 1000,
    attackDelayMs: attackDelay.v,
    attackDelaySource: attackDelay.src,
    thinkTermMs: thinkTerm.v,
    thinkTermSource: thinkTerm.src,
    destinationChangeTermMs: destTerm.v,
    destinationChangeTermSource: destTerm.src,
    cooltimeMs: Array.isArray(mob?.cooltimeMs) ? [...mob.cooltimeMs] : [],
    sightPx: mob?.sight,
    visionPx: mob?.vision,
    warlike: mob?.warlike,
    keepDistancePx: mob?.keepDistanceWithTarget,
    attackSpeedScale,
    attackSpeedSource,
    warnings: uniq(warnings),
    fallbackUsed: uniq(fallbackUsed),
    provisional: fallbackUsed.length > 0,
  }
}

/** t55（C）：`.mob [attack motion]` 的 `.ani` 帧时序（由引擎从已缓存 AniDef 计算；缺省 → 沿用 220/520 回退）。 */
export interface MonsterAttackAniTiming {
  /** 非哨兵帧 delay 累加 → 攻击动画总时长（ms）。 */
  totalDurationMs: number
  /** 首个含 0x0F 攻击帧框的帧起点（ms）；无帧框缺省 totalDurationMs/2。 */
  hitFrameStartMs?: number
  /** 该帧结束时刻（ms），仅诊断。 */
  hitFrameEndMs?: number
  /** 来源标记（固定 'ani'；供诊断）。 */
  source: 'ani'
}

export interface DecideMonsterActionInput {
  profile: VersionProfile | null
  mob: MonsterCaps | null
  state: MonsterStateSnapshot
  target: MonsterTargetSnapshot
  dtMs: number
  reach?: MonsterReachInput
  /** t55（C）：攻击动画 `.ani` 帧时序；提供时 baseWindupMs/baseTotalMs 由它派生（再经 attackSpeedScale 缩放）。 */
  attackAni?: MonsterAttackAniTiming | null
  /** 注入确定性随机（[0,1)）；默认 Math.random */
  rng?: () => number
  /**
   * t102：本次攻击在 `[cooltime]`/`[attack info]` 中的索引 n（引擎按 `.act [SET ACTION][ATTACK] n` 或攻击动作序号给出；缺省 0）。
   * 攻击结束时优先取 `cooltimeMs[n]` 作为下次冷却（ms，不乘 jitter、不除 scale）；缺失才回退 `[attack delay]`。
   */
  attackIndex?: number
  /** 冻结/眩晕/抓取时跳过 AI（调用方判断后传入 true 可保持原地） */
  suspended?: boolean
  /** 玩家是否可被命中（invuln 等）：缺省 true */
  targetHittable?: boolean
  /**
   * t124（CE-07 第一阶段）：按 `[cooltime]` 索引的剩余冷却 ms（引擎每 tick 递减维护；与 `cooltimeMs` 同索引）。
   * 提供且非空时：发起攻击的门控改为「所选 attack 索引的技能冷却 <= 0」（多技能独立冷却）；
   * 缺省 → 完全保持 t102 现状（整体 `aiCooldownMs <= 0`）。
   */
  skillCooldownsMs?: number[]
  /** t124：本轮禁止发起攻击（引擎判定：多动作轮转无可用动作 / Action.ai 返回 -1）；缺省 false */
  attackUnavailable?: boolean
  /** t124：Action.ai 门控（受限子集求值结果；'veto'=返回 -1 不攻击；'allow'=返回 >=0；缺省=未接/unknown→现状） */
  actionAiGate?: 'veto' | 'allow'
  /** t124：本次选中的 `[attack action]` 序号（引擎 selectMonsterAttackAction 的结果；缺省 0） */
  attackActionIndex?: number
}

export interface DecideMonsterActionOutput {
  action: 'attack' | 'move' | 'stay' | 'hit' | 'down' | 'dead' | 'frozen'
  state: MonsterState
  nextState: MonsterState
  facingLeft: boolean
  /** 建议位移（本 tick，px） */
  dx: number
  dy: number
  /** 本 tick 之后的计时状态 */
  nextStateMs: number
  nextHitstunMs: number
  nextAiCooldownMs: number
  attack: {
    /** 攻击状态中是否在此时点进行命中判定（按缩放后的 windupMs 判断） */
    hitPoint: boolean
    /** 攻击总时长（已按 attackSpeedScale 缩放；基础值见 baseTotalMs；公式 provisional） */
    totalMs: number
    /** 命中时点（已按 attackSpeedScale 缩放；基础值见 baseWindupMs） */
    windupMs: number
    /** 缩放前的基础值（回退表/ profile 回读，供诊断） */
    baseTotalMs: number
    baseWindupMs: number
    /** t55（C）：时序来源 —— 'ani' = `.mob [attack motion]` `.ani` 帧时序（total=动画总时长、windup=首个 0x0F 框帧起点）；'fallback' = 220/520 回退表。 */
    timingSource?: 'ani' | 'fallback'
    facingLeft: boolean
    velocityX: number
    velocityY: number
  } | null
  speedPxPerSec: number
  reachPx: number
  reachSource: ResolvedReach['source']
  attackDelayMs: number
  /** 攻速缩放诊断值（= .mob[attack speed] / permilleBase）；t102 起默认 `divide` 应用到时长（见 attackSpeedScalePolicy） */
  attackSpeedScale: number
  /** t102：本次决策的攻速缩放策略；'divide'=默认（PVF 语义依据：时长/windup ÷ scale；EXE 消费点待证），'legacy'=profile 显式 opt-in（不缩放，旧 Web 基线） */
  attackSpeedScalePolicy?: 'legacy' | 'divide'
  /** t102：本次决策是否实际应用了 ÷scale（= attackSpeedScalePolicy==='divide'） */
  attackSpeedScaleApplied?: boolean
  /** t102：本次攻击结束时间冷却的来源（'cooltime'=PVF `.mob [cooltime][n]`；'attackDelay'=`.mob [attack delay]`）；非攻击结束分支缺省 */
  cooldownSource?: 'cooltime' | 'attackDelay'
  /** t102：本次攻击实际使用的 [cooltime] 索引 n（[attack info]/[attack action] 同索引；缺省 0） */
  attackIndexUsed: number
  /** t124：本次攻击选中的 `[attack action]` 序号（多动作轮转；仅引擎指定时输出；缺省 0 = 现状固定 [0]） */
  attackActionIndexUsed?: number
  attackSpeedSource: MonsterProgression['attackSpeedSource']
  thinkTermMs: number
  destinationChangeTermMs: number
  /**
   * t55（C，O3）：本次决策实际消费的「发起攻击 Y 容差」（= ext:monster.attack.verticalTolerancePx，回退表 28，provisional）。
   * 引擎侧攻击盒 Y 半深必须用它（与 decide 同源），不得自行另读常量。
   */
  attackVerticalTolerancePx?: number
  /**
   * t65/B-01：move 分支实际消费的追逐 Y 轴缩放 / 追停阈值（= 同一批 resolveCoef 结果，可能来自 profile 覆盖或回退表 0.65/12/6）。
   * **仅 move 分支输出**（attack/stay/hit/frozen/dead 为 undefined，既有快照不变）；引擎意图块优先用这组值，避免直读回退表分叉。
   */
  moveYScale?: number
  moveStopDxPx?: number
  moveStopDyPx?: number
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
  randomDraws: number[]
}

export interface WalkRectLike {
  x: number
  y: number
  w: number
  h: number
}

export interface MonsterMoveClampResult {
  x: number
  y: number
  /** 该轴是否发生了钳制（截断） */
  clampedX: boolean
  clampedY: boolean
}

/**
 * t73/根因 4：怪物位移的 walkRect 边界钳制（纯函数），**修复「出生点在 walkRect 外第一步被拉回边界 → 瞬移感」**。
 * 语义（保留 t49 C-03「.map 原坐标不 clamp」）：
 *  - 当前坐标（m.x/m.y）在某轴**位于 walkRect 内/边界**（xMin <= cur <= xMax）→ 正常钳制到 [xMin, xMax]（只影响该轴）；
 *  - 当前坐标**已在界外**（出生点越界，不篡改坐标）→ **不拉回边界**：只允许向界内方向移动（超界侧=0），
 *    墙侧（目标越过另一侧边界）仍钳制；即界外怪物可朝界内走，不能越过另一侧墙。
 *  - 无 walkRect → 原样移动。
 * 轴边距（halfW/halfH）由调用方传入（dungeon 引擎：x=18、y=8）。
 *
 * **设计边界（t78/R6-05，非 bug、非卡死）**：界外怪「朝界外方向不动」是有意语义——出生越界不拉回、不瞬移；
 * 若玩家恰在怪同侧且更靠界外（例：怪 x=10、玩家 x<10），怪 dx 朝界外 → 该 tick 不动（不会继续越界、也不会被吸回边界）；
 * 一旦玩家进入界内或到怪的内侧，怪朝界内（d>0）每 tick 正常移动（例 x=10 → 每 tick +1.153846 → 第 21 tick 进入界内 34），
 * 因此不会卡死。本函数只决定坐标，不改变 facing/状态机（朝外不动时 state 仍为 move，由调用方决定表现）。
 */
export function clampMonsterMoveToWalkRect(
  cur: { x: number; y: number },
  delta: { dx: number; dy: number },
  rect: WalkRectLike | null | undefined,
  halfW = 18,
  halfH = 8,
): MonsterMoveClampResult {
  if (!rect) return { x: cur.x + delta.dx, y: cur.y + delta.dy, clampedX: false, clampedY: false }
  const xMin = rect.x + halfW
  const xMax = rect.x + rect.w - halfW
  const yMin = rect.y + halfH
  const yMax = rect.y + rect.h - halfH
  const axis = (c: number, d: number, mn: number, mx: number): { v: number; clamped: boolean } => {
    const raw = c + d
    if (c >= mn && c <= mx) {
      // 在界内/边界：正常钳制
      const v = Math.max(mn, Math.min(mx, raw))
      return { v, clamped: v !== raw }
    }
    if (c < mn) {
      // 当前在界外低侧（如出生点越界）：不拉回边界。朝界外（d<=0）不动；朝界内（d>0）可移动到另一侧边界为止。
      if (d <= 0) return { v: c, clamped: d !== 0 }
      const v = Math.min(raw, mx)
      return { v, clamped: v !== raw }
    }
    // c > mx：界外高侧
    if (d >= 0) return { v: c, clamped: d !== 0 }
    const v = Math.max(raw, mn)
    return { v, clamped: v !== raw }
  }
  const rx = axis(cur.x, delta.dx, xMin, xMax)
  const ry = axis(cur.y, delta.dy, yMin, yMax)
  return { x: rx.v, y: ry.v, clampedX: rx.clamped, clampedY: ry.clamped }
}

/**
 * t73：追逐单步位移限幅（纯函数）。INTERCEPTED-OVERSHOOT 修复：
 * 按剩余距离截断，保证不越过「停步阈值」位置，从而不会越过玩家到另一侧导致 facing 每 tick 翻转/来回抖动。
 *  - |toTarget| <= stopPx → 0（已在阈值内，不动）
 *  - 否则 sign × min(stepPx, |toTarget| - stopPx)（不小于 0；恰好落在阈值处）
 * 限幅只影响单步大小，不改变方向/facing（facing 仍按 dxToTarget 符号，由 decideMonsterAction 输出）。
 */
export function clampMonsterChaseStep(toTarget: number, stepPx: number, stopPx: number): number {
  const t = Number.isFinite(toTarget) ? toTarget : 0
  const s = Number.isFinite(stepPx) && stepPx > 0 ? stepPx : 0
  const stop = Number.isFinite(stopPx) && stopPx > 0 ? stopPx : 0
  const abs = Math.abs(t)
  if (abs <= stop || s <= 0) return 0
  const mag = Math.min(s, Math.max(0, abs - stop))
  return mag > 0 ? Math.sign(t) * mag : 0
}

/**
 * t125（t123 PC 实测）：怪物**出生朝向 = 背离玩家**（初始待机时背对玩家，不面向玩家）。
 * PC 样本（docs/verify/pc-observed-behavior-part2-2027-01-02.md §3、analysis/capture-pc-obs2/shots/）：
 *   玩家在右侧远处（x≈530 不动）、左侧哥布林（x≈70）待机 → 怪**面向左（背对玩家）**。
 * facingLeft=true → 面向左（renderMonster 以 flipX=m.facingLeft 翻转默认朝右素材）；false → 面向右。
 * 因此怪在玩家左侧（monsterX < playerX）→ true（朝左，背对）；怪在玩家右侧 → false（朝右，背对）。
 * 仅出生时刻使用：待机（stay）保持此朝向不重算（t124）；move / attack 发起时按目标重算为面向玩家。
 * 注意：旧式 `monsterX >= playerX` 恰为「面向玩家」，与 PC 待机样本相反（t125 更正；同 X 时两者同为 true，PC 未实测 → 待证）。
 */
export function resolveMonsterSpawnFacingLeft(monsterX: number, playerX: number): boolean {
  return monsterX <= playerX
}

/**
 * 怪物 AI 单步决策（纯函数）：覆盖追逐/攻击/受击/倒地/死亡状态。
 * 行动规则沿用 web 现状（仅作为回退行为，provisional）：进入攻击距离且冷却就绪 → attack；否则朝玩家移动；
 * 但在攻击距离内且冷却未好 → stay。
 * 朝向（t123 PC 实测 / t125）：**stay 保持输入朝向 `s.facingLeft`（不每 tick 按目标重算）**；
 * move 与 attack 发起时按目标重算 `facingLeft = dxToTarget < 0`；attack 进行中 / hit / down / dead / frozen 保持 `s.facingLeft`。
 * （待机远侧怪背对玩家不转向、靠近攻击时面向玩家；PC 依据 docs/verify/pc-observed-behavior-part2-2027-01-02.md §3 样本。）
 * 所有未实证阈值/系数都经 resolveCoef 读取并在本次决策中登记到 fallbackUsed/warnings（RB-05）；
 * provisional 统一为「本次决策实际消费了任一未实证值（含回退表阈值）」。
 */
export function decideMonsterAction(input: DecideMonsterActionInput): DecideMonsterActionOutput {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const need = (key: string): number => resolveCoef(key, undefined, warnings, fallbackUsed).value
  const rng = input.rng ?? Math.random
  const draws: number[] = []
  const draw = (): number => {
    const r = rng()
    draws.push(r)
    return Number.isFinite(r) ? Math.min(0.999999999, Math.max(0, r)) : 0
  }
  const dtMs = Math.max(0, Number.isFinite(input.dtMs) ? input.dtMs : 0)
  const s = input.state
  const tgt = input.target
  const prog = resolveMonsterProgression(input.profile, input.mob)
  warnings.push(...prog.warnings)
  fallbackUsed.push(...prog.fallbackUsed)

  const reachRes = resolveMonsterReach(input.profile, input.mob, {
    ...(input.reach ?? {}),
    isRanged: input.reach?.isRanged ?? input.mob?.isRanged ?? false,
  })
  warnings.push(...reachRes.warnings)
  fallbackUsed.push(...reachRes.fallbackUsed)

  // t102（t95 §2.2/§3.5/§4/§5 A1）：默认恢复 divide —— 动作时长/windup ÷ attackSpeedScale（PVF `.mob [attack speed]` 注释
  // 「1000=100%，调节该动画整体速度」的语义依据；EXE 上的消费点未定位 → 仍 provisional，不得写成 EXE 实证）。
  // goblin 400：total 520/0.4=1300ms、windup 240/0.4=600ms（旧 legacy 不缩放为 520/240，快约 2.5×）。
  // `legacy`（t80/SA2-02 旧 Web 不缩放基线）保留为显式 opt-in：`monster.attackSpeed.scalePolicy='legacy'`；
  // 此时冷却仍乘旧 jitter 0.75+rand×0.35；默认（divide）不乘 jitter（t95 §5 A2/A5：jitter 为自造，默认 1.0）。
  const scalePolicyRaw = (input.profile?.monster as { attackSpeed?: { scalePolicy?: unknown } } | null | undefined)?.attackSpeed?.scalePolicy
  const attackSpeedScalePolicy: 'legacy' | 'divide' = scalePolicyRaw === 'legacy' ? 'legacy' : 'divide'
  const attackSpeedScaleUsed = prog.attackSpeedScale > 0 && Number.isFinite(prog.attackSpeedScale) ? prog.attackSpeedScale : 1
  // t102：本次攻击的 [cooltime]/[attack info] 索引 n（`.act [SET ACTION][ATTACK] n` 或攻击动作序号由引擎给出；缺省 0）
  const attackIndexUsed = typeof input.attackIndex === 'number' && Number.isFinite(input.attackIndex) ? Math.max(0, Math.floor(input.attackIndex)) : 0
  if (attackSpeedScalePolicy === 'legacy') {
    warnings.push(
      `[monster.attackSpeed] t102：profile 显式 opt-in scalePolicy='legacy' → 旧 Web 不缩放基线（动作时长/冷却不 ÷ attackSpeedScale=${attackSpeedScaleUsed}；windup/total=基础值 220/520 或 .ani 帧时序；冷却=attackDelay×jitter 0.75+rand×0.35；provisional）`,
    )
    fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')
  } else {
    warnings.push(
      `[monster.attackSpeed] t102：默认 divide → 动作时长/windup ÷ attackSpeedScale（=${attackSpeedScaleUsed}；PVF 注释 1000=100% 调动画整体速度的语义依据；EXE 消费点未定位 provisional）；冷却默认不乘 jitter（1.0）`,
    )
    fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')
  }
  const scaleMs = (base: number): number =>
    attackSpeedScalePolicy === 'divide' ? Math.max(1, Math.round(base / attackSpeedScaleUsed)) : Math.max(1, Math.round(base))
  // t55（C）：攻击时序数据化。有 `.mob [attack motion]` 的 `.ani` 帧时序（attackAni）时：
  //   baseTotalMs = 动画总时长（非哨兵帧 delay 累加）；baseWindupMs = 首个 0x0F 帧框帧起点（无帧框 → total/2）；
  // 二者再经既有 scaleMs（÷attackSpeedScale）缩放。无 attackAni → 保持 t48 回退 220/520（provisional 告警不变）。
  const aniTiming = input.attackAni && Number.isFinite(input.attackAni.totalDurationMs) && input.attackAni.totalDurationMs > 0 ? input.attackAni : null
  const timingSource: 'ani' | 'fallback' = aniTiming ? 'ani' : 'fallback'
  const baseTotalMs = (): number => {
    if (aniTiming) return Math.max(1, Math.round(aniTiming.totalDurationMs))
    return need('ext:monster.attack.totalMs')
  }
  const baseWindupMs = (): number => {
    if (aniTiming) {
      const total = Math.max(1, Math.round(aniTiming.totalDurationMs))
      const hs = aniTiming.hitFrameStartMs
      if (typeof hs === 'number' && Number.isFinite(hs) && hs >= 0) {
        // t65/A-05：命中时点 = 首个 0x0F 框帧起点 是 t55 的 provisional 解释（激活/去重语义未定位，t1 §8.2；t3 §4.2 仅证 0x0F 是判定帧）。
        warnings.push(
          `[monster.attack.timing] 命中时点取 .mob [attack motion] .ani 首个 0x0F 帧框帧起点 ${Math.round(hs)}ms（t65/A-05 provisional：PC 激活/去重语义未定位；登记 ext:monster.attack.aniHitFrameStartMs）`,
        )
        fallbackUsed.push('ext:monster.attack.aniHitFrameStartMs')
        return Math.min(total, Math.max(0, Math.round(hs)))
      }
      warnings.push(
        `[monster.attack.timing] .ani 时序无 0x0F 帧框 → 命中时点回退 total/2 ${Math.max(1, Math.round(total / 2))}ms（t65/A-05 provisional 回退；登记 ext:monster.attack.aniHitFallbackHalfTotal）`,
      )
      fallbackUsed.push('ext:monster.attack.aniHitFallbackHalfTotal')
      return Math.max(1, Math.round(total / 2))
    }
    // 无 attackAni → 回退表 220ms（need() 已告警 + 登记 ext:monster.attack.windupMs；provisional）
    return need('ext:monster.attack.windupMs')
  }
  // t55（C，O3）：发起攻击 Y 容差在本次决策内只解析一次，并原样输出给引擎（攻击盒 Y 半深同源，不再各读常量）。
  const attackVerticalTolerancePx = need('ext:monster.attack.verticalTolerancePx')

  const out = (
    partial: Omit<
      DecideMonsterActionOutput,
      'speedPxPerSec' | 'reachPx' | 'reachSource' | 'attackDelayMs' | 'attackSpeedScale' | 'attackSpeedScalePolicy' | 'attackSpeedScaleApplied' | 'attackSpeedSource' | 'thinkTermMs' | 'destinationChangeTermMs' | 'attackIndexUsed' | 'warnings' | 'fallbackUsed' | 'provisional' | 'randomDraws'
    >,
  ): DecideMonsterActionOutput => {
    const fb = Array.from(new Set(fallbackUsed))
    return {
      speedPxPerSec: prog.moveSpeedPxPerSec,
      reachPx: reachRes.reachPx,
      reachSource: reachRes.source,
      attackDelayMs: prog.attackDelayMs,
      attackSpeedScale: attackSpeedScaleUsed,
      attackSpeedScalePolicy,
      attackSpeedScaleApplied: attackSpeedScalePolicy === 'divide',
      attackSpeedSource: prog.attackSpeedSource,
      thinkTermMs: prog.thinkTermMs,
      destinationChangeTermMs: prog.destinationChangeTermMs,
      attackIndexUsed,
      attackVerticalTolerancePx,
      warnings: Array.from(new Set(warnings)),
      fallbackUsed: fb,
      provisional: fb.length > 0,
      randomDraws: draws,
      ...partial,
    }
  }

  // 死亡：不行动
  if (s.state === 'dead') {
    return out({ action: 'dead', state: 'dead', nextState: 'dead', facingLeft: s.facingLeft, dx: 0, dy: 0, nextStateMs: s.stateMs + dtMs, nextHitstunMs: s.hitstunMs, nextAiCooldownMs: s.aiCooldownMs, attack: null })
  }
  // 冻结/眩晕/抓取：保持原状态（调用方负责递减计时）
  if (input.suspended) {
    return out({ action: 'frozen', state: s.state, nextState: s.state, facingLeft: s.facingLeft, dx: 0, dy: 0, nextStateMs: s.stateMs + dtMs, nextHitstunMs: s.hitstunMs, nextAiCooldownMs: s.aiCooldownMs, attack: null })
  }

  // 受击/倒地：硬直到时间且贴地才回 stay（沿用 web 现状语义：z 由调用方负责）
  if (s.state === 'damage' || s.state === 'damage2' || s.state === 'down') {
    const downMs = need('ext:monster.hitRecovery.downMs')
    const hitstunFallbackMs = need('ext:monster.hitRecovery.hitstunFallbackMs')
    const minWait = s.state === 'down' ? downMs : s.hitstunMs || hitstunFallbackMs
    const elapsed = s.stateMs + dtMs
    if (elapsed >= minWait && s.z === 0) {
      return out({ action: 'hit', state: s.state, nextState: 'stay', facingLeft: s.facingLeft, dx: 0, dy: 0, nextStateMs: 0, nextHitstunMs: s.hitstunMs, nextAiCooldownMs: s.aiCooldownMs, attack: null })
    }
    return out({ action: 'hit', state: s.state, nextState: s.state, facingLeft: s.facingLeft, dx: 0, dy: 0, nextStateMs: elapsed, nextHitstunMs: s.hitstunMs, nextAiCooldownMs: s.aiCooldownMs, attack: null })
  }

  // 攻击中：到命中点时点做一次判定；到总时长后回到 stay 并设置攻击冷却
  // （t102（t95 §5 A2）：优先 `[cooltime][attackIndex]`（ms，不乘 jitter、不除 scale）；无 cooltime 的旧式怪回退 `[attack delay]`：
  //  默认 divide → attackDelay ÷ scale、不乘 jitter（jitter 为旧 Web 自造，t95 §4/§5 默认 1.0）；仅显式 opt-in legacy → attackDelay × 旧 jitter）
  if (s.state === 'attack') {
    const baseWindup = baseWindupMs()
    const baseTotal = baseTotalMs()
    const windupMs = scaleMs(baseWindup)
    const totalMs = Math.max(windupMs, scaleMs(baseTotal))
    const elapsed = s.stateMs + dtMs
    // t65/A-05：命中判定只依赖「尚未命中 && 跨过 windup」——保证恰好触发一次（调用方用 attackDidHit 去重），
    // 不再要求 stateMs < windupMs（t59 R3-01：冻结/眩晕/大步长跨过 windup 时 stateMs<windup 可能永不成立 → 漏判）。
    const hitPoint = !s.attackDidHit && elapsed >= windupMs
    let nextState: MonsterState = 'attack'
    let nextStateMs = elapsed
    let nextAiCooldownMs = s.aiCooldownMs
    let cooldownSource: 'cooltime' | 'attackDelay' | undefined
    if (elapsed >= totalMs) {
      nextState = 'stay'
      nextStateMs = 0
      const ct = prog.cooltimeMs[attackIndexUsed]
      if (typeof ct === 'number' && Number.isFinite(ct) && ct >= 0) {
        // PVF `.mob [cooltime]` 每招专属冷却（ms）：原值直接消费，不乘 jitter、不除 scale（t95 §3.1/§5 A2）
        nextAiCooldownMs = ct
        cooldownSource = 'cooltime'
      } else if (attackSpeedScalePolicy === 'legacy') {
        const jMin = need('ext:monster.attack.delayJitterMin')
        const jRange = need('ext:monster.attack.delayJitterRange')
        nextAiCooldownMs = prog.attackDelayMs * (jMin + draw() * jRange)
        cooldownSource = 'attackDelay'
      } else {
        nextAiCooldownMs = prog.attackDelayMs / attackSpeedScaleUsed
        cooldownSource = 'attackDelay'
      }
    }
    return out({
      action: 'attack',
      state: 'attack',
      nextState,
      facingLeft: s.facingLeft,
      dx: 0,
      dy: 0,
      nextStateMs,
      nextHitstunMs: s.hitstunMs,
      nextAiCooldownMs,
      ...(cooldownSource ? { cooldownSource } : {}),
      attack: { hitPoint, totalMs, windupMs, baseTotalMs: baseTotal, baseWindupMs: baseWindup, timingSource, facingLeft: s.facingLeft, velocityX: 0, velocityY: 0 },
    })
  }

  // stay / move：根据距离与冷却决定
  const dxToTarget = tgt.x - s.x
  const dyToTarget = tgt.y - s.y
  const facingLeft = dxToTarget < 0
  const absDx = Math.abs(dxToTarget)
  const absDy = Math.abs(dyToTarget)
  const nextAiCooldownMs = Math.max(0, s.aiCooldownMs - dtMs)

  // t124（CE-07 第一阶段）：多技能独立冷却门控（仅当调用方提供 skillCooldownsMs 时启用；缺省保持 t102 单一 aiCooldownMs）：
  //   - 所选 attack 索引的 [cooltime] 冷却剩余 <= 0 才可发起（每 skill 独立计时；由引擎每 tick 递减）；
  //   - attackUnavailable（轮转无可用动作）或 actionAiGate==='veto'（Action.ai 返回 -1）时不攻击（回退 stay/move）。
  const skillCoolGated = Array.isArray(input.skillCooldownsMs) && input.skillCooldownsMs.length > 0
  const skillRem = skillCoolGated ? input.skillCooldownsMs![attackIndexUsed] : undefined
  // 该索引有独立冷却数值才用独立冷却；缺失/越界 → 回退 t102 的整体 aiCooldownMs（无数组/无法判定回退）
  const attackReady = typeof skillRem === 'number' && Number.isFinite(skillRem) ? skillRem <= 0 : nextAiCooldownMs <= 0
  const attackBlocked = input.attackUnavailable === true || input.actionAiGate === 'veto'
  if (absDx <= reachRes.reachPx && absDy <= attackVerticalTolerancePx && attackReady && !attackBlocked) {
    const baseWindup = baseWindupMs()
    const baseTotal = baseTotalMs()
    const windupMs = scaleMs(baseWindup)
    const totalMs = Math.max(windupMs, scaleMs(baseTotal))
    return out({
      action: 'attack',
      state: s.state,
      nextState: 'attack',
      facingLeft,
      dx: 0,
      dy: 0,
      nextStateMs: 0,
      nextHitstunMs: s.hitstunMs,
      nextAiCooldownMs: 0,
      attackActionIndexUsed: typeof input.attackActionIndex === 'number' && Number.isFinite(input.attackActionIndex) ? Math.max(0, Math.floor(input.attackActionIndex)) : undefined,
      attack: { hitPoint: false, totalMs, windupMs, baseTotalMs: baseTotal, baseWindupMs: baseWindup, timingSource, facingLeft, velocityX: 0, velocityY: 0 },
    })
  }
  if (absDx > reachRes.reachPx * need('ext:monster.attack.chaseFactor') || absDy > need('ext:monster.attack.chaseDyLimitPx')) {
    // 追逐：stepPx = 生效速度(px/s) × dt（t73 默认速度=旧 Web 显式包络：clamp(moveSpeed/260,0.85,2.1)px/tick×tickHz）
    const stepPx = prog.moveSpeedPxPerSec * (dtMs / 1000)
    // t65/B-01：追/停阈值与 Y 轴缩放经 resolveCoef 读取（profile 可覆盖：monster.attack.moveStopDxPx/moveStopDyPx、monster.moveSpeed.yScale；
    // 缺省走 PROVISIONAL_FALLBACKS 12/6/0.65 + 告警 + fallbackUsed），并作为可选输出字段给引擎意图块同源消费（不再直读回退表）。
    const moveStopDxPx = resolveCoef('ext:monster.attack.moveStopDxPx', input.profile?.monster?.attack?.moveStopDxPx, warnings, fallbackUsed).value
    const moveStopDyPx = resolveCoef('ext:monster.attack.moveStopDyPx', input.profile?.monster?.attack?.moveStopDyPx, warnings, fallbackUsed).value
    const yScale = resolveCoef('ext:monster.moveSpeed.yScale', input.profile?.monster?.moveSpeed?.yScale, warnings, fallbackUsed).value
    // t73：按剩余距离截断（不越过停步阈值；防止 stepPx > |dx|-stop 时越过玩家到另一侧、facing 每 tick 翻转/来回抖动）。
    // 旧式 `sign × stepPx` 在高速怪（或大 dt）会 overshoot；改为 sign × min(stepPx, |d|-stop)。
    const dx = clampMonsterChaseStep(dxToTarget, stepPx, moveStopDxPx)
    const dy = clampMonsterChaseStep(dyToTarget, stepPx * yScale, moveStopDyPx)
    return out({
      action: 'move',
      state: s.state,
      nextState: 'move',
      facingLeft,
      dx,
      dy,
      nextStateMs: 0,
      nextHitstunMs: s.hitstunMs,
      nextAiCooldownMs,
      attack: null,
      moveYScale: yScale,
      moveStopDxPx,
      moveStopDyPx,
    })
  }
  return out({
    action: 'stay',
    state: s.state,
    nextState: 'stay',
    // t123 PC 实测（docs/verify/pc-observed-behavior-part2-2027-01-02.md）：待机（stay）时不转向玩家——保持输入朝向；
    // move 与攻击发起时按目标重算（上方 move/attack 分支用 dxToTarget<0）。t124 起生效。
    facingLeft: s.facingLeft,
    dx: 0,
    dy: 0,
    nextStateMs: 0,
    nextHitstunMs: s.hitstunMs,
    nextAiCooldownMs,
    attack: null,
  })
}

/** t124：多攻击动作轮转选择（纯函数，引擎在发起攻击前调用；provisional 语义见下方说明）。 */
export interface MonsterAttackSelectionInput {
  /** `[attack action]` 数量（attackActionPaths.length） */
  attackActionCount: number
  /** 与 `[attack action]` 同序的 `.act [SET ACTION][ATTACK] n`（t101 `attackActionAttackIndex`）；undefined 时用动作序号（同索引对齐，provisional） */
  attackActionAttackIndex?: Array<number | undefined>
  /** `.mob [cooltime]` 原值数组；空/缺省 → 不启用轮转 */
  cooltimeMs?: number[]
  /** 各 `[cooltime]` 索引剩余冷却 ms（引擎每 tick 递减）；缺省/空 → 不启用轮转 */
  skillCooldownsMs?: number[]
  /** t124：上一次选中的 `[attack action]` 序号（下一轮从其后开始轮转；缺省/-1 = 从 0 起） */
  lastActionIndex?: number
}

export interface MonsterAttackSelectionResult {
  /** true = 多动作轮转启用（调用方应以 attackIndex/actionIndex 覆盖现状固定 [0]） */
  enabled: boolean
  /** 选中的 `[attack action]` 序号 */
  actionIndex: number
  /** 对应的 `[cooltime]` 索引（= 本次攻击的 attackIndexUsed） */
  attackIndex: number
  /** false = 所有候选动作的技能都在冷却中（不发起攻击） */
  available: boolean
}

/**
 * t124（CE-07 第一阶段；provisional）：当 `[attack action]` 有多个且 `[cooltime]` 为数组时，
 * 从「上一次动作序号 + 1」起循环选第一个技能冷却已结束的动作（而不是固定 `[0]`；实现简单轮转）。
 * - 每个动作的冷却索引 = `attackActionAttackIndex[i] ?? i`（`[attack action]`/`[attack info]`/`[cooltime]` 同索引对齐，t95；
 *   `.act [SET ACTION][ATTACK] n` 覆盖语义沿用 t102 [待证]；缺失时用动作序号是 provisional 推断）。
 * - 索引越界 `[cooltime]` 或冷却数值缺失/非有限的动作跳过（无法判定冷却 → 不选）；
 *   全部动作都越界/缺数值 → `enabled:false` 回退现状（不会因无法判定而永久禁攻）。
 * - 无数组/动作数 <= 1 → `enabled:false`（调用方回退现状：固定 `SET ACTION n ?? 0`）。
 * - 该策略是「按冷却轮转」的近似，不是 PC 的 Action.ai 选招（PC 由 Action.ai 条件树决定；本阶段仅对纯 cooltime 的 Action.ai 可求值）。
 */
export function selectMonsterAttackAction(input: MonsterAttackSelectionInput): MonsterAttackSelectionResult {
  const count = Number.isFinite(input.attackActionCount) ? Math.max(0, Math.floor(input.attackActionCount)) : 0
  const cool = Array.isArray(input.cooltimeMs) ? input.cooltimeMs : []
  const cds = Array.isArray(input.skillCooldownsMs) ? input.skillCooldownsMs : []
  if (count <= 1 || cool.length === 0 || cds.length === 0) {
    return { enabled: false, actionIndex: 0, attackIndex: 0, available: true }
  }
  const last = typeof input.lastActionIndex === 'number' && Number.isFinite(input.lastActionIndex) ? Math.floor(input.lastActionIndex) : -1
  const start = ((last + 1) % count + count) % count
  let firstValid: { actionIndex: number; attackIndex: number } | null = null
  for (let step = 0; step < count; step++) {
    const i = (start + step) % count
    const raw = Array.isArray(input.attackActionAttackIndex) ? input.attackActionAttackIndex[i] : undefined
    const attackIndex = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : i
    if (attackIndex >= cool.length) continue
    const rem = cds[attackIndex]
    // 该技能的独立冷却数值缺失/非有限 → 无法判定 → 跳过（不得当作「冷却已好」立即攻击）
    if (typeof rem !== 'number' || !Number.isFinite(rem)) continue
    if (!firstValid) firstValid = { actionIndex: i, attackIndex }
    if (rem <= 0) return { enabled: true, actionIndex: i, attackIndex, available: true }
  }
  // 没有任何动作的冷却索引落在 [cooltime] 范围内 → 无法判定，回退现状（enabled:false，固定 [0]），不得永久禁攻
  if (!firstValid) {
    return { enabled: false, actionIndex: 0, attackIndex: 0, available: true }
  }
  return {
    enabled: true,
    actionIndex: firstValid.actionIndex,
    attackIndex: firstValid.attackIndex,
    available: false,
  }
}

/** 怪物受击硬直（web 现状 clamp(520 - hitRecovery*0.22, 220, 560) 作为显式回退；t3 U6 未证实沿用玩家公式）。 */
export function resolveMonsterHitstunMs(
  profile: VersionProfile | null,
  hitRecovery: number | undefined,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number {
  const coefs = profile?.monster?.hitRecovery ?? null
  const offset = resolveCoef('monster.hitRecovery.formulaOffsetMs', coefs?.formulaOffsetMs, warnings, fallbackUsed).value
  const scale = resolveCoef('monster.hitRecovery.formulaScale', coefs?.formulaScale, warnings, fallbackUsed).value
  const min = resolveCoef('ext:monster.hitRecovery.minMs', undefined, warnings, fallbackUsed).value
  const max = resolveCoef('ext:monster.hitRecovery.maxMs', undefined, warnings, fallbackUsed).value
  const rec = typeof hitRecovery === 'number' && Number.isFinite(hitRecovery)
    ? hitRecovery
    : resolveCoef('ext:monster.hitRecovery.defaultHitRecovery', undefined, warnings, fallbackUsed).value
  const v = Math.max(min, Math.min(max, Math.round(offset - rec * scale)))
  return v
}

export interface MonsterDamageResult {
  maxHp: number
  role: 'normal' | 'champion' | 'superChampion' | 'boss'
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
}

export interface MonsterHpOptions {
  /**
   * t61/A-03：`.mob [ability category][HP MAX]` 绝对值（A12 实测 goblin 70 / foreman 800）语义未实证（t57 审计）。
   *  - 'ignore'（默认）：不作为 ×100 百分比缩放（mobHpScale=1），仅诊断告警并登记；
   *  - 'percent-of-base'：显式启用旧 provisional 占位语义 `hpMaxMultiplier / ext:monster.damage.hpMaxMultiplierBase(100)`（调用方须知情）。
   */
  hpMaxPolicy?: 'ignore' | 'percent-of-base'
}

/** 怪物最大 HP（provisional 回退公式；role 3=Boss（t3 §6.4 实证 role 0..3），不再用 role>=4）。 */
export function computeMonsterMaxHp(
  profile: VersionProfile | null,
  level: number,
  difficulty: number,
  role: number,
  playerLevel?: number,
  mob?: MonsterCaps | null,
  options: MonsterHpOptions = {},
): MonsterDamageResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const d = profile?.monster?.damage ?? null
  const hpBase = resolveCoef('monster.damage.hpBase', d?.hpBase, warnings, fallbackUsed).value
  const hpPerLevel = resolveCoef('monster.damage.hpPerLevel', d?.hpPerLevel, warnings, fallbackUsed).value
  const hpPerLevelSq = resolveCoef('monster.damage.hpPerLevelSquared', d?.hpPerLevelSquared, warnings, fallbackUsed).value
  const diffMulK = resolveCoef('monster.damage.difficultyMul', d?.difficultyMul, warnings, fallbackUsed).value
  const bossMul = resolveCoef('monster.damage.bossMul', d?.bossMul, warnings, fallbackUsed).value
  const champMul = resolveCoef('monster.damage.championMul', d?.championMul, warnings, fallbackUsed).value
  const lv = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1))
  const diffMax = resolveCoef('ext:monster.damage.difficultyMax', undefined, warnings, fallbackUsed).value
  const diff = Math.max(0, Math.min(diffMax, Math.floor(Number.isFinite(difficulty) ? difficulty : 0)))
  let roleKind: MonsterDamageResult['role'] = 'normal'
  if (role === 3) roleKind = 'boss'
  else if (role === 2) roleKind = 'superChampion'
  else if (role === 1) roleKind = 'champion'
  const roleMul = roleKind === 'boss' ? bossMul : roleKind === 'champion' || roleKind === 'superChampion' ? champMul : 1
  const diffMul = 1 + diff * diffMulK
  // .mob [ability category] `[HP MAX]` `*` N（A12 实测 goblin 70 / foreman 800）：
  // t61/A-03 修复：绝对值语义未实证（t57 审计），**不得默认当 ×100 百分比缩放**。
  //  - 默认 'ignore'：mobHpScale=1（不参与 HP），仅诊断告警 + 登记；
  //  - 仅显式 options.hpMaxPolicy='percent-of-base' 才启用旧 provisional 占位语义（hp/100）。
  let mobHpScale = 1
  const mobHpRaw = mob?.hpMaxMultiplier
  if (typeof mobHpRaw === 'number' && Number.isFinite(mobHpRaw) && mobHpRaw > 0) {
    const hpMaxPolicy = options.hpMaxPolicy ?? 'ignore'
    if (hpMaxPolicy === 'percent-of-base') {
      const base = resolveCoef('ext:monster.damage.hpMaxMultiplierBase', undefined, warnings, fallbackUsed).value
      mobHpScale = mobHpRaw / (base > 0 ? base : 100)
      warnings.push(
        `[monster.damage.hpMaxMultiplier] 显式启用 provisional 占位语义：HP MAX 绝对值 ${mobHpRaw} 按 /${base > 0 ? base : 100} 缩放（t61/A-03：该语义未实证，默认不缩放）`,
      )
      fallbackUsed.push('ext:monster.damage.hpMaxMultiplierScale')
    } else {
      warnings.push(
        `[monster.damage.hpMaxMultiplier] .mob [ability category][HP MAX] 绝对值 ${mobHpRaw} 不参与 HP 缩放（t61/A-03：当 ×N/100 百分比缩放未实证 → 默认忽略，provisional；HP 仅数据公式）`,
      )
      fallbackUsed.push('ext:monster.damage.hpMaxMultiplierIgnored')
    }
  }
  const baseHp = Math.round((hpBase + lv * lv * hpPerLevelSq + lv * hpPerLevel) * diffMul * roleMul)
  let scale = 1
  if (typeof playerLevel === 'number' && Number.isFinite(playerLevel)) {
    const threshold = resolveCoef('ext:monster.damage.levelScaleThreshold', undefined, warnings, fallbackUsed).value
    if (playerLevel > lv + threshold) scale = resolveCoef('ext:monster.damage.levelScale', undefined, warnings, fallbackUsed).value
  }
  const minHp = resolveCoef('ext:monster.damage.hpMin', undefined, warnings, fallbackUsed).value
  const maxHp = Math.max(minHp, Math.round(baseHp * scale * mobHpScale))
  warnings.push('[monster.damage.hpBase..] HP 公式为 web 现状回退（provisional；PC 血量由服务端 0:29 与 .mob [ability category] 驱动，客户端公式未定位）')
  fallbackUsed.push('monster.damage.hpBase')
  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return { maxHp, role: roleKind, warnings: uniq(warnings), fallbackUsed: uniq(fallbackUsed), provisional: true }
}

export interface MonsterAttackDamageResult {
  damage: number
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
}

/** 怪物单次攻击对玩家伤害（provisional 回退：max(6, round((12 + lv*4.5) * (1 + diff*0.25)))）。 */
export function computeMonsterAttackDamage(
  profile: VersionProfile | null,
  level: number,
  difficulty: number,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): MonsterAttackDamageResult {
  const localW: string[] = [...warnings]
  const localF: string[] = [...fallbackUsed]
  const d = profile?.monster?.damage ?? null
  const attackBase = resolveCoef('monster.damage.attackBase', d?.attackBase, localW, localF).value
  const attackPerLevel = resolveCoef('monster.damage.attackPerLevel', d?.attackPerLevel, localW, localF).value
  const diffMulK = resolveCoef('ext:monster.damage.attackDifficultyMul', undefined, localW, localF).value
  const minAttack = resolveCoef('ext:monster.damage.minAttack', undefined, localW, localF).value
  const lv = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1))
  const diffMax = resolveCoef('ext:monster.damage.difficultyMax', undefined, localW, localF).value
  const diff = Math.max(0, Math.min(diffMax, Math.floor(Number.isFinite(difficulty) ? difficulty : 0)))
  const raw = Math.max(minAttack, Math.round((attackBase + lv * attackPerLevel) * (1 + diff * diffMulK)))
  localW.push('[monster.damage.attackBase..] 怪物伤害公式为 web 现状回退（provisional；PC 由 .atk/.skl 数据驱动，公式未定位）')
  localF.push('monster.damage.attackBase')
  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return { damage: raw, warnings: uniq(localW), fallbackUsed: uniq(localF), provisional: true }
}

/**
 * 速度缩放诊断：当前 profile 的 toPxPerSec 是否未实证。
 * t78/R6-03：**无生产消费者（仅诊断兼容保留，未删除以免破坏外部引用）**；t73 起速度默认走 legacy 包络，
 * 本函数返回的 `'fallback'` 只代表「toPxPerSec 不是 verified/provisional 数值 → 将走 legacy 包络」，不代表速度回退值。
 * 新代码不要调用；如需判断实际速度模型请读 `resolveMonsterProgression(...).moveSpeedMode`。
 * @deprecated 仅诊断兼容、无生产调用（t73 后语义已过时；改读 moveSpeedMode）
 */
export function describeMonsterSpeedSource(profile: VersionProfile | null): { status: CoefSource; key: string } {
  const coef = profile?.monster?.moveSpeed?.toPxPerSec
  if (coef && coef.status === 'verified' && typeof coef.value === 'number') return { status: 'verified', key: 'monster.moveSpeed.toPxPerSec' }
  if (coef && coef.status === 'provisional' && typeof coef.value === 'number') return { status: 'provisional', key: 'monster.moveSpeed.toPxPerSec' }
  return { status: 'fallback', key: 'monster.moveSpeed.toPxPerSec' }
}

// ============================================================================
// t48 战斗体验数据侧：hurtbox（受击盒）尺寸解析（.mob/.chr 尺寸 + .ani 0x0E 候选 + 显式回退）
// 说明：
//  - 受击盒是 3D AABB：X 半宽 halfW、Y 半深 halfH（屏幕纵向/纵深）、Z 高度 height（与 physicsProfile.makeHurtBox 同形）。
//  - .mob [width] 为「宽 深」两值（t5：如 `40 10`、`20 5`）；.chr [width] 同为两值（gunner 40 10 / atfighter 40 10，实测）。
//  - halfW 沿用 web 现状下限 max(22, round(width/2))（mobHurtHalfWidth），来源为数据时不算回退。
//  - halfH 数据来源 = round(depth/2)（**provisional：depth 是否就是受击纵深未实证**，缺失回退 16）；
//  - height：down 状态用 ext:mob.hurt.heightDown（28），其余用 ext:mob.hurt.heightDefault（76）/ player 92，
//    若传入 .ani 0x0E damageBoxes 候选（`damageBoxHurtDimsFromAni`）且启用，则优先用其 halfW/height（provisional）。
//  - [floating height] 是浮空/悬浮渲染高度（0..180），**不参与 hurtbox 尺寸**，仅回传供渲染。
//  - 所有回退/未实证项写入 fallbackUsed/warnings，provisional = 命中任一回退或未实证采用。
// ============================================================================

export interface HurtDimsInput {
  /** .mob/.chr [width] 第 1 值（碰撞宽） */
  width?: number
  /** .mob/.chr [width] 第 2 值（深度；语义未实证，halfH 候选） */
  depth?: number
  /** .mob [floating height]（渲染偏移用，不参与受击盒） */
  floatingHeight?: number
}

export interface AniDamageBoxDims {
  halfW: number
  halfH?: number
  height: number
}

export interface ResolvedHurtDims {
  halfW: number
  halfH: number
  height: number
  halfWSource: 'ani.damageBoxes' | 'mob.width' | 'chr.width' | 'fallback'
  halfHSource: 'ani.damageBoxes' | 'mob.depth' | 'chr.depth' | 'fallback'
  heightSource: 'ani.damageBoxes' | 'fallback'
  /** .mob [floating height] 原样回传（渲染偏移；不参与受击盒） */
  floatingHeight?: number
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
}

export interface ResolveHurtDimsOptions {
  /** 怪物是否倒地状态（影响 height：down 用 28） */
  down?: boolean
  /** 来自 .ani 0x0E 帧的受击框候选（damageBoxHurtDimsFromAni 的结果）；提供则 halfW/height 优先（provisional） */
  aniDamageBoxes?: AniDamageBoxDims
  /** 是否采用 .mob/.chr depth 作为 halfH 来源（默认 true；provisional 告警） */
  useDepth?: boolean
}

function resolveHurtDims(
  profile: VersionProfile | null,
  input: HurtDimsInput | null | undefined,
  kind: 'mob' | 'chr',
  opts: ResolveHurtDimsOptions = {},
): ResolvedHurtDims {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const widthKey = kind === 'mob' ? 'ext:mob.hurt.halfWidthDefault' : 'ext:player.hurt.halfWidthDefault'
  const halfWidthMinKey = kind === 'mob' ? 'ext:mob.hurt.minHalfWidth' : 'ext:player.hurt.halfWidthDefault'
  const depthKey = kind === 'mob' ? 'ext:mob.hurt.halfDepthDefault' : 'ext:player.hurt.halfDepthDefault'
  const heightKey = kind === 'mob' ? (opts.down ? 'ext:mob.hurt.heightDown' : 'ext:mob.hurt.heightDefault') : 'ext:player.hurt.heightDefault'
  const label = kind === 'mob' ? '.mob' : '.chr'
  const minHalfW = kind === 'mob' ? resolveCoef(halfWidthMinKey, undefined, warnings, fallbackUsed).value : 1
  const ani = opts.aniDamageBoxes
  let provisional = false
  if (ani) {
    warnings.push(`[${kind}.hurt] 采用 .ani 0x0E 帧受击框（provisional：帧框→受击盒尺寸语义未逐项实证；t48）`)
    fallbackUsed.push('ext:mob.hurt.aniDamageBoxes')
    provisional = true
  }

  // halfW（X 半宽）：.ani 0x0E → .mob/.chr width → 回退
  let halfW: number
  let halfWSource: ResolvedHurtDims['halfWSource']
  if (ani && ani.halfW > 0) {
    halfW = ani.halfW
    halfWSource = 'ani.damageBoxes'
  } else if (typeof input?.width === 'number' && Number.isFinite(input.width) && input.width > 0) {
    halfW = Math.max(minHalfW, Math.round(input.width / 2))
    halfWSource = kind === 'mob' ? 'mob.width' : 'chr.width'
  } else {
    halfW = resolveCoef(widthKey, undefined, warnings, fallbackUsed).value
    halfWSource = 'fallback'
    warnings.push(`[${kind}.hurt] ${label} [width] 缺失/非法 → halfW 回退 ${halfW}（web 现状，provisional）`)
  }

  // halfH（Y 半深）：.ani 0x0E halfH → .mob/.chr depth → 回退
  let halfH: number
  let halfHSource: ResolvedHurtDims['halfHSource']
  if (ani && typeof ani.halfH === 'number' && ani.halfH > 0) {
    halfH = Math.max(1, Math.round(ani.halfH))
    halfHSource = 'ani.damageBoxes'
  } else if (opts.useDepth !== false && typeof input?.depth === 'number' && Number.isFinite(input.depth) && input.depth > 0) {
    halfH = Math.max(1, Math.round(input.depth / 2))
    halfHSource = kind === 'mob' ? 'mob.depth' : 'chr.depth'
    provisional = true
    warnings.push(`[${kind}.hurt] 使用 ${label} [width] 第 2 值 depth=${input.depth} → halfH=${halfH}（provisional：depth→受击纵深未实证）`)
    fallbackUsed.push(kind === 'mob' ? 'ext:mob.hurt.depthAdopted' : 'ext:player.hurt.depthAdopted')
  } else {
    halfH = resolveCoef(depthKey, undefined, warnings, fallbackUsed).value
    halfHSource = 'fallback'
    warnings.push(`[${kind}.hurt] ${label} depth 缺失 → halfH 回退 ${halfH}（web 现状，provisional）`)
  }

  // height（Z 向）：.ani 0x0E d → down 28 / 76（mob）或 92（player）回退
  let height: number
  let heightSource: ResolvedHurtDims['heightSource']
  if (ani && ani.height > 0) {
    height = Math.round(ani.height)
    heightSource = 'ani.damageBoxes'
  } else {
    height = resolveCoef(heightKey, undefined, warnings, fallbackUsed).value
    heightSource = 'fallback'
    warnings.push(`[${kind}.hurt] ${kind === 'mob' ? (opts.down ? '倒地 ' : '') + 'height' : 'height'} 回退 ${height}（web 现状，provisional；PC 受击盒高度未定位）`)
  }

  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  const fb = uniq(fallbackUsed)
  return {
    halfW,
    halfH,
    height,
    halfWSource,
    halfHSource,
    heightSource,
    ...(typeof input?.floatingHeight === 'number' && Number.isFinite(input.floatingHeight) ? { floatingHeight: input.floatingHeight } : {}),
    warnings: uniq(warnings),
    fallbackUsed: fb,
    provisional: provisional || fb.length > 0,
  }
}

/** t48：怪物 hurtbox 尺寸（.mob width/depth + 可选 .ani 0x0E 候选 + down 高度规则 + 显式回退）。 */
export function resolveMobHurtDims(
  profile: VersionProfile | null,
  mob: Pick<MonsterCaps, 'width' | 'depth' | 'floatingHeight'> | null | undefined,
  opts: ResolveHurtDimsOptions = {},
): ResolvedHurtDims {
  return resolveHurtDims(profile, mob, 'mob', opts)
}

/** t48：玩家 hurtbox 尺寸（.chr width/depth；实测 gunner/atfighter 均 40/10；缺失回退 22/16/92）。 */
export function resolvePlayerHurtDims(
  profile: VersionProfile | null,
  chr: Pick<MonsterCaps, 'width' | 'depth' | 'floatingHeight'> | null | undefined,
  opts: ResolveHurtDimsOptions = {},
): ResolvedHurtDims {
  return resolveHurtDims(profile, chr, 'chr', opts)
}

/** t48：由尺寸与站位构造受击盒 3D AABB（与 physicsProfile.makeHurtBox 同式：x-halfW, y-halfH, z, w=2halfW, h=2halfH, d=height）。 */
export function hurtBoxAt(
  x: number,
  y: number,
  z: number,
  dims: Pick<ResolvedHurtDims, 'halfW' | 'halfH' | 'height'>,
): { x: number; y: number; z: number; w: number; h: number; d: number } {
  return {
    x: Math.round(x) - dims.halfW,
    y: Math.round(y) - dims.halfH,
    z: Math.round(z),
    w: dims.halfW * 2,
    h: dims.halfH * 2,
    d: dims.height,
  }
}
