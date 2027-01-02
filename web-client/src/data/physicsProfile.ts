// 线 A（移动/物理/受击/判定）版本化数据契约 —— 消费 dnf/version-profile/1 的 engine 段。
// 数据来源：docs/design/schemas/version-profile.schema.json 与 docs/design/examples/*.profile.json，
// 已拷入本目录 profiles/（构建范围内）；Go 内核侧 core/sim/profiles 存同一份内容。
// 所有公式的实证出处见 docs/reverse/motion-physics.md（t1）、docs/reverse/combat-skill-damage.md（t2）、
// docs/compare/web-vs-pc.md（t10）与 docs/impl/line-a-physics.md。
// tsconfig 未启用 resolveJsonModule：JSON 数据经 profileData.ts（由 web-client/tools/gen-profile-data.mjs 生成）以 TS 常量提供。
// 原始 JSON 保留在 src/data/profiles/（Go 侧 core/sim/profiles/ 同步一份并用 go:embed 读取）。
import { CH12_PROFILE as ch12Profile, CH12_LINEA as ch12LineA, CH5_PROFILE as ch5Profile } from './profileData'
// 线 A（t46/R2-A1）：版本身份以内容指纹（PVF/exe sha256）为准，复用 t13 的指纹提取与匹配规则（只读引用，不改 data-pvf）。
import { evaluatePvfStructure, fingerprintFromManifest, resolveVersionProfile } from '../data-pvf/profileResolver.ts'
import type {
  VersionFingerprint as ContentVersionFingerprint,
  VersionProfile as VersionProfileLike,
  VersionResolution,
  VersionStructureCheck,
} from '../data-pvf/types.ts'
import type { PvfStructureObservation } from '../data-pvf/profileResolver.ts'

export interface Speed4 {
  x: number
  xSlant: number
  y: number
  ySlant: number
}

export interface PvePvp {
  pve: number
  pvp: number
}

/** 与 schema `$defs/engine` 一一对应（字段名不得自造）。 */
export interface PhysicsProfile {
  profileId: string
  status: string
  tickHz: number
  movement: {
    walk: Speed4
    dash: Speed4
    airYDivisor: number
    dashJumpX: number
    speedRateScale: number
    /** 仅保留字段：A12 1.0 是基类虚槽桩返回值，25 槽累加路径无上限证据，禁止实现为 clamp。 */
    speedRateMax: number
  }
  physics: {
    gravity: number
    jumpVzFromPvf: boolean
  }
  hit: {
    recoveryMax: PvePvp
    delayMaxMs: PvePvp
    delayMinMs: PvePvp
    standUpInvincibleMs: PvePvp
    knockbackDefault: number
    knockbackHeavy: number
    hitstopScaleMs: number
    knockbackDecelPerMs: number
    bounceFactor: number
  }
  // ---- 以下为线 A 补充项（schema engine 段 additionalProperties=false，放独立 lineA 文件）----
  lineA: LineAExtras
  warnings: string[]
  /**
   * t65/B-02/B-03：lineA provisional/uncertain 项逐条清单（{key, value, uncertain/provisional, source, warning}）。
   * 由 collectLineAProvisionalItems(profile) 纯函数实时计算（不随 profile 快照冻结；t66 可在运行时用其 warnings
   * 经 warnOnce 去重输出，mob/player 两侧共用同一来源）。`warnings` 里也含同一批文案（parse 时）。
   */
  lineAProvisional?: LineAProvisionalItem[]
}

/** t65/B-02/B-03：lineA 单项 provisional/uncertain 诊断条目。 */
export interface LineAProvisionalItem {
  /** 登记键（PROVISIONAL_FALLBACKS ext:physics.lineA.*） */
  key: string
  /** 展示名（如 hitStopRaw / fallbacks.hitRecoveryMs） */
  name: string
  /** 当前实际生效值（原始语义/单位不变，仅用于展示） */
  value: string
  /** true=该项标了 uncertain（时间戳/默认来源未定） */
  uncertain: boolean
  /** true=该项标了 provisional */
  provisional: boolean
  /** 来源说明（profile 的 source 原文或回退说明） */
  source: string
  /** 完整告警文案（含 [lineA] / key / provisional/uncertain 标记 / 数值 / source） */
  warning: string
}

export interface LineAExtras {
  hitStopRaw: { value: number; uncertain: boolean; source: string }
  hitstop: { ticks: number; uncertain: boolean; source: string }
  decaySwitch: { value: boolean; source: string }
  floatRandom: { vertical: [number, number]; horizontal: [number, number]; enabled: boolean; source: string }
  liftUpVz: { scale: number; provisional: boolean; source: string }
  groundBounce: { enabled: boolean; factor: number; threshold: number; source: string }
  downFriction: number
  hitGroundedFriction: number
  /** 掉落物重力 px/s²（provisional：旧 0.55 px/tick² ×60²；线 A 统一单位，无 PC 证据）。 */
  droppedItemGravityPxPerSecSq: { value: number; provisional: boolean; source: string }
  /** 投掷物重力 px/s²（provisional：stinger 旧 0.25、grenade 旧 0.42 px/tick² ×60²；整条投掷物数据化归 t20）。 */
  projectileGravityPxPerSecSq: { stinger: number; grenade: number; provisional: boolean; source: string }
  /** 玩家无敌毫秒值（provisional：旧 TS 硬编码，外置以便按版本覆盖）。 */
  invuln: { onCharacterLiveMs: number; grabMs: number; grabLoopMs: number; monsterHitMs: number; provisional: boolean; source: string }
  /** TS 兜底值（.mob [hit recovery] 缺失 500；受击硬直兜底 320ms；Go 内核不用，登记待 t4/t20）。 */
  fallbacks: { hitRecoveryMs: number; hitstunAfterHitMs: number; source: string }
  /** 普攻三段 .atk 显式回退表（.atk 未就绪时使用并告警）；顶层 attack1..3 为剑士（与 core.json swordman.attacks 同值），gunner 为枪手。 */
  attackFallbacks: {
    attack1: AttackFallbackEntry
    attack2: AttackFallbackEntry
    attack3: AttackFallbackEntry
    /** 枪手普攻回退：attack1/2 取 character/gunner/(at)attackinfo/attackN.atk 实测；attack3 无该文件，取手炮子弹 jumpbullethandcannon.atk 实测（见 §9#19）。 */
    gunner: { attack1: AttackFallbackEntry; attack2: AttackFallbackEntry; attack3: AttackFallbackEntry }
    source: string
  }
  horizontalBounce: { enabledOnLand: boolean; provisional: boolean; source: string }
  downTicks: { value: number; provisional: boolean; source: string }
  specialReaction3: { enabled: boolean; source: string }
  actionWalkSpeedFactor: number
  backstep: { recoilVxPerTick: number; vzPerTick: number; note: string }
  jumpVzFallbackPxPerSec: { value: number; provisional: boolean; source: string }
  input: { dashTapWindowFrames: number; keys: InputKeyMap; source: string }
  hitboxes: {
    playerAttackDepth: number
    playerAttackZMin: number
    mobHurtHeightDefault: number
    mobHurtHeightDown: number
    playerHurtHalfW: number
    playerHurtHalfH: number
    playerHurtHeight: number
    mobHurtHalfW: number
    mobHurtHalfH: number
    playerAttack1Fallback: Box3DCfg
    playerAttack2Fallback: Box3DCfg
    /**
     * t65/B-10：普攻 `attack1/2` 无 0x0F 帧框（或 .ani 未就绪）时 fallback 框的有效帧窗 `[from, to]`（闭区间，default [2,5]）。
     * 来源：旧 Go `sim.go:327-330` 等价（t2 §4 未定位）→ provisional；消费点 dungeonEngine（t66）应优先读本字段并打告警。
     */
    playerAttackFrameWindow?: [number, number]
    source: string
  }
  /**
   * t84/F2（round-7）：受击硬直策略。默认 `'pc-evidence'`（199ms，不消费 [hit recovery]；t1 §5.2 sub_5062F0 class 1/2 实证）；
   * `'web-formula'` = 显式 opt-in 旧 Web 自造公式 clamp(520−0.22×rec,220,560)（provisional，告警+登记）。
   * 经 profile JSON 的 `lineA.hitRecoveryPolicy` 设置；缺失 → 默认，非法值 → 告警并取默认。消费点：dungeonEngine.resolveT80MonsterHitstun。
   */
  hitRecoveryPolicy?: 'pc-evidence' | 'web-formula'
  /**
   * t84/F2（round-7）：`.atk [push aside]` / 技能 knockbackX 的受击初速策略。默认 `'reaction'`（不消费 knockbackX，保持已实证的
   * reaction 初速 800/400）；`'legacy-go-times-3.6'` = 显式 opt-in 旧 Go 近似 `|knockbackX|×3.6`（provisional，告警+登记）。
   * 经 profile JSON 的 `lineA.pushAsidePolicy` 设置；缺失 → 默认，非法值 → 告警并取默认。消费点：dungeonEngine.resolveT80MonsterKnockbackSpeed。
   */
  pushAsidePolicy?: 'reaction' | 'legacy-go-times-3.6'
  /**
   * t102（t95 §5 B3，[待证]）：玩家普攻连段自造阈值（默认保持现值 165/250）。经 profile JSON `lineA.playerCombo` 设置；
   * reattackThresholdMs = 动作缩放时钟 phaseMs 的可再攻击阈值（旧硬编码 165ms，基时长语义）；
   * resetGraceMs = 连段窗口容差（旧 `COMBO_RESET_GRACE_MS=250`，墙钟 ms）。PC 连段窗口/可再攻击时机未定位（t95 §2.5/§6#2）。
   */
  playerCombo?: { reattackThresholdMs: number; resetGraceMs: number; provisional: boolean; source: string }
  /**
   * t102（t95 §3.5/§5 A5，PC 字段/时机待证）：怪物 AI 冷却自造项去除后的 profile 覆盖。
   * initialCooldownMs / initialCooldownStaggerMs：旧 Web 自造初始冷却 `650 + (i%4)*260` → 默认 0（不施加初始冷却）；
   * hitCooldownMode：`'none'` 默认（受击后不额外抬 aiCooldownMs；旧 `max(aiCooldownMs, hit.delayMs)` 是自造）；
   * `'hit-delay'` 显式 opt-in 恢复旧行为。
   */
  monsterCooldown?: {
    initialCooldownMs: number
    initialCooldownStaggerMs: number
    hitCooldownMode: 'none' | 'hit-delay'
    provisional: boolean
    source: string
  }
  /**
   * t111（t96 §4.5#2，[待证]）：城镇 `[town movable area]` 门触发矩形的 Y 容差（旧 main.ts 硬编码 ±6，自定、无 PVF/C# 出处；
   * PVF 的 `[town movable area]` 只给 x y w h）。经 profile JSON `lineA.townPortalTrigger` 设置：默认 6 保留现状（非 PC 实证）；
   * 可设 0（opt-in，严格按门矩形触发）。PC 触发规则未实测（t97 城镇场景内未见地面传送门），本字段不臆断触发条件。
   */
  townPortalTrigger?: { yTolerancePx: number; provisional: boolean; source: string }
  /**
   * t116（t109 HINT-ERR-07）：错误码→提示文案表（键 `kind:code` → 文案；如 `get-item:4`）。
   * 经 profile JSON `lineA.hintErrors` 提供；main.ts 注入 errorText 的 `HintRuntime.overrides`（缺键回退 errorText 内置默认）。
   * PVF 无统一 ErrorCode→文案表（t96 §5.2）；`get-item:4`/`buy-item:18`/`compound:4` 复用 PVF `game_server_msg_133` 清洗句；
   * `dungeon-enter:22` 与 dungeonEngine 本地疲劳提示统一；其余为说明性中文（PC 未实测文案）。
   */
  hintErrors?: Record<string, string>
}

export interface InputKeyMap {
  left: string
  right: string
  up: string
  down: string
  jump: string
  attack: string
  skill1: string
  dashKeys: string[]
}

export interface Box3DCfg {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

/** 普攻 `.atk` 回退条目（字段与 .atk 同名语义：reaction=damageReaction、damageBonus 百分比、pushAside、liftUp px/s）。 */
export interface AttackFallbackEntry {
  reaction: string
  damageBonus: number
  pushAside: number
  liftUp: number
}

/** 读取 .atk 需要的命中参数（PvfAtkDef 的最小结构子集，便于单测直接传解析结果）。 */
export interface BasicAttackAtkFields {
  damageReaction: 'damage' | 'down' | 'none' | 'damage except human'
  liftUp: number
  damageBonus?: number
  pushAside: number
}

export type BasicAttackReaction = 'damage' | 'down' | 'none' | 'damage except human'

/** 普攻一段的命中参数（`.atk` 或显式回退）与来源（供告警/测试判定）。 */
export interface BasicAttackHit {
  key: 'attack1' | 'attack2' | 'attack3'
  atkPath: string
  /** 回退条目键（剑士 attack1..3；枪手 gunner.attack1..3）。 */
  fbKey: string
  reaction: BasicAttackReaction
  /** [lift up] px/s（原始值；liftUpVz.scale 由 damage 层乘一次）。 */
  liftUpPxPerSec: number
  damageBonus: number
  pushAside: number
  source: 'atk' | 'fallback'
}

export interface PhysicsLoadResult {
  profile: PhysicsProfile | null
  mode: 'exact' | 'pvf-only' | 'rejected'
  warnings: string[]
}

interface RawProfile {
  schemaVersion?: number
  profileId?: string
  status?: string
  engine?: unknown
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function readSpeed4(v: unknown, path: string, warnings: string[]): Speed4 | null {
  if (!v || typeof v !== 'object') {
    warnings.push(`${path} 缺失`)
    return null
  }
  const o = v as Record<string, unknown>
  const xs = ['x', 'xSlant', 'y', 'ySlant'].map((k) => o[k])
  if (!xs.every(isNum)) {
    warnings.push(`${path} 字段不是有限数`)
    return null
  }
  return { x: o.x as number, xSlant: o.xSlant as number, y: o.y as number, ySlant: o.ySlant as number }
}

function readPvePvp(v: unknown, path: string, warnings: string[]): PvePvp | null {
  if (!v || typeof v !== 'object') {
    warnings.push(`${path} 缺失`)
    return null
  }
  const o = v as Record<string, unknown>
  if (!isNum(o.pve) || !isNum(o.pvp)) {
    warnings.push(`${path} 的 pve/pvp 不是有限数`)
    return null
  }
  return { pve: o.pve, pvp: o.pvp }
}

/**
 * 解析 dnf/version-profile/1 档案 JSON 的 engine 段为 PhysicsProfile。
 * - engine=null（如 ch5 draft）→ null（pvf-only，禁止套用 A12 常量）。
 * - 缺字段 → null 并累积 warnings（不静默回退 A12）。
 * - lineA 补充项缺失时使用「显式 provisional 默认」并告警（不声称 A12 实证）。
 */
export function parsePhysicsProfile(profileJson: unknown, lineAJson?: unknown): PhysicsLoadResult {
  const warnings: string[] = []
  const raw = (profileJson ?? {}) as RawProfile
  const profileId = typeof raw.profileId === 'string' ? raw.profileId : ''
  if (!profileId) warnings.push('profile 缺少 profileId')
  if (raw.engine === null || raw.engine === undefined) {
    warnings.push(`profile ${profileId || '(unknown)'} engine=null：未校准，pvf-only（不套用 A12 常量）`)
    return { profile: null, mode: 'pvf-only', warnings }
  }
  const e = raw.engine as Record<string, unknown>
  const mv = (e.movement ?? {}) as Record<string, unknown>
  const ph = (e.physics ?? {}) as Record<string, unknown>
  const hit = (e.hit ?? {}) as Record<string, unknown>

  const walk = readSpeed4(mv.walk, `${profileId}.engine.movement.walk`, warnings)
  const dash = readSpeed4(mv.dash, `${profileId}.engine.movement.dash`, warnings)
  const recoveryMax = readPvePvp(hit.recoveryMax, `${profileId}.engine.hit.recoveryMax`, warnings)
  const delayMaxMs = readPvePvp(hit.delayMaxMs, `${profileId}.engine.hit.delayMaxMs`, warnings)
  const delayMinMs = readPvePvp(hit.delayMinMs, `${profileId}.engine.hit.delayMinMs`, warnings)
  const standUpInvincibleMs = readPvePvp(hit.standUpInvincibleMs, `${profileId}.engine.hit.standUpInvincibleMs`, warnings)

  if (!isNum(e.tickHz) || e.tickHz <= 0 || e.tickHz > 240) warnings.push(`${profileId}.engine.tickHz 非法`)
  if (!isNum(mv.airYDivisor) || mv.airYDivisor <= 0) warnings.push(`${profileId}.engine.movement.airYDivisor 非法`)
  if (!isNum(mv.dashJumpX)) warnings.push(`${profileId}.engine.movement.dashJumpX 非法`)
  if (!isNum(mv.speedRateScale) || mv.speedRateScale <= 0) warnings.push(`${profileId}.engine.movement.speedRateScale 非法`)
  // speedRateMax 仅保留字段；不校验为上限（禁止 clamp）
  if (!isNum(mv.speedRateMax)) warnings.push(`${profileId}.engine.movement.speedRateMax 缺失（仅保留字段，不用于 clamp）`)
  if (!isNum(ph.gravity)) warnings.push(`${profileId}.engine.physics.gravity 非法`)
  if (typeof ph.jumpVzFromPvf !== 'boolean') warnings.push(`${profileId}.engine.physics.jumpVzFromPvf 非法`)
  for (const k of ['knockbackDefault', 'knockbackHeavy', 'hitstopScaleMs', 'knockbackDecelPerMs', 'bounceFactor']) {
    if (!isNum(hit[k])) warnings.push(`${profileId}.engine.hit.${k} 非法`)
  }
  if (warnings.length > 0 || !walk || !dash || !recoveryMax || !delayMaxMs || !delayMinMs || !standUpInvincibleMs) {
    return { profile: null, mode: 'pvf-only', warnings }
  }

  // ---- lineA 补充项：显式 provisional 默认（来源注释见文件）；缺失/非法即告警并取默认 ----
  const la = (lineAJson ?? {}) as Record<string, unknown>
  const laWarnings: string[] = []
  // t116（t109 HINT-ERR-07）：错误码→文案表（键 `kind:code` → 非空字符串；非法项告警并忽略；缺失 = 空表）
  const hintErrors: Record<string, string> = {}
  if (la.hintErrors !== undefined && la.hintErrors !== null) {
    if (typeof la.hintErrors !== 'object' || Array.isArray(la.hintErrors)) {
      laWarnings.push('lineA.hintErrors 非法（应为对象）：已忽略（t116）')
    } else {
      for (const [k, v] of Object.entries(la.hintErrors as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) hintErrors[k] = v.trim()
        else laWarnings.push(`lineA.hintErrors.${k} 非法（应为非空字符串）：已忽略（t116）`)
      }
    }
  }
  const laObj = (k: string): Record<string, unknown> => {
    const v = la[k]
    if (v && typeof v === 'object') return v as Record<string, unknown>
    laWarnings.push(`lineA.${k} 缺失：使用显式 provisional 默认（待 t4 校准）`)
    return {}
  }
  const hitStopRaw = laObj('hitStopRaw')
  const hitstop = laObj('hitstop')
  const decaySwitch = laObj('decaySwitch')
  const floatRandom = laObj('floatRandom')
  const liftUpVz = laObj('liftUpVz')
  const groundBounce = laObj('groundBounce')
  const horizontalBounce = laObj('horizontalBounce')
  const downTicks = laObj('downTicks')
  const specialReaction3 = laObj('specialReaction3')
  const backstep = laObj('backstep')
  const droppedG = laObj('droppedItemGravityPxPerSecSq')
  const projG = laObj('projectileGravityPxPerSecSq')
  const invuln = laObj('invuln')
  const fallbacks = laObj('fallbacks')
  const atkFb = laObj('attackFallbacks')
  // t84/F2（round-7）：t80 两个 opt-in 策略字段必须经真实 profile JSON 路径可达（此前 parsePhysicsProfile 白名单丢弃 → JSON 注入的
  // hitRecoveryPolicy/pushAsidePolicy 解析后为 undefined，只有手工克隆对象才生效）。默认 = 已实证基线（'pc-evidence' 199ms 不消费
  // hitRecovery；'reaction' 不消费 knockbackX，保持 reaction 800/400）；仅显式合法枚举才切换（dungeonEngine 的 resolveT80* 消费）；
  // 缺失 → 默认（兼容旧 profile，不告警）；非法/非字符串 → 告警并取默认。
  const readPolicy = <T extends string>(v: unknown, allowed: readonly T[], d: T, key: string): T => {
    if (v === undefined) return d
    if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T
    laWarnings.push(
      `lineA.${key} 非法（${JSON.stringify(v)}）：使用默认 '${d}'（t84/F2；允许 ${allowed.join(' | ')}；t80 策略 opt-in 仅显式合法值生效）`,
    )
    return d
  }
  const hitRecoveryPolicy = readPolicy<'pc-evidence' | 'web-formula'>(
    la.hitRecoveryPolicy,
    ['pc-evidence', 'web-formula'],
    'pc-evidence',
    'hitRecoveryPolicy',
  )
  const pushAsidePolicy = readPolicy<'reaction' | 'legacy-go-times-3.6'>(
    la.pushAsidePolicy,
    ['reaction', 'legacy-go-times-3.6'],
    'reaction',
    'pushAsidePolicy',
  )
  // t102（t95 §5 B3 / §5 A5，均 [待证]）：玩家连段自造阈值与怪物 AI 冷却自造项的 profile 覆盖。
  // 缺失 → 显式默认（保持现值 165/250；怪物初始冷却与受击冷却默认 0/none）；非法 → 告警并取默认。
  const pcRaw = la.playerCombo && typeof la.playerCombo === 'object' ? (la.playerCombo as Record<string, unknown>) : {}
  const pcNum = (k: string, d: number): number => {
    const v = pcRaw[k]
    if (v === undefined) return d
    if (isNum(v) && v >= 0) return v
    laWarnings.push(`lineA.playerCombo.${k} 非法（${JSON.stringify(v)}）：使用显式默认 ${d}（t102）`)
    return d
  }
  const playerCombo = {
    reattackThresholdMs: pcNum('reattackThresholdMs', 165),
    resetGraceMs: pcNum('resetGraceMs', 250),
    provisional: true,
    source:
      typeof pcRaw.source === 'string'
        ? pcRaw.source
        : 't102（t95 §5 B3，[待证]）：旧 Web 自造连段阈值（可再攻击 phaseMs>=165 基时长、连段窗口容差 250ms）；PC 连段窗口未定位，默认保持现值。',
  }
  const mcRaw = la.monsterCooldown && typeof la.monsterCooldown === 'object' ? (la.monsterCooldown as Record<string, unknown>) : {}
  const mcNum = (k: string, d: number): number => {
    const v = mcRaw[k]
    if (v === undefined) return d
    if (isNum(v) && v >= 0) return v
    laWarnings.push(`lineA.monsterCooldown.${k} 非法（${JSON.stringify(v)}）：使用显式默认 ${d}（t102）`)
    return d
  }
  const monsterCooldown = {
    initialCooldownMs: mcNum('initialCooldownMs', 0),
    initialCooldownStaggerMs: mcNum('initialCooldownStaggerMs', 0),
    hitCooldownMode: readPolicy<'none' | 'hit-delay'>(
      mcRaw.hitCooldownMode,
      ['none', 'hit-delay'],
      'none',
      'monsterCooldown.hitCooldownMode',
    ),
    provisional: true,
    source:
      typeof mcRaw.source === 'string'
        ? mcRaw.source
        : 't102（t95 §3.5/§5 A5，[待证]）：旧 Web 自造初始冷却 650+(i%4)*260 → 默认 0；受击后 max(aiCooldownMs, hit.delayMs) → 默认 none（不消费）；PC 字段/时机未定位。',
  }
  // t111（t96 §4.5#2，[待证]）：城镇门触发 Y 容差（旧 main.ts 硬编码 ±6，自定、无 PVF/C# 出处）。缺失 → 6（保留现状，不告警）；非法 → 告警取 6。
  const ptRaw = la.townPortalTrigger && typeof la.townPortalTrigger === 'object' ? (la.townPortalTrigger as Record<string, unknown>) : {}
  const ptY = (() => {
    const v = ptRaw.yTolerancePx
    if (v === undefined) return 6
    if (isNum(v) && v >= 0) return v
    laWarnings.push(`lineA.townPortalTrigger.yTolerancePx 非法（${JSON.stringify(v)}）：使用显式默认 6（t111）`)
    return 6
  })()
  const townPortalTrigger = {
    yTolerancePx: ptY,
    provisional: true,
    source:
      typeof ptRaw.source === 'string'
        ? ptRaw.source
        : 't111（t96 §4.5#2，[待证]）：旧 main.ts 自定 y±6 触发容差（无 PVF/C# 出处；默认保留 6，可设 0 opt-in）',
  }
  const hb = laObj('hitboxes') as Record<string, unknown>
  const fv = Array.isArray(floatRandom.vertical) ? (floatRandom.vertical as unknown[]) : null
  const fh = Array.isArray(floatRandom.horizontal) ? (floatRandom.horizontal as unknown[]) : null
  const numOr = (v: unknown, d: number, key: string): number => {
    if (isNum(v)) return v
    laWarnings.push(`lineA.${key} 缺失/非法：使用显式 provisional 默认 ${d}`)
    return d
  }
  const readAtkFb = (
    v: unknown,
    d: AttackFallbackEntry,
    key: string,
  ): AttackFallbackEntry => {
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (typeof o.reaction === 'string' && isNum(o.damageBonus) && isNum(o.pushAside) && isNum(o.liftUp)) {
        return { reaction: o.reaction, damageBonus: o.damageBonus, pushAside: o.pushAside, liftUp: o.liftUp }
      }
    }
    laWarnings.push(`lineA.attackFallbacks.${key} 缺失/非法：使用内置显式回退（剑士与 core.json swordman.attacks 同值；枪手为 PVF .atk 实测值）`)
    return { ...d }
  }
  const boxOr = (v: unknown, d: Box3DCfg, key: string): Box3DCfg => {
    if (v && typeof v === 'object') {
      const b = v as Record<string, unknown>
      if (['x', 'y', 'z', 'w', 'h', 'd'].every((k) => isNum(b[k]))) return b as unknown as Box3DCfg
    }
    laWarnings.push(`lineA.${key} 缺失/非法：使用显式 provisional 默认`)
    return { ...d }
  }
  const fallbackA1: Box3DCfg = { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 }
  const fallbackA2: Box3DCfg = { x: 16, y: -16, z: 0, w: 112, h: 32, d: 92 }
  const jumpVzFallback = laObj('jumpVzFallbackPxPerSec')
  const inp = laObj('input')
  const inpKeys = (inp.keys && typeof inp.keys === 'object' ? inp.keys : {}) as Record<string, unknown>
  const keyStr = (v: unknown, d: string): string => (typeof v === 'string' ? v : d)
  const dashKeysRaw = Array.isArray(inpKeys.dashKeys) ? (inpKeys.dashKeys as unknown[]) : ['ShiftLeft', 'ShiftRight']
  const dashKeys = dashKeysRaw.filter((k): k is string => typeof k === 'string')
  const extras: LineAExtras = {
    hitStopRaw: {
      value: numOr(hitStopRaw.value, 60, 'hitStopRaw.value'),
      uncertain: hitStopRaw.uncertain !== false,
      source: typeof hitStopRaw.source === 'string' ? hitStopRaw.source : 'provisional/工具默认 60（待 t4 动态校准）',
    },
    hitstop: {
      ticks: numOr(hitstop.ticks, 0, 'hitstop.ticks'),
      uncertain: hitstop.uncertain !== false,
      source: typeof hitstop.source === 'string' ? hitstop.source : 'provisional/独立顿帧未定位（待 t4 动态校准）',
    },
    decaySwitch: {
      value: decaySwitch.value !== false,
      source: typeof decaySwitch.source === 'string' ? decaySwitch.source : 'CSafeInt(this+0x2494) 位移开关，默认开',
    },
    floatRandom: {
      vertical: fv && fv.length === 2 && fv.every(isNum) ? [fv[0] as number, fv[1] as number] : [0.8, 1.2],
      horizontal: fh && fh.length === 2 && fh.every(isNum) ? [fh[0] as number, fh[1] as number] : [0.9, 1.1],
      enabled: floatRandom.enabled !== false,
      source: typeof floatRandom.source === 'string' ? floatRandom.source : 't1 §6.2 实证区间 0.8~1.2 / 0.9~1.1',
    },
    liftUpVz: {
      scale: numOr(liftUpVz.scale, 1.0, 'liftUpVz.scale'),
      provisional: liftUpVz.provisional !== false,
      source: typeof liftUpVz.source === 'string' ? liftUpVz.source : 'provisional/待 t4：vz = [lift up] × scale',
    },
    groundBounce: {
      enabled: groundBounce.enabled === true,
      factor: numOr(groundBounce.factor, 0.32, 'groundBounce.factor'),
      threshold: numOr(groundBounce.threshold, -180, 'groundBounce.threshold'),
      source: typeof groundBounce.source === 'string' ? groundBounce.source : 'Z 轴落地弹跳无 PC 证据，默认禁用',
    },
    downFriction: numOr(la.downFriction, 0.82, 'downFriction'),
    hitGroundedFriction: numOr(la.hitGroundedFriction, 0.92, 'hitGroundedFriction'),
    droppedItemGravityPxPerSecSq: {
      value: numOr(droppedG.value, 1980, 'droppedItemGravityPxPerSecSq.value'),
      provisional: droppedG.provisional !== false,
      source:
        typeof droppedG.source === 'string'
          ? droppedG.source
          : 'provisional：旧 TS 掉落物重力 0.55 px/tick²（×60²=1980 px/s²），无 PC 证据',
    },
    projectileGravityPxPerSecSq: {
      stinger: numOr(projG.stinger, 900, 'projectileGravityPxPerSecSq.stinger'),
      grenade: numOr(projG.grenade, 1512, 'projectileGravityPxPerSecSq.grenade'),
      provisional: projG.provisional !== false,
      source:
        typeof projG.source === 'string'
          ? projG.source
          : 'provisional：旧 TS 投掷物重力 stinger 0.25 / grenade 0.42 px/tick²（×60²）',
    },
    invuln: {
      onCharacterLiveMs: numOr(invuln.onCharacterLiveMs, 2000, 'invuln.onCharacterLiveMs'),
      grabMs: numOr(invuln.grabMs, 1500, 'invuln.grabMs'),
      grabLoopMs: numOr(invuln.grabLoopMs, 1300, 'invuln.grabLoopMs'),
      monsterHitMs: numOr(invuln.monsterHitMs, 650, 'invuln.monsterHitMs'),
      provisional: invuln.provisional !== false,
      source:
        typeof invuln.source === 'string'
          ? invuln.source
          : 'provisional：旧 TS 硬编码无敌毫秒值（2000/1500/1300/650），无 PC 证据',
    },
    fallbacks: {
      hitRecoveryMs: numOr(fallbacks.hitRecoveryMs, 500, 'fallbacks.hitRecoveryMs'),
      hitstunAfterHitMs: numOr(fallbacks.hitstunAfterHitMs, 320, 'fallbacks.hitstunAfterHitMs'),
      source:
        typeof fallbacks.source === 'string'
          ? fallbacks.source
          : '旧 TS 兜底值：hitRecoveryMs 500、hitstunAfterHitMs 320（无 PC 证据，待 t4/t20 校准）',
    },
    attackFallbacks: {
      attack1: readAtkFb(atkFb.attack1, { reaction: 'damage', damageBonus: -15, pushAside: 30, liftUp: 30 }, 'attack1'),
      attack2: readAtkFb(atkFb.attack2, { reaction: 'damage', damageBonus: 0, pushAside: 30, liftUp: 0 }, 'attack2'),
      attack3: readAtkFb(atkFb.attack3, { reaction: 'down', damageBonus: 20, pushAside: 40, liftUp: 300 }, 'attack3'),
      gunner: (() => {
        const g = atkFb.gunner && typeof atkFb.gunner === 'object' ? (atkFb.gunner as Record<string, unknown>) : null
        if (!g) laWarnings.push('lineA.attackFallbacks.gunner 缺失/非法：使用 PVF .atk 实测的显式回退')
        const go2 = g ?? {}
        return {
          attack1: readAtkFb(go2.attack1, { reaction: 'down', damageBonus: -30, pushAside: 150, liftUp: 100 }, 'gunner.attack1'),
          attack2: readAtkFb(go2.attack2, { reaction: 'down', damageBonus: -20, pushAside: 150, liftUp: 100 }, 'gunner.attack2'),
          attack3: readAtkFb(go2.attack3, { reaction: 'down', damageBonus: 0, pushAside: 200, liftUp: 200 }, 'gunner.attack3'),
        }
      })(),
      source:
        typeof atkFb.source === 'string'
          ? atkFb.source
          : '线 A 显式回退表：剑士与 core.json swordman.attacks 同值、枪手取 A12 PVF .atk 实测值（attack3 无该文件，取手炮子弹 jumpbullethandcannon.atk）；.atk 未就绪时使用并告警',
    },
    horizontalBounce: {
      enabledOnLand: horizontalBounce.enabledOnLand !== false,
      provisional: horizontalBounce.provisional !== false,
      source:
        typeof horizontalBounce.source === 'string'
          ? horizontalBounce.source
          : 't1 §7：vx = trunc(vx × bounceFactor)（X 轴）；触发条件近似，provisional',
    },
    downTicks: {
      value: numOr(downTicks.value, 42, 'downTicks.value'),
      provisional: downTicks.provisional !== false,
      source: typeof downTicks.source === 'string' ? downTicks.source : 'provisional/旧值，待校准',
    },
    specialReaction3: {
      enabled: specialReaction3.enabled === true,
      source:
        typeof specialReaction3.source === 'string'
          ? specialReaction3.source
          : 'sub_56CE30 未反编译：缺省不启用并告警',
    },
    jumpVzFallbackPxPerSec: {
      value: numOr(jumpVzFallback.value, 430, 'jumpVzFallbackPxPerSec.value'),
      provisional: jumpVzFallback.provisional !== false,
      source:
        typeof jumpVzFallback.source === 'string'
          ? jumpVzFallback.source
          : 'provisional：[jump power] 取不到时的缺省 430（待 t4 动态校准）',
    },
    input: {
      dashTapWindowFrames: numOr(inp.dashTapWindowFrames, 16, 'input.dashTapWindowFrames'),
      keys: {
        left: keyStr(inpKeys.left, 'ArrowLeft'),
        right: keyStr(inpKeys.right, 'ArrowRight'),
        up: keyStr(inpKeys.up, 'ArrowUp'),
        down: keyStr(inpKeys.down, 'ArrowDown'),
        jump: keyStr(inpKeys.jump, 'KeyC'),
        attack: keyStr(inpKeys.attack, 'KeyX'),
        skill1: keyStr(inpKeys.skill1, 'KeyZ'),
        dashKeys: dashKeys.length > 0 ? dashKeys : ['ShiftLeft', 'ShiftRight'],
      },
      source: typeof inp.source === 'string' ? inp.source : '旧 TS input.ts 键位外置（MOVE-07 P1，待 t4 校准）',
    },
    actionWalkSpeedFactor: numOr(la.actionWalkSpeedFactor, 0.78, 'actionWalkSpeedFactor'),
    backstep: {
      recoilVxPerTick: numOr(backstep.recoilVxPerTick, 4.4, 'backstep.recoilVxPerTick'),
      vzPerTick: numOr(backstep.vzPerTick, 4.2, 'backstep.vzPerTick'),
      note: typeof backstep.note === 'string' ? backstep.note : 'provisional/技能 #169 后跳旧值',
    },
    hitboxes: {
      playerAttackDepth: numOr(hb.playerAttackDepth, 92, 'hitboxes.playerAttackDepth'),
      playerAttackZMin: numOr(hb.playerAttackZMin, 0, 'hitboxes.playerAttackZMin'),
      mobHurtHeightDefault: numOr(hb.mobHurtHeightDefault, 76, 'hitboxes.mobHurtHeightDefault'),
      mobHurtHeightDown: numOr(hb.mobHurtHeightDown, 28, 'hitboxes.mobHurtHeightDown'),
      playerHurtHalfW: numOr(hb.playerHurtHalfW, 22, 'hitboxes.playerHurtHalfW'),
      playerHurtHalfH: numOr(hb.playerHurtHalfH, 16, 'hitboxes.playerHurtHalfH'),
      playerHurtHeight: numOr(hb.playerHurtHeight, 92, 'hitboxes.playerHurtHeight'),
      mobHurtHalfW: numOr(hb.mobHurtHalfW, 22, 'hitboxes.mobHurtHalfW'),
      mobHurtHalfH: numOr(hb.mobHurtHalfH, 16, 'hitboxes.mobHurtHalfH'),
      playerAttack1Fallback: boxOr(hb.playerAttack1Fallback, fallbackA1, 'hitboxes.playerAttack1Fallback'),
      playerAttack2Fallback: boxOr(hb.playerAttack2Fallback, fallbackA2, 'hitboxes.playerAttack2Fallback'),
      // t65/B-10：帧窗 [2,5] 为旧 Go sim.go 硬编码（provisional）；缺省即 2..5（可经 lineA.hitboxes.playerAttackFrameWindow 覆盖）。
      playerAttackFrameWindow: (() => {
        const w = hb.playerAttackFrameWindow
        if (Array.isArray(w) && w.length === 2 && w.every(isNum) && w[0] >= 0 && w[1] >= w[0]) return [Math.floor(w[0]), Math.floor(w[1])] as [number, number]
        return [2, 5] as [number, number]
      })(),
      source: typeof hb.source === 'string' ? hb.source : 'provisional 可配置 hitbox 表',
    },
    // t84/F2：策略字段（默认=已实证基线；仅显式合法 opt-in 才切换；不是 provisional 数值项，不进 lineAProvisional 清单）
    hitRecoveryPolicy,
    pushAsidePolicy,
    // t102：玩家连段阈值 / 怪物 AI 冷却自造项（[待证]，显式默认或 0）
    playerCombo,
    monsterCooldown,
    // t111：城镇门触发 Y 容差（[待证]，默认 6；可设 0）
    townPortalTrigger,
    // t116：错误码→提示文案表（profile 覆盖；缺省 = errorText 内置默认）
    hintErrors,
  }
  // t65/B-10：playerAttack1/2Fallback 与帧窗 2..5（旧 Go sim.go，provisional）由 collectLineAProvisionalItems 逐项输出
  // （在下方 profile 构造后并入 warnings）；供 t66 消费点（dungeonEngine 普攻 fallback 框分支）经 warnOnce 去重输出。
  warnings.push(...laWarnings)

  const profile: PhysicsProfile = {
    profileId,
    status: typeof raw.status === 'string' ? raw.status : 'unknown',
    tickHz: e.tickHz as number,
    movement: {
      walk,
      dash,
      airYDivisor: mv.airYDivisor as number,
      dashJumpX: mv.dashJumpX as number,
      speedRateScale: mv.speedRateScale as number,
      speedRateMax: mv.speedRateMax as number,
    },
    physics: { gravity: ph.gravity as number, jumpVzFromPvf: ph.jumpVzFromPvf as boolean },
    hit: {
      recoveryMax,
      delayMaxMs,
      delayMinMs,
      standUpInvincibleMs,
      knockbackDefault: hit.knockbackDefault as number,
      knockbackHeavy: hit.knockbackHeavy as number,
      hitstopScaleMs: hit.hitstopScaleMs as number,
      knockbackDecelPerMs: hit.knockbackDecelPerMs as number,
      bounceFactor: hit.bounceFactor as number,
    },
    lineA: extras,
    warnings,
  }
  // t65/B-02/B-03/B-10：lineA provisional/uncertain 项逐项可见清单（含 uncertain 标记、source、登记键）；
  // 去重后并入 warnings（profile.warnings 与 warnings 同一数组），同时挂在 profile.lineAProvisional 供 t66 运行时 warnOnce。
  const provisionalItems = collectLineAProvisionalItems(profile)
  profile.lineAProvisional = provisionalItems
  for (const item of provisionalItems) {
    if (!warnings.includes(item.warning)) warnings.push(item.warning)
  }
  return { profile, mode: 'exact', warnings }
}

const PROFILES: Record<string, { profile: unknown; lineA?: unknown }> = {
  ch12: { profile: ch12Profile, lineA: ch12LineA },
  ch5: { profile: ch5Profile },
}

/**
 * 按版本来取物理 profile（profileId 用 t6 的 ch12/ch5，不是 a12）。
 * 未知版本 → null（rejected）；engine=null → null（pvf-only）；均不得套用 A12 常量。
 */
export function loadPhysicsProfileDetailed(profileId: string): PhysicsLoadResult {
  const entry = PROFILES[profileId]
  if (!entry) {
    return { profile: null, mode: 'rejected', warnings: [`未知版本 ${profileId}：未识别客户端版本，拒绝进入依赖引擎常量的玩法（不套用 A12 常量）`] }
  }
  const res = parsePhysicsProfile(entry.profile, entry.lineA)
  return { profile: res.profile, mode: res.profile ? 'exact' : 'pvf-only', warnings: res.warnings }
}

export function loadPhysicsProfile(versionId: string): PhysicsProfile | null {
  return loadPhysicsProfileDetailed(versionId).profile
}

/**
 * 运行时注册版本档案（t41/R1-A6）：供 t24 注入实测后的 ch5 等外置 profile JSON。
 * 注入后 loadPhysicsProfileDetailed(profileId) 即按同一 parsePhysicsProfile 解析；未知版本仍返回 null（pvf-only），
 * 不会静默回退到 ch12。
 */
export function registerPhysicsProfile(profileId: string, profileJson: unknown, lineAJson?: unknown): void {
  PROFILES[profileId] = { profile: profileJson, lineA: lineAJson }
}

/** /api/update/manifest 的最小形状（版本身份只读 files[] 的 Script.pvf 与 DNF.exe/DNF_test.exe 的 sha256/size）。 */
export interface UpdateManifestLike {
  version?: string | null
  files?: Array<{ path?: string; size?: number; sha256?: string }> | null
}

export interface PhysicsVersionResolveOptions {
  /** PVF 结构校验结果（drifted/compatible 必需；由 pvfStructureProbe 用真实 PVF 头/目录/文本观测得出）。 */
  structure?: VersionStructureCheck | null
  /** 真实 PVF 观测材料（不含 expected）：提供时按每个候选档案自身的 lists/ruleFiles/formatVersion 期望分别评估结构校验。 */
  structureMaterials?: PvfStructureMaterials | null
  /** 结构探针得到的软指纹（scriptVersion 等），供 drifted 证据判定。 */
  scriptVersion?: string | null
  /** 结构探针得到的 PVF 观测（entries/legacyXor/header），供 drifted 证据判定。 */
  pvfExtra?: { entries?: number; legacyXor?: boolean; header?: Record<string, unknown> | null } | null
}

/**
 * 真实 PVF 结构观测材料（R2-A1）：由 pvfStructureProbe 读取 Script.pvf 头/目录树/关键文本得到，
 * 不含 expected 期望值——expected 按每个候选档案的 pvf.lists / pvf.ruleFiles 评估。
 */
export type PvfStructureMaterials = Omit<
  PvfStructureObservation,
  'expectedLists' | 'expectedRuleFiles' | 'expectedFormatVersion'
>

const MATCH_RANK: Record<string, number> = { exact: 3, drifted: 2, compatible: 1, unknown: 0 }

/** 版本识别结论（R2-A1）：profileId/matched/mode 来自 data-pvf resolveVersionProfile；manifestVersion 仅诊断。 */
export interface PhysicsVersionResolution {
  profileId: string | null
  matched: 'exact' | 'drifted' | 'compatible' | 'unknown'
  mode: 'exact' | 'drifted' | 'compatible' | 'pvf-only' | 'rejected'
  engineConstantsAllowed: boolean
  warnings: string[]
  pvfSha256: string | null
  pvfSize: number | null
  exeFile: string | null
  exeSha256: string | null
  /** 清单摘要：只作诊断/缓存键（不是版本身份；任何目录文件变化都会改它）。 */
  manifestVersion: string | null
}

/** 物理层候选版本档案：来自 PROFILES（包含 registerPhysicsProfile 注入的档案），每个都是 version-profile JSON。 */
function physicsVersionCandidates(): VersionProfileLike[] {
  const out: VersionProfileLike[] = []
  for (const id of Object.keys(PROFILES)) {
    const p = PROFILES[id].profile as VersionProfileLike | null
    if (p && typeof p === 'object' && (p as unknown as { detect?: unknown }).detect) out.push(p)
  }
  return out
}

/**
 * 内容指纹版本识别（t46/R2-A1）：用 t13 的 fingerprintFromManifest + resolveVersionProfile 规则，
 * 以 detect.pvf.sha256/size + detect.exe.sha256 匹配；manifestVersion 只作诊断/缓存键，不参与匹配。
 * - exact：PVF sha+size 与 exe sha 全等（无需结构校验）；
 * - drifted：PVF sha 漂移 + 结构校验通过 + driftPolicy 允许 + 证据充分（需提供 structure/pvfExtra）；
 * - compatible：exe sha 命中且结构校验通过（engine=null → pvf-only，如 ch5）；
 * - unknown → rejected。drifted/compatible 均带告警。
 */
export function resolvePhysicsVersion(manifest: UpdateManifestLike, opts: PhysicsVersionResolveOptions = {}): PhysicsVersionResolution {
  const manifestArg = {
    version: manifest?.version ?? undefined,
    files: Array.isArray(manifest?.files) ? (manifest.files as Array<{ path: string; size?: number; sha256?: string }>) : [],
  }
  const buildExtra = (structure: VersionStructureCheck | null | undefined, scriptVersion: string | null | undefined, pvfObs: PhysicsVersionResolveOptions['pvfExtra']): Partial<ContentVersionFingerprint> => {
    const extra: Partial<ContentVersionFingerprint> = {}
    if (structure) extra.structure = structure
    if (typeof scriptVersion === 'string' && scriptVersion) extra.scriptVersion = scriptVersion
    if (pvfObs && typeof pvfObs === 'object') {
      const pe: NonNullable<ContentVersionFingerprint['pvf']> = {}
      if (typeof pvfObs.entries === 'number') pe.entries = pvfObs.entries
      if (typeof pvfObs.legacyXor === 'boolean') pe.legacyXor = pvfObs.legacyXor
      if (pvfObs.header && typeof pvfObs.header === 'object') pe.header = pvfObs.header as never
      extra.pvf = pe
    }
    return extra
  }
  const candidates = physicsVersionCandidates()
  let fp: ContentVersionFingerprint
  let res: VersionResolution
  const m = opts.structureMaterials
  if (m && typeof m === 'object' && candidates.length > 0) {
    // 按候选逐一评估：每个档案用自己的 lists/ruleFiles/formatVersion 期望（ch12 与 ch5 期望不同）；
    // 结构校验结果 + 观测软指纹只作为该候选的指纹输入；选 matched 最具体者（exact > drifted > compatible）。
    let best: { res: VersionResolution; fp: ContentVersionFingerprint } | null = null
    const allWarnings: string[] = []
    for (const cand of candidates) {
      let check: VersionStructureCheck | null = null
      let sv: string | null = opts.scriptVersion ?? null
      try {
        const ev = evaluatePvfStructure({
          ...m,
          expectedLists: cand.pvf?.lists ?? {},
          expectedRuleFiles: cand.pvf?.ruleFiles ?? [],
          expectedFormatVersion: cand.detect?.pvf?.header?.formatVersion,
        })
        check = ev.check
        if (ev.scriptVersion) sv = ev.scriptVersion
      } catch (err) {
        allWarnings.push(`[${cand.profileId}] PVF 结构评估异常：${err instanceof Error ? err.message : String(err)}`)
      }
      const obs: PhysicsVersionResolveOptions['pvfExtra'] = {
        legacyXor: m.legacyXor,
        header: m.header
          ? {
              guidLen: m.header.guidLen,
              formatVersion: m.header.formatVersion,
              treeLength: m.header.treeLength,
              treeKey: m.header.treeKey,
              fileCount: m.header.fileCount,
              bodyBase: m.header.bodyBase,
            }
          : null,
      }
      const fpI = fingerprintFromManifest(manifestArg, buildExtra(check, sv, obs))
      const resI = resolveVersionProfile(fpI, { profiles: [cand] })
      for (const w of resI.warnings) allWarnings.push(w)
      if (!best || MATCH_RANK[resI.matched] > MATCH_RANK[best.res.matched]) best = { res: resI, fp: fpI }
    }
    if (best) {
      res = best.res
      fp = best.fp
      const rel = res.warnings
      res = { ...res, warnings: Array.from(new Set([...rel, ...allWarnings])) }
    } else {
      fp = fingerprintFromManifest(manifestArg, buildExtra(opts.structure, opts.scriptVersion, opts.pvfExtra))
      res = resolveVersionProfile(fp, { profiles: candidates })
    }
  } else {
    fp = fingerprintFromManifest(manifestArg, buildExtra(opts.structure, opts.scriptVersion, opts.pvfExtra))
    res = resolveVersionProfile(fp, candidates.length > 0 ? { profiles: candidates } : {})
  }
  const warnings = [...res.warnings]
  const mv = fp.manifestVersion ?? null
  const prof = res.profile
  if (prof && mv && typeof prof.detect?.manifestVersion === 'string' && prof.detect.manifestVersion && mv !== prof.detect.manifestVersion) {
    warnings.push(
      `[${prof.profileId}] manifestVersion 变化（档案采集 ${prof.detect.manifestVersion} → 当前 ${mv}）：仅作诊断/缓存键，不参与版本身份；PVF/exe 内容指纹仍判 ${res.matched}`,
    )
  }
  return {
    profileId: res.mode === 'rejected' ? null : res.profileId,
    matched: res.matched,
    mode: res.mode,
    engineConstantsAllowed: res.engineConstantsAllowed,
    warnings: Array.from(new Set(warnings)),
    pvfSha256: fp.pvf?.sha256 ?? null,
    pvfSize: typeof fp.pvf?.size === 'number' ? fp.pvf.size : null,
    exeFile: fp.exe?.file ?? null,
    exeSha256: fp.exe?.sha256 ?? null,
    manifestVersion: mv,
  }
}

/**
 * 便捷：返回 profileId（rejected → null；pvf-only 的 ch5 仍返回 'ch5'，由调用方按 mode 处理）。
 * 旧 API（manifestVersion + exe 文件名）已废弃：manifestVersion 不是版本身份（R2-A1）。
 */
export function identifyPhysicsProfileId(manifest: UpdateManifestLike, opts: PhysicsVersionResolveOptions = {}): string | null {
  const r = resolvePhysicsVersion(manifest, opts)
  return r.mode === 'rejected' ? null : r.profileId
}

/**
 * 普攻 `.atk` 路径（R1-A2/R2-A2 共享）：character/<class>/(at)attackinfo/attackN.atk。
 * 目录优先由 body 层 layerDir（.../animation|atanimation）推导，缺 rig 时按 job 表回退。
 * 枪手 job 2/5 的 attack3 没有 attack3.atk（A12 PVF 实测）：手炮用 passiveobject 的 jumpbullethandcannon.atk，
 * 其它武器交给 empty（→ 显式回退表，登记 §9#19）。
 */
export function basicAttackAtkPathFor(
  job: number,
  bodyLayerDir: string | null | undefined,
  key: 'attack1' | 'attack2' | 'attack3',
  weaponKey?: string | null,
): string {
  const JOB_DIR: Record<number, string> = {
    0: 'character/swordman/attackinfo',
    1: 'character/fighter/attackinfo',
    2: 'character/gunner/attackinfo',
    3: 'character/mage/attackinfo',
    4: 'character/priest/attackinfo',
    5: 'character/gunner/atattackinfo',
    6: 'character/thief/attackinfo',
    7: 'character/fighter/atattackinfo',
  }
  const ld = typeof bodyLayerDir === 'string' ? bodyLayerDir : ''
  if ((job === 2 || job === 5) && key === 'attack3') {
    const wk = typeof weaponKey === 'string' ? weaponKey : 'hcan'
    return wk.includes('hcan') ? 'passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk' : ''
  }
  let dir = JOB_DIR[job]
  if (/\/atanimation$/i.test(ld)) dir = ld.replace(/atanimation$/i, 'atattackinfo')
  else if (/\/animation$/i.test(ld)) dir = ld.replace(/animation$/i, 'attackinfo')
  return dir ? `${dir}/${key}.atk` : ''
}

/**
 * 普攻命中参数（R2-A2/R2-A3）：`.atk` 就绪时取 PVF 的 damageReaction / liftUp(px/s) / damageBonus / pushAside；
 * 未就绪（atk=null）时取 `fallbacks` 的显式回退条目并标记 source='fallback'（调用方负责 console.warn 去重）。
 * 剑士回退条目为顶层 attack1..3；枪手为 gunner.attack1..3。
 */
export function resolveBasicAttackHit(input: {
  key: 'attack1' | 'attack2' | 'attack3'
  isGunner: boolean
  atkPath: string
  atk: BasicAttackAtkFields | null
  fallbacks: PhysicsProfile['lineA']['attackFallbacks']
}): BasicAttackHit {
  const entry = input.isGunner ? input.fallbacks.gunner[input.key] : input.fallbacks[input.key]
  const fbKey = input.isGunner ? `gunner.${input.key}` : input.key
  const normReaction = (s: string): BasicAttackReaction =>
    s === 'down' || s === 'none' || s === 'damage except human' ? s : 'damage'
  if (input.atk) {
    return {
      key: input.key,
      atkPath: input.atkPath,
      fbKey,
      reaction: input.atk.damageReaction,
      liftUpPxPerSec: input.atk.liftUp,
      damageBonus: typeof input.atk.damageBonus === 'number' ? input.atk.damageBonus : 0,
      pushAside: input.atk.pushAside,
      source: 'atk',
    }
  }
  return {
    key: input.key,
    atkPath: input.atkPath,
    fbKey,
    reaction: normReaction(entry.reaction),
    liftUpPxPerSec: entry.liftUp,
    damageBonus: entry.damageBonus,
    pushAside: entry.pushAside,
    source: 'fallback',
  }
}

/**
 * TS 普攻伤害合成（R2-A7）：baseAtk × 连段倍率 × (1 + [damage bonus]/100)。
 * 说明：百分比乘区是 TS 既有实现（t2 §2.4 百分比语义，确定度中），**不是 A12 实证**；
 * Go 内核 core/sim 的 applyPlayerHit 为 baseDmg + DamageBonus + RNG(0..14) 的加法简化式。
 * 两内核当前未统一，对照用例见 tests/physics（R2-A7）与 docs/impl/line-a-physics.md §9#17/#21，统一归线 B/t20。
 */
export function composeBasicAttackDamageTs(baseAtk: number, mult: number, damageBonus: number): number {
  return Math.max(1, Math.round(baseAtk * mult * (1 + damageBonus / 100)))
}

/** 默认档案（构建期以 ch12 档案静态导入；不传 profile 注入时使用）。 */
export const DEFAULT_PHYSICS_PROFILE: PhysicsProfile = (() => {
  const res = parsePhysicsProfile(ch12Profile, ch12LineA)
  if (!res.profile) throw new Error(`ch12 profile 解析失败：${res.warnings.join('; ')}`)
  return res.profile
})()

// ============================================================================
// 纯物理公式（全部为纯函数，供 Go 侧镜像实现与单测对拍；无 DOM 依赖）
// ============================================================================

/** 与 JS Math.trunc 一致（向零截断）。 */
export function trunc(x: number): number {
  return Math.trunc(x)
}

/** 与 Go int32 截断除法一致（向零截断）；除零返回 0；规范化 -0（Go 整数无负零，保证跨内核一致）。 */
export function intDivTrunc(a: number, b: number): number {
  if (b === 0) return 0
  const r = Math.trunc(a / b)
  return r === 0 ? 0 : r
}

/**
 * 层 A：getMoveSpeedRate（0x51B3E0 25 槽累加；基类虚槽桩恒 1.0）。
 * rate = 1.0 + Σ slots[axis][i]（i<25）。不做上限 clamp（speedRateMax 仅保留字段）。
 * 本轮 25 槽来源未追（t1 §11#5）：slots 默认为空 → rate=1.0。
 */
export function getMoveSpeedRate(slotsByAxis: number[][] | null, axis: number): number {
  if (axis > 1) return 1.0
  let rate = 1.0
  const slots = slotsByAxis?.[axis]
  if (!slots) return rate
  for (let i = 0; i < 25 && i < slots.length; i++) {
    const s = slots[i]
    if (Number.isFinite(s)) rate += s
  }
  return rate
}

/**
 * 层 B：角色移速属性千分比 → 倍率 s = attr * speedRateScale（0x505580，0.001）。
 * attr 为 0 或非有限数时不缩放（s=1.0）。attr 正常值 850 → 0.85。
 */
export function moveAttrScale(attrMoveSpeed: number, speedRateScale: number): number {
  if (!Number.isFinite(attrMoveSpeed) || attrMoveSpeed <= 0) return 1.0
  return attrMoveSpeed * speedRateScale
}

/**
 * 两段缩放后的速度（px/s）：v = base * rate(axis) * s。
 * 方向/斜向已在 base 中按轴取表。
 */
export function moveSpeedPxPerSec(base: number, rate: number, attrScale: number): number {
  return base * rate * attrScale
}

export type MoveMode = 'walk' | 'dash' | 'air' | 'dashJump'

export interface MoveDirInput {
  dx: number // -1/0/1
  dy: number // -1/0/1
  mode: MoveMode
}

export interface MoveVelocityResult {
  vx: number // px/s（带方向）
  vy: number // px/s（带方向）
}

/**
 * 按 PC 表取轴速度（t1 §0/§2/§3）：
 * - walk: X=143/斜 119、Y=114/斜 95；dash: 286/238、136/114；air（普通跳空中）: X 仍行走表、Y=114>>1=57、95>>1=47；dashJump: X=286、Y=0。
 * - 斜向 = dx≠0 且 dy≠0：X 用 xSlant、Y 用 ySlant（按轴取表，不是 ×0.707）。
 * - rate0/rate1 为两轴 getMoveSpeedRate；attrScale 为层 B 倍率。
 */
export function computeMoveVelocity(p: PhysicsProfile, input: MoveDirInput, rate0: number, rate1: number, attrScale: number): MoveVelocityResult {
  const { dx, dy, mode } = input
  const { walk, dash, airYDivisor, dashJumpX } = p.movement
  const slant = dx !== 0 && dy !== 0
  let baseX = 0
  let baseY = 0
  if (mode === 'dashJump') {
    baseX = dashJumpX
    baseY = 0
  } else if (mode === 'air') {
    // PC：X 与行走表相同（不折半）；Y = walkY >> 1（正数 sar 1 = floor）。
    baseX = slant ? walk.xSlant : walk.x
    const airY = Math.floor(walk.y / airYDivisor)
    const airYSlant = Math.floor(walk.ySlant / airYDivisor)
    baseY = slant ? airYSlant : airY
  } else {
    const tbl = mode === 'dash' ? dash : walk
    baseX = slant ? tbl.xSlant : tbl.x
    baseY = slant ? tbl.ySlant : tbl.y
  }
  const vx = dx !== 0 ? dx * moveSpeedPxPerSec(baseX, rate0, attrScale) : 0
  const vy = dy !== 0 ? dy * moveSpeedPxPerSec(baseY, rate1, attrScale) : 0
  return { vx, vy }
}

/**
 * t100（t93 §5.1 方案 A；用户 2027-01-02 03:43 实测「城镇双击方向键 PC 不加速」）：城镇移动不消费 INPUT.DASH。
 * 证据：PC 行走/奔跑同属 CCharacter 速度体系（walk 143/119/114/95、dash 286/238/136/114 在同一动作代码被乘），
 * 静态无「城镇禁用 dash」分支，由上层状态机/输入层决定不进入 dash 态；用户实测城镇双击不加速 → 城镇恒按 walk 表止血。
 * 副本 dash 路径（dungeonEngine）与 input.ts 的双击/Shift→INPUT.DASH 保持（t97 再实测真实键位/窗口）。
 * 说明：这是引擎内常量而非 profile JSON 字段（避免跨 types/JSON/Go 副本/profileData/schema/一致性测试同步）；
 * 若后续 t97 证实 PC 城镇可奔跑，可把本常量（或 resolveTownDashing 的 townDashEnabled）升级为 profile 开关。
 */
export const TOWN_DASH_ENABLED = false

/**
 * t100：城镇 stepTown 是否进入 dash（纯函数，可单测）。
 * 默认 TOWN_DASH_ENABLED=false → 恒返回 false（城镇按 walk 表；双击/Shift 均不加速）。townDashEnabled=true 仅作显式 opt-in（调试/后续实证）。
 */
export function resolveTownDashing(input: { isMoving: boolean; dashHeld: boolean; townDashEnabled?: boolean }): boolean {
  const enabled = input.townDashEnabled ?? TOWN_DASH_ENABLED
  return enabled && input.isMoving && input.dashHeld
}

/** PC 输入方向到水平朝向：dx>0 → 1，dx<0 → -1；dx=0 保持 facing。 */
export function facingFromDx(dx: number, prevFacing: number): number {
  if (dx > 0) return 1
  if (dx < 0) return -1
  return prevFacing
}

/** [damage reaction] → v2[2]（CAttackInfo+236，t2 §2.2）：none=0/damage=1/down=2/damage except human=3。 */
export function reactionClass(reaction: string | undefined | null): number {
  const r = (reaction ?? '').trim().toLowerCase()
  if (r === 'damage') return 1
  if (r === 'down') return 2
  if (r === 'damage except human') return 3
  if (r === 'none') return 0
  return 0
}

export type HitMode = 'pve' | 'pvp'

export interface HitParamsInput {
  /** v2[2]：0 none / 1 damage / 2 down / 3 damage except human（-1 特殊：0 速度、30ms，不来自 .atk 映射）。 */
  reactionClass: number
  /** v2[3]：非 0 → 禁止位移（速度 0、delay 0，走 else 分支）。 */
  forceZeroMove?: number
  /** v2[4]：受击时间基准原始值（千分比样值），s = v2[4] * 0.01。A12 无 PVF 实证字段，暂用 profile hitStopRaw。 */
  hitStopRaw: number
  /** v2[5]：hit recovery 修正项（受击者 hit recovery）。 */
  hitRecovery: number
  /** v2[6]：显式延迟（ms），非 0 时直接覆盖 delay。 */
  explicitDelayMs?: number
  /** 受击者当前 reaction 标记（-1 特殊；仅供内部映射；.atk 不直接产生 -1）。 */
  reactionMarker?: number
  mode: HitMode
}

export interface HitResult {
  /** v2[0]：受击初速 px/s（带方向符号由调用方赋）。 */
  speed: number
  /** 返回的 delay（ms）：硬直/滑行总时长。 */
  delayMs: number
  /** v2[1]：线性减速度 px/s²（负），delay==0 时为 0。 */
  accel: number
  /** 位移开关 CSafeInt(this+0x2494)：0 时速度/加速度清零。 */
  decayEnabled: boolean
  /** 命中分支名（调试/文档）。 */
  branch: 'reaction1' | 'reaction2' | 'else-zero' | 'else-minus1' | 'else-base'
  /** reaction==3 且未启用 specialReaction3 时告警。 */
  warnings: string[]
}

/**
 * sub_5062F0（0x5062F0，t1 §5.2）完整分支：
 *   s = v2[4] * 0.01
 *   v2[2]==1 → speed=800, delay=trunc(s*333)
 *   v2[2]==2 → speed=400, delay=trunc(s*333)
 *   否则：v2[3]!=0 → 0/0；v2[2]==-1 → 0/30；否则 base=400/150，若 v2[6]!=0 → delay=v2[6]，
 *         否则 rec = hitRecovery、dmin/dmax/rmax 取 mode 值，interp = max(rmax,1) 下 (rmax-rec)*(dmax-dmin)/max(rmax,1)（≤0 归 0），
 *         interpDelay = trunc((dmin + interp) * s)，delay = min(base, interpDelay)
 *   delay 后：decay 开关开 → accel = (delay!=0) ? -1000*speed/delay 的整数截断 : 0；关 → speed=0; accel=0
 *   v2[2]==3 → sub_56CE30(v2[7], v2[1]) 未反编译：缺省不启用 specialReaction3 时按 else 分支并告警。
 */
export function computeHitReaction(p: PhysicsProfile, input: HitParamsInput): HitResult {
  const warnings: string[] = []
  const h = p.hit
  const cls = input.reactionClass
  const explicit = input.explicitDelayMs ?? 0
  const s = input.hitStopRaw * 0.01
  let speed = h.knockbackDefault
  let delay = 0
  let branch: HitResult['branch'] = 'else-base'

  if (cls === 1) {
    speed = h.knockbackHeavy
    delay = trunc(s * h.hitstopScaleMs)
    branch = 'reaction1'
  } else if (cls === 2) {
    speed = h.knockbackDefault
    delay = trunc(s * h.hitstopScaleMs)
    branch = 'reaction2'
  } else {
    // else 分支（none=0 / damage except human=3 / 其它）
    if (cls === 3) {
      warnings.push(
        p.lineA.specialReaction3.enabled
          ? 'reaction=3 (damage except human)：specialReaction3 启用但 sub_56CE30 未反编译，仍按 else 分支计算'
          : 'reaction=3 (damage except human)：sub_56CE30 未反编译，specialReaction3 缺省未启用，按 else 分支计算并告警（provisional）',
      )
    }
    if ((input.forceZeroMove ?? 0) !== 0) {
      speed = 0
      delay = 0
      branch = 'else-zero'
    } else if ((input.reactionMarker ?? 0) === -1) {
      speed = 0
      delay = 30
      branch = 'else-minus1'
    } else {
      speed = h.knockbackDefault
      const base = 150
      if (explicit !== 0) {
        delay = explicit
      } else {
        const mode = input.mode === 'pvp' ? 'pvp' : 'pve'
        const dmin = mode === 'pvp' ? h.delayMinMs.pvp : h.delayMinMs.pve
        const dmax = mode === 'pvp' ? h.delayMaxMs.pvp : h.delayMaxMs.pve
        const rmax = mode === 'pvp' ? h.recoveryMax.pvp : h.recoveryMax.pve
        const rec = input.hitRecovery
        const denom = Math.max(rmax, 1)
        const num = (rmax - rec) * (dmax - dmin)
        const interp = num / denom <= 0 ? 0 : num / denom
        const interpDelay = trunc((dmin + interp) * s)
        delay = Math.min(base, interpDelay)
      }
      branch = 'else-base'
    }
  }

  let accel = 0
  const decayEnabled = p.lineA.decaySwitch.value
  if (decayEnabled) {
    accel = delay !== 0 ? intDivTrunc(-h.knockbackDecelPerMs * speed, delay) : 0
  } else {
    speed = 0
    accel = 0
  }
  return { speed, delayMs: delay, accel, decayEnabled, branch, warnings }
}

/** X 轴水平反弹：vx = trunc(vx × bounceFactor)（0x5075B8，A12 -0.2）；规范化 -0（vx=0 时 Go 为 0）。 */
export function bounceHorizontal(vx: number, bounceFactor: number): number {
  const r = trunc(vx * bounceFactor)
  return r === 0 ? 0 : r
}

/** 每 tick 的 X 轴击退速度积分：vx += accel*dt；跨零时归零并停减速。返回新 vx。 */
export function integrateKnockbackVx(vx: number, accel: number, dt: number): { vx: number; done: boolean } {
  if (accel === 0) return { vx, done: true }
  const prevSign = vx >= 0
  const next = vx + accel * dt
  if ((next >= 0) !== prevSign) return { vx: 0, done: true }
  return { vx: next, done: false }
}

/** 半隐式 Euler 一步（Go 侧同序：vz -= g*dt; z += vz*dt; z<=0 → 落地）。 */
export function integrateVertical(z: number, vz: number, gravity: number, dt: number): { z: number; vz: number; landed: boolean } {
  let nvz = vz - gravity * dt
  let nz = z + nvz * dt
  let landed = false
  if (nz <= 0) {
    nz = 0
    landed = true
  }
  return { z: nz, vz: landed ? 0 : nvz, landed }
}

/** 起身无敌 tick：round(standUpInvincibleMs[mode] / tickMs)（Go profile.go:662-669 同式）。 */
export function standUpInvincibleTicks(p: PhysicsProfile, mode: HitMode): number {
  const ms = mode === 'pvp' ? p.hit.standUpInvincibleMs.pvp : p.hit.standUpInvincibleMs.pve
  const tickMs = p.tickHz > 0 ? 1000 / p.tickHz : 1000 / 60
  return Math.round(ms / tickMs)
}

/** 浮空/击飞初速：vz0 = liftUp * scale（provisional，见 profile lineA.liftUpVz）。 */
export function liftUpVz(p: PhysicsProfile, liftUp: number): number {
  return liftUp * p.lineA.liftUpVz.scale
}

/** 3D AABB 相交（严格不等，边界相接不算命中；Go Rect3D.Overlaps 同语义）。 */
export interface Box3D {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

export function boxesOverlap(a: Box3D, b: Box3D): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y && a.z < b.z + b.d && a.z + a.d > b.z
}

/**
 * 把 .ani 帧的局部框转换为世界框（t1 §8.2 / t2 §4）：worldX = round(x) + bx.x（面左时 x - (bx.x + w)），
 * worldY = round(y) + bx.y，worldZ = round(z) + bx.z；W/H/D 不变。
 */
export function boxToWorld(bx: Box3D, x: number, y: number, z: number, facing: number): Box3D {
  const rx = Math.round(x)
  const worldX = facing < 0 ? rx - (bx.x + bx.w) : rx + bx.x
  return { x: worldX, y: Math.round(y) + bx.y, z: Math.round(z) + bx.z, w: bx.w, h: bx.h, d: bx.d }
}

export interface FrameBoxLike {
  delayMs: number
  attackBoxes?: Box3DCfg[]
  damageBoxes?: Box3DCfg[]
}

/**
 * 采样 `.ani` 帧的 0x0F 攻击框 / 0x0E 受击框（t1 §8.2、t2 §4）：按帧 delay_ms 累计；
 * 非循环动画超过总时长后停在末帧（不回绕）。返回当前帧索引与局部盒。
 */
export function sampleFrameBoxes(frames: FrameBoxLike[], elapsedMs: number): { frameIdx: number; attackBoxes: Box3DCfg[]; damageBoxes: Box3DCfg[] } | null {
  if (!frames || frames.length === 0) return null
  let acc = 0
  let idx = 0
  for (let i = 0; i < frames.length; i++) {
    const d = frames[i].delayMs > 0 ? frames[i].delayMs : 1
    if (elapsedMs < acc + d) {
      idx = i
      return { frameIdx: idx, attackBoxes: frames[idx].attackBoxes ?? [], damageBoxes: frames[idx].damageBoxes ?? [] }
    }
    acc += d
    idx = i
  }
  return { frameIdx: idx, attackBoxes: frames[idx].attackBoxes ?? [], damageBoxes: frames[idx].damageBoxes ?? [] }
}

export function makeHurtBox(x: number, y: number, z: number, halfW: number, halfH: number, height: number): Box3D {
  return {
    x: Math.round(x) - halfW,
    y: Math.round(y) - halfH,
    z: Math.round(z),
    w: halfW * 2,
    h: halfH * 2,
    d: height,
  }
}

/**
 * 非玩家 hurtbox 半宽（R1-A4）：halfW = max(profile.mobHurtHalfW, round(.mob width / 2))。
 * 与 Go hurtBox（core/sim/sim.go）同式：width<=0 视为数据缺失 → 回退 profile.mobHurtHalfW*2（并告警）。
 * 返回 halfW 与是否使用了回退。.mob depth/floatingHeight 的深度维度接入归 t20（当前深度仍用 mobHurtHalfH）。
 */
export function mobHurtHalfWidth(p: PhysicsProfile, mobWidth: number): { halfW: number; fellBack: boolean } {
  const hb = p.lineA.hitboxes
  if (!(mobWidth > 0)) return { halfW: hb.mobHurtHalfW, fellBack: true }
  const r = Math.round(mobWidth / 2)
  return { halfW: r > hb.mobHurtHalfW ? r : hb.mobHurtHalfW, fellBack: false }
}

// ============================================================================
// 线 A（R1-A3）：怪物受击 / 倒地逐 tick 物理——与 Go core/sim stepGoblin 的
// StateHit / StateDown 分支逐行镜像（同一 profile、同一顺序），供 dungeonEngine.stepMonsters
// 与 tests/physics/wasm-crosscheck 的逐帧对拍共用。
//
// 统一约定（写入 docs/impl/line-a-physics.md §5.4）：
//   - 浮空期间状态名 = hit（Go StateHit "hit"/anim damage1）；落地才切 down。
//   - StateDown 不再消费 KnockbackAccel：只做 vx *= downFriction（无限衰减，无「|vx|<1 归零」截断），
//     因为 Go stepGoblin 的 StateDown 分支如此；击退线性减速只在地面受击（StateHit && Grounded）生效。
//   - 落地（Z<=0）时若 horizontalBounce.enabledOnLand：vx = trunc(vx × bounceFactor)、accel=0；
//     Z 轴弹跳默认禁用（groundBounce.enabled=false，provisional）。
// ============================================================================
export interface MonsterHurtState {
  /** 'hit'（受击/浮空）、'down'（倒地）；返回 idle 表示本 tick 起身。 */
  state: 'hit' | 'down'
  x: number
  z: number
  vx: number
  vz: number
  /** 击退线性减速度（-1000*vx/delay 的整数截断，随朝向取反）；仅 StateHit && grounded 时消费。 */
  accel: number
  grounded: boolean
  hitstunTicks: number
  downTicks: number
}

export interface MonsterHurtStepResult extends Omit<MonsterHurtState, 'state'> {
  state: 'hit' | 'down' | 'idle'
  /** 本 tick 起身（downTicks 用尽 → idle + 起身无敌窗）。 */
  wokeUp: boolean
  /** 本 tick 落地。 */
  landed: boolean
}

/**
 * 镜像 Go stepGoblin 的 StateHit / StateDown 单 tick：
 *   hit : X += VX*dt；地面且 accel!=0 → vx+=accel*dt（跨零归零）；否则 vx *= hitGroundedFriction；
 *         !grounded||vz!=0 → vz-=g*dt; z+=vz*dt；z<=0 → 落地（水平反弹 trunc(vx×bf)、accel=0、down、downTicks=配置）；
 *         否则 ground 时 hitstunTicks--，<=0 → idle（vx=0/accel 清）。
 *   down: X += VX*dt；vx *= downFriction；未落地继续垂直积分；落地后 downTicks--，<=0 → idle。
 */
export function stepMonsterHurtTick(p: PhysicsProfile, s: MonsterHurtState): MonsterHurtStepResult {
  const dt = 1 / (p.tickHz > 0 ? p.tickHz : 60)
  const la = p.lineA
  let { state, x, z, vx, vz, accel, grounded, hitstunTicks, downTicks } = s
  let wokeUp = false
  let landed = false
  if (state === 'hit') {
    x += vx * dt
    if (accel !== 0 && grounded) {
      const prevSign = vx >= 0
      vx += accel * dt
      if ((vx >= 0) !== prevSign) {
        vx = 0
        accel = 0
      }
    } else {
      vx *= la.hitGroundedFriction
    }
    if (!grounded || vz !== 0) {
      vz -= p.physics.gravity * dt
      z += vz * dt
      if (z <= 0) {
        z = 0
        landed = true
        if (la.horizontalBounce.enabledOnLand) {
          vx = bounceHorizontal(vx, p.hit.bounceFactor)
          accel = 0
        }
        if (la.groundBounce.enabled && vz < la.groundBounce.threshold / (p.tickHz > 0 ? p.tickHz : 60)) {
          vz = -vz * la.groundBounce.factor
          vx *= 0.65
          state = 'down'
          downTicks = la.downTicks.value + 6
        } else {
          vz = 0
          grounded = true
          state = 'down'
          downTicks = la.downTicks.value
        }
      }
    } else {
      hitstunTicks--
      if (hitstunTicks <= 0) {
        vx = 0
        accel = 0
        wokeUp = true
      }
    }
  } else {
    // StateDown（Go：X += VX*dt；VX *= DownFriction；不消费 KnockbackAccel）
    x += vx * dt
    vx *= la.downFriction
    if (!grounded || vz !== 0) {
      vz -= p.physics.gravity * dt
      z += vz * dt
      if (z <= 0) {
        z = 0
        vz = 0
        grounded = true
        landed = true
      }
    } else {
      downTicks--
      if (downTicks <= 0) {
        vx = 0
        accel = 0
        wokeUp = true
      }
    }
  }
  return { state: wokeUp ? 'idle' : state, x, z, vx, vz, accel, grounded, hitstunTicks, downTicks, wokeUp, landed }
}

// ============================================================================
// t65/B-02 / B-03 / B-10：lineA provisional/uncertain 项「逐项可见」诊断清单
// ============================================================================

/**
 * 收集 lineA 中「provisional/uncertain（或旧 web 现状、无 PC 证据）」的逐项诊断条目。
 *
 * 背景（t57 审计 B-02/B-03）：ch12.lineA 的 hitStopRaw=60（uncertain）→ delay 199ms/accel 2010、fallbacks.hitRecoveryMs 500、
 * hitstunAfterHitMs 320、downTicks 42、liftUpVz.scale 1.0、invuln 2000/1500/1300/650、droppedItemGravity 1980、
 * projectileGravity 900/1512、backstep 4.4/4.2、jumpVzFallback 430、decaySwitch、hitGroundedFriction 0.92、downFriction 0.82
 * 等被直接当真实行为消费，但运行时无逐项告警（只 parse 缺失时告警、或 engine 一条总 warning）。
 *
 * 本函数**不改任何数值/语义**：仅把已标注的 provisional/uncertain 项（以及无逐项 source 的旧 TS 常量）显式化成
 * `{key,name,value,uncertain,provisional,source,warning}` 清单；warning 文案含 `[lineA:<名字>]`、`provisional`/`uncertain` 标记、
 * 登记键（PROVISIONAL_FALLBACKS 的 `ext:physics.lineA.*`）与来源。引擎（t66）用 `warnOnce('\nlineA:'+key, w)` 即可逐项去重输出。
 *
 * 规则：`provisional` 字段为 false 的项视为已校准，不进入清单；`hitStopRaw/hitstop` 用 `uncertain` 标志（默认 true）。
 * parsePhysicsProfile 会调用它并写入 `profile.lineAProvisional` 与 `warnings`（去重）；运行时也可直接调用（不依赖 parse 快照）。
 */
export function collectLineAProvisionalItems(p: PhysicsProfile): LineAProvisionalItem[] {
  const la = p.lineA
  const items: LineAProvisionalItem[] = []
  const push = (key: string, name: string, value: string, uncertain: boolean, provisional: boolean, source: string): void => {
    if (!provisional && !uncertain) return
    const tags: string[] = []
    if (provisional) tags.push('provisional')
    if (uncertain) tags.push('uncertain')
    const src = (source || '（无 source）').replace(/\s+/g, ' ').trim()
    const warning = `[lineA:${name}] 当前值 ${value}（${tags.join('/')}；t65/B-02-B-03 登记 ${key}；来源：${src}）`
    items.push({ key, name, value, uncertain, provisional, source: src, warning })
  }

  // ---- B-02：受击硬直 / 倒地 / 浮空相关 ----
  push('ext:physics.lineA.hitStopRaw', 'hitStopRaw', String(la.hitStopRaw.value), la.hitStopRaw.uncertain !== false, true, la.hitStopRaw.source)
  push('ext:physics.lineA.hitstop', 'hitstop.ticks', String(la.hitstop.ticks), la.hitstop.uncertain !== false, true, la.hitstop.source)
  push('ext:physics.lineA.liftUpVz', 'liftUpVz.scale', String(la.liftUpVz.scale), false, la.liftUpVz.provisional !== false, la.liftUpVz.source)
  push('ext:physics.lineA.downTicks', 'downTicks', String(la.downTicks.value), false, la.downTicks.provisional !== false, la.downTicks.source)
  push('ext:physics.lineA.fallbacks', 'fallbacks.hitRecoveryMs', String(la.fallbacks.hitRecoveryMs), false, true, la.fallbacks.source)
  push('ext:physics.lineA.fallbacks', 'fallbacks.hitstunAfterHitMs', String(la.fallbacks.hitstunAfterHitMs), false, true, la.fallbacks.source)

  // ---- B-03：无敌 / 重力 / 后跳 / 衰减 / 摩擦 / 反弹等 ----
  push(
    'ext:physics.lineA.invuln',
    'invuln',
    `${la.invuln.onCharacterLiveMs}/${la.invuln.grabMs}/${la.invuln.grabLoopMs}/${la.invuln.monsterHitMs}`,
    false,
    la.invuln.provisional !== false,
    la.invuln.source,
  )
  push('ext:physics.lineA.droppedItemGravity', 'droppedItemGravityPxPerSecSq', String(la.droppedItemGravityPxPerSecSq.value), false, la.droppedItemGravityPxPerSecSq.provisional !== false, la.droppedItemGravityPxPerSecSq.source)
  push(
    'ext:physics.lineA.projectileGravity',
    'projectileGravityPxPerSecSq',
    `${la.projectileGravityPxPerSecSq.stinger}/${la.projectileGravityPxPerSecSq.grenade}`,
    false,
    la.projectileGravityPxPerSecSq.provisional !== false,
    la.projectileGravityPxPerSecSq.source,
  )
  push('ext:physics.lineA.backstep', 'backstep', `${la.backstep.recoilVxPerTick}/${la.backstep.vzPerTick}`, false, true, la.backstep.note)
  push('ext:physics.lineA.jumpVzFallback', 'jumpVzFallbackPxPerSec', String(la.jumpVzFallbackPxPerSec.value), false, la.jumpVzFallbackPxPerSec.provisional !== false, la.jumpVzFallbackPxPerSec.source)
  push('ext:physics.lineA.decaySwitch', 'decaySwitch', String(la.decaySwitch.value), false, true, la.decaySwitch.source)
  push('ext:physics.lineA.horizontalBounce', 'horizontalBounce', `enabledOnLand=${la.horizontalBounce.enabledOnLand}`, false, la.horizontalBounce.provisional !== false, la.horizontalBounce.source)
  push('ext:physics.lineA.groundBounce', 'groundBounce', `enabled=${la.groundBounce.enabled}/factor=${la.groundBounce.factor}/threshold=${la.groundBounce.threshold}`, false, true, la.groundBounce.source)
  push('ext:physics.lineA.specialReaction3', 'specialReaction3', `enabled=${la.specialReaction3.enabled}`, false, true, la.specialReaction3.source)
  const noSource = `lineA 顶层 status=${p.status}（无逐项 source，旧 TS 常量）`
  push('ext:physics.lineA.friction', 'downFriction', String(la.downFriction), false, true, noSource)
  push('ext:physics.lineA.friction', 'hitGroundedFriction', String(la.hitGroundedFriction), false, true, noSource)
  push('ext:physics.lineA.actionWalkSpeedFactor', 'actionWalkSpeedFactor', String(la.actionWalkSpeedFactor), false, true, noSource)

  // ---- B-10：普攻 fallback 框（旧 Go sim.go:327-330）与帧窗 2..5 ----
  const fbSrc = '旧 Go sim.go:327-330 等价（t2 §4 未定位；.ani 未就绪/无 0x0F 帧框时作为显式回退）'
  const box = (b: Box3DCfg): string => `x=${b.x},y=${b.y},z=${b.z},w=${b.w},h=${b.h},d=${b.d}`
  push('ext:lineA.playerAttack1Fallback', 'hitboxes.playerAttack1Fallback', box(la.hitboxes.playerAttack1Fallback), false, true, fbSrc)
  push('ext:lineA.playerAttack2Fallback', 'hitboxes.playerAttack2Fallback', box(la.hitboxes.playerAttack2Fallback), false, true, fbSrc)
  const win = la.hitboxes.playerAttackFrameWindow ?? [2, 5]
  push('ext:lineA.playerAttackFallbackFrameWindow', 'hitboxes.playerAttackFrameWindow', `[${win[0]}..${win[1]}]`, false, true, fbSrc)

  return items
}

/** collectLineAProvisionalItems 的纯文案便捷版（供引擎/测试直接取去重后的 warnings）。 */
export function collectLineAProvisionalWarnings(p: PhysicsProfile): string[] {
  return collectLineAProvisionalItems(p).map((i) => i.warning)
}

/**
 * t65/B-10：帧号是否落在普攻 fallback 有效帧窗内（闭区间；缺省 [2,5]，来自 lineA.hitboxes.playerAttackFrameWindow）。
 * 旧 Go `sim.go:327-330` 等价逻辑（provisional）：0x0F 无帧框（或 .ani 未就绪）时，仅帧 2..5 使用 fallback 框。
 */
export function isPlayerAttackFallbackFrame(frameIdx: number, window: readonly [number, number] = [2, 5]): boolean {
  if (!Number.isFinite(frameIdx)) return false
  const f = Math.floor(frameIdx)
  const a = Number.isFinite(window[0]) ? window[0] : 2
  const b = Number.isFinite(window[1]) ? window[1] : 5
  return f >= a && f <= b
}
