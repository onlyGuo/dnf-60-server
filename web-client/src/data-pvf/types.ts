// 版本化 Profile（dnf/version-profile/1 rev2）与线 B 数据解析的公共类型。
// 字段名严格遵循 docs/design/schemas/version-profile.schema.json（t6 + t33 rev2）。

export interface PvfHeaderFingerprint {
  guidLen: number
  guid: string
  formatVersion: number
  treeLength: number
  treeKey: number
  fileCount: number
  bodyBase: number
}

export interface PvfDetect {
  size: number
  sha256: string
  entries: number
  legacyXor: boolean
  header: PvfHeaderFingerprint
  etcParameterSha256?: string
}

export interface ExeDetect {
  file: string
  size: number
  sha256: string
}

export interface DetectSection {
  manifestVersion: string | null
  pvf: PvfDetect | null
  exe: ExeDetect | null
  scriptVersion: string | null
  entryCounts?: Record<string, number>
}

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

export interface EngineMovement {
  walk: Speed4
  dash: Speed4
  airYDivisor: number
  dashJumpX: number
  speedRateScale: number
  speedRateMax: number
}

export interface EnginePhysics {
  gravity: number
  jumpVzFromPvf: boolean
}

export interface EngineHit {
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

export interface EngineSection {
  tickHz: number
  movement: EngineMovement
  physics: EnginePhysics
  hit: EngineHit
}

/** 版本化系数状态：verified=有实证证据；provisional=非 PC 实证的显式回退占位；unverified=已评估但无可信数值。 */
export type CoefStatus = 'verified' | 'provisional' | 'unverified'

export interface ProfileCoef {
  status: CoefStatus
  value: number | null
  source: string
  fallback?: boolean
  note?: string
}

export interface ProfileCoefRange {
  status: CoefStatus
  min: number | null
  max: number | null
  source: string
  fallback?: boolean
  note?: string
}

export interface CombatCritCoefs {
  rate?: ProfileCoef | null
  damageMultiplier?: ProfileCoef | null
  backAttackRate?: ProfileCoef | null
  backAttackMultiplier?: ProfileCoef | null
}

export interface CombatMultiplierCoefs {
  skillLevelBase?: ProfileCoef | null
  skillLevelStep?: ProfileCoef | null
  damageBonusPercent?: ProfileCoef | null
}

export interface CombatVarianceCoefs {
  horizontal?: ProfileCoefRange | null
  vertical?: ProfileCoefRange | null
}

export interface CombatCooldownCoefs {
  clampMinMs?: ProfileCoef | null
  clampMaxMs?: ProfileCoef | null
}

export interface CombatScalesCoefs {
  attributeRead?: ProfileCoef | null
  statusRate?: ProfileCoef | null
  percent?: ProfileCoef | null
  skillFlat?: ProfileCoef | null
}

export interface CombatSection {
  crit?: CombatCritCoefs | null
  multiplier?: CombatMultiplierCoefs | null
  variance?: CombatVarianceCoefs | null
  cooldown?: CombatCooldownCoefs | null
  scales?: CombatScalesCoefs | null
  /**
   * t65/B-09：近战 Y 容差可选覆盖（ext:player.melee.verticalTolerancePx；缺省回退表 42 + 告警，不写入内置 profile/schema）。
   * verticalTolerancePx 为 verified 时不告警；provisional 时告警并采用；缺省走回退。
   */
  meleeAttack?: { verticalTolerancePx?: ProfileCoef | null } | null
}

export interface MonsterMoveSpeedCoefs {
  sourceTag?: string
  toPxPerSec?: ProfileCoef | null
  /** t65/B-01：追逐时 Y 轴移动缩放（ext:monster.moveSpeed.yScale；缺省回退表 0.65 + 告警）。不写入内置 profile/schema。 */
  yScale?: ProfileCoef | null
}

/** t65/B-01：怪物攻击追/停阈值（ext:monster.attack.moveStopDxPx / moveStopDyPx；缺省回退表 12/6 + 告警）。 */
export interface MonsterAttackCoefs {
  sourceTag?: string
  moveStopDxPx?: ProfileCoef | null
  moveStopDyPx?: ProfileCoef | null
}

export interface MonsterAttackSpeedCoefs {
  sourceTag?: string
  permilleBase?: ProfileCoef | null
  /**
   * t102（t95 §2.2/§3.5）：攻速缩放策略（t84 字段；默认由 legacy 翻转为 divide）。
   * - `'divide'`（默认；A12 基线显式写 `'divide'`）：动作时长/windup ÷ attackSpeedScale（PVF `.mob [attack speed]` 注释
   *   「1000=100%，调节该动画整体速度」的语义依据；EXE 消费点未定位 → provisional，不得写成 EXE 实证）；
   * - `'legacy'`：显式 opt-in 旧 Web 不缩放基线（220/520 + attackDelay×jitter 0.75+rand×0.35）；
   *   monsterAi.ts `decideMonsterAction` 读取 `profile.monster.attackSpeed.scalePolicy`，仅 `'legacy'` 生效，缺省/其他值按 `'divide'`。
   */
  scalePolicy?: 'legacy' | 'divide'
}

export interface MonsterRhythmCoefs {
  attackDelayFallbackMs?: ProfileCoef | null
  cooltimeFallbackMs?: ProfileCoef | null
  thinkTermFallbackMs?: ProfileCoef | null
  destinationChangeTermFallbackMs?: ProfileCoef | null
}

export interface MonsterDamageCoefs {
  hpBase?: ProfileCoef | null
  hpPerLevel?: ProfileCoef | null
  hpPerLevelSquared?: ProfileCoef | null
  attackBase?: ProfileCoef | null
  attackPerLevel?: ProfileCoef | null
  difficultyMul?: ProfileCoef | null
  bossMul?: ProfileCoef | null
  championMul?: ProfileCoef | null
}

export interface MonsterHitRecoveryCoefs {
  formulaScale?: ProfileCoef | null
  formulaOffsetMs?: ProfileCoef | null
}

export interface MonsterReachCoefs {
  melee?: ProfileCoef | null
  ranged?: ProfileCoef | null
  /**
   * t65/A-06：`.ani` 0x0F 攻击框「max abs 水平远端」→ 发起攻击 reach 的缩放系数（provisional 语义；缺省回退表 1）。
   * 仅作为可配入口（可选字段，不写入内置 profile / schema）；消费点在 resolveMonsterReach 的 ani.attackBoxes 分支。
   */
  aniScale?: ProfileCoef | null
}

export interface MonsterSection {
  moveSpeed?: MonsterMoveSpeedCoefs | null
  attackSpeed?: MonsterAttackSpeedCoefs | null
  attack?: MonsterAttackCoefs | null
  rhythm?: MonsterRhythmCoefs | null
  damage?: MonsterDamageCoefs | null
  hitRecovery?: MonsterHitRecoveryCoefs | null
  reachPx?: MonsterReachCoefs | null
}

export interface PvfEncodingSection {
  default: string
  localized: string
  localizedMarker: string
  path: string
  aniTextFallback: string
}

export interface PvfRuleFile {
  path: string
  required: boolean
  tags: string[]
}

export interface PvfScriptType {
  required: boolean
  binary: boolean
  fieldTable: string
}

export interface PvfSection {
  file: string
  encoding: PvfEncodingSection
  lists: Record<string, number | null>
  ruleFiles: PvfRuleFile[]
  scriptTypes: Record<string, PvfScriptType>
}

export interface AssetsSection {
  manifestApi: string
  fileApi: string
  imageRoots: string[]
  imagePrecedence: 'ImagePacks2-first' | 'ImagePacks4-first'
  soundRoots: string[]
  musicRoots: string[]
  audioIndex: { path: string; size: number; sha256: string } | null
  img: {
    npkMagic: string
    npkNameKey: string
    versions: number[]
    formats: string[]
    compressions: string[]
    refTag: string
  }
  optionalRoots: string[]
}

export interface AuthoritySection {
  versionTable: string
  builtinCodes: string[]
  requestHeader: string
  queryParam: string
  scriptsDir: string
  protocol: { cmdKey: string | null }
  rules: {
    characterLevelLimit: number
    cofThreshold: number
    cofPenaltyStep: number
    maxFatigue: number
    staminaRecoverIntervalSec: number
    staminaRecoverGain: number
    tutorialDungeonId: number
    tutorialMapId: number
  }
  dataFiles: string[]
}

export interface CompatSection {
  baselineFor: string
  inherits: string[]
  inheritable: string[]
  mustRevalidate: string[]
  fallbackPolicy: 'inherit-with-warnings' | 'strict' | 'pvf-only'
  driftPolicy: 'accept-if-structure-ok' | 'warn-and-accept' | 'reject'
}

export interface VersionProfile {
  schemaVersion: 1
  /** 与 client_versions.code 相同：'ch12'/'ch5'（不是 'a12'）。 */
  profileId: string
  displayName: string
  status: 'baseline' | 'candidate' | 'draft'
  notes?: string
  detect: DetectSection
  engine: EngineSection | null
  combat?: CombatSection | null
  monster?: MonsterSection | null
  pvf: PvfSection
  assets: AssetsSection
  authority: AuthoritySection
  compat: CompatSection
  provenance?: Record<string, string>
}

/** resolveVersionProfile 的匹配枚举（t6 rev2 统一；取消 default/fallback）。 */
export type VersionMatch = 'exact' | 'drifted' | 'compatible' | 'unknown'
/** 运行模式枚举；unknown→rejected，仅命中 profile 且 engine=null/pvf-only 才进入 pvf-only。 */
export type VersionMode = 'exact' | 'drifted' | 'compatible' | 'pvf-only' | 'rejected'

export interface VersionStructureCheck {
  headerOk: boolean
  listsOk: boolean
  ruleFilesOk: boolean
  samplesOk?: boolean
  details?: string[]
}

export interface VersionFingerprint {
  /** 服务端若未来返回激活 code 可提供；当前 Web 端没有，靠指纹识别。 */
  code?: string | null
  manifestVersion?: string | null
  pvf?: {
    size?: number
    sha256?: string
    entries?: number
    legacyXor?: boolean
    header?: Partial<PvfHeaderFingerprint> | null
    etcParameterSha256?: string
  } | null
  exe?: { file?: string; size?: number; sha256?: string } | null
  scriptVersion?: string | null
  entryCounts?: Record<string, number>
  /** 结构校验结果（由调用方在读取 PVF 头/目录后提供）；未提供视为未校验。 */
  structure?: VersionStructureCheck | null
}

export interface VersionResolution {
  profile: VersionProfile | null
  profileId: string | null
  matched: VersionMatch
  mode: VersionMode
  engineConstantsAllowed: boolean
  warnings: string[]
  fallbackUsed: string[]
  missingFields: string[]
  /** 与 schema $defs.resolution 同形的规范输出（供 t31/t32 采证）。 */
  resolution: {
    matched: VersionMatch
    mode: VersionMode
    profileId: string | null
    engineConstantsAllowed: boolean
    warnings: string[]
  }
}

/** 解析器诊断（代码级 + 人读信息）。 */
export interface PvfDiagnostic {
  code: string
  level: 'info' | 'warn'
  message: string
  key?: string
  line?: number
}
