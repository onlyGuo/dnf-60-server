// 线 B 战斗/技能纯逻辑：不依赖 DOM，可在 node:test 直接运行。
// 权威边界（t8 §2.2 / t2 §0）：副本内伤害/暴击/冷却/MP 是客户端本地模拟（服务端不校验数值，只收 1:42 击杀
// 与 1:49 评分），本模块只服务本地表现与击杀判定；不写服务端状态、不决定经验/掉落/翻牌/评分。
// 系数来源：
//  1) profile.combat（dnf/version-profile/1 rev2）中 status='verified' 的 coef 才当作实证值；
//  2) 'provisional' coef 带值可用但告警；
//  3) 缺失/unverified → 使用下方 PROVISIONAL_FALLBACKS 显式回退表（来源均为 web 现状硬编码，
//     非 PC 实证；path 与 docs/design/examples/fallback-policy.json.provisionalFallbacks 对齐）并逐项告警。
//  - t2 §5.3 明确：最终伤害/暴击/背击公式尚未定位，故本模块输出的公式组合也是 provisional（显式回退语义）。
import type { ProfileCoef, ProfileCoefRange, VersionProfile } from './types.ts'

export interface FallbackEntry {
  value?: number
  min?: number
  max?: number
  source: string
  note: string
}

/**
 * 显式回退默认表（集中定义、带来源、逐项告警）。全部是 web 现状值 / 未实证的占位，不是 A12 事实。
 * 与 t33 fallback-policy.json.provisionalFallbacks 登记的 path 对齐；带 `ext:` 前缀的是本模块补充的占位项。
 */
export const PROVISIONAL_FALLBACKS: Record<string, FallbackEntry> = {
  'combat.crit.rate': { value: 0.28, source: 'dungeonEngine.ts:3223', note: 'PC 暴击率合成公式未定位（t2 §5.3），不得当 A12 事实' },
  'combat.crit.damageMultiplier': { value: 1.5, source: 'dungeonEngine.ts:3225', note: '暴击倍率未定位' },
  'combat.crit.backAttackRate': { value: 0, source: 'dungeonEngine.ts（无背击独立暴击）', note: 't61/A-02：默认不采用（不得以未实证/回退 0 替换主暴击率）；仅 profile 标 verified 时采用其值。此回退值仅作登记占位，不作为行为' },
  'combat.crit.backAttackMultiplier': { value: 1.08, source: 'dungeonEngine.ts:3225', note: '背击倍率未定位' },
  'combat.variance.damageRoll': { min: 0.92, max: 1.08, source: 'dungeonEngine.ts:3224', note: '伤害浮动未定位；不同于已实证的击退/浮空浮动 0.9~1.1/0.8~1.2' },
  'combat.multiplier.skillLevelBase': { value: 1.65, source: 'dungeonEngine.ts:1520', note: 'web 自造技能倍率基数；PC 技能倍率来自 .skl [level info]' },
  'combat.multiplier.skillLevelStep': { value: 0.13, source: 'dungeonEngine.ts:1520', note: 'web 自造；同上' },
  'combat.cooldown.clampMinMs': { value: 700, source: 'dungeonEngine.ts:1504', note: 't79/SA2-04：默认不消费——不再用旧 Web 自造 700ms 下限抬高 PVF [cool time] 真值（PC 是否有全局冷却钳制未定位；ch12 profile 该键 unverified）。仅显式 useLegacyClampFallback=true 时作为显式回退并告警/登记；或 profile 该键 verified/provisional 带数值时按 profile 值钳制' },
  'combat.cooldown.clampMaxMs': { value: 25000, source: 'dungeonEngine.ts:1504', note: 't79/SA2-04：默认不消费——不再用旧 Web 自造 25000ms 上限截断 PVF [cool time] 真值（119/300 技能有 >25000ms 值，p75 40000/p90 60000/max 200000）。仅显式 useLegacyClampFallback=true 时作为显式回退并告警/登记；或 profile 该键 verified/provisional 带数值时按 profile 值钳制' },
  'ext:combat.cooldown.defaultMs': { value: 2400, source: 'dungeonEngine.ts:1504', note: '无 [cool time] 时的 web 缺省冷却' },
  'ext:combat.mpCost.defaultBase': { value: 16, source: 'dungeonEngine.ts:1503', note: '无 [consume mp] 时的 web 回退公式 16+level*3' },
  'ext:combat.mpCost.defaultPerLevel': { value: 3, source: 'dungeonEngine.ts:1503', note: '同上' },
  'ext:combat.damageBonus': { value: 0, source: '.atk 未声明 [damage bonus]', note: '.atk 缺省视为 +0%' },
  'ext:combat.absoluteDamage': { value: 0, source: '.atk 未声明 [absolute damage]', note: '缺省 0' },
  'ext:combat.damagePercent': { value: 100, source: 't2 §2.4 [damage] 默认按 100%', note: '缺省 100%' },
  'ext:combat.skillMultiplier': { value: 1, source: 'dungeonEngine.ts（无 .skl level info 时）', note: '无 [level info] 行时的倍率回退 1、固定加值 0（非 PC 实证）' },
  'combat.multiplier.damageBonusPercent': { value: 100, source: 't2 §2.4 [damage bonus] 百分比增量语义（确定度中）', note: '作为 damageBonus/percent 的倍率基准；PC 合成公式未定位' },
  'combat.scales.percent': { value: 100, source: 't2 §5.2 flt_10C99A4=100.0（进度/百分比基准）', note: 'verified 100；用于 damagePercent / percent' },
  'combat.scales.attributeRead': { value: 10.0, source: 't2 §5.2 flt_10DC9CC=10.0', note: 'verified 10.0（A12 profile）；缺失时回退 10.0' },
  'combat.scales.statusRate': { value: 0.01, source: 't2 §5.2 flt_10C26DC=0.01', note: 'verified 0.01（千分比→倍率）；缺失时回退 0.01' },
  'combat.scales.skillFlat': { value: 0.9, source: 't2 §5.2 flt_10DC1C0=0.9', note: 'verified 0.9（.skl 属性压平缩放）；缺失时回退 0.9' },
  'combat.variance.horizontal': { min: 0.9, max: 1.1, source: 't1 motion-physics §1.1 dbl_10D6538/10D6540（A12 实证）', note: '击退/浮空水平随机浮动；缺失时回退 0.9~1.1' },
  'combat.variance.vertical': { min: 0.8, max: 1.2, source: 't1 motion-physics §1.1 dbl_10D6548/10D6550（A12 实证）', note: '浮空竖直速度随机浮动；缺失时回退 0.8~1.2' },

  'monster.moveSpeed.toPxPerSec': { value: 1.0, source: 't3 §5.2 [move speed] 注释 px/sec；t11 §4.2', note: 't73：仅当 profile.monster.moveSpeed.toPxPerSec 为 verified/provisional 且有数值时作显式覆盖（moveSpeed×value px/s）；默认 unverified → 不再用本回退值按 px/s 直消费，改走旧 Web legacy 包络 clamp(moveSpeed/260,0.85,2.1) px/tick×tickHz（见 ext:monster.moveSpeed.legacy*）' },
  'monster.attackSpeed.permilleBase': { value: 1000, source: 't3 §3.1 [attack speed] 注释 1000=100%', note: 'verified 1000（A12 profile）；缺失时回退 1000' },
  'ext:monster.moveSpeed.missingDefault': { value: 300, source: 'pvfCatalog.ts:2763 旧缺省', note: '.mob 缺 [move speed] 时的 web 缺省 300 px/s（非 PC 实证）' },
  'ext:monster.moveSpeed.yScale': { value: 0.65, source: 'dungeonEngine.ts:3393', note: 'web 现状 Y 轴移动 ×0.65（UI 坐标 y 非纵深）' },
  // PVF `.mob [attack delay]` 缺失时的 web 缺省（登记行）
  'monster.rhythm.attackDelayFallbackMs': { value: 1500, source: 'pvfCatalog.ts:2763,2785', note: '.mob 的 attackDelayMs 字段缺失时的 web 缺省（非 PC 实证）' },
  'monster.rhythm.thinkTermFallbackMs': { value: 500, source: 't3 §3.1 中位统计', note: '[think term] 缺失时的缺省' },
  'monster.rhythm.destinationChangeTermFallbackMs': { value: 500, source: 't3 §3.1 常见值', note: '[destination change term] 缺失时的缺省' },
  'ext:monster.attack.windupMs': { value: 220, source: 'dungeonEngine.ts:3351', note: 'web 固定命中点 220ms（与 .ani 帧无关）' },
  'ext:monster.attack.totalMs': { value: 520, source: 'dungeonEngine.ts:3370', note: 'web 固定攻击总时长 520ms' },
  'ext:monster.attack.delayJitterMin': { value: 0.75, source: 'dungeonEngine.ts:3373', note: '攻击间隔随机因子下限' },
  'ext:monster.attack.delayJitterRange': { value: 0.35, source: 'dungeonEngine.ts:3373', note: '攻击间隔随机因子幅度' },
  'ext:monster.attack.verticalTolerancePx': { value: 28, source: 'dungeonEngine.ts:3384', note: '发起攻击的 |dy| 容差' },
  'ext:monster.attack.moveStopDxPx': { value: 12, source: 'dungeonEngine.ts:3392', note: '|dx|>12 才向 X 移动' },
  'ext:monster.attack.moveStopDyPx': { value: 6, source: 'dungeonEngine.ts:3393', note: '|dy|>6 才向 Y 移动' },
  'ext:monster.attack.chaseFactor': { value: 0.85, source: 'dungeonEngine.ts:3388', note: '|dx| > reach×0.85 视为未进入攻击区而追逐' },
  'ext:monster.attack.chaseDyLimitPx': { value: 20, source: 'dungeonEngine.ts:3388', note: '|dy| > 20 视为未进入攻击区而追逐' },
  'monster.reachPx.melee': { value: 72, source: 'dungeonEngine.ts:3355', note: 'PC 由 .atk/.ani 攻击框驱动；72 为 web 自造' },
  'monster.reachPx.ranged': { value: 180, source: 'dungeonEngine.ts:3355', note: '同上；180 为 web 自造' },
  // t68/BF-R4-05：仅历史登记占位（无任何行为消费——A-04 后 reach 链不采用 .atk [hit info]；保留键仅为兼容既有回退表登记/测试锚点）。不得再作为 reach/source/fallbackUsed 使用。
  'atk.hitInfo.unconfirmed': { value: 0, source: 't3 §10 U5 [hit info] 两数值含义未确认', note: '仅诊断兼容占位：A-04 起 .atk [hit info] 只作诊断告警，不再作为攻击距离候选/来源标签，不进任何数值计算或 behavior（t68/BF-R4-05）' },
  'ext:monster.damage.hpMaxMultiplierBase': { value: 100, source: '.mob [ability category] `[HP MAX]` `*` N（A12 实测 goblin 70 / foreman 800）', note: '将 hpMaxMultiplier 视为相对 100 的百分比缩放的基准；PC 血量公式未定位 → provisional 占位语义' },
  'monster.damage.hpBase': { value: 95, source: 'dungeonEngine.ts:752-756', note: 'web 自造血量公式（audit W-MOB-01）' },
  'monster.damage.hpPerLevel': { value: 38, source: 'dungeonEngine.ts:752-756', note: '同上' },
  'monster.damage.hpPerLevelSquared': { value: 7.5, source: 'dungeonEngine.ts:752-756', note: '同上' },
  'ext:monster.damage.hpMin': { value: 60, source: 'dungeonEngine.ts:756', note: 'web 最低血量' },
  'ext:monster.damage.levelScale': { value: 1.35, source: 'dungeonEngine.ts:755', note: 'playerLevel>lv+15 时的血量系数' },
  'ext:monster.damage.levelScaleThreshold': { value: 15, source: 'dungeonEngine.ts:755', note: '血量系数触发等级差' },
  'monster.damage.difficultyMul': { value: 0.35, source: 'dungeonEngine.ts:752', note: 'web 难度系数（1+diff*0.35）' },
  'monster.damage.bossMul': { value: 3.8, source: 'dungeonEngine.ts:753', note: 'web 自造 Boss 血量倍率' },
  'monster.damage.championMul': { value: 1.85, source: 'dungeonEngine.ts:753', note: 'web 自造精英血量倍率' },
  'monster.damage.attackBase': { value: 12, source: 'dungeonEngine.ts:3357', note: 'web 自造怪物伤害基数' },
  'monster.damage.attackPerLevel': { value: 4.5, source: 'dungeonEngine.ts:3357', note: 'web 自造每级伤害' },
  'ext:monster.damage.attackDifficultyMul': { value: 0.25, source: 'dungeonEngine.ts:3357', note: 'web 难度伤害系数' },
  'ext:monster.damage.minAttack': { value: 6, source: 'dungeonEngine.ts:3357', note: 'web 最低怪物伤害' },
  'ext:monster.damage.difficultyMax': { value: 4, source: 't3 §7/§8.15 难度 0..4 档；web activeDifficulty 上限 4', note: 'clamp(difficulty,0,4) 的上限（非 PC 实证）' },
  'monster.hitRecovery.formulaOffsetMs': { value: 520, source: 'dungeonEngine.ts:3306', note: 'web 自造硬直公式 520 - rec*0.22' },
  'monster.hitRecovery.formulaScale': { value: 0.22, source: 'dungeonEngine.ts:3306', note: '同上；怪物是否沿用玩家公式未证实（t3 U6）' },
  'ext:monster.hitRecovery.minMs': { value: 220, source: 'dungeonEngine.ts:3306', note: 'web 硬直下限' },
  'ext:monster.hitRecovery.maxMs': { value: 560, source: 'dungeonEngine.ts:3306', note: 'web 硬直上限' },
  'ext:monster.hitRecovery.downMs': { value: 620, source: 'dungeonEngine.ts:3342', note: 'web 倒地最短等待' },
  'ext:monster.hitRecovery.hitstunFallbackMs': { value: 320, source: 'dungeonEngine.ts:3342', note: 'hitstunMs 缺省 320' },
  // PVF `.mob [hit recovery]` 缺失时回退 500（登记行）
  'ext:monster.hitRecovery.defaultHitRecovery': { value: 500, source: 'pvfCatalog.ts:2763 旧缺省', note: '.mob 的 hitRecovery 字段缺失时回退 500' },

  // ---- t48 战斗体验数据侧：攻速/受击盒/判定盒的显式回退项（全部非 PC 实证，provisional） ----
  'ext:monster.attackSpeed.missingPermille': { value: 1000, source: 't3 §3.1 `.mob [attack speed]` 注释 1000=100%', note: '.mob 缺 [attack speed] 时按 100% 处理（缺失占比 t3: 0 千分位缺失，回退仅防御）' },
  'ext:mob.hurt.halfWidthDefault': { value: 22, source: 'dungeonEngine.ts:3805-3820 / physicsProfile mobHurtHalfW', note: '怪物 hurtbox 半宽缺省（.mob [width] 缺失或 ≤0 时）' },
  'ext:mob.hurt.halfDepthDefault': { value: 16, source: 'dungeonEngine.ts / physicsProfile mobHurtHalfH', note: '怪物 hurtbox 半深（Y 向）缺省（.mob [depth] 缺失时）' },
  'ext:mob.hurt.heightDefault': { value: 76, source: 'physicsProfile mobHurtHeightDefault', note: '怪物站立 hurtbox 高度缺省（web 自造，非 PC 实证）' },
  'ext:mob.hurt.heightDown': { value: 28, source: 'physicsProfile mobHurtHeightDown', note: '怪物倒地 hurtbox 高度缺省（web 自造，非 PC 实证）' },
  'ext:mob.hurt.minHalfWidth': { value: 22, source: 'dungeonEngine.ts:3810 / mobHurtHalfWidth', note: 'halfW = max(22, round(.mob width/2)) 的下限（web 现状，非 PC 实证）' },
  'ext:player.hurt.halfWidthDefault': { value: 22, source: 'physicsProfile playerHurtHalfW', note: '玩家 hurtbox 半宽缺省（.chr [width] 缺失时）' },
  'ext:player.hurt.halfDepthDefault': { value: 16, source: 'physicsProfile playerHurtHalfH', note: '玩家 hurtbox 半深（Y 向）缺省（.chr [width] 第二值 depth 缺失时）' },
  'ext:player.hurt.heightDefault': { value: 92, source: 'physicsProfile playerHurtHeight', note: '玩家 hurtbox 高度缺省（web 自造，非 PC 实证）' },
  // 以下为「采用未实证语义」的登记键（非数值回退；只用于让 fallbackUsed 可观测，t48）
  'ext:mob.hurt.depthAdopted': { value: 0, source: '.mob [width] 第 2 值 depth', note: '非数值回退登记：采用 depth→halfH 的语义未实证（provisional）' },
  'ext:player.hurt.depthAdopted': { value: 0, source: '.chr [width] 第 2 值 depth', note: '非数值回退登记：采用 depth→halfH 的语义未实证（provisional）' },
  'ext:mob.hurt.aniDamageBoxes': { value: 0, source: '.ani 帧 0x0E damageBoxes', note: '非数值回退登记：采用 .ani 0x0E 帧框→受击盒语义未实证（provisional）' },
  // t61/A-02：背击暴击率未 verified 时的显式策略登记（非数值回退；保持主暴击率，不采用回退 0）
  'ext:combat.crit.backAttackRate.keepMainRate': { value: 0, source: 't61 A-02：profile.combat.crit.backAttackRate 非 verified（A12 unverified）', note: '非数值登记：背击保持主暴击率（「独立/叠加」语义未实证，t2 §5.3）；禁止以回退 0 替换主暴击率' },
  // t61/A-03：`.mob [ability category][HP MAX]` 绝对值语义未实证 → 默认不缩放；以下两项为登记键（非数值）
  'ext:monster.damage.hpMaxMultiplierIgnored': { value: 0, source: 't61 A-03：.mob [ability category][HP MAX] 绝对值（goblin 70 / foreman 800）', note: '非数值登记：未实证为 ×100 百分比，默认不参与 HP 缩放；仅诊断告警' },
  'ext:monster.damage.hpMaxMultiplierScale': { value: 0, source: 't61 A-03：options.hpMaxPolicy=percent-of-base 显式启用', note: '非数值登记：显式启用旧 provisional 占位语义（HP MAX / ext:monster.damage.hpMaxMultiplierBase）时才消费；默认关闭' },
  // t68/BF-R4-01/02：`.stk [hp recovery]/[mp recovery]` 语义为 provisional 假设（t61 stackableParser 已标、t57/t63 审计）；以下为登记键（消费时由 consumableEffect.ts 显式告警，不得静默当确定语义）
  'ext:consumable.recovery.pctOfMax': { value: 0, source: 't62/E-13：.stk [hp recovery]/[mp recovery] 的 % 数值（t61 stackableParser）', note: '非数值登记：% 视为「上限百分比、立即全额恢复」是 provisional 假设（aux 第 3 数语义未实证；服务端 consumable.js 把它命名 durationMs，与「立即全额」冲突）；行为数值保持，仅显式告警' },
  'ext:consumable.recovery.auxIgnored': { value: 0, source: 't61 stackableParser：.stk [hp recovery]/[mp recovery] 第 3 数 aux（真实 83 行 ≠1000，2000/3000/5000/10000/30000/…）', note: '非数值登记：aux 语义未实证（服务端命名 durationMs），当前完全不消费 aux、仅显式告警（不得静默忽略）' },
  'ext:consumable.recovery.partyTargetAsSelf': { value: 0, source: 't61 stackableParser：.stk [hp recovery]/[mp recovery] target（myself 316 / party 3）', note: '非数值登记：target=party 的组队恢复语义未实证，当前按自身（self）恢复处理、仅显式告警' },
  'ext:consumable.recovery.fallbackRate35': { value: 0.35, source: 't62/t57 B-06/E-13：旧 dungeonEngine.ts 固定 ±35% 上限（无 PVF/PC 出处）', note: 'PVF stackable 数值未就绪/缺失时的显式回退恢复率（HP/MP 上限 × 0.35），provisional；使用时显式告警（兜底不得静默）' },
  // ---- t65 P1 语义批（数据/物理层）：登记/provisional 回退键（仅追加；不改 t68 4 键语义） ----
  // A-05：怪物攻击命中时点推断（t57 A-05；t65 条件修复后命中时点仍为 provisional）
  'ext:monster.attack.aniHitFrameStartMs': { value: 0, source: 't65/A-05：.mob [attack motion] .ani 首个 0x0F 帧框帧起点', note: '非数值登记：以首个 0x0F 帧框起点作为命中时点是 provisional 解释（PC 激活/去重语义未定位 t1 §8.2；t3 §4.2/§6 仅证 0x0F 是判定帧）' },
  'ext:monster.attack.aniHitFallbackHalfTotal': { value: 0, source: 't65/A-05：有 .ani 时序但无 0x0F 帧框', note: '非数值登记：无 0x0F 帧框时命中时点回退 total/2 是 provisional（非 PC 实证）' },
  // A-06：.ani 0x0F 帧框 max abs 远端 → 发起攻击 reach（provisional）
  'ext:monster.reachPx.aniScale': { value: 1, source: 't65/A-06：.ani 0x0F 帧框远端 max(|x|,|x+w|) → reach 的缩放系数', note: 'provisional 回退：1 = 直接以远端 px 作进入攻击距离阈值；PC 如何把 3D 帧框转为发起阈值未实证（可经 profile.monster.reachPx.aniScale 覆盖）' },
  'ext:monster.attack.aniReachCandidate': { value: 0, source: 't65/A-06：.ani 0x0F 帧框 max abs 水平远端作 reach 候选', note: '非数值登记：采用 .ani 远端作「进入攻击距离」阈值是 provisional 语义（t3 §6.1）' },
  // A-08：技能 [level info] 列语义/单位（provisional）
  'ext:combat.skillMultiplier.levelInfoRow': { value: 0, source: 't65/A-08：.skl [level info] 第 0 列 /100 作倍率、第 3 列作固定加值', note: '非数值登记：列语义/单位为 provisional（t2 §3.2 数据高、组合低；row 存在也告警；列映射可经 opts 覆盖）' },
  // A-09：2 值“1级/满级”线性插值与 maxLevel 缺省推断（provisional）
  'ext:combat.skillSeries.twoValueInterpolation': { value: 0, source: 't65/A-09：.skl [consume MP]/[cool time]/[casting time] 2 值序列', note: '非数值登记：2 值按 [1, maxLevel] 线性插值（「1 级/满级」）是推断，provisional' },
  'ext:combat.skillSeries.maxLevelMissing': { value: 0, source: 't65/A-09：2 值序列但 maxLevel 缺失/非法', note: '非数值登记：不再默认 maxLevel=2 插值；回退第 1 值（值级）并告警（provisional）' },
  // B-02/B-03：physicsProfile lineA provisional/uncertain 项登记（非数值；逐项告警见 collectLineAProvisionalWarnings / physicsProfile warnings）
  'ext:physics.lineA.hitStopRaw': { value: 0, source: 't65/B-02：lineA.hitStopRaw=60（uncertain:true，provisional 工具默认）', note: '非数值登记：hitStopRaw 作为硬直 delay/accel 来源是 provisional/uncertain（t1 t4 待校准；delay=trunc(s*333)、accel=-1000*speed/delay）' },
  'ext:physics.lineA.hitstop': { value: 0, source: 't65/B-02：lineA.hitstop.ticks=0（uncertain:true）', note: '非数值登记：独立顿帧未定位；0=不启用' },
  'ext:physics.lineA.decaySwitch': { value: 0, source: 't65/B-03：lineA.decaySwitch=true（uncertain；CSafeInt(this+0x2494) 语义未确认）', note: '非数值登记：击退位移/线性减速开关的字段语义未确认' },
  'ext:physics.lineA.liftUpVz': { value: 0, source: 't65/B-02：lineA.liftUpVz.scale=1.0（provisional）', note: '非数值登记：浮空初速 vz=.atk[lift up]×scale 为 provisional（待 t4）' },
  'ext:physics.lineA.downTicks': { value: 0, source: 't65/B-02：lineA.downTicks.value=42（provisional）', note: '非数值登记：倒地持续 tick 为旧值 provisional（待 t4）' },
  'ext:physics.lineA.fallbacks': { value: 0, source: 't65/B-02：lineA.fallbacks.hitRecoveryMs=500 / hitstunAfterHitMs=320', note: '非数值登记：旧 TS 兜底值（无 PC 证据，待 t4/t20 校准）' },
  'ext:physics.lineA.invuln': { value: 0, source: 't65/B-03：lineA.invuln=2000/1500/1300/650（provisional）', note: '非数值登记：无敌毫秒值为旧 TS 硬编码 provisional（无 PC 证据）' },
  'ext:physics.lineA.droppedItemGravity': { value: 0, source: 't65/B-03：lineA.droppedItemGravityPxPerSecSq=1980（provisional）', note: '非数值登记：掉落物重力=旧 0.55 px/tick²×60² provisional' },
  'ext:physics.lineA.projectileGravity': { value: 0, source: 't65/B-03：lineA.projectileGravityPxPerSecSq=900/1512（provisional）', note: '非数值登记：投掷物重力=旧 0.25/0.42 px/tick²×60² provisional' },
  'ext:physics.lineA.backstep': { value: 0, source: 't65/B-03：lineA.backstep 4.4/4.2（provisional）', note: '非数值登记：后跳旧 TS 自造值 provisional' },
  'ext:physics.lineA.jumpVzFallback': { value: 0, source: 't65/B-03：lineA.jumpVzFallbackPxPerSec=430（provisional）', note: '非数值登记：[jump power] 缺失时缺省 430 为 provisional（待 t4）' },
  'ext:physics.lineA.friction': { value: 0, source: 't65/B-03：lineA.downFriction=0.82 / hitGroundedFriction=0.92', note: '非数值登记：受击/倒地摩擦系数为旧配置 provisional（无 PC 证据）' },
  'ext:physics.lineA.horizontalBounce': { value: 0, source: 't65/B-03：lineA.horizontalBounce（provisional）', note: '非数值登记：水平反弹触发条件近似 provisional（t1 §7 公式实证）' },
  'ext:physics.lineA.groundBounce': { value: 0, source: 't65/B-03：lineA.groundBounce.enabled=false（无 PC 证据）', note: '非数值登记：Z 轴落地弹跳无 PC 静态证据，默认禁用' },
  'ext:physics.lineA.specialReaction3': { value: 0, source: 't65/B-03：lineA.specialReaction3.enabled=false（sub_56CE30 未反编译）', note: '非数值登记：reaction=3 分支未反编译，缺省不启用并告警' },
  'ext:physics.lineA.attackFallbacks': { value: 0, source: 't65/B-02：lineA.attackFallbacks（.atk 未就绪时显式回退）', note: '非数值登记：普攻 .atk 回退表；使用时另有告警' },
  'ext:physics.lineA.hitboxes': { value: 0, source: 't65/B-03/B-10：lineA.hitboxes（provisional 可配置 hitbox/fallback 表）', note: '非数值登记：hitbox 常量/玩家攻击 fallback 为 provisional（旧 Go sim.go/旧 web 现状）' },
  'ext:physics.lineA.actionWalkSpeedFactor': { value: 0, source: 't65/B-03：lineA.actionWalkSpeedFactor=0.78（旧 TS）', note: '非数值登记：动作中行走速度系数为旧配置 provisional' },
  'ext:physics.lineA.input': { value: 0, source: 't65/B-03：lineA.input（旧 TS 键位/双击窗口，t4 未实测）', note: '非数值登记：键位/窗口外置 provisional' },
  'ext:physics.lineA.floatRandom': { value: 0, source: 't65/B-03：lineA.floatRandom（仅配置记录，运行时未消费）', note: '非数值登记：浮动区间运行时未消费（待 t20/t4）' },
  // B-09：玩家近战 Y 容差回退（旧 web py±42，非 A12 实证）
  'ext:player.melee.verticalTolerancePx': { value: 42, source: 't65/B-09：旧版近战 py±42（web 现状；t50 实测 X 普攻打空后引入）', note: 'provisional 显式回退：近战 Y 发起容差 42px（非 A12 实证；可经 profile.combat.meleeAttack.verticalTolerancePx 覆盖）' },
  // B-10：玩家普攻 fallback 框与帧窗 2..5（旧 Go sim.go）
  'ext:lineA.playerAttack1Fallback': { value: 0, source: 't65/B-10：lineA.hitboxes.playerAttack1Fallback {x:16,y:-16,z:0,w:112,h:32,d:92}', note: '非数值登记：旧 Go sim.go:327-330 的普攻 1 段 fallback 框（t2 §4 未定位；provisional）' },
  'ext:lineA.playerAttack2Fallback': { value: 0, source: 't65/B-10：lineA.hitboxes.playerAttack2Fallback {x:16,y:-16,z:0,w:112,h:32,d:92}', note: '非数值登记：旧 Go sim.go:327-330 的普攻 2 段 fallback 框（provisional）' },
  'ext:lineA.playerAttackFallbackFrameWindow': { value: 0, source: 't65/B-10：普攻无 0x0F 框时 fallback 有效帧窗 2..5（旧 Go sim.go 等价）', note: '非数值登记：帧窗 2..5 为旧 Go 硬编码 provisional（t66 消费；lineA.hitboxes.playerAttackFrameWindow）' },
  // B-18：.map [greed] 门掩码解码（A..P→4-bit，代码推断）
  'ext:map.greedDoorMask': { value: 0, source: 't65/B-18：pvfCatalog [greed] 每格 2 字符 A..P→0..15 门掩码（1=右/2=上/4=左/8=下）', note: '非数值登记：A..P→4-bit 门掩码解码为代码推断（t2/t3/t5/t8 无实证）；provisional' },
  'ext:map.greedUnknownCode': { value: 0, source: 't65/B-18：[greed] 非法字符/缺省占位 @ → 按 0 解码', note: '非数值登记：未知/占位字符静默为 0 已改为诊断+告警；按 0 解码是 provisional 回退' },
  // B-19：pvfCatalog .mob 缺省/下限 clamp（旧 web 现状；缺失/越界走回退表并告警）
  'ext:mob.width.default': { value: 36, source: 't65/B-19：pvfCatalog 旧缺省 width=36（.mob [width] 缺失）', note: 'provisional 缺省（非 PC 证据）' },
  'ext:mob.width.min': { value: 20, source: 't65/B-19：pvfCatalog 旧下限 width>=20', note: 'provisional 下限 clamp（非 PC 证据）' },
  'ext:mob.weight.default': { value: 45000, source: 't65/B-19：pvfCatalog 旧缺省 weight=45000', note: 'provisional 缺省（非 PC 证据）' },
  'ext:mob.weight.min': { value: 15000, source: 't65/B-19：pvfCatalog 旧下限 weight>=15000', note: 'provisional 下限 clamp（非 PC 证据）' },
  'ext:mob.hitRecovery.min': { value: 100, source: 't65/B-19：pvfCatalog 旧下限 hitRecovery>=100', note: 'provisional 下限 clamp（非 PC 证据；缺省沿用 ext:monster.hitRecovery.defaultHitRecovery=500）' },
  'ext:mob.moveSpeed.min': { value: 80, source: 't65/B-19：pvfCatalog 旧下限 moveSpeed>=80', note: 'provisional 下限 clamp（非 PC 证据；缺省沿用 ext:monster.moveSpeed.missingDefault=300）' },
  'ext:mob.attackDelayMs.default': { value: 1500, source: 't65/B-19：pvfCatalog 旧缺省 attackDelayMs=1500', note: 'provisional 缺省（非 PC 证据）' },
  'ext:mob.attackDelayMs.min': { value: 400, source: 't65/B-19：pvfCatalog 旧下限 attackDelayMs>=400', note: 'provisional 下限 clamp（非 PC 证据）' },
  'ext:mob.sight.default': { value: 300, source: 't65/B-19：pvfCatalog 旧缺省 sight=300', note: 'provisional 缺省（非 PC 证据）' },
  'ext:mob.sight.min': { value: 120, source: 't65/B-19：pvfCatalog 旧下限 sight>=120', note: 'provisional 下限 clamp（非 PC 证据）' },
  // A-12：玩家受击反馈公式 provisional 登记
  'ext:physics.playerHurtFeedback': { value: 0, source: 't65/A-12：resolvePlayerHurtFeedback 硬直/击退/accel 公式（t49）', note: '非数值登记：玩家受击硬直/击退初速/accel=trunc(1000×speed/delay) 为 provisional（PC 公式未定位；hitStopRaw uncertain）' },
  // ---- t73（用户实机反馈：怪物移动速度/行为异常）：`.mob [move speed]` 不再未实证地按 px/s 直接消费 ----
  // 旧 Web 现状显式包络：perTickPx = clamp(moveSpeed / 260, 0.85, 2.1)（60Hz tick），× tickHz（profile.engine.tickHz，缺省 60）→ px/s；
  // 非 PC 实证（t3 §5.2/U4：EXE 是否缩放静态未定位；t56 证据表 mob.move_speed=unverified）——仅显式回退 + 告警 + 登记。
  'ext:monster.moveSpeed.legacyPerTickDivisor': { value: 260, source: 't73：旧 Web 怪物移动 clamp(moveSpeed / 260, 0.85, 2.1) px/tick 的除数（t49 之前 dungeonEngine 现状）', note: '旧 Web 现状、非 PC 实证（t73 显式回退：未实证的 px/s 直消费回滚到旧包络）' },
  'ext:monster.moveSpeed.legacyPerTickMin': { value: 0.85, source: 't73：旧 Web 怪物移动 clamp(moveSpeed / 260, 0.85, 2.1) px/tick 的下限（t49 之前 dungeonEngine 现状）', note: '旧 Web 现状、非 PC 实证（moveSpeed<=0 时不下限抬起，仍为 0 不移动，t73 修正）' },
  'ext:monster.moveSpeed.legacyPerTickMax': { value: 2.1, source: 't73：旧 Web 怪物移动 clamp(moveSpeed / 260, 0.85, 2.1) px/tick 的上限（t49 之前 dungeonEngine 现状）', note: '旧 Web 现状、非 PC 实证（封顶 2.1px/tick × 60Hz = 126 px/s）' },
  'ext:monster.moveSpeed.legacyEnvelope': { value: 0, source: 't73：resolveMonsterProgression 在 profile.monster.moveSpeed.toPxPerSec 未 verified/provisional 时走旧 Web clamp(moveSpeed/260,0.85,2.1) px/tick × tickHz', note: '非数值登记：`.mob [move speed]` 直接按 px/s 消费未实证（t3 U4）→ 回退旧 Web 包络（provisional；PC 真实速度换算待 reverse-ai 专项校准）' },
  'ext:monster.moveSpeed.zeroNoMove': { value: 0, source: 't73：.mob [move speed] <= 0 的怪（71 个，固定炮台/不可移动）', note: '非数值登记：moveSpeed<=0 → 移动速度 0（不移动）；不再被旧 0.85px/tick 下限抬起（旧 bug 一并修）' },
}

export type CoefSource = 'verified' | 'provisional' | 'fallback'

export interface ResolvedNumber {
  value: number
  status: CoefSource
  path: string
  warning?: string
}

function describeFallback(path: string, fb: FallbackEntry | undefined, value: number): string {
  if (!fb) return `[${path}] 无 profile 系数且未登记回退 → 使用 0（provisional）`
  return `[${path}] 使用显式回退占位 ${value}（非 PC 实证；来源 ${fb.source}；${fb.note}）`
}

/** 解析单个数值系数：verified → provisional → 显式回退表。不抛异常。 */
export function resolveCoef(
  path: string,
  coef: ProfileCoef | null | undefined,
  warnings: string[],
  fallbackUsed: string[],
): ResolvedNumber {
  if (coef && coef.status === 'verified' && typeof coef.value === 'number' && Number.isFinite(coef.value)) {
    return { value: coef.value, status: 'verified', path }
  }
  if (coef && coef.status === 'provisional' && typeof coef.value === 'number' && Number.isFinite(coef.value)) {
    const w = `[${path}] 使用 profile 的 provisional 系数 ${coef.value}（来源 ${coef.source}；非 PC 实证）`
    warnings.push(w)
    fallbackUsed.push(path)
    return { value: coef.value, status: 'provisional', path, warning: w }
  }
  const fb = PROVISIONAL_FALLBACKS[path]
  const value = typeof fb?.value === 'number' ? fb.value : 0
  const w = describeFallback(path, fb, value)
  warnings.push(w)
  fallbackUsed.push(path)
  return { value, status: 'fallback', path, warning: w }
}

/** 解析区间系数（如伤害浮动）。 */
export function resolveCoefRange(
  path: string,
  range: ProfileCoefRange | null | undefined,
  warnings: string[],
  fallbackUsed: string[],
): { min: number; max: number; status: CoefSource; path: string } {
  if (range && range.status === 'verified' && typeof range.min === 'number' && typeof range.max === 'number' && Number.isFinite(range.min) && Number.isFinite(range.max)) {
    return { min: Math.min(range.min, range.max), max: Math.max(range.min, range.max), status: 'verified', path }
  }
  if (range && range.status === 'provisional' && typeof range.min === 'number' && typeof range.max === 'number') {
    const w = `[${path}] 使用 profile 的 provisional 区间 ${range.min}..${range.max}（来源 ${range.source}；非 PC 实证）`
    warnings.push(w)
    fallbackUsed.push(path)
    return { min: Math.min(range.min, range.max), max: Math.max(range.min, range.max), status: 'provisional', path }
  }
  const fb = PROVISIONAL_FALLBACKS[path]
  const min = typeof fb?.min === 'number' ? fb.min : 1
  const max = typeof fb?.max === 'number' ? fb.max : 1
  const w = `[${path}] 使用显式回退占位 ${min}..${max}（非 PC 实证；来源 ${fb?.source ?? '未登记'}；${fb?.note ?? ''}）`
  warnings.push(w)
  fallbackUsed.push(path)
  return { min: Math.min(min, max), max: Math.max(min, max), status: 'fallback', path }
}

/** 解析 .atk 数值（缺省时用回退表中的显式占位并告警）。 */
function resolveAtkNumber(value: number | undefined, path: string, warnings: string[], fallbackUsed: string[]): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const fb = PROVISIONAL_FALLBACKS[path]
  const v = typeof fb?.value === 'number' ? fb.value : 0
  warnings.push(describeFallback(path, fb, v))
  fallbackUsed.push(path)
  return v
}

export interface AccountingHit {
  /** 最终伤害（整数，至少 1，与旧 dungeonEngine 的 Math.max(1, Math.round(...)) 一致） */
  damage: number
  crit: boolean
  backAttack: boolean
  /** 本次伤害浮动乘数 */
  variance: number
  critRateUsed: number
  critMultiplierUsed: number
  backAttackMultiplierUsed: number
  /**
   * t61/A-02：本次暴击率的来源（可观测）——'main' 主暴击率（含背击时未 verified backAttackRate → 保持主暴击率）；
   * 'explicit-backAttack' 调用方显式 backAttackCritRate；'profile-verified-backAttack' profile 的 backAttackRate 为 verified。
   */
  critRateSource: 'main' | 'explicit-backAttack' | 'profile-verified-backAttack'
  /** 是否使用了任何非实证系数（provisional/fallback） */
  provisional: boolean
  warnings: string[]
  fallbackUsed: string[]
  /** 消耗的随机数序列（按调用顺序，便于复现/断言） */
  randomDraws: number[]
}

export interface ComputeDamageArgs {
  profile: VersionProfile
  /** 攻击力基数（物理/魔法，由调用方从角色属性/.chr 提供） */
  attackPower: number
  /** 技能倍率（由调用方用 resolveSkillMultiplier 从 .skl [level info] 取得）；缺省 1 */
  skillMultiplier?: number
  /** 技能固定加值（.skl level info 第 3 列，如 25→215；由 resolveSkillMultiplier 给出）；缺省 0 */
  skillFlatBonus?: number
  /** .atk 字段 */
  atk?: { damageBonus?: number; absoluteDamage?: number; damagePercent?: number } | null
  /** 角色暴击率（0..1）；缺省用 profile.combat.crit.rate → 回退表 */
  critRate?: number
  critDamageMultiplier?: number
  backAttack?: boolean
  /**
   * 背击时的暴击率（0..1）显式覆盖；缺省时仅采用 profile.combat.crit.backAttackRate 的 **verified** 值，
   * 否则保持主暴击率（t61/A-02：不以未实证/回退 0 替换主暴击率）。
   */
  backAttackCritRate?: number
  backAttackMultiplier?: number
  /** 注入确定性随机（返回 [0,1)）；缺省 Math.random */
  rng?: () => number
  /** 仅当未显式给 skillMultiplier 时：使用 web 现状技能等级公式 base + step×level（provisional 回退） */
  skillLevel?: number
}

/**
 * 本地伤害计算（供 t20 在 dungeonEngine 命中处理处替换 Math.random()<0.28 等写死值）。
 * 组合公式（provisional，t2 §5.3 未定位最终公式）：
 *   base = max(0, attackPower × (damagePercent/100) × skillMultiplier + skillFlatBonus + absoluteDamage) × (1 + damageBonus/100)
 *   dmg  = round(base × damageRoll × (crit ? critMultiplier : 1) × (backAttack ? backAttackMultiplier : 1))
 * 其中 attackPower/damagePercent/damageBonus 来自 .atk/.chr/.skl 数据，其余系数来自 profile.combat 或显式回退表。
 */
export function computeDamage(args: ComputeDamageArgs): AccountingHit {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const profile = args.profile
  const combat = profile?.combat ?? null
  const draws: number[] = []
  const rng = args.rng ?? Math.random
  const draw = (): number => {
    const r = rng()
    draws.push(r)
    return Number.isFinite(r) ? Math.min(0.999999999, Math.max(0, r)) : 0
  }

  // 暴击率 / 暴击倍率 / 背击倍率
  let critRateUsed: number
  if (typeof args.critRate === 'number' && Number.isFinite(args.critRate)) {
    critRateUsed = args.critRate
  } else {
    critRateUsed = resolveCoef('combat.crit.rate', combat?.crit?.rate, warnings, fallbackUsed).value
  }
  let critMultiplierUsed: number
  if (typeof args.critDamageMultiplier === 'number' && Number.isFinite(args.critDamageMultiplier)) {
    critMultiplierUsed = args.critDamageMultiplier
  } else {
    critMultiplierUsed = resolveCoef('combat.crit.damageMultiplier', combat?.crit?.damageMultiplier, warnings, fallbackUsed).value
  }
  let backAttackMultiplierUsed: number
  if (typeof args.backAttackMultiplier === 'number' && Number.isFinite(args.backAttackMultiplier)) {
    backAttackMultiplierUsed = args.backAttackMultiplier
  } else {
    backAttackMultiplierUsed = resolveCoef('combat.crit.backAttackMultiplier', combat?.crit?.backAttackMultiplier, warnings, fallbackUsed).value
  }

  // 技能倍率：优先显式 skillMultiplier（调用方已从 .skl level info 取）；否则若给 skillLevel 走回退公式
  let skillMultiplier = 1
  let skillFlatBonus = args.skillFlatBonus ?? 0
  if (typeof args.skillMultiplier === 'number' && Number.isFinite(args.skillMultiplier)) {
    skillMultiplier = args.skillMultiplier
  } else if (typeof args.skillLevel === 'number' && Number.isFinite(args.skillLevel)) {
    const base = resolveCoef('combat.multiplier.skillLevelBase', combat?.multiplier?.skillLevelBase, warnings, fallbackUsed).value
    const step = resolveCoef('combat.multiplier.skillLevelStep', combat?.multiplier?.skillLevelStep, warnings, fallbackUsed).value
    skillMultiplier = base + step * args.skillLevel
  }

  // .atk 数据
  const damagePercent = resolveAtkNumber(args.atk?.damagePercent, 'ext:combat.damagePercent', warnings, fallbackUsed)
  const damageBonus = resolveAtkNumber(args.atk?.damageBonus, 'ext:combat.damageBonus', warnings, fallbackUsed)
  const absoluteDamage = resolveAtkNumber(args.atk?.absoluteDamage, 'ext:combat.absoluteDamage', warnings, fallbackUsed)
  // RB-04：百分比基准来自 profile.combat.scales.percent（verified 100），damageBonus 的百分比基准来自 multiplier.damageBonusPercent
  const percentScale = resolveCoef('combat.scales.percent', combat?.scales?.percent, warnings, fallbackUsed).value
  const bonusPercentScale = resolveCoef('combat.multiplier.damageBonusPercent', combat?.multiplier?.damageBonusPercent, warnings, fallbackUsed).value
  const safePercent = percentScale > 0 ? percentScale : 100
  const safeBonusPercent = bonusPercentScale > 0 ? bonusPercentScale : 100

  // 伤害浮动（未实证 → 回退 0.92..1.08；注意 profile.combat.variance.horizontal/vertical 是击退/浮空浮动，不用于伤害）
  const varRange = resolveCoefRange('combat.variance.damageRoll', undefined, warnings, fallbackUsed)
  const variance = varRange.min + draw() * (varRange.max - varRange.min)

  // 背击暴击率（A-02 / t61 修复）：
  //  - 调用方显式给 backAttackCritRate → 用它（显式输入，不是推断）；
  //  - 否则仅当 profile.combat.crit.backAttackRate.status === 'verified'（PC 实证）时采用其值；
  //  - 否则【不得】用 unverified / 回退表 0 替换主暴击率：保持主暴击率 critRateUsed。
  //    显式 provisional policy：「背击不改变暴击率」——「独立背击率」与「叠加」语义未实证（t2 §5.3），
  //    回退 0 会让背击暴击率恒 0（比正面 0.28 还低）属语义错误，故不采用回退值。
  const backAttack = args.backAttack === true
  let effectiveCritRate = critRateUsed
  let critRateSource: AccountingHit['critRateSource'] = 'main'
  if (backAttack) {
    const backRateCoef = combat?.crit?.backAttackRate
    if (typeof args.backAttackCritRate === 'number' && Number.isFinite(args.backAttackCritRate)) {
      effectiveCritRate = args.backAttackCritRate
      critRateSource = 'explicit-backAttack'
    } else if (
      backRateCoef &&
      backRateCoef.status === 'verified' &&
      typeof backRateCoef.value === 'number' &&
      Number.isFinite(backRateCoef.value)
    ) {
      effectiveCritRate = backRateCoef.value
      critRateSource = 'profile-verified-backAttack'
    } else {
      // 未 verified：保持主暴击率；显式告警 + 登记（不在 fallbackUsed 记回退 0，因为未采用回退值）
      warnings.push(
        `[combat.crit.backAttackRate] profile 背击暴击率未 verified（status=${backRateCoef?.status ?? '缺失'}）→ 不替换主暴击率，保持主暴击率 ${critRateUsed}（t61/A-02 provisional policy：背击不改变暴击率；独立/叠加语义未实证，未采用回退 0）`,
      )
      fallbackUsed.push('ext:combat.crit.backAttackRate.keepMainRate')
    }
  }

  const crit = draw() < effectiveCritRate
  let base = args.attackPower * (damagePercent / safePercent) * skillMultiplier + skillFlatBonus + absoluteDamage
  base *= 1 + damageBonus / safeBonusPercent
  if (!Number.isFinite(base) || base < 0) base = 0

  let dmg = base * variance * (crit ? critMultiplierUsed : 1) * (backAttack ? backAttackMultiplierUsed : 1)
  if (!Number.isFinite(dmg)) dmg = 1
  const damage = Math.max(1, Math.round(dmg))

  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  const provisional = fallbackUsed.length > 0
  return {
    damage,
    crit,
    backAttack,
    variance,
    critRateUsed: effectiveCritRate,
    critRateSource,
    critMultiplierUsed,
    backAttackMultiplierUsed,
    provisional,
    warnings: uniq(warnings),
    fallbackUsed: uniq(fallbackUsed),
    randomDraws: draws,
  }
}

/** t65/A-08：`.skl [level info]` 列映射/单位（可配；缺省 percentCol=0、flatCol=3、percentScale=100）。 */
export interface SkillLevelInfoColumnMap {
  /** 倍率百分比列（默认 0） */
  percentCol?: number
  /** 固定加值列（默认 3） */
  flatCol?: number
  /** 百分比列除数/单位（默认 100：列值 150 → ×1.5） */
  percentScale?: number
}

/**
 * 技能 [level info] 第 0 列（攻击力%）与第 3 列（攻击力+）→ 倍率与固定加值（t2 §3.2，确定度：数据高/组合低）。
 * t65/A-08：**row 存在也输出 provisional 告警**（列语义/单位为推断，此前 row 存在时零告警）并登记
 * `ext:combat.skillMultiplier.levelInfoRow`；列映射/单位可经 opts 覆盖（缺省 0/3/100，行为不变）。
 */
export function resolveSkillMultiplierFromLevelInfo(
  row: number[] | null | undefined,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
  opts: SkillLevelInfoColumnMap = {},
): { multiplier: number; flatBonus: number } {
  if (!row || row.length === 0) {
    warnings.push('[ext:combat.skillMultiplier] 无 .skl [level info] 行，技能倍率回退 1、固定加值 0（provisional）')
    fallbackUsed.push('ext:combat.skillMultiplier')
    return { multiplier: 1, flatBonus: 0 }
  }
  const percentCol = typeof opts.percentCol === 'number' && Number.isInteger(opts.percentCol) && opts.percentCol >= 0 ? opts.percentCol : 0
  const flatCol = typeof opts.flatCol === 'number' && Number.isInteger(opts.flatCol) && opts.flatCol >= 0 ? opts.flatCol : 3
  const percentScale =
    typeof opts.percentScale === 'number' && Number.isFinite(opts.percentScale) && opts.percentScale > 0 ? opts.percentScale : 100
  const pct = typeof row[percentCol] === 'number' && Number.isFinite(row[percentCol]) ? row[percentCol] : percentScale
  const flat = typeof row[flatCol] === 'number' && Number.isFinite(row[flatCol]) ? row[flatCol] : 0
  const multiplier = pct / percentScale
  warnings.push(
    `[ext:combat.skillMultiplier] 技能倍率 = .skl [level info] 第 ${percentCol} 列 ${pct} / ${percentScale} → ×${multiplier}，固定加值 = 第 ${flatCol} 列 ${flat}（t65/A-08 provisional：列语义/单位为推断，t2 §3.2 数据高、组合低；登记 ext:combat.skillMultiplier.levelInfoRow）`,
  )
  fallbackUsed.push('ext:combat.skillMultiplier.levelInfoRow')
  return { multiplier, flatBonus: flat }
}

/**
 * 技能双值/多值数组按等级取值（t2 §3.1：[consume MP] / [cool time] 为 2 个 float = 1 级 / 满级）。
 *  - 1 值：所有等级同值（不告警）；
 *  - 2 值：在 [1, maxLevel] 间线性插值 —— **t65/A-09**：该「1 级/满级」假设与线性插值为推断 → 输出 provisional 告警；
 *    **maxLevel 缺失/非法（<2）不再默认 2** → 回退第 1 值并告警（`ext:combat.skillSeries.maxLevelMissing`）；
 *  - ≥3 值：按等级索引（1 级取 [0]），越界夹到首/尾（数据布局，不告警）。
 * warnings/fallbackUsed 为可选通道（向后兼容）；调用方应透传并去重输出。
 */
export function resolveSkillSeriesValue(
  values: readonly number[] | null | undefined,
  level: number,
  maxLevel?: number,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number | undefined {
  if (!values || values.length === 0) return undefined
  const lv = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1))
  if (values.length === 1) return values[0]
  if (values.length === 2) {
    const ml = typeof maxLevel === 'number' && Number.isFinite(maxLevel) ? Math.floor(maxLevel) : Number.NaN
    if (!Number.isFinite(ml) || ml < 2) {
      warnings.push(
        `[ext:combat.skillSeries] 2 值技能序列但 maxLevel 缺失/非法（${String(maxLevel)}）→ 回退第 1 值 ${values[0]}（t65/A-09：不再默认 maxLevel=2 线性插值；登记 ext:combat.skillSeries.maxLevelMissing）`,
      )
      fallbackUsed.push('ext:combat.skillSeries.maxLevelMissing')
      return values[0]
    }
    const t = Math.min(1, Math.max(0, (lv - 1) / (ml - 1)))
    const v = values[0] + (values[1] - values[0]) * t
    warnings.push(
      `[ext:combat.skillSeries] 2 值技能序列按 [1..${ml}] 线性插值（level ${lv} → ${v}；t65/A-09 provisional：「2 值=1 级/满级」与线性插值为推断；登记 ext:combat.skillSeries.twoValueInterpolation）`,
    )
    fallbackUsed.push('ext:combat.skillSeries.twoValueInterpolation')
    return v
  }
  return values[Math.min(values.length - 1, lv - 1)]
}

export interface ResolveCooldownArgs {
  profile: VersionProfile
  /** 直接给最终基础冷却（毫秒）；优先于 coolTimeValues */
  baseCooldownMs?: number | null
  /** .skl [cool time]（1级/满级 或 每级数组） */
  coolTimeValues?: readonly number[] | null
  level?: number
  maxLevel?: number
  /** .chr [weapon skill info] 对应物理/魔法冷却倍率；缺省 1 */
  weaponCooldownMul?: number
  /** .skl [skill command advantage] 第 0 值（0.1% 单位，10 → 冷却 -1.0%） */
  commandAdvantageRaw?: number
  /** 缺省冷却（缺 [cool time] 且未传 baseCooldownMs 时用；缺省走回退表 2400） */
  defaultMs?: number
  /**
   * t79/SA2-04：显式启用旧 Web 全局钳制回退（clampMinMs=700 / clampMaxMs=25000）。**默认 false**：
   * 默认不再用回退表钳制 PVF [cool time] 真值（t2 §3.3 PC 是否有全局钳制未定位；ch12 profile 两键 unverified/null；
   * 旧 Web Math.max(700, Math.min(25000, cd)) 是自造回退）。仅当 profile.combat.cooldown.clampMinMs/clampMaxMs 为
   * verified/provisional 且带数值时，才按 profile 值钳制；显式 true 时走旧回退表并告警/登记。
   */
  useLegacyClampFallback?: boolean
}

export interface ResolveCooldownResult {
  cooldownMs: number
  baseMs: number
  provisional: boolean
  warnings: string[]
  fallbackUsed: string[]
  /** t79/SA2-04：本次是否实际被钳制（'min' | 'max' = 实际夹紧；'none' = 未夹紧；默认不钳制时恒为 'none'）。 */
  clampApplied?: 'none' | 'min' | 'max'
  /**
   * t79/SA2-04（t84/F6 语义澄清）：**实际发生钳制时的来源**。
   * 仅当 `clampApplied !== 'none'` 时为 `'profile'` 或 `'legacy-fallback'`；未实际夹紧（`clampApplied === 'none'`）时恒为 `'none'`
   * （即使 profile 配置了可用上下界、或 `useLegacyClampFallback: true` 已评估回退表上下界）——是否被钳制请读 `clampApplied`。
   * `fallbackUsed` 含 `combat.cooldown.clampMinMs`/`clampMaxMs` 只表示评估/消费了该上下界（provisional 告警+登记），不代表实际发生了夹紧。
   */
  clampSource?: 'none' | 'profile' | 'legacy-fallback'
}

/**
 * 解析技能冷却（本地，服务端不校验）：
 *   cd = base(v) × weaponCooldownMul × (1 - commandAdvantageRaw×0.001)，四舍五入（≥0）。
 * t79/SA2-04 行为修复：
 *  - **默认不再钳制 PVF [cool time] 真值**（旧 Web 的 clamp 700..25000 是自造回退：t2 §3.3 PC 是否有全局钳制未定位；
 *    ch12 profile clampMinMs/clampMaxMs 为 unverified/null。119/300 技能有 >25000ms 值（p75 40000/p90 60000/max 200000）
 *    曾被截断到 25000，4 个技能 <700 被抬到 700 —— 现直接保留 PVF 值）；仅防空负值取 ≥0。
 *  - 仅当 profile.combat.cooldown.clampMinMs/clampMaxMs 为 **verified/provisional 且带数值** 时按该 profile 值钳制
 *    （provisional 走告警+登记；verified 直接用）；**真正被夹紧时**输出 `[combat.cooldown.clamp] …` 说明（含键名/来源/前后值）。
 *  - 显式 `useLegacyClampFallback: true` 时启用旧 Web 回退表 700..25000（resolveCoef → 告警 + 登记；缺 [cool time] 时回退 2400 照旧）。
 */
export function resolveCooldown(args: ResolveCooldownArgs): ResolveCooldownResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const combat = args.profile?.combat ?? null
  let base = typeof args.baseCooldownMs === 'number' && Number.isFinite(args.baseCooldownMs) ? args.baseCooldownMs : undefined
  if (base === undefined && args.coolTimeValues && args.coolTimeValues.length > 0) {
    base = resolveSkillSeriesValue(args.coolTimeValues, args.level ?? 1, args.maxLevel, warnings, fallbackUsed)
  }
  if (base === undefined || !Number.isFinite(base)) {
    if (typeof args.defaultMs === 'number' && Number.isFinite(args.defaultMs)) {
      base = args.defaultMs
    } else {
      const fb = PROVISIONAL_FALLBACKS['ext:combat.cooldown.defaultMs']
      base = fb.value!
      warnings.push(describeFallback('ext:combat.cooldown.defaultMs', fb, base))
      fallbackUsed.push('ext:combat.cooldown.defaultMs')
    }
  }
  let cd = base
  if (typeof args.weaponCooldownMul === 'number' && Number.isFinite(args.weaponCooldownMul) && args.weaponCooldownMul > 0) {
    cd *= args.weaponCooldownMul
  }
  if (typeof args.commandAdvantageRaw === 'number' && Number.isFinite(args.commandAdvantageRaw)) {
    // t2 §3.3：0.1% 单位（10 20 → 冷却 -1.0% / MP -2.0%）；应用顺序未定位（provisional）
    cd *= Math.max(0, 1 - args.commandAdvantageRaw * 0.001)
  }
  // t79/SA2-04：默认**不钳制** PVF [cool time] 真值（旧 Web 700..25000 为自造回退；ch12 profile unverified/null）。
  // 仅：①显式 useLegacyClampFallback=true → 走旧回退表（resolveCoef → 告警 + 登记）；
  //     ②profile.combat.cooldown.clampMinMs/clampMaxMs 为 verified/provisional 且带数值 → 按 profile 值钳制
  //       （provisional 告警 + 登记；verified 不告警不登记）。
  const usableClamp = (coef: ProfileCoef | null | undefined): coef is ProfileCoef =>
    !!coef && (coef.status === 'verified' || coef.status === 'provisional') && typeof coef.value === 'number' && Number.isFinite(coef.value)
  const legacyClamp = args.useLegacyClampFallback === true
  const minCoef = combat?.cooldown?.clampMinMs
  const maxCoef = combat?.cooldown?.clampMaxMs
  let lo: number | undefined
  let hi: number | undefined
  let clampSource: ResolveCooldownResult['clampSource'] = 'none'
  if (legacyClamp) {
    // 显式旧 Web 回退：固定走回退表 700..25000（不读 profile 值；resolveCoef → 告警 + 登记）。
    // 注意：两键登记/告警表示「消费了回退表上下界」；若最终未实际夹紧，clampSource 会在下方归 'none'（F6）。
    const min = resolveCoef('combat.cooldown.clampMinMs', undefined, warnings, fallbackUsed).value
    const max = resolveCoef('combat.cooldown.clampMaxMs', undefined, warnings, fallbackUsed).value
    lo = Math.min(min, max)
    hi = Math.max(min, max)
    clampSource = 'legacy-fallback'
  } else if (usableClamp(minCoef) || usableClamp(maxCoef)) {
    const minUsable = usableClamp(minCoef)
    const maxUsable = usableClamp(maxCoef)
    if (minUsable) {
      lo = minCoef.value as number
      if (minCoef.status === 'provisional') {
        warnings.push(`[combat.cooldown.clampMinMs] 使用 profile provisional 冷却下限 ${lo}ms（来源 ${minCoef.source ?? '?'}；非 PC 实证；t79 仅在 profile verified/provisional 带数值时钳制）`)
        fallbackUsed.push('combat.cooldown.clampMinMs')
      }
    }
    if (maxUsable) {
      hi = maxCoef.value as number
      if (maxCoef.status === 'provisional') {
        warnings.push(`[combat.cooldown.clampMaxMs] 使用 profile provisional 冷却上限 ${hi}ms（来源 ${maxCoef.source ?? '?'}；非 PC 实证；t79 仅在 profile verified/provisional 带数值时钳制）`)
        fallbackUsed.push('combat.cooldown.clampMaxMs')
      }
    }
    if (lo !== undefined && hi !== undefined && lo > hi) {
      const t = lo
      lo = hi
      hi = t
    }
    clampSource = 'profile'
  }
  let clampApplied: ResolveCooldownResult['clampApplied'] = 'none'
  if (lo !== undefined || hi !== undefined) {
    const before = cd
    let clamped = before
    if (lo !== undefined && clamped < lo) {
      clamped = lo
      clampApplied = 'min'
    }
    if (hi !== undefined && clamped > hi) {
      clamped = hi
      clampApplied = 'max'
    }
    if (clampApplied !== 'none') {
      const key = clampApplied === 'min' ? 'combat.cooldown.clampMinMs' : 'combat.cooldown.clampMaxMs'
      const bound = clampApplied === 'min' ? lo : hi
      const srcTxt = clampSource === 'legacy-fallback' ? '旧 Web 显式回退（useLegacyClampFallback=true）' : 'profile verified/provisional 冷却钳制'
      warnings.push(
        `[combat.cooldown.clamp] 冷却 ${Math.round(before)}ms 超出 ${srcTxt} ${clampApplied === 'min' ? '下限' : '上限'} ${bound}ms → 夹为 ${Math.round(clamped)}ms（t79/SA2-04：默认不钳制 PVF [cool time] 真值；登记键 ${key}）`,
      )
    }
    cd = clamped
  }
  // t84/F6：clampSource 只表示「实际发生钳制时的来源」——未实际夹紧时归 'none'（避免把启用的上下界/legacy 评估误读为已钳制）；
  // 显式 legacy 未夹紧时 fallbackUsed 仍登记两键（消费旧回退表上下界 + 告警，provisional=true），是否实际夹紧看 clampApplied。
  if (clampApplied === 'none') clampSource = 'none'
  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return {
    cooldownMs: Math.max(0, Math.round(cd)),
    baseMs: base,
    provisional: fallbackUsed.length > 0,
    warnings: uniq(warnings),
    fallbackUsed: uniq(fallbackUsed),
    clampApplied,
    clampSource,
  }
}

export interface ResolveMpCostArgs {
  profile: VersionProfile
  baseMpCost?: number | null
  consumeMpValues?: readonly number[] | null
  level?: number
  maxLevel?: number
  weaponMpMul?: number
  commandAdvantageRaw?: number
}

export interface ResolveMpCostResult {
  mpCost: number
  baseMp: number
  provisional: boolean
  warnings: string[]
  fallbackUsed: string[]
}

/** 解析技能 MP 消耗：base × weaponMpMul × (1 - commandAdvantageRaw×0.001)，向上取整（provisional）。 */
/** t2 §5.2：角色属性读入缩放（A12 flt_10DC9CC=10.0，verified）——`[physical attack]` 等读入后 ×10 存 WORD。 */
export function applyAttributeReadScale(
  raw: number,
  profile: VersionProfile | null,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number {
  const scale = resolveCoef('combat.scales.attributeRead', profile?.combat?.scales?.attributeRead, warnings, fallbackUsed).value
  return raw * scale
}

/** t2 §5.2：千分比→倍率（A12 flt_10C26DC=0.01，verified）——用于 [human active status rate]（60 → 0.6）。 */
export function statusPermilleToRate(
  rawPermille: number,
  profile: VersionProfile | null,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number {
  const scale = resolveCoef('combat.scales.statusRate', profile?.combat?.scales?.statusRate, warnings, fallbackUsed).value
  return rawPermille * scale
}

/** t2 §5.2：.skl 属性压平缩放（A12 flt_10DC1C0=0.9，verified；确定度中，消费语义待校准）。 */
export function applySkillFlatScale(
  raw: number,
  profile: VersionProfile | null,
  warnings: string[] = [],
  fallbackUsed: string[] = [],
): number {
  const scale = resolveCoef('combat.scales.skillFlat', profile?.combat?.scales?.skillFlat, warnings, fallbackUsed).value
  return raw * scale
}

export interface HitVarianceResult {
  /** 水平随机浮动倍率（t1 §1.1：A12 0.9~1.1，verified） */
  horizontal: number
  /** 垂直（浮空）随机浮动倍率（t1 §1.1：A12 0.8~1.2，verified） */
  vertical: number
  warnings: string[]
  fallbackUsed: string[]
  provisional: boolean
  randomDraws: number[]
}

/** t1 §1.1：击退/浮空随机浮动（profile.combat.variance.horizontal / vertical，verified 0.9~1.1 / 0.8~1.2）。 */
export function rollHitVariance(
  profile: VersionProfile | null,
  rng: () => number = Math.random,
): HitVarianceResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const draws: number[] = []
  const draw = (): number => {
    const r = rng()
    draws.push(r)
    return Number.isFinite(r) ? Math.min(0.999999999, Math.max(0, r)) : 0
  }
  const h = resolveCoefRange('combat.variance.horizontal', profile?.combat?.variance?.horizontal, warnings, fallbackUsed)
  const v = resolveCoefRange('combat.variance.vertical', profile?.combat?.variance?.vertical, warnings, fallbackUsed)
  const horizontal = h.min + draw() * (h.max - h.min)
  const vertical = v.min + draw() * (v.max - v.min)
  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return { horizontal, vertical, warnings: uniq(warnings), fallbackUsed: uniq(fallbackUsed), provisional: fallbackUsed.length > 0, randomDraws: draws }
}

export function resolveMpCost(args: ResolveMpCostArgs): ResolveMpCostResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  let base = typeof args.baseMpCost === 'number' && Number.isFinite(args.baseMpCost) ? args.baseMpCost : undefined
  if (base === undefined && args.consumeMpValues && args.consumeMpValues.length > 0) {
    base = resolveSkillSeriesValue(args.consumeMpValues, args.level ?? 1, args.maxLevel, warnings, fallbackUsed)
  }
  if (base === undefined || !Number.isFinite(base)) {
    const b = PROVISIONAL_FALLBACKS['ext:combat.mpCost.defaultBase']
    const p = PROVISIONAL_FALLBACKS['ext:combat.mpCost.defaultPerLevel']
    base = b.value! + p.value! * Math.max(1, args.level ?? 1)
    warnings.push(describeFallback('ext:combat.mpCost.defaultBase', b, base))
    fallbackUsed.push('ext:combat.mpCost.defaultBase')
  }
  let mp = base
  if (typeof args.weaponMpMul === 'number' && Number.isFinite(args.weaponMpMul) && args.weaponMpMul > 0) mp *= args.weaponMpMul
  if (typeof args.commandAdvantageRaw === 'number' && Number.isFinite(args.commandAdvantageRaw)) {
    mp *= Math.max(0, 1 - args.commandAdvantageRaw * 0.001)
  }
  const uniq = (a: string[]): string[] => Array.from(new Set(a))
  return {
    mpCost: Math.max(0, Math.ceil(mp)),
    baseMp: base,
    provisional: fallbackUsed.length > 0,
    warnings: uniq(warnings),
    fallbackUsed: uniq(fallbackUsed),
  }
}
