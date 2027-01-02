// DNF 2011 CN A12 — 100% PVF-Driven Select Dungeon (`CSelectDungeon::Render` + `worldmappatterntable.tbl`),
// PVF Room Construction (`[pathgate object]`, `breakableobject`, `[monster]` coords, `MiniMap.img` + `Act1.img`),
// 60Hz 2.5D Gunner / Launcher Hold-to-Charge (`蓄力`) Heavy Weapons, Projectiles, Grab/Juggle & `.atk` Physics,
// Ground Chest/Coin Loot (`FieldImage.img`), Clear Score (`result2.img`), and 4-Card Reward Flip (`reward.img`).

import type {
  A12Client,
  CardSelectState,
  DungeonClearInfo,
  DungeonMonsterSpawn,
  DungeonRoomObject,
  GroundDropEntry,
} from './a12Client'
import {
  PROVISIONAL_FALLBACKS,
  computeDamage,
  resolveCooldown,
  resolveMpCost,
  resolveSkillMultiplierFromLevelInfo,
} from './data-pvf/combat.ts'
import {
  computeMonsterAttackDamage,
  computeMonsterMaxHp,
  decideMonsterAction,
  resolveMonsterProgression,
  clampMonsterMoveToWalkRect,
  resolveMonsterHitstunMs,
  selectMonsterAttackAction,
  resolveMonsterSpawnFacingLeft,
  type MonsterCaps,
} from './data-pvf/monsterAi.ts'
// t124（CE-07 第一阶段）：Action.ai 最小解析/受限求值（is the skill in cooltime() 子集）与多动作轮转
import {
  evaluateActionAi,
  parseActionAi,
  pickMonsterActionAiPath,
  type ActionAiProgram,
} from './data-pvf/aiParser.ts'
import type { VersionProfile } from './data-pvf/types.ts'
import { pickPlayerAudioTag, type PlayerAudioEvent } from './data-pvf/playerAudioTags.ts'
// t147（P0 音效第二批）：`.chr [weapon wav]` 武器挥砍/命中标签（纯函数；数据见模块头注释）
import { pickWeaponWav } from './data-pvf/weaponAudioTags.ts'
// t138（P0 技能表现第一批）：技能表现表（剑士 4 技能动作/特效/时长；枪手 3 技能时长）+ 普攻命中特效/预载
import {
  lookupSkillPresentation,
  NORMAL_ATTACK_HIT_FX,
  skillPresentationPreloadAnis,
  type SkillPresentationEntry,
} from './data-pvf/skillPresentation.ts'
import { resolveRelativePvfPath, type AniDef } from './pvfFormat'
import {
  aniAttackReachPx,
  damageBoxHurtDimsFromAni,
  hurtBoxAt,
  resolveMobHurtDims,
  resolvePlayerHurtDims,
} from './data-pvf/index.ts'
import {
  PLAYER_MELEE_VERTICAL_TOLERANCE_PX,
  advanceMonsterIntentTimers,
  aniActionDurationMs,
  meleeAttackYHalfDepth,
  resolveMeleeYTolerance,
  mobAttackBoxAt,
  monsterAttackAniTiming,
  monsterAttackBoxHalfDepth,
  monsterChaseStep,
  resolveBasicAttackTiming,
  resolveComboWindowMs,
  PLAYER_COMBO_REATTACK_THRESHOLD_MS,
  COMBO_RESET_GRACE_MS,
  resolveMotionAttackHit,
  resolvePlayerHurtFeedback,
  resolvePlayerSpeedScale,
  resolveSkillActionTiming,
  scaledStepMs,
} from './data/battleTiming'
import type { GameAudio } from './audio'
import { BlendMode, GL2SpriteRenderer } from './glRenderer'
import type { FrameInputSnapshot } from './input'
import {
  PvfCatalog,
  sampleAniFrame,
  formatAniImageTemplate,
  type IconRef,
  type LoadedTownMap,
  type MapBreakableDef,
  type PaperdollMotion,
  type PaperdollRig,
  type PvfDungeonDef,
  type PvfMonsterDef,
  type PvfPathGateDef,
  type PvfWorldMapDef,
} from './pvfCatalog'
import {
  PvfTooltipEngine,
  drawPvfItemIcon,
  rarityColor,
  type TooltipItemInstance,
} from './pvfTooltip'
import type { GpuSpriteFrame, ResourceManager } from './resourceManager'
import type { WebGLTextAtlas } from './textAtlas'
import { INPUT } from './types'
import type { PanelBagCell, PanelButtonRect } from './pvfPanels'
import {
  DEFAULT_PHYSICS_PROFILE,
  computeMoveVelocity,
  moveAttrScale,
  getMoveSpeedRate,
  reactionClass,
  computeHitReaction,
  bounceHorizontal,
  boxesOverlap,
  boxToWorld,
  integrateKnockbackVx,
  makeHurtBox,
  mobHurtHalfWidth,
  sampleFrameBoxes,
  stepMonsterHurtTick,
  basicAttackAtkPathFor,
  resolveBasicAttackHit,
  composeBasicAttackDamageTs,
  type BasicAttackHit,
  type MonsterHurtState,
  type PhysicsProfile,
  type Box3D,
  collectLineAProvisionalItems,
  isPlayerAttackFallbackFrame,
} from './data/physicsProfile'

const DIFF_LABELS = ['普通级', '冒险级', '勇士级', '王者级'] as const

const DUNGEON_UI_IMGS = {
  selDg: 'interface/selectdungeon.img',
  selDg2: 'interface/selectdungeon02.img',
  minimap: 'interface/minimap.img',
  result2: 'interface/newresult/result2.img',
  reward: 'interface/newresult/reward.img',
  rankLetter: 'interface/newresult/result2_rank_letter.img',
  clearReward: 'interface/clearreward.img',
  winCommon: 'interface/windowcommon.img',
  fieldImage: 'item/fieldimage.img',
  fieldWeapon: 'item/field_weapon.img',
} as const

// Verbatim Gunner / Launcher PVF .ani paths from Script.pvf
const GUNNER_COMBAT_ANIS = [
  // Normal Shot Muzzle Flashes, Bullets & Hit Effects
  'character/gunner/effect/animation/shooteffect/uphandcannon.ani',
  'character/gunner/effect/animation/shooteffect/downhandcannon.ani',
  'character/gunner/effect/animation/shooteffect/jumphandcannon.ani',
  'character/gunner/effect/animation/shooteffect/uppistol.ani',
  'character/gunner/effect/animation/shooteffect/upmusket.ani',
  'character/gunner/effect/animation/shooteffect/upbowgun.ani',
  'character/gunner/effect/animation/shooteffect/steyrshoot.ani',
  'character/gunner/effect/animation/shooteffect/treadhandcannon.ani',
  'passiveobject/character/gunner/animation/upbullethandcannon.ani',
  'passiveobject/character/gunner/animation/downbullethandcannon.ani',
  'passiveobject/character/gunner/animation/jumpbullethandcannon.ani',
  'passiveobject/character/gunner/animation/bulletpistol.ani',
  'passiveobject/character/gunner/animation/bulletmusket.ani',
  'passiveobject/character/gunner/animation/bulletbowgun.ani',
  'character/gunner/effect/animation/hiteffect/updefault.ani',
  'character/gunner/effect/animation/hiteffect/downdefault.ani',
  'character/gunner/effect/animation/hiteffect/gatlingup.ani',
  'character/gunner/effect/animation/hiteffect/steyrhit.ani',
  'character/gunner/effect/animation/dashattackdust1.ani',
  'character/gunner/effect/animation/dashattackdust2.ani',
  'character/gunner/effect/animation/hitonsubweapon.ani',
  // Laser Rifle & Charge Laser Rifle (#39 & #41)
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid1a.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid1b.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2a.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2b.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/chargingeffect.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/charge_part.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/fullcharge_change.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/fullcharge_charge.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/chargefulleffect.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/laserriflefullcharge1.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/laserriflefullcharge2.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontonce2a.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/frontonce2b.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/firechargeeffect.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/firechargespark.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/fireonceeffect.ani',
  'character/gunner/effect/animation/subweapon/laserrifleeffect/firering.ani',
  'passiveobject/character/gunner/animation/laserrifle/laserfire.ani',
  'passiveobject/character/gunner/animation/laserrifle/lasertile.ani',
  'passiveobject/character/gunner/animation/laserrifle/laserend.ani',
  'passiveobject/character/gunner/animation/laserrifle/chargedlaserfire3.ani',
  'passiveobject/character/gunner/animation/laserrifle/chargedlasertile3.ani',
  'passiveobject/character/gunner/animation/laserrifle/chargedlaserend3.ani',
  // Gatling Gun & BBQ (#12 & #14)
  'character/gunner/effect/animation/aerialkneekick.ani',
  'character/gunner/effect/animation/subweapon/gatling/frontrapid1a.ani',
  'character/gunner/effect/animation/subweapon/gatling/frontrapid1b.ani',
  'character/gunner/effect/animation/subweapon/gatling/frontrapid2a.ani',
  'character/gunner/effect/animation/subweapon/gatling/frontrapid2b.ani',
  'character/gunner/effect/animation/subweapon/gatling/uprapid1a.ani',
  'character/gunner/effect/animation/subweapon/gatling/uprapid1b.ani',
  'character/gunner/effect/animation/subweapon/gatling/uprapid2a.ani',
  'character/gunner/effect/animation/subweapon/gatling/uprapid2b.ani',
  'character/gunner/effect/animation/gatlinggunshootfront.ani',
  'character/gunner/effect/animation/gatlinggunshootup.ani',
  'character/gunner/effect/animation/gatlingshell.ani',
  'passiveobject/character/gunner/animation/subweaponbulletgatlingfront.ani',
  'passiveobject/character/gunner/animation/subweaponbulletgatlingup.ani',
  // M-3 Flamethrower & Flame Pillar (#13 & #36)
  'character/gunner/effect/animation/subweapon/flamethrower/frontrapid1a.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/frontrapid1b.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/frontrapid2a.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/frontrapid2b.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/weapon_glow.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/fire_start.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/fire_loop.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/fire_glow_loop.ani',
  'character/gunner/effect/animation/subweapon/flamethrower/fire_end.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/frontrapid1a.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/frontrapid1b.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/frontrapid2a.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/frontrapid2b.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/weapon_glow.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/fire_start.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/fire_loop.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/fire_glow_loop.ani',
  'character/gunner/effect/animation/subweapon/flamethrowerboost/fire_end.ani',
  // Steyr AMR (#40)
  'character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce1a.ani',
  'character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce1b.ani',
  'character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce2a.ani',
  'character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce2b.ani',
  'passiveobject/character/gunner/animation/subweaponbulletsteyr.ani',
  'passiveobject/character/gunner/animation/subweaponbulletsteyreffect.ani',
  'passiveobject/character/gunner/animation/subweaponbulletsteyrhit.ani',
  'passiveobject/common/animation/fireexplosion.ani',
  'passiveobject/common/animation/fireexplosionparticle1.ani',
  // Quantum Bomb (#45)
  'passiveobject/common/animation/gunnertargetwarningterriblenormal.ani',
  'passiveobject/common/animation/gunnertargetwarningterribledodge.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/missile.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/middle_exp.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/cloud_normal.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/cloud_dodge.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/floor_normal.ani',
  'passiveobject/character/gunner/animation/uraniumbomb/floor_dodge.ani',
  'character/gunner/effect/animation/empstorm/effect_emp_lightning_hit.ani',
  // X-1 Extruder (#71)
  'character/gunner/effect/animation/extruder/bodyready1.ani',
  'character/gunner/effect/animation/extruder/bodyready2.ani',
  'character/gunner/effect/animation/extruder/glowready.ani',
  'character/gunner/effect/animation/extruder/bodycharge.ani',
  'character/gunner/effect/animation/extruder/bodyfullcharge.ani',
  'character/gunner/effect/animation/extruder/glowcharge.ani',
  'character/gunner/effect/animation/extruder/glowfullcharge.ani',
  'character/gunner/effect/animation/extruder/bodyshoot1.ani',
  'character/gunner/effect/animation/extruder/bodyshoot2.ani',
  'character/gunner/effect/animation/extruder/glowshoot1.ani',
  'passiveobject/character/gunner/animation/extruder/ball1.ani',
  'passiveobject/character/gunner/animation/extruder/ball3.ani',
  'passiveobject/character/gunner/animation/extruder/ball5.ani',
  'passiveobject/character/gunner/animation/extruder/charge3.ani',
  'passiveobject/character/gunner/animation/extruder/charge5.ani',
  'passiveobject/character/gunner/animation/extruder/exp1.ani',
  'passiveobject/character/gunner/animation/extruder/exp2.ani',
  'passiveobject/character/gunner/animation/extruder/exp3.ani',
  // FM-92 Stinger (#75) & Cannonball (#73)
  'character/gunner/effect/animation/subweapon/stinger/uponce1a.ani',
  'character/gunner/effect/animation/subweapon/stinger/uponce1b.ani',
  'character/gunner/effect/animation/subweapon/stinger/uponce2a.ani',
  'character/gunner/effect/animation/subweapon/stinger/uponce2b.ani',
  'character/gunner/effect/animation/subweapon/stinger/shoot1.ani',
  'character/gunner/effect/animation/subweapon/stinger/shoot2normal.ani',
  'passiveobject/character/gunner/animation/stinger/mainnormal.ani',
  'passiveobject/character/gunner/animation/stinger/maindodge.ani',
  'passiveobject/character/gunner/animation/stinger/maindisjointeffect.ani',
  'passiveobject/character/gunner/animation/stinger/subnormal.ani',
  'passiveobject/character/gunner/animation/stinger/subdodge.ani',
  'passiveobject/character/gunner/animation/stinger/expnormal.ani',
  'passiveobject/character/gunner/animation/stinger/expdodge.ani',
  'passiveobject/character/gunner/animation/stinger/expfloornormal.ani',
  'character/gunner/effect/animation/cannonball/charge1.ani',
  'character/gunner/effect/animation/cannonball/charge2.ani',
  'character/gunner/effect/animation/cannonball/shoot1.ani',
  'character/gunner/effect/animation/cannonball/shoot2.ani',
  'passiveobject/character/gunner/animation/cannonball/normal.ani',
  'passiveobject/character/gunner/animation/cannonball/fullcharge.ani',
  // Miracle Vision (#62) & Satellite Beam (#54)
  'character/gunner/effect/animation/subweaponstuckdown.ani',
  'character/gunner/effect/animation/subweaponstuckdown/eye_effect.ani',
  'character/gunner/effect/animation/subweaponstuckdown/hand_effect.ani',
  'character/gunner/effect/animation/satelaser/cast1.ani',
  'character/gunner/effect/animation/satelaser/cast2.ani',
  'passiveobject/character/gunner/animation/satelaserwarningfloor.ani',
  'passiveobject/character/gunner/animation/satelasermove.ani',
  'passiveobject/character/gunner/animation/satelasertile.ani',
  'passiveobject/character/gunner/animation/satelaserfloor.ani',
  'passiveobject/character/gunner/animation/satelasercrashfloor.ani',
  'passiveobject/character/gunner/animation/satelaserburndodge.ani',
  // Common Gunner Kicks, Punisher & Grenades (#3, #4, #6, #7, #47, #56..#58)
  'character/gunner/effect/animation/fastknee.ani',
  'character/gunner/effect/animation/liftshotup.ani',
  'character/gunner/effect/animation/bullet/liftshot.ani',
  'character/gunner/effect/animation/turningshoot.ani',
  'character/gunner/effect/animation/trytread.ani',
  'character/gunner/effect/animation/tread.ani',
  'character/gunner/effect/animation/windmilldodge.ani',
  'character/gunner/effect/animation/windmilldust1.ani',
  'passiveobject/character/gunner/animation/grenadenone.ani',
  'passiveobject/character/gunner/animation/grenadelight.ani',
  'passiveobject/character/gunner/animation/grenadewater.ani',
  'passiveobject/character/gunner/animation/grenadenonebombairnormal.ani',
  'passiveobject/character/gunner/animation/grenadenonebombairdodge.ani',
  'passiveobject/character/gunner/animation/grenadelightbombairnormal.ani',
  'passiveobject/character/gunner/animation/grenadelightbombairdodge.ani',
  'passiveobject/character/gunner/animation/grenadeicebombairnormal.ani',
  'passiveobject/character/gunner/animation/grenadeicebombairdodge.ani',
]

/** 协议 role：0 普通 / 1 精英 / 2 超级精英 / 3 Boss（t3 §6.4）；内部 4 表示已判定的 Boss（保持渲染/速度判定兼容）。 */
function isBossRole(role: number): boolean {
  return role === 3 || role === 4
}

/**
 * t66（A-11）：玩家受击动作映射（按怪物攻击 `.atk [damage reaction]`）。
 * 现状：玩家被怪命中时动作固定 `damage1`（t49 provisional，未按反应区分）。t66 按 reaction 映射：
 *  - `down` → `down`（倒地动作，`.chr` motion 已有 down；倒地时长/起身未单独建模，硬直结束回 stay）；
 *  - `damage` / `damage except human` / 缺失 → `damage1`；
 *  - 重击 `damage2`：**未实证**（无 `.atk`/`.chr` 证据）→ 默认不映射，仅当 profile 覆盖映射表时采用。
 * profile 可配置：`profile.lineA.hurtMotionByReaction`（可选；未提供 → 使用本默认表并告警一次，provisional）。
 */


export const PLAYER_HURT_MOTION_DEFAULT = { damage: 'damage1', down: 'down', 'damage except human': 'damage1', none: 'damage1' } as const

/**
 * t66（B-05）：状态异常（electro/freeze/stun）时长与附加伤害、以及潜能爆发（miracleVision）倍率/维持的**显式回退表**。
 * 这些值原为 dungeonEngine 内硬编码（无 PVF/PC 出处；t57 B-05 审计）——现外置为带 source/note 的回退常量：
 *  - 消费点逐项走 warnOnce（告警含键名/值/来源/provisional）；
 *  - 可被 `(versionProfile as any).statusEffects` 覆盖（profile 级配置；测试与后续版本档案可改值 → 行为随之变化）。
 * 仍未实证：`.atk [active status]`/`.skl` 接线未做（后续批次）；本表仅为显式回退 + 告警 + 可配置。
 */
export const T66_STATUS_FALLBACKS: Record<string, { value: number; source: string; note: string }> = {
  'ext:status.electro.durationMs': { value: 8000, source: 'dungeonEngine（旧硬编码 8000）', note: '电击异常时长（provisional；无 PVF/PC 出处，t57 B-05）' },
  'ext:status.electro.bonusPct': { value: 0.24, source: 'dungeonEngine（旧硬编码 24%）', note: '电击附加伤害占本次伤害比（provisional）' },
  'ext:status.electro.bonusMin': { value: 12, source: 'dungeonEngine（旧硬编码 12）', note: '电击附加伤害下限（provisional）' },
  'ext:status.freeze.durationMs': { value: 3500, source: 'dungeonEngine（旧硬编码 3500）', note: '冰冻异常时长（provisional）' },
  'ext:status.stun.durationMs': { value: 2400, source: 'dungeonEngine（旧硬编码 2400）', note: '眩晕异常时长（provisional）' },
  'ext:buff.miracleVision.mul': { value: 1.26, source: 'dungeonEngine（旧硬编码 1.26）', note: '潜能爆发期间技能伤害倍率（provisional）' },
  'ext:buff.miracleVision.durationMs': { value: 35000, source: 'dungeonEngine（旧硬编码 35000）', note: '潜能爆发维持时长（provisional）' },
}

/** t66（B-05）：profile 可选覆盖（`(versionProfile as any).statusEffects`）；键缺失 → 回退表显式值 + 告警。 */
export interface T66StatusEffects {
  electroDurationMs?: number
  electroBonusPct?: number
  electroBonusMin?: number
  freezeDurationMs?: number
  stunDurationMs?: number
  miracleVisionMul?: number
  miracleVisionDurationMs?: number
}

export function resolveT66StatusEffects(profile: unknown): { values: Required<T66StatusEffects>; warnings: string[] } {
  const se = ((profile as { statusEffects?: T66StatusEffects } | null)?.statusEffects ?? null) as T66StatusEffects | null
  const warnings: string[] = []
  const pick = (key: keyof T66StatusEffects, fbKey: string): number => {
    const raw = se ? se[key] : undefined
    const fb = T66_STATUS_FALLBACKS[fbKey]
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      warnings.push(`[t66] 状态/维持配置 ${key} = ${raw}（profile.statusEffects 覆盖；默认回退 ${fb.value}，${fb.note}）`)
      return raw
    }
    warnings.push(`[t66] 状态/维持配置 ${fbKey} 未在 profile.statusEffects 覆盖 → 使用显式回退 ${fb.value}（${fb.source}；${fb.note}）`)
    return fb.value
  }
  const values = {
    electroDurationMs: pick('electroDurationMs', 'ext:status.electro.durationMs'),
    electroBonusPct: pick('electroBonusPct', 'ext:status.electro.bonusPct'),
    electroBonusMin: pick('electroBonusMin', 'ext:status.electro.bonusMin'),
    freezeDurationMs: pick('freezeDurationMs', 'ext:status.freeze.durationMs'),
    stunDurationMs: pick('stunDurationMs', 'ext:status.stun.durationMs'),
    miracleVisionMul: pick('miracleVisionMul', 'ext:buff.miracleVision.mul'),
    miracleVisionDurationMs: pick('miracleVisionDurationMs', 'ext:buff.miracleVision.durationMs'),
  }
  return { values, warnings: Array.from(new Set(warnings)) }
}

export function resolvePlayerHurtMotion(
  reaction: string | null | undefined,
  overrides?: Partial<Record<'damage' | 'down' | 'damage except human' | 'none', string>> | null,
): { motion: string; reactionKind: 'damage' | 'down' | 'damage except human' | 'none'; warnings: string[] } {
  const warnings: string[] = []
  const raw = (reaction ?? '').trim().toLowerCase()
  const kind: 'damage' | 'down' | 'damage except human' | 'none' =
    raw === 'down' ? 'down' : raw === 'damage except human' ? 'damage except human' : raw === 'none' ? 'none' : 'damage'
  const over = overrides ?? null
  const motion = (over && typeof over[kind] === 'string' && over[kind].trim().length > 0 ? over[kind] : PLAYER_HURT_MOTION_DEFAULT[kind]) as string
  if (reaction === undefined || reaction === null || raw === '') {
    warnings.push('[t66/B-10?A-11] 怪物攻击 .atk [damage reaction] 缺失/未就绪 → 玩家受击动作回退 damage1（provisional）')
  }
  if (kind === 'down') {
    warnings.push('[t66/A-11] 怪物攻击 reaction=down → 玩家受击动作映射 down（provisional：.chr motion down 语义未逐帧实证；倒地时长/起身未建模，硬直结束回 stay）')
  } else {
    warnings.push('[t66/A-11] 怪物攻击 reaction 映射玩家受击动作（provisional；damage2 重击未实证、默认不采用，仅 profile.lineA.hurtMotionByReaction 可覆盖）')
  }
  return { motion, reactionKind: kind, warnings: Array.from(new Set(warnings)) }
}

/**
 * t80（SA2-05）：怪物受击硬直策略 / `.mob [hit recovery]` 数据异常阈值（引擎内显式回退表；不新增 combat.ts PROVISIONAL_FALLBACKS 键）。
 * 证据：t1 §5.2 sub_5062F0 伪代码 —— reaction 1/2（damage/down）delay=trunc(hitStopRaw×0.01×333)，hitRecovery 插值只在 else 分支；
 * 当前 hitStopRaw=60 为工具默认（provisional）→ 199ms；t3 U6：怪物是否沿用玩家公式未实证。
 *  - 默认 'pc-evidence'：damage/down 不消费 hitRecovery → 显式告警 "hitRecovery not consumed for damage/down" + 登记本表（不得静默）；
 *  - 显式 opt-in 'web-formula'：profile.lineA.hitRecoveryPolicy='web-formula' → 旧 web 自造 clamp(520−0.22×rec,220,560)（provisional，走 resolveMonsterHitstunMs）；
 *  - hitRecovery 数据异常（> 20000；真实扫描 max 9,600,000 nugol）→ clamp 到 20000 + 告警。
 */
export const T80_HIT_RECOVERY_FALLBACKS = {
  outlierMaxMs: 20000,
  defaultPolicy: 'pc-evidence' as 'pc-evidence' | 'web-formula',
  source: 'docs/reverse/motion-physics.md §5.2（sub_5062F0 伪代码）；t3 U6（怪物沿用玩家公式未证实）',
} as const

export interface T80HitRecoverySanitizeResult {
  hitRecovery: number
  clamped: boolean
  warnings: string[]
}

/** t80/SA2-05：`.mob [hit recovery]` 数据合法性（缺失 → profile 兜底；> outlierMaxMs → clamp + 告警；<0 → 0 + 告警）。 */
export function sanitizeT80MonsterHitRecovery(
  raw: number | undefined | null,
  fallbackMs: number,
  outlierMaxMs: number = T80_HIT_RECOVERY_FALLBACKS.outlierMaxMs,
): T80HitRecoverySanitizeResult {
  const warnings: string[] = []
  const max = typeof outlierMaxMs === 'number' && Number.isFinite(outlierMaxMs) && outlierMaxMs > 0 ? outlierMaxMs : T80_HIT_RECOVERY_FALLBACKS.outlierMaxMs
  let rec = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallbackMs
  let clamped = false
  if (rec > max) {
    warnings.push(
      `[t80/SA2-05] .mob [hit recovery]=${rec} 超过数据 sanity 上限 ${max}（异常：真实扫描 max 9,600,000，nugol）→ clamp 到 ${max} 参与计算（provisional）`,
    )
    rec = max
    clamped = true
  } else if (rec < 0) {
    warnings.push(`[t80/SA2-05] .mob [hit recovery]=${rec} < 0（异常）→ clamp 到 0`)
    rec = 0
    clamped = true
  }
  return { hitRecovery: rec, clamped, warnings }
}

export interface T80MonsterHitstunInput {
  /** PhysicsProfile（读 lineA.hitRecoveryPolicy 可选覆盖） */
  profile: unknown
  versionProfile: VersionProfile | null
  reactionClass: number
  baseDelayMs: number
  hitRecovery: number
}

export interface T80MonsterHitstunResult {
  delayMs: number
  policy: 'pc-evidence' | 'web-formula'
  warnings: string[]
  fallbackUsed: string[]
}

/**
 * t80/SA2-05：damage/down 硬直策略。
 * 默认 pc-evidence：沿用 computeHitReaction 的 delay（sub_5062F0 class 1/2 不看 hitRecovery）并显式告警；
 * 显式 opt-in（profile.lineA.hitRecoveryPolicy='web-formula'）：用旧 web 公式 resolveMonsterHitstunMs 覆盖 delay（provisional）。
 */
export function resolveT80MonsterHitstun(input: T80MonsterHitstunInput): T80MonsterHitstunResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const policyRaw = (input.profile as { lineA?: { hitRecoveryPolicy?: unknown } } | null)?.lineA?.hitRecoveryPolicy
  const policy: 'pc-evidence' | 'web-formula' = policyRaw === 'web-formula' ? 'web-formula' : 'pc-evidence'
  let delayMs = input.baseDelayMs
  if (input.reactionClass === 1 || input.reactionClass === 2) {
    if (policy === 'web-formula') {
      const w: string[] = []
      const f: string[] = []
      const webMs = resolveMonsterHitstunMs(input.versionProfile, input.hitRecovery, w, f)
      warnings.push(
        `[t80/SA2-05] profile.lineA.hitRecoveryPolicy='web-formula'（显式 opt-in）→ damage/down 硬直改用旧 web 自造公式 clamp(520−0.22×rec,220,560)=${webMs}ms（hitRecovery=${input.hitRecovery}；provisional、PC 未实证；登记 ${Array.from(new Set(f)).join(',')}）`,
      )
      warnings.push(...w)
      fallbackUsed.push(...f)
      delayMs = webMs
    } else {
      warnings.push(
        `[t80/SA2-05] hitRecovery not consumed for damage/down（reaction class ${input.reactionClass}）：delay=${input.baseDelayMs}ms=trunc(hitStopRaw×0.01×333)（sub_5062F0 class 1/2 直接取 hitStopRaw；hitRecovery 插值只在 else 分支，motion-physics.md §5.2）；t3 U6 怪物沿用玩家公式未证实 → 显式回退（登记 T80_HIT_RECOVERY_FALLBACKS.defaultPolicy='pc-evidence'；hitRecovery=${input.hitRecovery} 不改变该硬直）`,
      )
    }
  }
  return { delayMs, policy, warnings, fallbackUsed }
}

/**
 * t83（round-7 F1/F5 更正）：`.atk [push aside]` / 技能 knockbackX 的受击初速策略。
 * 已实证（t1 §5.2 sub_5062F0）：reaction 1/2（damage/down）初速为**覆盖写** 800/400，`[push aside]` 不直接进该函数（消费点未定位 §11#9）；
 * 旧 Go 的 info.PushAside×3.6（30→108，motion-physics §10 仅记录旧近似）**未实证**，且当前 Go 内核（core/sim/sim.go）用 hit.Speed 800/400。
 * 因此 t83 起：**默认（未设/`'reaction'`）不消费 knockbackX**，保持 reaction 初速 800/400 + hitRecovery 不参与 + 199ms（不得用告警/登记把未实证公式替换已验证行为）；
 * 仅当 profile 显式 `lineA.pushAsidePolicy='legacy-go-times-3.6'`（opt-in；亦接受同义别名 'web-go-times-3.6'）时才用 `|knockbackX|×3.6`，
 * 并告警 + `fallbackUsed` 登记（ext:t80.pushAside.legacyGoTimes3_6）。负值（真实 48 个，min −850）语义未评估 → 一律回退 reaction 原速并告警登记待校准（F5）。
 */
export const T80_PUSH_ASIDE_FALLBACKS = {
  /** opt-in 旧 Go 近似换算：|pushAside|×3.6（provisional、未实证；默认不采用） */
  speedPerUnit: 3.6,
  /** 默认策略：不消费 knockbackX，保持 reaction 初速（800/400） */
  defaultPolicy: 'reaction' as const,
  /** 显式 opt-in 策略名（与 physicsProfile.lineA.pushAsidePolicy 字段取值统一） */
  optInPolicy: 'legacy-go-times-3.6' as const,
  source: '旧 Go info.PushAside×3.6（docs/reverse/motion-physics.md §10 对比表）；t1 §5.2/§11#9 消费点未实证 → 仅 opt-in',
  note: "默认 reaction 不消费 knockbackX（保持 800/400）；仅 profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 显式 opt-in 才用 |knockbackX|×3.6（provisional）+ 告警 + fallbackUsed 登记",
} as const

export interface T80KnockbackSpeedResult {
  speed: number
  pushApplied: boolean
  policy: 'reaction' | 'legacy-go-times-3.6'
  warnings: string[]
  fallbackUsed: string[]
}

/**
 * t83（round-7 F1/F5）：受击初速策略。默认 'reaction' → 始终返回 reaction 初速（damage 800 / down 400 等，由 computeHitReaction 给出），
 * knockbackX>0 仅诊断告警「未消费」；仅显式 opt-in 'legacy-go-times-3.6' 且 knockbackX>0 → |knockbackX|×3.6 + 告警 + 登记。
 * 负值（语义未评估）一律回退 reaction 原速并登记待校准；0/缺失 → 「0/缺失」回退 reaction 原速。
 */
export function resolveT80MonsterKnockbackSpeed(input: {
  reactionSpeed: number
  decayEnabled: boolean
  knockbackX: number | undefined | null
  profile?: unknown
}): T80KnockbackSpeedResult {
  const warnings: string[] = []
  const fallbackUsed: string[] = []
  const scale = T80_PUSH_ASIDE_FALLBACKS.speedPerUnit
  const raw = input.knockbackX
  const hasRaw = typeof raw === 'number' && Number.isFinite(raw)
  const kb = hasRaw ? (raw as number) : 0
  const policyRaw = (input.profile as { lineA?: { pushAsidePolicy?: unknown } } | null)?.lineA?.pushAsidePolicy
  const optIn = policyRaw === 'legacy-go-times-3.6' || policyRaw === 'web-go-times-3.6'
  const policy: 'reaction' | 'legacy-go-times-3.6' = optIn ? 'legacy-go-times-3.6' : 'reaction'
  if (!input.decayEnabled) {
    if (hasRaw && kb !== 0) warnings.push(`[t80/SA2-06] 位移开关关闭（decaySwitch=0）→ 受击初速 0（knockbackX=${kb} 不应用；policy=${policy}）`)
    return { speed: input.reactionSpeed, pushApplied: false, policy, warnings, fallbackUsed }
  }
  if (!optIn) {
    // 默认 reaction：已实证的 reaction 初速 800/400（sub_5062F0 class 1/2）不被未实证的 pushAside 公式覆盖。
    if (!hasRaw || kb === 0) {
      warnings.push(
        `[t80/SA2-06] knockbackX=0/缺失（非有限亦按缺失）→ 不改变初速，回退 reaction 原速 ${input.reactionSpeed} px/s（policy=reaction 默认）`,
      )
    } else if (kb < 0) {
      warnings.push(
        `[t80/SA2-06] knockbackX=${kb} 为负值（语义未评估）→ 不改变初速，回退 reaction 原速 ${input.reactionSpeed} px/s，登记待校准（F5；policy=reaction 默认；登记 ext:t80.pushAside.negativeUnresolved）`,
      )
      fallbackUsed.push('ext:t80.pushAside.negativeUnresolved')
    } else {
      warnings.push(
        `[t80/SA2-06] knockbackX=${kb} 未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 才用 legacy-go ×${scale}）；保持已实证的 reaction 原速 ${input.reactionSpeed} px/s（sub_5062F0 class 1/2；登记 ext:t80.pushAside.reactionDefault）`,
      )
      fallbackUsed.push('ext:t80.pushAside.reactionDefault')
    }
    return { speed: input.reactionSpeed, pushApplied: false, policy, warnings, fallbackUsed }
  }
  // 显式 opt-in 'legacy-go-times-3.6'：旧 Go 近似 ×3.6（provisional、未实证）
  if (kb > 0) {
    const speed = kb * scale
    warnings.push(
      `[t80/SA2-06] 受击初速 = |knockbackX| × ${scale} = ${speed} px/s（knockbackX=${kb}；policy=legacy-go-times-3.6 显式 opt-in；旧 Go 近似 provisional、PC 消费点未定位 t1 §5.2/§11#9；登记 T80_PUSH_ASIDE_FALLBACKS.speedPerUnit=${scale} + fallbackUsed ext:t80.pushAside.legacyGoTimes3_6）`,
    )
    fallbackUsed.push('ext:t80.pushAside.legacyGoTimes3_6')
    return { speed, pushApplied: true, policy, warnings, fallbackUsed }
  }
  if (kb < 0) {
    warnings.push(
      `[t80/SA2-06] knockbackX=${kb} 为负值（语义未评估）→ 不改变初速，回退 reaction 原速 ${input.reactionSpeed} px/s，登记待校准（F5；policy=${policy}；登记 ext:t80.pushAside.negativeUnresolved）`,
    )
    fallbackUsed.push('ext:t80.pushAside.negativeUnresolved')
  } else {
    warnings.push(
      `[t80/SA2-06] knockbackX=0/缺失（非有限亦按缺失）→ 不改变初速，回退 reaction 原速 ${input.reactionSpeed} px/s（policy=${policy}）`,
    )
  }
  return { speed: input.reactionSpeed, pushApplied: false, policy, warnings, fallbackUsed }
}

/** 已访问房间的本地快照（ROOM-02 重访保留已死怪/已破坏物/掉落；键为 `${x},${y}`）。 */
interface DungeonRoomSnapshot {
  map: LoadedTownMap | null
  mapId: number
  monsters: LiveMonster[]
  breakables: LiveBreakable[]
  drops: LiveGroundDrop[]
  cleared: boolean
  targetMonster: LiveMonster | null
}

interface LiveMonster {
  objId: number
  monsterId: number
  level: number
  role: number // 0 normal, 1..3 champion, 4/5 boss
  def: PvfMonsterDef | null
  x: number
  y: number
  z: number
  /** 垂直速度 px/s（线 A：与 gravity 统一单位；旧 px/tick 已换算）。 */
  vz: number
  /** 水平击退速度 px/s（线 A：由 computeHitReaction 设置，不再瞬时跳位）。 */
  vx: number
  /** 水平击退线性减速度 px/s²（-1000*vx/delay，随方向取反）。 */
  knockbackAccel: number
  /** 起身无敌剩余 ms（engine.hit.standUpInvincibleMs）。 */
  invulnMs: number
  facingLeft: boolean
  hp: number
  hpMax: number
  /**
   * 线 A（R1-A3）：与 Go stepGoblin 统一——受击/浮空期间状态名 = `hit`（Go StateHit，"hit"/anim damage1），
   * 落地才切 `down`。旧 TS 的 `damage`/`damage2` 状态名作废（渲染动画键仍映射到 .mob 的 damage 动画）。
   */
  state: 'stay' | 'move' | 'attack' | 'hit' | 'down' | 'dead'
  stateMs: number
  hitstunMs: number
  /** t102：本次攻击的 `[cooltime]`/`[attack info]` 索引（`.act [SET ACTION][ATTACK] n`，缺该行为时用攻击动作序号 0；语义 [待证]） */
  attackIndex: number
  /** t124：本次攻击选中的 `[attack action]` 序号（多动作轮转；缺省 0 = 现状固定 [0]） */
  attackActionIndex: number
  /** t124：多动作轮转的每技能剩余冷却 ms（按 [cooltime] 索引；空数组 = 未启用，保持 t102 单一 aiCooldownMs） */
  skillCooldownsMs: number[]
  /** t124：Action.ai 完整 PVF 路径（`[ai pattern]` 各难度一致时；否则 ''） */
  actionAiPath: string
  /** t124：Action.ai 最小解析结果（懒加载；null = 未加载/无/解析失败） */
  actionAiProgram: ActionAiProgram | null
  /** t124：Action.ai 懒加载已触发标记 */
  actionAiTried: boolean
  /** t124：上一次实际发起的 `[attack action]` 序号（多动作轮转的起点；-1 = 从未攻击） */
  lastAttackActionIndex: number
  /** 受击硬直剩余 tick（Go Actor.Hitstun；入围值 = ceil(delayMs/tickMs)，与 Go 同式）。 */
  hurtTicks: number
  /** 倒地剩余 tick（Go Actor.DownTicks；落地时 = profile lineA.downTicks）。 */
  downTicksLeft: number
  aiCooldownMs: number
  attackDidHit: boolean
  deadSent: boolean
  fadeMs: number
  // Authentic PVF Status Abnormalities & Grab Lock
  stunMs: number
  freezeMs: number
  electroMs: number
  electroBonusDmg: number
  grabbedByPlayer: boolean
  /**
   * `.map [monster]` 的 [fixed] 标记（解析字段保留）。**t55 纠正**：语义未实证（t3 §10 U7），且约 99.4% 数据行带 `[fixed]`
   * （常与 `[normal]` 共存）→ **不得**据此禁止移动/追击；t55 起引擎不再因 fixed 丢弃 chase dx/dy，仅作为诊断字段保留。
   */
  fixed: boolean
  /** t49：`.mob [attack info]` 首个 .atk 的完整 PVF 路径（相对 .mob 解析；空=无）；供 decideMonsterAction reach.atkHitInfoValues。 */
  attackAtkPath: string
  /**
   * t55（B）：think term / destination change term 移动意图节拍状态。
   * aiThinkMs = 距下次重评「追/停」意图的剩余 ms；aiDestMs = 距下次重选目的地的剩余 ms；
   * aiChasing = 上次 think 决定的意图（true=追逐到 aiDestX/aiDestY）；aiDestX/aiDestY = 最近一次 destination 到期时的玩家位置快照。
   * 数据源：.mob [think term] / [destination change term]（t48 MonsterProgression）；语义为 provisional 简化（PC .ai 未接）。
   */
  aiThinkMs: number
  aiDestMs: number
  aiChasing: boolean
  aiDestX: number
  aiDestY: number
}

interface LiveBreakable extends MapBreakableDef {
  state: 'intact' | 'shaking' | 'destroyed'
  stateMs: number
  /** ROOM-02：0:29 首访对象条目的 binding（`[special passive object]` 带 item actions 的序号）。 */
  specialBinding?: number
  /** ROOM-02：预生成掉落（对象条目绑定；破坏时在本地生成掉落）。 */
  dropItemId?: number
  dropCount?: number
  dropDurability?: number
  dropObjId?: number
  /** 是否已发送 1:42 isObject=true（防重复）。 */
  dieSent?: boolean
}

interface LiveGroundDrop {
  objId: number
  itemId: number // 0 = gold
  count: number
  x: number
  y: number
  z: number
  vz: number
  pickedSent: boolean
}

interface LiveAniVfx {
  anis: string[]
  x: number
  y: number
  z: number
  flipX: boolean
  elapsedMs: number
  maxLifeMs: number
  followPlayer?: boolean
  offX?: number
  offY?: number
  /** t137：.ani 帧 sound（tag 0x10 → AniFrameDef.sound）逐帧触发去重：每个 ani 上次已处理的帧键（`ani#frameIdx:sound`）。 */
  soundKeys?: Record<string, string>
}

interface LiveLaserBeam {
  x: number
  y: number
  z: number
  dir: 1 | -1
  length: number
  charged: boolean
  elapsedMs: number
  maxLifeMs: number
}

interface LiveProjectile {
  kind:
    | 'bullet'
    | 'gatling'
    | 'steyr'
    | 'steyr_stuck'
    | 'cannon'
    | 'extruder_ball'
    | 'grenade'
    | 'quantum_reticle'
    | 'quantum_warhead'
    | 'stinger_main'
    | 'stinger_sub'
    | 'satellite_beam'
  anis: string[]
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  dir: 1 | -1
  elapsedMs: number
  maxLifeMs: number
  damage: number
  knockbackX: number
  /** 旧技能表 px/tick 浮空初速（技能表现参数，数据化归线 B/t20）；普攻子弹不用它。 */
  launchVz: number
  /** 普攻子弹：`.atk` [lift up] px/s（damageSingleMonster 内 ×liftUpVz.scale 一次）；有值时优先于 launchVz。 */
  launchPxPerSec?: number
  /** 普攻子弹参数来源（atk/fallback），诊断用。 */
  atkSource?: 'atk' | 'fallback'
  /** t137：所用 `.atk` 的 [hit wav]（子弹命中怪物时播；空=无）。 */
  hitWav?: string
  reaction: 'damage' | 'down' | 'none'
  pierceLeft: number
  hitMobIds: Set<number>
  stuckMob?: LiveMonster | null
  holdKey?: string
  splitDone?: boolean
  tickAccumMs?: number
  statusKind?: 'electro' | 'freeze' | 'stun'
}

interface ActiveSkillAction {
  kind:
    | 'normal_shot'
    | 'dash_attack'
    | 'laser'
    | 'flamethrower'
    | 'gatling'
    | 'bbq'
    | 'punisher'
    | 'steyr'
    | 'quantum'
    | 'extruder'
    | 'stinger'
    | 'cannon'
    | 'melee'
    | 'grenade'
    | 'buff'
  skillId: number
  level: number
  holdKey: string
  phase: 'draw' | 'charge' | 'loop' | 'fire' | 'end'
  phaseMs: number
  chargeMs: number
  fullChargeMs: number
  maxHoldMs: number
  canCharge: boolean
  allowWalk: boolean
  aimUp: boolean
  isBoostFlame: boolean
  baseDamage: number
  tickAccumMs: number
  shotsFired: number
  grabTarget: LiveMonster | null
  underAnis: string[]
  overAnis: string[]
  /** t49：动作时钟缩放系数（首 tick 懒初始化：读条技能用 castScale，其余用 attackSpeed scale）；undefined=未初始化。 */
  actionScale?: number
  /** t49：剩余读条 ms（墙钟，.skl [casting time] 已按 cast speed 缩放）；>0 时暂停 phase 推进。 */
  castRemainMs?: number
  /** t49：.skl 未就绪时的等待 tick 计数（最多 2 tick，避免首击漏读条）。 */
  timingWaitTicks?: number
  /** 线 A：近战普攻的帧级判定状态（`.ani` 帧 0x0F 框；每目标每次攻击只命中一次）。 */
  melee?: MeleeHitState
  /**
   * t138：技能表现段（仅表驱动的专属职业技能；见 `data-pvf/skillPresentation.ts`）。
   * 各段按真实 `.ani` 帧累计时长（非哨兵）依次播放 `motions[i]`，并在段首播放 `fx[i]`；
   * 空/缺省 = 旧行为（不改变判定/伤害，仅表现）。
   */
  presentation?: SkillPresentationRuntime
}

/** t138：技能表现段运行态（由 `skillPresentation.ts` 表条目在施放时快照）。 */
interface SkillPresentationRuntime {
  motions: string[]
  /** 各段时长 ms（真实 `.ani` 帧累计；未缓存时取表内 fallbackMs）。 */
  durationsMs: number[]
  /** 各段特效 `.ani`（与 motions 同序；null=无）。 */
  segFx: (string | null)[]
  /** 段首触发的特效：本批在段首向 `aniVfxs` 推入（跟随玩家，时钟独立）。 */
  startedSeg: number
  /** 命中特效候选（暂仅在报告中列出；普攻命中另有固定表）。 */
  hitAni?: string
}

/** t49：帧级近战判定状态（地面普攻/冲刺/跳跃共用；jumpattack 不经 activeAction，由 engine.jumpAttack 持有）。 */
interface MeleeHitState {
  damage: number
  /** 受击反应类别（.atk [damage reaction] → reactionClass；none/damage/down/damage except human 已归到 0..3）。 */
  reaction: 'damage' | 'down' | 'none' | 'damage except human'
  /** 浮空初速 px/s：原始 .atk [lift up]（px/s）；liftUpVz.scale 在 damageSingleMonster 内乘一次（与 Go 同式）。 */
  liftUpPxPerSec: number
  /** 外部状态快照（用于面板/日志与测试断言）。 */
  damageBonus: number
  pushAside: number
  /** 数据来源：atk = PVF .atk；fallback = profile lineA.attackFallbacks（.atk 未就绪，已告警）。 */
  source: 'atk' | 'fallback'
  hitMobs: Set<number>
  fellBack: boolean
  /** t49：`.ani` 未就绪但动作走帧级判定时的临时局部框（旧一次性矩形近似，provisional）。 */
  fallbackBox?: Box3D
  /** t55（D）：近战技能帧级命中可携带异常状态（如枪手瞬踢 stun）。 */
  statusKind?: 'electro' | 'freeze' | 'stun'
  /** t137：所用 `.atk` 的 [hit wav]（命中成功时播；空=该 .atk 未写命中音）。 */
  hitWav?: string
}

/** t121（t109 HINT-GAIN-01/02）：飘字语义 kind（gold/item 与伤害/治疗/暴击解耦；颜色沿用既有飘字但由 kind 独立决定）。 */
export type FloatingDmgKind = 'gold' | 'item' | 'damage' | 'heal' | 'crit'

interface FloatingDmgText {
  x: number
  y: number
  text: string
  crit: boolean
  isHeal?: boolean
  isElectro?: boolean
  /** t121：语义 kind（gold=拾取金币、item=获得物品；heal/crit/damage 可选；缺省回退 crit/isHeal/isElectro 旧规则）。 */
  kind?: FloatingDmgKind
  /** t139（CF-21）：玩家受击红字（红字样式有 PC 实测依据；文本仍 `-N`，来源逻辑不变）。 */
  isHurt?: boolean
  lifeMs: number
}

/**
 * t121（t109 HINT-GAIN-02）：飘字样式（大小/颜色）。kind 给出时由 kind 独立决定（gold/item 不再借用 crit/isHeal 通道）；
 * kind 缺省时与 t98/t116 之前完全一致（isElectro → isHeal → crit → 普通伤害），保证其它伤害/治疗渲染不变。
 *  - gold：沿用旧 crit 通道色（1.0,0.84,0.18）与 15px；item：沿用旧 isHeal 通道色（0.42,1.0,0.62）与 13px。
 */
export function floatingDmgStyle(dt: {
  kind?: FloatingDmgKind
  crit?: boolean
  isHeal?: boolean
  isElectro?: boolean
  /** t139：玩家受击红字（PC 实测红字「伤害 5」样式有据、字面来源未定 → 仅换红色样式，不改文本/来源）。 */
  isHurt?: boolean
}): { size: number; r: number; g: number; b: number } {
  // t139（CF-21）：玩家受击 → 红字（颜色按 PC 样本近似：红 1.0/0.25/0.22；可配为后续 profile 项，[待证] 精确 RGB/字号）。
  // 独立于 kind 通道（不改 FloatingDmgKind 类型字符串，t121 的 gold/item/heal/crit/damage 断言不变）。
  if (dt.isHurt) return { size: 13, r: 1.0, g: 0.25, b: 0.22 }
  switch (dt.kind) {
    case 'gold':
      return { size: 15, r: 1.0, g: 0.84, b: 0.18 }
    case 'item':
      return { size: 13, r: 0.42, g: 1.0, b: 0.62 }
    case 'heal':
      return { size: 13, r: 0.42, g: 1.0, b: 0.62 }
    case 'crit':
      return { size: 15, r: 1.0, g: 0.84, b: 0.18 }
    case 'damage':
      return { size: 13, r: 0.98, g: 0.95, b: 0.78 }
    default:
      break
  }
  // 缺省 kind：旧规则（t121 前行为）
  return {
    size: dt.crit ? 15 : 13,
    r: dt.isElectro ? 0.55 : dt.isHeal ? 0.42 : dt.crit ? 1.0 : 0.98,
    g: dt.isElectro ? 0.94 : dt.isHeal ? 1.0 : dt.crit ? 0.84 : 0.95,
    b: dt.isElectro ? 1.0 : dt.isHeal ? 0.62 : dt.crit ? 0.18 : 0.78,
  }
}

// ============================================================================
// t139（t136 CF-24/25/07）打击感纯函数（可单测；数据/实测样本驱动，未证实处显式回退 + 告警）
// ============================================================================

/** t139：PC 实测连击 HUD 文案（t123 part2 §4 f_0500「3 Hit Combo!」原文；含空格与感叹号）。 */
export function comboHudText(comboCount: number): string {
  const n = Number.isFinite(comboCount) ? Math.max(0, Math.floor(comboCount)) : 0
  return `${n} Hit Combo!`
}

/**
 * t139（CF-25）：连击杀伤率 PC 实测样本——只观测到两档：
 *   0 击（初始未命中）→「0% 连击杀伤率 F 评分」；3 击（单怪正面三连）→「100% 连击杀伤率 SSS 评分」（t123 part2 §4 f_0350/f_0500）。
 * 通用公式在 PC 上未证实（[待证]）→ 以样本表为数据源；其它连击数回退旧 web 公式（provisional，报告列遗留）。
 */
export interface ComboKillRateSample {
  comboCount: number
  pct: number
}
export const COMBO_KILL_RATE_SAMPLES: ReadonlyArray<ComboKillRateSample> = [
  { comboCount: 0, pct: 0 },
  { comboCount: 3, pct: 100 },
]

export function resolveComboKillRatePct(
  input: { comboCount: number; totalHitsDealt: number; bonusTechHits: number },
  samples: ReadonlyArray<ComboKillRateSample> = COMBO_KILL_RATE_SAMPLES,
): { pct: number; source: 'pc-sample' | 'legacy-fallback' } {
  const clamp = (v: number): number => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)))
  const sample = samples.find((s) => s.comboCount === input.comboCount)
  if (sample) return { pct: clamp(sample.pct), source: 'pc-sample' }
  if (input.totalHitsDealt <= 0) return { pct: 0, source: 'legacy-fallback' }
  // 旧 web 公式（自造、未实证）：bonusTechHits / totalHitsDealt；上限从 99 改为 100（PC 实测可达 100%）。
  return { pct: clamp((input.bonusTechHits * 100) / Math.max(1, input.totalHitsDealt)), source: 'legacy-fallback' }
}

/**
 * t139（CF-25）：实时评分档位（0=SSS .. 8=F）。
 * PC 实测：初始 → F（idx 8）；3 击正面 → SSS（idx 0）。其它情形回退旧 web 自造评分式（provisional，[待证]）。
 */
export function resolveLiveRankIdx(input: {
  comboCount: number
  totalHitsDealt: number
  bonusTechHits: number
  killCount: number
  maxCombo: number
  hitTakenCount: number
}): { idx: number; pct: number; score: number; source: 'pc-sample' | 'legacy-fallback' } {
  const rate = resolveComboKillRatePct(input)
  const legacyScore = input.killCount * 360 + input.maxCombo * 165 + rate.pct * 36 - input.hitTakenCount * 110
  // 样本①：未命中初始态 → F（PC 实测）。
  if (input.totalHitsDealt === 0 && input.killCount === 0) {
    return { idx: 8, pct: rate.pct, score: legacyScore, source: 'pc-sample' }
  }
  // 样本②：3 击正面 → 连击杀伤率 100% → SSS（PC 实测 3 Hit Combo / 100% / SSS）。
  if (rate.source === 'pc-sample' && input.comboCount === 3 && rate.pct >= 100) {
    return { idx: 0, pct: rate.pct, score: legacyScore, source: 'pc-sample' }
  }
  let idx = 8
  if (legacyScore >= 6200) idx = 0
  else if (legacyScore >= 4600) idx = 1
  else if (legacyScore >= 3400) idx = 2
  else if (legacyScore >= 2400) idx = 3
  else if (legacyScore >= 1600) idx = 4
  else if (legacyScore >= 1000) idx = 5
  else if (legacyScore >= 550) idx = 6
  else if (legacyScore >= 220) idx = 7
  return { idx, pct: rate.pct, score: legacyScore, source: rate.source }
}

/**
 * t139（CF-07）：受击闪白强度（0..1）。PC [IDA 推断] vt[6] 0x4F5330 sub_E7DBE0(1.5,1.0,elapsed,200)、>0xC8 → 受击 ~200ms 染色/闪白。
 * 200ms 参数未校准（[待证]，可经 versionProfile.combat.monsterHitFlashMs 覆盖）；仅 `hit` 态生效（不含 down/dead/frozen/stun 等）。
 */
export const MONSTER_HIT_FLASH_MS_DEFAULT = 200
export const MONSTER_HIT_FLASH_PEAK_ALPHA = 0.6
export function monsterHitFlashAlpha(state: string, stateMs: number, flashMs: number = MONSTER_HIT_FLASH_MS_DEFAULT): number {
  if (state !== 'hit') return 0
  if (!(flashMs > 0) || !Number.isFinite(flashMs)) return 0
  if (!Number.isFinite(stateMs) || stateMs < 0 || stateMs >= flashMs) return 0
  // 线性衰减（[待证] 曲线未实测；峰值 0.6 additive 白为近似）
  return Math.max(0, 1 - stateMs / flashMs) * MONSTER_HIT_FLASH_PEAK_ALPHA
}

/** t139（CF-27）：默认命中火花 `.ani`（t136 §5 建议、已预载 GUNNER_COMBAT_ANIS：updefault.ani；[待证] PC 命中特效资源未定）。 */
export const T139_DEFAULT_HIT_FX_ANI = 'character/gunner/effect/animation/hiteffect/updefault.ani'

export interface DungeonPlayerContext {
  selfActorId: number
  selfName: string
  selfJob: number
  selfGrowType: number
  selfAwakening: number
  selfLevel: number
  /** 角色移速属性原值（千分比，PVF 初始 850；PC setMoveDir 按 attr*0.001 缩放，不是 /85）。 */
  selfMoveSpeed: number
  /** 角色 [jump power] 原值（PVF 初始 430；起跳初速 vz 的 provisional 来源，.tvmp 未校准）。 */
  selfJumpPower?: number
  /** 角色 [hit recovery] 原值（受击插值公式 v2[5] 用；缺省 500）。 */
  selfHitRecovery?: number
  /** t49：角色 [attack speed] 原值（千分比，1000=100%；缺省/非法 → resolvePlayerSpeedScale 回退 1000 并告警）。 */
  selfAttackSpeed?: number
  /** t49：角色 [cast speed] 原值（千分比；技能 [casting time] 读条按它缩放）。 */
  selfCastSpeed?: number
  selfRig: PaperdollRig | null
  physAtk: number
  magAtk: number
  hpCur: number
  hpMax: number
  mpCur: number
  mpMax: number
  gold: number
  coins: number
  fatigueUsed: number
  fatigueMax: number
  bagItems: Map<number, PanelBagCell>
  quickSkills: Map<number, { skillId: number; level: number; icon: IconRef | null }>
  allSkillSlots?: Map<number, { slot: number; skillId: number; level: number; icon: IconRef | null }>
  activeQuests: Set<number>
  onModifyHpMp: (hp: number, mp: number) => void
  onToast: (msg: string, ticks?: number) => void
  onHoverTooltip?: (tip: { kind: 'item'; x: number; y: number; inst: TooltipItemInstance }) => void
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export class PvfDungeonEngine {
  public unlockedDungeons = new Map<number, number>()

  // Dungeon Select Screen state
  public currentWorldMapId = 1
  public availableWorldIds: number[] = [1, 2]
  public worldMapDef: PvfWorldMapDef | null = null
  public worldDungeons: PvfDungeonDef[] = []
  public selectedDungeonId = 1
  public selectedDifficulty = 0

  // Active Dungeon Run state
  public activeDungeonId = 0
  public activeDifficulty = 0
  public activeDungeonDef: PvfDungeonDef | null = null
  public bossX = 0
  public bossY = 0
  public roomX = 0
  public roomY = 0
  private prevRoomX = -1
  private prevRoomY = -1
  public visitedRooms = new Set<string>()
  public clearedRooms = new Set<string>()
  public roomMap: LoadedTownMap | null = null
  public roomLoading = false
  private roomDoorCooldownTicks = 0
  /** t98（GAP-PORTAL-04）：1:48 失败后置 true —— 须先离开门触发区（checkOpenDoorPortal）才允许再次发送换房，避免每 tick 重发/刷提示。 */
  private doorRetryBlocked = false
  public playStarted = false

  // Player 2.5D Combat Physics
  public px = 200
  public py = 250
  public pz = 0
  /** 垂直速度 px/s（线 A：与 gravity 同单位；旧 px/tick 8.4/4.2/0.46 已替换）。 */
  public pvz = 0
  /** 冲刺跳标志：起跳时按住 DASH → 空中 X=dashJumpX=286、Y=0（t1 §3.2）。 */
  private pDashJump = false
  private recoilVx = 0
  /** t49：玩家受击硬直剩余 ms（期间不响应技能/普攻/移动；与 invulnMs 独立）。 */
  private pHitstunMs = 0
  /** t49：玩家受击击退速度 px/s 与减速度 px/s²（线性减速到 0）。 */
  private pHurtVx = 0
  private pHurtAccel = 0
  /** t49：玩家受击反馈诊断（最近一次，供面板/测试；provisional）。 */
  public pHurtFeedback: { hitstunMs: number; knockbackMs: number; knockbackAccel: number; source: 'monster' } | null = null
  /** t49：已在异步读取中的 `.ani` 路径（避免每次普攻重复触发 readAnis）。 */
  private pendingAniReads = new Set<string>()
  /** t49：空中跳跃普攻动作（不建 activeAction，避免锁定空中移动；时长 = jumpattack `.ani` ÷ 攻速）。 */
  private jumpAttack: { remainMs: number; actionScale: number; melee: MeleeHitState | null } | null = null
  /** t49：玩家 .chr 尺寸快照（width/depth；stepDungeon 每 tick 由 pctx.selfJob 从 catalog.jobs 刷新，供 playerHurtBox 使用）。 */
  private pChrDims: { width?: number; depth?: number } | null = null
  public pFacingLeft = false
  public pMotion: PaperdollMotion = 'stay'
  public pMotionMs = 0
  /**
   * t103（t96 §2.1）：自机拾取动作表现层 overlay——0:39 且 actorId===selfActorId 时播放一次 `GetItem.ani`
   * （`.chr [getitem motion]`；非循环，150/200ms 由 .ani totalMs 决定，播完回原状态）。不阻断输入/移动/攻击。
   */
  public pPickupAnimActive = false
  public pPickupAnimMs = 0
  public pPickupAnimTotalMs = 0
  public pDashing = false
  public pAlive = true
  private comboStep = 0
  private comboResetMs = 0
  private hitstopTicks = 0
  private invulnMs = 0
  private shakeMs = 0
  private shakeAmp = 0
  public miracleVisionMs = 0 // #62 潜能爆发 buff timer
  private auraSparkTimerMs = 0
  private auraSparks: Array<{ ox: number; oy: number; lifeMs: number }> = []
  private activeAction: ActiveSkillAction | null = null
  /** 线 A：去重告警（`.atk` 未就绪回退、hit.warnings 等），同一键只输出一次。 */
  private warnedKeys = new Set<string>()
  /** t124：Action.ai 解析缓存（完整 PVF 路径 → 最小解析程序；懒加载，失败/unknown 不抛）。 */
  private monsterActionAiPrograms = new Map<string, ActionAiProgram>()
  public activeSkillCallout = ''
  private skillCalloutMs = 0
  public skillCooldownsMs = new Map<number, number>()

  // Camera
  public camX = 0
  public camY = -120

  // Live Room Entities & PVF Projectiles / Animations
  public monsters: LiveMonster[] = []
  public breakables: LiveBreakable[] = []
  public targetMonster: LiveMonster | null = null
  public drops: LiveGroundDrop[] = []
  /**
   * t98（GAP-PICK-02）：在途 1:46 GET_ITEM 请求的 objId 队列（FIFO）。
   * 1:46 失败回包只带 `{ok, error}`（a12Client.ts:1044-1047 不带 objId），故按发送顺序记录请求：
   * 点击拾取（main.ts dg:pickup）/ 金币 44px 自动 / X 键 54px 三条发送路径都经 notePickupRequest 记录；
   * 失败回包时 resetPickup() 取队首（或指定 objId）复位该 drop.pickedSent=false（服务端失败保留地面掉落），允许再拾；
   * 成功时 0:39 拾取通知（onItemPickedUpPacket）按 objId 移出队列。
   */
  private pendingPickupObjIds: number[] = []
  private projectiles: LiveProjectile[] = []
  private beams: LiveLaserBeam[] = []
  private aniVfxs: LiveAniVfx[] = []
  private dmgTexts: FloatingDmgText[] = []
  /** t139（CF-27）：本次 tick 已生成命中火花的怪物（每怪每 tick 最多 1 个，多目标/多段命中限流）。在 stepDungeon 开头清空。 */
  private hitFxTickMobs = new Set<number>()
  /** t139：命中火花默认 `.ani` 来源（t136 §5 建议；[待证] PC 命中特效资源未定）——统一取模块常量。 */
  private defaultHitFxAni(): string {
    return T139_DEFAULT_HIT_FX_ANI
  }
  /** t139（CF-07）：受击闪白时长 ms（PC [IDA 推断] 200；可经 versionProfile.combat.monsterHitFlashMs 覆盖；[待证]）。 */
  private monsterHitFlashMs(): number {
    const v = (this.versionProfile as unknown as { combat?: { monsterHitFlashMs?: number } } | null)?.combat?.monsterHitFlashMs
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : MONSTER_HIT_FLASH_MS_DEFAULT
  }
  /** t139（CF-27）：默认命中火花（每怪每 tick 去重；不改变伤害/判定）。 */
  private spawnDefaultHitFx(mob: LiveMonster): void {
    if (this.hitFxTickMobs.has(mob.objId)) return
    this.hitFxTickMobs.add(mob.objId)
    this.spawnHitFxAt(this.defaultHitFxAni(), mob.x, mob.y, mob.z + 30)
  }

  // Run Score & Clear / Card Flip Settlement
  public comboCount = 0
  public maxCombo = 0
  private comboExpireMs = 0
  public totalHitsDealt = 0
  public bonusTechHits = 0 // aerial / back / multi-hit combo hits -> 连击杀伤率%
  public killCount = 0
  public hitTakenCount = 0
  public clearPhase: 'fighting' | 'boss_dying' | 'summary' | 'cards' = 'fighting'
  public computedRankIdx = 0 // 0=SSS, 1=SS, 2=S, 3=A, 4=B, 5=C, 6=D, 7=E, 8=F
  public clearInfo: DungeonClearInfo | null = null
  public cardState: CardSelectState = {
    freeIdx: 0xff,
    goldIdx: 0xff,
    goldBonusGold: 0,
    goldItemId: 0,
    goldCount: 0,
  }
  private autoFlipTimerMs = 0
  private titleBannerMs = 0
  private preloadedCombatAssets = false

  /** 线 A 版本化物理/受击 profile（可注入覆盖；默认 ch12 基线）。 */
  private profile: PhysicsProfile
  /** 线 B 版本 profile（combat/monster 数据化；由 main.ts 按版本识别结果注入）。 */
  private versionProfile: VersionProfile | null = null
  /** ROOM-02：已访问房间本地状态快照（键 `${x},${y}`）。 */
  private roomStates = new Map<string, DungeonRoomSnapshot>()
  /** 房间坐标 → 首访 0:29 的 mapId（供重访取回本房间地图用，避免 mapId=0）。 */
  private mapIdByCoord = new Map<string, number>()
  /** 首访地图加载失败的明确标记（避免永久显示“正在加载…”）。 */
  private mapLoadError: { mapId: number } | null = null
  /** 线 B 接线告警去重（避免每击刷屏）。 */
  private warnedCombat = new Set<string>()

  constructor(
    private renderer: GL2SpriteRenderer,
    private text: WebGLTextAtlas,
    private res: ResourceManager,
    private catalog: PvfCatalog,
    private tooltipEngine: PvfTooltipEngine,
    private audio: GameAudio,
    private client: A12Client,
    profile?: PhysicsProfile,
  ) {
    this.profile = profile ?? DEFAULT_PHYSICS_PROFILE
    // t80/SA2-07：真实启动 main.ts:510 先调 setPhysicsProfile（彼时 this.dungeon 尚未创建 → no-op），:530 才 new 本类，
    // 构造器原先只赋值 profile → warnLineAProvisional 在真实启动路径永不可达。改为构造器直接逐项 warnOnce 输出
    // lineA provisional/uncertain 告警（main.ts:516 已跳过 [lineA:*] 项、构造后再 setPhysicsProfile 亦被 warnOnce 去重 → 只输出一次）。
    this.warnLineAProvisional(this.profile)
  }

  /** 供 t20/t24 注入版本 profile（ch5 必须自带，不得用 A12 顶替）。 */
  setPhysicsProfile(profile: PhysicsProfile): void {
    this.profile = profile
    this.warnLineAProvisional(profile)
  }

  /**
   * t66（B-02/B-03 消费点，t65 数据层新接口）：lineA 的 provisional/uncertain 项（hitStopRaw/fallbacks/downTicks 等）
   * 逐项经 warnOnce 输出去重告警（`profile.lineAProvisional` 由 parse 填充；缺失时纯函数实时计算）。
   */
  private warnLineAProvisional(profile: PhysicsProfile): void {
    const items = profile.lineAProvisional ?? collectLineAProvisionalItems(profile)
    for (const it of items) this.warnOnce(`lineA:${it.key}:${it.name}`, it.warning)
  }

  /**
   * t62（B-06）：1:47 成功 ack 后的恢复飘字（旧路径在发送当 tick 预飘字，失败也显示——已废止）。
   * 仅由 main.ts 的 onStackableUsed 成功分支在应用恢复后调用。
   */
  pushHealFloatText(healHp: number, healMp = 0): void {
    if (healHp > 0) this.dmgTexts.push({ x: this.px, y: this.py - 88, text: `+${healHp} HP`, crit: false, isHeal: true, lifeMs: 850 })
    else if (healMp > 0) this.dmgTexts.push({ x: this.px, y: this.py - 88, text: `+${healMp} MP`, crit: false, isHeal: true, lifeMs: 850 })
  }

  /** 注入线 B VersionProfile（combat/monster 数据化）。pvf-only/rejected 时传 null 仅走显式回退（上层已拒绝玩法）。 */
  setVersionProfile(profile: VersionProfile | null): void {
    this.versionProfile = profile
  }

  /** 告警去重输出（首次出现时 console.warn；同 key 只警告一次，避免每击/每怪刷屏）。 */
  private warnOnce(key: string, msg: string): void {
    if (this.warnedCombat.has(key)) return
    this.warnedCombat.add(key)
    console.warn(msg)
  }

  async preloadResultSprites(): Promise<void> {
    await Promise.all(Object.values(DUNGEON_UI_IMGS).map((im) => this.res.loadImg(im)))
    if (!this.preloadedCombatAssets) {
      this.preloadedCombatAssets = true
      // t138：预载扩到非枪手首批用到的动画（技能动作 + 当段特效 + 命中特效）
      void this.catalog.preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])
    }
  }

  /** Map town village & gate worldmapId to selectable WorldMap IDs. */
  async openDungeonSelect(village: number, gateWorldMapId: number | undefined, activeQuests: Set<number>): Promise<void> {
    void this.preloadResultSprites()
    const byVillage: Record<number, number[]> = {
      1: [1, 2],           // 艾尔文防线: 洛兰(1), 格兰之森(2)
      2: [2, 8, 7, 100],   // 赫顿玛尔: 格兰之森(2), 月光酒馆(8), 诺斯玛尔(7), 亡者峡谷(100)
      3: [3, 4],           // 西海岸: 天空之城(3), 天帷巨兽(4)
      4: [5],              // 阿法利亚: 暗黑城/诺伊佩拉(5)
      5: [6],              // 斯顿雪域: 万年雪山(6)
      6: [9, 10],          // 根特: 安特贝鲁峡谷(9/10)
    }
    const list = byVillage[village] ? [...byVillage[village]] : [1, 2]
    const initial = gateWorldMapId && gateWorldMapId > 0 ? gateWorldMapId : list[0]
    if (!list.includes(initial)) list.unshift(initial)
    this.availableWorldIds = list
    await this.selectWorldMapRegion(initial, activeQuests)
  }

  async selectWorldMapRegion(worldId: number, activeQuests: Set<number>): Promise<void> {
    this.currentWorldMapId = worldId
    await this.res.loadImg(DUNGEON_UI_IMGS.selDg2)
    await this.catalog.loadWorldMapPatternTable()
    const wm = await this.catalog.loadWorldMap(worldId)
    this.worldMapDef = wm
    const dgs: PvfDungeonDef[] = []
    if (wm) {
      for (const entry of wm.dungeonEntries) {
        if (entry.questCond > 0 && !activeQuests.has(entry.questCond) && !this.unlockedDungeons.has(entry.dungeonId)) {
          continue
        }
        const def = await this.catalog.loadDungeonDef(entry.dungeonId)
        if (def) dgs.push(def)
      }
      if (dgs.length === 0) {
        for (const did of wm.dungeonIds) {
          const def = await this.catalog.loadDungeonDef(did)
          if (def) dgs.push(def)
        }
      }
    }
    this.worldDungeons = dgs
    if (dgs.length > 0) {
      if (!dgs.some((d) => d.dungeonId === this.selectedDungeonId)) {
        this.selectedDungeonId = dgs[0].dungeonId
      }
      const maxD = this.getMaxUnlockedDifficulty(this.selectedDungeonId)
      if (this.selectedDifficulty > maxD) this.selectedDifficulty = 0
    }
  }

  cycleSelectedDungeon(delta: -1 | 1): void {
    const list = this.worldDungeons
    if (list.length <= 1) return
    const idx = Math.max(0, list.findIndex((d) => d.dungeonId === this.selectedDungeonId))
    const next = list[(idx + delta + list.length) % list.length]
    this.selectedDungeonId = next.dungeonId
    const maxD = this.getMaxUnlockedDifficulty(next.dungeonId)
    if (this.selectedDifficulty > maxD) this.selectedDifficulty = maxD
  }

  cycleSelectedDifficulty(delta: -1 | 1): void {
    const maxD = this.getMaxUnlockedDifficulty(this.selectedDungeonId)
    this.selectedDifficulty = Math.max(0, Math.min(maxD, this.selectedDifficulty + delta))
  }

  getMaxUnlockedDifficulty(dungeonId: number): number {
    return Math.max(0, Math.min(3, this.unlockedDungeons.get(dungeonId) ?? 0))
  }

  requestEnterSelectedDungeon(pctx: DungeonPlayerContext): void {
    const dg = this.worldDungeons.find((d) => d.dungeonId === this.selectedDungeonId)
    if (!dg) return
    if (pctx.fatigueUsed >= pctx.fatigueMax && dg.dungeonId < 1000) {
      pctx.onToast('今日疲劳值已耗尽，无法进入地下城', 150)
      return
    }
    this.client.sendSelectDungeon(dg.dungeonId, this.selectedDifficulty, 0)
  }

  // ---- S2C Protocol Event Handlers ----
  onDungeonInfo(info: { dungeonId: number; difficulty: number; bossX: number; bossY: number }): void {
    this.activeDungeonId = info.dungeonId
    this.activeDifficulty = info.difficulty
    this.bossX = info.bossX
    this.bossY = info.bossY
    this.prevRoomX = -1
    this.prevRoomY = -1
    this.visitedRooms.clear()
    this.clearedRooms.clear()
    this.roomStates.clear()
    this.mapIdByCoord.clear()
    this.mapLoadError = null
    this.warnedCombat.clear()
    this.monsters = []
    this.breakables = []
    this.targetMonster = null
    this.drops = []
    this.pendingPickupObjIds = []
    this.projectiles = []
    this.beams = []
    this.aniVfxs = []
    this.dmgTexts = []
    this.activeAction = null
    this.recoilVx = 0
    this.miracleVisionMs = 0
    this.comboCount = 0
    this.maxCombo = 0
    this.totalHitsDealt = 0
    this.bonusTechHits = 0
    this.killCount = 0
    this.hitTakenCount = 0
    this.pAlive = true
    this.pz = 0
    this.pvz = 0
    this.clearPhase = 'fighting'
    this.clearInfo = null
    this.cardState = { freeIdx: 0xff, goldIdx: 0xff, goldBonusGold: 0, goldItemId: 0, goldCount: 0 }
    this.skillCooldownsMs.clear()
    void this.preloadResultSprites()
    void this.catalog.loadDungeonDef(info.dungeonId).then((def) => {
      this.activeDungeonDef = def
      // t66（B-18 消费点，t65 数据层）：.dgn [greed] 门掩码解码的 provisional/非法字符诊断经 warnOnce 逐项输出（去重）
      for (const w of def?.warnings ?? []) this.warnOnce(`greed:${w}`, w)
      if (def?.enteringTitleAni) {
        this.titleBannerMs = 2400
      }
    })
  }

  /** 保存当前房间本地状态快照（ROOM-02：切房前调用；引用保存，实体原地更新即保留已死/已破坏/掉落）。 */
  private saveRoomSnapshot(): void {
    if (this.prevRoomX < 0 || !this.roomMap) return
    const key = `${this.roomX},${this.roomY}`
    const mapId = this.mapIdByCoord.get(key)
    if (mapId === undefined) return
    this.roomStates.set(key, {
      map: this.roomMap,
      mapId,
      monsters: this.monsters,
      breakables: this.breakables,
      drops: this.drops,
      cleared: this.clearedRooms.has(key),
      targetMonster: this.targetMonster,
    })
  }

  /** 按进入方向（dx/dy）+ 房间地图的 walkRects/pathgatePos 计算进入后的站位与朝向（首访/重访共用）。 */
  private placePlayerAtRoomEntry(map: LoadedTownMap | null, dx: number, dy: number): void {
    const mapW = map?.width ?? 896
    const wr = map?.walkRects[0] ?? { x: 16, y: 156, w: mapW - 32, h: 184 }
    const minX = wr.x + 28
    const maxX = wr.x + wr.w - 28
    const minY = wr.y + 12
    const maxY = wr.y + wr.h - 10
    const midY = Math.round((minY + maxY) * 0.5)
    const pg = map?.pathgatePos ?? []
    if (dx > 0) {
      this.px = (pg[0]?.[0] ?? minX) + 56
      this.py = Math.max(minY, Math.min(maxY, pg[0]?.[1] ?? midY))
      this.pFacingLeft = false
    } else if (dx < 0) {
      this.px = (pg[1]?.[0] ?? maxX) - 56
      this.py = Math.max(minY, Math.min(maxY, pg[1]?.[1] ?? midY))
      this.pFacingLeft = true
    } else if (dy > 0) {
      this.px = Math.max(minX, Math.min(maxX, pg[2]?.[0] ?? Math.round((minX + maxX) * 0.5)))
      this.py = Math.max(minY + 26, (pg[2]?.[1] ?? minY) + 32)
    } else if (dy < 0) {
      this.px = Math.max(minX, Math.min(maxX, pg[3]?.[0] ?? Math.round((minX + maxX) * 0.5)))
      this.py = Math.min(maxY - 22, (pg[3]?.[1] ?? maxY) - 32)
    } else {
      this.px = minX + 92
      this.py = midY
      this.pFacingLeft = false
    }
    this.snapCamera()
  }

  /** ROM-02：首访对象条目（`dungeon.js:245-252`）→ 预生成掉落（`drops.js:767 mapSpecialObjects`：binding 序号对应带 item actions 的 special passive object）。 */
  private bindRoomObjectDrops(objects: DungeonRoomObject[] | undefined): void {
    if (!objects || objects.length === 0) return
    const used = new Set<number>()
    for (const o of objects) {
      let idx = this.breakables.findIndex((b, i) => !used.has(i) && b.specialBinding === o.binding)
      if (idx < 0) {
        idx = this.breakables.findIndex((b, i) => !used.has(i) && !b.canDestroy && b.state === 'intact')
        if (idx < 0) idx = this.breakables.findIndex((_, i) => !used.has(i))
      }
      if (idx < 0) continue
      used.add(idx)
      const br = this.breakables[idx]
      // addInfo：itemId===0 或 dur<=0 时为 count（服务端 dungeon.js:249 同式）。
      const count = o.addInfo > 0 ? o.addInfo : 1
      br.dropItemId = o.itemId
      br.dropCount = count
      br.dropDurability = o.durability
      br.dropObjId = o.uid
      void this.tooltipEngine.loadItem(o.itemId)
    }
  }

  async onDungeonRoom(
    room: {
      x: number
      y: number
      cleared: boolean
      mapId: number
      monsters: DungeonMonsterSpawn[]
      objects?: DungeonRoomObject[]
      hellEnabled?: boolean
    },
    playerLevel: number,
  ): Promise<void> {
    // ROOM-02：切房前先快照旧房间（已死怪/已破坏物/掉落随快照保留），重访时按坐标恢复。
    this.saveRoomSnapshot()
    const dx = this.prevRoomX >= 0 ? room.x - this.prevRoomX : 0
    const dy = this.prevRoomY >= 0 ? room.y - this.prevRoomY : 0
    this.prevRoomX = room.x
    this.prevRoomY = room.y
    this.roomX = room.x
    this.roomY = room.y
    const rKey = `${room.x},${room.y}`
    this.visitedRooms.add(rKey)
    this.mapIdByCoord.set(rKey, room.mapId)
    if (room.cleared || room.monsters.length === 0) {
      this.clearedRooms.add(rKey)
    }

    this.roomLoading = true
    this.roomDoorCooldownTicks = 45
    this.doorRetryBlocked = false
    // t103：换房即取消进行中的拾取动作 overlay（不跨房间残留）。
    this.pPickupAnimActive = false
    this.pPickupAnimMs = 0
    this.pPickupAnimTotalMs = 0
    this.monsters = []
    this.breakables = []
    this.targetMonster = null
    this.drops = []
    this.pendingPickupObjIds = []
    this.projectiles = []
    this.beams = []
    this.aniVfxs = []
    this.activeAction = null
    this.recoilVx = 0
    this.pz = 0
    this.pvz = 0

    try {
      const map = await this.catalog.loadDungeonRoomMap(room.mapId)
      this.roomMap = map
      this.mapLoadError = map ? null : { mapId: room.mapId }
      if (!map) console.warn(`[room] 地下城房间地图加载失败 mapId=${room.mapId}（x=${room.x},y=${room.y}）：不调用 loadDungeonRoomMap(0)，显示错误提示`)
      if (map?.sounds.length) {
        // t137：旧实现无条件 map.sounds[0]（仅约 75% 首标签是 MUSIC）；改为首个属于 MUSIC 的标签，无则告警一次并跳过。
        const pick = (this.res as unknown as { pickBgmTagFromMapSounds?: (s: string[]) => string | null })?.pickBgmTagFromMapSounds
        const bgmTag = typeof pick === 'function' ? pick.call(this.res, map.sounds) : ''
        if (bgmTag) {
          void this.audio.playBgmTag(bgmTag)
        } else {
          this.warnOnce(`t137:bgm:${room.mapId}:${map.sounds[0]}`, `[t137/audio] 地下城房间 [sound] 无 MUSIC 标签（mapId=${room.mapId} → ${map.sounds.join(', ')}）：跳过 BGM`)
        }
      }

      // Instantiate destructible PVF passive objects (barrels, bushes, Lorien grass, ActionTrees)
      if (map?.breakables.length) {
        this.breakables = map.breakables.map((b) => ({
          ...b,
          state: 'intact',
          stateMs: 0,
        }))
      }
      // ROOM-02：首访对象条目 → 可破坏物预生成掉落绑定（cleared(mode=2) 首次进入同样可绑定）。
      this.bindRoomObjectDrops(room.objects)

      this.placePlayerAtRoomEntry(map, dx, dy)
      const mapW = map?.width ?? 896
      const wr = map?.walkRects[0] ?? { x: 16, y: 156, w: mapW - 32, h: 184 }
      const minX = wr.x + 28
      const maxX = wr.x + wr.w - 28
      const minY = wr.y + 12
      const maxY = wr.y + wr.h - 10
      const spanX = Math.max(180, maxX - minX - 180)

      // Spawn live monsters using authentic PVF `.map` `[monster]` placements!
      if (!room.cleared && room.monsters.length > 0) {
        const mobDefs = await Promise.all(room.monsters.map((m) => this.catalog.loadMonsterDef(m.monsterId)))
    // t66（B-19 消费点，t65 数据层）：.mob 缺省/越界 clamp 的逐项诊断经 warnOnce 输出（去重；缺省/越界时才有）
    for (const md of mobDefs) {
      for (const w of md?.warnings ?? []) this.warnOnce(`mobdefaults:${w}`, w)
    }
        // t49：怪物攻击 reach 数据源——.mob [attack info] 的 .atk 路径（相对 .mob 文件解析成完整 PVF 路径）并预载；
        // 未就绪时 peekPvfAtk 返回 null（decideMonsterAction 回退链继续，provisional 告警）。
        const mobAtkPaths: string[] = []
        // t124：`[ai pattern]` 的 Action.ai 路径（各难度一致时取；相对 .mob 解析成完整 PVF 路径），懒加载解析
        const mobAiPaths: string[] = []
        {
          let mIdx: Map<number, string> | null = null
          try {
            mIdx = await this.catalog.ensureMonsterIndex()
          } catch {
            mIdx = null
          }
          for (let i = 0; i < room.monsters.length; i++) {
            const def = mobDefs[i]
            const mobPath = mIdx?.get(room.monsters[i].monsterId) ?? ''
            const atkRel = def?.attackInfoPaths?.find((p) => /\.atk$/i.test(p)) ?? ''
            const full = atkRel && mobPath ? resolveRelativePvfPath(mobPath, atkRel) : ''
            mobAtkPaths.push(full)
            if (full) void this.catalog.loadPvfAtk(full)
            const aiRel = pickMonsterActionAiPath(def?.aiPattern)
            const aiFull = aiRel && mobPath ? resolveRelativePvfPath(mobPath, aiRel) : ''
            mobAiPaths.push(aiFull)
          }
        }
        const pvfSpots = map?.pvfMonsters ? [...map.pvfMonsters] : []
        const usedSpot = new Set<number>()

        for (let i = 0; i < room.monsters.length; i++) {
          const sp = room.monsters[i]
          const def = mobDefs[i]
          // ROOM-02（AI-05）：协议 role 0..3，3=Boss（不再用 role>=4）；3 只在 0:29 的 kindOrRole 出现。
          // t62（A-01，P0）：撤销「Boss 房最后一只怪 = Boss」自造兜底（无协议/数据证据；t57 A-01）：
          // isBoss 只由协议 role===3 决定，不再按房间末位推断。
          const isBoss = sp.role === 3
          const isChamp = !isBoss && (sp.role === 1 || sp.role === 2)

          // ROOM-02（AI-04）：按 0:29 的 spawnIndex 匹配 `.map [monster]` 槽位；t49 修正：spawnIndex 是 `.map` 的
          // 原始行号（无效行也占号），不能当数组下标用（唯一例外 sample/mapsample.map：spawnIndex=[0,1,2,3,5,6]）。
          let spotIdx = -1
          const si = sp.spawnIndex >>> 0
          // 槽位键：真实 `.map` 数据带 spawnIndex（按行号）；旧桩/缺该字段的数据按数组下标（兼容既有集成测试桩）。
          const spawnOf = (p: (typeof pvfSpots)[number], idx: number): number =>
            typeof p.spawnIndex === 'number' && Number.isFinite(p.spawnIndex) ? p.spawnIndex >>> 0 : idx
          const bySpawn = pvfSpots.findIndex((p, idx) => spawnOf(p, idx) === si)
          if (bySpawn >= 0 && !usedSpot.has(si)) {
            const p = pvfSpots[bySpawn]
            const bossSpot = p.isBoss
            if (p.mobId === sp.monsterId || (isBoss && (bossSpot || room.x === this.bossX && room.y === this.bossY)) || (isChamp && bossSpot === false)) {
              spotIdx = bySpawn
            }
          }
          if (spotIdx < 0) {
            spotIdx = pvfSpots.findIndex((p, idx) => !usedSpot.has(spawnOf(p, idx)) && ((isBoss && p.isBoss) || p.mobId === sp.monsterId))
          }
          if (spotIdx < 0) {
            spotIdx = pvfSpots.findIndex((p, idx) => !usedSpot.has(spawnOf(p, idx)))
          }
          let mx: number
          let my: number
          if (spotIdx >= 0) {
            usedSpot.add(spawnOf(pvfSpots[spotIdx], spotIdx))
            mx = pvfSpots[spotIdx].x
            my = pvfSpots[spotIdx].y
          } else if (pvfSpots.length > 0) {
            const base = pvfSpots[i % pvfSpots.length]
            mx = base.x + ((i % 3) - 1) * 42
            my = base.y + ((i % 2 === 0 ? 1 : -1) * 18)
          } else {
            const t = (i + 1) / (room.monsters.length + 1)
            mx = Math.round(minX + 140 + spanX * t + ((i % 3) - 1) * 32)
            my = Math.round(minY + ((i * 41) % Math.max(24, maxY - minY)))
          }

          // t49：`.map` 出生点原坐标保留（不再 clamp 到 walkRect）：PC 用 .map 行坐标直接放置怪物。
          // 越出可走矩形仅告警（provisional：.map 坐标是否需裁剪未实证，先不篡改数据）。
          if (mx < wr.x || mx > wr.x + wr.w || my < wr.y || my > wr.y + wr.h) {
            this.warnOnce(
              `t49mobout:${sp.objId}`,
              `[t49] 怪物 ${sp.monsterId} 出生点 (${mx},${my}) 超出可走矩形 (${wr.x},${wr.y},${wr.w},${wr.h})：保留 .map 原坐标不 clamp（provisional）`,
            )
          }
          const spotDef = spotIdx >= 0 ? pvfSpots[spotIdx] : null

          const lv = Math.max(1, sp.level || 1)
          const mobCaps: MonsterCaps | null = def
            ? {
                moveSpeed: def.moveSpeed,
                attackDelayMs: def.attackDelayMs,
                thinkTermMs: def.thinkTermMs,
                destinationChangeTermMs: def.destinationChangeTermMs,
                cooltimeMs: def.cooltimeMs,
                sight: def.sight,
                vision: def.vision,
                warlike: def.warlike,
                keepDistanceWithTarget: def.keepDistanceWithTarget,
                hitRecovery: def.hitRecovery,
                weight: def.weight,
                isRanged: def.isRanged,
                hpMaxMultiplier: def.hpMaxMultiplier,
                width: def.width,
                depth: def.depth,
                floatingHeight: def.floatingHeight,
                attackSpeed: def.attackSpeed,
              }
            : null
          // 线 B（§8.1#6）：怪物 HP 数据化（role 3=Boss；回退公式与旧硬编码同源）。
          // t62（A-01，P0）：HP 与显示/目标/评分同源——computeMonsterMaxHp 只对 role===3 应用 bossMul，
          // 传入与 isBoss/live.role 相同的判定（isBoss ? 3 : sp.role），不再出现「显示 Boss、血量普通怪」的不自洽。
          const hpRes = computeMonsterMaxHp(this.versionProfile, lv, this.activeDifficulty, isBoss ? 3 : sp.role, playerLevel, mobCaps)
          const hpMax = hpRes.maxHp
          for (const w of hpRes.warnings) this.warnOnce(`mobhp:${w}`, w)
          // ROOM-02（AI-05）：内部 4 表示已判定 Boss；其它 role 原样保留（0/1/2）。
          const live: LiveMonster = {
            objId: sp.objId,
            monsterId: sp.monsterId,
            level: lv,
            role: isBoss ? 4 : sp.role,
            def,
            x: mx,
            y: my,
            z: 0,
            vz: 0,
            vx: 0,
            knockbackAccel: 0,
            invulnMs: 0,
            // t125（t123 PC 实测样本①：玩家在右远处、左侧哥布林待机 → 面向左/背对玩家）：出生朝向 = 背离玩家。
            //   旧式 `mx >= this.px` 在「玩家在右、怪在左」时给 false → 朝右面向玩家，与 PC 样本相反（t125 更正）。
            //   之后 stay 保持该朝向（t124）不重算；move / attack 发起时按目标重算为面向玩家（样本②③）。
            facingLeft: resolveMonsterSpawnFacingLeft(mx, this.px),
            hp: hpMax,
            hpMax,
            state: 'stay',
            stateMs: (i * 170) % 600,
            hitstunMs: 0,
            hurtTicks: 0,
            downTicksLeft: 0,
            // t102（t95 §5 A5；用户「怪物攻击频次不对」）：旧 Web 自造初始冷却 `650 + (i%4)*260` 去除 → 默认 0（无初始冷却）；
            // 经 profile `lineA.monsterCooldown.initialCooldownMs/initialCooldownStaggerMs` 可覆盖（PC 字段/时机未定位 [待证]）。
            aiCooldownMs:
              (this.profile.lineA.monsterCooldown?.initialCooldownMs ?? 0) +
              (i % 4) * (this.profile.lineA.monsterCooldown?.initialCooldownStaggerMs ?? 0),
            attackIndex: 0,
            attackActionIndex: 0,
            lastAttackActionIndex: -1,
            // t124：多技能独立冷却初值 = 与 aiCooldownMs 同一 profile 初值（默认 0，不另造延迟）
            skillCooldownsMs: new Array(def?.cooltimeMs?.length ?? 0).fill(
              (this.profile.lineA.monsterCooldown?.initialCooldownMs ?? 0) +
                (i % 4) * (this.profile.lineA.monsterCooldown?.initialCooldownStaggerMs ?? 0),
            ),
            actionAiPath: mobAiPaths[i] ?? '',
            actionAiProgram: null,
            actionAiTried: false,
            attackDidHit: false,
            deadSent: false,
            fadeMs: 500,
            stunMs: 0,
            freezeMs: 0,
            electroMs: 0,
            electroBonusDmg: 0,
            grabbedByPlayer: false,
            fixed: spotDef?.isFixed === true || (spotDef?.tags ?? []).includes('fixed'),
            attackAtkPath: mobAtkPaths[i] ?? '',
            aiThinkMs: 0,
            aiDestMs: 0,
            aiChasing: false,
            aiDestX: mx,
            aiDestY: my,
          }
          this.monsters.push(live)
          // t137：怪物出现 → .mob [appear sound]（若存在；provisional 时机=出生时刻）
          if (def?.appearSound) void this.audio.playSfxTag(def.appearSound)
          if (isBoss) this.targetMonster = live
        }
        if (!this.targetMonster && this.monsters.length > 0) {
          this.targetMonster = this.monsters[0]
        }
      }
      // ROOM-02：首访完成即写入本房间快照（重访时直接恢复）。
      this.roomStates.set(rKey, {
        map: this.roomMap,
        mapId: room.mapId,
        monsters: this.monsters,
        breakables: this.breakables,
        drops: this.drops,
        cleared: this.clearedRooms.has(rKey),
        targetMonster: this.targetMonster,
      })
    } finally {
      this.roomLoading = false
      this.client.sendFinishLoading()
    }
  }

  /**
   * D1/ROOM-02：0:29 重访精简包（8 字节 mode=0）。恢复该坐标自己的本地快照（已死怪/已破坏物/掉落），
   * 只更新坐标、进入位置与相机；绝不调用 loadDungeonRoomMap(0)。
   */
  onDungeonRoomRevisit(room: { x: number; y: number; hellDifficulty: number }): void {
    const dx = this.prevRoomX >= 0 ? room.x - this.prevRoomX : 0
    const dy = this.prevRoomY >= 0 ? room.y - this.prevRoomY : 0
    this.prevRoomX = room.x
    this.prevRoomY = room.y
    this.roomX = room.x
    this.roomY = room.y
    const rKey = `${room.x},${room.y}`
    this.visitedRooms.add(rKey)
    this.roomLoading = true
    this.roomDoorCooldownTicks = 45
    this.doorRetryBlocked = false
    // t103：重访换房同样取消拾取动作 overlay。
    this.pPickupAnimActive = false
    this.pPickupAnimMs = 0
    this.pPickupAnimTotalMs = 0

    try {
      const snap = this.roomStates.get(rKey)
      if (snap) {
        // 保留本地房间状态：恢复该房间自己的地图/怪物/破坏物/掉落（已死/已破坏不复活）。
        this.roomMap = snap.map
        this.monsters = snap.monsters
        this.breakables = snap.breakables
        this.drops = snap.drops
        this.pendingPickupObjIds = []
        this.targetMonster = snap.targetMonster
        if (snap.cleared || this.monsters.length === 0) this.clearedRooms.add(rKey)
        this.mapLoadError = null
      } else {
        // 防守分支：快照缺失（理论不出现）→ 记录 warning；有记录的正确 mapId 时懒加载（不是 0），否则保留当前地图不卡死。
        console.warn(`[room] 重访房间 (${room.x},${room.y}) 无本地快照：保留当前地图，不调用 loadDungeonRoomMap(0)`)
        const mapId = this.mapIdByCoord.get(rKey)
        if (!this.roomMap && mapId !== undefined) {
          void this.catalog.loadDungeonRoomMap(mapId).then((m) => {
            if (this.roomX === room.x && this.roomY === room.y) {
              this.roomMap = m
              this.mapLoadError = m ? null : { mapId }
            }
          })
        }
      }
      // 清空上一房间瞬态（不属于房间持久状态）。
      this.projectiles = []
      this.beams = []
      this.aniVfxs = []
      this.dmgTexts = []
      this.activeAction = null
      this.recoilVx = 0
      this.pz = 0
      this.pvz = 0
      // 按当前房间地图重算进入位置与朝向（roomMap 为被重访房间自己的地图）。
      this.placePlayerAtRoomEntry(this.roomMap, dx, dy)
    } finally {
      this.roomLoading = false
      this.client.sendFinishLoading()
    }
  }

  onMonsterDiedPacket(objId: number, drops: GroundDropEntry[]): void {
    const mob = this.monsters.find((m) => m.objId === objId)
    const bx = mob?.x ?? this.px + (this.pFacingLeft ? -48 : 48)
    const by = mob?.y ?? this.py
    if (mob && mob.state !== 'dead') {
      mob.hp = 0
      mob.state = 'dead'
      mob.grabbedByPlayer = false
      mob.deadSent = true
    }

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]
      if (d.itemId > 0) {
        void this.tooltipEngine.loadItem(d.itemId)
        void this.catalog.getItemIcon(d.itemId)
      }
      const spreadX = ((i % 5) - 2) * 28 + ((i * 7) % 13)
      const spreadY = ((i % 3) - 1) * 12
      this.drops.push({
        objId: d.objId,
        itemId: d.itemId,
        count: d.count,
        x: Math.round(bx + spreadX),
        y: Math.round(by + spreadY),
        z: 6,
        vz: 4.8 + (i % 3) * 0.8,
        pickedSent: false,
      })
    }

    if (this.aliveMonsterCount() === 0) {
      this.clearedRooms.add(`${this.roomX},${this.roomY}`)
      if (this.activeDungeonId === 10000 && this.roomX === this.bossX && this.roomY === this.bossY) {
        setTimeout(() => {
          if (this.activeDungeonId === 10000) this.client.sendTutorialFlag(31, 1)
        }, 900)
      }
    }
  }

  /**
   * t103（t96 §2.1）：0:39 拾取成功通知。actorId/selfActorId/selfRig 为可选尾部参数（旧 3 参调用保持兼容）：
   *  - actorId===selfActorId 且 selfRig 有 `.chr [getitem motion]` → GetItem.ani（`pickupAnimTotalMs` 150/200）→ 播放一次非循环拾取动作 overlay；
   *  - 其他 actor（队友拾取，0:39 广播）→ 不播放（只做本地掉落移除/飘字）；自机缺动作 → warnOnce 退化不播（不抛错）。
   * 掉落移除与飘字（t98）对所有 actor 保持原语义：0:39 是服务端入包成功的权威。
   */
  onItemPickedUpPacket(
    objId: number,
    isGold: boolean,
    goldAmount: number,
    actorId?: number,
    selfActorId?: number,
    selfRig?: PaperdollRig | null,
  ): void {
    // t98：0:39 拾取成功（服务端入包成功才发）→ 成功到达即把本次请求移出在途队列（失败回包不会走到 0:39）。
    const pendingIdx = this.pendingPickupObjIds.indexOf(objId)
    if (pendingIdx >= 0) this.pendingPickupObjIds.splice(pendingIdx, 1)
    const idx = this.drops.findIndex((d) => d.objId === objId)
    // t147：拾取成功后音效判断用（splice 前取；金币 = isGold 或 itemId===0）
    const pickedItemId = idx >= 0 ? this.drops[idx].itemId : undefined
    if (idx >= 0) {
      const d = this.drops[idx]
      this.drops.splice(idx, 1)
      if (isGold || d.itemId === 0) {
        // t121（t109 HINT-GAIN-01/02）：金币飘字用语义 kind='gold'（不再借 crit 通道决定样式；crit 字段保留兼容旧测试/读码）。
        this.dmgTexts.push({
          x: d.x,
          y: d.y - 24,
          text: `+${(goldAmount || d.count).toLocaleString()} 金币`,
          crit: true,
          kind: 'gold',
          lifeMs: 950,
        })
      } else {
        const det = this.tooltipEngine.peekItem(d.itemId)
        // t121：获得物品用语义 kind='item'（不再借 isHeal 通道；isHeal 字段保留兼容 t62 等旧测试的 filter）。
        this.dmgTexts.push({
          x: d.x,
          y: d.y - 28,
          text: `获得 [${det?.name ?? '#' + d.itemId}]`,
          crit: false,
          isHeal: true,
          kind: 'item',
          lifeMs: 1100,
        })
      }
    }
    // t103：仅自机播放拾取动作（GetItem.ani，非循环；A12 无 pickup 命名动作——动作来自 `.chr [getitem motion]`）。
    if (actorId !== undefined && selfActorId !== undefined && actorId === selfActorId) {
      // t147：自机拾取成功音（0:39 成功包到达才播；发送 1:46 时不播，避免失败也响）。
      // [推断/中] 非金币 → ITEM_PICK；金币 → GOLD_DROP1 / GOLD_DROP2 随机（名称是「drop」但按任务书用于拾取，[待证]）；
      // 二选一而非叠加（避免双音）。队友拾取不播。
      const goldPick = isGold || pickedItemId === 0
      this.playSfxSafe(goldPick ? (Math.random() < 0.5 ? 'GOLD_DROP1' : 'GOLD_DROP2') : 'ITEM_PICK')
      const total = selfRig?.pickupAnimTotalMs ?? 0
      if (selfRig?.pickupAniPath && total > 0) {
        this.pPickupAnimActive = true
        this.pPickupAnimMs = 0
        this.pPickupAnimTotalMs = total
      } else {
        this.warnOnce(
          `pickup.getitem.missing.${selfRig?.job ?? 'none'}`,
          `[t103] 自机 job=${selfRig?.job ?? '?'} 无 [getitem motion] / GetItem.ani 不可用 → 拾取动作退化（不播放；掉落移除/飘字照常；t96 §2.1）`,
        )
      }
    }
  }

  /**
   * t98（GAP-PICK-02）：记录一次 1:46 GET_ITEM 请求（FIFO）。由点击拾取（main.ts dg:pickup）、金币 44px 自动、X 键 54px 三处调用。
   */
  notePickupRequest(objId: number): void {
    this.pendingPickupObjIds.push(objId)
  }

  /**
   * t103（t96 §2.1）：拾取动作 overlay 计时推进（由 stepDungeon 开头每 tick 调用；纯表现层，不改 pMotion/输入/移动/攻击）。
   * 非循环：`pPickupAnimMs` 从 0 累加到 `pPickupAnimTotalMs`（=GetItem.ani totalMs：150/200），到达即结束并回原状态。
   */
  tickPickupAnim(dtMs: number): void {
    if (!this.pPickupAnimActive) return
    this.pPickupAnimMs += dtMs
    if (this.pPickupAnimMs >= this.pPickupAnimTotalMs) {
      this.pPickupAnimActive = false
      this.pPickupAnimMs = 0
      this.pPickupAnimTotalMs = 0
    }
  }

  /**
   * t98（GAP-PICK-02）：1:46 失败回包 → 复位对应掉落的 pickedSent=false（可再次拾取；服务端失败保留地面掉落）。
   * 传 objId 则精准复位该对象；不传则取在途队列队首（最近一次尚未成功的请求，FIFO）。已被 0:39 成功移除/换房清空的
   * 对象不在 drops 中 → 跳过。返回是否实际复位了某个掉落的 pickedSent。
   */
  resetPickup(objId?: number): boolean {
    while (this.pendingPickupObjIds.length > 0) {
      let id: number | undefined
      if (objId !== undefined) {
        const i = this.pendingPickupObjIds.indexOf(objId)
        if (i < 0) return false
        this.pendingPickupObjIds.splice(i, 1)
        id = objId
      } else {
        id = this.pendingPickupObjIds.shift() as number
      }
      const d = this.drops.find((x) => x.objId === id)
      if (!d) continue // 已不在本房间地面（成功/换房清空）→ 跳过，继续取下一个
      if (d.pickedSent) {
        d.pickedSent = false
        return true
      }
      return false // 该 drop 本来就未标记发送 → 不再继续跳过后续请求
    }
    return false
  }

  /**
   * t98（GAP-PORTAL-04）：1:48 MOVE_MAP 失败回包 → 清理换房失败后的本地等待状态。
   * `checkOpenDoorPortal` 发送前已设 roomDoorCooldownTicks=60；失败时归 0，但设置 `doorRetryBlocked=true`，
   * 须先离开门触发区才允许再次发送（否则玩家站在门口每 tick 重发 1:48 → 每 tick 弹一次「无法换房」toast）。
   * a12Client.pendingRpcs 的 48 已在 1:48 回包 dispatch（a12Client.ts:810 clearRpcPending）清除，无需再清。
   * roomLoading 只用于换房成功后的 0:29 加载阶段（失败不会进入），保持不动。
   */
  onMoveMapFailed(): void {
    this.roomDoorCooldownTicks = 0
    this.doorRetryBlocked = true
  }

  onBossDiedRankReq(): void {
    this.clearPhase = 'boss_dying'
    const techRate = this.getTechHitRatePct()
    const rawScore = Math.max(
      2600,
      this.killCount * 420 + this.maxCombo * 185 + techRate * 42 - this.hitTakenCount * 140 + 3200,
    )
    let rankCode = 85
    this.computedRankIdx = 2
    if (rawScore >= 8000) { rankCode = 105; this.computedRankIdx = 0 }      // SSS
    else if (rawScore >= 6000) { rankCode = 95; this.computedRankIdx = 1 }  // SS
    else if (rawScore >= 4500) { rankCode = 85; this.computedRankIdx = 2 }  // S
    else if (rawScore >= 3000) { rankCode = 70; this.computedRankIdx = 3 }  // A
    else { rankCode = 55; this.computedRankIdx = 4 }                        // B
    this.client.sendPlayResult(rawScore, rankCode)
  }

  onDungeonClearReward(info: DungeonClearInfo): void {
    this.clearInfo = info
    if (info.freeItemId > 0) {
      void this.tooltipEngine.loadItem(info.freeItemId)
      void this.catalog.getItemIcon(info.freeItemId)
    }
    this.clearPhase = 'summary'
    this.autoFlipTimerMs = 1500
    this.client.sendScoreScrollState()
  }

  enterCardFlipPhase(): void {
    if (this.clearPhase === 'cards') return
    this.clearPhase = 'cards'
    this.client.sendCardSelectRightState()
  }

  onCardState(st: CardSelectState): void {
    this.cardState = st
    if (st.goldItemId > 0) {
      void this.tooltipEngine.loadItem(st.goldItemId)
      void this.catalog.getItemIcon(st.goldItemId)
    }
  }

  onCharacterLiveState(alive: boolean, pctx: DungeonPlayerContext): void {
    this.pAlive = alive
    if (alive) {
      pctx.onModifyHpMp(pctx.hpMax, pctx.mpMax)
      this.invulnMs = this.profile.lineA.invuln.onCharacterLiveMs
    }
  }

  aliveMonsterCount(): number {
    let n = 0
    for (const m of this.monsters) {
      if (m.state !== 'dead' && m.hp > 0) n++
    }
    return n
  }

  /**
   * t139（CF-25）：连击杀伤率（PC 实测样本：0 击 → 0%、3 击 → 100%；其它连击数回退旧 web 公式，provisional）。
   * 旧实现 `Math.min(99, …)` 使 100% 永不可达 → 上限改 min(100)。
   */
  private getTechHitRatePct(): number {
    return resolveComboKillRatePct({
      comboCount: this.comboCount,
      totalHitsDealt: this.totalHitsDealt,
      bonusTechHits: this.bonusTechHits,
    }).pct
  }

  /** Live in-dungeon score rank index (0=SSS .. 8=F) matching bottom-right `评分` in native screenshots. */
  private getLiveRankIdx(): number {
    const res = resolveLiveRankIdx({
      comboCount: this.comboCount,
      totalHitsDealt: this.totalHitsDealt,
      bonusTechHits: this.bonusTechHits,
      killCount: this.killCount,
      maxCombo: this.maxCombo,
      hitTakenCount: this.hitTakenCount,
    })
    if (res.source === 'legacy-fallback' && res.pct > 0) {
      this.warnOnce(
        't139:combo-killrate-fallback',
        `[t139] 连击杀伤率/评分：连击数 ${this.comboCount} 不在 PC 实测样本（0/3 击）内 → 回退旧 web 公式（provisional，公式/阈值 [待证]；docs/verify/t139-impact-batch1.md §遗留）`,
      )
    }
    return res.idx
  }

  private getLearnedSkillLevel(skillId: number, pctx: DungeonPlayerContext): number {
    if (pctx.allSkillSlots) {
      for (const entry of pctx.allSkillSlots.values()) {
        if (entry.skillId === skillId && entry.level > 0) return entry.level
      }
    }
    for (const entry of pctx.quickSkills.values()) {
      if (entry.skillId === skillId && entry.level > 0) return entry.level
    }
    // Lv.30+ Launchers (growType === 2) inherently know Charge Laser Rifle (#41) & Subweapon Hit (#34)
    if ((pctx.selfJob === 2 || pctx.selfJob === 5) && pctx.selfGrowType === 2) {
      if (skillId === 41 && pctx.selfLevel >= 25) return 1
      if (skillId === 34 && pctx.selfLevel >= 18) return 1
    }
    return 0
  }

  // ============================================================================
  // Fixed 60Hz Dungeon Logic Step
  // ============================================================================
  stepDungeon(dtMs: number, snap: FrameInputSnapshot, pctx: DungeonPlayerContext): void {
    // t139（CF-27）：每 tick 清空命中火花限流集合（每怪每 tick 最多 1 个默认命中火花）。
    this.hitFxTickMobs.clear()
    if (this.titleBannerMs > 0) this.titleBannerMs = Math.max(0, this.titleBannerMs - dtMs)
    // t103（t96 §2.1）：自机拾取动作 overlay 计时（表现层；不改 pMotion/输入/移动/攻击；播完自动回原状态）。
    this.tickPickupAnim(dtMs)
    if (this.roomDoorCooldownTicks > 0) this.roomDoorCooldownTicks--
    if (this.invulnMs > 0) this.invulnMs = Math.max(0, this.invulnMs - dtMs)
    if (this.skillCalloutMs > 0) this.skillCalloutMs = Math.max(0, this.skillCalloutMs - dtMs)
    if (this.shakeMs > 0) this.shakeMs = Math.max(0, this.shakeMs - dtMs)
    if (this.miracleVisionMs > 0) {
      this.miracleVisionMs = Math.max(0, this.miracleVisionMs - dtMs)
      this.auraSparkTimerMs -= dtMs
      if (this.auraSparkTimerMs <= 0) {
        this.auraSparkTimerMs = 110
        this.auraSparks.push({
          ox: Math.round((Math.random() - 0.5) * 52),
          oy: -Math.round(8 + Math.random() * 44),
          lifeMs: 520,
        })
      }
    }
    for (let i = this.auraSparks.length - 1; i >= 0; i--) {
      this.auraSparks[i].oy -= 0.65
      this.auraSparks[i].lifeMs -= dtMs
      if (this.auraSparks[i].lifeMs <= 0) this.auraSparks.splice(i, 1)
    }

    for (const [sid, rem] of this.skillCooldownsMs.entries()) {
      if (rem <= dtMs) this.skillCooldownsMs.delete(sid)
      else this.skillCooldownsMs.set(sid, rem - dtMs)
    }

    // Clear Summary -> 4-Card Flip transition & Card Hotkeys 1..8 (matching `reward.img #82`!)
    if (this.clearPhase === 'summary') {
      this.autoFlipTimerMs -= dtMs
      if (this.autoFlipTimerMs <= 0 || snap.justPressedCodes.has('Space') || snap.justPressedCodes.has('Enter')) {
        this.enterCardFlipPhase()
      }
    } else if (this.clearPhase === 'cards') {
      for (let i = 0; i < 4; i++) {
        if (snap.justPressedCodes.has(`Digit${i + 1}`) && this.cardState.freeIdx === 0xff) {
          this.client.sendSelectCard(0, i)
        }
        if (
          snap.justPressedCodes.has(`Digit${i + 5}`) &&
          this.cardState.goldIdx === 0xff &&
          pctx.gold >= (this.clearInfo?.goldCardCost ?? 0)
        ) {
          this.client.sendSelectCard(1, i)
        }
      }
    }

    // Advance PVF .ani VFX, Laser Beams, Projectiles & Floating Damage Numbers
    for (let i = this.aniVfxs.length - 1; i >= 0; i--) {
      const vfx = this.aniVfxs[i]
      vfx.elapsedMs += dtMs
      // t137：`.ani` 帧 sound（tag 0x10 PLAY_SOUND → AniFrameDef.sound）逐帧触发：
      // 进入「带 sound 的帧」时播一次；同一帧停留多 tick 不重复（每个 ani 记上次已触发帧键 `frameIdx:sound`）。
      // [待证] 帧内精确触发时刻（帧起点/延迟）未动态实测；动画未缓存时跳过（下 tick 缓存后可从当前帧起播）。
      if (!vfx.soundKeys) vfx.soundKeys = {}
      for (const aniPath of vfx.anis) {
        const ani = this.res.getCachedAni(aniPath)
        if (!ani) continue
        const sampled = sampleAniFrame(ani, vfx.elapsedMs)
        const snd = sampled?.frame.sound
        if (!sampled || !snd) continue
        const key = `${sampled.frameIdx}:${snd}`
        if (vfx.soundKeys[aniPath] === key) continue
        vfx.soundKeys[aniPath] = key
        void this.audio.playSfxTag(snd)
      }
      if (vfx.elapsedMs >= vfx.maxLifeMs) this.aniVfxs.splice(i, 1)
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].elapsedMs += dtMs
      if (this.beams[i].elapsedMs >= this.beams[i].maxLifeMs) this.beams.splice(i, 1)
    }
    for (let i = this.dmgTexts.length - 1; i >= 0; i--) {
      this.dmgTexts[i].y -= 0.48
      this.dmgTexts[i].lifeMs -= dtMs
      if (this.dmgTexts[i].lifeMs <= 0) this.dmgTexts.splice(i, 1)
    }
    for (const br of this.breakables) {
      if (br.state !== 'intact') {
        br.stateMs += dtMs
        if (br.state === 'shaking' && br.stateMs >= 420) {
          br.state = 'intact'
          br.stateMs = 0
        }
      }
    }

    // Bounce ground drops & auto-pickup gold on touch
    for (const d of this.drops) {
      if (d.z > 0 || d.vz !== 0) {
        d.z += d.vz
        // 掉落物重力：profile lineA.droppedItemGravityPxPerSecSq（provisional：旧 0.55 px/tick² ×60²=1980 px/s²），
        // 以 px/s² × dtSec / tickHz 换算回 px/tick²（dtSec≈1/60 时等价 0.55）；d.z/d.vz 仍为 px/tick 单位（掉落物数据化归 t20）。
        d.vz -= (this.profile.lineA.droppedItemGravityPxPerSecSq.value * (dtMs / 1000)) / this.profile.tickHz
        if (d.z <= 0) { d.z = 0; d.vz = 0 }
      }
      if (!d.pickedSent && d.itemId === 0 && this.pAlive && Math.hypot(d.x - this.px, d.y - this.py) <= 44) {
        d.pickedSent = true
        this.notePickupRequest(d.objId)
        this.client.sendGetItem(d.objId, d.x, d.y)
      }
    }

    // Step live PVF projectiles (bullets, Steyr sticky warhead, Quantum reticle/missile, Stinger cluster, Satellite beams)
    this.stepProjectiles(dtMs, snap, pctx)

    if (this.hitstopTicks > 0) {
      this.hitstopTicks--
      return
    }

    if (this.comboExpireMs > 0) {
      this.comboExpireMs -= dtMs
      if (this.comboExpireMs <= 0) this.comboCount = 0
    }
    if (this.comboResetMs > 0) {
      this.comboResetMs -= dtMs
      if (this.comboResetMs <= 0) this.comboStep = 0
    }

    if (this.roomLoading || !this.roomMap) return

    // t49：玩家 .chr 尺寸（[width] 40/10 → halfW 20/halfH 5）；job 元数据由 pvfCatalog.jobs 提供（.chr 解析）。
    {
      const jm = this.catalog.jobs.get(pctx.selfJob)
      this.pChrDims = jm ? { width: jm.width, depth: jm.depth } : null
    }

    if (!this.pAlive) {
      if (snap.justPressedCodes.has('KeyC') && pctx.coins > 0) {
        this.client.sendUseCoin(pctx.selfActorId)
      }
      return
    }

    // t49：玩家受击硬直（provisional：硬直时长取 computeHitReaction 的 delay、击退初速取 hit.knockbackDefault，
    // 减速度 -1000×speed/delay 的整数截断；PC 端玩家受击公式未定位）。硬直期间不响应技能/普攻/移动/跳跃/道具，
    // 仅推进击退位移（integrateKnockbackVx 线性减速 + moveWithinRoom 边界钳制）、怪物 AI 与相机。
    if (this.pHitstunMs > 0) {
      const hurtDtSec = dtMs / 1000
      this.pHitstunMs = Math.max(0, this.pHitstunMs - dtMs)
      // 受击硬直期间仍走垂直物理（半隐式 Euler，与正常跳跃同一公式），避免腾空被击后卡在空中。
      if (this.pz > 0 || this.pvz !== 0) {
        this.pvz -= this.profile.physics.gravity * hurtDtSec
        this.pz += this.pvz * hurtDtSec
        if (this.pz <= 0) {
          this.pz = 0
          this.pvz = 0
          this.pDashJump = false
        }
      }
      if (this.pHurtVx !== 0) {
        this.moveWithinRoom(this.pHurtVx * hurtDtSec, 0)
        const kst = integrateKnockbackVx(this.pHurtVx, this.pHurtAccel, hurtDtSec)
        this.pHurtVx = kst.vx
        if (kst.done) {
          this.pHurtVx = 0
          this.pHurtAccel = 0
        }
      }
      if (this.pHitstunMs <= 0) {
        this.pHurtVx = 0
        this.pHurtAccel = 0
        // 硬直结束回到待机（若期间被击倒/死亡由 !pAlive 分支处理）；t66/A-11：down 动作同样在硬直结束回 stay
        if (this.pMotion === 'damage1' || this.pMotion === 'damage2' || this.pMotion === 'down') {
          this.pMotion = 'stay'
          this.pMotionMs = 0
        }
      }
      this.stepMonsters(dtMs, pctx)
      this.updateCamera()
      return
    }

    // Apply heavy-weapon firing recoil slide
    if (Math.abs(this.recoilVx) > 0.1) {
      this.moveWithinRoom(this.recoilVx, 0)
      this.recoilVx *= 0.82
      if (Math.abs(this.recoilVx) <= 0.1) this.recoilVx = 0
    }

    // Consumable Quickslots 1..6 (Digit1..Digit6 -> bag slots 3..8, active during fighting)
    // t62（B-06，P0）：1:47 是成功权威（t8 §2.2：收成功后客户端才执行 PVF 效果）——按下只发送请求，
    // **不**在本地预加 HP/MP、不预飘字（失败无需回滚/不会白回血）；恢复在 main.ts 的 onStackableUsed
    // 收到 1:47 成功 ack 后由 applyStackableAck 应用（PVF stackable 数值；缺失显式回退 35% 并告警）。
    if (this.clearPhase === 'fighting') {
      for (let i = 0; i < 6; i++) {
        if (snap.justPressedCodes.has(`Digit${i + 1}`)) {
          const bSlot = 3 + i
          const cell = pctx.bagItems.get(bSlot)
          if (cell) {
            // t62（E-13）：发送前预热 PVF stackable 使用效果（t61 catalog.loadStackable），使 1:47 成功 ack 到达时数值就绪；
            // 未就绪时 ack 端走显式回退 35% + 告警。测试桩可能未提供该方法 → 防御性调用（不影响发送）。
            const stk = this.catalog as unknown as { loadStackable?: (itemId: number) => Promise<unknown> }
            if (typeof stk.loadStackable === 'function' && cell.itemId > 0) void stk.loadStackable(cell.itemId)
            this.client.sendUseStackable(bSlot, 0)
          }
        }
      }
    }

    // Jump physics (C key) & Backstep (↓ + C if #169 learned)
    // 线 A：单位统一 px/s（pvz 起跳初速 = [jump power] 430 provisional；重力 = profile.physics.gravity=1500
    // px/s²，半隐式 Euler：vz -= g*dt; z += vz*dt，与 core/sim 同序；积分次序待 t4 校准）。
    const prof = this.profile
    const dtSec = dtMs / 1000
    if (snap.justPressedCodes.has('KeyC') && this.pz === 0 && !this.activeAction) {
      if ((snap.mask & INPUT.DOWN) !== 0 && this.getLearnedSkillLevel(169, pctx) > 0) {
        const dir = this.pFacingLeft ? -1 : 1
        // 后跳（技能 #169）：provisional 旧值（recoilVx 仍按 px/tick 由技能区消费；pvz 为 px/s）
        this.recoilVx = -dir * prof.lineA.backstep.recoilVxPerTick
        this.pvz = prof.lineA.backstep.vzPerTick * prof.tickHz
        this.pMotion = 'jump'
      } else {
        const jp = pctx.selfJumpPower
        // t137：玩家跳跃（C 键起跳）→ 职业 jump 标签（SM_JUMP / FT_JUMP / GN_JUMP / WZ_JUMP / PR_JUMP / FG_JUMP / MF_JUMP；
        // 暗夜使者无 TF_JUMP 标签 → 不播）。[待证] 精确触发帧（起跳瞬间）未动态实测。
        this.playPlayerSfx(pctx.selfJob, 'jump')
        this.pvz = prof.physics.jumpVzFromPvf && jp && jp > 0 ? jp : prof.lineA.jumpVzFallbackPxPerSec.value
        // 冲刺跳：起跳瞬间按住 DASH（或处于 dash 状态）→ 空中 X=dashJumpX、Y=0（t1 §3.2）
        this.pDashJump = this.pDashing || (snap.mask & INPUT.DASH) !== 0
      }
    }
    if (this.pz > 0 || this.pvz !== 0) {
      this.pvz -= prof.physics.gravity * dtSec
      this.pz += this.pvz * dtSec
      if (this.pz <= 0) {
        this.pz = 0
        this.pvz = 0
        this.pDashJump = false
      }
    }

    // Skill Hotkeys: A S D F G H (0..5), F1..F6 (216..221), and Z
    // Cancelable during normal_shot / dash_attack (authentic `强制` cancel passive feel!)
    const canCastSkill =
      this.clearPhase === 'fighting' &&
      (!this.activeAction || this.activeAction.kind === 'normal_shot' || this.activeAction.kind === 'dash_attack')
    if (canCastSkill) {
      const aCodes = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH']
      for (let i = 0; i < 6; i++) {
        if (snap.justPressedCodes.has(aCodes[i])) {
          const sk = pctx.quickSkills.get(i)
          if (sk) this.castPlayerSkill(sk.skillId, sk.level, aCodes[i], pctx)
          break
        }
      }
      for (let i = 0; i < 6; i++) {
        const fCode = `F${i + 1}`
        if (snap.justPressedCodes.has(fCode)) {
          const sk = pctx.quickSkills.get(216 + i)
          if (sk) this.castPlayerSkill(sk.skillId, sk.level, fCode, pctx)
          break
        }
      }
      if (snap.justPressedCodes.has('KeyZ')) {
        const firstSk =
          pctx.quickSkills.get(0) ??
          Array.from(pctx.quickSkills.values())[0] ??
          { skillId: pctx.selfJob === 2 || pctx.selfJob === 5 ? 4 : 1, level: 1, icon: null }
        this.castPlayerSkill(firstSk.skillId, firstSk.level, 'KeyZ', pctx)
      }
    }

    // X key: Pick up nearest ground item if standing on it, else Normal Shot / Aerial Shot / Dash Tackle!
    if (this.clearPhase === 'fighting' && snap.justPressedCodes.has('KeyX')) {
      const nearDrop = this.pz === 0 && !this.activeAction ? this.findNearestItemDrop(54) : null
      if (nearDrop) {
        nearDrop.pickedSent = true
        this.notePickupRequest(nearDrop.objId)
        this.client.sendGetItem(nearDrop.objId, nearDrop.x, nearDrop.y)
      } else if (
        !this.activeAction ||
        (this.activeAction.kind === 'normal_shot' &&
          this.activeAction.phaseMs >= (this.profile.lineA.playerCombo?.reattackThresholdMs ?? PLAYER_COMBO_REATTACK_THRESHOLD_MS))
      ) {
        this.performNormalAttack(pctx)
      }
    }

    // Step Active Multi-Phase Skill / Hold-to-Charge / Spray / Grab Action
    if (this.activeAction) {
      this.stepActiveSkillAction(dtMs, snap, pctx)
    }

    // t49：空中跳跃普攻动作（jumpAttack）按攻速缩放时钟推进（墙钟 remainMs 递减）；落地即结束。
    if (this.jumpAttack) {
      if (this.pz <= 0) {
        this.jumpAttack = null
      } else {
        // t52（BF-R1-02）：jumpAttack.remainMs 与 pMotionMs 同一缩放时钟（原 dtMs 墙钟 → 850 攻速剑士 300ms 清空，应 353ms）。
        this.jumpAttack.remainMs -= scaledStepMs(dtMs, this.jumpAttack.actionScale)
        if (this.jumpAttack.remainMs <= 0) this.jumpAttack = null
      }
    }

    // Player 2.5D movement (allowed when idle, mid-air, OR walking with Flame Pillar `#36`!)
    const mask = snap.mask
    let dx = 0
    let dy = 0
    if (mask & INPUT.LEFT) dx -= 1
    if (mask & INPUT.RIGHT) dx += 1
    if (mask & INPUT.UP) dy -= 1
    if (mask & INPUT.DOWN) dy += 1

    const actionWalk = this.activeAction?.allowWalk ?? false
    const steeringQuantum = this.projectiles.some((p) => p.kind === 'quantum_reticle')
    const canMove = (!this.activeAction && !steeringQuantum) || (this.pz > 0 && !this.activeAction) || actionWalk

    if (canMove && (dx !== 0 || dy !== 0)) {
      if (!actionWalk) {
        if (dx < 0) this.pFacingLeft = true
        else if (dx > 0) this.pFacingLeft = false
      }
      const isDash = !actionWalk && (mask & INPUT.DASH) !== 0
      this.pDashing = isDash
      // 线 A（MOVE-01..06）：PC 表（walk 143/119/114/95、dash 286/238/136/114、斜向按轴取表）来自 profile；
      // 两段缩放 = 层 A getMoveSpeedRate(axis)（25 槽默认空→1.0，不 clamp）× 层 B 属性千分比 s=attr*0.001
      // （attr 来自 0:2 属性包原值 850 → 0.85；未收到 true 前不启用倍率；/85 与旧 clamp 作废）。
      const attrScale = moveAttrScale(pctx.selfMoveSpeed, prof.movement.speedRateScale) * (actionWalk ? prof.lineA.actionWalkSpeedFactor : 1.0)
      const rate0 = getMoveSpeedRate(null, 0)
      const rate1 = getMoveSpeedRate(null, 1)
      const mode = this.pz > 0 ? (this.pDashJump ? 'dashJump' : 'air') : isDash ? 'dash' : 'walk'
      const vel = computeMoveVelocity(prof, { dx, dy, mode }, rate0, rate1, attrScale)
      // px/s → px/tick（60Hz：moveWithinRoom 仍按每步位移）
      this.moveWithinRoom(vel.vx * dtSec, vel.vy * dtSec)
      if (!this.activeAction) {
        if (this.jumpAttack && this.pz > 0) {
          // 空中跳跃普攻：保持 jumpattack 动作，动作时钟按攻速缩放（帧采样时钟同步）
          this.pMotion = 'jumpattack'
          this.pMotionMs += scaledStepMs(dtMs, this.jumpAttack.actionScale)
        } else {
          this.pMotion = this.pz > 0 ? 'jump' : isDash ? 'dash' : 'move'
          this.pMotionMs += dtMs
        }
      }
    } else {
      this.pDashing = false
      if (!this.activeAction) {
        if (this.jumpAttack && this.pz > 0) {
          this.pMotion = 'jumpattack'
          this.pMotionMs += scaledStepMs(dtMs, this.jumpAttack.actionScale)
        } else {
          this.pMotion = this.pz > 0 ? 'jump' : 'stay'
          this.pMotionMs += dtMs
        }
      }
    }

    // t49：跳跃普攻帧级判定（pMotionMs 已在移动段按攻速缩放推进；.ani 0x0F 帧框 + sampleFrameBoxes）。
    if (this.jumpAttack && this.jumpAttack.melee && this.pz > 0) {
      this.stepMeleeFrameHitFor(this.jumpAttack.melee, 'jumpattack', this.pMotionMs, pctx)
    }

    // Step Monster AI & Physics
    this.stepMonsters(dtMs, pctx)

    // Check Open Room Gate Transition (`1:48 MOVE_MAP`) when room is cleared!
    if (
      this.clearPhase === 'fighting' &&
      this.roomDoorCooldownTicks <= 0 &&
      this.aliveMonsterCount() === 0 &&
      this.pz === 0 &&
      !this.activeAction
    ) {
      this.checkOpenDoorPortal()
    }

    this.updateCamera()
  }

  /** 怪物受击水平位移 + 撞房间 X 边界时按 X 轴水平反弹 trunc(vx×-0.2)（线 A，t1 §7，provisional 触发条件）。 */
  private moveMonsterX(m: LiveMonster, dx: number): void {
    const wr = this.roomMap?.walkRects[0]
    const rMinX = wr ? wr.x + 18 : 24
    const rMaxX = wr ? wr.x + wr.w - 18 : (this.roomMap?.width ?? 896) - 24
    const nx = m.x + dx
    if (nx < rMinX) {
      m.x = rMinX
      if (m.vx < 0) {
        m.vx = bounceHorizontal(m.vx, this.profile.hit.bounceFactor)
        m.knockbackAccel = -m.knockbackAccel
      }
    } else if (nx > rMaxX) {
      m.x = rMaxX
      if (m.vx > 0) {
        m.vx = bounceHorizontal(m.vx, this.profile.hit.bounceFactor)
        m.knockbackAccel = -m.knockbackAccel
      }
    } else {
      m.x = nx
    }
  }

  private moveWithinRoom(vx: number, vy: number): void {
    const map = this.roomMap
    if (!map) return
    const wr = map.walkRects[0]
    const minX = wr ? wr.x + 12 : 20
    const maxX = wr ? wr.x + wr.w - 12 : map.width - 20
    const minY = wr ? wr.y : 144
    const maxY = wr ? wr.y + wr.h : 348
    this.px = Math.max(minX, Math.min(maxX, this.px + vx))
    this.py = Math.max(minY, Math.min(maxY, this.py + vy))
  }

  private findNearestItemDrop(radius: number): LiveGroundDrop | null {
    let best: LiveGroundDrop | null = null
    let bestD = radius
    for (const d of this.drops) {
      if (d.pickedSent) continue
      const dist = Math.hypot(d.x - this.px, (d.y - this.py) * 1.4)
      if (dist < bestD) {
        bestD = dist
        best = d
      }
    }
    return best
  }

  // ============================================================================
  // 100% PVF-Driven Normal Attack, Heavy Weapons (`蓄力` / Spray / Grab) & Projectiles
  // ============================================================================
  private resolveGunnerBulletAssets(pctx: DungeonPlayerContext, shotMode: 'up' | 'down' | 'jump'): {
    muzzleAni: string
    bulletAni: string
    speed: number
    rangePx: number
    pierce: number
  } {
    const wk = pctx.selfRig?.weaponKey || 'hcan'
    if (wk.includes('hcan')) {
      return {
        muzzleAni:
          shotMode === 'jump'
            ? 'character/gunner/effect/animation/shooteffect/jumphandcannon.ani'
            : shotMode === 'down'
              ? 'character/gunner/effect/animation/shooteffect/downhandcannon.ani'
              : 'character/gunner/effect/animation/shooteffect/uphandcannon.ani',
        bulletAni:
          shotMode === 'jump'
            ? 'passiveobject/character/gunner/animation/jumpbullethandcannon.ani'
            : shotMode === 'down'
              ? 'passiveobject/character/gunner/animation/downbullethandcannon.ani'
              : 'passiveobject/character/gunner/animation/upbullethandcannon.ani',
        speed: 10.5,
        rangePx: 390,
        pierce: 3,
      }
    }
    if (wk.includes('musket')) {
      return {
        muzzleAni: 'character/gunner/effect/animation/shooteffect/upmusket.ani',
        bulletAni: 'passiveobject/character/gunner/animation/bulletmusket.ani',
        speed: 16.5,
        rangePx: 540,
        pierce: 2,
      }
    }
    if (wk.includes('bowgun')) {
      return {
        muzzleAni: 'character/gunner/effect/animation/shooteffect/upbowgun.ani',
        bulletAni: 'passiveobject/character/gunner/animation/bulletbowgun.ani',
        speed: 14.0,
        rangePx: 440,
        pierce: 1,
      }
    }
    return {
      muzzleAni: 'character/gunner/effect/animation/shooteffect/uppistol.ani',
      bulletAni: 'passiveobject/character/gunner/animation/bulletpistol.ani',
      speed: 15.0,
      rangePx: 470,
      pierce: 1,
    }
  }

  /** t49：取玩家 rig body 层某动作的 `.ani`（未就绪/未缓存 → undefined，并触发异步载入与动作预热）。 */
  private playerMotionAni(pctx: DungeonPlayerContext, motion: string): AniDef | undefined {
    const rig = pctx.selfRig
    if (!rig) return undefined
    const bodyLayer = rig.layers.find((l) => l.partType === 'body') ?? rig.layers[0]
    if (!bodyLayer) return undefined
    const stem = motion.toLowerCase().replace(/\.ani$/i, '')
    const aniPath = bodyLayer.anis[stem] ?? `${bodyLayer.layerDir}/${stem}.ani`
    const cached = this.res.getCachedAni(aniPath)
    if (!cached && !this.pendingAniReads.has(aniPath)) {
      this.pendingAniReads.add(aniPath)
      void this.res.readAnis([aniPath]).then(() => this.pendingAniReads.delete(aniPath)).catch(() => this.pendingAniReads.delete(aniPath))
    }
    return cached
  }

  /** t49：普攻/冲刺/跳跃动作时长（`.ani` 基时长 ÷ attack speed scale；未就绪回退旧值并告警去重）。 */
  /**
   * t138：表现表某段动作的真实时长（`.ani` 已缓存 → 非哨兵帧累计；未缓存 → 表内同值 fallbackMs）。
   * 供枪手技能 maxHoldMs 数据化时回退与测试断言使用（不改变判定/伤害）。
   */
  private skillPresentationDurationMs(pres: SkillPresentationEntry | undefined, seg: number): number | undefined {
    if (!pres) return undefined
    const ani = this.res.getCachedAni(pres.motionAnis[seg])
    const dur = aniActionDurationMs(ani)
    if (dur && dur.durationMs > 0) return dur.durationMs
    const fb = pres.fallbackMs[seg]
    return fb && fb > 0 ? fb : undefined
  }

  private basicAttackTiming(pctx: DungeonPlayerContext, motion: string, isGunner: boolean) {
    const ani = this.playerMotionAni(pctx, motion)
    const timing = resolveBasicAttackTiming({
      motion,
      ani,
      attackSpeed: pctx.selfAttackSpeed,
      weaponKey: pctx.selfRig?.weaponKey,
      isGunner,
    })
    for (const w of timing.warnings) this.warnOnce(`t49:${w}`, w)
    return timing
  }

  /** t49：冲刺/跳跃普攻 `.atk` 路径（character/<class>/attackinfo/<motion>.atk；AT 版走 atattackinfo）。 */
  private motionAttackAtkPath(pctx: DungeonPlayerContext, motion: 'dashattack' | 'jumpattack', isGunner: boolean): string {
    const ld = pctx.selfRig?.layers.find((l) => l.partType === 'body')?.layerDir ?? ''
    const JOB_INFO_DIR: Record<number, string> = {
      0: 'character/swordman/attackinfo',
      2: 'character/gunner/attackinfo',
      5: 'character/gunner/atattackinfo',
    }
    let dir = JOB_INFO_DIR[pctx.selfJob] ?? ''
    if (/\/atanimation$/i.test(ld)) dir = ld.replace(/atanimation$/i, 'atattackinfo')
    else if (/\/animation$/i.test(ld)) dir = ld.replace(/animation$/i, 'attackinfo')
    if (!dir && isGunner) dir = 'character/gunner/attackinfo'
    return dir ? `${dir}/${motion}.atk` : ''
  }

  /** t49：冲刺/跳跃普攻命中断言（`.atk` 就绪 → PVF；未就绪 → 显式回退并告警去重）。 */
  private motionAttackHit(pctx: DungeonPlayerContext, motion: 'dashattack' | 'jumpattack', isGunner: boolean) {
    const atkPath = this.motionAttackAtkPath(pctx, motion, isGunner)
    const atk = atkPath ? this.catalog.peekPvfAtk(atkPath) : null
    const hit = resolveMotionAttackHit({ motion, isGunner, atkPath, atk })
    for (const w of hit.warnings) this.warnOnce(`t49:${w}`, w)
    return hit
  }

  private performNormalAttack(pctx: DungeonPlayerContext): void {
    const isGunner = pctx.selfJob === 2 || pctx.selfJob === 5
    const dir: 1 | -1 = this.pFacingLeft ? -1 : 1
    // t137：普攻挥砍起手 → 职业 attack 标签（R_SM_ATK / R_WZ_ATK / R_FT_ATK；圣职者按连段 R_PR_ATK_01..03；
    // 枪手/女枪手/暗夜使者/男格斗无 R_XX_ATK 标签 → 不播）。[待证] 挥砍音精确起手帧未动态实测（t132 §7），
    // 此处挂「普攻动作创建」入口。comboStep 在此函数内于地面连段处递增，故预告段= (comboStep%3)+1。
    const nextComboStep = (this.comboStep % 3) + 1
    const playedClassSwing = this.playPlayerSfx(pctx.selfJob, 'attack', nextComboStep)
    // t147：`.chr [weapon wav]` 武器挥砍（A/B 按段号交替，[待证]）。与角色 R_*_ATK 的关系无证据：本实现取「角色标签为空才用武器挥砍」，
    // 不叠加（避免同一事件双音）；job6 暗夜使者 / job7 男格斗由此补上挥砍音；job2/5 枪手 `.chr` 12 块全空 → 仍无声（数据缺失，不猜）。
    if (!playedClassSwing) {
      const weaponSwing = this.weaponWavTag(pctx, 'swing', nextComboStep)
      if (weaponSwing) void this.audio.playSfxTag(weaponSwing)
    }
    // t66（B-04）：普攻攻击力自造下限（旧 45 + Level×18）已移除（t57 审计 B-04：无来源、托低属性角色）；取 max(physAtk, magAtk)。
    const baseAtk = Math.max(pctx.physAtk, pctx.magAtk)
    this.warnOnce(
      't66:attack-floor-removed:normal',
      '[t66/B-04] 普攻攻击力 baseAtk 自造下限（旧 45 + Level×18）已移除（t57 审计 B-04）；现取 max(physAtk, magAtk)',
    )

    // 1. Dash Slide Attack (`dashattack` + `dashattackdust1/2.ani`)
    if (this.pDashing && this.pz === 0) {
      this.pDashing = false
      this.recoilVx = dir * 5.2
      this.pMotion = 'dashattack'
      this.pMotionMs = 0
      // t49：动作时长 = dashattack `.ani` 总时长（排除哨兵帧）÷ attackSpeed scale；动作时钟缩放由 actionScale 实现。
      const dashTiming = this.basicAttackTiming(pctx, 'dashattack', isGunner)
      const dashAni = this.playerMotionAni(pctx, 'dashattack')
      const dashHasFrameBoxes = (dashAni?.frames ?? []).some((f) => (f.attackBoxes?.length ?? 0) > 0)
      this.activeAction = {
        kind: 'dash_attack',
        skillId: 0,
        level: 1,
        holdKey: 'KeyX',
        phase: 'fire',
        phaseMs: 0,
        chargeMs: 0,
        fullChargeMs: 0,
        maxHoldMs: dashTiming.baseMs,
        actionScale: dashTiming.attackScale,
        canCharge: false,
        allowWalk: false,
        aimUp: false,
        isBoostFlame: false,
        baseDamage: Math.round(baseAtk * 1.25),
        tickAccumMs: 0,
        shotsFired: 0,
        grabTarget: null,
        underAnis: [],
        overAnis: isGunner ? ['character/gunner/effect/animation/dashattackdust1.ani'] : [],
      }
      if (dashHasFrameBoxes) {
        // t49：`.ani` 有 0x0F 帧框 → 帧级判定（命中点在帧框出现时刻，随攻速同步）；参数取 dashattack `.atk`（未就绪显式回退并告警）。
        const hit = this.motionAttackHit(pctx, 'dashattack', isGunner)
        const dmg = composeBasicAttackDamageTs(baseAtk, 1.25, hit.damageBonus)
        this.activeAction.melee = {
          damage: dmg,
          reaction: hit.reaction,
          liftUpPxPerSec: hit.liftUpPxPerSec,
          damageBonus: hit.damageBonus,
          pushAside: hit.pushAside,
          source: hit.source === 'atk' ? 'atk' : 'fallback',
          hitMobs: new Set<number>(),
          fellBack: hit.source === 'fallback',
          // t137：冲刺普攻 `.atk [hit wav]`（命中时播；空则不播）；t147：空 → `.chr [weapon wav]` 命中标签回退
          hitWav: this.attackHitWav(hit.atkPath, pctx, nextComboStep),
          // `.ani` 缓存失效（异步加载窗口）时用旧一次性矩形近似（局部框；provisional）
          fallbackBox: { x: -12, y: -34, z: this.profile.lineA.hitboxes.playerAttackZMin, w: 108, h: 68, d: this.profile.lineA.hitboxes.playerAttackDepth },
        }
      } else {
        // `.ani` 未就绪/无 0x0F 帧框：保留旧一次性矩形（provisional；不与帧级判定混用，避免双重命中）。
        this.activeAction.melee = undefined
        this.warnOnce('t66:skill-rect:dashattack', '[t66/B-07] 矩形命中判定回退（冲刺普攻 dashattack 矩形回退）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
        this.applyHitboxDamage(
          this.px + (dir > 0 ? -12 : -96),
          this.px + (dir > 0 ? 96 : 12),
          this.py - 34,
          this.py + 34,
          Math.round(baseAtk * 1.25),
          22,
          3.8,
          'down',
          pctx,
        )
      }
      return
    }

    // 2. Aerial Jump Attack (`jumpattack`)
    if (this.pz > 0) {
      this.pMotion = 'jumpattack'
      this.pMotionMs = 0
      // t49：跳跃普攻动作时长 = jumpattack `.ani` 非哨兵总时长（剑士 300ms / 枪手 100ms）÷ attackSpeed scale。
      // 不建 activeAction（保持空中可移动的旧手感）：独立 jumpAttack 状态推进缩放时钟与帧级判定。
      const jumpTiming = this.basicAttackTiming(pctx, 'jumpattack', isGunner)
      const jumpAni = this.playerMotionAni(pctx, 'jumpattack')
      const jumpHasFrameBoxes = (jumpAni?.frames ?? []).some((f) => (f.attackBoxes?.length ?? 0) > 0)
      if (isGunner) {
        // 枪手 jumpattack.ani 无 0x0F 帧框（实测 0 框）→ 保留子弹路径（provisional：无帧框可作帧级）。
        // t55（D）：子弹命中参数改读 `.atk`（character/<class>/attackinfo/jumpattack.atk：down / lift up 0 / damage bonus 10 / push aside 100，
        // 未就绪显式回退 MOTION_ATTACK_FALLBACKS.jumpattack.gunner 并告警）；旧硬编码 damage×1.15 / knockback 16 / launchVz 2.2 / reaction damage 移除。
        this.jumpAttack = { remainMs: jumpTiming.baseMs, actionScale: jumpTiming.attackScale, melee: null }
        this.warnOnce(
          't55:jump:gunner-bullet',
          '[t55] 枪手跳跃普攻 jumpattack.ani 无 0x0F 帧框：保留子弹路径（provisional）；命中参数改由 .atk jumpattack.atk 数据化（原 damage×1.15/knockback16/launchVz2.2/reaction damage 硬编码已移除）',
        )
        const jHit = this.motionAttackHit(pctx, 'jumpattack', isGunner)
        const jDmg = composeBasicAttackDamageTs(baseAtk, 1.15, jHit.damageBonus)
        const jReaction: 'damage' | 'down' | 'none' = jHit.reaction === 'damage except human' ? 'damage' : jHit.reaction
        const bSpec = this.resolveGunnerBulletAssets(pctx, 'jump')
        this.pvz = Math.max(this.pvz, 2.5 * this.profile.tickHz) // Hand Cannon aerial recoil（旧 2.5 px/tick → px/s，技能表现参数）
        this.recoilVx = -dir * 1.6
        this.aniVfxs.push({
          anis: [bSpec.muzzleAni],
          x: this.px,
          y: this.py,
          z: this.pz,
          flipX: this.pFacingLeft,
          elapsedMs: 0,
          maxLifeMs: 220,
          followPlayer: true,
        })
        this.projectiles.push({
          kind: 'bullet',
          anis: [bSpec.bulletAni],
          x: this.px + dir * 42,
          y: this.py,
          z: Math.max(12, this.pz + 42),
          vx: dir * bSpec.speed * 0.86,
          vy: 0,
          vz: -4.6,
          dir,
          elapsedMs: 0,
          maxLifeMs: 420,
          damage: jDmg,
          knockbackX: jHit.pushAside,
          launchVz: 0,
          // t55（D）：.atk [lift up] px/s（枪手 jumpattack.atk 为 0）；damageSingleMonster 内 ×liftUpVz.scale 一次
          launchPxPerSec: jHit.liftUpPxPerSec,
        reaction: jReaction,
        atkSource: jHit.source,
        // t137：跳跃普攻子弹 `.atk [hit wav]`；t147：空 → `.chr [weapon wav]` 命中标签回退（枪手块全空 → ''）
        hitWav: this.attackHitWav(jHit.atkPath, pctx, nextComboStep),
        pierceLeft: bSpec.pierce,
          hitMobIds: new Set(),
        })
      } else if (jumpHasFrameBoxes) {
        // t49：.ani 有 0x0F 帧框 → 帧级判定（jumpattack `.atk`；未就绪显式回退并告警）。
        const hit = this.motionAttackHit(pctx, 'jumpattack', isGunner)
        const dmg = composeBasicAttackDamageTs(baseAtk, 1.2, hit.damageBonus)
        this.jumpAttack = {
          remainMs: jumpTiming.baseMs,
          actionScale: jumpTiming.attackScale,
          melee: {
            damage: dmg,
            reaction: hit.reaction,
            liftUpPxPerSec: hit.liftUpPxPerSec,
            damageBonus: hit.damageBonus,
            pushAside: hit.pushAside,
            source: hit.source === 'atk' ? 'atk' : 'fallback',
            hitMobs: new Set<number>(),
            fellBack: hit.source === 'fallback',
            // t137：跳跃普攻近战 `.atk [hit wav]`；t147：空 → `.chr [weapon wav]` 命中标签回退
            hitWav: this.attackHitWav(hit.atkPath, pctx, nextComboStep),
            fallbackBox: { x: -16, y: -38, z: this.profile.lineA.hitboxes.playerAttackZMin, w: 126, h: 76, d: this.profile.lineA.hitboxes.playerAttackDepth },
          },
        }
      } else {
        // `.ani` 未就绪/无 0x0F 帧框：保留旧一次性矩形（provisional；不与帧级判定混用）。
        this.jumpAttack = { remainMs: jumpTiming.baseMs, actionScale: jumpTiming.attackScale, melee: null }
        this.warnOnce('t66:skill-rect:jumpattack-swordman', '[t66/B-07] 矩形命中判定回退（剑士跳跃普攻 jumpattack 矩形回退）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
        this.applyHitboxDamage(
          this.px + (dir > 0 ? -16 : -110),
          this.px + (dir > 0 ? 110 : 16),
          this.py - 38,
          this.py + 38,
          Math.round(baseAtk * 1.2),
          16,
          0,
          'damage',
          pctx,
        )
      }
      return
    }

    // 3. Ground Combo (`attack1` -> `attack2` -> `attack1shootdown` / `attack3`)
    this.comboStep = (this.comboStep % 3) + 1
    const motion: PaperdollMotion =
      isGunner
        ? this.comboStep === 1
          ? 'attack1'
          : this.comboStep === 2
            ? 'attack2'
            : 'attack1shootdown'
        : this.comboStep === 1
          ? 'attack1'
          : this.comboStep === 2
            ? 'attack2'
            : 'attack3'
    this.pMotion = motion
    this.pMotionMs = 0

    const mult = this.comboStep === 3 ? 1.42 : this.comboStep === 2 ? 1.16 : 1.0
    // t49：地面连段动作时长 = 对应 `.ani` 非哨兵总时长（剑士 600/650/550ms；枪手 200/500/100ms）× 攻速缩放；
    // 动作时钟（phaseMs/pMotionMs）由 actionScale 同步缩放 → 帧采样时点与 `.ani` 帧序一致。
    const comboTiming = this.basicAttackTiming(pctx, String(motion), isGunner)
    // t52（BF-R1-03）：连段窗口 = 该段动作缩放后墙钟时长 + 输入容差（原固定 700ms：850 攻速 attack1 墙钟 706ms/attack2 765ms >
    // 700 → 动作未结束 comboStep 已被清零，自然节奏只能反复 attack1，连段 2/3 丢失）。
    // t102（t95 §5 B3 [待证]）：容差（旧 COMBO_RESET_GRACE_MS=250）经 profile lineA.playerCombo.resetGraceMs 覆盖；默认保持 250。
    const comboGraceMs = this.profile.lineA.playerCombo?.resetGraceMs ?? COMBO_RESET_GRACE_MS
    this.comboResetMs = resolveComboWindowMs(comboTiming.durationMs, comboGraceMs)
    this.warnOnce(
      't52:combo-window',
      `[t52] 普攻连段窗口按「动作墙钟时长(${comboTiming.durationMs}ms @攻速 ${pctx.selfAttackSpeed ?? '?'}‰) + ${resolveComboWindowMs(comboTiming.durationMs, comboGraceMs) - comboTiming.durationMs}ms 容差」联动（provisional：容差为输入缓冲占位；t102 profile lineA.playerCombo.resetGraceMs=${comboGraceMs}）`,
    )
    this.activeAction = {
      kind: 'normal_shot',
      skillId: 0,
      level: 1,
      holdKey: 'KeyX',
      phase: 'fire',
      phaseMs: 0,
      chargeMs: 0,
      fullChargeMs: 0,
      maxHoldMs: comboTiming.baseMs,
      actionScale: comboTiming.attackScale,
      canCharge: false,
      allowWalk: false,
      aimUp: false,
      isBoostFlame: false,
      baseDamage: Math.round(baseAtk * mult),
      tickAccumMs: 0,
      shotsFired: 1,
      grabTarget: null,
      underAnis: [],
      overAnis: [],
    }

    if (isGunner) {
      // 枪手普攻（线 A，R2-A2）：与剑士同一条数据路径——按 basicAttackAtkPath 读 PVF `.atk` 的
      // damageReaction / liftUp(px/s) / damageBonus / pushAside；未就绪时回退 profile lineA.attackFallbacks.gunner
      // 并去重告警。子弹命中进入 stepProjectiles → damageSingleMonster，参数与近战共用同一受击物理。
      const shotMode = this.comboStep === 3 ? 'down' : 'up'
      const bSpec = this.resolveGunnerBulletAssets(pctx, shotMode)
      const isHandCannon = (pctx.selfRig?.weaponKey || 'hcan').includes('hcan')
      if (isHandCannon) this.recoilVx = -dir * 1.4
      if (pctx.selfRig) void this.catalog.ensurePaperdollMotion(pctx.selfRig, motion)
      const key = this.comboStep === 3 ? 'attack3' : this.comboStep === 2 ? 'attack2' : 'attack1'
      const hit = this.basicAttackHitParams(pctx, key, true)
      // [damage bonus] 百分比乘区（t2 §2.4；Go 内核为加法简化式，合成公式统一归线 B/t20，docs §9#17）。
      const dmg = composeBasicAttackDamageTs(baseAtk, mult, hit.damageBonus)
      this.aniVfxs.push({
        anis: [bSpec.muzzleAni],
        x: this.px,
        y: this.py,
        z: 0,
        flipX: this.pFacingLeft,
        elapsedMs: 0,
        maxLifeMs: 220,
        followPlayer: true,
      })
      this.projectiles.push({
        kind: 'bullet',
        anis: [bSpec.bulletAni],
        x: this.px + dir * 48,
        y: this.py,
        z: shotMode === 'down' ? 28 : 54,
        vx: dir * bSpec.speed,
        vy: 0,
        vz: shotMode === 'down' ? -1.4 : 0,
        dir,
        elapsedMs: 0,
        maxLifeMs: Math.round((bSpec.rangePx / bSpec.speed) * 16.67),
        damage: dmg,
        // 子弹击退/浮空：.atk 的 [push aside] 记入待机（默认不参与 sub_5062F0 初速，Go 同；t83/round-7 F1：仅 profile 显式
        // lineA.pushAsidePolicy='legacy-go-times-3.6' 才用旧 Go 近似 |pushAside|×3.6，默认保持 reaction 初速）；
        // 初速统一取反应类（damage=800 / down=400 px/s）与 [lift up]×scale（px/s）；旧硬编码 3.8/down 已移除。
        knockbackX: hit.pushAside,
        launchVz: 0,
        // launchPxPerSec 为 px/s 原始 [lift up]（damageSingleMonster 内 ×liftUpVz.scale 一次）；旧字段 launchVz px/tick 仅技能保留。
        launchPxPerSec: hit.liftUpPxPerSec,
        reaction: hit.reaction === 'damage except human' ? 'damage' : hit.reaction,
        atkSource: hit.source,
        // t137：枪手普攻子弹 `.atk [hit wav]`（命中怪物时播）；t147：空 → `.chr [weapon wav]` 命中标签回退（枪手块全空 → ''）
        hitWav: this.attackHitWav(hit.atkPath, pctx, nextComboStep),
        pierceLeft: bSpec.pierce,
        hitMobIds: new Set(),
      })
    } else {
      // 剑士近战普攻（线 A，BOX-01/06 + R1-A2）：命中参数从 PVF `.atk` 读取（damageReaction → reaction、
      // [lift up] px/s、[damage bonus]、[push aside]）；未就绪时用 profile lineA.attackFallbacks（与 core.json 同值）
      // 并去重告警。不再有 comboStep 写死的 down/damage 与 4.4 px/tick。
      // 判定盒仍按 .ani 帧 delay_ms 逐帧取 0x0F attackBoxes（attack1/2 无 0x0F → profile fallback 表）。
      if (pctx.selfRig) void this.catalog.ensurePaperdollMotion(pctx.selfRig, motion)
      const key = this.comboStep === 3 ? 'attack3' : this.comboStep === 2 ? 'attack2' : 'attack1'
      const hit = this.basicAttackHitParams(pctx, key, false)
      // [damage bonus] 语义：PVF 百分比增量（t2 §2.4）；TS 伤害公式为 baseAtk×mult，故并入百分比乘区。
      // （Go 内核为 baseDmg + DamageBonus 的简化式，合成公式统一归线 B/t20；此处只保证字段被读取并进入。）
      const dmg = composeBasicAttackDamageTs(baseAtk, mult, hit.damageBonus)
      this.activeAction!.melee = {
        damage: dmg,
        reaction: hit.reaction,
        liftUpPxPerSec: hit.liftUpPxPerSec,
        damageBonus: hit.damageBonus,
        pushAside: hit.pushAside,
        source: hit.source,
        hitMobs: new Set<number>(),
        fellBack: hit.source === 'fallback',
        // t137：近战普攻 `.atk [hit wav]`（命中时播；剑士普攻 .atk 未写 hit wav → 空）；t147：空 → `.chr [weapon wav]` 命中标签回退
        hitWav: this.attackHitWav(hit.atkPath, pctx, nextComboStep),
      }
    }
  }

  /**
   * 普攻命中参数读取（线 A，R2-A2/R2-A3）：`.atk` 就绪 → PVF 数据（reaction/liftUp px/s/damageBonus/pushAside）；
   * 未就绪 → profile lineA.attackFallbacks（剑士顶层 attack1..3 / 枪手 gunner.attack1..3）并去重 console.warn。
   * 剑士与枪手共用；首击异步加载窗口（预载完成前）见 docs/impl/line-a-physics.md §9#20。
   */
  private basicAttackHitParams(pctx: DungeonPlayerContext, key: 'attack1' | 'attack2' | 'attack3', isGunner: boolean): BasicAttackHit {
    const atkPath = this.basicAttackAtkPath(pctx, key, isGunner)
    const atk = atkPath ? this.catalog.peekPvfAtk(atkPath) : null
    const hit = resolveBasicAttackHit({ key, isGunner, atkPath, atk, fallbacks: this.profile.lineA.attackFallbacks })
    if (hit.source === 'fallback') {
      const wkey = `atk-fallback:${hit.fbKey}:${atkPath || 'none'}`
      if (!this.warnedKeys.has(wkey)) {
        this.warnedKeys.add(wkey)
        console.warn(
          `[line-a] 普攻 ${key}${isGunner ? '（枪手）' : ''} 的 .atk 未就绪（${atkPath || '无路径'}）：显式回退 profile lineA.attackFallbacks.${hit.fbKey}（随后就绪即用 PVF 数据）`,
        )
      }
    }
    return hit
  }

  /**
   * 线 A（R2-A3）：进入副本/首次加载 rig 后预载普攻三段 `.atk`（hand cannon 第 3 段为 passiveobject 子弹 atk），
   * 关闭首击异步回退窗口。失败/不存在时保持回退路径（basicAttackHitParams 会告警一次）。
   */
  public async preloadBasicAttackAtks(pctx: DungeonPlayerContext): Promise<void> {
    const isGunner = pctx.selfJob === 2 || pctx.selfJob === 5
    const keys: Array<'attack1' | 'attack2' | 'attack3'> = ['attack1', 'attack2', 'attack3']
    await Promise.all(
      keys.map(async (k) => {
        const path = this.basicAttackAtkPath(pctx, k, isGunner)
        if (!path) return
        try {
          await this.catalog.loadPvfAtk(path)
        } catch {
          // 读取失败/不存在 → 保持回退（命中时 basicAttackHitParams 会告警一次）
        }
      }),
    )
    // t49：冲刺/跳跃普攻 `.atk`（dashattack/jumpattack）同期预载，关掉首次使用时的回退窗口。
    const extra: Array<'dashattack' | 'jumpattack'> = ['dashattack', 'jumpattack']
    await Promise.all(
      extra.map(async (k) => {
        const path = this.motionAttackAtkPath(pctx, k, isGunner)
        if (!path) return
        try {
          await this.catalog.loadPvfAtk(path)
        } catch {
          // 读取失败/不存在 → 命中时 motionAttackHit 走显式回退并告警一次
        }
      }),
    )
    // t52（BF-R1-04）：预载已学/快捷技能的 .skl 战斗规格（[casting time] 等），关闭读条首击「spec 未就绪丢读条」窗口。
    // 原名保留（调用点 main.onDungeonRoom 不改）；技能 spec 加载失败/不存在时不抛错，运行期仍按延迟等待 + 告警处理。
    const skillIds = new Set<number>()
    for (const sk of pctx.quickSkills.values()) if (sk && sk.skillId > 0) skillIds.add(sk.skillId)
    if (pctx.allSkillSlots) for (const sk of pctx.allSkillSlots.values()) if (sk && sk.skillId > 0) skillIds.add(sk.skillId)
    await Promise.all(
      Array.from(skillIds).map(async (id) => {
        try {
          await this.catalog.loadSkillCombatSpec(pctx.selfJob, id)
        } catch {
          // 读取失败 → 首击时 stepActiveSkillAction 等待并告警（t49:skill-spec-missing）
        }
      }),
    )
  }

  /**
   * 普攻三段 `.atk` 路径（线 A，R1-A2）：character/<class>/attackinfo/attackN.atk；
   * AT 版（神枪手(女) job 5、格斗家(男) job 7，aniDir 为 atanimation）→ atattackinfo。
   * 目录优先由纸娃娃 body 层的 layerDir（character/<class>/animation|atanimation）推导，缺 rig 时按 job 表回退。
   */
  private basicAttackAtkPath(pctx: DungeonPlayerContext, key: 'attack1' | 'attack2' | 'attack3', isGunner = pctx.selfJob === 2 || pctx.selfJob === 5): string {
    const ld = pctx.selfRig?.layers.find((l) => l.partType === 'body')?.layerDir ?? ''
    const wk = pctx.selfRig?.weaponKey ?? (isGunner ? 'hcan' : null)
    return basicAttackAtkPathFor(pctx.selfJob, ld, key, wk)
  }

  /** t137：取 `.atk` 的 [hit wav]（atkParser 已解析到 PvfAtkDef.hitWav；空=该 .atk 未写命中音，不播）。 */
  private atkHitWav(atkPath: string): string {
    if (!atkPath) return ''
    return this.catalog.peekPvfAtk(atkPath)?.hitWav ?? ''
  }

  /** t137/t147：播放玩家事件音效（职业映射见 data-pvf/playerAudioTags.ts；该职业无对应标签 → 不播，不猜）。返回是否真播了标签。 */
  private playPlayerSfx(job: number, event: PlayerAudioEvent, comboStep = 1): boolean {
    const tag = pickPlayerAudioTag(job, event, comboStep)
    if (!tag) return false
    void this.audio.playSfxTag(tag)
    return true
  }

  /** t147：`.chr [weapon wav]` 武器音标签（按 job + weaponKey + 段号选）；无 rig / 无数据 / 枪手空块 → ''。 */
  private weaponWavTag(pctx: DungeonPlayerContext, kind: 'swing' | 'hit', comboStep: number): string {
    const blocks = pctx.selfRig?.weaponWav
    if (!blocks || blocks.length === 0) return ''
    return pickWeaponWav(blocks, pctx.selfJob, pctx.selfRig?.weaponKey ?? '', comboStep, kind)
  }

  /**
   * t147：玩家普攻命中音——所用 `.atk [hit wav]` 非空优先；为空时回退 `.chr [weapon wav]` 的命中标签（不叠加，[待证]）。
   * 背景：剑士/格斗等普攻 `.atk` 的 hit wav 为空（t135 §1.4）→ 此前普攻命中无音；武器命中标签（A_HIT/B_HIT 按段号）补齐。
   */
  private attackHitWav(atkPath: string, pctx: DungeonPlayerContext, comboStep: number): string {
    const atkTag = this.atkHitWav(atkPath)
    if (atkTag) return atkTag
    return this.weaponWavTag(pctx, 'hit', comboStep)
  }

  /** t147：安全播 SFX（旧测试 stub 没有 playSfxTag 时不抛错；GameAudio 内部自带 enabled/ctx 检查）。 */
  private playSfxSafe(tag: string | undefined | null): void {
    if (!tag) return
    const a = this.audio as unknown as { playSfxTag?: (t: string) => void } | undefined
    if (a && typeof a.playSfxTag === 'function') void a.playSfxTag(tag)
  }

  private castPlayerSkill(skillId: number, level: number, holdKey: string, pctx: DungeonPlayerContext): void {
    const remCd = this.skillCooldownsMs.get(skillId) ?? 0
    if (remCd > 0) {
      pctx.onToast(`技能冷却中 (${(remCd / 1000).toFixed(1)}s)`, 65)
      return
    }
    const det = this.tooltipEngine.peekSkill(pctx.selfJob, skillId)
    const spec = this.catalog.peekSkillCombatSpec(pctx.selfJob, skillId)
    void this.catalog.loadSkillCombatSpec(pctx.selfJob, skillId)
    const lvIdx = Math.max(0, level - 1)
    const vp = this.versionProfile as unknown as VersionProfile
    // 线 B（§8.1#2）：技能 MP/冷却从 .skl [consume mp]/[cool time] 经 data-pvf 解析（不再写死 16+3L / 700..25000 / 2400）。
    // spec 异步未就绪时用 tooltip 的旧值作 base 回退（仍经 resolveMpCost/resolveCooldown 的显式回退表）。
    const mpRes = resolveMpCost({
      profile: vp,
      consumeMpValues: spec?.consumeMp,
      baseMpCost: spec ? undefined : det?.mpValues[Math.min(lvIdx, (det?.mpValues.length || 1) - 1)],
      level,
      maxLevel: spec?.maxLevel,
      commandAdvantageRaw: spec?.skillCommandAdvantage?.mpRaw,
    })
    const cdRes = resolveCooldown({
      profile: vp,
      coolTimeValues: spec?.coolTimeMs,
      baseCooldownMs: spec ? undefined : det?.cdValuesMs[Math.min(lvIdx, (det?.cdValuesMs.length || 1) - 1)],
      level,
      maxLevel: spec?.maxLevel,
      commandAdvantageRaw: spec?.skillCommandAdvantage?.cooldownRaw,
    })
    const mpCost = mpRes.mpCost
    const cdMs = cdRes.cooldownMs
    for (const w of [...mpRes.warnings, ...cdRes.warnings]) this.warnOnce(`skill:${w}`, `[skill] ${w}`)

    if (pctx.mpCur < mpCost) {
      pctx.onToast('MP 不足，无法施放技能', 85)
      return
    }

    pctx.onModifyHpMp(pctx.hpCur, Math.max(0, pctx.mpCur - mpCost))
    this.skillCooldownsMs.set(skillId, cdMs)
    const skName = det?.name ?? `技能 #${skillId}`
    this.activeSkillCallout = skName
    this.skillCalloutMs = 950

    const isGunner = pctx.selfJob === 2 || pctx.selfJob === 5
    // t66（B-05）：潜能爆发倍率/维持与状态异常数值不再硬编码——profile.statusEffects 可覆盖，缺省走显式回退表（带告警）。
    const statFx = resolveT66StatusEffects(this.versionProfile)
    for (const w of statFx.warnings) this.warnOnce(`t66:stat:${w}`, w)
    const buffMul = this.miracleVisionMs > 0 ? statFx.values.miracleVisionMul : 1.0
    // t66（B-04）：攻击力自造下限（旧 65 + selfLevel×22）已移除——不再把低等级/低属性角色伤害人为托底；
    // 如需保留下限必须在 profile/回退表显式登记并告警（t57 B-04）。见 docs/impl/battle-feel.md §15 与验证记录。
    const rawAtk = Math.max(pctx.physAtk, pctx.magAtk)
    this.warnOnce(
      't66:attack-floor-removed',
      '[t66/B-04] 技能攻击力 rawAtk 自造下限（旧 65 + Level×22）已移除（t57 审计 B-04：无来源、托底低属性角色）；现取 max(physAtk, magAtk)',
    )
    // 线 B（§8.1#3）：技能倍率取自 .skl [level info] 第 0/3 列（resolveSkillMultiplierFromLevelInfo）；
    // 行缺失（.skl 尚未异步就绪）时仍用显式回退公式（1.65 + 0.13×Lv，provisional 告警）。
    let baseSkillDmg: number
    const lvRow = spec && spec.levelInfoRows.length ? spec.levelInfoRows[Math.min(lvIdx, spec.levelInfoRows.length - 1)] : null
    if (lvRow) {
      const mulW: string[] = []
      const mulF: string[] = []
      const mul = resolveSkillMultiplierFromLevelInfo(lvRow, mulW, mulF)
      baseSkillDmg = Math.round((rawAtk * mul.multiplier + mul.flatBonus) * buffMul)
      for (const w of mulW) this.warnOnce(`skillmul:${w}`, `[skill] ${w}`)
    } else {
      // t66（B-04）：`.skl [level info]` 行缺失 → 走 resolveSkillMultiplierFromLevelInfo(null,…) 取得显式回退与告警
      // （旧 inline `1.65 + 0.13×Lv` 无告警）；回退倍率 1 / flat 0（provisional），并经 warnOnce 输出。
      const mulW: string[] = []
      const mulF: string[] = []
      const mul = resolveSkillMultiplierFromLevelInfo(null, mulW, mulF)
      for (const w of mulW) this.warnOnce(`skillmul:${w}`, `[skill] ${w}`)
      baseSkillDmg = Math.round((rawAtk * mul.multiplier + mul.flatBonus) * buffMul)
      this.warnOnce(
        't66:B04-skill-fallback',
        `[t66/B-04] .skl [level info] 行缺失：技能倍率回退 ×${mul.multiplier} + ${mul.flatBonus}（provisional；t65 数据层 resolveSkillMultiplierFromLevelInfo(null) 告警）`,
      )
      void mulF
    }
    const dir: 1 | -1 = this.pFacingLeft ? -1 : 1
    // t138：技能表现表查询（剑士专属表现分支 + 枪手 3 技能时长数据化共用；非枪手且已登记技能才走表驱动表现）。
    const pres = lookupSkillPresentation(pctx.selfJob, skillId)

    if (isGunner) {
      // 1. #62 潜能爆发 (Miracle Vision Buff)
      if (skillId === 62 || skName.includes('潜能爆发')) {
        this.miracleVisionMs = statFx.values.miracleVisionDurationMs
        this.pMotion = 'buff'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#62-miracle-vision', '[t66/B-08] 技能 #62 潜能爆发 maxHoldMs=520 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'buff',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 520,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: 0,
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [],
          overAnis: [
            'character/gunner/effect/animation/subweaponstuckdown.ani',
            'character/gunner/effect/animation/subweaponstuckdown/eye_effect.ani',
            'character/gunner/effect/animation/subweaponstuckdown/hand_effect.ani',
          ],
        }
        return
      }

      // 2. #39 激光炮 (+ #41 蓄电激光炮 Hold-to-Charge!) — Matches `media_1798301456841_8c72e1ce.jpg`
      if (skillId === 39 || skName.includes('激光炮')) {
        const hasCharge = this.getLearnedSkillLevel(41, pctx) > 0
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'subweaponfrontrapid1'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#39-laser', '[t66/B-08] 技能 #39 激光炮 maxHoldMs=2400 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'laser',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 600,
          maxHoldMs: 2400,
          canCharge: hasCharge,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 2.25),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid1a.ani'],
          overAnis: ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid1b.ani'],
        }
        return
      }

      // 3. #13 M-3喷火器 & #36 聚焦喷火器 (Hold to spray, #36 walks while spraying!)
      if (skillId === 13 || skillId === 36 || skName.includes('喷火器')) {
        const isBoost = skillId === 36 || skName.includes('聚焦')
        const subDir = isBoost ? 'flamethrowerboost' : 'flamethrower'
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'subweaponfrontrapid1'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#36-focus', '[t66/B-08] 技能 #36/#41 聚焦/蓄电激光炮 maxHoldMs=isBoost ? 4200 : 2600 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'flamethrower',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: isBoost ? 4200 : 2600,
          canCharge: false,
          allowWalk: isBoost,
          aimUp: false,
          isBoostFlame: isBoost,
          baseDamage: Math.round(baseSkillDmg * (isBoost ? 0.44 : 0.36)),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [`character/gunner/effect/animation/subweapon/${subDir}/frontrapid1a.ani`],
          overAnis: [
            `character/gunner/effect/animation/subweapon/${subDir}/frontrapid1b.ani`,
            `character/gunner/effect/animation/subweapon/${subDir}/fire_start.ani`,
          ],
        }
        return
      }

      // 4. #12 M-137格林机枪 (Hold rapid-fire + ↑ upward aim!)
      if (skillId === 12 || skName.includes('格林机枪')) {
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'subweaponfrontrapid1'
        this.pMotionMs = 0
        // t138：maxHoldMs 数据化 —— .skl [level info] 第 2 列「최대 발사 시간」（gatling.skl = 2000）；
        // 缺失/非法时回退表现表第 0 段 .ani 真实帧时长，再兜底 2000 并告警。
        const gatlingHoldMs =
          lvRow && lvRow.length > 2 && Number.isFinite(lvRow[2]) && lvRow[2] > 0
            ? lvRow[2]
            : this.skillPresentationDurationMs(pres, 0) ?? 2000
        if (!(lvRow && lvRow.length > 2 && lvRow[2] > 0)) {
          this.warnOnce(
            't138:skill-hold:12-skl-fallback',
            `[t138] 技能 #12 格林机枪：.skl [level info] 第 2 列（최대 발사 시간）缺失/非法 -> maxHoldMs 回退 ${gatlingHoldMs}ms（表现表 .ani 时长或 2000 兜底）`,
          )
        }
        this.warnOnce(
          't138:skill-hold:12-datadriven',
          `[t138] 技能 #12 格林机枪 maxHoldMs=${gatlingHoldMs}ms 来自 .skl [level info] 第 2 列「최대 발사 시간」（原 t66/B-08 字面量 2000 已数据化）`,
        )
        this.activeAction = {
          kind: 'gatling',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: gatlingHoldMs,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 0.28),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: ['character/gunner/effect/animation/subweapon/gatling/frontrapid1a.ani'],
          overAnis: ['character/gunner/effect/animation/subweapon/gatling/frontrapid1b.ani'],
        }
        return
      }

      // 5. #14 BBQ (Knee Grab + Invuln + 10-shot Aerial Gatling Juggle!)
      if (skillId === 14 || skName.toUpperCase().includes('BBQ')) {
        this.pMotion = 'aerialknee'
        this.pMotionMs = 0
        this.recoilVx = dir * 3.2
        // t138：maxHoldMs 数据化 —— 动作 `.ani`（gunner aerialknee.ani = 750ms，非哨兵帧累计）；缺缓存用表现表同值。
        // 注：bbq 的 step 分支现有 draw 300 / loop 1020 硬编码结束判定未改（保持行为，见 t138 报告遗留）。
        const bbqHoldMs = this.skillPresentationDurationMs(pres, 0) ?? 750
        this.warnOnce(
          't138:skill-hold:14-datadriven',
          `[t138] 技能 #14 BBQ maxHoldMs=${bbqHoldMs}ms 来自真实动作 .ani（aerialknee.ani；原 t66/B-08 字面量 1350 已数据化）`,
        )
        this.activeAction = {
          kind: 'bbq',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: bbqHoldMs,
          canCharge: false,
          allowWalk: false,
          aimUp: true,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 0.34),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [],
          overAnis: ['character/gunner/effect/animation/aerialkneekick.ani'],
        }
        return
      }

      // 6. #40 反坦克炮 (Steyr AMR Sticky Delayed Explosion!)
      if (skillId === 40 || skName.includes('反坦克炮')) {
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'subweaponfrontonce1'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#40-antitank', '[t66/B-08] 技能 #40 反坦克炮 maxHoldMs=560 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'steyr',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 560,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 2.15),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: ['character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce1a.ani'],
          overAnis: ['character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce1b.ani'],
        }
        return
      }

      // 7. #45 量子爆弹 (Steerable Ground Reticle -> Falling Nuclear Warhead -> Mushroom Cloud + Electrocution!)
      if (skillId === 45 || skName.includes('量子爆弹')) {
        this.pMotion = 'subweaponuponce1'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#45-quantum', '[t66/B-08] 技能 #45 量子爆弹 maxHoldMs=520 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'quantum',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 520,
          canCharge: false,
          allowWalk: false,
          aimUp: true,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 3.1),
          tickAccumMs: 0,
          shotsFired: 1,
          grabTarget: null,
          underAnis: [],
          overAnis: [],
        }
        const wr = this.roomMap?.walkRects[0]
        const tx = Math.max(wr ? wr.x + 40 : 40, Math.min(wr ? wr.x + wr.w - 40 : 840, this.px + dir * 220))
        this.projectiles.push({
          kind: 'quantum_reticle',
          anis: [
            'passiveobject/common/animation/gunnertargetwarningterriblenormal.ani',
            'passiveobject/common/animation/gunnertargetwarningterribledodge.ani',
          ],
          x: tx,
          y: this.py,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          dir,
          elapsedMs: 0,
          maxLifeMs: 580,
          damage: Math.round(baseSkillDmg * 3.1),
          knockbackX: 36,
          launchVz: 6.2,
          reaction: 'down',
          pierceLeft: 99,
          hitMobIds: new Set(),
          statusKind: 'electro',
        })
        return
      }

      // 8. #71 X-1压缩量子炮 (Hold-to-Charge + Monster Vacuum Suction + Dark Sphere Blast!)
      if (skillId === 71 || skName.includes('压缩量子')) {
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'extruderready'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#71-compressed', '[t66/B-08] 技能 #71 压缩量子爆弹 maxHoldMs=2200 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'extruder',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 800,
          maxHoldMs: 2200,
          canCharge: true,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 3.45),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: ['character/gunner/effect/animation/extruder/bodyready1.ani'],
          overAnis: [
            'character/gunner/effect/animation/extruder/bodyready2.ani',
            'character/gunner/effect/animation/extruder/glowready.ani',
          ],
        }
        return
      }

      // 9. #75 FM-92刺弹炮 (Upward Carrier Rocket -> Hold-Delay Split -> 4 Homing Cluster Warheads!)
      if (skillId === 75 || skillId === 80 || skName.includes('刺弹')) {
        this.triggerSubweaponDrawHit(pctx, rawAtk)
        this.pMotion = 'subweaponuponce1'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#75#80-steyr', '[t66/B-08] 技能 #75/#80 刺弹 maxHoldMs=560 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'stinger',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 560,
          canCharge: false,
          allowWalk: false,
          aimUp: true,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 0.92),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: ['character/gunner/effect/animation/subweapon/stinger/uponce1a.ani'],
          overAnis: ['character/gunner/effect/animation/subweapon/stinger/uponce1b.ani'],
        }
        return
      }

      // 10. #73 加农炮 (Hold-to-Charge Heavy Cannonball!)
      if (skillId === 73 || skName.includes('加农炮')) {
        this.pMotion = 'subweaponfrontrapid2'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#73-cannon', '[t66/B-08] 技能 #73 加农炮 maxHoldMs=1200 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'cannon',
          skillId,
          level,
          holdKey,
          phase: 'charge',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 450,
          maxHoldMs: 1200,
          canCharge: true,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 2.1),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [],
          overAnis: [
            'character/gunner/effect/animation/cannonball/charge1.ani',
            'character/gunner/effect/animation/cannonball/charge2.ani',
          ],
        }
        return
      }

      // 11. #54 卫星射线 (狂暴者 Awakening — 5 Autonomous Tracking Satellite Beams!)
      if (skillId === 54 || skName.includes('卫星射线')) {
        this.pMotion = 'buff'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#54-satellite', '[t66/B-08] 技能 #54 卫星射线 maxHoldMs=560 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'buff',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 560,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: 0,
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [],
          overAnis: [
            'character/gunner/effect/animation/satelaser/cast1.ani',
            'character/gunner/effect/animation/satelaser/cast2.ani',
          ],
        }
        for (let b = 0; b < 5; b++) {
          const ang = (b / 5) * Math.PI * 2
          this.projectiles.push({
            kind: 'satellite_beam',
            anis: [
              'passiveobject/character/gunner/animation/satelasermove.ani',
              'passiveobject/character/gunner/animation/satelasertile.ani',
              'passiveobject/character/gunner/animation/satelasercrashfloor.ani',
              'passiveobject/character/gunner/animation/satelaserburndodge.ani',
            ],
            x: this.px + dir * 130 + Math.cos(ang) * 48,
            y: this.py + Math.sin(ang) * 28,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
            dir,
            elapsedMs: b * 90,
            maxLifeMs: 8500,
            damage: Math.round(baseSkillDmg * 0.42),
            knockbackX: 4,
            launchVz: 0,
            reaction: 'damage',
            pierceLeft: 999,
            hitMobIds: new Set(),
            tickAccumMs: b * 45,
          })
        }
        return
      }

      // 12. #6 踏射 (Punisher Grab + 5 Downward Shots + Shockwave!)
      if (skillId === 6 || skName.includes('踏射')) {
        this.pMotion = 'trytread'
        this.pMotionMs = 0
        this.recoilVx = dir * 2.6
        this.warnOnce('t66:skill-hold:skill#6-punisher', '[t66/B-08] 技能 #6 踏射 maxHoldMs=1150 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'punisher',
          skillId,
          level,
          holdKey,
          phase: 'draw',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 1150,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 0.36),
          tickAccumMs: 0,
          shotsFired: 0,
          grabTarget: null,
          underAnis: [],
          overAnis: ['character/gunner/effect/animation/trytread.ani'],
        }
        return
      }

      // 13. #56 G-14手雷 / #57 感电手雷 / #58 冰冻手雷
      if (skillId === 56 || skillId === 57 || skillId === 58 || skName.includes('手雷')) {
        const isElectro = skillId === 57 || skName.includes('感电')
        const isFreeze = skillId === 58 || skName.includes('冰冻')
        this.pMotion = 'throw2'
        this.pMotionMs = 0
        this.warnOnce('t66:skill-hold:skill#58-freeze-grenade', '[t66/B-08] 技能 #58 冰冻手雷 maxHoldMs=320 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
        this.activeAction = {
          kind: 'grenade',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: 320,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 1.75),
          tickAccumMs: 0,
          shotsFired: 1,
          grabTarget: null,
          underAnis: [],
          overAnis: [],
        }
        const gAni = isElectro
          ? 'passiveobject/character/gunner/animation/grenadelight.ani'
          : isFreeze
            ? 'passiveobject/character/gunner/animation/grenadewater.ani'
            : 'passiveobject/character/gunner/animation/grenadenone.ani'
        this.projectiles.push({
          kind: 'grenade',
          anis: [gAni],
          x: this.px + dir * 26,
          y: this.py,
          z: 58 + this.pz,
          vx: dir * 6.4,
          vy: 0,
          vz: 4.8,
          dir,
          elapsedMs: 0,
          maxLifeMs: 900,
          damage: Math.round(baseSkillDmg * 1.85),
          knockbackX: 24,
          launchVz: 4.8,
          reaction: 'down',
          pierceLeft: 99,
          hitMobIds: new Set(),
          statusKind: isElectro ? 'electro' : isFreeze ? 'freeze' : undefined,
        })
        return
      }

      // 14. #47 浮空弹 (Rising Shot)
      if (skillId === 47 || skName.includes('浮空弹')) {
        this.pMotion = 'attack1'
        this.pMotionMs = 0
        // t138：maxHoldMs 数据化 —— 动作 `.ani`（gunner attack1.ani 3 帧 100+100+10000 哨兵 → 非哨兵 200ms；原 280 字面量）。
        const liftingHoldMs = this.skillPresentationDurationMs(pres, 0) ?? 200
        this.warnOnce(
          't138:skill-hold:47-datadriven',
          `[t138] 技能 #47 浮空弹 maxHoldMs=${liftingHoldMs}ms 来自真实动作 .ani（attack1.ani 非哨兵帧累计；原 t66/B-08 字面量 280 已数据化）`,
        )
        this.activeAction = {
          kind: 'normal_shot',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: liftingHoldMs,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: baseSkillDmg,
          tickAccumMs: 0,
          shotsFired: 1,
          grabTarget: null,
          underAnis: [],
          overAnis: ['character/gunner/effect/animation/liftshotup.ani'],
        }
        this.projectiles.push({
          kind: 'bullet',
          anis: ['character/gunner/effect/animation/bullet/liftshot.ani'],
          x: this.px + dir * 46,
          y: this.py,
          z: 48,
          vx: dir * 13.5,
          vy: 0,
          vz: 0,
          dir,
          elapsedMs: 0,
          maxLifeMs: 420,
          damage: Math.round(baseSkillDmg * 1.45),
          knockbackX: 14,
          launchVz: 6.8,
          reaction: 'down',
          pierceLeft: 2,
          hitMobIds: new Set(),
        })
        return
      }

      // 15. #4 膝撞 / #7 瞬踢 (Stun!) / #3 回旋踢
      if (skillId === 4 || skillId === 7 || skillId === 3 || skName.includes('膝撞') || skName.includes('瞬踢') || skName.includes('回旋踢')) {
        const isMach = skillId === 7 || skName.includes('瞬踢')
        const isWindmill = skillId === 3 || skName.includes('回旋踢')
        const skillMotion = isWindmill ? 'windmillroll' : 'fastknee'
        this.pMotion = skillMotion
        this.pMotionMs = 0
        if (!isMach && !isWindmill) this.recoilVx = dir * 2.8
        const effAni = isWindmill
          ? 'character/gunner/effect/animation/windmilldodge.ani'
          : isMach
            ? 'character/gunner/effect/animation/turningshoot.ani'
            : 'character/gunner/effect/animation/fastknee.ani'
        // t55（D）：技能动作时长优先 `.ani` 总时长（gunner fastknee 565ms / windmillroll 400ms，非哨兵帧累加）÷ attackSpeed；
        // `.ani` 未就绪 → 保留旧字面量（isWindmill?440:320，provisional 告警）。
        const skTiming = this.basicAttackTiming(pctx, skillMotion, true)
        // t55（D）：技能命中判定改 `.ani 0x0F` 帧级（fastknee 4 框 / windmillroll 4 框 → 与普攻同一 stepMeleeFrameHitFor + boxToWorld +
        // boxesOverlap + mobHurtBox 同源）；`.ani` 未就绪/无 0x0F 帧框 → 保留旧一次性矩形（applyHitboxDamage，provisional）。
        if (pctx.selfRig) void this.catalog.ensurePaperdollMotion(pctx.selfRig, skillMotion)
        const skAni = this.playerMotionAni(pctx, skillMotion)
        const hasSkFrames = !!skAni && skAni.frames.some((f) => (f.attackBoxes?.length ?? 0) > 0)
        const skReaction = isMach ? 'damage' : 'down'
        const skPush = isMach ? 54 : 18
        const skLPxPerSec = (isMach ? 1.8 : isWindmill ? 2.4 : 6.0) * this.profile.tickHz // 旧 launchVz(px/tick) → px/s
        this.activeAction = {
          kind: 'melee',
          skillId,
          level,
          holdKey,
          phase: 'fire',
          phaseMs: 0,
          chargeMs: 0,
          fullChargeMs: 0,
          maxHoldMs: skTiming.baseMs,
          actionScale: skTiming.attackScale,
          canCharge: false,
          allowWalk: false,
          aimUp: false,
          isBoostFlame: false,
          baseDamage: Math.round(baseSkillDmg * 1.55),
          tickAccumMs: 0,
          shotsFired: 1,
          grabTarget: null,
          underAnis: isWindmill ? ['character/gunner/effect/animation/windmilldust1.ani'] : [],
          overAnis: [effAni],
        }
        if (hasSkFrames) {
          this.warnOnce(
            't55:skill-frame',
            '[t55] 技能命中判定优先 `.ani 0x0F` 帧框（fastknee/windmillroll 等，走 stepMeleeFrameHitFor + boxToWorld + boxesOverlap）；无帧框/`.ani` 未就绪的技能保留矩形回退（provisional）',
          )
          this.activeAction.melee = {
            damage: Math.round(baseSkillDmg * 1.55),
            reaction: skReaction,
            liftUpPxPerSec: skLPxPerSec,
            damageBonus: 0,
            pushAside: skPush,
            source: 'fallback',
            hitMobs: new Set<number>(),
            fellBack: true,
            ...(isMach ? { statusKind: 'stun' as const } : {}),
            // `.ani` 已缓存并含 0x0F 框 → 不会走 fallbackBox；保留旧一次性矩形近似（仅 `.ani` 异步窗口兜底）
            fallbackBox: {
              x: isWindmill ? -105 : -16,
              y: -44,
              z: this.profile.lineA.hitboxes.playerAttackZMin,
              w: isWindmill ? 210 : 124,
              h: 88,
              d: this.profile.lineA.hitboxes.playerAttackDepth,
            },
          }
        } else {
          this.warnOnce(
            't55:skill-rect-fallback',
            '[t55] 技能 `.ani` 未就绪或无 0x0F 帧框：该技能保留旧一次性矩形判定（applyHitboxDamage，provisional）',
          )
          this.warnOnce('t66:skill-rect:gunner#4#7#3-no-frame', '[t66/B-07] 矩形命中判定回退（枪手 #4/#7/#3 无帧框矩形回退）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(
            this.px + (isWindmill ? -105 : dir > 0 ? -16 : -108),
            this.px + (isWindmill ? 105 : dir > 0 ? 108 : 16),
            this.py - 44,
            this.py + 44,
            Math.round(baseSkillDmg * 1.55),
            isMach ? 54 : 18,
            isMach ? 1.8 : isWindmill ? 2.4 : 6.0,
            isMach ? 'damage' : 'down',
            pctx,
            isMach ? 'stun' : undefined,
          )
        }
        return
      }
    }

    // t138（P0 技能表现第一批）：表驱动的专属技能表现（剑士上挑 #46 / 三段斩 #8 / 鬼斩 #5 / 月光斩 #77）。
    // 只替换「动作 + 特效 + 时长」表现层；命中判定/伤害/受击仍沿用下方同一处通用 applyHitboxDamage（t66/B-07 计数与告警不变）。
    // 其余职业/技能仍走下方旧通用分支（attack2 + fireexplosion + 360ms 回退，行为不变）。
    if (pres && !isGunner) {
      const durationsMs = pres.motions.map((_, i) => {
        const ani = this.res.getCachedAni(pres.motionAnis[i])
        const dur = aniActionDurationMs(ani)
        return dur && dur.durationMs > 0 ? dur.durationMs : pres.fallbackMs[i]
      })
      const totalMs = durationsMs.reduce((a, b) => a + b, 0)
      if (pctx.selfRig) for (const m of pres.motions) void this.catalog.ensurePaperdollMotion(pctx.selfRig, m)
      this.pMotion = pres.motions[0]
      this.pMotionMs = 0
      this.warnOnce(
        `t138:skill-hold:${pctx.selfJob}:${skillId}`,
        `[t138] 技能 #${skillId} 表现批次：动作=${pres.motions.join('+')}，各段时长=${durationsMs.join('+')}ms（真实 .ani 帧累计，缺缓存兜底同值）；映射确定度=${pres.certainty}`,
      )
      this.activeAction = {
        kind: 'melee',
        skillId,
        level,
        holdKey,
        phase: 'fire',
        phaseMs: 0,
        chargeMs: 0,
        fullChargeMs: 0,
        maxHoldMs: totalMs,
        canCharge: false,
        allowWalk: false,
        aimUp: false,
        isBoostFlame: false,
        baseDamage: Math.round(baseSkillDmg * 2.1),
        tickAccumMs: 0,
        shotsFired: 1,
        grabTarget: null,
        underAnis: [],
        overAnis: [],
        presentation: {
          motions: pres.motions.slice(),
          durationsMs,
          segFx: pres.segmentFx.slice(),
          startedSeg: -1,
          hitAni: pres.hitAni,
        },
      }
    } else {
    // Generic PVF class skill execution（t148 去占位：未映射技能统一回退该职业默认普攻动作 attack2 + 无 over 特效；
    // 不再静默拿枪手系 `passiveobject/common/animation/fireexplosion.ani` 充当技能特效。判定/伤害/冷却不变。）
    this.pMotion = 'attack2'
    this.pMotionMs = 0
    // t55（D）：通用职业技能动作时长优先 `.ani` 总时长（此时动作为 attack2；`.ani` 未就绪 → 旧字面量 360ms，provisional 告警）。
    // 注：`.skl` 不直接存技能动画总时长（只有 [casting time] 读条），故以当前动作的 `.ani` 为基时长（provisional）。
    const genAni = this.playerMotionAni(pctx, 'attack2')
    const genDur = aniActionDurationMs(genAni)
    if (!genDur) {
      this.warnOnce(
        't55:skill-duration-fallback',
        '[t55] 通用职业技能动作 `.ani`（attack2）未就绪：maxHoldMs 回退旧字面量 360ms（provisional）',
      )
    }
    this.warnOnce('t66:skill-hold:generic-class-skill', '[t66/B-08] 技能 通用职业技能（genDur 未就绪回退 360ms） maxHoldMs=genDur ? genDur.durationMs : 360 为 web 现状字面量（蓄力/连射/维持时长；无 .ani/.skl 数据可接；provisional，登记见 docs/impl/battle-feel.md §15）')
    this.warnOnce(
      `t148:skill-unmapped:${pctx.selfJob}:${skillId}`,
      `[t148] 技能 #${skillId}（job ${pctx.selfJob}）未映射技能表现 → 回退职业默认普攻动作 attack2、无 over 特效（不再用 fireexplosion.ani 占位）；判定/伤害/冷却不变（通用矩形 applyHitboxDamage）`,
    )
    this.activeAction = {
      kind: 'melee',
      skillId,
      level,
      holdKey,
      phase: 'fire',
      phaseMs: 0,
      chargeMs: 0,
      fullChargeMs: 0,
      maxHoldMs: genDur ? genDur.durationMs : 360,
      canCharge: false,
      allowWalk: false,
      aimUp: false,
      isBoostFlame: false,
      baseDamage: Math.round(baseSkillDmg * 2.1),
      tickAccumMs: 0,
      shotsFired: 1,
      grabTarget: null,
      underAnis: [],
      overAnis: [],
    }
    }
    // t138：命中判定/伤害/受击沿用原通用分支（if/else 之外同一处 applyHitboxDamage 调用，t66/B-07 计数与告警不变）；
    // 专属表现分支只在命中时追加真实命中特效（pres.hitAni，来自 PVF common/hiteffect；映射为命名推断）。
    this.warnOnce('t66:skill-rect:generic-class-skill', '[t66/B-07] 矩形命中判定回退（通用职业技能 attack2 矩形判定）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
    this.applyHitboxDamage(
      this.px + (dir > 0 ? -30 : -260),
      this.px + (dir > 0 ? 260 : 30),
      this.py - 64,
      this.py + 64,
      Math.round(baseSkillDmg * 2.1),
      32,
      4.8,
      'down',
      pctx,
      undefined,
      pres?.hitAni,
    )
  }

  /** #34 重火器拔击 (Subweapon Draw Hit): close-range knockback swing when drawing a heavy weapon! */
  private triggerSubweaponDrawHit(pctx: DungeonPlayerContext, rawAtk: number): void {
    const lv = this.getLearnedSkillLevel(34, pctx)
    if (lv <= 0) return
    const dir = this.pFacingLeft ? -1 : 1
    this.aniVfxs.push({
      anis: ['character/gunner/effect/animation/hitonsubweapon.ani'],
      x: this.px,
      y: this.py,
      z: 0,
      flipX: this.pFacingLeft,
      elapsedMs: 0,
      maxLifeMs: 260,
      followPlayer: true,
    })
    this.warnOnce('t66:skill-rect:skill#34-subweapon-draw', '[t66/B-07] 矩形命中判定回退（#34 重火器拔击矩形判定）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
    this.applyHitboxDamage(
      this.px + (dir > 0 ? -8 : -92),
      this.px + (dir > 0 ? 92 : 8),
      this.py - 36,
      this.py + 36,
      Math.round(rawAtk * (0.75 + lv * 0.12)),
      42,
      0,
      'damage',
      pctx,
    )
  }

  /**
   * t138：技能表现段切换（仅表驱动技能；见 `ActiveSkillAction.presentation`）。
   * 按各段真实 `.ani` 帧累计时长推进：切换 `pMotion` 并把 `pMotionMs` 对齐到段内偏移，段首触发该段真实特效 `.ani`。
   * 不改变伤害/判定：命中仍由共用矩形（applyHitboxDamage）与各技能原有逻辑负责。
   */
  private stepPresentationAction(act: ActiveSkillAction, pctx: DungeonPlayerContext): void {
    const ps = act.presentation
    if (!ps || ps.motions.length === 0) return
    let acc = 0
    let seg = ps.motions.length - 1
    for (let i = 0; i < ps.durationsMs.length; i++) {
      if (act.phaseMs < acc + ps.durationsMs[i]) {
        seg = i
        break
      }
      acc += ps.durationsMs[i]
    }
    if (seg === ps.startedSeg) return
    ps.startedSeg = seg
    const motion = ps.motions[seg] ?? ps.motions[0]
    this.pMotion = motion
    this.pMotionMs = Math.max(0, act.phaseMs - acc)
    if (pctx.selfRig) void this.catalog.ensurePaperdollMotion(pctx.selfRig, motion)
    const fx = ps.segFx[seg]
    if (fx) this.pushPresentationFx(fx, ps.durationsMs[seg])
  }

  /**
   * t138：段首特效（跟随玩家）。
   * t148：寿命优先取特效 `.ani` 的**非哨兵帧累计时长**（`aniActionDurationMs`；含 10000ms 哨兵帧的
   * `.ani` 如法师 HandStrike 特效不再按 totalMs 残留 10 秒）；缺缓存/无有效非哨兵帧时回退该段时长。
   */
  private pushPresentationFx(aniPath: string, fallbackLifeMs: number): void {
    const ani = this.res.getCachedAni(aniPath)
    const dur = aniActionDurationMs(ani)
    const lifeMs = dur && dur.durationMs > 0 ? dur.durationMs : fallbackLifeMs
    this.aniVfxs.push({
      anis: [aniPath],
      x: this.px,
      y: this.py,
      z: 0,
      flipX: this.pFacingLeft,
      elapsedMs: 0,
      maxLifeMs: lifeMs,
      followPlayer: true,
    })
  }

  private stepActiveSkillAction(dtMs: number, snap: FrameInputSnapshot, pctx: DungeonPlayerContext): void {
    const act = this.activeAction
    if (!act) return
    // t49：动作时序（provisional，PC EXE 的攻速/施放消费点未定位）：
    //  - 读条技能（.skl [casting time] 存在且 >0）：读条墙钟 = casting ÷ castSpeed scale，读条期间冻结动作时钟；
    //  - 其余动作：phaseMs/pMotionMs/chargeMs/tickAccumMs 均按 attackSpeed scale 累加（动作墙钟 = 基时长 ÷ scale）。
    //  - 首 tick 懒初始化（ActiveSkillAction 创建点不逐一改）：普攻/冲刺已由 performNormalAttack 预置 actionScale。
    if (act.actionScale === undefined) {
      if (act.skillId > 0) {
        const spec = this.catalog.peekSkillCombatSpec(pctx.selfJob, act.skillId)
        if (!spec) {
          // t52（BF-R1-04）：.skl 经 worker 往返读取通常 >33ms；原先只等 2 tick（33ms）→ 首击大概率丢 [casting time]。
          // 延长到 60 tick（≈1s 墙钟；.skl 正常远快于此）：等待期间冻结动作时钟（等同读条准备）；超时仍按无读条处理 + 去重告警。
          // 另：preloadBasicAttackAtks（main.onDungeonRoom 调用）已预载 quickSkills/allSkillSlots 的技能 spec，常态下首击不再等。
          act.timingWaitTicks = (act.timingWaitTicks ?? 0) + 1
          if (act.timingWaitTicks <= 60) {
            // 主动触发一次加载（peek 内部已触发；这里确保 promise 被调度而非静默失败）
            void this.catalog.loadSkillCombatSpec(pctx.selfJob, act.skillId).catch(() => {})
            return
          }
          this.warnOnce(`t52:skill-spec-missing:${act.skillId}`, `[t52] 技能 #${act.skillId} 的 .skl 在动作开始 60 tick（约 1s）内未就绪：按无读条处理（provisional）`)
        }
        const timing = resolveSkillActionTiming({
          castingTimeMs: spec?.castingTimeMs,
          level: act.level,
          maxLevel: spec?.maxLevel,
          attackSpeed: pctx.selfAttackSpeed,
          castSpeed: pctx.selfCastSpeed,
        })
        act.actionScale = timing.actionScale
        act.castRemainMs = timing.castMs
        for (const w of timing.warnings) this.warnOnce(`t49:${w}`, w)
        if (timing.castSource === 'skl') {
          this.warnOnce('t49:cast-rule', '[t49] 技能读条 [casting time] 按 castSpeed ÷ scale 且读条期间冻结动作时钟为 provisional（PC EXE 消费点未定位）')
        }
      } else {
        const timing = resolveSkillActionTiming({
          castingTimeMs: null,
          level: act.level,
          attackSpeed: pctx.selfAttackSpeed,
          castSpeed: pctx.selfCastSpeed,
        })
        act.actionScale = timing.actionScale
        act.castRemainMs = 0
        for (const w of timing.warnings) this.warnOnce(`t49:${w}`, w)
      }
    }
    // 读条期间（墙钟）：只递减读条计时，不推进 phase/pMotion（读条完成后进入动作）。
    if ((act.castRemainMs ?? 0) > 0) {
      act.castRemainMs = Math.max(0, (act.castRemainMs ?? 0) - dtMs)
      return
    }
    const step = scaledStepMs(dtMs, act.actionScale ?? 1)
    act.phaseMs += step
    this.pMotionMs += step
    const dir: 1 | -1 = this.pFacingLeft ? -1 : 1
    const isHeld = snap.heldCodes.has(act.holdKey)

    // 1. Simple single-phase actions (normal_shot, dash_attack, melee, grenade, buff, quantum)
    if (
      act.kind === 'normal_shot' ||
      act.kind === 'dash_attack' ||
      act.kind === 'melee' ||
      act.kind === 'grenade' ||
      act.kind === 'buff' ||
      act.kind === 'quantum'
    ) {
      if (act.kind === 'quantum' && act.phaseMs >= 240) this.pMotion = 'subweaponuponce2'
      // t138：表驱动技能表现（剑士 4 技能）按段切换动作/触发段首特效；普通 melee 无 presentation → 不进入。
      if (act.presentation) this.stepPresentationAction(act, pctx)
      if (act.melee) this.stepMeleeFrameHit(act, pctx)
      if (act.phaseMs >= act.maxHoldMs) {
        this.activeAction = null
      }
      return
    }

    // 2. #39 激光炮 + #41 蓄电激光炮 (`draw` -> `charge` while held -> `fire` tiled beam!)
    if (act.kind === 'laser') {
      if (act.phase === 'draw' && act.phaseMs >= 240) {
        if (act.canCharge && isHeld) {
          act.phase = 'charge'
          act.phaseMs = 0
          act.chargeMs = 0
          this.pMotion = 'subweaponfrontrapid2'
          this.pMotionMs = 0
        } else {
          this.fireLaserRifle(act, false, pctx)
        }
        return
      }
      if (act.phase === 'charge') {
        act.chargeMs += step
        if (act.chargeMs < act.fullChargeMs) {
          act.underAnis = ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2a.ani']
          act.overAnis = [
            'character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2b.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/chargingeffect.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/charge_part.ani',
          ]
        } else if (act.chargeMs < act.fullChargeMs + 180) {
          act.underAnis = ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2a.ani']
          act.overAnis = [
            'character/gunner/effect/animation/subweapon/laserrifleeffect/fullcharge_change.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/chargefulleffect.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/charge_part.ani',
          ]
        } else {
          act.underAnis = ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontrapid2a.ani']
          act.overAnis = [
            'character/gunner/effect/animation/subweapon/laserrifleeffect/fullcharge_charge.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/laserriflefullcharge1.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/laserriflefullcharge2.ani',
            'character/gunner/effect/animation/subweapon/laserrifleeffect/charge_part.ani',
          ]
        }
        if (!isHeld || act.chargeMs >= act.maxHoldMs) {
          this.fireLaserRifle(act, act.chargeMs >= act.fullChargeMs, pctx)
        }
        return
      }
      if (act.phase === 'fire' && act.phaseMs >= 380) {
        this.activeAction = null
      }
      return
    }

    // 3. #13 M-3喷火器 & #36 聚焦喷火器 (`draw` -> `loop` while held -> `end`)
    if (act.kind === 'flamethrower') {
      const subDir = act.isBoostFlame ? 'flamethrowerboost' : 'flamethrower'
      if (act.phase === 'draw' && act.phaseMs >= 220) {
        act.phase = 'loop'
        act.phaseMs = 0
        act.tickAccumMs = 180
        this.pMotion = 'subweaponfrontrapid2'
        this.pMotionMs = 0
        act.underAnis = [`character/gunner/effect/animation/subweapon/${subDir}/frontrapid2a.ani`]
        act.overAnis = [
          `character/gunner/effect/animation/subweapon/${subDir}/frontrapid2b.ani`,
          `character/gunner/effect/animation/subweapon/${subDir}/weapon_glow.ani`,
          `character/gunner/effect/animation/subweapon/${subDir}/fire_loop.ani`,
          `character/gunner/effect/animation/subweapon/${subDir}/fire_glow_loop.ani`,
        ]
        return
      }
      if (act.phase === 'loop') {
        act.tickAccumMs += step
        const tickInterval = act.isBoostFlame ? 170 : 220
        const reachX = act.isBoostFlame ? 410 : 290
        if (act.tickAccumMs >= tickInterval) {
          act.tickAccumMs -= tickInterval
          this.warnOnce('t66:skill-rect:flamethrower#13#36', '[t66/B-07] 矩形命中判定回退（#13/#36 喷火器 tick 矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(
            this.px + (dir > 0 ? 18 : -reachX),
            this.px + (dir > 0 ? reachX : -18),
            this.py - 48,
            this.py + 48,
            act.baseDamage,
            7,
            0,
            'damage',
            pctx,
          )
        }
        if ((!isHeld && act.phaseMs >= 620) || act.phaseMs >= act.maxHoldMs) {
          act.phase = 'end'
          act.phaseMs = 0
          act.allowWalk = false
          act.overAnis = [
            `character/gunner/effect/animation/subweapon/${subDir}/frontrapid2b.ani`,
            `character/gunner/effect/animation/subweapon/${subDir}/fire_end.ani`,
          ]
        }
        return
      }
      if (act.phase === 'end' && act.phaseMs >= 220) {
        this.activeAction = null
      }
      return
    }

    // 4. #12 M-137格林机枪 (Hold rapid-fire + ArrowUp toggles upward stream!)
    if (act.kind === 'gatling') {
      if (act.phase === 'draw' && act.phaseMs >= 180) {
        act.phase = 'loop'
        act.phaseMs = 0
        act.tickAccumMs = 100
      }
      if (act.phase === 'loop') {
        const upNow = (snap.mask & INPUT.UP) !== 0
        act.aimUp = upNow
        this.pMotion = upNow ? 'subweaponuprapid2' : 'subweaponfrontrapid2'
        act.underAnis = [
          upNow
            ? 'character/gunner/effect/animation/subweapon/gatling/uprapid2a.ani'
            : 'character/gunner/effect/animation/subweapon/gatling/frontrapid2a.ani',
        ]
        act.overAnis = upNow
          ? [
              'character/gunner/effect/animation/subweapon/gatling/uprapid2b.ani',
              'character/gunner/effect/animation/gatlinggunshootup.ani',
              'character/gunner/effect/animation/gatlingshell.ani',
            ]
          : [
              'character/gunner/effect/animation/subweapon/gatling/frontrapid2b.ani',
              'character/gunner/effect/animation/gatlinggunshootfront.ani',
              'character/gunner/effect/animation/gatlingshell.ani',
            ]
        act.tickAccumMs += step
        if (act.tickAccumMs >= 95 && act.shotsFired < 20) {
          act.tickAccumMs -= 95
          act.shotsFired++
          this.projectiles.push({
            kind: 'gatling',
            anis: [
              upNow
                ? 'passiveobject/character/gunner/animation/subweaponbulletgatlingup.ani'
                : 'passiveobject/character/gunner/animation/subweaponbulletgatlingfront.ani',
            ],
            x: this.px + dir * 56,
            y: this.py + ((act.shotsFired % 3) - 1) * 5,
            z: upNow ? 64 : 46,
            vx: dir * (upNow ? 12.5 : 16.5),
            vy: 0,
            vz: upNow ? 6.5 : 0,
            dir,
            elapsedMs: 0,
            maxLifeMs: 420,
            damage: act.baseDamage,
            knockbackX: 8,
            launchVz: upNow ? 2.4 : 0,
            reaction: 'damage',
            pierceLeft: 2,
            hitMobIds: new Set(),
          })
        }
        if ((!isHeld && act.phaseMs >= 550) || act.phaseMs >= act.maxHoldMs || act.shotsFired >= 20) {
          this.activeAction = null
        }
      }
      return
    }

    // 5. #14 BBQ (Knee Grab -> 10-shot Aerial Gatling Juggle!)
    if (act.kind === 'bbq') {
      if (act.phase === 'draw') {
        if (!act.grabTarget && act.phaseMs >= 80 && act.phaseMs <= 240) {
          const hit = this.findGrabbableMonsterInBox(
            this.px + (dir > 0 ? -16 : -88),
            this.px + (dir > 0 ? 88 : 16),
            this.py - 38,
            this.py + 38,
          )
          if (hit) {
            act.grabTarget = hit
            hit.grabbedByPlayer = true
            hit.x = this.px + dir * 56
            hit.y = this.py
            hit.z = 115
            hit.vz = 4.2
            this.invulnMs = this.profile.lineA.invuln.grabMs
            this.damageSingleMonster(hit, Math.round(act.baseDamage * 1.4), 0, 4.5, 'down', pctx)
            act.phase = 'loop'
            act.phaseMs = 0
            act.tickAccumMs = 90
            this.pMotion = 'subweaponuprapid2'
            this.pMotionMs = 0
            act.underAnis = ['character/gunner/effect/animation/subweapon/gatling/uprapid2a.ani']
            act.overAnis = [
              'character/gunner/effect/animation/subweapon/gatling/uprapid2b.ani',
              'character/gunner/effect/animation/gatlinggunshootup.ani',
              'character/gunner/effect/animation/gatlingshell.ani',
            ]
            return
          }
        }
        if (act.phaseMs >= 300) {
          this.activeAction = null
        }
        return
      }
      if (act.phase === 'loop') {
        const gt = act.grabTarget
        act.tickAccumMs += step
        if (gt && gt.state !== 'dead') {
          gt.x = this.px + dir * 56
          gt.y = this.py
          gt.z = Math.max(122, Math.min(162, gt.z))
        }
        if (act.tickAccumMs >= 92 && act.shotsFired < 10) {
          act.tickAccumMs -= 92
          act.shotsFired++
          const isLast = act.shotsFired === 10
          if (gt && gt.hp > 0) {
            if (isLast) gt.grabbedByPlayer = false
            this.aniVfxs.push({
              anis: ['character/gunner/effect/animation/hiteffect/gatlingup.ani'],
              x: gt.x,
              y: gt.y,
              z: gt.z + 24,
              flipX: this.pFacingLeft,
              elapsedMs: 0,
              maxLifeMs: 220,
            })
            this.damageSingleMonster(
              gt,
              isLast ? Math.round(act.baseDamage * 1.8) : act.baseDamage,
              isLast ? 56 : 0,
              isLast ? 5.8 : 2.8,
              'down',
              pctx,
            )
          }
        }
        if (act.shotsFired >= 10 && act.phaseMs >= 1020) {
          if (gt) gt.grabbedByPlayer = false
          this.activeAction = null
        }
      }
      return
    }

    // 6. #6 踏射 (Punisher Grab -> 5 Rapid Ground Shots + Splash!)
    if (act.kind === 'punisher') {
      if (act.phase === 'draw') {
        if (!act.grabTarget && act.phaseMs >= 60 && act.phaseMs <= 230) {
          const hit = this.findGrabbableMonsterInBox(
            this.px + (dir > 0 ? -16 : -78),
            this.px + (dir > 0 ? 78 : 16),
            this.py - 36,
            this.py + 36,
          )
          if (hit) {
            act.grabTarget = hit
            hit.grabbedByPlayer = true
            hit.x = this.px + dir * 24
            hit.y = this.py
            hit.z = 0
            hit.state = 'down'
            // 抓取锁定期间不跑 stepMonsters 受击分支（grabbedByPlayer 早退）；给足 downTicks 以免释放后立即起身。
            hit.downTicksLeft = this.profile.lineA.downTicks.value
            hit.hurtTicks = 0
            this.invulnMs = this.profile.lineA.invuln.grabLoopMs
            act.phase = 'loop'
            act.phaseMs = 0
            act.tickAccumMs = 120
            this.pMotion = 'treadshoot'
            this.pMotionMs = 0
            act.overAnis = [
              'character/gunner/effect/animation/tread.ani',
              'character/gunner/effect/animation/shooteffect/treadhandcannon.ani',
            ]
            return
          }
        }
        if (act.phaseMs >= 280) this.activeAction = null
        return
      }
      if (act.phase === 'loop') {
        const gt = act.grabTarget
        act.tickAccumMs += step
        if (act.tickAccumMs >= 145 && act.shotsFired < 5) {
          act.tickAccumMs -= 145
          act.shotsFired++
          const isLast = act.shotsFired === 5
          if (gt && gt.hp > 0) {
            if (isLast) gt.grabbedByPlayer = false
            this.damageSingleMonster(gt, act.baseDamage, isLast ? 44 : 0, isLast ? 3.5 : 0, 'down', pctx)
          }
          if (isLast) {
            this.warnOnce('t66:skill-rect:punisher#6-splash', '[t66/B-07] 矩形命中判定回退（#6 踏射末击溅射矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
            this.applyHitboxDamage(
              this.px - 96,
              this.px + 96,
              this.py - 48,
              this.py + 48,
              Math.round(act.baseDamage * 1.5),
              36,
              3.4,
              'down',
              pctx,
            )
          }
        }
        if (act.shotsFired >= 5 && act.phaseMs >= 840) {
          if (gt) gt.grabbedByPlayer = false
          this.activeAction = null
        }
      }
      return
    }

    // 7. #40 反坦克炮 (Steyr AMR Shot)
    if (act.kind === 'steyr') {
      if (act.phase === 'draw' && act.phaseMs >= 200) {
        act.phase = 'fire'
        act.phaseMs = 0
        this.pMotion = 'subweaponfrontonce2'
        this.pMotionMs = 0
        this.recoilVx = -dir * 2.8
        act.underAnis = ['character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce2a.ani']
        act.overAnis = [
          'character/gunner/effect/animation/subweapon/steyrheavyrifle/frontonce2b.ani',
          'character/gunner/effect/animation/shooteffect/steyrshoot.ani',
        ]
        this.projectiles.push({
          kind: 'steyr',
          anis: [
            'passiveobject/character/gunner/animation/subweaponbulletsteyr.ani',
            'passiveobject/character/gunner/animation/subweaponbulletsteyreffect.ani',
          ],
          x: this.px + dir * 72,
          y: this.py,
          z: 48,
          vx: dir * 18.0,
          vy: 0,
          vz: 0,
          dir,
          elapsedMs: 0,
          maxLifeMs: 520,
          damage: act.baseDamage,
          knockbackX: 24,
          launchVz: 5.0,
          reaction: 'down',
          pierceLeft: 1,
          hitMobIds: new Set(),
        })
      } else if (act.phase === 'fire' && act.phaseMs >= 340) {
        this.activeAction = null
      }
      return
    }

    // 8. #71 X-1压缩量子炮 (Charge + Vacuum Suction -> Launch Dark Sphere!)
    if (act.kind === 'extruder') {
      if (act.phase === 'draw' && act.phaseMs >= 250) {
        act.phase = 'charge'
        act.phaseMs = 0
        act.chargeMs = 0
        this.pMotion = 'extrudercharge'
        this.pMotionMs = 0
        return
      }
      if (act.phase === 'charge') {
        act.chargeMs += step
        const full = act.chargeMs >= act.fullChargeMs
        act.underAnis = [
          full
            ? 'character/gunner/effect/animation/extruder/bodyfullcharge.ani'
            : 'character/gunner/effect/animation/extruder/bodycharge.ani',
        ]
        act.overAnis = full
          ? [
              'character/gunner/effect/animation/extruder/glowfullcharge.ani',
              'passiveobject/character/gunner/animation/extruder/ball5.ani',
              'passiveobject/character/gunner/animation/extruder/charge5.ani',
            ]
          : [
              'character/gunner/effect/animation/extruder/glowcharge.ani',
              'passiveobject/character/gunner/animation/extruder/ball3.ani',
              'passiveobject/character/gunner/animation/extruder/charge3.ani',
            ]

        // Vacuum suction: pull all alive monsters within 460x240px toward the charging quantum sphere!
        const sphereX = this.px + dir * 82
        const sphereY = this.py
        for (const mob of this.monsters) {
          if (mob.state === 'dead' || mob.hp <= 0) continue
          const mdx = sphereX - mob.x
          const mdy = sphereY - mob.y
          if (Math.abs(mdx) <= 460 && Math.abs(mdy) <= 220) {
            mob.x += Math.sign(mdx) * Math.min(Math.abs(mdx), 3.4)
            mob.y += Math.sign(mdy) * Math.min(Math.abs(mdy), 2.1)
          }
        }
        if ((snap.mask & INPUT.UP) !== 0) this.moveWithinRoom(0, -1.1)
        if ((snap.mask & INPUT.DOWN) !== 0) this.moveWithinRoom(0, 1.1)

        if (!isHeld || act.chargeMs >= act.maxHoldMs) {
          act.phase = 'fire'
          act.phaseMs = 0
          this.pMotion = 'extrudershoot'
          this.pMotionMs = 0
          this.recoilVx = -dir * 4.8
          // t138：extruder.skl [shake screen] = 5 100 → shakeAmp=5、shakeMs=100（无标签回退原 480/3.5）
          this.applySkillShake(71, 480, 3.5, pctx, 'extruder-fire')
          act.underAnis = ['character/gunner/effect/animation/extruder/bodyshoot1.ani']
          act.overAnis = [
            'character/gunner/effect/animation/extruder/bodyshoot2.ani',
            'character/gunner/effect/animation/extruder/glowshoot1.ani',
          ]
          const mul = full ? 1.38 : 1.0
          this.projectiles.push({
            kind: 'extruder_ball',
            anis: ['passiveobject/character/gunner/animation/extruder/ball5.ani'],
            x: this.px + dir * 84,
            y: this.py,
            z: 44,
            vx: dir * 9.2,
            vy: 0,
            vz: 0,
            dir,
            elapsedMs: 0,
            maxLifeMs: 360,
            damage: Math.round(act.baseDamage * mul),
            knockbackX: 48,
            launchVz: 6.4,
            reaction: 'down',
            pierceLeft: 99,
            hitMobIds: new Set(),
          })
        }
        return
      }
      if (act.phase === 'fire' && act.phaseMs >= 380) {
        this.activeAction = null
      }
      return
    }

    // 9. #75 FM-92刺弹炮 (Launch Carrier Rocket Upward)
    if (act.kind === 'stinger') {
      if (act.phase === 'draw' && act.phaseMs >= 210) {
        act.phase = 'fire'
        act.phaseMs = 0
        this.pMotion = 'subweaponuponce2'
        this.pMotionMs = 0
        act.underAnis = ['character/gunner/effect/animation/subweapon/stinger/uponce2a.ani']
        act.overAnis = [
          'character/gunner/effect/animation/subweapon/stinger/uponce2b.ani',
          'character/gunner/effect/animation/subweapon/stinger/shoot1.ani',
          'character/gunner/effect/animation/subweapon/stinger/shoot2normal.ani',
        ]
        this.projectiles.push({
          kind: 'stinger_main',
          anis: [
            'passiveobject/character/gunner/animation/stinger/mainnormal.ani',
            'passiveobject/character/gunner/animation/stinger/maindodge.ani',
          ],
          x: this.px + dir * 32,
          y: this.py,
          z: 76,
          vx: dir * 3.8,
          vy: 0,
          vz: 11.5,
          dir,
          elapsedMs: 0,
          maxLifeMs: 560,
          damage: act.baseDamage,
          knockbackX: 22,
          launchVz: 5.6,
          reaction: 'down',
          pierceLeft: 99,
          hitMobIds: new Set(),
          holdKey: act.holdKey,
          splitDone: false,
        })
      } else if (act.phase === 'fire' && act.phaseMs >= 350) {
        this.activeAction = null
      }
      return
    }

    // 10. #73 加农炮 (Hold-to-Charge -> Fire Heavy Cannonball)
    if (act.kind === 'cannon') {
      if (act.phase === 'charge') {
        act.chargeMs += step
        if (!isHeld || act.chargeMs >= act.maxHoldMs) {
          const full = act.chargeMs >= act.fullChargeMs
          act.phase = 'fire'
          act.phaseMs = 0
          this.pMotion = 'subweaponfrontonce2'
          this.pMotionMs = 0
          this.recoilVx = -dir * (full ? 3.8 : 2.2)
          act.overAnis = [
            'character/gunner/effect/animation/cannonball/shoot1.ani',
            'character/gunner/effect/animation/cannonball/shoot2.ani',
          ]
          this.projectiles.push({
            kind: 'cannon',
            anis: [
              full
                ? 'passiveobject/character/gunner/animation/cannonball/fullcharge.ani'
                : 'passiveobject/character/gunner/animation/cannonball/normal.ani',
            ],
            x: this.px + dir * 64,
            y: this.py,
            z: 48,
            vx: dir * 13.0,
            vy: 0,
            vz: -0.6,
            dir,
            elapsedMs: 0,
            maxLifeMs: 420,
            damage: Math.round(act.baseDamage * (full ? 1.35 : 1.0)),
            knockbackX: 38,
            launchVz: 5.2,
            reaction: 'down',
            pierceLeft: 1,
            hitMobIds: new Set(),
          })
        }
        return
      }
      if (act.phase === 'fire' && act.phaseMs >= 320) {
        this.activeAction = null
      }
    }
  }

  private fireLaserRifle(act: ActiveSkillAction, isFullCharge: boolean, pctx: DungeonPlayerContext): void {
    const dir: 1 | -1 = this.pFacingLeft ? -1 : 1
    act.phase = 'fire'
    act.phaseMs = 0
    this.pMotion = 'subweaponfrontonce2'
    this.pMotionMs = 0
    this.recoilVx = -dir * (isFullCharge ? 5.6 : 2.8)
    // t138：laserrifle.skl [shake screen] = 2 500（#39 激光炮；#41 蓄电激光炮的 .skl 无标签 → 保留原回退）
    this.applySkillShake(act.skillId, isFullCharge ? 460 : 240, isFullCharge ? 3.2 : 1.6, pctx, 'laser-fire')

    act.underAnis = ['character/gunner/effect/animation/subweapon/laserrifleeffect/frontonce2a.ani']
    act.overAnis = isFullCharge
      ? [
          'character/gunner/effect/animation/subweapon/laserrifleeffect/frontonce2b.ani',
          'character/gunner/effect/animation/subweapon/laserrifleeffect/firechargeeffect.ani',
          'character/gunner/effect/animation/subweapon/laserrifleeffect/firechargespark.ani',
          'character/gunner/effect/animation/subweapon/laserrifleeffect/firering.ani',
        ]
      : [
          'character/gunner/effect/animation/subweapon/laserrifleeffect/frontonce2b.ani',
          'character/gunner/effect/animation/subweapon/laserrifleeffect/fireonceeffect.ani',
        ]

    const beamLen = isFullCharge ? 1040 : 820
    this.beams.push({
      x: this.px + dir * 74,
      y: this.py,
      z: 48,
      dir,
      length: beamLen,
      charged: isFullCharge,
      elapsedMs: 0,
      maxLifeMs: isFullCharge ? 420 : 320,
    })

    const dmg = Math.round(act.baseDamage * (isFullCharge ? 1.42 : 1.0))
    const halfY = isFullCharge ? 62 : 42
    this.warnOnce('t66:skill-rect:laser#39#41', '[t66/B-07] 矩形命中判定回退（#39/#41 激光炮 beam 矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
    this.applyHitboxDamage(
      dir > 0 ? this.px + 10 : this.px - beamLen,
      dir > 0 ? this.px + beamLen : this.px - 10,
      this.py - halfY,
      this.py + halfY,
      dmg,
      isFullCharge ? 46 : 28,
      isFullCharge ? 5.4 : 3.2,
      isFullCharge ? 'down' : 'damage',
      pctx,
    )
  }

  private stepProjectiles(dtMs: number, snap: FrameInputSnapshot, pctx: DungeonPlayerContext): void {
    const dtSec = dtMs / 1000
    const wr = this.roomMap?.walkRects[0]
    const minX = wr ? wr.x + 16 : 20
    const maxX = wr ? wr.x + wr.w - 16 : (this.roomMap?.width ?? 896) - 20
    const minY = wr ? wr.y : 144
    const maxY = wr ? wr.y + wr.h : 348

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]
      p.elapsedMs += dtMs

      // 1. Steerable Quantum Bomb Ground Reticle -> spawns falling Nuclear Warhead!
      if (p.kind === 'quantum_reticle') {
        if (snap.mask & INPUT.LEFT) p.x = Math.max(minX, p.x - 6.8)
        if (snap.mask & INPUT.RIGHT) p.x = Math.min(maxX, p.x + 6.8)
        if (snap.mask & INPUT.UP) p.y = Math.max(minY, p.y - 3.8)
        if (snap.mask & INPUT.DOWN) p.y = Math.min(maxY, p.y + 3.8)
        if (p.elapsedMs >= p.maxLifeMs) {
          this.projectiles.splice(i, 1)
          this.projectiles.push({
            kind: 'quantum_warhead',
            anis: ['passiveobject/character/gunner/animation/uraniumbomb/missile.ani'],
            x: p.x,
            y: p.y,
            z: 420,
            vx: 0,
            vy: 0,
            vz: -18.5,
            dir: p.dir,
            elapsedMs: 0,
            maxLifeMs: 900,
            damage: p.damage,
            knockbackX: p.knockbackX,
            launchVz: p.launchVz,
            reaction: 'down',
            pierceLeft: 99,
            hitMobIds: new Set(),
            statusKind: 'electro',
          })
        }
        continue
      }

      // 2. Falling Quantum Warhead -> Nuclear Mushroom Cloud Explosion!
      if (p.kind === 'quantum_warhead') {
        p.z += p.vz
        if (p.z <= 0) {
          this.projectiles.splice(i, 1)
          // t138：uraniumbomb.skl [shake screen] = 3 300（#45 量子爆弹落地）
          this.applySkillShake(45, 560, 4.5, pctx, 'quantum-warhead')
          this.aniVfxs.push({
            anis: [
              'passiveobject/character/gunner/animation/uraniumbomb/floor_normal.ani',
              'passiveobject/character/gunner/animation/uraniumbomb/floor_dodge.ani',
              'passiveobject/character/gunner/animation/uraniumbomb/middle_exp.ani',
              'passiveobject/character/gunner/animation/uraniumbomb/cloud_normal.ani',
              'passiveobject/character/gunner/animation/uraniumbomb/cloud_dodge.ani',
            ],
            x: p.x,
            y: p.y,
            z: 0,
            flipX: false,
            elapsedMs: 0,
            maxLifeMs: 780,
          })
          this.warnOnce('t66:skill-rect:projectile:quantum_warhead', '[t66/B-07] 矩形命中判定回退（量子爆头 warhead 爆炸矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(
            p.x - 195,
            p.x + 195,
            p.y - 110,
            p.y + 110,
            p.damage,
            p.knockbackX,
            p.launchVz,
            'down',
            pctx,
            'electro',
          )
        }
        continue
      }

      // 3. Steyr Sticky Warhead embedded in monster -> Delayed Fire Explosion!
      if (p.kind === 'steyr_stuck') {
        if (p.stuckMob && p.stuckMob.state !== 'dead') {
          p.x = p.stuckMob.x
          p.y = p.stuckMob.y
          p.z = p.stuckMob.z + 38
        }
        if (p.elapsedMs >= p.maxLifeMs) {
          this.projectiles.splice(i, 1)
          // t138：steyrheavyrifle.skl 无 [shake screen] → 回退原 260/2.2
          this.applySkillShake(40, 260, 2.2, pctx, 'steyr-stuck')
          this.aniVfxs.push({
            anis: [
              'passiveobject/common/animation/fireexplosion.ani',
              'passiveobject/common/animation/fireexplosionparticle1.ani',
            ],
            x: p.x,
            y: p.y,
            z: Math.max(18, p.z),
            flipX: false,
            elapsedMs: 0,
            maxLifeMs: 460,
          })
          this.warnOnce('t66:skill-rect:projectile:steyr_stuck', '[t66/B-07] 矩形命中判定回退（steyr 黏弹爆炸矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(
            p.x - 115,
            p.x + 115,
            p.y - 62,
            p.y + 62,
            p.damage,
            34,
            5.4,
            'down',
            pctx,
          )
        }
        continue
      }

      // 4. FM-92 Stinger Main Carrier -> Splits into 4 Homing Cluster Warheads!
      if (p.kind === 'stinger_main') {
        p.x += p.vx
        p.z += p.vz
        // 投掷物重力：profile lineA.projectileGravityPxPerSecSq.stinger（provisional：旧 0.25 px/tick² ×60²=900 px/s²），
        // 按 px/s² × dtSec / tickHz 换算回 px/tick²（投掷物速度仍为 px/tick，整条投掷物数据化归 t20）。
        p.vz -= (this.profile.lineA.projectileGravityPxPerSecSq.stinger * dtSec) / this.profile.tickHz
        const holdStill = p.holdKey ? snap.heldCodes.has(p.holdKey) : false
        if ((p.elapsedMs >= 220 && !holdStill) || p.elapsedMs >= p.maxLifeMs) {
          this.projectiles.splice(i, 1)
          this.aniVfxs.push({
            anis: ['passiveobject/character/gunner/animation/stinger/maindisjointeffect.ani'],
            x: p.x,
            y: p.y,
            z: p.z,
            flipX: p.dir < 0,
            elapsedMs: 0,
            maxLifeMs: 340,
          })
          const aliveMobs = this.monsters.filter((m) => m.state !== 'dead' && m.hp > 0)
          for (let s = 0; s < 4; s++) {
            const tgt = aliveMobs.length > 0 ? aliveMobs[s % aliveMobs.length] : null
            const dstX = tgt ? tgt.x + (s - 1.5) * 26 : Math.min(maxX, Math.max(minX, p.x + p.dir * (110 + s * 68)))
            const dstY = tgt ? tgt.y + ((s % 2 === 0 ? 1 : -1) * 14) : p.y + (s - 1.5) * 24
            const travelTicks = 24 + s * 3
            this.projectiles.push({
              kind: 'stinger_sub',
              anis: [
                'passiveobject/character/gunner/animation/stinger/subnormal.ani',
                'passiveobject/character/gunner/animation/stinger/subdodge.ani',
              ],
              x: p.x,
              y: p.y,
              z: p.z,
              vx: (dstX - p.x) / travelTicks,
              vy: (dstY - p.y) / travelTicks,
              vz: -p.z / travelTicks,
              dir: p.dir,
              elapsedMs: 0,
              maxLifeMs: 900,
              damage: p.damage,
              knockbackX: p.knockbackX,
              launchVz: p.launchVz,
              reaction: 'down',
              pierceLeft: 99,
              hitMobIds: new Set(),
            })
          }
        }
        continue
      }

      // 5. FM-92 Stinger Homing Sub-Warhead -> Ground Explosion!
      if (p.kind === 'stinger_sub') {
        p.x += p.vx
        p.y += p.vy
        p.z += p.vz
        if (p.z <= 0 || p.elapsedMs >= p.maxLifeMs) {
          this.projectiles.splice(i, 1)
          // t138：stinger.skl 无 [shake screen] → 回退原 240/2.0
          this.applySkillShake(75, 240, 2.0, pctx, 'stinger-sub')
          this.aniVfxs.push({
            anis: [
              'passiveobject/character/gunner/animation/stinger/expfloornormal.ani',
              'passiveobject/character/gunner/animation/stinger/expnormal.ani',
              'passiveobject/character/gunner/animation/stinger/expdodge.ani',
            ],
            x: p.x,
            y: p.y,
            z: 0,
            flipX: false,
            elapsedMs: 0,
            maxLifeMs: 460,
          })
          this.warnOnce('t66:skill-rect:projectile:stinger_sub', '[t66/B-07] 矩形命中判定回退（飞弹子子弹爆炸矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(p.x - 95, p.x + 95, p.y - 54, p.y + 54, p.damage, p.knockbackX, p.launchVz, 'down', pctx)
        }
        continue
      }

      // 6. Awakening #54 Satellite Beam -> Autonomous Monster Tracking & Multi-Hit!
      if (p.kind === 'satellite_beam') {
        let nearest: LiveMonster | null = null
        let bestD = 99999
        for (const m of this.monsters) {
          if (m.state === 'dead' || m.hp <= 0) continue
          const d = Math.hypot(m.x - p.x, m.y - p.y)
          if (d < bestD) { bestD = d; nearest = m }
        }
        if (nearest) {
          const dx = nearest.x - p.x
          const dy = nearest.y - p.y
          if (Math.abs(dx) > 4) p.x += Math.sign(dx) * Math.min(Math.abs(dx), 2.8)
          if (Math.abs(dy) > 3) p.y += Math.sign(dy) * Math.min(Math.abs(dy), 1.9)
        }
        p.tickAccumMs = (p.tickAccumMs ?? 0) + dtMs
        if (p.tickAccumMs >= 240) {
          p.tickAccumMs -= 240
          this.warnOnce('t66:skill-rect:projectile:satellite_beam', '[t66/B-07] 矩形命中判定回退（#54 卫星射线矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(p.x - 52, p.x + 52, p.y - 34, p.y + 34, p.damage, 3, 0, 'damage', pctx)
        }
        if (p.elapsedMs >= p.maxLifeMs) this.projectiles.splice(i, 1)
        continue
      }

      // 7. Arcing Grenades (#56/#57/#58)
      if (p.kind === 'grenade') {
        p.x += p.vx
        p.z += p.vz
        // 投掷物重力：profile lineA.projectileGravityPxPerSecSq.grenade（provisional：旧 0.42 px/tick² ×60²=1512 px/s²）。
        p.vz -= (this.profile.lineA.projectileGravityPxPerSecSq.grenade * dtSec) / this.profile.tickHz
        const hitMob = this.monsters.find(
          (m) => m.state !== 'dead' && m.hp > 0 && Math.abs(m.x - p.x) <= 36 && Math.abs(m.y - p.y) <= 32 && Math.abs(m.z + 36 - p.z) <= 44,
        )
        if (hitMob || p.z <= 0 || p.elapsedMs >= p.maxLifeMs) {
          this.projectiles.splice(i, 1)
          const expAnis =
            p.statusKind === 'electro'
              ? [
                  'passiveobject/character/gunner/animation/grenadelightbombairnormal.ani',
                  'passiveobject/character/gunner/animation/grenadelightbombairdodge.ani',
                ]
              : p.statusKind === 'freeze'
                ? [
                    'passiveobject/character/gunner/animation/grenadeicebombairnormal.ani',
                    'passiveobject/character/gunner/animation/grenadeicebombairdodge.ani',
                  ]
                : [
                    'passiveobject/character/gunner/animation/grenadenonebombairnormal.ani',
                    'passiveobject/character/gunner/animation/grenadenonebombairdodge.ani',
                  ]
          this.aniVfxs.push({
            anis: expAnis,
            x: p.x,
            y: p.y,
            z: Math.max(12, p.z),
            flipX: false,
            elapsedMs: 0,
            maxLifeMs: 420,
          })
          this.warnOnce('t66:skill-rect:projectile:grenade', '[t66/B-07] 矩形命中判定回退（grenade 爆炸矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(
            p.x - 108,
            p.x + 108,
            p.y - 62,
            p.y + 62,
            p.damage,
            p.knockbackX,
            p.launchVz,
            'down',
            pctx,
            p.statusKind,
          )
        }
        continue
      }

      // 8. Linear Projectiles: Normal Bullets, Gatling, Steyr Shell, Cannonball, X-1 Extruder Sphere
      p.x += p.vx
      p.y += p.vy
      p.z = Math.max(0, p.z + p.vz)

      // Check destructible room objects along trajectory
      this.damageBreakablesInBox(p.x - 24, p.x + 24, p.y - 24, p.y + 24, pctx)

      // X-1 Extruder Sphere drags hit monsters along with it until detonation!
      if (p.kind === 'extruder_ball') {
        for (const m of this.monsters) {
          if (m.state !== 'dead' && m.hp > 0 && Math.abs(m.x - p.x) <= 78 && Math.abs(m.y - p.y) <= 58) {
            m.x = Math.max(minX, Math.min(maxX, p.x + p.dir * 18))
            m.y = p.y
          }
        }
        if (p.elapsedMs >= p.maxLifeMs || p.x <= minX || p.x >= maxX) {
          this.projectiles.splice(i, 1)
          // t138：extruder.skl [shake screen] = 5 100（球爆与开火同用技能级标签；无标签回退原 520/4.2）
          this.applySkillShake(71, 520, 4.2, pctx, 'extruder-ball')
          this.aniVfxs.push({
            anis: [
              'passiveobject/character/gunner/animation/extruder/exp1.ani',
              'passiveobject/character/gunner/animation/extruder/exp2.ani',
              'passiveobject/character/gunner/animation/extruder/exp3.ani',
            ],
            x: p.x,
            y: p.y,
            z: 24,
            flipX: p.dir < 0,
            elapsedMs: 0,
            maxLifeMs: 620,
          })
          this.warnOnce('t66:skill-rect:projectile:extruder_ball', '[t66/B-07] 矩形命中判定回退（extruder 子弹矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(p.x - 180, p.x + 180, p.y - 96, p.y + 96, p.damage, p.knockbackX, p.launchVz, 'down', pctx)
        }
        continue
      }

      // Check monster collision
      let consumed = false
      for (const mob of this.monsters) {
        if (mob.state === 'dead' || mob.hp <= 0 || p.hitMobIds.has(mob.objId)) continue
        if (Math.abs(mob.x - p.x) <= 36 && Math.abs(mob.y - p.y) <= 34 && p.z <= mob.z + 96) {
          p.hitMobIds.add(mob.objId)
          if (p.kind === 'steyr') {
            // Initial penetration hit + embed sticky delayed warhead!
            this.aniVfxs.push({
              anis: ['character/gunner/effect/animation/hiteffect/steyrhit.ani'],
              x: mob.x,
              y: mob.y,
              z: mob.z + 42,
              flipX: p.dir < 0,
              elapsedMs: 0,
              maxLifeMs: 240,
            })
            this.damageSingleMonster(mob, Math.round(p.damage * 0.35), 14, 0, 'damage', pctx)
            this.projectiles.push({
              kind: 'steyr_stuck',
              anis: ['passiveobject/character/gunner/animation/subweaponbulletsteyrhit.ani'],
              x: mob.x,
              y: mob.y,
              z: mob.z + 38,
              vx: 0,
              vy: 0,
              vz: 0,
              dir: p.dir,
              elapsedMs: 0,
              maxLifeMs: 760,
              damage: Math.round(p.damage * 0.85),
              knockbackX: 34,
              launchVz: 5.2,
              reaction: 'down',
              pierceLeft: 1,
              hitMobIds: new Set(),
              stuckMob: mob,
            })
            consumed = true
            break
          }
          if (p.kind === 'cannon') {
            consumed = true
            break
          }
          // Normal / Gatling bullet impact spark
          this.aniVfxs.push({
            anis: ['character/gunner/effect/animation/hiteffect/updefault.ani'],
            x: mob.x,
            y: mob.y,
            z: Math.max(24, p.z),
            flipX: p.dir < 0,
            elapsedMs: 0,
            maxLifeMs: 180,
          })
          // 普攻子弹：launchPxPerSec 为 .atk [lift up] px/s → 换成 damageSingleMonster 的 px/tick 入参（其内 ×tickHz×scale）；
          // 其它投掷物（技能）仍走旧 launchVz px/tick（数据化归线 B/t20）。
          const launchVzArg = p.launchPxPerSec !== undefined ? p.launchPxPerSec / this.profile.tickHz : p.launchVz
          // t137：子弹 `.atk [hit wav]`（p.hitWav 由普攻子弹/跳跃子弹创建时写入；技能子弹无）
          this.damageSingleMonster(mob, p.damage, p.knockbackX, launchVzArg, p.reaction, pctx, undefined, p.hitWav)
          p.pierceLeft--
          if (p.pierceLeft <= 0) {
            consumed = true
            break
          }
        }
      }

      if (consumed || p.elapsedMs >= p.maxLifeMs || p.z <= 0 || p.x < minX - 40 || p.x > maxX + 40) {
        if (p.kind === 'cannon') {
          this.aniVfxs.push({
            anis: [
              'passiveobject/common/animation/fireexplosion.ani',
              'passiveobject/common/animation/fireexplosionparticle1.ani',
            ],
            x: p.x,
            y: p.y,
            z: Math.max(16, p.z),
            flipX: false,
            elapsedMs: 0,
            maxLifeMs: 420,
          })
          this.warnOnce('t66:skill-rect:projectile:cannon', '[t66/B-07] 矩形命中判定回退（#73 加农炮弹矩形）：applyHitboxDamage 硬编码盒，provisional（无 0x0F 帧框/投射物或爆炸类效果；登记见 docs/impl/battle-feel.md §15）')
          this.applyHitboxDamage(p.x - 120, p.x + 120, p.y - 64, p.y + 64, p.damage, p.knockbackX, p.launchVz, 'down', pctx)
        }
        this.projectiles.splice(i, 1)
      }
    }
  }

  private findGrabbableMonsterInBox(minX: number, maxX: number, minY: number, maxY: number): LiveMonster | null {
    for (const mob of this.monsters) {
      if (mob.state === 'dead' || mob.hp <= 0) continue
      if (mob.x >= minX && mob.x <= maxX && mob.y >= minY && mob.y <= maxY) {
        return mob
      }
    }
    return null
  }

  private damageBreakablesInBox(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    pctx?: DungeonPlayerContext,
  ): void {
    for (const br of this.breakables) {
      if (br.state === 'destroyed') continue
      if (
        br.x + br.widthX * 0.5 >= minX &&
        br.x - br.widthX * 0.5 <= maxX &&
        br.y + br.widthY >= minY &&
        br.y - br.widthY <= maxY
      ) {
        if (br.canDestroy) {
          br.state = 'destroyed'
          br.stateMs = 0
          if (br.destroyWav) void this.audio.playSfxTag(br.destroyWav)
          this.onBreakableDestroyed(br, pctx)
        } else if (br.state === 'intact') {
          br.state = 'shaking'
          br.stateMs = 0
          if (br.hitWav) void this.audio.playSfxTag(br.hitWav)
        }
      }
    }
  }

  /** ROOM-02（AI-09）：可破坏物破坏 → 1:42 DIE_MONSTER isObject=true（服务端按 body[26] 标识）＋本地生成预生成掉落（0:29 对象条目 uid）。 */
  private onBreakableDestroyed(br: LiveBreakable, pctx?: DungeonPlayerContext): void {
    if (br.dieSent) return
    br.dieSent = true
    this.client.sendDieMonster(br.poId, pctx?.selfActorId ?? 0, true)
    if (br.dropObjId !== undefined && br.dropObjId > 0 && br.dropItemId !== undefined) {
      const itemId = br.dropItemId
      if (itemId > 0) {
        void this.tooltipEngine.loadItem(itemId)
        void this.catalog.getItemIcon(itemId)
      }
      this.drops.push({
        objId: br.dropObjId,
        itemId,
        count: Math.max(1, br.dropCount ?? 1),
        x: br.x,
        y: br.y,
        z: 4,
        vz: 4.2,
        pickedSent: false,
      })
    }
  }

  /**
   * 命中判定：3D AABB 相交（线 A，BOX-01/03）。
   * 旧实现是对 mob.x/mob.y 的 2D 点入矩形（无 Z、无体型、无 hurtbox）；现在：
   *  - 攻击盒 = 调用方给出的 XY 矩形 + profile.lineA.hitboxes.playerAttackZMin..playerAttackDepth（Z 深度）；
   *  - 受击盒 = 怪物 hurtbox（.mob width/floatingHeight 数据驱动 + profile lineA 缺省；down 时高度 28）；
   *  - 相交用严格不等（boxesOverlap，与 Go Rect3D.Overlaps 同语义）。
   * 帧级 .ani 0x0F 框（普攻普攻 attack3 帧 2/3）走 tryNormalAttackFrameHit；EXE 激活/去重函数未定位（t1 §8.2）。
   */
  private applyHitboxDamage(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    baseDamage: number,
    knockbackX: number,
    launchVz: number,
    reaction: 'damage' | 'down' | 'none',
    pctx: DungeonPlayerContext,
    statusKind?: 'electro' | 'freeze' | 'stun',
    /** t138：命中特效 `.ani`（仅专属技能表现分支传入；null/缺省 = 不追加，不影响判定/伤害）。 */
    hitAni?: string | null,
  ): void {
    this.damageBreakablesInBox(minX, maxX, minY, maxY, pctx)
    const hb = this.profile.lineA.hitboxes
    const atkBox: Box3D = {
      x: minX,
      y: minY,
      z: hb.playerAttackZMin,
      w: maxX - minX,
      h: maxY - minY,
      d: hb.playerAttackDepth,
    }
    let hitAny = false
    for (const mob of this.monsters) {
      if (mob.state === 'dead' || mob.hp <= 0) continue
      if (boxesOverlap(atkBox, this.mobHurtBox(mob))) {
        hitAny = true
        this.damageSingleMonster(mob, baseDamage, knockbackX, launchVz, reaction, pctx, statusKind)
        // t138：专属表现技能的命中特效（hitAni 非空）；t139（CF-27）：通用矩形技能（hitAni 缺省/undefined）补默认中性火花；
        // hitAni === null 为显式不追加（保留 t138 语义）。每怪每 tick 最多 1 个默认火花（多段/多调用去重）。
        if (hitAni) this.spawnHitFxAt(hitAni, mob.x, mob.y, mob.z + 30)
        else if (hitAni !== null) this.spawnDefaultHitFx(mob)
      }
    }
    if (hitAny) {
      // hitstop 独立顿帧：静态未定位（t1 §8.1）；profile 默认 0=不启用；旧 TS 写死 2 tick 作废。
      if (this.profile.lineA.hitstop.ticks > 0) {
        this.hitstopTicks = Math.max(this.hitstopTicks, this.profile.lineA.hitstop.ticks)
      }
    }
  }

  /**
   * t138：在命中点生成真实的命中特效 `.ani`（世界坐标；t148：寿命优先取非哨兵帧累计时长，缺缓存回退 200ms）。
   * 不播放音效（t137：aniVfxs 帧 sound 循环负责；命中音效走 .atk [hit wav] 通道）。
   */
  private spawnHitFxAt(aniPath: string, x: number, y: number, z: number): void {
    const ani = this.res.getCachedAni(aniPath)
    const dur = aniActionDurationMs(ani)
    const lifeMs = dur && dur.durationMs > 0 ? dur.durationMs : 200
    this.aniVfxs.push({
      anis: [aniPath],
      x,
      y,
      z,
      flipX: this.pFacingLeft,
      elapsedMs: 0,
      maxLifeMs: lifeMs,
    })
  }

  /**
   * t138：技能屏幕震动消费 `.skl [shake screen]`（`sklParser` 已解析：首值→shakeIntensity、次值→shakeMs）。
   * 有标签 → 用 PVF 数据（强度直接作像素幅度，强度→px 映射尚未在 PC 实证，[待证]）；无标签/未就绪 → 保留原硬编码回退并告警一次。
   * 仅影响镜头震动强度/时长，不影响判定/伤害。
   */
  private applySkillShake(
    skillId: number,
    fallbackMs: number,
    fallbackAmp: number,
    pctx: DungeonPlayerContext,
    site: string,
  ): void {
    const spec = this.catalog.peekSkillCombatSpec(pctx.selfJob, skillId)
    if (spec && spec.shakeMs > 0) {
      this.shakeMs = spec.shakeMs
      this.shakeAmp = spec.shakeIntensity > 0 ? spec.shakeIntensity : fallbackAmp
      this.warnOnce(
        `t138:shake:${skillId}:${site}`,
        `[t138] 屏幕震动来自 .skl [shake screen]：技能 #${skillId} ${site} → shakeMs=${this.shakeMs}、shakeAmp=${this.shakeAmp}（强度=像素幅度，待证）`,
      )
    } else {
      this.shakeMs = fallbackMs
      this.shakeAmp = fallbackAmp
      this.warnOnce(
        `t138:shake-fallback:${skillId}:${site}`,
        `[t138] 技能 #${skillId} ${site} 无 .skl [shake screen] 数据（未就绪或未写标签）→ 回退原硬编码 ${fallbackMs}ms/${fallbackAmp}`,
      )
    }
  }

  /**
   * 剑士近战普攻帧级命中（线 A，BOX-01/06）：
   *   - 取 pctx.selfRig 的 body 层 `.ani`（与 drawPaperdoll 同一路径与时钟），用 sampleFrameBoxes 按帧 delay_ms 取 0x0F attackBoxes；
   *   - attack1/2 的 `.ani` 无 0x0F 攻击框（t2 §4，来源未定位）→ 用 profile lineA.hitboxes.playerAttack1/2Fallback（provisional），
   *     生效帧与 Go 内核一致：帧索引 2..5；
   *   - attack3 用真实 `.ani` 帧 2/3 的 box（x-32,y-13,z0,w179,h26,d94 / x15,y-13,z1,w137,h26,d138）；
   *   - 3D AABB 与 mobHurtBox 相交；每目标每次攻击只命中一次（hitMobs）；不再用「按键当帧一次性
   *     2D 矩形（x±130, y±42）」的旧逻辑。EXE 的激活/去重函数未定位，本轮按帧 delay_ms 逐帧采样并单次命中去重（provisional）。
   */
  private stepMeleeFrameHit(act: ActiveSkillAction, pctx: DungeonPlayerContext): void {
    const melee = act.melee
    if (!melee) return
    const stem = (this.pMotion === 'attack' ? 'attack1' : this.pMotion).toLowerCase()
    const animClock = this.pDashing ? this.pMotionMs * 1.55 : this.pMotionMs
    this.stepMeleeFrameHitFor(melee, stem, animClock, pctx)
  }

  /**
   * t49：帧级近战判定通用实现（地面普攻/冲刺/跳跃共用；时钟由调用方按攻速缩放后传入）。
   * 逻辑与线 A 版本一致：`.ani` 当前帧 0x0F 框 → boxToWorld → 3D AABB；attack1/2 无 0x0F 帧框时在帧 2..5 用 profile 回退表；
   * `.ani` 未缓存（首击异步窗口）时：有 fallbackBox（冲刺/跳跃）用该局部框近似，否则 attack1/2 用 profile 回退。
   */
  private stepMeleeFrameHitFor(melee: MeleeHitState, stem: string, animClock: number, pctx: DungeonPlayerContext): void {
    const prof = this.profile
    const hb = prof.lineA.hitboxes
    const rig = pctx.selfRig
    let localBoxes: Box3D[] = []
    let frameIdx = -1
    let aniReady = false
    if (rig) {
      const bodyLayer = rig.layers.find((l) => l.partType === 'body') ?? rig.layers[0]
      if (bodyLayer) {
        const aniPath = bodyLayer.anis[stem] ?? `${bodyLayer.layerDir}/${stem}.ani`
        const ani = this.res.getCachedAni(aniPath)
        if (ani) {
          aniReady = true
          const sampled = sampleFrameBoxes(ani.frames, animClock)
          if (sampled) {
            frameIdx = sampled.frameIdx
            localBoxes = sampled.attackBoxes
          }
        }
      }
    }
    if (localBoxes.length === 0) {
      // .ani 无 0x0F 帧框（attack1/2，t2 §4）或 `.ani` 尚未缓存（首次攻击异步载入中，数据未就绪）→
      // 用 profile lineA.hitboxes 的可配置 fallback 表（provisional；attack3 用 attack2 fallback 占位，并在此注明）。
      // 数据就绪后（aniReady）才以帧框为准；attack3 帧 2/3 的帧窗内才有框，其余帧不命中。
      if (!aniReady) {
        // t66（B-10）：`.ani` 未就绪的 fallback 分支逐处带动作名告警（provisional 回退；t65 数据层 B-10 在 profile 侧标注来源）
        if (melee.fallbackBox) {
          this.warnOnce(
            `t66:b10-fallback:${stem}:localbox`,
            `[t66/B-10] 动作 ${stem} 的 .ani 未就绪 → 用该动作的局部 fallbackBox 近似判定（provisional；非 .ani 0x0F 帧框；登记 docs/impl/battle-feel.md §15）`,
          )
          localBoxes = [melee.fallbackBox]
        } else if (stem === 'attack1' || stem === 'attack2') {
          this.warnOnce(
            `t66:b10-fallback:${stem}:profile`,
            `[t66/B-10] 动作 ${stem} 的 .ani 未就绪 → 用 profile.lineA.hitboxes.${stem === 'attack1' ? 'playerAttack1Fallback' : 'playerAttack2Fallback'} 矩形（provisional；t49/t65 数据层标注）`,
          )
          localBoxes = [stem === 'attack1' ? hb.playerAttack1Fallback : hb.playerAttack2Fallback]
        }
      } else if (isPlayerAttackFallbackFrame(frameIdx, hb.playerAttackFrameWindow ?? [2, 5]) && (stem === 'attack1' || stem === 'attack2')) {
        // t66（B-10）：.ani 就绪但无 0x0F 帧框（attack1/2）→ 帧窗 2..5 内用 profile 回退矩形（带动作名告警）
        this.warnOnce(
          `t66:b10-fallback:${stem}:frame2to5`,
          `[t66/B-10] 动作 ${stem} 的 .ani 无 0x0F 帧框（t2 §4）→ 帧窗 2..5 用 profile.lineA.hitboxes.${stem === 'attack1' ? 'playerAttack1Fallback' : 'playerAttack2Fallback'} 矩形判定（provisional；帧 ${frameIdx}）`,
        )
        localBoxes = [stem === 'attack1' ? hb.playerAttack1Fallback : hb.playerAttack2Fallback]
      } else {
        // 数据就绪但当前帧无 0x0F 框（attack3 帧 0/1/4..8、dashattack/jumpattack 非框帧、枪手无框动作）→ 不命中
        return
      }
    }
    if (localBoxes.length === 0) return
    const dir: 1 | -1 = this.pFacingLeft ? -1 : 1
    for (const lb of localBoxes) {
      const atkBox = boxToWorld(lb, this.px, this.py, this.pz, dir)
      this.damageBreakablesInBox(atkBox.x, atkBox.x + atkBox.w, atkBox.y, atkBox.y + atkBox.h, pctx)
      for (const mob of this.monsters) {
        if (mob.state === 'dead' || mob.hp <= 0) continue
        if (melee.hitMobs.has(mob.objId)) continue
        // t52（X 普攻 Y 判定）：`.ani` 帧框 Y 半深仅 13–16（jumpattack/attack3/fallback），叠加 `.mob depth→halfH=5` 后
        // 有效 |dy| ≤ 18–21px（旧版近战为 py±42）→ 2.5D 站位下 X 普攻频繁打空（t50 实测）。Y 方向改同源容差
        // meleeAttackYHalfDepth（boxHalfH 与目标 hurtbox halfH 取大，|dy| ≤ PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42 必相交）；
        // X/Z 仍用 `.ani` 帧框几何（单侧朝向/boxToWorld 不变）。provisional，告警见 meleeAttackYHalfDepth 注册说明。
        const mobDim = this.mobHurtDimsOf(mob)
        const mobBox = hurtBoxAt(mob.x, mob.y, mob.z, mobDim)
        const boxHalfH = Math.max(1, Math.round(atkBox.h / 2))
        // t66（B-09 消费点，t65 数据层新接口）：容差走 profile 可选覆盖 `combat.meleeAttack.verticalTolerancePx`
        // 或回退 `ext:player.melee.verticalTolerancePx`（缺省 42）——warnings/fallbackUsed 经 warnOnce 输出（去重）。
        const meleeTolW: string[] = []
        const meleeTolF: string[] = []
        const meleeTol = resolveMeleeYTolerance({ profile: this.versionProfile as unknown as { combat?: import('./data-pvf/types.ts').CombatSection | null } | null, warnings: meleeTolW, fallbackUsed: meleeTolF })
        for (const w of meleeTolW) this.warnOnce(`t66:b09-melee-tol:${w}`, w)
        this.warnOnce(
          't66:b09-melee-tol:info',
          `[t66/B-09] 近战 Y 容差 = ${meleeTol.tolerancePx}px（来源 ${meleeTol.source}；profile.combat.meleeAttack.verticalTolerancePx 可覆盖，缺省回退 ext:player.melee.verticalTolerancePx=42；provisional 旧 web 现状）`,
        )
        const yHalf = meleeAttackYHalfDepth({ boxHalfH, targetHalfH: mobDim.halfH, tolerance: meleeTol.tolerancePx })
        const cy = atkBox.y + atkBox.h / 2
        const atkBoxY: Box3D = { ...atkBox, y: cy - yHalf, h: yHalf * 2 }
        if (!boxesOverlap(atkBoxY, mobBox)) continue
        melee.hitMobs.add(mob.objId)
        // 与 Go 同单位：melee.liftUpPxPerSec = 原始 .atk [lift up]（px/s）；
        // damageSingleMonster 的 launchVz 入参是旧 px/tick 语义（内部 ×tickHz×liftUpVz.scale），故此处 /tickHz 换算，
        // 结果 = liftUpPxPerSec × scale（px/s），与 Go applyPlayerHit 的 info.LiftUp×scale 一致。
        this.damageSingleMonster(
          mob,
          melee.damage,
          melee.pushAside,
          melee.liftUpPxPerSec / this.profile.tickHz,
          melee.reaction,
          pctx,
          melee.statusKind,
          // t137：`.atk [hit wav]`（空=不播）
          melee.hitWav,
        )
        // t138：剑士普攻三段（attack1/2/3）命中时追加真实命中特效（common/hiteffect，200ms 3 帧；`.atk` 无 hit effect 字段）。
        // 仅在命中成功后生成、不参与判定/伤害。
        // t139（CF-27）：其他职业普攻 / 剑士冲刺·跳跃普攻 / 帧级技能命中（此前无火花）→ 补默认中性火花（每怪每 tick 限 1，不重复 t138 剑士普攻）。
        const t138Covered =
          pctx.selfJob === 0 && (stem === 'attack1' || stem === 'attack2' || stem === 'attack3')
        if (t138Covered) {
          const hitFx = NORMAL_ATTACK_HIT_FX[0]
          if (hitFx) this.spawnHitFxAt(hitFx, mob.x, mob.y, mob.z + 30)
        } else {
          this.spawnDefaultHitFx(mob)
        }
        if (prof.lineA.hitstop.ticks > 0) {
          this.hitstopTicks = Math.max(this.hitstopTicks, prof.lineA.hitstop.ticks)
        }
      }
    }
  }

  /**
   * t49：怪物受击盒（3D AABB）改用 t48 纯函数：.mob width/depth + `.ani` 0x0E 帧框（攻击动作 .ani 的 damageBoxes，provisional）
   * → halfW/halfH/height；倒地用 heightDown=28。数据缺失回退与告警由 resolveMobHurtDims 产出（去重输出）。
   */
  private mobHurtDimsOf(mob: LiveMonster) {
    const down = mob.state === 'down'
    const attackAni = down ? undefined : this.res.getCachedAni(mob.def?.anis.attack ?? '')
    const dims = resolveMobHurtDims(
      this.versionProfile,
      {
        width: mob.def?.parsed?.width ?? mob.def?.width,
        depth: mob.def?.depth,
        floatingHeight: mob.def?.floatingHeight,
      },
      { down, ...(attackAni ? { aniDamageBoxes: damageBoxHurtDimsFromAni(attackAni) } : {}) },
    )
    for (const w of dims.warnings) this.warnOnce(`hurtdims:${w}`, `[t49] ${w}`)
    return dims
  }

  private mobHurtBox(mob: LiveMonster): Box3D {
    return hurtBoxAt(mob.x, mob.y, mob.z, this.mobHurtDimsOf(mob))
  }

  /**
   * t49：玩家 hurtbox（3D AABB）改用 t48 纯函数：.chr [width]/[depth]（JobClassMeta；gunner/atfighter 40/10 → halfW 20/halfH 5）
   * → halfW/halfH/height（92）；缺 .chr 尺寸回退 22/16/92 并告警。`pChrDims` 在 stepDungeon 每 tick 由 pctx.selfJob 刷新。
   */
  private playerHurtBox(): Box3D {
    const dims = resolvePlayerHurtDims(this.versionProfile, this.pChrDims)
    for (const w of dims.warnings) this.warnOnce(`phurtdims:${w}`, `[t49] ${w}`)
    return hurtBoxAt(this.px, this.py, this.pz, dims)
  }

  private damageSingleMonster(
    mob: LiveMonster,
    baseDamage: number,
    knockbackX: number,
    launchVz: number,
    reaction: 'damage' | 'down' | 'none' | 'damage except human',
    pctx: DungeonPlayerContext,
    statusKind?: 'electro' | 'freeze' | 'stun',
    /** t137：所用 `.atk` 的 [hit wav]（命中成功时播；空=无）。 */
    hitWav?: string,
  ): void {
    if (mob.state === 'dead' || mob.hp <= 0) return
    // 起身无敌（standUpInvincibleMs.pve=500ms）：无敌期间不接受伤害与受击（线 A，BOUNCE-02）。
    if (mob.invulnMs > 0) return
    const dir = this.pFacingLeft ? -1 : 1
    const isAerialHit = mob.z > 12
    const isBackHit = (dir > 0 && !mob.facingLeft) || (dir < 0 && mob.facingLeft)
    // 线 B（§8.1#1）：伤害/暴击/背击/浮动经 computeDamage（profile.combat 数据驱动 + 显式回退表；默认值同旧硬编码，
    // 全部 provisional 并逐项告警去重）。versionProfile 由 main.ts 按版本识别注入（exact 才进入玩法）。
    const combatHit = computeDamage({
      profile: this.versionProfile as unknown as VersionProfile,
      attackPower: baseDamage,
      backAttack: isBackHit,
    })
    const crit = combatHit.crit
    let dmg = combatHit.damage
    for (const w of combatHit.warnings) this.warnOnce(`combat:${w}`, `[combat] ${w}`)

    // Trigger Electrocution (`感电`) bonus lightning damage on hit!
    if (mob.electroMs > 0 && mob.electroBonusDmg > 0) {
      const eDmg = mob.electroBonusDmg
      dmg += eDmg
      this.aniVfxs.push({
        anis: ['character/gunner/effect/animation/empstorm/effect_emp_lightning_hit.ani'],
        x: mob.x,
        y: mob.y,
        z: mob.z + 40,
        flipX: false,
        elapsedMs: 0,
        maxLifeMs: 220,
      })
      this.dmgTexts.push({
        x: mob.x + 18,
        y: mob.y - 96 - mob.z,
        text: `+${eDmg}`,
        crit: false,
        isElectro: true,
        lifeMs: 720,
      })
    }

    // t66（B-05）：状态异常时长/附加伤害移入显式回退表（profile.statusEffects 可覆盖），逐项告警（不再硬编码静默）。
    if (statusKind) {
      const fx = resolveT66StatusEffects(this.versionProfile)
      for (const w of fx.warnings) this.warnOnce(`t66:stat:${w}`, w)
      if (statusKind === 'electro') {
        mob.electroMs = fx.values.electroDurationMs
        mob.electroBonusDmg = Math.max(fx.values.electroBonusMin, Math.round(baseDamage * fx.values.electroBonusPct))
      } else if (statusKind === 'freeze') {
        mob.freezeMs = fx.values.freezeDurationMs
      } else if (statusKind === 'stun') {
        mob.stunMs = fx.values.stunDurationMs
      }
    }

    mob.hp = Math.max(0, mob.hp - dmg)
    this.targetMonster = mob

    // t137：命中音效（数据驱动；逐 hit 一次）：玩家攻击命中 → 所用 `.atk [hit wav]`；
    // 怪物受击 → `.mob [damage sound]`；致死 → `.mob [die sound]`（在下方死亡分支播）。
    // [待证] PC 精确触发帧/多段命中节流未实测；空标签不播。
    if (hitWav) void this.audio.playSfxTag(hitWav)
    if (mob.hp > 0) {
      if (mob.def?.damageSound) void this.audio.playSfxTag(mob.def.damageSound)
      // t147：`.act [MOTION][SOUND]` 受击动作（damage1）起手首条（[推断/中]；与 `.mob [damage sound]` 同标签 → 去重不重播）
      const actDmgTag = mob.def?.actDamageSound ?? ''
      if (actDmgTag && actDmgTag !== mob.def?.damageSound) void this.audio.playSfxTag(actDmgTag)
    }

    this.totalHitsDealt++
    if (isAerialHit || isBackHit || this.comboCount >= 2) {
      this.bonusTechHits++
    }
    this.comboCount++
    this.maxCombo = Math.max(this.maxCombo, this.comboCount)
    this.comboExpireMs = 2800

    this.dmgTexts.push({
      x: mob.x + Math.round((Math.random() - 0.5) * 24),
      y: mob.y - 78 - mob.z,
      // t139（CF-20）：PC 实测暴击数字「暴击 94」→ 暴击时前缀「暴击 」；普通伤害仍为纯数字（PC 实测「12」）。[待证] 字号/颜色未改。
      text: crit ? `暴击 ${dmg}` : String(dmg),
      crit,
      lifeMs: 820,
    })

    // 线 A 受击硬直/击退/浮空（sub_5062F0，t1 §5.2）：profile 驱动；不再用旧 TS 的即时跳位、
    // weightScale=45000/weight、hitstunMs=clamp(520-0.22*recov,220,560) 自造公式。
    // 初速：reaction damage(1)→800 px/s、down(2)→400 px/s、none(0)→else 分支（400/150 与插值取 min）；
    // delay=trunc(hitStopRaw*0.01*333)=199ms（hitStopRaw=60 为 provisional/工具默认/待 t4 校准）；
    // 减速：-1000*speed/delay 的整数截断（随朝向取反）。击退由速度积分（stepMonsters）完成，不再瞬时跳位。
    // t80（SA2-05/06）：hitRecovery 异常 clamp + 硬直策略（默认 pc-evidence 不消费 hitRecovery 并显式告警；
    // profile.lineA.hitRecoveryPolicy='web-formula' 才走旧 web 公式）；.atk [push aside]/技能 knockbackX → 受击初速
    // （provisional ×3.6；0/缺失回退 reaction 原速）；accel 按最终 speed/delay 以同式重算。
    const reactionCls = reactionClass(reaction)
    const recSan = sanitizeT80MonsterHitRecovery(mob.def?.hitRecovery, this.profile.lineA.fallbacks.hitRecoveryMs)
    const hit = computeHitReaction(this.profile, {
      reactionClass: reactionCls,
      hitStopRaw: this.profile.lineA.hitStopRaw.value,
      hitRecovery: recSan.hitRecovery,
      mode: 'pve',
    })
    // 线 A（R1-A8）：hit.warnings 去重输出（同一消息只警告一次）；reaction=3 等 provisional 分支必须可见。
    for (const w of hit.warnings) {
      const wk = `hitwarn:${w}`
      if (this.warnedKeys.has(wk)) continue
      this.warnedKeys.add(wk)
      console.warn(`[line-a] ${w}`)
    }
    // t80/SA2-05：damage/down 硬直策略（默认 pc-evidence：沿用 computeHitReaction.delayMs、不消费 hitRecovery → 显式告警+登记；
    // profile.lineA.hitRecoveryPolicy='web-formula' 显式 opt-in → 旧 web 公式覆盖 delay（provisional，走 resolveMonsterHitstunMs））。
    const hitstunPol = resolveT80MonsterHitstun({
      profile: this.profile,
      versionProfile: this.versionProfile as VersionProfile | null,
      reactionClass: reactionCls,
      baseDelayMs: hit.delayMs,
      hitRecovery: recSan.hitRecovery,
    })
    // t83（round-7 F1/F5）：受击初速默认 = reaction 初速（damage 800 / down 400 px/s，sub_5062F0 class 1/2 已实证）；
    // knockbackX/.atk [push aside] **默认不消费**（仅诊断告警）；只有 profile 显式 lineA.pushAsidePolicy='legacy-go-times-3.6'
    // 才用旧 Go 近似 |knockbackX|×3.6（provisional、未实证）+ 告警 + fallbackUsed 登记。负值（语义未评估）回退 reaction 原速并登记待校准。
    const kbSpeed = resolveT80MonsterKnockbackSpeed({
      reactionSpeed: hit.speed,
      decayEnabled: hit.decayEnabled,
      knockbackX,
      profile: this.profile,
    })
    // 策略可能覆盖 delay（仅 opt-in web-formula）；写回 hit.delayMs，保持既有命名（physics R2-A4 源码断言锁定 hit.delayMs）。
    if (hitstunPol.delayMs !== hit.delayMs) hit.delayMs = hitstunPol.delayMs
    // 默认 reaction：kbSpeed.speed === hit.speed（800/400），accel 与旧实现一致（hit.accel = -trunc(1000×speed/delay)）；
    // opt-in legacy-go：按 |knockbackX|×3.6 重算 accel（-trunc(1000×speed/delay)）。
    const hitSpeedUsed = kbSpeed.speed
    const hitAccelUsed =
      hit.decayEnabled && hit.delayMs > 0 ? -Math.trunc((this.profile.hit.knockbackDecelPerMs * hitSpeedUsed) / hit.delayMs) : 0
    for (const w of [...recSan.warnings, ...hitstunPol.warnings, ...kbSpeed.warnings]) this.warnOnce(`t80:${w}`, w)
    const wr = this.roomMap?.walkRects[0]
    const rMinX = wr ? wr.x + 18 : 24
    const rMaxX = wr ? wr.x + wr.w - 18 : (this.roomMap?.width ?? 896) - 24
    if (!mob.grabbedByPlayer && mob.freezeMs <= 0) {
      mob.vx = dir * hitSpeedUsed
      mob.knockbackAccel = dir * hitAccelUsed
      // 浮空初速 / 状态（与 Go applyPlayerHit 同条件）：
      //   Go: if LiftUp>0 && (Reaction=="down" || !Grounded) → VZ=liftUp*scale; StateHit("hit")；
      //       否则若 Reaction=="down" → 直接 StateDown（DownTicks=配置）；
      //       否则 StateHit（地面受击，Hitstun=ceil(delayMs/tickMs)）。
      // 单位：launchVz 入参仍是旧技能表 px/tick（技能表现参数，数据化归线 B/t20）→ ×tickHz = px/s；
      //       普攻（stepMeleeFrameHit）传 .atk [lift up] 的 px/s 等价值（/tickHz），结果与 Go 同为 liftUp*scale px/s。
      const liftPx = launchVz * this.profile.tickHz * this.profile.lineA.liftUpVz.scale
      const mobGrounded = mob.z === 0 && mob.vz === 0
      if (liftPx > 0 && (reaction === 'down' || !mobGrounded)) {
        mob.vz = Math.max(mob.vz, liftPx)
      } else if (reaction === 'down') {
        mob.vz = 0
      }
      mob.x = Math.max(rMinX, Math.min(rMaxX, mob.x))
    }

    if (mob.hp <= 0 && !mob.deadSent) {
      mob.deadSent = true
      mob.grabbedByPlayer = false
      mob.state = 'dead'
      mob.stateMs = 0
      this.killCount++
      // t137：怪物死亡 → `.mob [die sound]`（provisional 时机=致死瞬间）
      if (mob.def?.dieSound) void this.audio.playSfxTag(mob.def.dieSound)
      // t147：`.act [MOTION][SOUND]` 倒地动作（down）起手首条（无 down 标签时用 damage1 的；与 `.mob [die sound]` 同标签去重）
      const actDownTag = mob.def?.actDownSound || mob.def?.actDamageSound || ''
      if (actDownTag && actDownTag !== mob.def?.dieSound) void this.audio.playSfxTag(actDownTag)
      this.client.sendDieMonster(mob.objId, pctx.selfActorId, false)
    } else if (reaction !== 'none' && mob.freezeMs <= 0) {
      const tms = 1000 / this.profile.tickHz
      const liftPx = launchVz * this.profile.tickHz * this.profile.lineA.liftUpVz.scale
      const mobGrounded = mob.z === 0 && mob.vz === 0
      // 状态名与 Go 统一（R1-A3）：浮空期间保持 hit，落地（或 reaction=down 且无 liftUp）才转 down。
      if (liftPx > 0 && (reaction === 'down' || !mobGrounded)) {
        mob.state = 'hit'
      } else if (reaction === 'down') {
        mob.state = 'down'
        mob.downTicksLeft = this.profile.lineA.downTicks.value
        // t147：倒地动作（down 的 .act）起手首条（非致死击倒；[推断/中]）；与本次已播的 .mob damage / act damage 同标签去重
        const actDownTag = mob.def?.actDownSound ?? ''
        if (actDownTag && actDownTag !== mob.def?.damageSound && actDownTag !== mob.def?.actDamageSound) {
          void this.audio.playSfxTag(actDownTag)
        }
      } else {
        mob.state = 'hit'
      }
      mob.stateMs = 0
      mob.hitstunMs = hit.delayMs
      mob.hurtTicks = hit.delayMs > 0 ? Math.ceil(hit.delayMs / tms) : 0
      // t102（t95 §3.5/§5 A5）：旧 Web 自造「受击后 aiCooldownMs = max(aiCooldownMs, hit.delayMs)」默认去除 → 受击不额外抬 AI 冷却；
      // 仅 profile `lineA.monsterCooldown.hitCooldownMode='hit-delay'` 显式 opt-in 才恢复旧行为（PC 受击硬直/冷却时机未定位 [待证]）。
      if (this.profile.lineA.monsterCooldown?.hitCooldownMode === 'hit-delay') {
        mob.aiCooldownMs = Math.max(mob.aiCooldownMs, hit.delayMs > 0 ? hit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs)
      }
    }
  }

  private stepMonsters(dtMs: number, pctx: DungeonPlayerContext): void {
    const prof = this.profile
    const dtSec = dtMs / 1000
    for (const m of this.monsters) {
      m.stateMs += dtMs
      // t124（CE-07 第一阶段）：多技能独立冷却每 tick 递减（[cooltime] 同索引；到 0 钳制）
      if (Array.isArray(m.skillCooldownsMs)) {
        for (let k = 0; k < m.skillCooldownsMs.length; k++) {
          const rem = m.skillCooldownsMs[k]
          if (rem > 0) m.skillCooldownsMs[k] = Math.max(0, rem - dtMs)
        }
      }
      if (m.invulnMs > 0) m.invulnMs = Math.max(0, m.invulnMs - dtMs)
      if (m.stunMs > 0) m.stunMs = Math.max(0, m.stunMs - dtMs)
      if (m.freezeMs > 0) m.freezeMs = Math.max(0, m.freezeMs - dtMs)
      if (m.electroMs > 0) m.electroMs = Math.max(0, m.electroMs - dtMs)

      // 线 A：垂直物理 px/s²（profile.physics.gravity=1500），半隐式 Euler（vz -= g*dt; z += vz*dt），
      // 与 core/sim stepGoblin 同序；旧 TS 0.42 px/tick²（=1512）与 Z 落地弹跳 ×0.28（无出处）作废。
      // 受击/倒地（hit/down）由下方 stepMonsterHurtTick 一并积分垂直物理（与 Go stepGoblin 同序，
      // 避免「前置通用垂直积分 + 受击分支」双重积分）；其余状态（air/attack/stay 等）由此处积分。
      if (m.state !== 'hit' && m.state !== 'down' && !m.grabbedByPlayer && (m.z > 0 || m.vz !== 0)) {
        m.vz -= prof.physics.gravity * dtSec
        m.z += m.vz * dtSec
        if (m.z <= 0) {
          m.z = 0
          // 水平反弹（0x5075B8，t1 §7）：落地时 X 轴 vx = trunc(vx × -0.2)（provisional 触发条件）。
          if (prof.lineA.horizontalBounce.enabledOnLand) {
            m.vx = bounceHorizontal(m.vx, prof.hit.bounceFactor)
            m.knockbackAccel = 0
          }
          // Z 轴落地弹跳：无 PC 静态证据默认禁用（profile lineA.groundBounce.enabled=false）；
          // 旧 TS 的 vz<-5.2 → vz=-vz*0.28 已移除，仅在 profile 显式开启时按配置执行。
          if (prof.lineA.groundBounce.enabled && m.vz < prof.lineA.groundBounce.threshold / prof.tickHz) {
            m.vz = -m.vz * prof.lineA.groundBounce.factor
          } else {
            m.vz = 0
          }
        }
      }

      if (m.state === 'dead') {
        m.fadeMs = Math.max(0, m.fadeMs - dtMs)
        continue
      }
      if (m.grabbedByPlayer || m.freezeMs > 0 || m.stunMs > 0) {
        continue
      }

      if (m.state === 'hit' || m.state === 'down') {
        // 线 A（R1-A3）：受击/倒地单 tick 与 Go stepGoblin 的 StateHit/StateDown 逐行镜像（同一 profile、同一顺序），
        // 统一约定见 docs/impl/line-a-physics.md §5.4：
        //   - 浮空期间命中后状态名 = hit（不再立即 down）；落地才切 down。
        //   - 击退线性减速（-1000*speed/delay 的整数截断）只在地面受击（hit && grounded）生效；
        //   - StateDown 不消费 knockbackAccel，仅 vx *= downFriction（与 Go 同，无 |vx|<1 截断）；
        //   - 落地水平反弹 trunc(vx×bounceFactor)；Z 轴弹跳默认禁用；downTicks 用尽 → idle + 起身无敌窗。
        const st: MonsterHurtState = {
          state: m.state,
          x: m.x,
          z: m.z,
          vx: m.vx,
          vz: m.vz,
          accel: m.knockbackAccel,
          grounded: m.z === 0 && m.vz === 0,
          hitstunTicks: m.hurtTicks,
          downTicks: m.downTicksLeft,
        }
        const res = stepMonsterHurtTick(prof, st)
        // 先写回纯函数算出的 vx/z/vz/accel（落地水平反弹已含在 res.vx 内），
        // 再把 dx 交给 moveMonsterX 做房间边界钳制/反弹（房间宽度语义保留在引擎侧；n=0 时 m.x 不变）。
        m.vx = res.vx
        m.knockbackAccel = res.accel
        m.z = res.z
        m.vz = res.vz
        const dxMove = res.x - st.x
        if (dxMove !== 0) this.moveMonsterX(m, dxMove)
        m.hurtTicks = res.hitstunTicks
        m.downTicksLeft = res.downTicks
        if (res.wokeUp) {
          m.state = 'stay'
          m.stateMs = 0
          m.vx = 0
          m.knockbackAccel = 0
          m.invulnMs = prof.hit.standUpInvincibleMs.pve
        } else {
          m.state = res.state === 'idle' ? 'stay' : res.state
          if (res.landed) m.stateMs = 0
        }
        continue
      }

      if (m.state === 'attack') {
        // 线 B（§8.1#5）：攻击节奏（命中时点 windupMs / 总时长 totalMs / 结束冷却 attackDelay×jitter）经 decideMonsterAction
        // （.mob [attack delay] 数据驱动 + 显式回退 220/520/1500ms，与旧常量同值；provisional 逐项告警去重）。
        const decision = decideMonsterAction({
          profile: this.versionProfile,
          mob: this.monsterCapsOf(m.def),
          state: {
            state: 'attack',
            stateMs: m.stateMs - dtMs,
            hitstunMs: m.hitstunMs,
            aiCooldownMs: m.aiCooldownMs,
            x: m.x,
            y: m.y,
            z: m.z,
            facingLeft: m.facingLeft,
            attackDidHit: m.attackDidHit,
          },
          target: { x: this.px, y: this.py, z: this.pz },
          dtMs,
          reach: this.monsterReachInput(m),
          attackAni: this.monsterAttackAniInput(m),
          attackIndex: m.attackIndex,
        })
        this.warnCombatOnce(decision.warnings)
        this.warnOnce(
          't55:mob-attack-timing',
          '[t55/t102] 怪物攻击时序：优先 `.mob [attack motion]` 的 `.ani` 帧时序（total=非哨兵帧 delay 累加、windup=首个 0x0F 框帧起点）；action-only 怪（无 attack motion）改取 `[attack action][0]` 的 `.act [BASE ANI]`（botticelli/chiefmong 等）；再按 attackSpeedScale（t102 默认 divide）缩放；无 `.ani` 时回退 220/520（provisional）',
        )
        if (decision.attack?.hitPoint && !m.attackDidHit) {
          m.attackDidHit = true
          const reach = decision.reachPx
          // t49（BOX-05/03 修正）：怪物攻击盒改为「单侧、朝向前伸」——面向左 x=[m.x-reach, m.x]，面向右 x=[m.x, m.x+reach]；
          // 旧实现 x=m.x-reach..m.x+reach 左右对称、不看朝向（背对玩家也能打到身后）。Y 纵深/Z 高度改用 t48 hurtbox
          // 维度（.mob width/depth → halfH；height 76），不再写死 y-34/h=68。windup/total 由 t48 已按 attackSpeed 缩放后给出，
          // 命中时点继续消费 decision.attack.hitPoint。尺寸数据缺失回退/告警由 resolveMobHurtDims 产出（去重）。
          const mobDims = resolveMobHurtDims(this.versionProfile, {
            width: m.def?.parsed?.width ?? m.def?.width,
            depth: m.def?.depth,
            floatingHeight: m.def?.floatingHeight,
          }, { down: false })
          for (const w of mobDims.warnings) this.warnOnce(`hurtdims:${w}`, `[t49] ${w}`)
          // t52（BF-R1-01）：攻击盒 Y 半深与「发起攻击」容差同源。t48 的 decide 在 |dy| <= verticalTolerancePx（回退 28）即发起；
          // t49 用 halfDepth = mobDims.halfH（goblin 5）+ 玩家 hurtbox halfH（.chr depth/2=5）→ 两盒 Y 相交需 |dy|<10，
          // |dy|∈[10,28] 必出招必落空（旧版命中 |dy|<=34 无此死区）。同源修复：halfDepth = max(mobHalfH, 容差 + 2 - 玩家 halfH)
          // → |dy| <= 容差时两盒 Y 必相交（容差外 decide 不发起）。单侧朝向与 reach 链保持不变。
          // t55（C，O3）：容差直接用 decide 本次实际消费的值（decide 内 need('ext:monster.attack.verticalTolerancePx') 同源），
          // 不再在引擎侧自读回退表 → decide 与攻击盒容差不可能分叉（profile 覆盖时也同步）。
          // t66（B-01）：decide 未回传 attackVerticalTolerancePx（仅旧路径/缺省）→ 显式回退 28 并告警来源
          // （ext:monster.attack.verticalTolerancePx 回退表；正常路径 decide 总会回传该值，走上面的来源说明）。
          const attackYTolFromDecide = decision.attackVerticalTolerancePx
          const attackYTol = typeof attackYTolFromDecide === 'number' && Number.isFinite(attackYTolFromDecide) ? attackYTolFromDecide : 28
          if (typeof attackYTolFromDecide !== 'number' || !Number.isFinite(attackYTolFromDecide)) {
            this.warnOnce(
              't66:b01-attack-y-tol-fallback',
              '[t66/B-01] 怪物攻击 Y 容差：decide 未回传 attackVerticalTolerancePx → 显式回退 28（ext:monster.attack.verticalTolerancePx 回退表；provisional）',
            )
          }
          const playerHalfH = resolvePlayerHurtDims(this.versionProfile, this.pChrDims).halfH
          const atkHalfDepth = monsterAttackBoxHalfDepth({ mobHalfH: mobDims.halfH, playerHalfH, verticalTolerancePx: attackYTol })
          this.warnOnce(
            't52:mob-atk-y',
            `[t52] 怪物攻击盒 Y 半深按发起容差同源：max(.mob halfH=${mobDims.halfH}, 容差 ${attackYTol} + 2 - 玩家 halfH ${playerHalfH}) = ${atkHalfDepth}px（provisional：旧版固定 y±34；容差来自 ext:monster.attack.verticalTolerancePx 回退表 28）`,
          )
          const mobAtkBox = mobAttackBoxAt({
            x: m.x,
            y: m.y,
            z: m.z,
            facingLeft: m.facingLeft,
            reach,
            halfDepth: atkHalfDepth,
            height: mobDims.height,
          }) as Box3D
          if (this.invulnMs <= 0 && boxesOverlap(mobAtkBox, this.playerHurtBox())) {
            // 线 B（§8.1#4）：怪物伤害数据化（回退公式与旧 12+4.5×Lv/(1+diff×0.25)/min 6 同值，provisional 告警去重）。
            const atkRes = computeMonsterAttackDamage(this.versionProfile, m.level, this.activeDifficulty)
            this.warnCombatOnce(atkRes.warnings)
            const rawMobDmg = atkRes.damage
            const nextHp = Math.max(0, pctx.hpCur - rawMobDmg)
            pctx.onModifyHpMp(nextHp, pctx.mpCur)
            // t137：怪物攻击命中玩家 → 该怪物攻击 `.atk [hit wav]`（若存在）+ 玩家受击职业标签；
            // 致死不播受击（下方播 die 标签）。[待证] 命中/受击音精确时序未动态实测。
            const mobAtkHitDef = m.attackAtkPath ? this.catalog.peekPvfAtk(m.attackAtkPath) : null
            if (mobAtkHitDef?.hitWav) void this.audio.playSfxTag(mobAtkHitDef.hitWav)
            if (nextHp > 0) this.playPlayerSfx(pctx.selfJob, 'damage')
            this.hitTakenCount++
            this.invulnMs = this.profile.lineA.invuln.monsterHitMs
            // t139（CF-21）：玩家受击数字改红字（isHurt → floatingDmgStyle 红色；文本/来源/时长不变，PC「伤害 5」字面来源未定不改）。
            this.dmgTexts.push({ x: this.px, y: this.py - 92, text: `-${rawMobDmg}`, crit: false, isHurt: true, lifeMs: 780 })
            // t49：命中后玩家受击反馈（不能仅扣血）——硬直计时 + 击退（方向 怪物→玩家）+ 受击动作 damage1。
            // 硬直基时长沿用受击物理公式 hitStopRaw 的 delay（与怪物受击同式，provisional）；击退初速取 profile.hit.knockbackDefault
            // （400 px/s，t1 静态实证的 Go 默认击退常量），减速度 -1000×speed/delay 整数截断；provisional 告警去重。
            // 玩家受击动作 .ani（damage1）由 preloadCombatMotions 预载；未缓存动作时仍做硬直+击退，仅渲染回退（告警一次）。
            const pHit = computeHitReaction(this.profile, {
              reactionClass: reactionClass('damage'),
              hitStopRaw: this.profile.lineA.hitStopRaw.value,
              hitRecovery: pctx.selfHitRecovery ?? this.profile.lineA.fallbacks.hitRecoveryMs,
              mode: 'pve',
            })
            for (const w of pHit.warnings) this.warnOnce(`phitwarn:${w}`, `[line-a] ${w}`)
            const fb = resolvePlayerHurtFeedback(
              {
                damage: rawMobDmg,
                hitstunMs: pHit.delayMs > 0 ? pHit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs,
                knockbackPxPerSec: this.profile.hit.knockbackDefault,
                // t66（A-12）：传入 hitStopRaw 原值与 uncertain 标记（profile.lineA.hitStopRaw），使 t65 的逐项告警可见；
                // hitStopRaw 可经 profile 调整 → delay/accel 随之变化（T66-A12 测试）。
                hitStopRaw: this.profile.lineA.hitStopRaw.value,
                hitStopRawUncertain: this.profile.lineA.hitStopRaw.uncertain !== false,
              },
              { knockbackDecelPerMs: this.profile.hit.knockbackDecelPerMs },
            )
            // t66（A-12）：t65 的逐项 warnings 经 warnOnce 去重输出（键前缀 t49:/phitwarn: 已有；此处逐条记录 fb 告警）
            for (const w of fb.warnings) this.warnOnce(`t49:${w}`, w)
            if (nextHp > 0) {
              const away: 1 | -1 = this.px >= m.x ? 1 : -1
              this.pHitstunMs = fb.hitstunMs
              this.pHurtVx = away * this.profile.hit.knockbackDefault
              this.pHurtAccel = -away * fb.knockbackAccel
              this.pHurtFeedback = { hitstunMs: fb.hitstunMs, knockbackMs: fb.knockbackMs, knockbackAccel: fb.knockbackAccel, source: 'monster' }
              this.activeAction = null
              this.jumpAttack = null
              this.pDashing = false
              this.recoilVx = 0
              this.comboStep = 0
              // t66（A-11）：受击动作按怪物攻击 `.atk [damage reaction]` 映射（不再无条件 damage1）：down → 'down'；
              // damage/damage except human/缺失 → 'damage1'；重击 damage2 未实证、默认不采用（仅 profile.lineA.hurtMotionByReaction 可覆盖）。
              const mobAtkDef = m.attackAtkPath ? this.catalog.peekPvfAtk(m.attackAtkPath) : null
              const hurtAnimOverrides = (this.profile.lineA as unknown as {
                hurtMotionByReaction?: Partial<Record<'damage' | 'down' | 'damage except human' | 'none', string>>
              }).hurtMotionByReaction
              const hurtAnim = resolvePlayerHurtMotion(mobAtkDef?.damageReaction, hurtAnimOverrides)
              for (const w of hurtAnim.warnings) this.warnOnce(`t66:hurt-anim:${w}`, w)
              this.pMotion = hurtAnim.motion
              this.pMotionMs = 0
              if (pctx.selfRig) void this.catalog.ensurePaperdollMotion(pctx.selfRig, hurtAnim.motion)
            }
            if (nextHp <= 0 && this.pAlive) {
              this.pAlive = false
              this.activeAction = null
              this.pHitstunMs = 0
              this.pHurtVx = 0
              this.pHurtAccel = 0
              // t137：玩家死亡 → 职业 die 标签（SM_DIE / R_GN_DIE / PR_DIE 等）
              this.playPlayerSfx(pctx.selfJob, 'die')
              this.client.sendDieCharacter(this.px, this.py)
            }
          }
        }
        if (decision.nextState === 'stay') {
          m.state = 'stay'
          m.stateMs = 0
          m.aiCooldownMs = decision.nextAiCooldownMs
          // t124：本次攻击冷却写回对应技能索引（槽位存在时；否则只保留 t102 的整体 aiCooldownMs）
          if (Array.isArray(m.skillCooldownsMs) && m.attackIndex >= 0 && m.attackIndex < m.skillCooldownsMs.length) {
            m.skillCooldownsMs[m.attackIndex] = decision.nextAiCooldownMs
          }
        } else {
          m.stateMs = decision.nextStateMs
        }
        continue
      }

      // 线 B（§8.1#5）：stay/move 决策经 decideMonsterAction（攻击距离/移动速度/节奏全部数据驱动：
      // .mob [move speed] px/s、[attack delay]、[think term] 等；回退链 .ani 攻击框 → .atk hit info → profile → fallback）。
      {
        // t124：Action.ai 懒加载（仅 `[ai pattern]` 各难度一致的 Action.ai；不支持的条件整树判 unknown → 不求值）
        this.ensureMonsterActionAi(m)
        // t124：多动作轮转（多 [attack action] + [cooltime] 数组 + 每技能冷却数组才启用；否则回退现状固定 [0]）
        // t124 边界：带 `[attack motion]` 的怪保持 t55/t102 的优先动画规则（真实 PVF 中仅 2 个多动作样本），不启用轮转
        const hasAttackMotion = !!m.def?.attackMotionPaths?.[0]
        const sel = selectMonsterAttackAction({
          attackActionCount: hasAttackMotion ? 0 : (m.def?.attackActionPaths?.length ?? 0),
          attackActionAttackIndex: m.def?.attackActionAttackIndex,
          cooltimeMs: m.def?.cooltimeMs,
          skillCooldownsMs: m.skillCooldownsMs,
          lastActionIndex: m.lastAttackActionIndex,
        })
        // t124：Action.ai 门控（仅受限子集整树可判定、且冷却数组覆盖其全部技能检查索引时）：返回 -1 → 本轮不攻击；>=0 → 允许
        let actionAiGate: 'veto' | 'allow' | undefined
        if (
          m.actionAiProgram &&
          m.actionAiProgram.ready &&
          Array.isArray(m.skillCooldownsMs) &&
          m.skillCooldownsMs.length > 0 &&
          m.attackIndex >= 0 &&
          m.attackIndex < m.skillCooldownsMs.length &&
          m.actionAiProgram.skillChecks.every((idx) => idx >= 0 && Number.isFinite(idx) && idx < m.skillCooldownsMs.length)
        ) {
          const ev = evaluateActionAi(m.actionAiProgram, {
            isSkillInCooltime: (idx) => (m.skillCooldownsMs[idx] ?? 0) > 0,
          })
          if (ev.status === 'value') actionAiGate = ev.value < 0 ? 'veto' : 'allow'
        }
        const plannedActionIndex = sel.enabled ? sel.actionIndex : 0
        const selectionOverrides = sel.enabled
          ? { attackIndex: sel.attackIndex, attackActionIndex: sel.actionIndex, attackUnavailable: !sel.available, skillCooldownsMs: m.skillCooldownsMs }
          : {}
        const decision = decideMonsterAction({
          profile: this.versionProfile,
          mob: this.monsterCapsOf(m.def),
          state: {
            state: m.state === 'move' ? 'move' : 'stay',
            stateMs: m.stateMs - dtMs,
            hitstunMs: m.hitstunMs,
            aiCooldownMs: m.aiCooldownMs,
            x: m.x,
            y: m.y,
            z: m.z,
            facingLeft: m.facingLeft,
          },
          target: { x: this.px, y: this.py, z: this.pz },
          dtMs,
          reach: this.monsterReachInput(m),
          attackAni: this.monsterAttackAniInput(m, plannedActionIndex),
          attackIndex: this.monsterAttackIndexInput(m),
          ...selectionOverrides,
          ...(actionAiGate ? { actionAiGate } : {}),
        })
        this.warnCombatOnce(decision.warnings)
        m.facingLeft = decision.facingLeft
        m.aiCooldownMs = decision.nextAiCooldownMs
        // t66（A-14，P1 语义审计）：撤销 t55 的「thinkTerm/destinationChangeTerm 当追/停节拍」占位实现。
        // `.mob [think term]` / `[destination change term]` 被当作「重评追/停周期 / 重选目的地周期」、目的地=到期时玩家坐标快照
        // 的语义无 PC 证据（PC 由 `.ai`/CNRDAIThink 驱动，尚未接入；t57 A-14）。未接 `.ai` 前**不得**用 think/dest 冻结意图或
        // 保留旧目的地快照 → 回退为**每 tick 按 `decision.action` 行动**：移动直接消费 decide 同源的 `decision.dx/dy`
        // （含 yScale / moveStop 阈值，均由 decide 的 need() 经 resolveCoef 读取并出 warnings，引擎不再直读回退表；B-01）。
        // 诊断字段 aiChasing/aiDestX/aiDestY/aiThinkMs/aiDestMs 保留并每 tick 同步为当前 decision/当前玩家位置（不再跨周期冻结）。
        m.aiChasing = decision.action === 'move'
        m.aiDestX = this.px
        m.aiDestY = this.py
        m.aiThinkMs = 0
        m.aiDestMs = 0
        this.warnOnce(
          't55:think-intent',
          `[t66] 怪物移动：.mob [think term] ${decision.thinkTermMs}ms / [destination change term] ${decision.destinationChangeTermMs}ms 的「追/停节拍 / 目的地快照」语义未实证（PC 由 .ai/CNRDAIThink 驱动、未接）→ t66/A-14 撤销 t55 占位节拍（未启用）；改为每 tick 按 decision.action 行动（decision.dx/dy 与 decide 同源）`,
        )
        if (decision.action === 'attack') {
          m.state = 'attack'
          m.stateMs = 0
          m.attackDidHit = false
          // t137：怪物攻击发起 → `.mob [attack sound]`（若存在；[待证] 精确起手时机未动态实测）
          if (m.def?.attackSound) void this.audio.playSfxTag(m.def.attackSound)
          m.attackIndex = decision.attackIndexUsed
          // t124：记录本次选中的 [attack action] 序号（轮转启用时用 selection 的 actionIndex；否则回退 [0]）
          m.attackActionIndex =
            typeof decision.attackActionIndexUsed === 'number'
              ? decision.attackActionIndexUsed
              : sel.enabled
                ? sel.actionIndex
                : 0
          m.lastAttackActionIndex = m.attackActionIndex
          // t147：`.act [MOTION][SOUND]` 攻击动作起手首条（按本次选中的 attack action 索引；[推断/中]、时机 [待证]）。
          // 与 `.mob [attack sound]` 同标签 → 不重复播；不同标签则两者都播（字段语义不同，PC 是否叠加未证）。
          // offset 语义未证（帧/毫秒/延迟未知）→ 不消费，只取首条标签。
          const actAtkTag = m.def?.attackActionSounds?.[m.attackActionIndex] ?? ''
          if (actAtkTag && actAtkTag !== m.def?.attackSound) void this.audio.playSfxTag(actAtkTag)
        } else if (decision.action === 'move') {
          // t55（A，P0）：撤销 t49「.map [fixed] → 原地不追击」的错误推断（约 99.4% `.map` 行带 [fixed] 且常与 [normal] 共存，
          // fixed=不移动会使几乎所有怪站桩）；fixed 字段仅保留诊断，不再禁止移动。所有怪物按 decision 行动。
          m.state = 'move'
          const dx = decision.dx
          const dy = decision.dy
          if (dx === 0 && dy === 0) {
            m.state = 'stay'
          } else {
            const wr = this.roomMap?.walkRects[0]
            // t73（根因 4）：出生点在 walkRect 外时不再把 m.x/m.y 拉回边界（旧 clamp 会让第一步瞬移到边界）；
            // 当前在界内/边界时照旧钳制（轴边距 x±18 / y±8 不变）；t49 C-03「.map 原坐标保留」语义不动。
            const mv = clampMonsterMoveToWalkRect({ x: m.x, y: m.y }, { dx, dy }, wr, 18, 8)
            m.x = mv.x
            m.y = mv.y
            if (m.fixed === true) {
              this.warnOnce(
                't55:fixed-not-immobile:' + m.monsterId,
                `[t55] 怪物 ${m.monsterId} 带 .map [fixed] 标记：语义未实证，t55 已撤销「fixed=不追击/不移动」的 t49 推断，按普通怪物参与追击/移动（[fixed] 与 [normal] 常共存，不可能是「不移动」）`,
              )
            }
          }
        } else {
          m.state = 'stay'
        }
      }
    }
  }

  /**
   * t49：怪物攻击 reach 输入（t48 数据链：.ani attackBoxes → .atk [hit info] → profile → fallback）。
   * - aniAttackReachPx：`.mob [attack motion]` 的 `.ani`（loadMonsterDef 已 readAnis 缓存；未缓存返回 undefined，不阻塞回退链）。
   * - atkHitInfoValues：`.mob [attack info]` 首个 `.atk` 的 [hit info].values（出生时已解析完整路径并异步预载；未就绪 undefined）。
   * 具体取哪个候选由 decideMonsterAction → resolveMonsterReach 决定（t48），引擎不重复实现回退链。
   */
  /**
   * t55（C）：`.mob [attack motion]` 的 `.ani` 帧时序 → decide 的 attackAni 输入（total/windup 基础值，未按攻速缩放）。
   * 只认数据明确给出的攻击动画（`loadMonsterDef` 在缺省时把 anis.attack 回退为 stay 动画，站姿时长不能当攻击时长）；
   * t102：`.mob [attack motion]` 缺失时改取 `[attack action][0]` 的 `.act [BASE ANI]`（t101 `attackActionAnis`；botticelli/chiefmong/foreman 等 action-only 怪）。
   * 无攻击动画 / `.ani` 未缓存 → undefined（decide 走 220/520 回退并告警，provisional）。
   */
  private monsterAttackAniInput(
    m: LiveMonster,
    actionIdx?: number,
  ): { totalDurationMs: number; hitFrameStartMs?: number; hitFrameEndMs?: number; source: 'ani' } | undefined {
    const motionRel = m.def?.attackMotionPaths?.[0] ?? ''
    let aniPath = ''
    if (motionRel) aniPath = m.def?.anis.attack ?? ''
    else {
      // t102（t95 §5 A3）：action-only 怪用 `.act` 的 [BASE ANI] 作攻击时长/windup 来源（t101 已解析；`.ani` 解析失败则 undefined → 回退）
      aniPath = m.def?.attackActionAnis?.[0] ?? ''
      // t124：多动作轮转时按选中的 [attack action] 序号取同序 [BASE ANI]（缺该槽回退 [0]）
      const idx =
        typeof actionIdx === 'number' && Number.isFinite(actionIdx)
          ? Math.max(0, Math.floor(actionIdx))
          : typeof m.attackActionIndex === 'number' && Number.isFinite(m.attackActionIndex)
            ? Math.max(0, Math.floor(m.attackActionIndex))
            : 0
      if (idx > 0) aniPath = m.def?.attackActionAnis?.[idx] ?? aniPath
    }
    if (!aniPath) return undefined
    const ani = this.res.getCachedAni(aniPath)
    if (!ani) return undefined
    return monsterAttackAniTiming(ani)
  }

  /**
   * t102（t95 §5 A2）：本次攻击的 `[cooltime]`/`[attack info]` 索引 n。
   * 当前引擎每次攻击使用 `[attack action][0]`（与 `[attack motion][0]` 对应）；该 `.act` 的 `[SET ACTION][ATTACK] n` 若解析到（t101
   * `attackActionAttackIndex`）即用 n；否则用攻击动作序号 0（t95 §6#4「SET ACTION 语义」[待证]，见 t102 报告）。
   */
  private monsterAttackIndexInput(m: LiveMonster): number {
    const fromAct = m.def?.attackActionAttackIndex?.[0]
    const first = typeof fromAct === 'number' && Number.isFinite(fromAct) && fromAct >= 0 ? Math.floor(fromAct) : 0
    // t124：多动作轮转选中非 0 动作时，用该动作的 [SET ACTION][ATTACK] n；缺省回退动作序号（与轮转选择同口径）
    const actIdx =
      typeof m.attackActionIndex === 'number' && Number.isFinite(m.attackActionIndex) ? Math.max(0, Math.floor(m.attackActionIndex)) : 0
    if (actIdx <= 0) return first
    const fromSel = m.def?.attackActionAttackIndex?.[actIdx]
    if (typeof fromSel === 'number' && Number.isFinite(fromSel) && fromSel >= 0) return Math.floor(fromSel)
    return actIdx
  }

  /**
   * t124：Action.ai 懒加载（`[ai pattern]` 的 Action.ai；仅各难度一致时）。解析失败/无文本 → 空程序（unknown、不求值）。
   * 不阻塞怪物更新；加载完成后把同一路径的已加载结果回填给同路径的其他怪。
   */
  private ensureMonsterActionAi(m: LiveMonster): void {
    if (m.actionAiTried) return
    m.actionAiTried = true
    const p = m.actionAiPath
    if (!p) return
    const cached = this.monsterActionAiPrograms.get(p)
    if (cached) {
      m.actionAiProgram = cached
      return
    }
    const apply = (prog: ActionAiProgram): void => {
      this.monsterActionAiPrograms.set(p, prog)
      for (const mm of this.monsters) {
        if (mm.actionAiPath === p && !mm.actionAiProgram) mm.actionAiProgram = prog
      }
    }
    const empty = (): void => apply(parseActionAi(''))
    try {
      void this.res
        .readPvfText(p, false)
        .then((txt) => apply(parseActionAi(txt ?? '')))
        .catch(empty)
    } catch {
      empty()
    }
  }

  private monsterReachInput(m: LiveMonster): { isRanged?: boolean; aniAttackReachPx?: number; atkHitInfoValues?: number[] } {
    const aniPath = m.def?.anis.attack ?? ''
    let aniReach: number | undefined
    if (aniPath) {
      const ani = this.res.getCachedAni(aniPath)
      if (ani) aniReach = aniAttackReachPx(ani)
      else {
        const k = `mobani:${aniPath}`
        if (!this.warnedKeys.has(k)) {
          this.warnedKeys.add(k)
          // t52（BF-R1-05）：worker 失败不得产生 unhandled rejection；静默（loadMonsterDef 正常已预载，至此仅罕见路径）。
          void this.res.readAnis([aniPath]).catch(() => {})
        }
      }
    }
    let atkValues: number[] | undefined
    if (m.attackAtkPath) {
      const atk = this.catalog.peekPvfAtk(m.attackAtkPath)
      if (atk?.hitInfo?.values) atkValues = atk.hitInfo.values
    }
    return {
      isRanged: m.def?.isRanged,
      ...(aniReach !== undefined ? { aniAttackReachPx: aniReach } : {}),
      ...(atkValues ? { atkHitInfoValues: atkValues } : {}),
    }
  }

  /** `.mob` 解析结果 → 线 B MonsterCaps（怪物 AI/伤害数据驱动输入）。 */
  private monsterCapsOf(def: PvfMonsterDef | null): MonsterCaps | null {
    if (!def) return null
    return {
      moveSpeed: def.moveSpeed,
      attackDelayMs: def.attackDelayMs,
      thinkTermMs: def.thinkTermMs,
      destinationChangeTermMs: def.destinationChangeTermMs,
      cooltimeMs: def.cooltimeMs,
      sight: def.sight,
      vision: def.vision,
      warlike: def.warlike,
      keepDistanceWithTarget: def.keepDistanceWithTarget,
      hitRecovery: def.hitRecovery,
      weight: def.weight,
      isRanged: def.isRanged,
      hpMaxMultiplier: def.hpMaxMultiplier,
      width: def.width,
      depth: def.depth,
      floatingHeight: def.floatingHeight,
      attackSpeed: def.attackSpeed,
    }
  }

  /** 数据模块 warnings 去重输出（同一消息仅打印一次）。 */
  private warnCombatOnce(warnings: string[]): void {
    for (const w of warnings) this.warnOnce(`combat:${w}`, `[combat] ${w}`)
  }

  private getCurrentRoomDoorMask(): number {
    const dg = this.activeDungeonDef
    if (!dg || !dg.doorGrid.length) return 0
    return dg.doorGrid[this.roomY]?.[this.roomX] ?? 0
  }

  /** Compute active PathGate placements (Left/Right/Up/Down doors + Left/Right non-door walls) from PVF! */
  private getRoomPathGatePlacements(): Array<{
    side: 'left' | 'right' | 'up' | 'down'
    isDoor: boolean
    nx: number
    ny: number
    x: number
    y: number
    gateDef: PvfPathGateDef | undefined
  }> {
    const map = this.roomMap
    if (!map) return []
    const dg = this.activeDungeonDef
    const mask = this.getCurrentRoomDoorMask()
    const wr = map.walkRects[0] ?? { x: 16, y: 156, w: map.width - 32, h: 184 }
    const midX = Math.round(wr.x + wr.w * 0.5)
    const midY = Math.round(wr.y + wr.h * 0.5)
    const pg = map.pathgatePos
    const leftPos = pg[0] ?? [16, midY]
    const rightPos = pg[1] ?? [map.width - 16, midY]
    const upPos = pg[2] ?? [midX, wr.y]
    const downPos = pg[3] ?? [midX, wr.y + wr.h]
    const po = dg?.pathgateObjects ?? []

    const canGo = (nx: number, ny: number) => !dg || (nx >= 0 && ny >= 0 && ny < dg.mazeH && nx < dg.mazeW)
    const isBossRoom = (nx: number, ny: number) => nx === this.bossX && ny === this.bossY
    const peekPo = (id: number | undefined) => (id && id > 0 ? this.catalog.peekPathGateDef(id) : undefined)

    const out: Array<{
      side: 'left' | 'right' | 'up' | 'down'
      isDoor: boolean
      nx: number
      ny: number
      x: number
      y: number
      gateDef: PvfPathGateDef | undefined
    }> = []

    // Left (mask bit 4) -> po[0]=LeftNormal, po[1]=LeftBoss, po[2]=LeftWall
    const hasLeft = (mask & 4) !== 0 && canGo(this.roomX - 1, this.roomY)
    out.push({
      side: 'left',
      isDoor: hasLeft,
      nx: this.roomX - 1,
      ny: this.roomY,
      x: leftPos[0],
      y: leftPos[1],
      gateDef: hasLeft ? peekPo(isBossRoom(this.roomX - 1, this.roomY) ? po[1] : po[0]) : peekPo(po[2]),
    })

    // Right (mask bit 1) -> po[3]=RightNormal, po[4]=RightBoss, po[5]=RightWall
    const hasRight = (mask & 1) !== 0 && canGo(this.roomX + 1, this.roomY)
    out.push({
      side: 'right',
      isDoor: hasRight,
      nx: this.roomX + 1,
      ny: this.roomY,
      x: rightPos[0],
      y: rightPos[1],
      gateDef: hasRight ? peekPo(isBossRoom(this.roomX + 1, this.roomY) ? po[4] : po[3]) : peekPo(po[5]),
    })

    // Up (mask bit 2) -> po[6]=UpNormal, po[7]=UpBoss
    if ((mask & 2) !== 0 && canGo(this.roomX, this.roomY - 1)) {
      out.push({
        side: 'up',
        isDoor: true,
        nx: this.roomX,
        ny: this.roomY - 1,
        x: upPos[0],
        y: upPos[1],
        gateDef: peekPo(isBossRoom(this.roomX, this.roomY - 1) ? po[7] : po[6]),
      })
    }

    // Down (mask bit 8) -> po[8]=DownNormal, po[9]=DownBoss
    if ((mask & 8) !== 0 && canGo(this.roomX, this.roomY + 1)) {
      out.push({
        side: 'down',
        isDoor: true,
        nx: this.roomX,
        ny: this.roomY + 1,
        x: downPos[0],
        y: downPos[1],
        gateDef: peekPo(isBossRoom(this.roomX, this.roomY + 1) ? po[9] : po[8]),
      })
    }
    return out
  }

  private checkOpenDoorPortal(): void {
    for (const g of this.getRoomPathGatePlacements()) {
      if (!g.isDoor) continue
      const hitX = g.side === 'left' || g.side === 'right' ? Math.abs(this.px - g.x) <= 46 : Math.abs(this.px - g.x) <= 52
      const hitY = g.side === 'up' || g.side === 'down' ? Math.abs(this.py - g.y) <= 28 : Math.abs(this.py - g.y) <= 46
      if (hitX && hitY) {
        // t98（GAP-PORTAL-04）：1:48 失败后仍在门区 → 不自动重发（等玩家离开门区；离开即由下方清守卫）
        if (this.doorRetryBlocked) return
        this.roomDoorCooldownTicks = 60
        this.client.sendMoveMap(g.nx, g.ny)
        return
      }
    }
    // t98：当前不在任何门触发区 → 解除 1:48 失败重试守卫（玩家重新进入门区即可再次请求换房）
    this.doorRetryBlocked = false
  }

  private snapCamera(): void {
    const map = this.roomMap
    if (!map) return
    this.camX = Math.max(0, Math.min(Math.max(0, map.width - 640), this.px - 320))
    const maxCamY = Math.max(map.minY, map.maxY - 480)
    this.camY = Math.max(map.minY, Math.min(maxCamY, this.py - 260))
  }

  private updateCamera(): void {
    const map = this.roomMap
    if (!map) return
    const tx = Math.max(0, Math.min(Math.max(0, map.width - 640), this.px - 320))
    const maxCamY = Math.max(map.minY, map.maxY - 480)
    const ty = Math.max(map.minY, Math.min(maxCamY, this.py - 260))
    this.camX += (tx - this.camX) * 0.24
    this.camY += (ty - this.camY) * 0.24
  }

  private getFrame(imgPath: string, idx: number): GpuSpriteFrame | null {
    return this.res.ensureImg(imgPath)?.frames[idx] ?? null
  }

  private drawFrame(
    imgPath: string,
    idx: number,
    x: number,
    y: number,
    useKey = false,
    w?: number,
    h?: number,
    alpha = 1,
    blend: BlendMode = BlendMode.Normal,
  ): GpuSpriteFrame | null {
    const f = this.getFrame(imgPath, idx)
    if (!f) return null
    const dx = useKey ? x + f.keyX : x
    const dy = useKey ? y + f.keyY : y
    this.renderer.drawSprite(f.gpu, f.sx, f.sy, f.w, f.h, dx, dy, w ?? f.w, h ?? f.h, false, 1, 1, 1, alpha, blend)
    return f
  }

  // ============================================================================
  // Render 1: Authentic Native Select Dungeon (`CSelectDungeon::Render`)
  //           Matches `media_1798301155182_704a6d8c.jpg` 1:1
  // ============================================================================
  renderDungeonSelect(
    mouseX: number,
    mouseY: number,
    mouseDown: boolean,
    pctx: DungeonPlayerContext,
    buttons: PanelButtonRect[],
  ): void {
    const r = this.renderer
    r.drawRect(0, 0, 640, 480, 0.08, 0.06, 0.04, 1)

    // 1. Full-bleed 640x480 PVF WorldMap parchment (`WorldMap/Arad.img #0`, alpha 1.0!)
    if (this.worldMapDef?.mapImg) {
      this.drawFrame(this.worldMapDef.mapImg, this.worldMapDef.mapFrame, 0, 0, false, 640, 480, 1.0)
    }

    // Subtle region switcher at top-left only when >1 world region is accessible from current town gate
    if (this.availableWorldIds.length > 1) {
      const regNames: Record<number, string> = {
        1: '洛兰',
        2: '格兰之森',
        3: '天空之城',
        4: '天帷巨兽',
        5: '暗黑城',
        6: '万年雪山',
        7: '诺斯玛尔',
        8: '月光酒馆',
        9: '安特贝鲁',
        10: '海上列车',
        100: '亡者峡谷',
      }
      let rx = 12
      for (const wid of this.availableWorldIds) {
        const active = wid === this.currentWorldMapId
        const lbl = regNames[wid] ?? `区域#${wid}`
        this.drawBtn(mouseX, mouseY, mouseDown, buttons, `dgsel:world:${wid}`, rx, 8, 64, 20, lbl, active)
        rx += 68
      }
    }

    // 2. Position every PVF dungeon card via `worldmappatterntable.tbl`!
    const tbl = this.catalog.peekWorldMapPatternTable()
    const cards = this.worldDungeons
    const resolveCoords = (dg: PvfDungeonDef, idx: number) => {
      const pType = Math.max(1, dg.patternType || 1)
      const pIdx = Math.max(1, (dg.patternIndex || idx + 1))
      const row = tbl?.get(pType)?.[pIdx - 1]
      if (row) {
        return { ...row, balloonFrame: 30 + (pType - 1) * 8 + (pIdx - 1) }
      }
      const col = idx % 3
      const rIdx = Math.floor(idx / 3)
      const ux = 48 + col * 176
      const uy = 290 - rIdx * 96
      return {
        unselX: ux,
        unselY: uy,
        selX: Math.max(16, ux - 20),
        selY: Math.max(24, uy - 12),
        balloonX: ux + 36,
        balloonY: uy - 36,
        balloonFrame: 30 + (idx % 8),
      }
    }

    // Pass A: Render all UNSELECTED dungeon cards (118x51 scaled card + black callout balloon + crossed swords!)
    for (let i = 0; i < cards.length; i++) {
      const dg = cards[i]
      if (dg.dungeonId === this.selectedDungeonId) continue
      const pos = resolveCoords(dg, i)
      // Black callout balloon + crossed swords (`selectdungeon02.img #30..#47`)
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, pos.balloonFrame, pos.balloonX, pos.balloonY)

      const uw = 118
      const uh = 51
      const hov = mouseX >= pos.unselX && mouseX <= pos.unselX + uw && mouseY >= pos.unselY && mouseY <= pos.unselY + uh
      if (dg.slotImg) {
        this.drawFrame(dg.slotImg, dg.slotFrame ?? 0, pos.unselX, pos.unselY, false, uw, uh)
      } else {
        r.drawRect(pos.unselX, pos.unselY, uw, uh, 0.08, 0.14, 0.22, 0.95)
        this.text.drawText(dg.name, pos.unselX + 8, pos.unselY + 8, { bold: true, size: 11, r: 1, g: 0.92, b: 0.65 })
      }
      r.drawOutline(pos.unselX, pos.unselY, uw, uh, 0.06, 0.05, 0.04, 0.95, 1)
      if (hov) {
        this.drawFrame(DUNGEON_UI_IMGS.selDg2, 22, pos.unselX + 1, pos.unselY + 1, false, 116, 49, 0.9, BlendMode.Additive)
      }
      buttons.push({ id: `dgsel:pick:${dg.dungeonId}`, x: pos.unselX, y: pos.unselY, w: uw, h: uh })
    }

    // Pass B: Render SELECTED dungeon card on top (`168x73` full card + `Lv. 01~02` + difficulty pill/arrows/bars!)
    const selIdx = cards.findIndex((d) => d.dungeonId === this.selectedDungeonId)
    if (selIdx >= 0) {
      const dg = cards[selIdx]
      const pos = resolveCoords(dg, selIdx)
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, pos.balloonFrame, pos.balloonX, pos.balloonY)

      const sx = pos.selX
      const sy = pos.selY
      if (dg.slotImg) {
        this.drawFrame(dg.slotImg, dg.slotFrame ?? 0, sx, sy, false, 168, 73)
      } else {
        r.drawRect(sx, sy, 168, 73, 0.10, 0.20, 0.34, 0.96)
        this.text.drawText(dg.name, sx + 10, sy + 8, { bold: true, size: 13, r: 1, g: 0.92, b: 0.55 })
      }

      // Level range under baked-in dungeon title (`Lv. 01~02` matching `media_1798301155182_704a6d8c.jpg`)
      const lvLo = Math.max(1, dg.minLevel)
      const lvHi = Math.max(lvLo + 1, dg.basisLevel + 1)
      const lvStr = `Lv. ${pad2(lvLo)}~${pad2(lvHi)}`
      this.text.drawText(lvStr, sx + 9, sy + 25, { size: 11, bold: true, r: 0.03, g: 0.05, b: 0.08 })
      this.text.drawText(lvStr, sx + 8, sy + 24, { size: 11, bold: true, r: 0.96, g: 0.98, b: 1.0 })

      // Additive cyan inner highlight (`#23` 164x69) + outer black-gold frame (`#0` 174x79)
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, 23, sx + 2, sy + 2, false, 164, 69, 0.9, BlendMode.Additive)
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, 0, sx - 3, sy - 3)

      // Clicking the selected card image enters the dungeon!
      buttons.push({ id: 'dgsel:enter', x: sx, y: sy, w: 168, h: 58 })

      // Difficulty Selector Pill (`selectdungeon02.img #24` 119x27 at `sx + 24, sy + 60`)
      const px = sx + 24
      const py = sy + 60
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, 24, px, py)

      const maxUnlocked = this.getMaxUnlockedDifficulty(dg.dungeonId)
      const curDiff = Math.max(0, Math.min(3, this.selectedDifficulty))

      // Left arrow (`#6` disabled grey, `#3/#4/#5` active cyan)
      const canLeft = curDiff > 0
      const lx = px + 1
      const ly = py + 2
      const lHov = canLeft && mouseX >= lx && mouseX <= lx + 20 && mouseY >= ly && mouseY <= ly + 19
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, !canLeft ? 6 : lHov ? (mouseDown ? 5 : 4) : 3, lx, ly)
      if (canLeft) buttons.push({ id: `dgsel:diff:${curDiff - 1}`, x: lx, y: ly, w: 20, h: 19 })

      // Right arrow (`#10` disabled grey, `#7/#8/#9` active cyan)
      const canRight = curDiff < maxUnlocked
      const rx = px + 98
      const ry = py + 2
      const rHov = canRight && mouseX >= rx && mouseX <= rx + 20 && mouseY >= ry && mouseY <= ry + 19
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, !canRight ? 10 : rHov ? (mouseDown ? 9 : 8) : 7, rx, ry)
      if (canRight) buttons.push({ id: `dgsel:diff:${curDiff + 1}`, x: rx, y: ry, w: 20, h: 19 })

      // Difficulty Chinese Sprite (`#11` 普通级, `#12` 冒险级, `#13` 勇士级, `#14` 王者级)
      if (!this.drawFrame(DUNGEON_UI_IMGS.selDg2, 11 + curDiff, px + 36, py + 2, true)) {
        this.text.drawText(DIFF_LABELS[curDiff], px + 59, py + 5, { align: 'center', size: 11, bold: true, r: 0.55, g: 1, b: 0.45 })
      }

      // Bottom difficulty indicator slots inside `#24` (`#25..#28` colored bars + `#72` active glow)
      for (let d = 0; d <= maxUnlocked; d++) {
        this.drawFrame(DUNGEON_UI_IMGS.selDg2, 25 + d, px + 26 + d * 14, py + 17, true)
      }
      this.drawFrame(DUNGEON_UI_IMGS.selDg2, 72, px + 25 + curDiff * 14, py + 16)
    }

    // 3. Bottom-Right Native Blue Buttons (`挑战深渊派对` & `返回城镇`) + Bottom Legend Bar (`#76`)
    this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dgsel:hell_noop', 478, 412, 76, 24, '挑战深渊派对', false, true)
    this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dgsel:leave', 558, 412, 68, 24, '返回城镇', false, false)

    if (!this.drawFrame(DUNGEON_UI_IMGS.selDg2, 76, 86, 447)) {
      this.text.drawText('↑ ↓ 选择地下城   ← → 选择难度   Space 进入地下城', 320, 456, {
        align: 'center',
        size: 11,
        r: 0.92,
        g: 0.90,
        b: 0.80,
      })
    }
  }

  // ============================================================================
  // Render 2: Authentic Live Dungeon Room, PVF PathGates, Breakables, Loot,
  //           Heavy Weapon `.ani`s, Clipped `MiniMap.img` & `连击杀伤率 / 评分`
  // ============================================================================
  renderDungeonWorld(
    elapsedMs: number,
    mouseX: number,
    mouseY: number,
    mouseDown: boolean,
    pctx: DungeonPlayerContext,
    buttons: PanelButtonRect[],
  ): void {
    const r = this.renderer
    const map = this.roomMap
    if (!map) {
      r.drawRect(0, 0, 640, 480, 0.03, 0.04, 0.07, 1)
      if (this.mapLoadError) {
        // 防守分支：首访地图加载失败时显示明确错误（不留永久“正在加载…”），并提示可按 Esc 返回城镇。
        this.text.drawText(`地下城房间地图加载失败 mapId=${this.mapLoadError.mapId}`, 320, 200, { align: 'center', r: 0.95, g: 0.42, b: 0.36 })
        this.text.drawText('请按 Esc 返回城镇或重新进入副本（未调用 loadDungeonRoomMap(0)）', 320, 224, { align: 'center', r: 0.82, g: 0.8, b: 0.7 })
      } else {
        this.text.drawText('正在从 PVF 加载地下城房间与怪物动画…', 320, 210, { align: 'center', r: 0.95, g: 0.86, b: 0.58 })
      }
      return
    }

    const shkX = this.shakeMs > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeAmp) : 0
    const shkY = this.shakeMs > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeAmp) : 0
    const cx = Math.round(this.camX) + shkX
    const cy = Math.round(this.camY) + shkY
    const roomCleared = this.aliveMonsterCount() === 0
    const gates = this.getRoomPathGatePlacements()

    // 1. Parallax backgrounds
    for (const layerName of ['distantback', 'middleback'] as const) {
      const rate = (layerName === 'distantback' ? map.farScroll : map.midScroll) / 100
      const scrollX = Math.round(cx * rate)
      const scrollY = cy + 120
      for (const a of map.anims) {
        if (a.layer !== layerName) continue
        if (a.isBackground) {
          this.drawTiledBackgroundAni(a.aniPath, scrollX, scrollY)
        } else {
          this.catalog.drawAniAt(r, a.aniPath, a.x - scrollX, a.y - a.z - scrollY, elapsedMs)
        }
      }
    }

    // 2. Base Floor Tiles & Extended Multi-Row Tiles
    const baseTileTopY = map.basicEndY - 480
    for (let col = 0; col < map.tiles.length; col++) {
      const tr = map.tiles[col]
      const wx = col * 224
      if (wx + 224 < cx - 32 || wx > cx + 672) continue
      for (const ly of tr.layers) {
        this.drawFrame(ly.imgPath, ly.frameIndex, wx - cx, baseTileTopY - cy, true)
      }
    }
    const extRowH = map.extRowHeight || 120
    for (let idx = 0; idx < map.extTiles.length; idx++) {
      const tr = map.extTiles[idx]
      if (!tr.layers.length) continue
      const col = idx % map.cols
      const row = Math.floor(idx / map.cols)
      const wx = col * 224
      const wy = map.basicEndY + row * extRowH
      for (const ly of tr.layers) {
        this.drawFrame(ly.imgPath, ly.frameIndex, wx - cx, wy - cy, true)
      }
    }

    // 3. [closeback] & [bottom] map animations + back-layer PVF PathGates (e.g. Up gate on top grass edge)
    for (const layerName of ['closeback', 'bottom'] as const) {
      for (const a of map.anims) {
        if (a.layer === layerName) {
          this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, elapsedMs)
        }
      }
      for (const g of gates) {
        if (g.gateDef && g.gateDef.layer === layerName) {
          this.renderSinglePathGate(g.gateDef, g.x - cx, g.y - cy, roomCleared, elapsedMs)
        }
      }
    }

    // 4. Ground Targeting Reticles (Quantum Bomb, Satellite Warning)
    for (const p of this.projectiles) {
      if (p.kind === 'quantum_reticle') {
        for (const ani of p.anis) {
          this.catalog.drawAniAt(r, ani, Math.round(p.x - cx), Math.round(p.y - cy), p.elapsedMs)
        }
      }
    }

    // 5. Y-Sorted Normal Map Anims + PVF PathGates + Breakables + Drops + Monsters + Player + Projectiles + Beams
    const yDraw: Array<{ y: number; fn: () => void }> = []

    for (const a of map.anims) {
      if (a.layer === 'normal') {
        yDraw.push({
          y: a.y,
          fn: () => { this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, elapsedMs) },
        })
      }
    }

    for (const g of gates) {
      if (g.gateDef && g.gateDef.layer !== 'closeback' && g.gateDef.layer !== 'bottom' && g.gateDef.layer !== 'close') {
        yDraw.push({
          y: g.y,
          fn: () => this.renderSinglePathGate(g.gateDef!, g.x - cx, g.y - cy, roomCleared, elapsedMs),
        })
      } else if (!g.gateDef && g.isDoor) {
        // Fallback portal glow while PVF PathGate .img streams on first frame
        yDraw.push({
          y: g.y,
          fn: () => {
            const sx = Math.round(g.x - cx)
            const sy = Math.round(g.y - cy)
            r.drawRect(sx - 20, sy - 6, 40, 12, roomCleared ? 0.25 : 0.75, roomCleared ? 0.92 : 0.2, 0.55, 0.55, BlendMode.Additive)
          },
        })
      }
    }

    // Destructible PVF Passive Objects (Barrels, Bushes, ActionTrees)
    for (const br of this.breakables) {
      yDraw.push({
        y: br.y,
        fn: () => {
          const sx = Math.round(br.x - cx)
          const sy = Math.round(br.y - br.z - cy)
          if (sx < -160 || sx > 800) return
          if (br.state === 'destroyed') {
            if (br.destroyAni && br.stateMs < 900) {
              const fade = br.stateMs > 550 ? Math.max(0, 1 - (br.stateMs - 550) / 350) : 1
              this.catalog.drawAniAt(r, br.destroyAni, sx, sy, br.stateMs, false, 0, 0, fade)
            }
          } else if (br.state === 'shaking') {
            this.catalog.drawAniAt(r, br.hitAni || br.basicAni, sx, sy, br.stateMs)
          } else {
            this.catalog.drawAniAt(r, br.basicAni, sx, sy, elapsedMs)
          }
        },
      })
    }

    // Ground Drops (`FieldImage.img #30` chest / coins + dark-teal pill!)
    for (const d of this.drops) {
      yDraw.push({
        y: d.y - 0.2,
        fn: () => this.renderGroundDrop(d, cx, cy, buttons),
      })
    }

    // Monsters
    for (const m of this.monsters) {
      if (m.state === 'dead' && m.fadeMs <= 0) continue
      yDraw.push({
        y: m.y,
        fn: () => this.renderMonster(m, cx, cy, elapsedMs),
      })
    }

    // Self Player + Active Heavy Weapon Under/Over `.ani`s + Miracle Vision Sparks!
    yDraw.push({
      y: this.py + 0.1,
      fn: () => {
        const sx = Math.round(this.px - cx)
        const sy = Math.round(this.py - cy)
        const act = this.activeAction
        if (pctx.selfRig && this.pAlive) {
          // Subtle Miracle Vision (#62 潜能爆发) rising orange aura sparks matching `media_1798301456841_8c72e1ce.jpg`
          for (const sp of this.auraSparks) {
            const a = Math.max(0, Math.min(1, sp.lifeMs / 520))
            r.drawRect(sx + sp.ox - 1, sy + Math.round(sp.oy) - 10, 3, 18, 1.0, 0.55, 0.14, a * 0.65, BlendMode.Additive)
            r.drawRect(sx + sp.ox, sy + Math.round(sp.oy) - 6, 1, 10, 1.0, 0.92, 0.45, a * 0.85, BlendMode.Additive)
          }

          if (act) {
            for (const ua of act.underAnis) {
              this.catalog.drawAniAt(r, ua, sx, sy - Math.round(this.pz), act.phaseMs, this.pFacingLeft)
            }
          }

          // t103（t96 §2.1）：自机拾取动作 overlay（0:39 actorId===selfActorId 触发一次，非循环 150/200ms）。
          // 仅替换绘制 motion 为 `getitem`（各纸娃娃层 <layerDir>/getitem.ani 合成；`ensurePaperdollMotion` 预载），
          // 不改 pMotion/移动/攻击/命中状态 → 表现层不阻断输入；计时结束（pPickupAnimActive=false）自动回原动作。
          const pickupActive = this.pPickupAnimActive && pctx.selfRig.readyMotions.has('getitem') && !!pctx.selfRig.pickupAniPath
          const animClock = pickupActive
            ? this.pPickupAnimMs
            : this.pDashing
              ? this.pMotionMs * 1.55
              : this.pMotionMs
          const topY = this.catalog.drawPaperdoll(
            r,
            pctx.selfRig,
            pickupActive ? 'getitem' : this.pMotion,
            sx,
            sy,
            animClock,
            this.pFacingLeft,
            this.pz,
          )

          if (act) {
            for (const oa of act.overAnis) {
              this.catalog.drawAniAt(r, oa, sx, sy - Math.round(this.pz), act.phaseMs, this.pFacingLeft)
            }
          }

          // Overhead Title + `60级 大枪` Name matching `media_1798301226844_08eacc02.jpg` & `media_1798301456841_8c72e1ce.jpg`
          if (pctx.selfRig.titleName) {
            this.text.drawText(pctx.selfRig.titleName, sx, topY - 30, {
              align: 'center',
              bold: true,
              r: 1.0,
              g: 0.76,
              b: 0.22,
            })
          }
          this.text.drawText(`${pctx.selfLevel}级 ${pctx.selfName}`, sx, topY - 15, {
            align: 'center',
            r: 0.36,
            g: 0.86,
            b: 1.0,
            bold: true,
          })
        } else if (!this.pAlive) {
          r.drawShadow(sx, sy, 28, 10, 0.7)
          this.text.drawText('角色已阵亡', sx, sy - 28, { align: 'center', bold: true, r: 1, g: 0.38, b: 0.38 })
        }
      },
    })

    // Live PVF Projectiles
    for (const p of this.projectiles) {
      if (p.kind === 'quantum_reticle') continue
      yDraw.push({
        y: p.y + 0.4,
        fn: () => {
          const sx = Math.round(p.x - cx)
          const sy = Math.round(p.y - p.z - cy)
          if (p.kind === 'satellite_beam') {
            // Vertical golden orbital pillar from sky to ground crash
            const gy = Math.round(p.y - cy)
            for (let ty = gy - 64; ty > -80; ty -= 64) {
              this.catalog.drawAniAt(r, 'passiveobject/character/gunner/animation/satelasertile.ani', sx, ty, p.elapsedMs)
            }
            this.catalog.drawAniAt(r, 'passiveobject/character/gunner/animation/satelasermove.ani', sx, gy, p.elapsedMs)
            this.catalog.drawAniAt(r, 'passiveobject/character/gunner/animation/satelasercrashfloor.ani', sx, gy, p.elapsedMs)
            this.catalog.drawAniAt(r, 'passiveobject/character/gunner/animation/satelaserburndodge.ani', sx, gy, p.elapsedMs)
            return
          }
          for (const ani of p.anis) {
            this.catalog.drawAniAt(r, ani, sx, sy, p.elapsedMs, p.dir < 0)
          }
        },
      })
    }

    // Tiled PVF Laser Rifle Beams (`chargedlaserfire3 / chargedlasertile3 / chargedlaserend3`)
    for (const b of this.beams) {
      yDraw.push({
        y: b.y + 0.8,
        fn: () => {
          const sx = Math.round(b.x - cx)
          const sy = Math.round(b.y - b.z - cy)
          const fade = Math.max(0.2, 1 - b.elapsedMs / b.maxLifeMs)
          const fireAni = b.charged
            ? 'passiveobject/character/gunner/animation/laserrifle/chargedlaserfire3.ani'
            : 'passiveobject/character/gunner/animation/laserrifle/laserfire.ani'
          const tileAni = b.charged
            ? 'passiveobject/character/gunner/animation/laserrifle/chargedlasertile3.ani'
            : 'passiveobject/character/gunner/animation/laserrifle/lasertile.ani'
          const endAni = b.charged
            ? 'passiveobject/character/gunner/animation/laserrifle/chargedlaserend3.ani'
            : 'passiveobject/character/gunner/animation/laserrifle/laserend.ani'
          const flip = b.dir < 0
          const stepPx = 64
          for (let off = stepPx; off < b.length - stepPx; off += stepPx) {
            const tx = sx + b.dir * off
            if (tx >= -160 && tx <= 800) {
              this.catalog.drawAniAt(r, tileAni, tx, sy, b.elapsedMs, flip, 0, 0, fade)
            }
          }
          this.catalog.drawAniAt(r, fireAni, sx, sy, b.elapsedMs, flip, 0, 0, fade)
          this.catalog.drawAniAt(r, endAni, sx + b.dir * b.length, sy, b.elapsedMs, flip, 0, 0, fade)
        },
      })
    }

    // Standalone PVF .ani VFX (Explosions, Muzzle Flashes, Hit Sparks)
    for (const v of this.aniVfxs) {
      const wx = v.followPlayer ? this.px + (v.offX ?? 0) : v.x
      const wy = v.followPlayer ? this.py + (v.offY ?? 0) : v.y
      const wz = v.followPlayer ? this.pz : v.z
      yDraw.push({
        y: wy + 1.2,
        fn: () => {
          const sx = Math.round(wx - cx)
          const sy = Math.round(wy - wz - cy)
          for (const ani of v.anis) {
            this.catalog.drawAniAt(r, ani, sx, sy, v.elapsedMs, v.flipX)
          }
        },
      })
    }

    yDraw.sort((a, b) => a.y - b.y)
    for (const item of yDraw) item.fn()

    // 6. Foreground [close] map animations + [close] PathGates
    for (const a of map.anims) {
      if (a.layer === 'close') {
        this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, elapsedMs)
      }
    }
    for (const g of gates) {
      if (g.gateDef && g.gateDef.layer === 'close') {
        this.renderSinglePathGate(g.gateDef, g.x - cx, g.y - cy, roomCleared, elapsedMs)
      }
    }

    // 7. Floating Damage & Loot Numbers
    for (const dt of this.dmgTexts) {
      const sx = Math.round(dt.x - cx)
      const sy = Math.round(dt.y - cy)
      // t121：样式由 floatingDmgStyle(kind) 决定（gold/item 独立；缺省 kind 时与旧 crit/isHeal/isElectro 规则一致）
      const st = floatingDmgStyle(dt)
      this.text.drawText(dt.text, sx, sy, {
        align: 'center',
        size: st.size,
        bold: true,
        r: st.r,
        g: st.g,
        b: st.b,
      })
    }

    // 8. Authentic Dungeon HUD Overlays (Target Monster HP, Top-Right `MiniMap.img`, Bottom-Right `连击杀伤率 / 评分`)
    this.renderDungeonTopOverlays(pctx, mouseX, mouseY, mouseDown, buttons)

    // 9. Entering Title Cut-in Animation
    if (this.titleBannerMs > 0 && this.activeDungeonDef?.enteringTitleAni) {
      const alpha = Math.min(1, this.titleBannerMs / 500)
      this.catalog.drawAniAt(
        r,
        this.activeDungeonDef.enteringTitleAni,
        320,
        145,
        2400 - this.titleBannerMs,
        false,
        0,
        0,
        alpha,
      )
    }

    // 10. Death / Revive Coin Prompt OR Clear Summary & 4-Card Reward Flip!
    if (!this.pAlive) {
      r.drawRect(170, 145, 300, 110, 0.04, 0.06, 0.11, 0.95)
      r.drawOutline(170, 145, 300, 110, 0.85, 0.36, 0.36, 1, 1)
      this.text.drawText('角色已倒下，是否使用复活币？', 320, 162, { align: 'center', bold: true, r: 1, g: 0.86, b: 0.55 })
      this.text.drawText(`剩余复活币：${pctx.coins} 个 (快捷键 C)`, 320, 184, { align: 'center', size: 11, r: 0.88, g: 0.92, b: 0.96 })
      if (pctx.coins > 0) {
        this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:use_coin', 206, 214, 106, 26, '使用复活币 (C)', true)
      }
      this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:giveup', 328, 214, 106, 26, '返回城镇')
    } else if (this.clearPhase === 'summary' || this.clearPhase === 'cards') {
      this.renderClearAndCardFlipOverlay(mouseX, mouseY, mouseDown, pctx, buttons)
    }
  }

  private renderSinglePathGate(
    gateDef: PvfPathGateDef,
    sx: number,
    sy: number,
    roomCleared: boolean,
    elapsedMs: number,
  ): void {
    const r = this.renderer
    for (const e of gateDef.entries) {
      const show =
        e.animType === 0 ||
        (e.animType === 1 && !roomCleared) ||
        (e.animType === 2 && roomCleared)
      if (show) {
        this.catalog.drawAniAt(r, e.aniPath, sx, sy, elapsedMs, false, e.varA, e.varB)
      }
    }
  }

  private drawTiledBackgroundAni(aniPath: string, scrollX: number, scrollY: number): void {
    const ani = this.res.getCachedAni(aniPath)
    if (!ani || !ani.frames.length) return
    const f = ani.frames[0]
    if (f.imageIndex < 0 || f.imageIndex >= ani.images.length) return
    const sh = this.res.ensureImg(ani.images[f.imageIndex])
    const spr = sh?.frames[f.spriteIndex]
    if (!spr || spr.w <= 0) return

    const startX = -(((scrollX % spr.w) + spr.w) % spr.w)
    const rawDy = f.posY + spr.keyY - scrollY
    const dy = spr.h >= 480 ? Math.max(400 - spr.h, rawDy) : rawDy
    for (let dx = startX; dx < 640; dx += spr.w) {
      this.renderer.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h)
    }
  }

  private renderMonster(m: LiveMonster, cx: number, cy: number, elapsedMs: number): void {
    const r = this.renderer
    const sx = Math.round(m.x - cx)
    const sy = Math.round(m.y - cy)
    if (sx < -160 || sx > 800) return

    const alpha = m.state === 'dead' ? Math.max(0, m.fadeMs / 500) : 1
    r.drawShadow(sx, sy, isBossRole(m.role) ? 34 : 24, 9, 0.55 * alpha)

    const drawY = Math.round(sy - m.z - (m.def?.floatingHeight ?? 0))
    // 线 A（R1-A3）：状态名与 Go 统一（hit/down）；.mob 动画键仍为 damage/damage2/down → hit 映射到 damage 动画。
    const aniKey = m.state === 'dead' ? 'down' : m.state === 'hit' ? 'damage' : m.state
    const aniPath = m.def?.anis[aniKey] || m.def?.anis.stay || ''
    let topY = drawY - 78
    const animClock = m.freezeMs > 0 ? 0 : m.stateMs
    if (aniPath) {
      // 朝向约定（t122 像素级判读，更正 t88/t94 的读图误判）：怪物素材默认朝右（14/15 代表怪种；goblin stay 帧红眼/獠牙/木棒在画面右侧，
      // 全库 flipH 帧 0；hit→damage、dead→down 素材同朝右）。facingLeft = 玩家在左 → true → flipX=true 翻转（素材朝右→朝左=面向玩家）；
      // 玩家在右 → false → flipX=false 不翻转（朝右=面向玩家）。旧实现 `!m.facingLeft` 把两侧都画反成背对玩家（用户 03:43「怪物朝向不对」的直接根因）。
      // 仅视觉；逻辑朝向/单侧攻击盒/命中判定（均按 m.facingLeft）不变。
      const res = this.catalog.drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)
      if (res.drawn) topY = res.topY
      else r.drawRect(sx - 18, drawY - 64, 36, 64, isBossRole(m.role) ? 0.75 : 0.45, 0.22, 0.28, alpha)
    } else {
      r.drawRect(sx - 18, drawY - 64, 36, 64, isBossRole(m.role) ? 0.75 : 0.45, 0.22, 0.28, alpha)
    }

    // t139（CF-07）：受击闪白 —— 仅 `hit` 态且 stateMs < monsterHitFlashMs()（PC [IDA 推断] ~200ms，[待证] 未校准）。
    // 用同一帧 sprite 以 additive 白重绘（与 drawAniAt 同几何/翻转）；无 sprite 时退回矩形叠加。
    // 不影响下方冰冻蓝/眩晕星/感电条（独立叠加在怪物本体上，仅 hit 态）。
    const flashA = monsterHitFlashAlpha(m.state, m.stateMs, this.monsterHitFlashMs())
    if (flashA > 0) {
      let overlaid = false
      // 防御：renderMonster 的既有测试 harness 可能不提供 res（t88 makeRenderEngine 的 res 为 {}）→ 取不到 sprite 时退回矩形叠加。
      const resAny = this.res as unknown as {
        getCachedAni?: (p: string) => AniDef | undefined
        ensureImg?: (p: string) => { frames: Array<GpuSpriteFrame | null> } | undefined
      } | null
      const hasResAni = !!resAny && typeof resAny.getCachedAni === 'function' && typeof resAny.ensureImg === 'function'
      if (aniPath && hasResAni) {
        const ani = resAny!.getCachedAni!(aniPath)
        const sm = ani ? sampleAniFrame(ani, animClock) : null
        const f = sm?.frame
        if (ani && f && f.imageIndex >= 0 && f.imageIndex < ani.images.length) {
          const imgPath = formatAniImageTemplate(ani.images[f.imageIndex], 0, 0)
          const sheet = resAny!.ensureImg!(imgPath)
          const spr = sheet?.frames[f.spriteIndex]
          if (spr) {
            const effFlipX = m.facingLeft !== f.flipH
            const offX = f.posX + spr.keyX
            const offY = f.posY + spr.keyY
            const fa = flashA * alpha
            if (Math.abs(f.rotation) > 0.001 || Math.abs(f.scaleX - 1) > 0.001 || Math.abs(f.scaleY - 1) > 0.001) {
              const scx = m.facingLeft ? -f.scaleX : f.scaleX
              r.drawSpriteRotated(
                spr.gpu, spr.sx, spr.sy, spr.w, spr.h,
                sx, drawY, offX, offY, scx, f.scaleY,
                m.facingLeft ? -f.rotation : f.rotation,
                f.flipH, f.flipV, 1, 1, 1, fa, BlendMode.Additive,
              )
            } else {
              const dx = effFlipX ? sx - offX - spr.w : sx + offX
              const dy = drawY + offY
              // t143（R20-F4）：与本体 drawAniAt（pvfCatalog）一致，第 16 参传帧的 flipV（上下翻转），
              // 否则命中帧 flipV=true 时闪白叠加层与本体上下镜像不一致。旋转分支已传 f.flipV。
              r.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, 1, 1, 1, fa, BlendMode.Additive, f.flipV)
            }
            overlaid = true
          }
        }
      }
      if (!overlaid) {
        r.drawRect(sx - 18, topY, 36, Math.max(24, drawY - topY), 1, 1, 1, flashA * alpha, BlendMode.Additive)
      }
    }

    // Visual status indicators (Stun stars / Freeze ice tint / Electrocution sparks)
    if (m.state !== 'dead') {
      if (m.freezeMs > 0) {
        r.drawRect(sx - 18, topY, 36, Math.max(24, drawY - topY), 0.35, 0.82, 1.0, 0.32, BlendMode.Additive)
      }
      if (m.stunMs > 0) {
        this.text.drawText('★ 眩晕 ★', sx, Math.max(14, topY - 14), { align: 'center', size: 10, bold: true, r: 1, g: 0.92, b: 0.28 })
      } else if (m.electroMs > 0 && Math.floor(elapsedMs / 120) % 2 === 0) {
        r.drawRect(sx - 12, topY + 12, 24, 3, 0.55, 0.92, 1.0, 0.7, BlendMode.Additive)
      }
    }
  }

  /** Authentic Ground Drop: `FieldImage.img #30` brown treasure chest / `#25..#27` coins + dark-teal rounded pill (`media_1798301260856_1abf4570.jpg`). */
  private renderGroundDrop(d: LiveGroundDrop, cx: number, cy: number, buttons: PanelButtonRect[]): void {
    const r = this.renderer
    const sx = Math.round(d.x - cx)
    const sy = Math.round(d.y - d.z - cy)
    if (sx < -80 || sx > 720) return

    r.drawShadow(Math.round(d.x - cx), Math.round(d.y - cy), 14, 5, 0.5)
    if (d.itemId === 0) {
      const coinFrame = d.count >= 200 ? 25 : d.count >= 30 ? 27 : 26
      const f = this.getFrame(DUNGEON_UI_IMGS.fieldImage, coinFrame)
      if (f) {
        this.drawFrame(DUNGEON_UI_IMGS.fieldImage, coinFrame, Math.round(sx - f.w * 0.5), sy - f.h)
      } else {
        r.drawRect(sx - 8, sy - 10, 16, 10, 1.0, 0.82, 0.18, 0.95)
      }
      const lbl = `${d.count} 金币`
      const lw = this.text.measureWidth(lbl, 11, false) + 12
      const px = Math.round(sx - lw * 0.5)
      const py = sy - 34
      r.drawRect(px, py, lw, 16, 0.05, 0.19, 0.22, 0.84)
      r.drawOutline(px, py, lw, 16, 0.43, 0.61, 0.63, 0.9, 1)
      this.text.drawText(lbl, sx, py + 3, { align: 'center', size: 11, r: 1, g: 0.92, b: 0.52 })
    } else {
      const det = this.tooltipEngine.peekItem(d.itemId)
      const rc = det ? rarityColor(det.rarity, det.kind === 'avatar') : [0.96, 0.98, 0.98]
      // Authentic PVF [field image], defaulting to `item/fieldimage.img #30` (24x20 brown treasure chest!)
      const fieldRef = det?.fieldIcon ?? { img: DUNGEON_UI_IMGS.fieldImage, frame: 30 }
      const f = this.getFrame(fieldRef.img, fieldRef.frame) ?? this.getFrame(DUNGEON_UI_IMGS.fieldImage, 30)
      if (f) {
        this.renderer.drawSprite(
          f.gpu,
          f.sx,
          f.sy,
          f.w,
          f.h,
          Math.round(sx - f.w * 0.5),
          sy - f.h,
          f.w,
          f.h,
        )
      } else {
        r.drawRect(sx - 12, sy - 20, 24, 20, 0.48, 0.32, 0.14, 0.96)
      }
      const label = det?.name ?? `物品 #${d.itemId}`
      const lw = this.text.measureWidth(label, 11, false) + 14
      const px = Math.round(sx - lw * 0.5)
      const py = sy - (f ? f.h : 20) - 19
      // Exact dark-teal rounded pill matching `media_1798301260856_1abf4570.jpg` ("生锈的铁片")
      r.drawRect(px, py, lw, 17, 0.05, 0.19, 0.22, 0.84)
      r.drawOutline(px, py, lw, 17, 0.43, 0.61, 0.63, 0.92, 1)
      this.text.drawText(label, sx, py + 3, { align: 'center', size: 11, r: rc[0], g: rc[1], b: rc[2] })
    }
    buttons.push({ id: `dg:pickup:${d.objId}`, x: sx - 26, y: sy - 44, w: 52, h: 46 })
  }

  private renderDungeonTopOverlays(
    _pctx: DungeonPlayerContext,
    _mouseX: number,
    _mouseY: number,
    _mouseDown: boolean,
    _buttons: PanelButtonRect[],
  ): void {
    const r = this.renderer

    // 1. Top-Left Target Monster HP Bar (shown cleanly after player engages a monster!)
    const tm = this.targetMonster
    if (tm && tm.hp > 0 && this.totalHitsDealt > 0) {
      r.drawRect(8, 6, 248, 34, 0.03, 0.06, 0.11, 0.86)
      r.drawOutline(8, 6, 248, 34, 0.40, 0.50, 0.64, 0.9, 1)
      if (tm.def?.faceIcon) {
        this.drawFrame(tm.def.faceIcon.img, tm.def.faceIcon.frame, 12, 9, false, 26, 26)
      } else {
        r.drawRect(12, 9, 26, 26, 0.35, 0.16, 0.22, 0.95)
      }
      const prefix = isBossRole(tm.role) ? '[领主] ' : tm.role >= 1 ? '[精英] ' : ''
      this.text.drawText(`${prefix}Lv.${tm.level} ${tm.def?.name ?? '#' + tm.monsterId}`, 44, 10, {
        size: 11,
        bold: true,
        r: isBossRole(tm.role) ? 1.0 : 0.95,
        g: isBossRole(tm.role) ? 0.72 : 0.92,
        b: isBossRole(tm.role) ? 0.88 : 0.82,
      })
      const ratio = Math.max(0, Math.min(1, tm.hp / Math.max(1, tm.hpMax)))
      r.drawRect(44, 25, 204, 9, 0.10, 0.06, 0.08, 0.95)
      r.drawRect(44, 25, Math.round(204 * ratio), 9, isBossRole(tm.role) ? 0.96 : 0.88, 0.26, isBossRole(tm.role) ? 0.55 : 0.22, 0.96)
    }

    // 2. Authentic Top-Right `MiniMap.img` + `dg.minimapImg` (`map/minimap/act1.img`) Radar & Room Grid!
    //    Matches `media_1798301226844_08eacc02.jpg` & `media_1798301260856_1abf4570.jpg` 1:1:
    //    - Behind: `minimap.img #2` top maroon title banner (at x=432, y=3) + left-protruding circular radar ring (at x=398, y=18)
    //    - In front: `78x94` rectangular minimap box `(554, 22, 78, 94)` with `"地图"` header + `74x74` `Act1.img` room grid!
    const dg = this.activeDungeonDef
    const dgTitle = dg?.name ?? '洛兰'

    const f2 = this.getFrame(DUNGEON_UI_IMGS.minimap, 2)
    if (f2) {
      // Top maroon dungeon title banner + gold filigree swirl (`srcY = 0..19`) flush to top-right `x = 634`
      this.renderer.drawSprite(f2.gpu, f2.sx, f2.sy, f2.w, Math.min(19, f2.h), 432, 3, f2.w, Math.min(19, f2.h))
      // Circular radar ring (`srcY = 19..f2.h`) protruding on the left of `(554, 22)` (`x = 496..556`)!
      if (f2.h > 19) {
        this.renderer.drawSprite(f2.gpu, f2.sx, f2.sy + 19, f2.w, f2.h - 19, 398, 20, f2.w, f2.h - 19)
      }
    }
    this.text.drawText(dgTitle, 594, 6, { align: 'center', size: 12, bold: true, r: 0.04, g: 0.03, b: 0.02 })
    this.text.drawText(dgTitle, 593, 5, { align: 'center', size: 12, bold: true, r: 0.96, g: 0.92, b: 0.80 })

    // Rectangular `78x94` minimap panel drawn ON TOP of the right half of the circular radar ring
    r.drawRect(554, 22, 78, 94, 0.11, 0.10, 0.07, 0.96)
    r.drawRect(555, 23, 76, 16, 0.17, 0.15, 0.10, 0.98)
    this.drawFrame(DUNGEON_UI_IMGS.minimap, 36, 581, 25) // "地图"
    r.drawOutline(616, 25, 11, 11, 0.62, 0.56, 0.42, 0.95, 1)
    this.text.drawText('N', 621, 26, { align: 'center', size: 9, r: 0.86, g: 0.80, b: 0.64 })

    const boxX = 556
    const boxY = 40
    this.drawFrame(DUNGEON_UI_IMGS.minimap, 1, boxX, boxY)
    r.drawOutline(554, 22, 78, 94, 0.62, 0.55, 0.38, 0.98, 1)
    r.drawRect(555, 39, 76, 1, 0.52, 0.46, 0.32, 0.95)

    const mw = dg ? Math.max(1, dg.mazeW) : 3
    const mh = dg ? Math.max(1, dg.mazeH) : 3
    const minimapTilesImg = dg?.minimapImg || 'map/minimap/act1.img'

    const isAdjacentToVisited = (tx: number, ty: number): boolean => {
      const dirs: Array<[number, number, number]> = [
        [-1, 0, 1],
        [1, 0, 4],
        [0, -1, 8],
        [0, 1, 2],
      ]
      for (const [ox, oy, needBit] of dirs) {
        const vx = tx + ox
        const vy = ty + oy
        if (this.visitedRooms.has(`${vx},${vy}`)) {
          const vMask = dg?.doorGrid[vy]?.[vx] ?? 0
          if ((vMask & needBit) !== 0) return true
        }
      }
      return false
    }

    r.setScissor(boxX, boxY, 74, 74)
    const startRx = mw <= 4 ? 0 : this.roomX - 2
    const startRy = mh <= 4 ? 0 : this.roomY - 2
    const colsToDraw = mw <= 4 ? mw : 5
    const rowsToDraw = mh <= 4 ? mh : 5
    const gx0 = mw <= 4 ? boxX + 74 - mw * 18 - 2 : boxX + 1
    const gy0 = mh <= 4 ? boxY + 2 : boxY + 1

    for (let dy = 0; dy < rowsToDraw; dy++) {
      for (let dx = 0; dx < colsToDraw; dx++) {
        const rx = startRx + dx
        const ry = startRy + dy
        if (rx < 0 || ry < 0 || rx >= mw || ry >= mh) continue
        const mask = dg?.doorGrid[ry]?.[rx] ?? 0
        if (mask === 0 && !(rx === this.roomX && ry === this.roomY)) continue

        const cx = gx0 + dx * 18
        const cy = gy0 + dy * 18
        const isCur = rx === this.roomX && ry === this.roomY
        const isBoss = rx === this.bossX && ry === this.bossY
        const isVis = this.visitedRooms.has(`${rx},${ry}`)

        if (isVis && mask > 0) {
          this.drawFrame(DUNGEON_UI_IMGS.minimap, 0, cx - 2, cy - 2)
          const tileFrame = ((Math.abs(rx * 3 + ry)) & 3) + (mask - 1) * 8 + (isCur ? 4 : 0)
          if (!this.drawFrame(minimapTilesImg, tileFrame, cx, cy)) {
            r.drawRect(cx + 1, cy + 1, 16, 16, 0.16, isCur ? 0.65 : 0.34, 0.16, 0.95)
          }
          if (!isCur && !isBoss) {
            this.drawFrame(DUNGEON_UI_IMGS.minimap, 25, cx + 5, cy + 5, false, 8, 8, 0.7)
          }
        } else if (!isVis && isAdjacentToVisited(rx, ry)) {
          if (!this.drawFrame(minimapTilesImg, 120, cx, cy)) {
            r.drawRect(cx + 1, cy + 1, 16, 16, 0.34, 0.68, 0.18, 0.95)
          }
          this.text.drawText('?', cx + 9, cy + 3, { align: 'center', size: 11, bold: true, r: 0.10, g: 0.28, b: 0.08 })
        } else if (isBoss) {
          this.drawFrame(DUNGEON_UI_IMGS.minimap, 0, cx - 2, cy - 2)
        }

        if (isBoss) {
          this.drawFrame(DUNGEON_UI_IMGS.minimap, 37, cx + 1, cy + 2)
        }
        if (isCur) {
          this.drawFrame(DUNGEON_UI_IMGS.minimap, 3, cx + 6, cy + 3)
        }
      }
    }
    r.setScissor(0, 0, 640, 480)

    // 3. Combo Counter above Score on Right
    if (this.comboCount >= 2) {
      // t139（CF-24）：PC 实测原文「3 Hit Combo!」→ `N Hit Combo!`（旧 `N Combo` 缺 Hit 与 `!`）。
      this.text.drawText(comboHudText(this.comboCount), 630, 304, {
        align: 'right',
        size: 16,
        bold: true,
        r: 1.0,
        g: 0.84,
        b: 0.26,
      })
    }

    // 4. Bottom-Right `X% 连击杀伤率` & `F..SSS 评分` above MP orb!
    //    Matches `media_1798301226844_08eacc02.jpg` (`0% 连击杀伤率 / F 评分` -> `50% 连击杀伤率 / F 评分`)
    const techPct = this.getTechHitRatePct()
    const rankNames = ['SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E', 'F']
    const rankLabel = `${rankNames[this.getLiveRankIdx()]} 评分`
    const rateLabel = `${techPct}% 连击杀伤率`
    this.text.drawText(rateLabel, 631, 336, { align: 'right', size: 13, bold: true, r: 0.02, g: 0.03, b: 0.05 })
    this.text.drawText(rateLabel, 630, 335, { align: 'right', size: 13, bold: true, r: 0.90, g: 0.93, b: 0.96 })
    this.text.drawText(rankLabel, 631, 355, { align: 'right', size: 13, bold: true, r: 0.02, g: 0.03, b: 0.05 })
    this.text.drawText(rankLabel, 630, 354, { align: 'right', size: 13, bold: true, r: 0.90, g: 0.93, b: 0.96 })
  }

  // ============================================================================
  // Render 3: Authentic Clear Rank Summary (`result2.img`) & 4-Card Reward Flip (`reward.img`)
  // ============================================================================
  private renderClearAndCardFlipOverlay(
    mouseX: number,
    mouseY: number,
    mouseDown: boolean,
    pctx: DungeonPlayerContext,
    buttons: PanelButtonRect[],
  ): void {
    const r = this.renderer
    const info = this.clearInfo
    const totalExp = (info?.baseExp ?? 0) + (info?.rankExp ?? 0)
    const sec = Math.max(1, Math.round((info?.clearMs ?? 12000) / 1000))

    if (this.clearPhase === 'summary') {
      // Authentic right-aligned `result2.img` dark blue vignette (#0 372x480 at x=268) + #4 teal magic circle + Chinese labels!
      if (!this.drawFrame(DUNGEON_UI_IMGS.result2, 0, 268, 0)) {
        r.drawRect(268, 0, 372, 392, 0.02, 0.06, 0.14, 0.88)
      }
      this.drawFrame(DUNGEON_UI_IMGS.result2, 4, 340, 62, false, undefined, undefined, 0.45, BlendMode.Additive)
      this.drawFrame(DUNGEON_UI_IMGS.result2, 6, 312, 24, true) // 成绩
      this.drawFrame(DUNGEON_UI_IMGS.result2, 2, 318, 72)       // 连击杀伤率 / 最高连击点数
      this.drawFrame(DUNGEON_UI_IMGS.result2, 3, 318, 166)      // 通关时间
      this.drawFrame(DUNGEON_UI_IMGS.result2, 9, 318, 204)      // 评分
      // Rank letter sprite (`result2.img #18` = SSS .. `#26` = F)
      this.drawFrame(DUNGEON_UI_IMGS.result2, 18 + Math.min(8, this.computedRankIdx), 516, 224, true)
      this.drawFrame(DUNGEON_UI_IMGS.result2, 7, 318, 286)      // 经验值

      this.text.drawText(`${this.getTechHitRatePct()}%`, 598, 79, { align: 'right', size: 13, bold: true, r: 1, g: 0.92, b: 0.55 })
      this.text.drawText(`${this.maxCombo}`, 598, 134, { align: 'right', size: 13, bold: true, r: 0.65, g: 0.94, b: 1 })
      this.text.drawText(`${Math.floor(sec / 60)}分 ${sec % 60}秒`, 598, 174, { align: 'right', size: 12, bold: true, r: 0.95, g: 0.95, b: 0.92 })
      this.text.drawText(`+${totalExp.toLocaleString()}`, 598, 298, { align: 'right', size: 15, bold: true, r: 0.52, g: 1.0, b: 0.64 })

      this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:to_cards', 462, 352, 136, 24, '翻开通关奖励牌 →', true)
      return
    }

    // Authentic 4-Card Reward Flip (`reward.img #33, #84, #82, #36/#37, #41/#42, #94, #101, #124/#135, #95..97`)
    if (!this.drawFrame(DUNGEON_UI_IMGS.reward, 33, 0, 0, false, 640, 392, 0.88)) {
      r.drawRect(0, 0, 640, 392, 0.02, 0.05, 0.12, 0.84)
    }
    this.drawFrame(DUNGEON_UI_IMGS.reward, 84, 0, 0, true) // "奖励" at k=(283, 6)
    this.drawFrame(DUNGEON_UI_IMGS.reward, 82, 0, 0, true) // "请选择奖励卡牌 (快捷键 1-8)" at k=(177, 67)

    const startX = 10
    const gapX = 156

    // Top Row: 4 Free Cards (type = 0, idx = 0..3, hotkeys 1..4)
    const freePicked = this.cardState.freeIdx !== 0xff
    for (let i = 0; i < 4; i++) {
      const cx = startX + i * gapX
      const cy = 92
      const isChosen = this.cardState.freeIdx === i
      const hov = !freePicked && mouseX >= cx && mouseX <= cx + 153 && mouseY >= cy && mouseY <= cy + 97

      if (isChosen) {
        this.drawFrame(DUNGEON_UI_IMGS.reward, 42, cx + 6, cy + 18)
        this.drawFrame(DUNGEON_UI_IMGS.reward, 41, cx, cy)
        this.renderFlippedCardContent(
          cx,
          cy,
          mouseX,
          mouseY,
          info?.freeItemId ?? 0,
          info?.freeCount ?? 1,
          info?.freeBonusGold ?? 0,
          pctx,
        )
      } else if (freePicked) {
        this.drawFrame(DUNGEON_UI_IMGS.reward, 42, cx + 6, cy + 18, false, undefined, undefined, 0.45)
        this.drawFrame(DUNGEON_UI_IMGS.reward, 94, cx, cy, false, undefined, undefined, 0.65)
      } else {
        this.drawFrame(DUNGEON_UI_IMGS.reward, hov ? 37 : 36, cx, cy)
        this.drawFrame(DUNGEON_UI_IMGS.reward, 73 + i, cx + 62, cy + 28, true) // blue number 1..4
        buttons.push({ id: `dg:card:0:${i}`, x: cx, y: cy, w: 153, h: 97 })
      }
    }

    // Middle gold card prompt (`reward.img #101` "支付金币，可额外翻开黄金卡牌")
    this.drawFrame(DUNGEON_UI_IMGS.reward, 101, 139, 196)

    // Bottom Row: 4 Gold Cards (type = 1, idx = 0..3, hotkeys 5..8)
    const goldCost = info?.goldCardCost ?? 0
    const goldPicked = this.cardState.goldIdx !== 0xff
    const canAffordGold = pctx.gold >= goldCost
    for (let i = 0; i < 4; i++) {
      const cx = startX + i * gapX
      const cy = 224
      const isChosen = this.cardState.goldIdx === i
      const hov = !goldPicked && canAffordGold && mouseX >= cx && mouseX <= cx + 153 && mouseY >= cy && mouseY <= cy + 97

      if (isChosen) {
        this.drawFrame(DUNGEON_UI_IMGS.reward, 42, cx + 6, cy + 18)
        this.drawFrame(DUNGEON_UI_IMGS.reward, 138, cx, cy)
        this.renderFlippedCardContent(
          cx,
          cy,
          mouseX,
          mouseY,
          this.cardState.goldItemId,
          this.cardState.goldCount || 1,
          this.cardState.goldBonusGold,
          pctx,
        )
      } else if (goldPicked) {
        this.drawFrame(DUNGEON_UI_IMGS.reward, 135, cx, cy, false, undefined, undefined, 0.55)
      } else if (!canAffordGold) {
        // Native Chinese `#135` ("黄金卡牌 / 金币余额不足")!
        this.drawFrame(DUNGEON_UI_IMGS.reward, 135, cx, cy)
      } else {
        // Native Chinese `#124` ("黄金卡牌 / 金币") + gold cost + gold number 5..8!
        this.drawFrame(DUNGEON_UI_IMGS.reward, 124, cx, cy)
        if (hov) r.drawOutline(cx, cy, 153, 97, 1.0, 0.88, 0.32, 1, 2)
        this.text.drawText(goldCost.toLocaleString(), cx + 76, cy + 62, {
          align: 'center',
          size: 11,
          bold: true,
          r: 1.0,
          g: 0.90,
          b: 0.36,
        })
        buttons.push({ id: `dg:card:1:${i}`, x: cx, y: cy, w: 153, h: 97 })
      }
    }

    // Bottom 3 Post-Clear Action Buttons (`1:75 EPLP_COMMAND` cmd = 0, 1, 2)
    this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:eplp:0', 118, 344, 124, 26, '再次挑战地下城', true)
    this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:eplp:1', 258, 344, 124, 26, '选择其他地下城')
    this.drawBtn(mouseX, mouseY, mouseDown, buttons, 'dg:eplp:2', 398, 344, 124, 26, '返回城镇 (ESC)')
  }

  private renderFlippedCardContent(
    x: number,
    y: number,
    mouseX: number,
    mouseY: number,
    itemId: number,
    count: number,
    bonusGold: number,
    pctx: DungeonPlayerContext,
  ): void {
    const r = this.renderer
    if (itemId > 0) {
      const det = this.tooltipEngine.peekItem(itemId)
      const rc = det ? rarityColor(det.rarity, det.kind === 'avatar') : [1, 1, 1]
      const ix = x + 14
      const iy = y + 32
      this.drawFrame(DUNGEON_UI_IMGS.winCommon, 57, ix - 1, iy - 1, false, 30, 30)
      drawPvfItemIcon(r, this.res, det?.icon ?? null, det, ix, iy, { w: 28, h: 28 })
      if (det?.kind === 'stackable' && count > 1) {
        this.text.drawText(String(count), ix + 27, iy + 1, { align: 'right', size: 10, r: 1, g: 1, b: 1 })
      }
      const nm = det?.name ?? `物品 #${itemId}`
      this.text.drawText(nm.length > 9 ? nm.slice(0, 9) + '…' : nm, x + 48, y + 36, {
        size: 11,
        bold: true,
        r: rc[0],
        g: rc[1],
        b: rc[2],
      })
      if (mouseX >= ix && mouseX <= ix + 28 && mouseY >= iy && mouseY <= iy + 28 && pctx.onHoverTooltip) {
        pctx.onHoverTooltip({
          kind: 'item',
          x: ix + 14,
          y: iy + 14,
          inst: {
            itemId,
            countOrSeed: det && det.kind !== 'stackable' ? 999 : Math.max(1, count),
            upgrade: 0,
            durability: det?.maxDurability ?? 0,
            seal: 0,
            isAvatarTab: det?.kind === 'avatar',
            isEquipped: false,
          },
        })
      }
    }
    if (bonusGold > 0) {
      this.text.drawText(`+${bonusGold.toLocaleString()} 金币`, x + 48, y + 58, {
        size: 11,
        bold: true,
        r: 1.0,
        g: 0.88,
        b: 0.35,
      })
    }
  }

  private drawBtn(
    mx: number,
    my: number,
    mDown: boolean,
    buttons: PanelButtonRect[],
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    goldAccent = false,
    disabled = false,
  ): void {
    const hov = !disabled && mx >= x && mx <= x + w && my >= y && my <= y + h
    const down = hov && mDown
    const r = this.renderer

    if (!goldAccent && w <= 90 && h <= 26) {
      const fIdx = disabled ? 15 : hov ? (down ? 14 : 13) : 12
      if (this.drawFrame(DUNGEON_UI_IMGS.winCommon, fIdx, x, y, false, w, h, disabled ? 0.55 : 1)) {
        this.text.drawText(label, x + Math.round(w * 0.5), y + Math.floor((h - 11) * 0.5) + (down ? 1 : 0), {
          align: 'center',
          size: 11,
          r: disabled ? 0.55 : 0.96,
          g: disabled ? 0.58 : 0.94,
          b: disabled ? 0.62 : 0.88,
        })
        if (!disabled) buttons.push({ id, x, y, w, h })
        return
      }
    }

    r.drawRect(
      x,
      y + (down ? 1 : 0),
      w,
      h,
      disabled ? 0.08 : goldAccent ? (hov ? 0.44 : 0.30) : hov ? 0.16 : 0.09,
      disabled ? 0.10 : goldAccent ? (hov ? 0.32 : 0.22) : hov ? 0.34 : 0.20,
      disabled ? 0.13 : goldAccent ? 0.10 : hov ? 0.58 : 0.36,
      0.96,
    )
    r.drawOutline(
      x,
      y + (down ? 1 : 0),
      w,
      h,
      disabled ? 0.28 : goldAccent ? 0.96 : 0.46,
      disabled ? 0.32 : goldAccent ? 0.78 : 0.68,
      disabled ? 0.38 : goldAccent ? 0.30 : 0.94,
      1,
      1,
    )
    this.text.drawText(label, x + Math.round(w * 0.5), y + Math.floor((h - 12) * 0.5) + (down ? 1 : 0), {
      align: 'center',
      size: 11,
      bold: goldAccent,
      r: disabled ? 0.52 : 0.96,
      g: disabled ? 0.54 : 0.92,
      b: disabled ? 0.58 : 0.80,
    })
    if (!disabled) buttons.push({ id, x, y, w, h })
  }
}
