// 100% PVF-Driven Catalog, Character Paperdoll Rig, Town/Area Map Scene, and NPC Engine.
// Zero hardcoded map geometry, zero guessed NPC coordinates, zero guessed avatar sprites:
// Every town, area, tile, parallax layer, portal, NPC, dialog, item icon, skill icon, and avatar layer
// is parsed dynamically from Script.pvf via ResourceManager!

import type { WornEquipEntry } from './a12Client'
import { BlendMode, GL2SpriteRenderer } from './glRenderer'
import { normalizeImgPath, normalizePvfPath, resolveRelativePvfPath, type AniDef, type AniFrameDef } from './pvfFormat'
import type { GpuSpriteFrame, ResourceManager } from './resourceManager'
import { parseAtkScript, toLegacyAtkDef, type ParsedAtk } from './data-pvf/atkParser.ts'
import { parseChrScript, type ChrInitialValues } from './data-pvf/chrParser.ts'
import { parseMobScript, type ParsedMob } from './data-pvf/mobParser.ts'
import { parseActScript } from './data-pvf/actParser.ts'
import { parseSklScript, type ParsedSkl } from './data-pvf/sklParser.ts'
import type { ParsedStackable } from './data-pvf/stackableParser.ts'
import { StackableLoader } from './data-pvf/stackableLoader.ts'
import { decodeGreedDoorGrid } from './data-pvf/greedGrid.ts'
import { resolveMobDefaults } from './data-pvf/mobDefaults.ts'
import { parseMapMonsterDataLine } from './data-pvf/mapParser.ts'
import type { PvfDiagnostic } from './data-pvf/types.ts'
// t138：首批技能动作 stem（剑士 4 技能；数据化表；不改变 `.chr` 解析）
import { skillPresentationMotionsForJob } from './data-pvf/skillPresentation.ts'

export interface TownAreaDef {
  areaId: number
  mapPath: string // normalized PVF path e.g. map/elvengard/gate.map
  areaType: string // 'normal' | 'gate' | 'dungeon gate' | 'pub' | ...
  minimapRect?: [number, number, number, number]
  gateSpawnX: number
  gateSpawnY: number
  worldmapId?: number // e.g. 1=GranFloris1, 2=GranFloris2, 3=SkyCastle, 4=Behemoth, 100=Towers
}

export interface TownDef {
  village: number
  name: string
  path: string
  enteringTitleAni?: string
  cutsceneImg?: string
  gateAreaId: number
  gateX: number
  gateY: number
  areas: TownAreaDef[]
}

export interface RegionDef {
  id: number
  name: string
  englishName: string
  towns: number[]
}

export interface NpcDialogEntry {
  index: number
  minLv: number
  maxLv: number
  text: string
}

export interface NpcDef {
  id: number
  path: string
  name: string
  fieldName: string
  fieldAniPath: string
  storageDiamondAniPath?: string
  smallFace?: { img: string; frame: number }
  bigFace?: { img: string; frame: number }
  popupFace?: { img: string; frame: number }
  fieldWav?: string
  talkWav?: string
  farewellWav?: string
  roles: Array<{ role: string; arg: number }>
  skillJobTags: string[] // e.g. ['gunner', 'at gunner', 'common'] from PVF [skill] blocks
  hasQuest: boolean      // true iff NPC is a quest giver/finisher in PVF quest/quest.lst
  hasFavor: boolean      // true iff NPC has [favorable relationship] in PVF
  directObjectRole: 'storage' | 'guild_storage' | 'postbox' | 'vending' | 'board' | null
  questSpeech: string
  dialogs: NpcDialogEntry[]
}

export interface MapTileLayer {
  imgPath: string
  frameIndex: number
}

export interface MapTileRef {
  layers: MapTileLayer[]
}

export interface MapAnimPlacement {
  aniPath: string
  layer: 'distantback' | 'middleback' | 'closeback' | 'bottom' | 'normal' | 'close'
  x: number
  y: number
  z: number
  isBackground?: boolean
}

export interface MapNpcPlacement {
  npcId: number
  flipLeft: boolean
  x: number
  y: number
  z: number
  def: NpcDef
}

export interface MapPortal {
  x: number
  y: number
  w: number
  h: number
  targetVillage: number // -1 = dungeon gate, -2 = guild agit
  targetArea: number
}

export interface WalkRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * t111（t96 §4.5#4）：Java 服务端 `TownCatalog.computeReturn`（C# `ComputeDungeonReturnFromMap`，服务端权威）的等价纯函数镜像。
 * 依据 Java `TownCatalog.java:130-182`：
 *   - 找 `[town movable area]` 中 `targetVillage === -1 && targetArea === -1` 的门（Java 取最后一个，TS 由调用方给回指门）；
 *   - walk 包围盒 = `[virtual movable area]` 所有行 `[x, x+w]`/`[y, y+h]` 的并集（TS 传 `dstMap.walkRects`）；
 *   - `midX = (minX + maxX) / 2`（Java int 向零截断）；`portalMid = px + pw / 2`；
 *   - `rx = portalMid >= midX ? px - 75 : px + pw + 75`；`ry = py + ph / 2`；
 *   - 依次夹取：`rx < minX + 40 → minX + 40`；`rx > maxX - 40 → maxX - 40`；`ry < minY + 20 → minY + 20`；`ry > maxY - 20 → maxY - 20`。
 * 无 walk 包围盒（Java `foundWalk=false`）→ 返回 null（Java 不写返回点）。
 * 这是「城镇返回点」算法（不是「门外 38px」）；dir 不在 Java 公式内（t96 §4.5#5，见 computePortalSpawn）。
 */
export function computePortalReturnPoint(
  portal: { x: number; y: number; w: number; h: number },
  walkRects: ReadonlyArray<WalkRect>,
): { x: number; y: number } | null {
  if (!walkRects || walkRects.length === 0) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const r of walkRects) {
    if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) continue
    minX = Math.min(minX, r.x)
    maxX = Math.max(maxX, r.x + r.w)
    minY = Math.min(minY, r.y)
    maxY = Math.max(maxY, r.y + r.h)
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) return null
  // Java int 除法向零截断（坐标多为正数，负数时不能直接用 Math.floor）
  const midX = Math.trunc((minX + maxX) / 2)
  const portalMid = portal.x + Math.trunc(portal.w / 2)
  let rx = portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75
  let ry = portal.y + Math.trunc(portal.h / 2)
  if (rx < minX + 40) rx = minX + 40
  if (rx > maxX - 40) rx = maxX - 40
  if (ry < minY + 20) ry = minY + 20
  if (ry > maxY - 20) ry = maxY - 20
  return { x: rx, y: ry }
}

export interface MapMonsterPlacement {
  mobId: number
  /** 第 3 列 levelParam（历史误称 champType；保留旧名兼容，值与 levelParam 相同） */
  champType: number
  x: number
  y: number
  z: number
  isBoss: boolean
  // ---- t48：与 Java DungeonCatalog.java:323-356 对齐的 [monster] 行数据 ----
  /** Java monsterLine：`[monster]` 段内数据行号（0 起；无效行也占号）——0:29 spawnIndex 用它索引 .map 行 */
  spawnIndex: number
  /** 第 2 列 != 0（relativeLevel 标志：等级用 basis+levelParam，否则 levelParam 为绝对等级） */
  relativeLevel: boolean
  /** 第 3 列 levelParameter（与 champType 同值；语义见 Java DungeonCatalog） */
  levelParam: number
  /** 0=normal 1=champion 2=superChampion 3=boss（与 Java DungeonCatalog 同判定顺序：boss > super champion > champion） */
  role: 0 | 1 | 2 | 3
  /** 行尾全部标记（小写）：fixed/ratio/normal/champion/super champion/boss/... */
  tags: string[]
  /** 是否带 `[fixed]` 标记（**provisional：语义未实证（t3 U7），是否=固定不移动由消费方决定并告警**） */
  isFixed: boolean
  /** 是否带 `[ratio]` 标记（provisional：语义未实证） */
  isRatio: boolean
  /** 是否带 `[normal]` 标记（provisional：语义未实证） */
  isNormal: boolean
  isChampion: boolean
  isSuperChampion: boolean
}

export interface MapBreakableDef {
  poId: number
  x: number
  y: number
  z: number
  widthX: number
  widthY: number
  hp: number
  canDestroy: boolean
  basicAni: string
  hitAni: string
  destroyAni: string
  hitWav: string
  destroyWav: string
  /**
   * ROOM-02：`[special passive object]` 中带 `[item]` 动作的条目 binding 序号（与服务端
   * `drops.js mapSpecialObjects` 相同：按出现顺序、仅 item 动作条目自增），用于 0:29 对象条目绑定。
   */
  specialBinding?: number
}

export interface LoadedTownMap {
  village: number
  area: number
  townName: string
  mapName: string
  mapPath: string
  areaType: string
  cols: number
  width: number
  height: number
  basicEndY: number
  extRowHeight: number
  minY: number
  maxY: number
  farScroll: number
  midScroll: number
  nearScroll: number
  tiles: MapTileRef[]
  extTiles: MapTileRef[]
  anims: MapAnimPlacement[]
  npcs: MapNpcPlacement[]
  portals: MapPortal[]
  walkRects: WalkRect[]
  sounds: string[]
  pathgatePos: Array<[number, number]> // [Left, Right, Up, Down] from [pathgate pos]
  pvfMonsters: MapMonsterPlacement[]   // exact [monster] placements from .map
  breakables: MapBreakableDef[]        // destructible barrels/trees/bushes from [special passive object] & breakableobject
}

export interface JobClassMeta {
  job: number
  chrPath: string
  tag: string
  baseName: string
  growTypeNames: string[]
  awakeningNames: Record<number, string>
  bodyImageTemplate: string
  aniDir: string
  equipDir: string
  isAtSubdir: boolean
  defaultWeaponPath: string
  explanation: string
  /** 线 B（data-pvf）：.chr [initial value] 实测数值（move speed 千分比、jump power、hit recovery 等）。 */
  initialValues?: ChrInitialValues
  /** t48：.chr [width] 第 1 值（碰撞宽；实测 gunner/atfighter 40）——玩家 hurtbox 半宽数据来源 */
  width?: number
  /** t48：.chr [width] 的第 2 值（depth；实测 10）——玩家 hurtbox 半深候选（语义未实证 provisional） */
  depth?: number
  /** t103（t96 §2.1）：`.chr [getitem motion]` 原文路径（相对 `.chr` 目录；如 `Animation/GetItem.ani` / `ATAnimation/GetItem.ani`）。 */
  getitemMotion?: string
  /** t103：`[getitem motion]` 解析后的 PVF 绝对路径（相对 `.chr` 目录 + 小写归一；如 `character/swordman/animation/getitem.ani`）。缺失/空 undefined。 */
  getitemAniPath?: string
  /**
   * t147：`.chr [weapon wav]` 块（按文件内出现顺序，含空块；真实 A12 每职业 6 块）。
   * 由 `weaponAudioTags.pickWeaponWav` 按 `job + weaponKey + comboStep` 选择挥砍/命中标签；
   * gunner/atgunner 6 块全空 → 枪手无武器 wav（不猜）。缺失 undefined。
   */
  weaponWav?: string[][]
}

export type PaperdollMotion = string

export interface PaperdollLayer {
  order: number
  partType: string
  layerDir: string
  anis: Record<string, string> // motion stem -> normalized PVF .ani path
  varCode: number  // V * 100 + S
  varA: number     // V
  varB: number     // S
}

export interface PaperdollRig {
  key: string
  job: number
  titleName: string
  weaponKey: string
  /** t147：`.chr [weapon wav]` 块（按文件内顺序，含空块）；引擎按 `job + weaponKey + 段号` 选武器挥砍/命中标签。 */
  weaponWav?: string[][]
  layers: PaperdollLayer[]
  loadedMotions: Set<string>
  readyMotions: Set<string>
  /** t103：自机拾取动作 `GetItem.ani` 的 PVF 绝对路径（`.chr [getitem motion]`；`buildPaperdollRig` 预载成功才有）。 */
  pickupAniPath?: string
  /** t103：`GetItem.ani` 总时长 ms（150/200；来自 .ani totalMs，非循环，播完回原状态）。 */
  pickupAnimTotalMs?: number
}

export interface TownMapAreaNode {
  village: number
  area: number
  type: number // 0 normal, 1 gate, 3 pub, 4 dungeon gate
  realRect: [number, number, number, number] // x1, y1, x2, y2
  projRect: [number, number, number, number] // x1, y1, x2, y2 on 640x480 map
  npcs: Array<{ npcId: number; wx: number; wy: number }>
}

export interface TownMapWorldMarker {
  worldId: number
  minLv: number
  maxLv: number
  x: number
  y: number
}

export interface TownMapSheetDef {
  key: 'arad' | 'heaven' | 'warfare'
  mapImg: string
  mapFrame: number
  bgImg: string
  bgFrame: number
  areas: TownMapAreaNode[]
  worlds: TownMapWorldMarker[]
}

export interface PvfQuestDef {
  id: number
  path: string
  name: string
  grade: string // '[epic]' | '[normal]' | '[repeat]' | '[achievement]' | '[urgent]' | '[daily]' | '[training]'
  startNpc: number
  completeNpc: number
  jobTag: string
  growType: number
  minLevel: number
  maxLevel: number
  questType: string // '[hunt monster]' | '[seeking]' | '[meet npc]' | '[clear dungeon]' | ...
  intData: number[]
  dependMsg: string
  conditionMsg: string
  solveMsg: string
  rewardType: string
  rewards: Array<{ itemId: number; count: number }>
  selectRewards: Array<{ itemId: number; count: number }>
}

export interface PvfShopDef {
  shopId: number
  npcId: number
  shopType: string
  itemIds: number[]
}

export interface PvfRecipeDef {
  recipeId: number
  gold: number
  materials: Array<{ itemId: number; count: number }>
  products: Array<{ itemId: number; count: number }>
}

/**
 * t61/E-13：消耗品/可堆叠道具使用效果（PVF `.stk`，data-pvf/stackableParser.ts 解析）。
 * 接口约定（供 t62 引擎侧消费）：
 *  - `catalog.loadStackable(itemId)`（异步，缓存）/ `catalog.peekStackable(itemId)`（同步，未就绪返回 null 并触发异步加载）；
 *  - HP/MP 恢复：`hpRecovery` / `mpRecovery` = `{ op: '+' | '%', value, aux, target, raw }`。`+` 固定值、`%` 百分比（A12 实测仅这两种）；
 *    第 3 个数字 `aux`（多为 1000，也有 2000/3000/5000/10000）语义未实证，原样保留；`target` 多为 `myself`，另有 `party`。
 *    便捷换算 `computeStackableRecoveryDelta(effect, maxValue)`（provisional，见 stackableParser.ts）。
 *  - 冷却：`coolTimeMs`（`[cool time]` 数值；沿用 .skl 同名 ms 口径，stackable 侧未逐项实证）与 `coolTimeGroup`；`cooltimeMaintenance` 数组。
 *  - 限制：`minimumLevel`、`stackLimit`、`usableJobs`（`[all]`/`[fighter]`/... 小写）、`usablePeriod`（原值，语义未实证）、`attachType`、`itemGroupName`；
 *    **地图限制字段在 A12 stackable 中不存在**（全量 6,696 个 .stk 扫描无 map/place/zone 类标签）——如需「城镇/副本可用」限制须由服务端规则或显式回退 + 告警处理。
 *  - `stackableType`（`waste`/`recipe`/`etc`/...）与 `stackableTypeCode`。
 *  - 读取失败/找不到 itemId → loadStackable 返回 null 并写 `dataDiagnostics`；字段缺失 → 对应属性 undefined（不伪造默认），解析诊断在 `parsed.diagnostics`。
 */
export type PvfStackableDef = ParsedStackable

export interface PvfWorldMapDef {
  worldId: number
  name: string
  mapImg: string
  mapFrame: number
  dungeonIds: number[]
  dungeonEntries: Array<{ dungeonId: number; questCond: number }>
}

export interface WorldMapPatternSlot {
  unselX: number
  unselY: number
  selX: number
  selY: number
  balloonX: number
  balloonY: number
}

export interface PathGateLayerEntry {
  aniPath: string
  animType: number // 0 = always, 1 = closed only, 2 = open only
  varA: number
  varB: number
}

export interface PvfPathGateDef {
  poId: number
  name: string
  layer: MapAnimPlacement['layer']
  entries: PathGateLayerEntry[]
}

export interface PvfDungeonDef {
  dungeonId: number
  path: string
  name: string
  explain: string
  minLevel: number
  basisLevel: number
  patternType: number  // 1=[A], 2=[B] from [worldmap pattern info]
  patternIndex: number // 1..10 from [worldmap pattern info]
  enteringTitleAni?: string
  cutsceneImg?: string
  cutsceneFrame?: number
  minimapImg: string
  slotImg?: string
  slotFrame?: number
  pathgateObjects: number[] // [LeftNorm, LeftBoss, LeftWall, RightNorm, RightBoss, RightWall, UpNorm, UpBoss, DownNorm, DownBoss]
  startRooms: Array<[number, number]>
  bossRooms: Array<[number, number]>
  mazeW: number
  mazeH: number
  doorGrid: number[][] // [y][x] 4-bit mask: 1=Right, 2=Up, 4=Left, 8=Down
  /**
   * t65/B-18：`[greed]` 门掩码解码的 provisional/告警（A..P→4-bit 为代码推断；非法/缺失字符按 0 解码并逐格诊断）。
   * 始终存在（至少一条 provisional 总告警）；t66 用 warnOnce 去重输出（带 dungeonId）。
   */
  warnings?: string[]
}

export interface PvfMonsterDef {
  monsterId: number
  name: string
  width: number
  floatingHeight: number
  isRanged: boolean
  weight: number
  hitRecovery: number
  moveSpeed: number
  attackDelayMs: number
  sight: number
  faceIcon: IconRef | null
  anis: {
    stay: string
    move: string
    attack: string
    damage: string
    damage2: string
    down: string
    overturn: string
  }
  // ---- 线 B（data-pvf）新增：t3 §3.1/§4 实测 AI 字段（全部可选，不破坏既有调用方） ----
  /** [vision]（新式视野，与 [sight] 并存，t3 U3 语义未完全确认） */
  vision?: number
  /** [warlike] 好战度 */
  warlike?: number
  /** [think term] 决策周期 ms */
  thinkTermMs?: number
  /** [destination change term] 目的地重选周期 ms */
  destinationChangeTermMs?: number
  /** [cooltime] 每段攻击冷却 ms（块内逐行） */
  cooltimeMs?: number[]
  /** [keep distance with target] 保持距离 px */
  keepDistanceWithTarget?: number
  /** [intelligence] 三个参数（攻击概率/移动概率/计算周期 ms） */
  intelligence?: number[]
  /** [attack speed] 首值（1000=100%，t3 §3.1） */
  attackSpeed?: number
  /** [cast speed] 首值 */
  castSpeed?: number
  /** [attack info] 块内的 .atk 路径列表 */
  attackInfoPaths?: string[]
  /** [attack motion] 块内的 .ani 路径列表 */
  attackMotionPaths?: string[]
  /** t101（t94/R1）：[attack action] 块的 .act 原始路径列表（相对 .mob；与 [attack info]/[cooltime] 按索引对齐；供 t102 冷却索引） */
  attackActionPaths?: string[]
  /** t101：与 attackActionPaths 同序的 [MOTION][BASE ANI] 解析后完整 .ani 路径（解析失败为 ''） */
  attackActionAnis?: string[]
  /**
   * t102（t95 §5 A2 / t101）：与 attackActionPaths 同序的 `.act [BEHAVIOR][SET ACTION] [ATTACK] n` 的 n
   * （对应 `[attack info]`/`[cooltime]` 索引；语义 t95 §6#4 标 [待证]）；该 .act 无该行为时为 undefined。
   */
  attackActionAttackIndex?: Array<number | undefined>
  // ---- t147：`.act [MOTION][SOUND]` 各动作首条标签（起手播；offset 语义未证不消费；[推断/中]）----
  /** 与 attackActionPaths 同序：每个 [attack action] 的 .act 的 [SOUND] 首条标签（无则 ''；与 attackSound 相同去重）。 */
  attackActionSounds?: string[]
  /** waiting / move / damage1 / down / overturn 动作 .act 的 [SOUND] 首条标签（没有该动作或无 SOUND 为 undefined）。 */
  actStaySound?: string
  actMoveSound?: string
  actDamageSound?: string
  actDownSound?: string
  actOverturnSound?: string
  /** [ai pattern] 难度 → [Event, DestinationSelect, Action, MoveMethod] 的 .ai 路径 */
  aiPattern?: Record<string, string[]>
  /** [ability category] [HP MAX] 倍率（若存在） */
  hpMaxMultiplier?: number
  levelMin?: number
  levelMax?: number
  // ---- t137：`.mob` 五类音效（标签原样字符串：EFFECT/RANDOM 名；触发语义 [推断/中]，时机 [待证]）----
  /** [damage sound]：怪物受击时（玩家命中后由引擎播放；provisional） */
  damageSound?: string
  /** [die sound]：怪物死亡时（provisional） */
  dieSound?: string
  /** [appear sound]：怪物出生/出现时（provisional） */
  appearSound?: string
  /** [ambient sound]：环境音（本批仅解析，未播；见报告遗留） */
  ambientSound?: string
  /** [attack sound]：怪物发起攻击时（provisional） */
  attackSound?: string
  /** 完整 ParsedMob（data-pvf 解析结果，含诊断与 unknownFields；供 t20/拆解用） */
  parsed?: ParsedMob
  /** t48：[width] 第 2 值 depth（纵深；hurtbox halfH 候选，语义未实证 provisional） */
  depth?: number
  /**
   * t65/B-19：`.mob` 缺省/下限 clamp 的告警（缺字段用缺省/越界夹到下限；带字段名；经回退表 resolveCoef 登记）。
   * t101（t94/R1）：追加动画告警（`[mob.anis]` 前缀：`* action` 的 .act 读取/[BASE ANI] 失败、或全无可用动画 → 占位方块兜底）。
   * 仅在有告警时出现（正常 `.mob` 无此字段）；t66 用 warnOnce 去重输出（`dungeonEngine` 逐怪：消息含 .mob 路径 → 每怪独立 key）。
   */
  warnings?: string[]
}

export interface PvfSkillCombatSpec {
  job: number
  skillId: number
  staticData: number[]
  levelInfoCols: number
  levelInfoRows: number[][]
  shakeIntensity: number
  shakeMs: number
  // ---- 线 B（data-pvf）新增（可选；旧调用方不受影响） ----
  name?: string
  name2?: string
  type?: string
  skillClass?: number
  maxLevel?: number
  requiredLevel?: number
  /** [consume mp]（1 级 / 满级 2 值或每级数组；优先 [dungeon] 段） */
  consumeMp?: number[]
  /** [cool time] ms（同上） */
  coolTimeMs?: number[]
  castingTimeMs?: number[]
  startCoolTimeMs?: number[]
  command?: string
  weaponEffectType?: string
  /** [skill command advantage]（0.1% 单位原值：cooldownRaw / mpRaw） */
  skillCommandAdvantage?: { cooldownRaw: number; mpRaw: number }
  /** 原样 [dungeon]/[pvp]/[death tower]/[warroom] 模式覆盖数据 */
  modes?: ParsedSkl['modes']
  /** data-pvf 解析诊断（未知字段/非法数值） */
  diagnostics?: PvfDiagnostic[]
}

/** `.atk [damage reaction]`：四种实测取值（t2 §2.2：none=0/damage=1/down=2/damage except human=3）。 */
export type PvfDamageReaction = 'none' | 'damage' | 'down' | 'damage except human'

export interface PvfAtkDef {
  path: string
  /** 既有兼容粗分类；精确语义见 attackKind（'ignore defense' 等）。 */
  attackType: 'physic' | 'magic'
  /** data-pvf 原始取值（小写，如 physic/magic/ignore defense/physical/magical/weapon）。 */
  attackTypeRaw?: string
  /** 精确语义：physic | magic | ignore defense | unknown（physical/magical/weapon 等变体归 unknown）。 */
  attackKind?: 'physic' | 'magic' | 'ignore defense' | 'unknown'
  ignoreDefense?: boolean
  element: 'none' | 'fire' | 'water' | 'light' | 'dark'
  damageReaction: PvfDamageReaction
  /** 对应 CAttackInfo+236 的枚举值（0..3，t2 §2.2）。 */
  damageReactionCode?: 0 | 1 | 2 | 3
  pushAside: number
  liftUp: number
  hitWav: string
  /**
   * 字面解析 [hit stop]（兼容 [hit delay]/[hitstop]）。A12 全量 .atk 无此标签 → undefined（并记录诊断），
   * 不写死 60、不宣称 60 为实证；t12 需用显式暂定默认（60，provisional，待 t4 校准）。
   */
  hitStop?: number
  /** [knuck back]（原文拼写）→ CAttackInfo+280 float；缺失 undefined + 诊断。 */
  knuckBack?: number
  /** [bounce] → +312 float；缺失 undefined + 诊断。 */
  bounce?: number
  /** [force hit stun time] → +432 float（A12 唯一实测：cutandgrabbackhit.atk=1000ms）；缺失 undefined + 诊断。 */
  forceHitStunTime?: number
  weaponDamageApply?: boolean
  attackEnemy?: boolean
  attackFriend?: boolean
  attackMyself?: boolean
  attackDirection?: string
  hitDirection?: string
  damageBonus?: number
  damage?: number
  absoluteDamage?: number
  criticalHit?: number
  stuck?: number
  hitInfo?: { kind?: string; blood?: boolean; values: number[] }
  /** [pvp] 块单独解析（不覆盖主值）；字段同 ParsedAtkFields。 */
  pvp?: ParsedAtk['pvp']
  /** data-pvf 解析诊断（hitStop/knuckBack/bounce/forceHitStunTime 缺失、未知取值等）。 */
  diagnostics?: PvfDiagnostic[]
}

export interface IconRef {
  img: string
  frame: number
  name: string
}

const JOB_CONFIG: Record<
  number,
  {
    baseName: string
    aniDir: string
    equipDir: string
    isAt: boolean
    defaultWeapon: string
  }
> = {
  0: {
    baseName: '鬼剑士',
    aniDir: 'character/swordman/animation',
    equipDir: 'equipment/character/swordman',
    isAt: false,
    defaultWeapon: 'equipment/character/swordman/weapon/club/club_default.equ',
  },
  1: {
    baseName: '格斗家',
    aniDir: 'character/fighter/animation',
    equipDir: 'equipment/character/fighter',
    isAt: false,
    defaultWeapon: 'equipment/character/fighter/weapon/knuckle/glove_default.equ',
  },
  2: {
    baseName: '神枪手',
    aniDir: 'character/gunner/animation',
    equipDir: 'equipment/character/gunner',
    isAt: false,
    defaultWeapon: 'equipment/character/gunner/weapon/revolver/rev_default.equ',
  },
  3: {
    baseName: '魔法师',
    aniDir: 'character/mage/animation',
    equipDir: 'equipment/character/mage',
    isAt: false,
    defaultWeapon: 'equipment/character/mage/weapon/staff/staff_default.equ',
  },
  4: {
    baseName: '圣职者',
    aniDir: 'character/priest/animation',
    equipDir: 'equipment/character/priest',
    isAt: false,
    defaultWeapon: 'equipment/character/priest/weapon/cross/cross_default.equ',
  },
  5: {
    baseName: '神枪手(女)',
    aniDir: 'character/gunner/atanimation',
    equipDir: 'equipment/character/gunner',
    isAt: true,
    defaultWeapon: 'equipment/character/gunner/weapon/revolver/rev_default.equ',
  },
  6: {
    baseName: '暗夜使者',
    aniDir: 'character/thief/animation',
    equipDir: 'equipment/character/thief',
    isAt: false,
    defaultWeapon: 'equipment/character/thief/weapon/dagger/dagger_default.equ',
  },
  7: {
    baseName: '格斗家(男)',
    aniDir: 'character/fighter/atanimation',
    equipDir: 'equipment/character/fighter',
    isAt: true,
    defaultWeapon: 'equipment/character/fighter/weapon/knuckle/glove_default.equ',
  },
}

const GROWTYPE_EQU_BY_JOB: Record<number, Record<number, string>> = {
  0: {
    1: 'equipment/character/swordman/growtype/weaponmaster.equ',
    3: 'equipment/character/swordman/growtype/berserker.equ',
    4: 'equipment/character/swordman/growtype/asura.equ',
  },
  1: {
    2: 'equipment/character/fighter/growtype/striker.equ',
    3: 'equipment/character/fighter/growtype/streetfighter.equ',
    4: 'equipment/character/fighter/growtype/grabbler.equ',
  },
  2: {
    1: 'equipment/character/gunner/growtype/ranger.equ',
    2: 'equipment/character/gunner/growtype/launcher.equ',
    4: 'equipment/character/gunner/growtype/spitfire.equ',
  },
  3: {
    2: 'equipment/character/mage/growtype/summoner.equ',
    3: 'equipment/character/mage/growtype/battlemage.equ',
    4: 'equipment/character/mage/growtype/witch.equ',
  },
  4: {
    2: 'equipment/character/priest/growtype/infighter.equ',
  },
  5: {
    1: 'equipment/character/gunner/growtype/ranger.equ',
    2: 'equipment/character/gunner/growtype/launcher.equ',
    4: 'equipment/character/gunner/growtype/spitfire.equ',
  },
  6: {
    1: 'equipment/character/thief/growtype/rogue.equ',
  },
  7: {
    2: 'equipment/character/fighter/growtype/striker.equ',
    3: 'equipment/character/fighter/growtype/streetfighter.equ',
    4: 'equipment/character/fighter/growtype/grabbler.equ',
  },
}

const AVATAR_DEFAULT_PARTS = ['hair', 'cap', 'face', 'neck', 'coat', 'pants', 'belt', 'shoes', 'skin'] as const

// Exact set of NPC IDs referenced by [npc index] / [complete npc index] across Script.pvf quest/quest.lst
const PVF_QUEST_NPC_IDS = new Set<number>([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 17, 18, 19, 20, 21, 23, 24, 25,
  26, 27, 28, 29, 30, 36, 38, 39, 40, 41, 42, 45, 56, 57, 58, 59, 60, 62, 64, 65, 66, 1000,
])

function stripComments(line: string): string {
  const idx = line.indexOf('//')
  return (idx >= 0 ? line.slice(0, idx) : line).trim()
}

function unquote(s: string): string {
  return s.trim().replace(/^`|`$/g, '').replace(/^"|"$/g, '').trim()
}

/** Format C printf image template inside .ani (e.g. `gn_body%04d.img` or `gn_coat%02d%02da.img`). */
export function formatAniImageTemplate(template: string, varA: number, varB: number): string {
  if (!template.includes('%')) return normalizeImgPath(template)
  const varCode = varA * 100 + varB
  let specCount = 0
  const formatted = template.replace(/%0?(\d*)d/g, (_m, widthStr) => {
    specCount++
    const w = parseInt(widthStr || '0', 10)
    if (w >= 4) return String(varCode).padStart(w, '0')
    const val = specCount === 1 ? varA : varB
    return w > 0 ? String(val).padStart(w, '0') : String(val)
  })
  return normalizeImgPath(formatted)
}

/** Advance or sample an AniDef at elapsedMs, returning active frame index + AniFrameDef. */
export function sampleAniFrame(ani: AniDef, elapsedMs: number): { frameIdx: number; frame: AniFrameDef } | null {
  if (!ani.frames.length) return null
  if (ani.frames.length === 1) return { frameIdx: 0, frame: ani.frames[0] }
  let t = elapsedMs
  if (ani.loop || ani.totalMs > 0) {
    t = ((elapsedMs % ani.totalMs) + ani.totalMs) % ani.totalMs
  } else if (elapsedMs >= ani.totalMs) {
    const last = ani.frames.length - 1
    return { frameIdx: last, frame: ani.frames[last] }
  }
  let acc = 0
  for (let i = 0; i < ani.frames.length; i++) {
    acc += ani.frames[i].delayMs
    if (t < acc) return { frameIdx: i, frame: ani.frames[i] }
  }
  const last = ani.frames.length - 1
  return { frameIdx: last, frame: ani.frames[last] }
}

export class PvfCatalog {
  public towns = new Map<number, TownDef>()
  public regions: RegionDef[] = []
  public jobs = new Map<number, JobClassMeta>()

  private npcPaths = new Map<number, string>()
  private npcDefs = new Map<number, NpcDef>()
  private passivePaths = new Map<number, string>()
  private equipPaths: Map<number, string> | null = null
  private stackPaths: Map<number, string> | null = null
  private questPaths: Map<number, string> | null = null
  private shopPaths: Map<number, string> | null = null
  private worldmapPaths: Map<number, string> | null = null
  private dungeonPaths: Map<number, string> | null = null
  private rawMapPaths: Map<number, string> | null = null
  private monsterPaths: Map<number, string> | null = null
  private skillLists = new Map<number, Map<number, string>>()

  private rigCache = new Map<string, Promise<PaperdollRig>>()
  private itemIconCache = new Map<number, Promise<IconRef | null>>()
  private skillIconCache = new Map<string, Promise<IconRef | null>>()
  private mapCache = new Map<string, Promise<LoadedTownMap>>()
  private townMapSheetCache = new Map<string, Promise<TownMapSheetDef>>()
  private questCache = new Map<number, Promise<PvfQuestDef | null>>()
  private questReady = new Map<number, PvfQuestDef>()
  private shopCache = new Map<number, Promise<PvfShopDef | null>>()
  private recipeCache = new Map<number, Promise<PvfRecipeDef | null>>()
  private _stackableLoader: StackableLoader | null = null
  private stackableDiagCursor = 0
  private worldmapCache = new Map<number, Promise<PvfWorldMapDef | null>>()
  private patternTablePromise: Promise<Map<number, WorldMapPatternSlot[]>> | null = null
  private patternTableReady: Map<number, WorldMapPatternSlot[]> | null = null
  private pathGateCache = new Map<number, Promise<PvfPathGateDef | null>>()
  private pathGateReady = new Map<number, PvfPathGateDef>()
  private dungeonCache = new Map<number, Promise<PvfDungeonDef | null>>()
  private monsterCache = new Map<number, Promise<PvfMonsterDef | null>>()
  private skillCombatCache = new Map<string, Promise<PvfSkillCombatSpec | null>>()
  private skillCombatReady = new Map<string, PvfSkillCombatSpec>()
  private atkCache = new Map<string, Promise<PvfAtkDef | null>>()
  private atkReady = new Map<string, PvfAtkDef>()

  /** 线 B（data-pvf）解析诊断（warn 级；可观测、不阻断加载；供 t15/t19/t31 采证）。 */
  public dataDiagnostics: PvfDiagnostic[] = []

  private recordDiagnostics(prefix: string, diags: PvfDiagnostic[]): void {
    for (const d of diags) {
      if (d.level !== 'warn') continue
      if (this.dataDiagnostics.length >= 1000) break
      this.dataDiagnostics.push({ ...d, message: `${prefix}: ${d.message}` })
    }
  }

  /** t110：`.str` 缺失键 warnOnce 去重（`<table>::<key>`）。 */
  private strMissWarned = new Set<string>()

  /**
   * t110（t96 §5.1 / t109）：按 string.lst 表号 + key 读取 `.str` 原文（如表 4 `etc/etc.chn.str` 的
   * `game_server_msg_133` / `tutorial_text_6`）。查不到返回 null 并 warnOnce（每键一次 console.warn）。
   */
  async getPvfString(table: number, key: string): Promise<string | null> {
    const m = await this.res.readPvfStrings(table, [key])
    const v = m.get(key) ?? null
    if (v === null) {
      const ck = `${table}::${key}`
      if (!this.strMissWarned.has(ck)) {
        this.strMissWarned.add(ck)
        console.warn(`[t110] PVF .str 未找到字符串：table=${table} key=${key}（返回 null）`)
      }
    }
    return v
  }

  /** t110：批量按 key 查同一张 `.str` 表（缺失键为 null；不做 warnOnce）。 */
  async getPvfStrings(table: number, keys: string[]): Promise<Map<string, string | null>> {
    return this.res.readPvfStrings(table, keys)
  }

  constructor(public res: ResourceManager) {}

  async init(): Promise<void> {
    const [townLst, regionLst, npcLst, poLst, charLst, jobExpTxt] = await Promise.all([
      this.res.readLst('town/town.lst'),
      this.res.readLst('region/region.lst'),
      this.res.readLst('npc/npc.lst'),
      this.res.readLst('passiveobject/passiveobject.lst'),
      this.res.readLst('character/character.lst'),
      this.res.readPvfText('etc/jobexplanation.etc', true),
    ])

    this.npcPaths = npcLst
    this.passivePaths = poLst

    // 1. Parse all towns
    const townPaths = Array.from(townLst.values())
    const townTexts = await this.res.readPvfTexts(townPaths, true)
    for (const [vid, tpath] of townLst.entries()) {
      if (vid <= 0 || vid > 255) continue
      const txt = townTexts.get(tpath)
      if (!txt) continue
      this.towns.set(vid, this.parseTown(vid, tpath, txt))
    }

    // 2. Parse regions
    const rgnPaths = Array.from(regionLst.values())
    const rgnTexts = await this.res.readPvfTexts(rgnPaths, true)
    for (const [rid, rpath] of regionLst.entries()) {
      const txt = rgnTexts.get(rpath)
      if (!txt) continue
      this.regions.push(this.parseRegion(rid, txt))
    }

    // 3. Parse job explanations & .chr files
    const explanations = new Map<number, string>()
    if (jobExpTxt) {
      const blocks = jobExpTxt.split(/\[job info\]/i).slice(1)
      for (const blk of blocks) {
        const endIdx = blk.toLowerCase().indexOf('[/job info]')
        const body = endIdx >= 0 ? blk.slice(0, endIdx) : blk
        const lines = body.split(/\r?\n/).map(stripComments).filter(Boolean)
        if (lines.length >= 2) {
          const jid = parseInt(lines[0], 10)
          if (!Number.isNaN(jid)) {
            explanations.set(jid, lines.slice(1).join('\n').trim())
          }
        }
      }
    }

    const chrPaths = Array.from(charLst.values())
    const chrTexts = await this.res.readPvfTexts(chrPaths, true)
    for (const [jid, cpath] of charLst.entries()) {
      const cfg = JOB_CONFIG[jid]
      if (!cfg) continue
      const txt = chrTexts.get(cpath) || ''
      const growNames: string[] = []
      const awakeNames: Record<number, string> = {}
      let bodyTpl = ''
      let tag = ''
      let curGrow = 0

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[job]')) {
          tag = unquote(s.slice(5)).replace(/^\[|\]$/g, '')
        } else if (low.startsWith('[growtype name]')) {
          const rest = s.slice(15).trim()
          for (const tok of rest.split(/\s+/)) {
            const clean = unquote(tok)
            if (clean) growNames.push(clean)
          }
        } else if (low.startsWith('[growtype ')) {
          const m = low.match(/\[growtype\s+(\d+)\]/)
          if (m) curGrow = parseInt(m[1], 10)
        } else if (low.startsWith('[awakening name]')) {
          const first = unquote(s.slice(16).trim().split(/\s+/)[0] || '')
          if (first && curGrow >= 1) awakeNames[curGrow - 1] = first
        } else if (low.startsWith('[body image path]')) {
          bodyTpl = unquote(s.slice(17))
        }
      }

      const chrParsed = parseChrScript(txt, cpath)
      this.recordDiagnostics(`chr:${cpath}`, chrParsed.diagnostics)
      // t103（t96 §2.1）：`.chr [getitem motion]` 缺失 → 拾取动作不可用（记录诊断；引擎 0:39 self 时 warnOnce 退化不播）。
      if (!chrParsed.getitemMotion) {
        this.recordDiagnostics(`chr:${cpath}`, [
          {
            code: 'chr.getitemMotionMissing',
            level: 'warn',
            message: `[${cpath}] 缺 [getitem motion] → 拾取动作 GetItem.ani 不可用（t103/t96 §2.1；0:39 不播放拾取动作）`,
            key: 'getitem motion',
          },
        ])
      }
      this.jobs.set(jid, {
        job: jid,
        chrPath: cpath,
        tag,
        baseName: cfg.baseName,
        growTypeNames: growNames,
        awakeningNames: awakeNames,
        bodyImageTemplate: bodyTpl,
        aniDir: cfg.aniDir,
        equipDir: cfg.equipDir,
        isAtSubdir: cfg.isAt,
        defaultWeaponPath: cfg.defaultWeapon,
        explanation: explanations.get(jid) || cfg.baseName,
        initialValues: chrParsed.initialValues,
        // t103（t96 §2.1）：[getitem motion] → GetItem.ani（A12 无 pickup 动作；通用拾取动作即此键；相对 .chr 目录解析）
        ...(chrParsed.getitemMotion ? { getitemMotion: chrParsed.getitemMotion } : {}),
        ...(chrParsed.getitemMotion ? { getitemAniPath: resolveRelativePvfPath(cpath, chrParsed.getitemMotion) } : {}),
        // t147：`.chr [weapon wav]` 块（按文件内顺序；含空块；30 非空、90 标签——真实统计见 weaponAudioTags.ts 头注释）
        ...(chrParsed.weaponWav && chrParsed.weaponWav.length > 0 ? { weaponWav: chrParsed.weaponWav } : {}),
        // t48：.chr [width] 两值（宽 深）；实测 gunner/atfighter 40 10 → 玩家 hurtbox 数据来源
        ...(typeof chrParsed.width === 'number' ? { width: chrParsed.width } : {}),
        ...(typeof chrParsed.depth === 'number' ? { depth: chrParsed.depth } : {}),
      })
    }
  }

  getSubclassDisplayName(job: number, growType: number, awakening: number): string {
    const meta = this.jobs.get(job)
    if (!meta) return JOB_CONFIG[job]?.baseName ?? '冒险家'
    if (awakening > 0 && meta.awakeningNames[growType]) {
      return meta.awakeningNames[growType]
    }
    if (growType > 0 && meta.growTypeNames[growType]) {
      return meta.growTypeNames[growType]
    }
    return meta.baseName
  }

  private parseTown(village: number, path: string, text: string): TownDef {
    let name = `城镇 ${village}`
    let enteringTitleAni: string | undefined
    let cutsceneImg: string | undefined
    let gateAreaId = 1
    let gateX = 474
    let gateY = 234
    const areas: TownAreaDef[] = []

    const lines = text.split(/\r?\n/).map(stripComments).filter(Boolean)
    let inArea = false
    let inMini = false
    let stage = 0
    let cur: TownAreaDef | null = null
    let miniNums: number[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const low = line.toLowerCase()
      if (low === '[area]') {
        inArea = true
        inMini = false
        stage = 0
        miniNums = []
        cur = { areaId: 0, mapPath: '', areaType: 'normal', gateSpawnX: 474, gateSpawnY: 234 }
        continue
      }
      if (low === '[/area]') {
        if (inArea && cur && cur.mapPath) {
          if (miniNums.length >= 4) {
            cur.minimapRect = [miniNums[0], miniNums[1], miniNums[2], miniNums[3]]
          }
          if (cur.areaType === 'gate') {
            gateAreaId = cur.areaId
            gateX = cur.gateSpawnX
            gateY = cur.gateSpawnY
          }
          const idx = areas.findIndex((a) => a.areaId === cur!.areaId)
          if (idx >= 0) areas[idx] = cur
          else areas.push(cur)
        }
        inArea = false
        cur = null
        continue
      }
      if (!inArea || !cur) {
        if (low.startsWith('[name]')) {
          const rest = unquote(line.slice(6))
          if (rest && !rest.startsWith('<')) name = rest
        } else if (low.startsWith('[entering title]')) {
          const rel = unquote(line.slice(16))
          if (rel) enteringTitleAni = resolveRelativePvfPath(path, rel)
        } else if (low.startsWith('[cutscene image]')) {
          const toks = line.slice(16).trim().split(/\s+/)
          if (toks[0]) cutsceneImg = normalizeImgPath(unquote(toks[0]))
        }
        continue
      }

      if (low.includes('[minimap rect]')) { inMini = true; continue }
      if (low.includes('[/minimap rect]')) { inMini = false; continue }
      if (inMini) {
        for (const t of line.split(/\s+/)) {
          const n = parseInt(t, 10)
          if (!Number.isNaN(n)) miniNums.push(n)
        }
        continue
      }

      if (stage === 0) {
        const aid = parseInt(line, 10)
        if (!Number.isNaN(aid)) { cur.areaId = aid; stage = 1 }
      } else if (stage === 1) {
        const mp = unquote(line).replace(/\\/g, '/')
        if (mp) {
          cur.mapPath = normalizePvfPath(mp.toLowerCase().startsWith('map/') ? mp : 'map/' + mp)
          stage = 2
        }
      } else if (stage === 2) {
        cur.areaType = unquote(line).replace(/^\[|\]$/g, '').toLowerCase()
        stage = 3
      } else if (stage === 3 && cur.areaType === 'gate') {
        const nums = line.split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
        if (nums.length >= 2) {
          cur.gateSpawnX = nums[0]
          cur.gateSpawnY = nums[1]
        }
      } else if (stage === 3 && cur.areaType === 'dungeon gate') {
        const wid = parseInt(line.trim(), 10)
        if (!Number.isNaN(wid) && wid > 0 && cur.worldmapId === undefined) {
          cur.worldmapId = wid
        }
      }
    }

    areas.sort((a, b) => a.areaId - b.areaId)
    if (village === 7 && (name.startsWith('<') || name === '城镇 7')) name = '势力战城镇'
    return { village, name, path, enteringTitleAni, cutsceneImg, gateAreaId, gateX, gateY, areas }
  }

  private parseRegion(id: number, text: string): RegionDef {
    let name = `大陆 ${id}`
    let englishName = ''
    const towns: number[] = []
    let inTowns = false
    for (const raw of text.split(/\r?\n/)) {
      const s = stripComments(raw)
      if (!s) continue
      const low = s.toLowerCase()
      if (low.startsWith('[towns]')) { inTowns = true; continue }
      if (low.startsWith('[/towns]')) { inTowns = false; continue }
      if (inTowns) {
        const v = parseInt(s, 10)
        if (!Number.isNaN(v)) towns.push(v)
      } else if (low.startsWith('[name]')) {
        const n = unquote(s.slice(6))
        if (n) name = n
      } else if (low.startsWith('[english name]')) {
        englishName = unquote(s.slice(14))
      }
    }
    return { id, name, englishName, towns }
  }

  // ---- NPC Loader ----
  async getNpc(npcId: number): Promise<NpcDef | null> {
    const hit = this.npcDefs.get(npcId)
    if (hit) return hit
    const np = this.npcPaths.get(npcId)
    if (!np) return null
    const txt = await this.res.readPvfText(np, true)
    if (!txt) return null
    const def = this.parseNpc(npcId, np, txt)
    this.npcDefs.set(npcId, def)
    return def
  }

  private parseNpc(id: number, path: string, text: string): NpcDef {
    let name = `NPC #${id}`
    let fieldName = ''
    let fieldAniPath = ''
    let storageDiamondAniPath: string | undefined
    let smallFace: { img: string; frame: number } | undefined
    let bigFace: { img: string; frame: number } | undefined
    let popupFace: { img: string; frame: number } | undefined
    let fieldWav: string | undefined
    let talkWav: string | undefined
    let farewellWav: string | undefined
    let questSpeech = ''
    const roles: Array<{ role: string; arg: number }> = []
    const skillJobTags: string[] = []
    let hasFavor = false
    const dialogs: NpcDialogEntry[] = []

    const parseFace = (rest: string): { img: string; frame: number } | undefined => {
      const m = rest.match(/`([^`]+)`\s*(\d+)?/)
      if (!m) return undefined
      return { img: normalizeImgPath(m[1]), frame: m[2] ? parseInt(m[2], 10) : 0 }
    }

    const lines = text.split(/\r?\n/)
    let i = 0
    while (i < lines.length) {
      const s = stripComments(lines[i])
      i++
      if (!s) continue
      const low = s.toLowerCase()

      if (low.startsWith('[name]')) {
        const v = unquote(s.slice(6))
        if (v) name = v
      } else if (low.startsWith('[field name]')) {
        const v = unquote(s.slice(12))
        if (v.toLowerCase().endsWith('.ani')) {
          storageDiamondAniPath = resolveRelativePvfPath(path, v)
          fieldName = '坚固的金刚石金库'
          name = '金库'
        } else if (v) {
          fieldName = v
        }
      } else if (low.startsWith('[field animation]')) {
        const v = unquote(s.slice(17))
        if (v) fieldAniPath = resolveRelativePvfPath(path, v)
      } else if (low.startsWith('[small face]')) {
        smallFace = parseFace(s.slice(12))
      } else if (low.startsWith('[big face]')) {
        bigFace = parseFace(s.slice(10))
      } else if (low.startsWith('[popup face]')) {
        popupFace = parseFace(s.slice(12))
      } else if (low.startsWith('[field wav]')) {
        fieldWav = unquote(s.slice(11))
      } else if (low.startsWith('[popup wav]')) {
        const matches = Array.from(s.slice(11).matchAll(/`([^`]+)`/g)).map((m) => m[1])
        if (matches[0]) talkWav = matches[0]
        if (matches[1]) farewellWav = matches[1]
      } else if (low === '[favorable relationship]') {
        hasFavor = true
      } else if (low === '[skill]') {
        while (i < lines.length) {
          const sl = stripComments(lines[i++])
          if (!sl) continue
          if (sl.toLowerCase() === '[/skill]') break
          const sm = sl.match(/`?\[([^\]]+)\]`?/)
          if (sm) {
            const jTag = sm[1].toLowerCase().trim()
            if (!skillJobTags.includes(jTag)) skillJobTags.push(jTag)
          }
        }
      } else if (low === '[role]') {
        while (i < lines.length) {
          const rl = stripComments(lines[i++])
          if (!rl) continue
          if (rl.toLowerCase() === '[/role]') break
          const m = rl.match(/`?\[([^\]]+)\]`?\s*(-?\d+)?/)
          if (m) roles.push({ role: m[1].toLowerCase().trim(), arg: m[2] ? parseInt(m[2], 10) : 0 })
        }
      } else if (low.startsWith('[quest speech]')) {
        const inline = s.slice(14).trim()
        if (inline) questSpeech = unquote(inline)
        else if (i < lines.length) questSpeech = stripComments(lines[i++])
      } else if (low === '[dialog]') {
        const dlgLines: string[] = []
        while (i < lines.length) {
          const dl = stripComments(lines[i++])
          if (dl.toLowerCase() === '[/dialog]') break
          if (dl) dlgLines.push(dl)
        }
        if (dlgLines.length >= 6) {
          const idx = parseInt(dlgLines[0], 10) || (dialogs.length + 1)
          const lvParts = dlgLines[1].split(/\s+/).map(Number)
          const rawSpeech = dlgLines[5].replace(/<npc::\d+>/gi, '')
          if (rawSpeech && !rawSpeech.startsWith('<')) {
            dialogs.push({
              index: idx,
              minLv: lvParts[0] || 1,
              maxLv: lvParts[1] || 99,
              text: rawSpeech,
            })
          }
        }
      }
    }

    if (id === 32 && (!fieldName || fieldName.startsWith('['))) {
      name = '邮件箱'
      fieldName = '邮件箱'
    }
    if (id === 99 && (!fieldName || fieldName.startsWith('['))) {
      name = '公会金库'
      fieldName = '公会金库'
    }
    if (!fieldName) fieldName = name

    const roleNames = roles.map((r) => r.role)
    let directObjectRole: NpcDef['directObjectRole'] = null
    if (id === 22 || roleNames.includes('item storage')) directObjectRole = 'storage'
    else if (id === 99 || roleNames.includes('guild storage')) directObjectRole = 'guild_storage'
    else if (id === 32 || roleNames.includes('post box')) directObjectRole = 'postbox'
    else if (roleNames.some((rn) => rn.includes('vending') || rn.includes('cera shop inventory'))) directObjectRole = 'vending'
    else if (
      id === 15 ||
      roleNames.some((rn) => rn.includes('board') || rn.includes('statue') || rn.includes('just a cake'))
    ) {
      directObjectRole = 'board'
    }

    return {
      id,
      path,
      name,
      fieldName,
      fieldAniPath,
      storageDiamondAniPath,
      smallFace,
      bigFace,
      popupFace,
      fieldWav,
      talkWav,
      farewellWav,
      roles,
      skillJobTags,
      hasQuest: PVF_QUEST_NPC_IDS.has(id) && directObjectRole === null,
      hasFavor,
      directObjectRole,
      questSpeech,
      dialogs,
    }
  }

  // ---- Town / Room .map Loader ----
  loadTownMap(village: number, area: number): Promise<LoadedTownMap> {
    const normV = this.towns.has(village) ? village : 1
    const town = this.towns.get(normV)!
    const areaDef = town.areas.find((a) => a.areaId === area) ?? town.areas[0]
    const key = `${normV}:${areaDef.areaId}`
    const hit = this.mapCache.get(key)
    if (hit) return hit

    const p = this.buildTownMap(town, areaDef)
    this.mapCache.set(key, p)
    return p
  }

  private async buildTownMap(town: TownDef, areaDef: TownAreaDef): Promise<LoadedTownMap> {
    const mapPath = areaDef.mapPath
    const txt = (await this.res.readPvfText(mapPath, true)) || ''

    let mapName = town.name
    let farScroll = 50
    let midScroll = 90
    let nearScroll = 110
    const rawTilPaths: string[] = []
    const rawExtTilPaths: string[] = []
    const anims: MapAnimPlacement[] = []
    const rawPoRows: Array<{ id: number; x: number; y: number; z: number }> = []
    const rawNpcRows: Array<{ id: number; flipLeft: boolean; x: number; y: number; z: number }> = []
    const portals: MapPortal[] = []
    const walkRects: WalkRect[] = []
    const sounds: string[] = []
    const pathgatePos: Array<[number, number]> = []
    const pvfMonsters: MapMonsterPlacement[] = []
    let mapMonsterLine = 0
    const rawSpecialPoRows: Array<{ id: number; x: number; y: number; z: number }> = []
    const specialPoRawLines: string[] = []

    let sec = ''
    for (const rawLine of txt.split(/\r?\n/)) {
      const s = stripComments(rawLine)
      if (!s) continue
      const low = s.toLowerCase()

      if (low.startsWith('[') && low.includes(']')) {
        const endB = low.indexOf(']')
        const tag = low.slice(0, endB + 1)
        const rest = s.slice(endB + 1).trim()
        if (tag.startsWith('[/')) {
          sec = ''
          continue
        }
        if (tag === '[far sight scroll]') { farScroll = parseInt(rest, 10) || 50; continue }
        if (tag === '[middle sight scroll]') { midScroll = parseInt(rest, 10) || 90; continue }
        if (tag === '[near sight scroll]') { nearScroll = parseInt(rest, 10) || 110; continue }
        if (tag === '[map name]') {
          const mn = unquote(rest)
          if (mn && !mn.startsWith('<') && mn !== 'PVP无名') mapName = mn
          continue
        }
        if (
          tag === '[tile]' ||
          tag === '[extended tile]' ||
          tag === '[background animation]' ||
          tag === '[animation]' ||
          tag === '[passive object]' ||
          tag === '[special passive object]' ||
          tag === '[pathgate pos]' ||
          tag === '[monster]' ||
          tag === '[npc]' ||
          tag === '[town movable area]' ||
          tag === '[guild agit entrance info]' ||
          tag === '[virtual movable area]' ||
          tag === '[sound]'
        ) {
          sec = tag
          continue
        }
        sec = ''
        continue
      }

      if (sec === '[tile]') {
        const rel = unquote(s)
        if (rel) rawTilPaths.push(this.resolveMapSubPath(mapPath, rel))
      } else if (sec === '[extended tile]') {
        const rel = unquote(s)
        if (rel) rawExtTilPaths.push(this.resolveMapSubPath(mapPath, rel))
      } else if (sec === '[background animation]') {
        const m = s.match(/`([^`]+)`\s*`?\[([^\]]+)\]`?/)
        if (m) {
          const layer = this.normLayer(m[2])
          anims.push({
            aniPath: this.resolveMapSubPath(mapPath, m[1]),
            layer,
            x: 0,
            y: 0,
            z: 0,
            isBackground: true,
          })
        }
      } else if (sec === '[animation]') {
        const m = s.match(/`([^`]+)`\s*`?\[([^\]]+)\]`?\s*(-?\d+)\s+(-?\d+)(?:\s+(-?\d+))?/)
        if (m) {
          anims.push({
            aniPath: this.resolveMapSubPath(mapPath, m[1]),
            layer: this.normLayer(m[2]),
            x: parseInt(m[3], 10),
            y: parseInt(m[4], 10),
            z: m[5] ? parseInt(m[5], 10) : 0,
          })
        }
      } else if (sec === '[passive object]') {
        const nums = s.split(/\s+/).map((v) => parseInt(v, 10))
        if (nums.length >= 3 && !Number.isNaN(nums[0])) {
          rawPoRows.push({ id: nums[0], x: nums[1], y: nums[2], z: nums[3] || 0 })
        }
      } else if (sec === '[special passive object]') {
        specialPoRawLines.push(s)
        if (!s.startsWith('`') && !s.startsWith('[')) {
          const nums = s.split(/\s+/).map((v) => parseInt(v, 10))
          if (nums.length >= 3 && !Number.isNaN(nums[0]) && nums[0] > 10) {
            rawSpecialPoRows.push({ id: nums[0], x: nums[1], y: nums[2], z: nums[3] || 0 })
          }
        }
      } else if (sec === '[pathgate pos]') {
        const nums = s.split(/\s+/).map((v) => parseInt(v, 10)).filter((v) => !Number.isNaN(v))
        if (nums.length >= 2 && pathgatePos.length < 4) {
          pathgatePos.push([nums[0], nums[1]])
        }
      } else if (sec === '[monster]') {
        // t48：与 Java DungeonCatalog.java:323-356 对齐——每行都占 spawnIndex（含无效行）；
        // mobId 0..65535 才是有效行（Java mob>=0；A12 实测无 mobId<=0 行，全量扫描 16228 行有效）。
        // 标记（[fixed]/[ratio]/...）仅解析、语义未实证（t3 U7），由消费方按 provisional 处理。
        const idx = mapMonsterLine++
        const row = parseMapMonsterDataLine(s, idx)
        if (row) {
          pvfMonsters.push({
            mobId: row.mobId,
            champType: row.levelParam,
            x: row.x,
            y: row.y,
            z: row.z,
            isBoss: row.isBoss,
            spawnIndex: row.spawnIndex,
            relativeLevel: row.relativeLevel,
            levelParam: row.levelParam,
            role: row.role,
            tags: row.tags,
            isFixed: row.isFixed,
            isRatio: row.isRatio,
            isNormal: row.isNormal,
            isChampion: row.isChampion,
            isSuperChampion: row.isSuperChampion,
          })
        }
      } else if (sec === '[npc]') {
        const m = s.match(/^(\d+)\s+`?\[([^\]]+)\]`?\s+(-?\d+)\s+(-?\d+)(?:\s+(-?\d+))?/)
        if (m) {
          rawNpcRows.push({
            id: parseInt(m[1], 10),
            flipLeft: m[2].toLowerCase() === 'left',
            x: parseInt(m[3], 10),
            y: parseInt(m[4], 10),
            z: m[5] ? parseInt(m[5], 10) : 0,
          })
        }
      } else if (sec === '[town movable area]') {
        // t99（PVF 依据 t96 §4.1/§4.5#3）：全 PVF 无 `[portal]`；城镇门只来自 `.map [town movable area]` 6 数 x y w h targetVillage targetArea
        // （57 图 149 行 = 正式 147 + sample/mapsample 2）。`[guild agit entrance info]`（11 行：8 行与本图门重复、3 行 guild-only
        // `30 229 30 40 8 0` 在 map/guildagit/guildagit_b|s|h0.map）是公会内部返回点，**不再合并进 portals**（不再多收 3 行）。
        // 仍按 (x,y,tv,ta) 去重，防止同图数据行重复。公会回主厅/大厅出口由 main.ts triggerAreaPortal 的 -2,-2 特判与城镇 8→2 回指门覆盖。
        const nums = s.split(/\s+/).map((v) => parseInt(v, 10)).filter((v) => !Number.isNaN(v))
        if (nums.length >= 6) {
          const dup = portals.some(
            (p) => p.x === nums[0] && p.y === nums[1] && p.targetVillage === nums[4] && p.targetArea === nums[5],
          )
          if (!dup) {
            portals.push({
              x: nums[0],
              y: nums[1],
              w: nums[2],
              h: nums[3],
              targetVillage: nums[4],
              targetArea: nums[5],
            })
          }
        }
      } else if (sec === '[guild agit entrance info]') {
        // t99：忽略（公会内部返回点，不是城镇门；不进 portals / 不参与触发与落点）。
      } else if (sec === '[virtual movable area]') {
        const nums = s.split(/\s+/).map((v) => parseInt(v, 10)).filter((v) => !Number.isNaN(v))
        if (nums.length >= 4) {
          walkRects.push({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] })
        }
      } else if (sec === '[sound]') {
        const tag = unquote(s)
        if (tag) sounds.push(tag)
      }
    }

    // Batch-read all .til scripts & passiveobject .obj scripts
    const uniqueTils = Array.from(new Set([...rawTilPaths, ...rawExtTilPaths]))
    const allPoIds = Array.from(new Set([...rawPoRows.map((r) => r.id), ...rawSpecialPoRows.map((r) => r.id)]))
    const poPathsToLoad = Array.from(new Set(allPoIds.map((id) => this.passivePaths.get(id)).filter(Boolean) as string[]))
    const [tilTexts, poTexts, npcDefsList] = await Promise.all([
      this.res.readPvfTexts(uniqueTils, false),
      this.res.readPvfTexts(poPathsToLoad, false),
      Promise.all(rawNpcRows.map((r) => this.getNpc(r.id))),
    ])

    // Parse all [IMAGE] layers in each .til + count [pass type] rows of basic [tile] & [extended tile]
    // (Standard: basic=30*12=360px, ext=10*12=120px; StormPass: basic=20*12=240px; Ghent warfare: ext=30*12=360px; Lufthafen platform: basic=40*12=480px!)
    const countTilPassRows = (tilPath: string, fallback: number): number => {
      const t = tilTexts.get(tilPath) || ''
      let rows = 0
      for (const rawL of t.split(/\r?\n/)) {
        const cleanL = stripComments(rawL)
        if (cleanL && cleanL[0] >= '0' && cleanL[0] <= '9') rows++
      }
      return rows >= 5 && rows <= 80 ? rows : fallback
    }
    const basicPassRows = rawTilPaths.length > 0 ? countTilPassRows(rawTilPaths[0], 30) : 30
    const extPassRows = rawExtTilPaths.length > 0 ? countTilPassRows(rawExtTilPaths[0], 10) : 10

    const parseTilRef = (tilPath: string): MapTileRef => {
      const t = tilTexts.get(tilPath) || ''
      const layers: MapTileLayer[] = []
      const re = /\[image\]\s*`([^`]*)`\s*(\d+)?/gi
      let m: RegExpExecArray | null
      while ((m = re.exec(t)) !== null) {
        const rawImg = m[1].trim()
        if (!rawImg || rawImg.toLowerCase().includes('dummy')) continue
        layers.push({
          imgPath: normalizeImgPath(rawImg),
          frameIndex: m[2] ? parseInt(m[2], 10) : 0,
        })
      }
      return { layers }
    }

    const tiles = rawTilPaths.map(parseTilRef)
    const extTiles = rawExtTilPaths.map(parseTilRef)

    // Passive objects with [basic motion]:
    // - In dungeon rooms (town.village === 0), breakableobject/*.obj & [special passive object] become interactive destructibles!
    // - Non-breakable obstacle/decor POs remain standard map animations.
    const breakables: MapBreakableDef[] = []
    const parseBreakableRow = (po: { id: number; x: number; y: number; z: number; binding?: number }): boolean => {
      const pp = this.passivePaths.get(po.id)
      if (!pp || !pp.includes('breakableobject/')) return false
      const ptxt = poTexts.get(pp)
      if (!ptxt) return false
      const bm = ptxt.match(/\[basic motion\]\s*`([^`]*)`/i)
      if (!bm || !bm[1].trim()) return false
      const basicAni = resolveRelativePvfPath(pp, bm[1])
      const etcBlock = ptxt.match(/\[etc motion\]([\s\S]*?)\[\/etc motion\]/i)
      const etcAnis: string[] = []
      if (etcBlock) {
        for (const m of etcBlock[1].matchAll(/`([^`]+\.ani)`/gi)) {
          etcAnis.push(resolveRelativePvfPath(pp, m[1]))
        }
      }
      const wm = ptxt.match(/\[width\]\s*(\d+)\s+(\d+)/i)
      const widthX = wm ? Math.max(20, parseInt(wm[1], 10)) : 44
      const widthY = wm ? Math.max(14, parseInt(wm[2], 10)) : 20
      const canDestroy = !pp.includes('actiontree')
      let hitWav = ''
      let destroyWav = ''
      const strBlock = ptxt.match(/\[string data\]([\s\S]*?)\[\/string data\]/i)
      if (strBlock) {
        const wavs = Array.from(strBlock[1].matchAll(/`([A-Z0-9_]{3,})`/g)).map((m) => m[1])
        hitWav = wavs[0] || ''
        destroyWav = wavs[1] || wavs[0] || ''
      }
      breakables.push({
        poId: po.id,
        x: po.x,
        y: po.y,
        z: po.z,
        widthX,
        widthY,
        hp: canDestroy ? 1 : 999999,
        canDestroy,
        basicAni,
        hitAni: etcAnis[0] || basicAni,
        destroyAni: etcAnis[0] || '',
        hitWav,
        destroyWav,
        ...(po.binding !== undefined ? { specialBinding: po.binding } : {}),
      })
      return true
    }

    // ROOM-02：按服务端 `drops.js mapSpecialObjects` 的同一 token 规则，给 `[special passive object]` 中
    // 带 `[item]` 动作的条目编号（binding 从 0 递增，仅 item 条目自增），供 0:29 对象条目绑定预生成掉落。
    {
      const tokens = specialPoRawLines.join(' ').split(/\s+/).filter(Boolean)
      let pos = 0
      let binding = 0
      const parsedRows: Array<{ id: number; x: number; y: number; z: number; binding?: number }> = []
      while (pos + 5 <= tokens.length) {
        const id = parseInt(tokens[pos], 10)
        const x = parseInt(tokens[pos + 1], 10)
        const y = parseInt(tokens[pos + 2], 10)
        const z = parseInt(tokens[pos + 3], 10)
        const actions = parseInt(tokens[pos + 4], 10)
        if (![id, x, y, z, actions].every((n) => Number.isFinite(n)) || actions < 0) break
        pos += 5
        let hasItem = false
        for (let a = 0; a < actions && pos < tokens.length; a++) {
          const type = tokens[pos++]
          if (type === '`[hellparty]`' || type === '[hellparty]') {
            while (pos < tokens.length && tokens[pos] !== '`[/hellparty]`' && tokens[pos] !== '[/hellparty]') pos++
            if (pos < tokens.length) pos++
            continue
          }
          if (pos + 5 > tokens.length) {
            pos = tokens.length
            break
          }
          pos += 5
          if (type === '`[item]`' || type === '[item]') hasItem = true
        }
        if (id > 10) parsedRows.push(hasItem ? { id, x, y, z, binding: binding++ } : { id, x, y, z })
      }
      for (const spo of parsedRows) {
        parseBreakableRow(spo)
      }
      // 兼容极老/异常的 SPO 文本（token 流未解析出任何行时退回逐行解析，不带 binding）。
      if (parsedRows.length === 0) {
        for (const spo of rawSpecialPoRows) parseBreakableRow(spo)
      }
    }
    for (const po of rawPoRows) {
      if (town.village === 0 && parseBreakableRow(po)) continue
      const pp = this.passivePaths.get(po.id)
      if (!pp) continue
      const ptxt = poTexts.get(pp)
      if (!ptxt) continue
      const bm = ptxt.match(/\[basic motion\]\s*`([^`]+)`/i)
      if (bm) {
        const lm = ptxt.match(/\[layer\]\s*`?\[([^\]]+)\]`?/i)
        anims.push({
          aniPath: resolveRelativePvfPath(pp, bm[1]),
          layer: lm ? this.normLayer(lm[1]) : 'normal',
          x: po.x,
          y: po.y,
          z: po.z,
        })
      }
    }

    const npcs: MapNpcPlacement[] = []
    for (let i = 0; i < rawNpcRows.length; i++) {
      const row = rawNpcRows[i]
      const def = npcDefsList[i]
      if (def) {
        npcs.push({ npcId: row.id, flipLeft: row.flipLeft, x: row.x, y: row.y, z: row.z, def })
      }
    }

    // Batch-load all .ani files for this map + breakables + its NPCs + town title .ani!
    const aniPathsToLoad = new Set<string>()
    for (const a of anims) if (a.aniPath) aniPathsToLoad.add(a.aniPath)
    for (const b of breakables) {
      if (b.basicAni) aniPathsToLoad.add(b.basicAni)
      if (b.hitAni) aniPathsToLoad.add(b.hitAni)
      if (b.destroyAni) aniPathsToLoad.add(b.destroyAni)
    }
    for (const n of npcs) {
      if (n.def.fieldAniPath) aniPathsToLoad.add(n.def.fieldAniPath)
      if (n.def.storageDiamondAniPath) aniPathsToLoad.add(n.def.storageDiamondAniPath)
    }
    if (town.enteringTitleAni) aniPathsToLoad.add(town.enteringTitleAni)
    const loadedAnis = await this.res.readAnis(Array.from(aniPathsToLoad))

    // Trigger parallel pre-fetch of all .img sheets referenced by tiles & map/NPC .anis
    const imgsToLoad = new Set<string>()
    for (const tr of tiles) for (const ly of tr.layers) if (ly.imgPath) imgsToLoad.add(ly.imgPath)
    for (const tr of extTiles) for (const ly of tr.layers) if (ly.imgPath) imgsToLoad.add(ly.imgPath)
    for (const ad of loadedAnis.values()) {
      for (const im of ad.images) if (im && !im.includes('%')) imgsToLoad.add(normalizeImgPath(im))
    }
    await Promise.all(Array.from(imgsToLoad).map((im) => this.res.loadImg(im)))

    // Compute exact map dimensions in DNF world coordinates:
    // Non-gate maps strictly span [0 .. cols * 224] horizontally and [-120 .. basicEndY + extRows * extRowHeight] vertically!
    // Never inflate width/maxY past the tile grid via walkRects, otherwise the camera scrolls into black void past the tiles!
    const cols = Math.max(1, tiles.length)
    let width = cols * 224
    const extRows = extTiles.length > 0 ? Math.ceil(extTiles.length / cols) : 0
    const basicEndY = basicPassRows * 12
    const extRowHeight = extPassRows * 12
    const minY = -120
    let maxY = basicEndY + extRows * extRowHeight

    // Derive exact walkable floor rectangle from PVF .til [pass type] 0-rows when [virtual movable area] is absent (all dungeon rooms!)
    if (walkRects.length === 0 && rawTilPaths.length > 0) {
      let firstZero = -1
      let lastZero = -1
      let rIdx = 0
      const t0 = tilTexts.get(rawTilPaths[0]) || ''
      for (const rawL of t0.split(/\r?\n/)) {
        const cleanL = stripComments(rawL)
        if (cleanL && cleanL[0] >= '0' && cleanL[0] <= '9') {
          if (/\b0\b/.test(cleanL)) {
            if (firstZero < 0) firstZero = rIdx
            lastZero = rIdx
          }
          rIdx++
        }
      }
      let extraBottomY = 0
      if (rawExtTilPaths.length > 0) {
        for (let er = 0; er < extRows; er++) {
          const etPath = rawExtTilPaths[er * cols]
          const etTxt = etPath ? tilTexts.get(etPath) || '' : ''
          let erIdx = 0
          for (const rawL of etTxt.split(/\r?\n/)) {
            const cleanL = stripComments(rawL)
            if (cleanL && cleanL[0] >= '0' && cleanL[0] <= '9') {
              if (/\b0\b/.test(cleanL)) {
                extraBottomY = Math.max(extraBottomY, basicEndY + er * extRowHeight + (erIdx + 1) * 12)
              }
              erIdx++
            }
          }
        }
      }
      const wy0 = firstZero >= 0 ? firstZero * 12 : Math.round(basicEndY * 0.42)
      const wy1 = Math.max(extraBottomY, lastZero >= 0 ? (lastZero + 1) * 12 : basicEndY - 12)
      walkRects.push({
        x: 16,
        y: wy0,
        w: Math.max(120, width - 32),
        h: Math.max(60, wy1 - wy0),
      })
    }

    if (tiles.length === 0) {
      for (const wr of walkRects) {
        width = Math.max(width, wr.x + wr.w)
        maxY = Math.max(maxY, wr.y + wr.h)
      }
    }
    // Gate rooms (Seria's Room) use dummy tiles and GateBack.ani (954px wide, worldY -120..360)
    if (areaDef.areaType === 'gate') {
      width = 954
      maxY = 360
    }
    width = Math.max(640, width)
    const height = Math.max(480, maxY - minY)

    if (areaDef.areaType === 'gate') {
      mapName = `${town.name} · 赛丽亚房间`
    } else if (mapName === town.name || mapName === 'PVP无名') {
      const stem = mapPath.split('/').pop()?.replace(/\.map$/i, '').toLowerCase() ?? ''
      const suffix = this.friendlyAreaSuffix(stem, areaDef.areaType)
      mapName = suffix ? `${town.name} · ${suffix}` : town.name
    }

    return {
      village: town.village,
      area: areaDef.areaId,
      townName: town.name,
      mapName,
      mapPath,
      areaType: areaDef.areaType,
      cols,
      width,
      height,
      basicEndY,
      extRowHeight,
      minY,
      maxY,
      farScroll,
      midScroll,
      nearScroll,
      tiles,
      extTiles,
      anims,
      npcs,
      portals,
      walkRects,
      sounds,
      pathgatePos,
      pvfMonsters,
      breakables,
    }
  }

  private friendlyAreaSuffix(stem: string, areaType: string): string {
    if (areaType === 'dungeon gate') return '地下城入口'
    if (stem.includes('pub')) return '月光酒馆'
    if (stem.includes('city')) return '市政厅街'
    if (stem.includes('auction')) return '赫顿玛尔广场'
    if (stem.includes('ura2') || stem.includes('oldcity')) return '旧街区'
    if (stem.includes('ura')) return '后街'
    if (stem.includes('magic')) return '魔法师公会路'
    if (stem.includes('dead')) return '暗黑城入口大道'
    if (stem.includes('workshop')) return '皇宫外围工坊街'
    if (stem.includes('market')) return '海港集市'
    if (stem.includes('platform')) return '海上列车站台'
    if (stem.includes('guildagit')) return '公会大厅内部'
    return ''
  }

  private resolveMapSubPath(mapPath: string, rel: string): string {
    const clean = rel.trim().replace(/^`|`$/g, '').replace(/\\/g, '/')
    if (clean.toLowerCase().startsWith('map/')) return normalizePvfPath(clean)
    return resolveRelativePvfPath(mapPath, clean)
  }

  private normLayer(raw: string): MapAnimPlacement['layer'] {
    const s = raw.toLowerCase().trim()
    if (s === 'distantback') return 'distantback'
    if (s === 'middleback') return 'middleback'
    if (s === 'closeback') return 'closeback'
    if (s === 'bottom') return 'bottom'
    if (s === 'close') return 'close'
    return 'normal'
  }

  /** Compute authentic reciprocal spawn point in dstMap when walking from (srcV, srcA) -> (dstV, dstA). */
  computePortalSpawn(dstMap: LoadedTownMap, srcV: number, srcA: number): { x: number; y: number; dir: number } {
    const town = this.towns.get(dstMap.village)
    const areaDef = town?.areas.find((a) => a.areaId === dstMap.area)

    // Look for reciprocal portal in dstMap pointing back to (srcV, srcA)
    const recip = dstMap.portals.find((p) => p.targetVillage === srcV && p.targetArea === srcA)
    if (recip) {
      // t111（t96 §4.5#4）：落点改用 Java 服务端 TownCatalog.computeReturn（C# ComputeDungeonReturnFromMap 原算法）等价公式：
      //   回指门 + 目标图 walk 包围盒（[virtual movable area] 并集）→ portalMid>=midX ? px-75 : px+pw+75；ry=py+ph/2；
      //   再夹取到 [minX+40,maxX-40]/[minY+20,maxY-20]。旧 ±26 / ±38 与「横向门上下跳」无 PVF/C# 出处 → 移除。
      //   目标图无 walkRects（Java foundWalk=false → 不写返回点）时回落下方既有 fallback 链（gate 出生点 / walkRects[0] 中点 / (474,234)）。
      const pt = computePortalReturnPoint(recip, dstMap.walkRects)
      if (pt) {
        // dir：C# 公式只算坐标、未给朝向（t96 §4.5#5）→ 沿用旧规则并标 provisional：
        //   横向门（w > h*1.4）→ 5（朝右）；纵向门（左右边界）→ 门中心在目标图左半 → 5（向右进入），右半 → 3（向左进入）。
        let dir = 5
        if (!(recip.w > recip.h * 1.4) && recip.x + recip.w * 0.5 >= dstMap.width * 0.5) dir = 3
        return { x: Math.round(pt.x), y: Math.round(pt.y), dir }
      }
    }

    if (areaDef?.areaType === 'gate') {
      return { x: areaDef.gateSpawnX, y: areaDef.gateSpawnY, dir: 5 }
    }
    if (dstMap.walkRects.length > 0) {
      const w0 = dstMap.walkRects[0]
      return { x: Math.round(w0.x + Math.min(180, w0.w * 0.5)), y: Math.round(w0.y + w0.h * 0.5), dir: 5 }
    }
    return { x: 474, y: 234, dir: 5 }
  }

  isWalkable(map: LoadedTownMap, x: number, y: number): boolean {
    if (map.walkRects.length === 0) {
      return x >= 20 && x <= map.width - 20 && y >= 140 && y <= map.maxY - 12
    }
    for (const r of map.walkRects) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true
    }
    return false
  }

  clampToWalkable(map: LoadedTownMap, x: number, y: number): { x: number; y: number } {
    if (this.isWalkable(map, x, y) || map.walkRects.length === 0) {
      return {
        x: Math.max(16, Math.min(map.width - 16, x)),
        y: Math.max(130, Math.min(map.maxY - 10, y)),
      }
    }
    let bestX = x
    let bestY = y
    let bestDist = Infinity
    for (const r of map.walkRects) {
      const cx = Math.max(r.x + 2, Math.min(r.x + r.w - 2, x))
      const cy = Math.max(r.y + 2, Math.min(r.y + r.h - 2, y))
      const d = (cx - x) * (cx - x) + (cy - y) * (cy - y)
      if (d < bestDist) {
        bestDist = d
        bestX = cx
        bestY = cy
      }
    }
    return { x: bestX, y: bestY }
  }

  // ---- Equipment / Item / Skill Icon & Paperdoll Rig Builder ----
  async ensureEquipIndex(): Promise<Map<number, string>> {
    if (!this.equipPaths) this.equipPaths = await this.res.readLst('equipment/equipment.lst')
    return this.equipPaths
  }

  async ensureStackIndex(): Promise<Map<number, string>> {
    if (!this.stackPaths) this.stackPaths = await this.res.readLst('stackable/stackable.lst')
    return this.stackPaths
  }

  async ensureSkillIndex(job: number): Promise<Map<number, string>> {
    if (!this.skillLists.has(job)) {
      const skillLstFiles: Record<number, string> = {
        0: 'skill/swordmanskill.lst',
        1: 'skill/fighterskill.lst',
        2: 'skill/gunnerskill.lst',
        3: 'skill/mageskill.lst',
        4: 'skill/priestskill.lst',
        5: 'skill/atgunnerskill.lst',
        6: 'skill/thiefskill.lst',
        7: 'skill/atfighterskill.lst',
      }
      const lp = skillLstFiles[job] || 'skill/swordmanskill.lst'
      this.skillLists.set(job, await this.res.readLst(lp))
    }
    return this.skillLists.get(job)!
  }

  getItemIcon(itemId: number): Promise<IconRef | null> {
    const hit = this.itemIconCache.get(itemId)
    if (hit) return hit
    const p = (async (): Promise<IconRef | null> => {
      if (itemId <= 0) return null
      const [eqIdx, stkIdx] = await Promise.all([this.ensureEquipIndex(), this.ensureStackIndex()])
      const path = eqIdx.get(itemId) ?? stkIdx.get(itemId)
      if (!path) return null
      const txt = await this.res.readPvfText(path, true)
      if (!txt) return null
      let name = `#${itemId}`
      const nm = txt.match(/\[name\]\s*([^\r\n]+)/i)
      if (nm) name = unquote(stripComments(nm[1]))
      const ic = txt.match(/\[icon\]\s*`([^`]+)`\s*(\d+)/i)
      if (!ic) return null
      const img = normalizeImgPath(ic[1])
      await this.res.loadImg(img)
      return { img, frame: parseInt(ic[2], 10), name }
    })()
    this.itemIconCache.set(itemId, p)
    return p
  }

  getSkillIcon(job: number, skillId: number): Promise<IconRef | null> {
    const key = `${job}:${skillId}`
    const hit = this.skillIconCache.get(key)
    if (hit) return hit
    const p = (async (): Promise<IconRef | null> => {
      if (!this.skillLists.has(job)) {
        const skillLstFiles: Record<number, string> = {
          0: 'skill/swordmanskill.lst',
          1: 'skill/fighterskill.lst',
          2: 'skill/gunnerskill.lst',
          3: 'skill/mageskill.lst',
          4: 'skill/priestskill.lst',
          5: 'skill/atgunnerskill.lst',
          6: 'skill/thiefskill.lst',
          7: 'skill/atfighterskill.lst',
        }
        const lp = skillLstFiles[job] || 'skill/swordmanskill.lst'
        this.skillLists.set(job, await this.res.readLst(lp))
      }
      const m = this.skillLists.get(job)!
      const sp = m.get(skillId)
      if (!sp) return null
      const txt = await this.res.readPvfText(sp, true)
      if (!txt) return null
      let name = `Skill ${skillId}`
      const nm = txt.match(/\[name\]\s*([^\r\n]+)/i)
      if (nm) name = unquote(stripComments(nm[1]))
      const ic = txt.match(/\[icon\]\s*`([^`]+)`\s*(\d+)/i)
      if (!ic) return null
      const img = normalizeImgPath(ic[1])
      await this.res.loadImg(img)
      return { img, frame: parseInt(ic[2], 10), name }
    })()
    this.skillIconCache.set(key, p)
    return p
  }

  getPaperdollRig(job: number, worn: WornEquipEntry[], showWeapon: boolean, growType = 0): Promise<PaperdollRig> {
    const sortedWorn = [...worn].sort((a, b) => a.slot - b.slot)
    const key = `${job}:${growType}|${showWeapon ? 1 : 0}|` + sortedWorn.map((w) => `${w.slot}:${w.itemId}`).join(',')
    const hit = this.rigCache.get(key)
    if (hit) return hit
    const p = this.buildPaperdollRig(key, job, growType, sortedWorn, showWeapon)
    this.rigCache.set(key, p)
    return p
  }

  private async buildPaperdollRig(
    key: string,
    job: number,
    growType: number,
    worn: WornEquipEntry[],
    showWeapon: boolean,
  ): Promise<PaperdollRig> {
    const cfg = JOB_CONFIG[job] ?? JOB_CONFIG[0]
    const meta = this.jobs.get(job)
    const eqIdx = await this.ensureEquipIndex()

    // Collect .equ files to inspect: worn items + default avatar parts + default weapon + subclass growtype effect
    const avatarSub = cfg.isAt ? 'at_avatar' : 'avatar'
    const defaultPaths: string[] = []
    for (const part of AVATAR_DEFAULT_PARTS) {
      defaultPaths.push(`${cfg.equipDir}/${avatarSub}/${part}/a${part}_default.equ`)
    }
    if (showWeapon) defaultPaths.push(cfg.defaultWeapon)
    const growEquPath = GROWTYPE_EQU_BY_JOB[job]?.[growType]

    const wornPaths: Array<{ entry: WornEquipEntry; path: string }> = []
    for (const w of worn) {
      const p = eqIdx.get(w.itemId)
      if (p) wornPaths.push({ entry: w, path: p })
    }

    const toRead = [...defaultPaths, ...wornPaths.map((x) => x.path)]
    if (growEquPath) toRead.push(growEquPath)
    const texts = await this.res.readPvfTexts(toRead, true)

    interface ParsedEquVisual {
      equPath: string
      name: string
      equipType: string
      varA: number
      varB: number
      layers: Array<{ order: number; subDir: string }>
    }

    const targetJobTag = meta?.tag || ''
    const parseEqu = (equPath: string, txt: string): ParsedEquVisual => {
      let name = ''
      let equipType = ''
      let varA = 0
      let varB = 0
      const layers: Array<{ order: number; subDir: string }> = []
      let activeJobMatch = true

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[name]')) {
          name = unquote(s.slice(6))
        } else if (low.startsWith('[equipment type]')) {
          const m = s.slice(16).match(/`?\[([^\]]+)\]`?/)
          if (m) equipType = m[1].toLowerCase()
        } else if (low.startsWith('[animation job]')) {
          const m = s.slice(15).match(/`?\[([^\]]+)\]`?/)
          if (m && targetJobTag) {
            activeJobMatch = m[1].toLowerCase() === targetJobTag.toLowerCase()
          }
        } else if (activeJobMatch && low.startsWith('[variation]')) {
          const nums = s.slice(11).trim().split(/\s+/).map(Number)
          varA = nums[0] || 0
          varB = nums[1] || 0
        } else if (activeJobMatch && low.startsWith('[layer variation]')) {
          const m = s.slice(17).trim().match(/^(\d+)\s+`?([^`\s"]+)`?/)
          if (m) {
            layers.push({ order: parseInt(m[1], 10), subDir: m[2] })
          }
        }
      }
      return { equPath, name, equipType, varA, varB, layers }
    }

    // Part bucket map: avatar parts override defaults; weapon overrides default weapon
    const activeByPart = new Map<string, ParsedEquVisual>()
    let titleName = ''

    const mapEquipTypeToBucket = (et: string): string | null => {
      if (et.includes('hair avatar')) return 'hair'
      if (et.includes('hat avatar')) return 'cap'
      if (et.includes('face avatar')) return 'face'
      if (et.includes('breast avatar')) return 'neck'
      if (et.includes('coat avatar')) return 'coat'
      if (et.includes('pants avatar')) return 'pants'
      if (et.includes('waist avatar')) return 'belt'
      if (et.includes('shoes avatar')) return 'shoes'
      if (et.includes('skin avatar')) return 'skin'
      if (et === 'weapon') return showWeapon ? 'weapon' : null
      if (et.includes('title')) return 'title'
      return null
    }

    // 1. Seed defaults
    for (const dp of defaultPaths) {
      const t = texts.get(dp)
      if (!t) continue
      const parsed = parseEqu(dp, t)
      const bucket = mapEquipTypeToBucket(parsed.equipType)
      if (bucket && bucket !== 'title') activeByPart.set(bucket, parsed)
    }

    // 2. Apply worn overrides
    for (const { path } of wornPaths) {
      const t = texts.get(path)
      if (!t) continue
      const parsed = parseEqu(path, t)
      const bucket = mapEquipTypeToBucket(parsed.equipType)
      if (bucket === 'title') {
        if (parsed.name && !parsed.name.startsWith('<')) titleName = parsed.name
      } else if (bucket) {
        activeByPart.set(bucket, parsed)
      }
    }

    // 2.5. Apply subclass visual effect layers (e.g. Launcher heavy cannon pack, Berserker blood arm, Asura runes)
    if (growEquPath) {
      const gt = texts.get(growEquPath)
      if (gt) {
        const parsedGrow = parseEqu(growEquPath, gt)
        if (parsedGrow.layers.length > 0) {
          activeByPart.set('growtype', parsedGrow)
        }
      }
    }

    // 3. Build concrete PaperdollLayer list (base skin body at order 1050 + all [layer variation]s)
    const skinEqu = activeByPart.get('skin')
    const skinA = skinEqu?.varA ?? 0
    const skinB = skinEqu?.varB ?? 0
    const weaponEqu = activeByPart.get('weapon')
    let weaponKey = ''
    if (weaponEqu) {
      const m = weaponEqu.equPath.match(/\/weapon\/([^/]+)\//i)
      if (m) weaponKey = m[1].toLowerCase()
    }

    const baseStems = ['stay', 'move', 'dash', 'rest', 'attack1', 'jump']
    const makeInitialAnis = (dir: string): Record<string, string> => ({
      stay: `${dir}/stay.ani`,
      move: `${dir}/move.ani`,
      dash: `${dir}/dash.ani`,
      rest: `${dir}/rest.ani`,
      attack: `${dir}/attack1.ani`,
      attack1: `${dir}/attack1.ani`,
      jump: `${dir}/jump.ani`,
    })

    const layers: PaperdollLayer[] = [
      {
        order: 1050,
        partType: 'body',
        layerDir: cfg.aniDir,
        varCode: skinA * 100 + skinB,
        varA: skinA,
        varB: skinB,
        anis: makeInitialAnis(cfg.aniDir),
      },
    ]

    for (const [bucket, eq] of activeByPart.entries()) {
      if (bucket === 'skin') continue
      const slash = eq.equPath.lastIndexOf('/')
      const baseDir = slash >= 0 ? eq.equPath.slice(0, slash) : ''
      for (const lv of eq.layers) {
        const layerDir = `${baseDir}/${lv.subDir}`.toLowerCase()
        layers.push({
          order: lv.order,
          partType: bucket,
          layerDir,
          varCode: eq.varA * 100 + eq.varB,
          varA: eq.varA,
          varB: eq.varB,
          anis: makeInitialAnis(layerDir),
        })
      }
    }

    layers.sort((a, b) => a.order - b.order)

    // Preload initial Stay/Move/Dash/Rest/Attack1/Jump .ani files and their resolved .img sprite sheets
    const aniList: string[] = []
    for (const l of layers) {
      for (const st of baseStems) aniList.push(l.anis[st])
    }
    const anisMap = await this.res.readAnis(aniList)
    const imgsToLoad = new Set<string>()
    for (const l of layers) {
      for (const st of baseStems) {
        const ad = anisMap.get(l.anis[st])
        if (!ad) continue
        for (const tpl of ad.images) {
          imgsToLoad.add(formatAniImageTemplate(tpl, l.varA, l.varB))
        }
      }
    }
    await Promise.all(Array.from(imgsToLoad).map((im) => this.res.loadImg(im)))

    const rig: PaperdollRig = {
      key,
      job,
      titleName,
      weaponKey,
      layers,
      loadedMotions: new Set([...baseStems, 'attack']),
      readyMotions: new Set([...baseStems, 'attack']),
      // t147：`.chr [weapon wav]` 块（按文件内顺序，含空块）
      ...(meta?.weaponWav && meta.weaponWav.length > 0 ? { weaponWav: meta.weaponWav } : {}),
    }

    // t103（t96 §2.1）：拾取动作 = `.chr [getitem motion]` → GetItem.ani（A12 无 pickup 动作）。
    // 真实数据：身体层 character/<job>/animation/getitem.ani（剑士/枪手/格斗/法/女枪/男格 200ms、牧师/盗贼 150ms；法师 2 帧 50+150），
    // 以及装备层 equipment/character/<job>/avatar|at_avatar/<part>/<variant>/getitem.ani（PVF 635 个）——按纸娃娃各层 getitem.ani 合成。
    // 预载一次（`ensurePaperdollMotion(rig,'getitem')`：各层 <layerDir>/getitem.ani → l.anis['getitem'] + 其 .img 帧）；缺动画的层被跳过，
    // 仅 .chr 有 [getitem motion] 且 body getitem.ani 读到才设置 pickupAnimTotalMs（否则不播，引擎安全退化 + warnOnce）。
    if (meta?.getitemAniPath) {
      rig.pickupAniPath = meta.getitemAniPath
      await this.ensurePaperdollMotion(rig, 'getitem')
      const gi = this.res.getCachedAni(meta.getitemAniPath)
      if (gi && gi.totalMs > 0) rig.pickupAnimTotalMs = gi.totalMs
    }

    if (showWeapon) {
      void this.preloadCombatMotions(rig)
    }
    return rig
  }

  /** Lazily or eagerly load any PVF motion stem (e.g. `subweaponfrontrapid2`, `aerialknee`, `extrudercharge`) across all paperdoll layers. */
  async ensurePaperdollMotion(rig: PaperdollRig, motion: string): Promise<void> {
    const stem = (motion === 'attack' ? 'attack1' : motion).toLowerCase().replace(/\.ani$/i, '')
    if (!stem || rig.loadedMotions.has(stem)) return
    rig.loadedMotions.add(stem)
    rig.loadedMotions.add(motion)

    const aniPaths: string[] = []
    for (const l of rig.layers) {
      const p = `${l.layerDir}/${stem}.ani`
      l.anis[stem] = p
      l.anis[motion] = p
      aniPaths.push(p)
    }
    const anisMap = await this.res.readAnis(aniPaths)
    const imgsToLoad = new Set<string>()
    for (const l of rig.layers) {
      const ad = anisMap.get(l.anis[stem])
      if (!ad) continue
      for (const tpl of ad.images) {
        imgsToLoad.add(formatAniImageTemplate(tpl, l.varA, l.varB))
      }
    }
    if (imgsToLoad.size > 0) {
      await Promise.all(Array.from(imgsToLoad).map((im) => this.res.loadImg(im)))
    }
    rig.readyMotions.add(stem)
    rig.readyMotions.add(motion)
  }

  private async preloadCombatMotions(rig: PaperdollRig): Promise<void> {
    const stems =
      rig.job === 2 || rig.job === 5
        ? [
            'attack2',
            'attack1shootup',
            'attack1shootdown',
            'attack2shootup',
            'attack2shootdown',
            'dashattack',
            'jumpattack',
            'buff',
            'throw1',
            'throw2',
            'damage1',
            'damage2',
            'down',
            'aerialknee',
            'fastknee',
            'trytread',
            'treadshoot',
            'windmillroll',
            'windmillstand',
            'subweaponfrontonce1',
            'subweaponfrontonce2',
            'subweaponfrontrapid1',
            'subweaponfrontrapid2',
            'subweaponuponce1',
            'subweaponuponce2',
            'subweaponuprapid1',
            'subweaponuprapid2',
            'extruderready',
            'extrudercharge',
            'extrudershoot',
          ]
        : ['attack2', 'attack3', 'dashattack', 'jumpattack', 'buff', 'damage1', 'down']
    // t138：剑士（job 0）追加首批技能动作（upperSlashAfter / TripleSlash1..5 / HardAttack(+ChargeAfter) / MoonlightSlash1,2,Full）。
    // t148：按职业聚合 `skillPresentationMotionsForJob(rig.job)`（追加第二批 1/3/4/6 与剑士新条目动作）；
    // 只预载表内已登记、实际会用到的动作；其余列表不变。
    const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]
    await Promise.all(allStems.map((s) => this.ensurePaperdollMotion(rig, s)))
  }

  // ---- Generic PVF .ani & Paperdoll Drawing Helpers ----
  drawAniAt(
    renderer: GL2SpriteRenderer,
    aniPath: string,
    worldX: number,
    worldY: number,
    elapsedMs: number,
    flipX = false,
    varA = 0,
    varB = 0,
    alphaMul = 1,
  ): { topY: number; drawn: boolean } {
    const ani = this.res.getCachedAni(aniPath)
    if (!ani) return { topY: worldY - 90, drawn: false }
    const sampled = sampleAniFrame(ani, elapsedMs)
    if (!sampled) return { topY: worldY - 90, drawn: false }
    const f = sampled.frame
    if (f.imageIndex < 0 || f.imageIndex >= ani.images.length) return { topY: worldY - 90, drawn: false }

    const imgPath = formatAniImageTemplate(ani.images[f.imageIndex], varA, varB)
    const sheet = this.res.ensureImg(imgPath)
    const spr: GpuSpriteFrame | null | undefined = sheet?.frames[f.spriteIndex]
    if (!spr) return { topY: worldY - 90, drawn: false }

    const blend = f.graphicEffect === 1 || f.graphicEffect === 2 ? BlendMode.Additive : BlendMode.Normal
    const r = f.r / 255
    const g = f.g / 255
    const b = f.b / 255
    const a = (f.a / 255) * alphaMul
    const effFlipX = flipX !== f.flipH
    const offX = f.posX + spr.keyX
    const offY = f.posY + spr.keyY

    if (Math.abs(f.rotation) > 0.001 || Math.abs(f.scaleX - 1) > 0.001 || Math.abs(f.scaleY - 1) > 0.001) {
      const sx = flipX ? -f.scaleX : f.scaleX
      renderer.drawSpriteRotated(
        spr.gpu, spr.sx, spr.sy, spr.w, spr.h,
        worldX, worldY, offX, offY, sx, f.scaleY,
        flipX ? -f.rotation : f.rotation,
        f.flipH, f.flipV, r, g, b, a, blend,
      )
      return { topY: worldY + offY * Math.abs(f.scaleY), drawn: true }
    }

    const dx = effFlipX ? worldX - offX - spr.w : worldX + offX
    const dy = worldY + offY
    renderer.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, r, g, b, a, blend, f.flipV)
    return { topY: dy, drawn: true }
  }

  drawPaperdoll(
    renderer: GL2SpriteRenderer,
    rig: PaperdollRig,
    motion: PaperdollMotion,
    screenX: number,
    screenY: number,
    elapsedMs: number,
    flipX = false,
    zHeight = 0,
  ): number {
    renderer.drawShadow(screenX, screenY, 26, 9, 0.62)
    const drawY = Math.round(screenY - zHeight)
    const headHeightByJob: Record<number, number> = {
      0: 104, // 鬼剑士
      1: 110, // 格斗家
      2: 106, // 神枪手(男)
      3: 92,  // 魔法师
      4: 118, // 圣职者
      5: 108, // 神枪手(女)
      6: 100, // 暗夜使者
      7: 108, // 格斗家(男)
    }
    const steadyTopY = drawY - (headHeightByJob[rig.job] ?? 104)
    const stem = (motion === 'attack' ? 'attack1' : motion).toLowerCase()
    if (!rig.loadedMotions.has(stem)) {
      void this.ensurePaperdollMotion(rig, stem)
    }
    const motionIsReady = rig.readyMotions.has(stem)

    const bodyLayer = rig.layers.find((l) => l.partType === 'body') ?? rig.layers[0]
    const bodyAniPath = bodyLayer ? (bodyLayer.anis[stem] ?? `${bodyLayer.layerDir}/${stem}.ani`) : ''
    const bodyAni = bodyLayer
      ? this.res.getCachedAni(bodyAniPath) ?? this.res.getCachedAni(bodyLayer.anis.stay)
      : undefined
    const bodySample = bodyAni ? sampleAniFrame(bodyAni, elapsedMs) : null
    const syncedFrameIdx = bodySample?.frameIdx ?? 0

    for (const layer of rig.layers) {
      const targetPath = layer.anis[stem] ?? `${layer.layerDir}/${stem}.ani`
      const directAni = this.res.getCachedAni(targetPath)
      const ani =
        directAni ??
        (stem === 'dash' ? this.res.getCachedAni(layer.anis.move) : undefined) ??
        (!motionIsReady ? this.res.getCachedAni(layer.anis.stay) : undefined)
      if (!ani || !ani.frames.length) continue
      const f = ani.frames[Math.min(syncedFrameIdx, ani.frames.length - 1)]
      if (f.imageIndex < 0 || f.imageIndex >= ani.images.length) continue
      const imgPath = formatAniImageTemplate(ani.images[f.imageIndex], layer.varA, layer.varB)
      const sheet = this.res.ensureImg(imgPath)
      const spr = sheet?.frames[f.spriteIndex]
      if (!spr) continue

      const effFlipX = flipX !== f.flipH
      const offX = f.posX + spr.keyX
      const offY = f.posY + spr.keyY
      const blend = f.graphicEffect === 1 || f.graphicEffect === 2 ? BlendMode.Additive : BlendMode.Normal

      if (Math.abs(f.rotation) > 0.001 || Math.abs(f.scaleX - 1) > 0.001 || Math.abs(f.scaleY - 1) > 0.001) {
        const sx = flipX ? -f.scaleX : f.scaleX
        renderer.drawSpriteRotated(
          spr.gpu, spr.sx, spr.sy, spr.w, spr.h,
          screenX, drawY, offX, offY, sx, f.scaleY,
          flipX ? -f.rotation : f.rotation,
          f.flipH, f.flipV, f.r / 255, f.g / 255, f.b / 255, f.a / 255, blend,
        )
        continue
      }

      const dx = effFlipX ? screenX - offX - spr.w : screenX + offX
      const dy = drawY + offY
      renderer.drawSprite(
        spr.gpu, spr.sx, spr.sy, spr.w, spr.h,
        dx, dy, spr.w, spr.h,
        effFlipX, f.r / 255, f.g / 255, f.b / 255, f.a / 255, blend, f.flipV,
      )
    }
    return steadyTopY
  }

  // ============================================================================
  // PVF-Driven N-Key Town Map (`region/minimap/arad.mm`, `heaven.mm`, `warfare.mm`)
  // ============================================================================
  loadTownMapSheet(key: 'arad' | 'heaven' | 'warfare'): Promise<TownMapSheetDef> {
    const hit = this.townMapSheetCache.get(key)
    if (hit) return hit
    const p = (async (): Promise<TownMapSheetDef> => {
      const mmPath = `region/minimap/${key}.mm`
      const txt = (await this.res.readPvfText(mmPath, true)) || ''
      let mapImg = 'interface/minimap_minimap_town.img'
      let mapFrame = key === 'heaven' ? 21 : key === 'warfare' ? 23 : 0
      let bgImg = 'interface/minimap_minimap_town.img'
      let bgFrame = 11
      const areas: TownMapAreaNode[] = []
      const worlds: TownMapWorldMarker[] = []

      const lines = txt.split(/\r?\n/).map(stripComments).filter(Boolean)
      let inTown = false
      let curVillage = 0
      let inArea = false
      let curArea: TownMapAreaNode | null = null
      let inWorld = false
      let curWorld: TownMapWorldMarker | null = null

      for (const ln of lines) {
        const low = ln.toLowerCase()
        if (low.startsWith('[map]')) {
          const m = ln.match(/`([^`]+)`\s*(\d+)/)
          if (m) { mapImg = normalizeImgPath(m[1]); mapFrame = parseInt(m[2], 10) }
        } else if (low.startsWith('[background]')) {
          const m = ln.match(/`([^`]+)`\s*(\d+)/)
          if (m) { bgImg = normalizeImgPath(m[1]); bgFrame = parseInt(m[2], 10) }
        } else if (low === '[town]') {
          inTown = true; curVillage = 0
        } else if (low === '[/town]') {
          inTown = false; inArea = false; curArea = null
        } else if (inTown && low === '[area]') {
          inArea = true
          curArea = {
            village: curVillage,
            area: 0,
            type: 0,
            realRect: [0, 150, 900, 350],
            projRect: [200, 200, 250, 230],
            npcs: [],
          }
        } else if (inTown && low === '[/area]') {
          if (curArea) areas.push(curArea)
          inArea = false; curArea = null
        } else if (inTown && !inArea && low.startsWith('[index]')) {
          curVillage = parseInt(ln.slice(7).trim(), 10) || 0
        } else if (inArea && curArea) {
          if (low.startsWith('[index]')) curArea.area = parseInt(ln.slice(7).trim(), 10) || 0
          else if (low.startsWith('[type]')) curArea.type = parseInt(ln.slice(6).trim(), 10) || 0
          else if (low.startsWith('[real rect]')) {
            const ns = ln.slice(11).trim().split(/\s+/).map(Number)
            if (ns.length >= 4) curArea.realRect = [ns[0], ns[1], ns[2], ns[3]]
          } else if (low.startsWith('[project rect]')) {
            const ns = ln.slice(14).trim().split(/\s+/).map(Number)
            if (ns.length >= 4) curArea.projRect = [ns[0], ns[1], ns[2], ns[3]]
          } else if (low.startsWith('[npc]')) {
            const ns = ln.slice(5).trim().split(/\s+/).map(Number)
            if (ns.length >= 3 && ns[0] > 0) {
              curArea.npcs.push({ npcId: ns[0], wx: ns[1], wy: ns[2] })
              void this.getNpc(ns[0])
            }
          }
        } else if (low === '[world]') {
          inWorld = true
          curWorld = { worldId: 0, minLv: 1, maxLv: 60, x: 0, y: 0 }
        } else if (low === '[/world]') {
          if (curWorld && curWorld.worldId > 0) worlds.push(curWorld)
          inWorld = false; curWorld = null
        } else if (inWorld && curWorld) {
          if (low.startsWith('[index]')) curWorld.worldId = parseInt(ln.slice(7).trim(), 10) || 0
          else if (low.startsWith('[level]')) {
            const ns = ln.slice(7).trim().split(/\s+/).map(Number)
            if (ns.length >= 2) { curWorld.minLv = ns[0]; curWorld.maxLv = ns[1] }
          } else if (low.startsWith('[point]')) {
            const ns = ln.slice(7).trim().split(/\s+/).map(Number)
            if (ns.length >= 2) { curWorld.x = ns[0]; curWorld.y = ns[1] }
          }
        }
      }

      await Promise.all([
        this.res.loadImg(mapImg),
        this.res.loadImg(bgImg),
        this.res.loadImg('interface/minimap_minimap_npc_icon.img'),
      ])
      return { key, mapImg, mapFrame, bgImg, bgFrame, areas, worlds }
    })()
    this.townMapSheetCache.set(key, p)
    return p
  }

  // ============================================================================
  // PVF Quest System (`quest/quest.lst` & `.qst`)
  // ============================================================================
  async ensureQuestIndex(): Promise<Map<number, string>> {
    if (!this.questPaths) this.questPaths = await this.res.readLst('quest/quest.lst')
    return this.questPaths
  }

  peekQuest(questId: number): PvfQuestDef | undefined {
    return this.questReady.get(questId)
  }

  async loadQuests(questIds: number[]): Promise<PvfQuestDef[]> {
    const qIdx = await this.ensureQuestIndex()
    const missingPaths: string[] = []
    for (const qid of questIds) {
      if (!this.questCache.has(qid)) {
        const qp = qIdx.get(qid)
        if (qp) missingPaths.push(qp)
      }
    }
    if (missingPaths.length > 0) {
      await this.res.readPvfTexts(missingPaths, true)
    }
    const res = await Promise.all(questIds.map((qid) => this.loadQuest(qid)))
    return res.filter((q): q is PvfQuestDef => q !== null)
  }

  loadQuest(questId: number): Promise<PvfQuestDef | null> {
    const hit = this.questCache.get(questId)
    if (hit) return hit
    const p = (async (): Promise<PvfQuestDef | null> => {
      const qIdx = await this.ensureQuestIndex()
      const qp = qIdx.get(questId)
      if (!qp) return null
      const txt = await this.res.readPvfText(qp, true)
      if (!txt) return null

      let name = `任务 #${questId}`
      let grade = '[normal]'
      let startNpc = -1
      let completeNpc = -1
      let jobTag = '[all]'
      let growType = -1
      let minLevel = 1
      let maxLevel = 99
      let questType = ''
      let rewardType = '[item]'

      const readBlockNums = (tag: string): number[] => {
        const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const m = txt.match(new RegExp(`\\[${esc}\\]([\\s\\S]*?)\\[\\/${esc}\\]`, 'i'))
        if (!m) return []
        const out: number[] = []
        for (const t of m[1].split(/\r?\n/).map(stripComments).join(' ').split(/\s+/)) {
          const n = parseInt(t, 10)
          if (!Number.isNaN(n)) out.push(n)
        }
        return out
      }

      const readMsg = (tag: string): string => {
        const lines = txt.split(/\r?\n/)
        for (let i = 0; i < lines.length; i++) {
          const s = stripComments(lines[i])
          if (s.toLowerCase().startsWith(`[${tag}]`)) {
            const inline = unquote(s.slice(tag.length + 2))
            if (inline) return inline
            const parts: string[] = []
            for (let j = i + 1; j < lines.length; j++) {
              const sj = stripComments(lines[j])
              if (!sj) continue
              if (sj.startsWith('[')) break
              parts.push(unquote(sj))
            }
            return parts.join('\n')
          }
        }
        return ''
      }

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[name]')) name = unquote(s.slice(6)) || name
        else if (low.startsWith('[grade]')) grade = unquote(s.slice(7)).toLowerCase()
        else if (low.startsWith('[npc index]')) startNpc = parseInt(s.slice(11).trim(), 10)
        else if (low.startsWith('[complete npc index]')) completeNpc = parseInt(s.slice(20).trim(), 10)
        else if (low.startsWith('[job]')) jobTag = unquote(s.slice(5)).toLowerCase()
        else if (low.startsWith('[grow type]')) growType = parseInt(s.slice(11).trim(), 10)
        else if (low.startsWith('[level]')) {
          const ns = s.slice(7).trim().split(/\s+/).map(Number)
          if (ns.length >= 2) { minLevel = ns[0] || 1; maxLevel = ns[1] || 99 }
        } else if (low.startsWith('[type]')) questType = unquote(s.slice(6)).toLowerCase()
        else if (low.startsWith('[reward type]')) rewardType = unquote(s.slice(13)).toLowerCase()
      }

      if (completeNpc < 0) completeNpc = startNpc
      const intData = readBlockNums('int data')
      const rwNums = readBlockNums('reward int data')
      const selNums = readBlockNums('reward selection int data')
      const rewards: Array<{ itemId: number; count: number }> = []
      for (let i = 0; i + 1 < rwNums.length; i += 2) {
        if (rwNums[i] >= 0 && rwNums[i + 1] > 0) rewards.push({ itemId: rwNums[i], count: rwNums[i + 1] })
      }
      const selectRewards: Array<{ itemId: number; count: number }> = []
      for (let i = 0; i + 1 < selNums.length; i += 2) {
        if (selNums[i] > 0 && selNums[i + 1] > 0) selectRewards.push({ itemId: selNums[i], count: selNums[i + 1] })
      }

      const qDef: PvfQuestDef = {
        id: questId,
        path: qp,
        name,
        grade,
        startNpc,
        completeNpc,
        jobTag,
        growType,
        minLevel,
        maxLevel,
        questType,
        intData,
        dependMsg: readMsg('depend message'),
        conditionMsg: readMsg('condition message'),
        solveMsg: readMsg('solve message'),
        rewardType,
        rewards,
        selectRewards,
      }
      this.questReady.set(questId, qDef)
      return qDef
    })()
    this.questCache.set(questId, p)
    return p
  }

  // ============================================================================
  // PVF NPC Shop (`itemshop/itemshop.lst` & `.shp`) & Recipe (`.stk` `[recipe]`)
  // ============================================================================
  async ensureShopIndex(): Promise<Map<number, string>> {
    if (!this.shopPaths) this.shopPaths = await this.res.readLst('itemshop/itemshop.lst')
    return this.shopPaths
  }

  loadShop(shopId: number): Promise<PvfShopDef | null> {
    const hit = this.shopCache.get(shopId)
    if (hit) return hit
    const p = (async (): Promise<PvfShopDef | null> => {
      const idx = await this.ensureShopIndex()
      const sp = idx.get(shopId)
      if (!sp) return null
      const txt = await this.res.readPvfText(sp, true)
      if (!txt) return null

      let npcId = 0
      let shopType = '[etc shop]'
      const itemIds: number[] = []
      let inSell = false

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[npc]')) npcId = parseInt(s.slice(5).trim(), 10) || 0
        else if (low.startsWith('[type]')) shopType = unquote(s.slice(6)).toLowerCase()
        else if (low.startsWith('[sell item]')) inSell = true
        else if (low.startsWith('[/sell item]')) inSell = false
        else if (low.startsWith('[')) inSell = false
        else if (inSell) {
          for (const t of s.split(/\s+/)) {
            const id = parseInt(t, 10)
            if (!Number.isNaN(id) && id > 0 && !itemIds.includes(id)) {
              itemIds.push(id)
            }
          }
        }
      }
      return { shopId, npcId, shopType, itemIds }
    })()
    this.shopCache.set(shopId, p)
    return p
  }

  loadRecipe(recipeId: number): Promise<PvfRecipeDef | null> {
    const hit = this.recipeCache.get(recipeId)
    if (hit) return hit
    const p = (async (): Promise<PvfRecipeDef | null> => {
      const stkIdx = await this.ensureStackIndex()
      const sp = stkIdx.get(recipeId)
      if (!sp) return null
      const txt = await this.res.readPvfText(sp, true)
      if (!txt || !txt.toLowerCase().includes('recipe')) return null
      const m = txt.match(/\[int data\]([\s\S]*?)\[\/int data\]/i)
      if (!m) return null
      const nums: number[] = []
      for (const t of m[1].split(/\r?\n/).map(stripComments).join(' ').split(/\s+/)) {
        const n = parseInt(t, 10)
        if (!Number.isNaN(n)) nums.push(n)
      }
      let c = 0
      let gold = 0
      const materials: Array<{ itemId: number; count: number }> = []
      const products: Array<{ itemId: number; count: number }> = []
      if (c < nums.length) {
        const matCnt = nums[c++]
        for (let i = 0; i < matCnt && c + 1 < nums.length; i++) {
          const id = nums[c++]
          const cnt = nums[c++]
          if (id === 0) gold += cnt
          else if (id > 0 && cnt > 0) materials.push({ itemId: id, count: cnt })
        }
      }
      if (c < nums.length) {
        const prodCnt = nums[c++]
        for (let i = 0; i < prodCnt && c + 1 < nums.length; i++) {
          const id = nums[c++]
          const cnt = nums[c++]
          if (id > 0 && cnt > 0) products.push({ itemId: id, count: cnt })
        }
      }
      return products.length > 0 ? { recipeId, gold, materials, products } : null
    })()
    this.recipeCache.set(recipeId, p)
    return p
  }

  private stackableLoader(): StackableLoader {
    if (!this._stackableLoader) {
      this._stackableLoader = new StackableLoader({
        readLst: (lstPath) => this.res.readLst(lstPath),
        readPvfText: (path, resolveLinks) => this.res.readPvfText(path, resolveLinks ?? true),
      })
    }
    return this._stackableLoader
  }

  private syncStackableDiagnostics(ld: StackableLoader): void {
    while (this.stackableDiagCursor < ld.diagnostics.length && this.dataDiagnostics.length < 1000) {
      this.dataDiagnostics.push(ld.diagnostics[this.stackableDiagCursor++])
    }
  }

  /**
   * t61/E-13：读取消耗品/可堆叠道具的 PVF `.stk` 使用效果（缓存，含 HP/MP 恢复数值、冷却、限制）。
   * 读取失败 / stackable.lst 找不到 itemId → 返回 null 并记录 dataDiagnostics（warn）；核心逻辑在 data-pvf/stackableLoader.ts。
   */
  loadStackable(itemId: number): Promise<PvfStackableDef | null> {
    const ld = this.stackableLoader()
    const p = ld.load(itemId)
    void p.then(() => this.syncStackableDiagnostics(ld))
    return p
  }

  /** t61/E-13：同步窥视 stackable 使用效果；未就绪返回 null 并触发异步加载（结果由 loadStackable 的 Promise 给出）。 */
  peekStackable(itemId: number): PvfStackableDef | null {
    const ld = this.stackableLoader()
    const hit = ld.peek(itemId)
    if (hit) return hit
    void this.loadStackable(itemId)
    return null
  }

  // ============================================================================
  // PVF WorldMap (`.wdm`), Dungeon (`.dgn`), Dungeon Room (`.map`), Monster (`.mob`)
  // ============================================================================
  async ensureWorldMapIndex(): Promise<Map<number, string>> {
    if (!this.worldmapPaths) this.worldmapPaths = await this.res.readLst('worldmap/worldmap.lst')
    return this.worldmapPaths
  }

  async ensureDungeonIndex(): Promise<Map<number, string>> {
    if (!this.dungeonPaths) this.dungeonPaths = await this.res.readLst('dungeon/dungeon.lst')
    return this.dungeonPaths
  }

  async ensureRawMapIndex(): Promise<Map<number, string>> {
    if (!this.rawMapPaths) this.rawMapPaths = await this.res.readLst('map/map.lst')
    return this.rawMapPaths
  }

  async ensureMonsterIndex(): Promise<Map<number, string>> {
    if (!this.monsterPaths) this.monsterPaths = await this.res.readLst('monster/monster.lst')
    return this.monsterPaths
  }

  loadWorldMap(worldId: number): Promise<PvfWorldMapDef | null> {
    const hit = this.worldmapCache.get(worldId)
    if (hit) return hit
    const p = (async (): Promise<PvfWorldMapDef | null> => {
      const idx = await this.ensureWorldMapIndex()
      const wp = idx.get(worldId)
      if (!wp) return null
      const txt = await this.res.readPvfText(wp, true)
      if (!txt) return null

      let name = `地下城区域 #${worldId}`
      let mapImg = ''
      let mapFrame = 0
      const dungeonIds: number[] = []
      const dungeonEntries: Array<{ dungeonId: number; questCond: number }> = []
      let inDg = false

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[name]')) name = unquote(s.slice(6)) || name
        else if (low.startsWith('[map image]')) {
          const m = s.match(/`([^`]+)`\s*(\d+)/)
          if (m) { mapImg = normalizeImgPath(m[1]); mapFrame = parseInt(m[2], 10) }
        } else if (low.startsWith('[dungeon]')) inDg = true
        else if (low.startsWith('[/dungeon]')) inDg = false
        else if (inDg) {
          const ns = s.split(/\s+/).map(Number)
          if (ns.length >= 1 && ns[0] > 0 && !dungeonIds.includes(ns[0])) {
            dungeonIds.push(ns[0])
            dungeonEntries.push({ dungeonId: ns[0], questCond: ns.length >= 2 && !Number.isNaN(ns[1]) ? ns[1] : -1 })
          }
        }
      }
      if (mapImg) await this.res.loadImg(mapImg)
      await Promise.all([
        this.loadWorldMapPatternTable(),
        ...dungeonIds.map((did) => this.loadDungeonDef(did)),
      ])
      return { worldId, name, mapImg, mapFrame, dungeonIds, dungeonEntries }
    })()
    this.worldmapCache.set(worldId, p)
    return p
  }

  peekWorldMapPatternTable(): Map<number, WorldMapPatternSlot[]> | null {
    if (this.patternTableReady) return this.patternTableReady
    void this.loadWorldMapPatternTable()
    return null
  }

  loadWorldMapPatternTable(): Promise<Map<number, WorldMapPatternSlot[]>> {
    if (this.patternTablePromise) return this.patternTablePromise
    this.patternTablePromise = (async () => {
      const map = new Map<number, WorldMapPatternSlot[]>()
      const txt = await this.res.readPvfText('worldmap/worldmappatterntable.tbl', true)
      if (!txt) {
        this.patternTableReady = map
        return map
      }
      let curType = 0
      let curNums: number[] = []
      const flushSection = () => {
        if (curType <= 0 || curNums.length < 6) return
        const slots: WorldMapPatternSlot[] = []
        for (let i = 0; i + 5 < curNums.length; i += 6) {
          slots.push({
            unselX: curNums[i],
            unselY: curNums[i + 1],
            selX: curNums[i + 2],
            selY: curNums[i + 3],
            balloonX: curNums[i + 4],
            balloonY: curNums[i + 5],
          })
        }
        map.set(curType, slots)
      }
      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const secM = s.match(/^\[([A-Za-z])\]$/)
        if (secM) {
          flushSection()
          curType = secM[1].toUpperCase().charCodeAt(0) - 64 // A=1, B=2, ...
          curNums = []
          continue
        }
        for (const tok of s.split(/\s+/)) {
          const n = parseInt(tok, 10)
          if (!Number.isNaN(n)) curNums.push(n)
        }
      }
      flushSection()
      this.patternTableReady = map
      return map
    })()
    return this.patternTablePromise
  }

  peekPathGateDef(poId: number): PvfPathGateDef | undefined {
    return this.pathGateReady.get(poId)
  }

  loadPathGateDef(poId: number): Promise<PvfPathGateDef | null> {
    if (poId <= 0) return Promise.resolve(null)
    const hit = this.pathGateCache.get(poId)
    if (hit) return hit
    const p = (async (): Promise<PvfPathGateDef | null> => {
      const pp = this.passivePaths.get(poId)
      if (!pp) return null
      const txt = await this.res.readPvfText(pp, true)
      if (!txt) return null

      let name = `Gate #${poId}`
      let layer: MapAnimPlacement['layer'] = 'normal'
      const strItems: string[] = []
      const intPairs: Array<[number, number]> = []
      let sec = ''

      for (const raw of txt.split(/\r?\n/)) {
        const s = stripComments(raw)
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[/')) { sec = ''; continue }
        if (low.startsWith('[string data]')) { sec = 'str'; continue }
        if (low.startsWith('[int data]')) { sec = 'int'; continue }
        if (low.startsWith('[name]')) {
          name = unquote(s.slice(6)) || name
          continue
        }
        if (low.startsWith('[layer]')) {
          const m = s.match(/`?\[([^\]]+)\]`?/)
          if (m) layer = this.normLayer(m[1])
          continue
        }
        if (sec === 'str') {
          const m = s.match(/`([^`]*)`/)
          strItems.push(m ? m[1].trim() : unquote(s))
        } else if (sec === 'int') {
          const ns = s.split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
          if (ns.length >= 2) intPairs.push([ns[0], ns[1]])
        }
      }

      const entries: PathGateLayerEntry[] = []
      for (let i = 0; i < strItems.length; i++) {
        const rel = strItems[i]
        if (!rel || !rel.toLowerCase().endsWith('.ani')) continue
        const pair = intPairs[i] ?? [0, 1]
        const animType = pair[0]
        const variation = pair[1]
        const varA = variation > 0 ? Math.floor(variation / 10) : 0
        const varB = variation > 0 ? variation % 10 : 0
        entries.push({
          aniPath: resolveRelativePvfPath(pp, rel),
          animType,
          varA,
          varB,
        })
      }

      if (entries.length > 0) {
        const am = await this.res.readAnis(entries.map((e) => e.aniPath))
        const imgs = new Set<string>()
        for (const e of entries) {
          const ad = am.get(e.aniPath)
          if (!ad) continue
          for (const tpl of ad.images) {
            imgs.add(formatAniImageTemplate(tpl, e.varA, e.varB))
          }
        }
        await Promise.all(Array.from(imgs).map((im) => this.res.loadImg(im)))
      }

      const def: PvfPathGateDef = { poId, name, layer, entries }
      this.pathGateReady.set(poId, def)
      return def
    })()
    this.pathGateCache.set(poId, p)
    return p
  }

  loadDungeonDef(dungeonId: number): Promise<PvfDungeonDef | null> {
    const hit = this.dungeonCache.get(dungeonId)
    if (hit) return hit
    const p = (async (): Promise<PvfDungeonDef | null> => {
      const idx = await this.ensureDungeonIndex()
      const dp = idx.get(dungeonId)
      if (!dp) return null
      const txt = await this.res.readPvfText(dp, true)
      if (!txt) return null

      let name = `地下城 #${dungeonId}`
      let explain = ''
      let minLevel = 1
      let basisLevel = 1
      let patternType = 1
      let patternIndex = 1
      let enteringTitleAni: string | undefined
      let cutsceneImg: string | undefined
      let cutsceneFrame: number | undefined
      let minimapImg = 'map/minimap/act1.img'
      let slotImg: string | undefined
      let slotFrame: number | undefined
      const pathgateObjects: number[] = []
      const startRooms: Array<[number, number]> = []
      const bossRooms: Array<[number, number]> = []
      let mazeW = 1
      let mazeH = 1
      let greedStr = ''
      let inGreed = false
      let inPathGate = false
      let inStartMap = false
      let inBossMap = false

      const lines = txt.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        const s = stripComments(lines[i])
        if (!s) continue
        const low = s.toLowerCase()
        if (low.startsWith('[')) {
          inPathGate = false
          if (low.startsWith('[/start map]')) { inStartMap = false; continue }
          if (low.startsWith('[/boss map]')) { inBossMap = false; continue }
        }
        if (low.startsWith('[name]')) name = unquote(s.slice(6)) || name
        else if (low.startsWith('[explain]')) {
          const inline = unquote(s.slice(9))
          if (inline) explain = inline
          else if (i + 1 < lines.length) explain = unquote(stripComments(lines[i + 1]))
        } else if (low.startsWith('[minimum required level]')) {
          minLevel = Math.max(1, parseInt(s.slice(24).trim(), 10) || 1)
        } else if (low.startsWith('[basis level]')) {
          basisLevel = Math.max(1, parseInt(s.slice(13).trim(), 10) || minLevel)
        } else if (low.startsWith('[entering title]')) {
          const rel = unquote(s.slice(16))
          if (rel) enteringTitleAni = resolveRelativePvfPath(dp, rel)
        } else if (low.startsWith('[cutscene image]')) {
          const cm = s.match(/`([^`]+\.img)`\s*(\d+)?/i)
          if (cm) {
            cutsceneImg = normalizeImgPath(cm[1])
            cutsceneFrame = parseInt(cm[2] || '0', 10)
          }
        } else if (low.startsWith('[minimap image]')) {
          const mm = s.match(/`([^`]+\.img)`/i)
          if (mm) minimapImg = normalizeImgPath(mm[1])
        } else if (low.startsWith('[worldmap pattern info]') || low.startsWith('[worldmap info]')) {
          const pNums = s.replace(/^\[[^\]]+\]/, '').trim().split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
          if (pNums.length >= 2) {
            patternType = Math.max(1, pNums[0])
            patternIndex = Math.max(1, pNums[1])
          }
          for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
            const sj = stripComments(lines[j])
            const m = sj.match(/`([^`]+\.img)`\s*(\d+)?/i)
            if (m) {
              slotImg = normalizeImgPath(m[1])
              slotFrame = parseInt(m[2] || '0', 10)
              break
            }
          }
        } else if (low.startsWith('[pathgate object]')) {
          inPathGate = true
          const inlineNums = s.slice(17).trim().split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
          for (const n of inlineNums) pathgateObjects.push(n)
        } else if (inPathGate) {
          for (const tok of s.split(/\s+/)) {
            const n = parseInt(tok, 10)
            if (!Number.isNaN(n)) pathgateObjects.push(n)
          }
        } else if (low.startsWith('[start map]')) {
          inStartMap = true
        } else if (inStartMap) {
          const ns = s.split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
          for (let k = 0; k + 1 < ns.length; k += 2) startRooms.push([ns[k], ns[k + 1]])
        } else if (low.startsWith('[boss map]')) {
          inBossMap = true
        } else if (inBossMap) {
          const ns = s.split(/\s+/).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x))
          for (let k = 0; k + 1 < ns.length; k += 2) bossRooms.push([ns[k], ns[k + 1]])
        } else if (low.startsWith('[size]')) {
          const ns = s.slice(6).trim().split(/\s+/).map(Number)
          if (ns.length >= 2) { mazeW = Math.max(1, ns[0]); mazeH = Math.max(1, ns[1]) }
        } else if (low.startsWith('[greed]')) {
          inGreed = true
        } else if (inGreed) {
          greedStr += ' ' + s.replace(/`/g, '')
          if (s.includes('`') && greedStr.trim().length >= mazeW * mazeH * 2) inGreed = false
          if (s.startsWith('[')) inGreed = false
        }
      }

      // t65/B-18：[greed] 门掩码解码抽出到 data-pvf/greedGrid.ts（数值语义不变：A..P→0..15，其它/缺失→0）。
      // 解码规则标 provisional 并输出告警（此前静默）；非法/缺失字符逐格诊断（此前静默 0/@）。warnings 进 PvfDungeonDef.warnings。
      const greedDecoded = decodeGreedDoorGrid(mazeW, mazeH, greedStr)
      const doorGrid = greedDecoded.doorGrid
      this.recordDiagnostics('greed', greedDecoded.diagnostics)

      const normMinimap = normalizeImgPath(minimapImg)
      void this.res.loadImg(normMinimap)
      if (slotImg) void this.res.loadImg(slotImg)
      if (cutsceneImg) void this.res.loadImg(cutsceneImg)
      for (const poId of new Set(pathgateObjects)) {
        if (poId > 0) void this.loadPathGateDef(poId)
      }
      if (enteringTitleAni) {
        const am = await this.res.readAnis([enteringTitleAni])
        const ad = am.get(enteringTitleAni)
        if (ad) for (const im of ad.images) void this.res.loadImg(normalizeImgPath(im))
      }
      return {
        dungeonId,
        path: dp,
        name,
        explain,
        minLevel,
        basisLevel,
        patternType,
        patternIndex,
        enteringTitleAni,
        cutsceneImg,
        cutsceneFrame,
        minimapImg: normMinimap,
        slotImg,
        slotFrame,
        pathgateObjects,
        startRooms,
        bossRooms,
        mazeW,
        mazeH,
        doorGrid,
        // t65/B-18：provisional 解码告警 + 非法/缺失字符汇总（供 t66 warnOnce 输出；同时已进 dataDiagnostics）
        ...(greedDecoded.warnings.length > 0 ? { warnings: greedDecoded.warnings } : {}),
      }
    })()
    this.dungeonCache.set(dungeonId, p)
    return p
  }

  async loadDungeonRoomMap(mapId: number): Promise<LoadedTownMap | null> {
    const key = `dgmap:${mapId}`
    const hit = this.mapCache.get(key)
    if (hit) return hit
    const rawIdx = await this.ensureRawMapIndex()
    const mp = rawIdx.get(mapId)
    if (!mp) return null
    const fakeTown: TownDef = {
      village: 0,
      name: '地下城',
      path: mp,
      gateAreaId: 0,
      gateX: 200,
      gateY: 260,
      areas: [{ areaId: mapId, mapPath: mp, areaType: 'normal', gateSpawnX: 200, gateSpawnY: 260 }],
    }
    const p = this.buildTownMap(fakeTown, fakeTown.areas[0])
    this.mapCache.set(key, p)
    return p
  }

  loadMonsterDef(monsterId: number): Promise<PvfMonsterDef | null> {
    const hit = this.monsterCache.get(monsterId)
    if (hit) return hit
    const p = (async (): Promise<PvfMonsterDef | null> => {
      const mIdx = await this.ensureMonsterIndex()
      const mp = mIdx.get(monsterId)
      if (!mp) return null
      const txt = await this.res.readPvfText(mp, true)
      if (!txt) return null

      // 线 B（data-pvf）：所有字段统一由 parseMobScript 解析（未知字段汇总 + 诊断）。
      // 旧字段保持既有回退语义（缺省与下限 clamp 属 web 现状回退，不是 PC 事实，见 t6 fallback-policy）。
      const parsed = parseMobScript(txt, mp)
      this.recordDiagnostics(`mob:${mp}`, parsed.diagnostics)

      const name = parsed.name || `怪物 #${monsterId}`
      // t65/B-19：`.mob` 缺省/下限 clamp 外置到 data-pvf/mobDefaults.ts（数值行为不变：36/45000/500/300/1500/300、
      // 下限 20/15000/100/80/400/120），但缺字段/越界改为经 PROVISIONAL_FALLBACKS ext:mob.*（resolveCoef → warnings +
      // fallbackUsed）并带字段名告警；warnings 挂 PvfMonsterDef.warnings（供 t66 warnOnce），同时进 dataDiagnostics。
      const md = resolveMobDefaults({
        width: parsed.width,
        weight: parsed.weight,
        hitRecovery: parsed.hitRecovery,
        moveSpeed: parsed.moveSpeed,
        attackDelayMs: parsed.attackDelayMs,
        sight: parsed.sight,
      })
      if (md.warnings.length > 0) this.recordDiagnostics(`mob:${mp}`, md.diagnostics)
      const width = md.values.width
      // t48：.mob [width] 第 2 值 depth（纵深；hurtbox halfH 候选，语义未实证 provisional）
      const depth = typeof parsed.depth === 'number' && Number.isFinite(parsed.depth) ? parsed.depth : undefined
      const floatingHeight = parsed.floatingHeight !== undefined ? Math.max(0, parsed.floatingHeight) : 0
      const isRanged = parsed.isRanged
      const weight = md.values.weight
      const hitRecovery = md.values.hitRecovery
      const moveSpeed = md.values.moveSpeed
      const attackDelayMs = md.values.attackDelayMs
      const sight = md.values.sight
      let faceIcon: IconRef | null = null
      if (parsed.faceImage) {
        const img = normalizeImgPath(parsed.faceImage.img)
        void this.res.loadImg(img)
        faceIcon = { img, frame: parsed.faceImage.frame, name }
      }

      // t101（t94/R1）：动作来源双口径 —— `* motion`（旧式 motion-only）优先，缺失/空时取 `* action` 的 `.act` `[MOTION][BASE ANI]`
      // （新式 action-only，587/1134 只；此前不读 `* action`/不解析 `.act` → anis 全空 → renderMonster 画占位方块）。
      // `.act` 内 `[BASE ANI]` 相对 `.act` 所在目录（如 `../Animation/Stay.ani`），parseActScript 已规范化 `..` 为 PVF 绝对路径。
      // `[attack action]` 多动作列表按序保留：attack 取 motion[0] → 否则 action[0] 的 base；attackActionPaths/Anis 供 t102 冷却索引。
      const stayRel = parsed.motions.waiting ?? ''
      const moveRel = parsed.motions.move ?? ''
      const atkRel = parsed.attackMotionPaths[0] ?? ''
      const dmgRel = parsed.motions.damage1 ?? ''
      const dmg2Rel = parsed.motions.damage2 ?? ''
      const downRel = parsed.motions.down ?? ''
      const overturnRel = parsed.motions.overturn ?? ''
      const actions = parsed.actions ?? { attack: [], etc: [] }
      const actWarnings: string[] = []
      const actionBase = new Map<string, string>()
      // t102：同序记录每个 `.act` 的 `[SET ACTION] [ATTACK] n`（[cooltime]/[attack info] 索引；语义 [待证]）
      const actionAttackIdx = new Map<string, number | undefined>()
      // t147：每个 `.act` 的 `[MOTION][SOUND]` 首条标签（动作起手播；offset 未证不消费）
      const actionSound = new Map<string, string>()
      const actRels = Array.from(
        new Set(
          [
            actions.waiting,
            actions.move,
            actions.damage1,
            actions.damage2,
            actions.down,
            actions.overturn,
            ...actions.attack,
          ].filter((x): x is string => typeof x === 'string' && x.length > 0),
        ),
      )
      if (actRels.length > 0) {
        const actResults = await Promise.all(
          actRels.map(async (rel) => {
            const actPath = resolveRelativePvfPath(mp, rel)
            let actTxt: string | null = null
            try {
              actTxt = await this.res.readPvfText(actPath, false)
            } catch {
              actTxt = null
            }
            if (!actTxt) return { rel, base: '', actPath, err: '.act 读取失败', atkIdx: undefined as number | undefined, snd: '' }
            const act = parseActScript(actTxt, actPath)
            // t147：`[MOTION][SOUND]` 首条标签（offset 语义未证，不消费；仅动作起手播首条）
            const snd = act.actSounds.length > 0 ? act.actSounds[0].tag : ''
            if (!act.baseAni) return { rel, base: '', actPath, err: '.act 缺 [MOTION][BASE ANI]', atkIdx: act.setActionAttackIndex, snd }
            return { rel, base: act.baseAni, actPath, err: '', atkIdx: act.setActionAttackIndex, snd }
          }),
        )
        for (const r of actResults) {
          actionBase.set(r.rel, r.base)
          actionAttackIdx.set(r.rel, r.atkIdx)
          actionSound.set(r.rel, r.snd)
          if (r.err) actWarnings.push(`[mob.anis] ${mp}: ${r.rel} → ${r.err}（${r.actPath}）；该动作回退`)
        }
      }
      const actBase = (rel: string | undefined): string => (rel ? actionBase.get(rel) ?? '' : '')
      const resolveM = (rel: string, fallback: string) =>
        rel ? resolveRelativePvfPath(mp, rel) : fallback
      // motion 优先（旧式 goblin 等路径/值不变）；否则 action .act base；再否则按旧回退链
      const stay = (stayRel ? resolveRelativePvfPath(mp, stayRel) : '') || actBase(actions.waiting)
      const move = resolveM(moveRel, '') || actBase(actions.move) || stay
      const attack = resolveM(atkRel, '') || actBase(actions.attack[0]) || stay
      const damage = resolveM(dmgRel, '') || actBase(actions.damage1) || stay
      const damage2 = resolveM(dmg2Rel, '') || actBase(actions.damage2) || damage
      const down = resolveM(downRel, '') || actBase(actions.down) || damage
      const overturn = resolveM(overturnRel, '') || actBase(actions.overturn) || down
      if (!stay && !move && !attack && !damage && !damage2 && !down && !overturn) {
        actWarnings.push(
          `[mob.anis] ${mp}: 无可用动画（* motion 与 * action 的 .act [BASE ANI] 均缺失）→ 占位方块兜底（t101/t94 R1）`,
        )
      }
      const attackActionPaths = actions.attack.slice()
      const attackActionAnis = attackActionPaths.map((rel) => actBase(rel))
      const attackActionAttackIndex = attackActionPaths.map((rel) => actionAttackIdx.get(rel))
      // t147：`.act [MOTION][SOUND]` 首条标签（按动作；与 .mob attackSound/damageSound/dieSound 相同则播放端去重）
      const attackActionSounds = attackActionPaths.map((rel) => actionSound.get(rel) ?? '')
      const actStaySound = actions.waiting ? actionSound.get(actions.waiting) || undefined : undefined
      const actMoveSound = actions.move ? actionSound.get(actions.move) || undefined : undefined
      const actDamageSound = actions.damage1 ? actionSound.get(actions.damage1) || undefined : undefined
      const actDownSound = actions.down ? actionSound.get(actions.down) || undefined : undefined
      const actOverturnSound = actions.overturn ? actionSound.get(actions.overturn) || undefined : undefined
      const hasActSounds =
        attackActionSounds.some(Boolean) ||
        !!(actStaySound || actMoveSound || actDamageSound || actDownSound || actOverturnSound)

      const aniPaths = Array.from(new Set([stay, move, attack, damage, damage2, down, overturn].filter(Boolean)))
      if (aniPaths.length > 0) {
        const am = await this.res.readAnis(aniPaths)
        const imgs = new Set<string>()
        for (const ad of am.values()) {
          for (const im of ad.images) imgs.add(normalizeImgPath(im))
        }
        await Promise.all(Array.from(imgs).map((im) => this.res.loadImg(im)))
      }
      // t101：动画告警逐怪记录（消息含 .mob 路径；dungeonEngine 逐怪 warnOnce(`mobdefaults:${w}`) → 每怪独立 key）。
      // 不新增回退表键（非数值回退，是「动画缺失/读取失败」的可见说明）；走 recordDiagnostics（warn 级）便于主门禁/诊断可见。
      const animWarnings = actWarnings
      if (animWarnings.length > 0) {
        this.recordDiagnostics(
          `mob:${mp}`,
          animWarnings.map((w) => ({ code: 'pvf.mob.anis', level: 'warn' as const, message: w, key: 'anis' })),
        )
      }

      return {
        monsterId,
        name,
        width,
        depth,
        floatingHeight,
        isRanged,
        weight,
        hitRecovery,
        moveSpeed,
        attackDelayMs,
        sight,
        faceIcon,
        anis: { stay, move, attack, damage, damage2, down, overturn },
        // ---- 线 B（data-pvf）AI 字段（t3 §3.1/§4；原始值，无旧 clamp；供 t20 decideMonsterAction/怪物接线） ----
        vision: parsed.vision,
        warlike: parsed.warlike,
        thinkTermMs: parsed.thinkTermMs,
        destinationChangeTermMs: parsed.destinationChangeTermMs,
        cooltimeMs: parsed.cooltimeMs,
        keepDistanceWithTarget: parsed.keepDistanceWithTarget,
        intelligence: parsed.intelligence,
        attackSpeed: parsed.attackSpeed,
        castSpeed: parsed.castSpeed,
        attackInfoPaths: parsed.attackInfoPaths,
        attackMotionPaths: parsed.attackMotionPaths,
        attackActionPaths,
        attackActionAnis,
        attackActionAttackIndex,
        // t147：`.act [MOTION][SOUND]` 首条标签（offset 未证不消费；有数据才挂字段）
        ...(hasActSounds
          ? { attackActionSounds, actStaySound, actMoveSound, actDamageSound, actDownSound, actOverturnSound }
          : {}),
        aiPattern: parsed.aiPattern,
        hpMaxMultiplier: parsed.hpMaxMultiplier,
        levelMin: parsed.levelMin,
        levelMax: parsed.levelMax,
        damageSound: parsed.damageSound,
        dieSound: parsed.dieSound,
        appearSound: parsed.appearSound,
        ambientSound: parsed.ambientSound,
        attackSound: parsed.attackSound,
        parsed,
        // t65/B-19：缺省/下限 clamp 告警；t101：追加动画告警（`[mob.anis]` 前缀）；仅在有告警时存在（供 t66 warnOnce 输出）
        ...(md.warnings.length + animWarnings.length > 0 ? { warnings: [...md.warnings, ...animWarnings] } : {}),
      }
    })()
    this.monsterCache.set(monsterId, p)
    return p
  }

  // ============================================================================
  // PVF Skill Combat Table (`.skl` `[static data]` & `[level info]`) & `.atk` Loader
  // ============================================================================
  peekSkillCombatSpec(job: number, skillId: number): PvfSkillCombatSpec | null {
    const key = `${job}:${skillId}`
    const hit = this.skillCombatReady.get(key)
    if (hit) return hit
    void this.loadSkillCombatSpec(job, skillId)
    return null
  }

  loadSkillCombatSpec(job: number, skillId: number): Promise<PvfSkillCombatSpec | null> {
    const key = `${job}:${skillId}`
    const hit = this.skillCombatCache.get(key)
    if (hit) return hit
    const p = (async (): Promise<PvfSkillCombatSpec | null> => {
      const skMap = await this.ensureSkillIndex(job)
      const sp = skMap.get(skillId)
      if (!sp) return null
      const txt = await this.res.readPvfText(sp, true)
      if (!txt) return null

      // 线 B（data-pvf）：统一解析 .skl（顶层 + [dungeon]/[pvp]/[death tower]/[warroom] 模式覆盖）。
      // 保持既有语义：[dungeon] 段优先（static data / level info），缺失回退顶层；shake 取顶层（或 dungeon 内）。
      const parsed = parseSklScript(txt, sp)
      this.recordDiagnostics(`skl:${sp}`, parsed.diagnostics)
      const dg = parsed.modes.dungeon
      const staticData = dg?.staticData ?? parsed.staticData
      const levelInfoCols = dg && dg.levelInfoCols ? dg.levelInfoCols : parsed.levelInfoCols
      const levelInfoRows = dg && dg.levelInfoCols ? (dg.levelInfoRows ?? []) : parsed.levelInfoRows
      const shakeIntensity = parsed.shakeIntensity || dg?.shakeIntensity || 0
      const shakeMs = parsed.shakeMs || dg?.shakeMs || 0

      const spec: PvfSkillCombatSpec = {
        job,
        skillId,
        staticData,
        levelInfoCols,
        levelInfoRows,
        shakeIntensity,
        shakeMs,
        name: parsed.name,
        name2: parsed.name2,
        type: parsed.type,
        skillClass: parsed.skillClass,
        maxLevel: parsed.maxLevel,
        requiredLevel: parsed.requiredLevel,
        consumeMp: dg?.consumeMp ?? parsed.consumeMp,
        coolTimeMs: dg?.coolTimeMs ?? parsed.coolTimeMs,
        castingTimeMs: dg?.castingTimeMs ?? parsed.castingTimeMs,
        startCoolTimeMs: dg?.startCoolTimeMs ?? parsed.startCoolTimeMs,
        command: parsed.command,
        weaponEffectType: parsed.weaponEffectType,
        skillCommandAdvantage: parsed.skillCommandAdvantage,
        modes: parsed.modes,
        diagnostics: parsed.diagnostics,
      }
      this.skillCombatReady.set(key, spec)
      return spec
    })()
    this.skillCombatCache.set(key, p)
    return p
  }

  getSkillLevelRow(job: number, skillId: number, level: number): number[] | null {
    const spec = this.peekSkillCombatSpec(job, skillId)
    if (!spec || !spec.levelInfoRows.length) return null
    const idx = Math.max(0, Math.min(spec.levelInfoRows.length - 1, level - 1))
    return spec.levelInfoRows[idx]
  }

  peekPvfAtk(atkPath: string): PvfAtkDef | null {
    const norm = normalizePvfPath(atkPath)
    const hit = this.atkReady.get(norm)
    if (hit) return hit
    void this.loadPvfAtk(norm)
    return null
  }

  loadPvfAtk(atkPath: string): Promise<PvfAtkDef | null> {
    const norm = normalizePvfPath(atkPath)
    const hit = this.atkCache.get(norm)
    if (hit) return hit
    const p = (async (): Promise<PvfAtkDef | null> => {
      const txt = await this.res.readPvfText(norm, false)
      if (!txt) return null
      // 线 B（data-pvf）：统一解析 .atk（damageReaction 四值、attackKind、hitStop/knuckBack/bounce/forceHitStunTime、
      // [pvp] 独立 overlay 等）；字段缺失/非法只记诊断不抛异常。
      const parsed = parseAtkScript(txt, norm)
      this.recordDiagnostics(`atk:${norm}`, parsed.diagnostics)
      const def: PvfAtkDef = toLegacyAtkDef(parsed)
      this.atkReady.set(norm, def)
      return def
    })()
    this.atkCache.set(norm, p)
    return p
  }

  /** Preload an array of PVF .ani paths and all non-templated .img sprite sheets they reference. */
  async preloadEffectAnis(aniPaths: string[]): Promise<void> {
    const clean = Array.from(new Set(aniPaths.filter(Boolean).map(normalizePvfPath)))
    if (!clean.length) return
    const am = await this.res.readAnis(clean)
    const imgs = new Set<string>()
    for (const ad of am.values()) {
      for (const im of ad.images) {
        if (im && !im.includes('%')) imgs.add(normalizeImgPath(im))
      }
    }
    if (imgs.size > 0) {
      await Promise.all(Array.from(imgs).map((im) => this.res.loadImg(im)))
    }
  }
}
