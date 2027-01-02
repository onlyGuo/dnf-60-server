// 战斗体验修复（t49）纯函数：玩家攻速/施放缩放、动作时长（.ani 总时长基 → 攻速缩放）、
// 受击反馈参数、怪物攻击盒与数据驱动移动等，全部可在 node:test 下脱离渲染环境断言。
//
// 单位口径（t48 核对，provisional 推导，PC 端精确公式未定位）：
//  - a12Client 的 attackSpeed/castSpeed = getInt16(/10) 是还原服务端 JobStats 的 x10 定点
//    （JobStats.java: attackSpeed10=(int)(init[14]*10)），还原出的就是 `.chr [attack speed]/[cast speed]`
//    原值（千分比：1000=100%）；与 `.mob [attack speed]` permilleBase=1000 同口径（t3 §3.1 verified 仅限 .mob）。
//  - 玩家侧缩放：scale = attr/1000；动作/施放时长 = 基时长 ÷ scale（攻速越高越短）。
//    该「除以 scale」的应用方式没有 PC EXE 实证 → 所有消费者必须把 provisional 告警经去除重输出。
//  - 缺失/非法属性：不回退 A12 常数，按 1000（scale=1）处理并告警（provisional）。
import type { AniDef } from '../pvfFormat'
// t65/B-09：近战 Y 容差经回退表/profile 可选覆盖解析（resolveCoef 自带 provisional/fallback 告警与登记）。
import { resolveCoef } from '../data-pvf/combat.ts'

/** 玩家攻速/施放千分比基准：1000 = 100%（.chr 原值口径，t48 核对）。 */
export const PLAYER_SPEED_PERMILLE_BASE = 1000

/** 攻速/施放缺失时的回退千分比（provisional：中性 100% → scale=1，并告警）。 */
export const PLAYER_SPEED_MISSING_PERMILLE = PLAYER_SPEED_PERMILLE_BASE

/** 玩家动作时长回退（`.ani` 未就绪时；web 旧值，provisional）。 */
export const BASIC_ATTACK_FALLBACK_MS: Record<string, number> = {
  attack1: 240,
  attack2: 240,
  attack3: 240,
  attack1shootdown: 240,
  jumpattack: 240,
  dashattack: 320,
  gunner_hcan_attack1: 240,
  gunner_hcan_attack2: 240,
  gunner_hcan_attack3: 310,
}

/** 超过该阈值的 `.ani` 帧 delay 视为「保持/哨兵帧」（枪手 attack1/attack2 尾帧 10000ms、attack1shootdown 首尾 10000ms 等）。 */
export const ANI_HOLD_FRAME_SENTINEL_MS = 5000

export interface PlayerSpeedScaleResult {
  /** 千分比原值（若缺失/非法则为回退值）。 */
  permille: number
  /** 缩放系数 = permille / 1000（>0）。 */
  scale: number
  /** 是否使用了回退（缺失/非法）。 */
  fellBack: boolean
  warnings: string[]
}

/**
 * 玩家攻速/施放千分比 → 缩放系数（provisional）。attr 缺失/非正/NaN → 回退 1000（scale=1）并告警。
 * 缩放应用约定：时长 ÷ scale（scale 越大动作越短）。
 */
export function resolvePlayerSpeedScale(attr: number | null | undefined, kind: 'attack' | 'cast'): PlayerSpeedScaleResult {
  const warnings: string[] = []
  if (typeof attr === 'number' && Number.isFinite(attr) && attr > 0) {
    const scale = attr / PLAYER_SPEED_PERMILLE_BASE
    // t52（BF-R1-06）：有效攻速/施放被消费时也输出规则本身为 provisional 的告警（引擎按 warnings 经 warnOnce 去重 →
    // 每个方向只提示一次）。t49 原实现只在缺失/回退时告警，与文档「首次消费 warnOnce 输出」不一致。
    warnings.push(
      `[t52] 玩家 ${kind === 'attack' ? 'attack speed' : 'cast speed'} = ${attr}‰ → scale=${scale}（动作/读条时长 ÷scale 为 provisional；PC EXE 的攻速/施放消费点未定位）`,
    )
    return { permille: attr, scale, fellBack: false, warnings }
  }
  warnings.push(
    `[t49] 玩家 ${kind === 'attack' ? 'attack speed' : 'cast speed'} 缺失/非法（${String(attr)}）：按 ${PLAYER_SPEED_MISSING_PERMILLE}（1000=100%，provisional 中性值）处理，不套用 A12 常数`,
  )
  return { permille: PLAYER_SPEED_MISSING_PERMILLE, scale: 1, fellBack: true, warnings }
}

/** 把基时长（ms）按缩放系数折算为有效时长（provisional：÷scale，不低于 floorMs）。 */
export function scaledDurationMs(baseMs: number, scale: number, floorMs = 1): number {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const b = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 0
  return Math.max(floorMs, Math.round(b / s))
}

/** 动作时钟：每 tick 实际经过的毫秒 × scale（帧采样时钟与 phaseMs/pMotionMs 同步缩放用）。 */
export function scaledStepMs(dtMs: number, scale: number): number {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  return (Number.isFinite(dtMs) ? dtMs : 0) * s
}

/**
 * `.ani` 动作基时长（provisional）：帧 delay 累加；**哨兵/保持帧**（delay ≥ ANI_HOLD_FRAME_SENTINEL_MS，
 * 实测枪手 attack1/attack2/attack1shootdown 的 10000ms 帧）不参与动作时长（它们语义未实证：疑为「保持/循环等待输入」，
 * 若直接计入会得到 10200/10500/20100ms 的荒谬时长）。全为哨兵帧或为空 → undefined（调用方回退）。
 * 返回的 sentinelMs 为被排除的哨兵时长合计（供诊断与测试）。
 */
export function aniActionDurationMs(ani: AniDef | null | undefined): { durationMs: number; sentinelMs: number; rawTotalMs: number } | undefined {
  if (!ani || !Array.isArray(ani.frames) || ani.frames.length === 0) return undefined
  let dur = 0
  let sentinel = 0
  for (const f of ani.frames) {
    const d = typeof f.delayMs === 'number' && Number.isFinite(f.delayMs) && f.delayMs > 0 ? f.delayMs : 0
    if (d >= ANI_HOLD_FRAME_SENTINEL_MS) sentinel += d
    else dur += d
  }
  if (dur <= 0) return undefined
  const rawTotal = typeof ani.totalMs === 'number' && Number.isFinite(ani.totalMs) ? ani.totalMs : dur + sentinel
  return { durationMs: Math.max(16, dur), sentinelMs: sentinel, rawTotalMs: rawTotal }
}

export interface BasicAttackTimingInput {
  /** 动作名（attack1/attack2/attack3/attack1shootdown/jumpattack/dashattack）。 */
  motion: string
  /** 该动作的 `.ani`（未就绪传 undefined/null）。 */
  ani?: AniDef | null
  /** 玩家 attack speed 千分比（缺失走回退并告警）。 */
  attackSpeed?: number | null
  /** rig 的 weaponKey（枪手手炮对 attack1shootdown 的旧回退不同：310 其它 240）。 */
  weaponKey?: string | null
  isGunner?: boolean
}

export interface BasicAttackTimingResult {
  /** 动作墙钟时长（ms，已按攻速缩放）；activeAction.maxHoldMs 与 phaseMs 墙钟阈值用它。 */
  durationMs: number
  /** 缩放前的动作基时长（ms）。 */
  baseMs: number
  attackScale: number
  /** 动作基时长的来源：ani=真实 `.ani`；fallback=旧 web 值（provisional）。 */
  baseSource: 'ani' | 'fallback'
  /** 哨兵帧排除合计（.ani 的 10000ms 保持帧）。 */
  sentinelMs: number
  fellBack: boolean
  warnings: string[]
}

/**
 * 普攻/冲刺/跳跃动作时长（t49）：基时长 = `.ani` 总时长（排除哨兵帧）；受 attack speed 缩放（÷scale）。
 * `.ani` 未就绪 → 回退旧 web 值（provisional，告警）。返回的 warnings 由调用方去重输出。
 */
export function resolveBasicAttackTiming(input: BasicAttackTimingInput): BasicAttackTimingResult {
  const warnings: string[] = []
  const speed = resolvePlayerSpeedScale(input.attackSpeed, 'attack')
  warnings.push(...speed.warnings)
  const fromAni = aniActionDurationMs(input.ani)
  const fbKey =
    input.isGunner && (input.weaponKey || '').includes('hcan') && input.motion === 'attack1shootdown'
      ? 'gunner_hcan_attack3'
      : input.motion === 'dashattack'
        ? 'dashattack'
        : input.motion
  const fbMs = BASIC_ATTACK_FALLBACK_MS[fbKey] ?? BASIC_ATTACK_FALLBACK_MS.attack1
  let baseMs: number
  let baseSource: 'ani' | 'fallback'
  if (fromAni) {
    baseMs = fromAni.durationMs
    baseSource = 'ani'
  } else {
    baseMs = fbMs
    baseSource = 'fallback'
    warnings.push(
      `[t49] 普攻动作 ${input.motion} 的 .ani 未就绪/无有效帧：动作基时长回退 web 旧值 ${fbMs}ms（provisional，非 PC 实证）`,
    )
  }
  const durationMs = scaledDurationMs(baseMs, speed.scale, 1)
  return {
    durationMs,
    baseMs,
    attackScale: speed.scale,
    baseSource,
    sentinelMs: fromAni?.sentinelMs ?? 0,
    fellBack: speed.fellBack || baseSource === 'fallback',
    warnings: Array.from(new Set(warnings)),
  }
}

/**
 * 技能读条（.skl [casting time] 值）：ms；缺失返回 undefined（调用方回退/不读条）。
 * t65/A-09：2 值按 [1..maxLevel] 线性插值（「2 值=1 级/满级」为推断）→ 输出 provisional 告警并登记
 * `ext:combat.skillSeries.twoValueInterpolation`；**maxLevel 缺失/非法（<2）不再默认 2** → 回退第 1 值并告警
 * （`ext:combat.skillSeries.maxLevelMissing`）。1 值/≥3 值按等级索引不告警。warnings/fallbackUsed 为可选通道（向后兼容）。
 */
export function skillCastingBaseMs(
  castingTimeMs: readonly number[] | null | undefined,
  level: number,
  maxLevel?: number,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number | undefined {
  if (!castingTimeMs || castingTimeMs.length === 0) return undefined
  const lv = Math.max(1, Math.floor(level))
  let v: number
  if (castingTimeMs.length === 1) v = castingTimeMs[0]
  else if (castingTimeMs.length === 2) {
    const ml = typeof maxLevel === 'number' && Number.isFinite(maxLevel) ? Math.floor(maxLevel) : Number.NaN
    if (!Number.isFinite(ml) || ml < 2) {
      warnings.push(
        `[ext:combat.skillSeries] [casting time] 2 值技能序列但 maxLevel 缺失/非法（${String(maxLevel)}）→ 回退第 1 值 ${castingTimeMs[0]}ms（t65/A-09：不再默认 maxLevel=2 线性插值；登记 ext:combat.skillSeries.maxLevelMissing）`,
      )
      fallbackUsed.push('ext:combat.skillSeries.maxLevelMissing')
      v = castingTimeMs[0]
    } else {
      const t = Math.min(1, Math.max(0, (lv - 1) / (ml - 1)))
      v = castingTimeMs[0] + (castingTimeMs[1] - castingTimeMs[0]) * t
      warnings.push(
        `[ext:combat.skillSeries] [casting time] 2 值按 [1..${ml}] 线性插值（level ${lv} → ${v}ms；t65/A-09 provisional：「2 值=1 级/满级」与线性插值为推断；登记 ext:combat.skillSeries.twoValueInterpolation）`,
      )
      fallbackUsed.push('ext:combat.skillSeries.twoValueInterpolation')
    }
  } else v = castingTimeMs[Math.min(castingTimeMs.length - 1, lv - 1)]
  if (!Number.isFinite(v) || v < 0) return undefined
  return Math.round(v)
}

export interface SkillActionTimingResult {
  /** 读条/前置施放时长（ms，墙钟，已按 cast speed 缩放）；0 = 该技能未声明 [casting time]。 */
  castMs: number
  castSource: 'skl' | 'none'
  castScale: number
  /** 动作（phase）时钟缩放系数：读条技能用 castScale，其余用 attackScale。 */
  actionScale: number
  warnings: string[]
}

/**
 * 技能动作时序（t49）：`.skl [casting time]` → cast speed 缩放后的读条时长（provisional：读条先于动作、读条期间不可行动）；
 * 其余动作时钟按 attack speed 缩放（provisional）。两者口径都未取得 PC EXE 实证，调用方须输出 warnings。
 */
export function resolveSkillActionTiming(input: {
  castingTimeMs?: readonly number[] | null
  level: number
  maxLevel?: number
  attackSpeed?: number | null
  castSpeed?: number | null
}): SkillActionTimingResult {
  const warnings: string[] = []
  const atk = resolvePlayerSpeedScale(input.attackSpeed, 'attack')
  const cast = resolvePlayerSpeedScale(input.castSpeed, 'cast')
  warnings.push(...atk.warnings, ...cast.warnings)
  const base = skillCastingBaseMs(input.castingTimeMs, input.level, input.maxLevel, warnings, [])
  if (base !== undefined && base > 0) {
    const castMs = scaledDurationMs(base, cast.scale, 1)
    return { castMs, castSource: 'skl', castScale: cast.scale, actionScale: cast.scale, warnings: Array.from(new Set(warnings)) }
  }
  return { castMs: 0, castSource: 'none', castScale: cast.scale, actionScale: atk.scale, warnings: Array.from(new Set(warnings)) }
}

export interface MobAttackBoxInput {
  /** 怪物脚底坐标。 */
  x: number
  y: number
  z: number
  /** 怪物朝向（true=面向左）。 */
  facingLeft: boolean
  /** 攻击距离（px，来自 resolveMonsterReach/decideMonsterAction.reachPx：.ani 框 → .atk hitInfo → profile → 回退）。 */
  reach: number
  /** 攻击纵深半高（Y 向 halfH，来自 t48 hurtbox 维度或回退；旧值 34 即 halfH=34）。 */
  halfDepth: number
  /** 攻击盒 Z 向高度（旧值 mobHurtHeightDefault=76）。 */
  height: number
}

/**
 * 怪物攻击盒（t49，单侧朝向前伸）：面向左 → x=reach 向左延伸；面向右 → 向右延伸。
 * 位置：x = facingLeft ? round(x) - reach : round(x)，w = reach；y = round(y) - halfDepth，h = 2×halfDepth；z = round(z)，d = height。
 * （旧实现为对称 m.x-reach..m.x+reach、y=m.y-34、h=68，不看朝向 → 背对玩家也能打到身后。）
 */
export function mobAttackBoxAt(input: MobAttackBoxInput): { x: number; y: number; z: number; w: number; h: number; d: number } {
  const reach = Math.max(1, Math.round(input.reach))
  const halfDepth = Math.max(1, Math.round(input.halfDepth))
  const height = Math.max(1, Math.round(input.height))
  const x0 = Math.round(input.x)
  return {
    x: input.facingLeft ? x0 - reach : x0,
    y: Math.round(input.y) - halfDepth,
    z: Math.round(input.z),
    w: reach,
    h: halfDepth * 2,
    d: height,
  }
}

export interface PlayerHurtFeedbackInput {
  /** 玩家当前 HP 比例（0..1）等仅诊断；核心输入为伤害。 */
  damage: number
  /** 受击硬直基时长（ms；由受击物理公式 hitStopRaw 决定的 delay，provisional 60→199ms）。 */
  hitstunMs: number
  /** 击退初速（px/s；按 reaction / 受击者 hit recovery 只是回退示意）——本内核玩家被击退速度。 */
  knockbackPxPerSec: number
  /** 硬直下限/上限（ms）。 */
  minHitstunMs?: number
  maxHitstunMs?: number
  /** t65/A-12：本次硬直所用的 hitStopRaw 原值（可观测诊断；缺省 undefined = 调用方未提供）。 */
  hitStopRaw?: number
  /** t65/A-12：lineA.hitStopRaw.uncertain 标记（缺省 true：未校准）。 */
  hitStopRawUncertain?: boolean
}

export interface PlayerHurtFeedbackResult {
  hitstunMs: number
  /** 击退持续时长（ms，= 硬直时长；线性减速到 0）。 */
  knockbackMs: number
  /** 击退减速度大小 px/s²（= trunc(decel×speed/delay)，与受击公式同式，随朝向取反施加）。 */
  knockbackAccel: number
  provisional: boolean
  warnings: string[]
}

/**
 * 玩家受击反馈（t49）：硬直 ms + 击退（初速/减速度/时长）。
 * 口径未实证：玩家被击退初速取 profile.hit.knockbackDefault(400 px/s，t1 静态实证的 Go 默认击退常量) 作「默认击退」，
 * 硬直沿用 profile.lineA.hitStopRaw 的 delay（与怪物受击同一时点公式，provisional）；减速度 = -1000×speed/delay 的整数截断。
 */
export function resolvePlayerHurtFeedback(input: PlayerHurtFeedbackInput, opts: { knockbackDecelPerMs?: number } = {}): PlayerHurtFeedbackResult {
  const warnings: string[] = []
  const minMs = typeof input.minHitstunMs === 'number' ? input.minHitstunMs : 0
  const maxMs = typeof input.maxHitstunMs === 'number' ? input.maxHitstunMs : 2000
  const raw = Number.isFinite(input.hitstunMs) ? input.hitstunMs : 0
  const hitstunMs = Math.max(minMs, Math.min(maxMs, Math.round(raw)))
  const kb = Number.isFinite(input.knockbackPxPerSec) && input.knockbackPxPerSec > 0 ? input.knockbackPxPerSec : 0
  const decel = typeof opts.knockbackDecelPerMs === 'number' && opts.knockbackDecelPerMs > 0 ? opts.knockbackDecelPerMs : 1000
  // accel = -1000×speed/delay（与受击公式同式，整数截断）；击退时长 = 硬直时长
  const accel = kb > 0 && hitstunMs > 0 ? Math.trunc((decel * kb) / hitstunMs) : 0
  const knockbackMs = kb > 0 ? Math.max(1, hitstunMs) : 0
  warnings.push(
    `[t49] 玩家受击反馈（硬直/击退/受击动作）为 provisional：PC 端玩家受击硬直/击退公式未定位，沿用 hitStopRaw 的 delay ${hitstunMs}ms 与 hit.knockbackDefault 默认击退 ${kb} px/s（t1 静态实证）`,
  )
  // t65/A-12：把 hitStopRaw 的 provisional/uncertain 明确写进 warnings（此前只笼统提 hitStopRaw；引擎侧 warnOnce 透传）。
  const hsRaw = typeof input.hitStopRaw === 'number' && Number.isFinite(input.hitStopRaw) ? input.hitStopRaw : undefined
  const uncertain = input.hitStopRawUncertain !== false
  const finalAccel = kb > 0 ? Math.max(1, accel) : 0
  warnings.push(
    `[t65/A-12] 玩家受击硬直来源 hitStopRaw=${hsRaw ?? '未提供（调用方未传）'}${uncertain ? '（uncertain：provisional 工具默认/待 t4 校准）' : '（已校准）'} → delay=${hitstunMs}ms、accel=${finalAccel}（trunc(${decel}×${kb}/${hitstunMs})，provisional 公式；登记 ext:physics.playerHurtFeedback）`,
  )
  return { hitstunMs, knockbackMs, knockbackAccel: finalAccel, provisional: true, warnings }
}

/** 冲刺/跳跃普攻 `.atk` 命中断言（.atk 未就绪时的显式回退，取值 = 实测 .atk 值，provisional 告警）。 */
export interface MotionAttackHit {
  motion: 'dashattack' | 'jumpattack'
  atkPath: string
  reaction: 'damage' | 'down' | 'none' | 'damage except human'
  liftUpPxPerSec: number
  damageBonus: number
  pushAside: number
  source: 'atk' | 'fallback'
  warnings: string[]
}

/** 冲刺/跳跃普攻 `.atk` 回退表（剑士/枪手；来源 = A12 实测 .atk：dashattack 剑士 damage/30/40/30、枪手 down/150/缺→0/100；
 * jumpattack 剑士 down/180/10/270、枪手 down/0/10/100。仅在运行时 .atk 未就绪时使用）。 */
export const MOTION_ATTACK_FALLBACKS: Record<'dashattack' | 'jumpattack', { swordman: Omit<MotionAttackHit, 'motion' | 'atkPath' | 'source' | 'warnings'>; gunner: Omit<MotionAttackHit, 'motion' | 'atkPath' | 'source' | 'warnings'> }> = {
  dashattack: {
    swordman: { reaction: 'damage', liftUpPxPerSec: 30, damageBonus: 40, pushAside: 30 },
    gunner: { reaction: 'down', liftUpPxPerSec: 150, damageBonus: 0, pushAside: 100 },
  },
  jumpattack: {
    swordman: { reaction: 'down', liftUpPxPerSec: 180, damageBonus: 10, pushAside: 270 },
    gunner: { reaction: 'down', liftUpPxPerSec: 0, damageBonus: 10, pushAside: 100 },
  },
}

/**
 * 冲刺/跳跃普攻命中断言（t49）：`.atk` 就绪 → [damage reaction]/[lift up]/[damage bonus]/[push aside]；未就绪 → 显式回退并告警。
 * 注意 `.atk` 的 [damage reaction] 归一：不是 down/none/damage except human 的一律按 damage（与 resolveBasicAttackHit 同规则）。
 */
export function resolveMotionAttackHit(input: {
  motion: 'dashattack' | 'jumpattack'
  isGunner: boolean
  atkPath: string
  atk: { damageReaction: string; liftUp: number; damageBonus?: number; pushAside: number } | null
}): MotionAttackHit {
  const warnings: string[] = []
  if (input.atk) {
    const raw = (input.atk.damageReaction || '').toLowerCase()
    const reaction: MotionAttackHit['reaction'] =
      raw === 'down' || raw === 'none' || raw === 'damage except human' ? raw : 'damage'
    return {
      motion: input.motion,
      atkPath: input.atkPath,
      reaction,
      liftUpPxPerSec: input.atk.liftUp,
      damageBonus: typeof input.atk.damageBonus === 'number' ? input.atk.damageBonus : 0,
      pushAside: input.atk.pushAside,
      source: 'atk',
      warnings,
    }
  }
  const fb = MOTION_ATTACK_FALLBACKS[input.motion][input.isGunner ? 'gunner' : 'swordman']
  warnings.push(
    `[t49] ${input.motion} 的 .atk 未就绪（${input.atkPath || '无路径'}）：显式回退 MOTION_ATTACK_FALLBACKS.${input.motion}.${input.isGunner ? 'gunner' : 'swordman'}（${fb.reaction}/${fb.liftUpPxPerSec}/${fb.damageBonus}/${fb.pushAside}；provisional）`,
  )
  return { motion: input.motion, atkPath: input.atkPath, ...fb, source: 'fallback', warnings }
}
// ============================================================================
// t52（BF-R1-01/03 修复）：怪物发起容差 ↔ 命中盒纵深同源；连段窗口 ↔ 缩放后动作时长联动
// ============================================================================

/**
 * BF-R1-01：怪物攻击盒 Y 半深「同源」计算。
 *
 * 背景：t48 的 decideMonsterAction 在 stay/move 发起攻击的 Y 容差为
 *   absDy <= verticalTolerancePx（PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'] = 28，provisional）。
 * t49 的 mobAttackBoxAt 使用 halfDepth = mobDims.halfH（goblin 40/10 → 5）；玩家 hurtbox 半深 = chr depth/2 = 5。
 * 两盒 Y 相交要求 |dy| < halfDepth + playerHalfH = 10 → |dy| ∈ [10, 28] 必出招且必落空（死区）。
 *
 * 修复：攻击盒 Y 半深取 max(mob halfH, 发起容差) → 容差 28 内两盒必相交（28 < 28 + 5）。单侧朝向与 reach 链不改。
 * 该返回值只用于攻击盒 Y 半深（不改变 hurtbox：怪物/玩家受击盒仍由 resolveMobHurtDims/resolvePlayerHurtDims 决定）。
 */
export function monsterAttackBoxHalfDepth(input: {
  /** 怪物受击盒 Y 半深（.mob depth/2 或回退 16；resolveMobHurtDims().halfH）。 */
  mobHalfH: number
  /** 玩家 hurtbox Y 半深（resolvePlayerHurtDims().halfH；若为 0/缺失按 0 参与严格相交）。 */
  playerHalfH: number
  /** 发起容差（ext:monster.attack.verticalTolerancePx）：|dy| <= 该值时 decide 会发起攻击。 */
  verticalTolerancePx: number
}): number {
  const mob = Number.isFinite(input.mobHalfH) && input.mobHalfH > 0 ? Math.ceil(input.mobHalfH) : 1
  const tol = Number.isFinite(input.verticalTolerancePx) && input.verticalTolerancePx > 0 ? Math.ceil(input.verticalTolerancePx) : 1
  // 邻近距离：容差内必相交需要 halfDepth + playerHalfH > tolerance（boxesOverlap 为严格不等）；
  // 两盒坐标各自 round（mob 与玩家最多偏移 1px），故 +2 兜住取整边界：|round(my)-round(py)| ≤ tol+1 < halfDepth+playerHalfH。
  const needForTolerance = tol - (Number.isFinite(input.playerHalfH) ? input.playerHalfH : 0) + 2
  return Math.max(mob, needForTolerance, 1)
}

/** BF-R1-03：普攻连段窗口（墙钟 ms）= 该段动作缩放后墙钟时长 + 容差（输入缓冲）。 */
export const COMBO_RESET_GRACE_MS = 250

/**
 * t102（t95 §2.5/§5 B3，[待证]）：普攻可再攻击阈值（动作缩放时钟 phaseMs，基时长 ms）。
 * 旧实现硬编码 165（dungeonEngine `normal_shot && phaseMs >= 165`），是 Web 自造、PC 连段窗口未定位；
 * 现经 profile `lineA.playerCombo.reattackThresholdMs` 可覆盖，默认保持现值 165。
 */
export const PLAYER_COMBO_REATTACK_THRESHOLD_MS = 165

/**
 * BF-R1-03：连段窗口与缩放后动作时长联动（旧实现固定 700ms：默认剑士攻速 850 下 attack1 墙钟 706ms、attack2 765ms > 700
 * → 动作未结束 comboStep 已被清零，自然节奏连段 2/3 丢失）。窗口 = 动作墙钟时长 + 容差（provisional：容差为输入缓冲占位）。
 * durationMs 传 resolveBasicAttackTiming(...).durationMs（已按攻速缩放、含 tick 舍入）。
 */
export function resolveComboWindowMs(actionDurationMs: number, graceMs: number = COMBO_RESET_GRACE_MS): number {
  const d = Number.isFinite(actionDurationMs) && actionDurationMs > 0 ? actionDurationMs : 0
  const g = Number.isFinite(graceMs) && graceMs >= 0 ? graceMs : COMBO_RESET_GRACE_MS
  return Math.max(1, Math.ceil(d + g))
}
// ============================================================================
// t52（X 普攻未命中根因）：玩家近战 Y 判定容差 ↔ 受击盒纵深同源
// ============================================================================

/**
 * 玩家近战 Y 发起容差（px，provisional）：旧版（t49 之前）近战命中用 2D 矩形 py±42（applyHitboxDamage 的 38/34/42 档），
 * t49 改帧级 0x0F 后攻击盒 Y 半深来自 `.ani` 帧框（jumpattack 26/2=13、attack3 26/2=13、profile fallback 32/2=16），
 * 叠加 `.mob depth→halfH=5` 后退化为 |dy| ≤ 18–21px（旧 ±42 的 1/2）→ 实机 2.5D 站位下 X 普攻频繁打空（t50 实测 X 未命中）。
 * 取值 42 = 旧版近战 Y 半幅（web 现状，非 A12 实证）；仅扩展近战攻击盒**Y 半深**，X/Z 仍用 `.ani` 帧框几何。
 */
export const PLAYER_MELEE_VERTICAL_TOLERANCE_PX = 42

/**
 * t65/B-09：近战 Y 容差解析（profile 可覆盖；缺省走显式回退表 `ext:player.melee.verticalTolerancePx = 42`）。
 * 优先级：显式 `tolerance`（>0 有限）→ `profile.combat.meleeAttack.verticalTolerancePx`（resolveCoef：verified 不告警 /
 * provisional 告警采用 / 缺失走回退）→ 回退 42 + 告警 + 登记。`warnings/fallbackUsed` 可选输出通道（向后兼容）。
 */
export interface MeleeYToleranceInput {
  /** 显式容差（px，>0）；旧 `meleeAttackYHalfDepth({ tolerance })` 等价，优先于 profile。 */
  tolerance?: number
  profile?: { combat?: import('../data-pvf/types.ts').CombatSection | null } | null
  warnings?: string[]
  fallbackUsed?: string[]
}

export interface MeleeYToleranceResult {
  tolerancePx: number
  source: 'explicit' | 'profile-verified' | 'profile-provisional' | 'fallback'
  warnings: string[]
  fallbackUsed: string[]
}

export function resolveMeleeYTolerance(input: MeleeYToleranceInput = {}): MeleeYToleranceResult {
  const warnings = input.warnings ?? []
  const fallbackUsed = input.fallbackUsed ?? []
  if (typeof input.tolerance === 'number' && Number.isFinite(input.tolerance) && input.tolerance > 0) {
    return { tolerancePx: input.tolerance, source: 'explicit', warnings, fallbackUsed }
  }
  const res = resolveCoef(
    'ext:player.melee.verticalTolerancePx',
    input.profile?.combat?.meleeAttack?.verticalTolerancePx,
    warnings,
    fallbackUsed,
  )
  const source: MeleeYToleranceResult['source'] =
    res.status === 'verified' ? 'profile-verified' : res.status === 'provisional' ? 'profile-provisional' : 'fallback'
  return { tolerancePx: res.value, source, warnings, fallbackUsed }
}

/**
 * 近战攻击盒 Y 半深同源：halfDepth = max(boxHalfH, tolerance + 2 - targetHalfH)（+2 兜住 round 边界）。
 * 使 |dy| ≤ tolerance 时攻击盒与目标 hurtbox 的 Y 区间必相交（boxesOverlap 严格不等）；不改变 .ani 帧框的 X/Z。
 * 数据依据：旧版近战 ±42（t65/B-09：已移入回退表 `ext:player.melee.verticalTolerancePx` / profile 可选
 * `combat.meleeAttack.verticalTolerancePx`，缺省仍 42 且走 resolveCoef 告警/登记）；targetHalfH 取 resolveMobHurtDims().halfH。
 *
 * 向后兼容签名：`meleeAttackYHalfDepth(input, opts?)` 仍返回 number；告警/登记经 opts.warnings / opts.fallbackUsed 输出
 * （不传则不产生外部可见告警；t66 引擎消费点应传 profile + warnings 数组并经 warnOnce 输出，或直接改用
 * `resolveMeleeYTolerance({ profile, warnings, fallbackUsed })` 取 tolerancePx 后自行调用）。
 * 边界：容差 T 为「保证内」（|dy| ≤ T 必相交；T+1 因 +2 取整余量仍可能命中，T+2 起不命中）。
 */
export function meleeAttackYHalfDepth(
  input: { boxHalfH: number; targetHalfH: number; tolerance?: number },
  opts: MeleeYToleranceInput = {},
): number {
  const box = Number.isFinite(input.boxHalfH) && input.boxHalfH > 0 ? input.boxHalfH : 0
  const tolRes = resolveMeleeYTolerance({
    tolerance: input.tolerance ?? opts.tolerance,
    profile: opts.profile,
    warnings: opts.warnings,
    fallbackUsed: opts.fallbackUsed,
  })
  const tol = Number.isFinite(tolRes.tolerancePx) && tolRes.tolerancePx > 0 ? tolRes.tolerancePx : PLAYER_MELEE_VERTICAL_TOLERANCE_PX
  const target = Number.isFinite(input.targetHalfH) && input.targetHalfH > 0 ? input.targetHalfH : 0
  // round 偏移最大 1px/侧 → +2；保证 tol 内严格相交。
  const need = tol + 2 - target
  return Math.max(box, need, 1)
}
// ============================================================================
// t55（C/B）：怪物攻击 `.ani` 帧时序、thinkTerm/destinationChangeTerm 移动意图节拍（纯函数，可单测）
// ============================================================================

/**
 * t55（C）：从 `.mob [attack motion]` 的 `.ani` 帧序列推导攻击时序（未按攻速缩放的基础值）：
 *  - totalDurationMs：非哨兵帧（delay < ANI_HOLD_FRAME_SENTINEL_MS）delay 累加 → 攻击动画总时长；
 *  - hitFrameStartMs / hitFrameEndMs：首个含 0x0F 攻击帧框的帧的起止时刻（自 0 起累加 delay）；无 0x0F 帧框 → undefined
 *    （调用方/decide 以 total/2 作为命中时点 provisional 回退）。
 * 返回 undefined = `.ani` 缺失/无有效帧 → 调用方保留 220/520 回退（provisional）。
 * 语义依据：t3 §4.2/§6 `.mob [attack motion]` `.ani` 的攻击帧框（0x0F）是攻击判定时点；首个框帧起点作 windup 为 provisional 解释。
 */
export function monsterAttackAniTiming(ani: AniDef | null | undefined): { totalDurationMs: number; hitFrameStartMs?: number; hitFrameEndMs?: number; source: 'ani' } | undefined {
  if (!ani || !Array.isArray(ani.frames) || ani.frames.length === 0) return undefined
  let acc = 0
  let hitStart: number | undefined
  let hitEnd: number | undefined
  for (const f of ani.frames) {
    const raw = typeof f.delayMs === 'number' && Number.isFinite(f.delayMs) && f.delayMs > 0 ? f.delayMs : 0
    if (raw >= ANI_HOLD_FRAME_SENTINEL_MS) continue // 哨兵/保持帧不计入攻击动画时长（与 aniActionDurationMs 同口径）
    if (hitStart === undefined && Array.isArray((f as { attackBoxes?: unknown[] }).attackBoxes) && ((f as { attackBoxes?: unknown[] }).attackBoxes?.length ?? 0) > 0) {
      hitStart = acc
      hitEnd = acc + raw
    }
    acc += raw
  }
  if (acc <= 0) return undefined
  return {
    totalDurationMs: Math.max(16, acc),
    ...(hitStart !== undefined ? { hitFrameStartMs: hitStart, hitFrameEndMs: hitEnd } : {}),
    source: 'ani',
  }
}

export interface MonsterIntentTimers {
  thinkMs: number
  destMs: number
}

export interface MonsterIntentTickResult {
  timers: MonsterIntentTimers
  /** 本 tick 是否到 think 时点（应重新评估移动意图）。 */
  thinkDue: boolean
  /** 本 tick 是否到 destination 重选时点（应重选目的地）。 */
  destDue: boolean
}

/**
 * t55（B）：think term / destination change term 节拍（data：.mob [think term] / [destination change term]，t3 §3.1）。
 * 每 tick 递减；<=0 表示到期（该 tick 应重评意图/重选目的地），到期后重置为对应 term（至少 1ms）。
 * 语义为 provisional 简化：thinkTerm=重新评估「追/停」的周期；destinationChangeTerm=重选目的地的周期；PC 的 .ai 状态机未接。
 */
export function advanceMonsterIntentTimers(input: {
  timers: MonsterIntentTimers
  dtMs: number
  thinkTermMs: number
  destinationChangeTermMs: number
}): MonsterIntentTickResult {
  const dt = Number.isFinite(input.dtMs) && input.dtMs > 0 ? input.dtMs : 0
  const thinkTerm = Number.isFinite(input.thinkTermMs) && input.thinkTermMs > 0 ? input.thinkTermMs : 1
  const destTerm = Number.isFinite(input.destinationChangeTermMs) && input.destinationChangeTermMs > 0 ? input.destinationChangeTermMs : 1
  let thinkMs = (Number.isFinite(input.timers.thinkMs) ? input.timers.thinkMs : 0) - dt
  let destMs = (Number.isFinite(input.timers.destMs) ? input.timers.destMs : 0) - dt
  const thinkDue = thinkMs <= 0
  const destDue = destMs <= 0
  if (thinkDue) thinkMs = thinkTerm
  if (destDue) destMs = destTerm
  return { timers: { thinkMs, destMs }, thinkDue, destDue }
}

/**
 * t55（B）：朝「目的地」（destinationChangeTerm 到期时锁定的玩家位置）的追逐位移（本 tick）。
 * 阈值/yscape 与 t48 decide 的 move 分支同源（ext:monster.attack.moveStopDxPx=12 / moveStopDyPx=6 / moveSpeed.yScale=0.65 回退表）。
 * 返回 {dx,dy}（px，本 tick），由引擎做 walkRect 钳制。provisional：目的地=到期时玩家位置快照，非 PC .ai DestinationSelect。
 */
export function monsterChaseStep(input: {
  x: number
  y: number
  destX: number
  destY: number
  speedPxPerSec: number
  dtMs: number
  yScale: number
  stopDxPx: number
  stopDyPx: number
}): { dx: number; dy: number } {
  const dtSec = (Number.isFinite(input.dtMs) && input.dtMs > 0 ? input.dtMs : 0) / 1000
  const stepPx = (Number.isFinite(input.speedPxPerSec) && input.speedPxPerSec > 0 ? input.speedPxPerSec : 0) * dtSec
  const yScale = Number.isFinite(input.yScale) && input.yScale > 0 ? input.yScale : 1
  const ddx = input.destX - input.x
  const ddy = input.destY - input.y
  const dx = Math.abs(ddx) > input.stopDxPx ? Math.sign(ddx) * stepPx : 0
  const dy = Math.abs(ddy) > input.stopDyPx ? Math.sign(ddy) * stepPx * yScale : 0
  return { dx, dy }
}
