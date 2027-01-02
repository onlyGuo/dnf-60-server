// DNF 2011 CN A12 — 100% PVF-Driven WebGL2 Client
// Connects locally to live server (192.168.1.25:8080 Launcher Update API + TCP 7001/7101..10002 via WS gateway),
// streams all PVF/NPK/Audio dynamically via HTTP 206 Range into OPFS persistent cache,
// and renders authentic 640x480 Main Game Viewport + 320x480 Docked Right Chat Panel at fixed 60Hz logic step.

import {
  A12Client,
  BASE_JOB_NAMES,
  type ActiveQuestSlot,
  type ActorLook,
  type BagItemRow,
  type ChannelEntry,
  type MailAttachmentRow,
  type MailLetterRow,
  type RosterChar,
  type SelfCharStats,
  type SkillSlotRow,
  type WornEquipEntry,
} from './a12Client'
import { GameAudio } from './audio'
import { PvfDungeonEngine, type DungeonPlayerContext } from './dungeonEngine'
import { BlendMode, GL2SpriteRenderer } from './glRenderer'
import { InputSampler, type FrameInputSnapshot } from './input'
import {
  PvfCatalog,
  type IconRef,
  type LoadedTownMap,
  type MapNpcPlacement,
  type NpcDef,
  type PaperdollRig,
} from './pvfCatalog'
import { PvfPanelsManager, findBagSlotByItemId, type PanelRenderContext } from './pvfPanels'
import {
  PvfTooltipEngine,
  drawPvfItemIcon,
  renderItemTooltip,
  renderPillTooltip,
  renderSkillTooltip,
  type PvfSkillDetail,
  type TooltipItemInstance,
  type WeaponArchetypeInfo,
} from './pvfTooltip'
import { ResourceManager, type GpuSpriteFrame } from './resourceManager'
import './style.css'
import { WebGLTextAtlas } from './textAtlas'
import { INPUT, type DnfCoreWasm } from './types'
import {
  DEFAULT_PHYSICS_PROFILE,
  computeMoveVelocity,
  getMoveSpeedRate,
  loadPhysicsProfileDetailed,
  moveAttrScale,
  resolvePhysicsVersion,
  resolveTownDashing,
  type PhysicsProfile,
} from './data/physicsProfile'
import { probePvfStructureFromManifest } from './data/pvfStructureProbe'
import { findBuiltinProfile } from './data-pvf/profiles.ts'
import {
  consumableValuesFromPvf,
  describeStackableGates,
  resolveStackableAck,
  resolveStackableWriteback,
  type ConsumableEffectValues,
} from './data/consumableEffect'
import type { VersionProfile } from './data-pvf/types.ts'
import * as protocolUi from './protocol-ui'
import type { ProtocolPanelId } from './protocol-ui'
import { setPlayResultRankConfig, parseA12RankConfig } from './protocol/rankConfig'
import { PROTOCOL_FAIL_TOAST_TICKS, protocolFeedback } from './protocol/errorText'
import {
  buyItemText,
  compoundText,
  dungeonEnterText,
  sellItemText,
  setHintRuntime,
  useCoinText,
  useStackableTextForWire,
} from './protocol/errorText'
import { cleanPvfHintText } from './data-pvf/pvfString.ts'
import { hintTextOverridesForProfile } from './hints/hintTexts.ts'
import {
  TOWN_GUIDE_CLOSE_BUTTON_ID,
  TOWN_GUIDE_BAR_LAYOUT,
  TOWN_GUIDE_TEXT_INDEX,
  TOWN_GUIDE_TEXT_KEY,
  TOWN_GUIDE_TEXT_TABLE,
  createTownGuideBarState,
  dismissTownGuideBar,
  parseTutorialInfoTexts,
  parseTutorialTips,
  setTownGuideText,
  townGuideBarVisible,
} from './hints/guideBar.ts'
// t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 25 条图文提示（最小弹窗：首进城第 1 条、下一条/关闭）
import {
  TUTORIAL_TIP_CLOSE_BUTTON_ID,
  TUTORIAL_TIP_LAYOUT,
  TUTORIAL_TIP_NEXT_BUTTON_ID,
  autoShowTutorialTip,
  buildTutorialTipViews,
  closeTutorialTip,
  createTutorialTipState,
  nextTutorialTip,
  orderTutorialTipViews,
  tutorialTipStrKeys,
  type TutorialTipState,
  type TutorialTipView,
} from './hints/tutorialTips.ts'
// t112（t109 HINT-SYS-02/03/04、HINT-NPC-06/07、HINT-TIP-01/05）：聊天分类/喇叭/私聊、NPC 菜单标题与文案、Town Map 多行 tooltip
import { classifyChatMessage, describeWhisper, formatChatLine, formatMegaphoneLine, resolveChatSender } from './hints/chatHint.ts'
import { NPC_MENU_LABELS, NPC_PASSPAD_UNOPENED_TOAST, npcMenuTitle, orderNpcMenuItems } from './hints/npcMenu.ts'
import { renderWorldTooltip } from './hints/worldTooltip.ts'
// t116（t109 HINT-TOAST-01）：showToast 队列化（FIFO，按 durationTicks 计时，多条依次显示，不再后写覆盖前写）
import {
  createToastQueue,
  enqueueToast,
  tickToastQueue,
  toastCurrentText,
  toastCurrentTicks,
} from './hints/toastQueue.ts'
// t116（t109 HINT-NPC-03/04）：任务态 NPC 对话脚本 + 长文本分页（PVF solveMsg/conditionMsg/任务名；不硬截断）
import {
  NPC_DIALOG_LINES_PER_PAGE,
  NPC_DIALOG_TEXT_WIDTH,
  advanceDialogCursor,
  buildNpcDialogScript,
  dialogCursorCounter,
  dialogCursorHint,
  initialDialogCursor,
  paginateDialogLines,
  type DialogCursor,
  type NpcDialogQuestInfo,
  type NpcDialogScript,
} from './hints/npcDialog.ts'
// t121（t109 HINT-QUEST-04）：NPC 任务气泡（进行中/可交付任务的 conditionMsg；靠近 NPC 时显示；PC 触发时机/位置未实测 → 最小近似）
import { NPC_QUEST_BUBBLE_RANGE, buildNpcQuestBubble } from './hints/questHud.ts'
// t121（t109 HINT-SYS-01）：系统栏文本表（启动公告保留；调试句「PVF 引擎就绪/OPFS 命中」改为 console.info，不再进玩家系统栏）
import { STARTUP_SYSTEM_MESSAGES, goToMapSystemText, pvfReadyDiagText, unreadMailSystemText } from './hints/systemMessages.ts'
// t121（t109 HINT-ERR-06/07 可选）：main 其余「（错误码 N）」直出 → kind/code 文案表（已知码可读中文无后缀；未知码保留错误码；profile overrides 可覆盖）
import { genericErrorText, setGenericErrorOverrides } from './hints/genericErrors.ts'

type ScreenState = 'boot' | 'login' | 'channel' | 'charselect' | 'create' | 'town' | 'dungeon_select' | 'dungeon'

interface PeerTownActor {
  actorId: number
  x: number
  y: number
  targetX: number
  targetY: number
  dir: number
  movingTicks: number
  name: string
  job: number
  growType: number
  awakening: number
  level: number
  worn: WornEquipEntry[]
  rig?: PaperdollRig
}

interface ChatEntry {
  box: 'sys' | 'horn' | 'chat'
  tab: number // 0 普通, 1 队伍, 2 公会, 3 师徒, 4 悄悄话
  text: string
  r: number
  g: number
  b: number
}

interface UiButtonRect {
  id: string
  x: number
  y: number
  w: number
  h: number
}

interface BagCellEntry {
  slot: number
  itemId: number
  count: number
  upgrade: number
  durability: number
  seal: number
  enchant: number
  icon: IconRef | null
}

type ActiveHoverTooltip =
  | { kind: 'pill'; x: number; y: number; text: string }
  | { kind: 'skill'; x: number; y: number; skillId: number; level: number }
  | { kind: 'item'; x: number; y: number; inst: TooltipItemInstance }
  // t112（t109 HINT-TIP-01/05）：Town Map 区域悬停多行 tooltip（黑底白字；lines = 等级行 + 地区名 + 副本名）
  | { kind: 'world'; x: number; y: number; lines: string[] }

interface SkillSlotRect {
  owner: 'hud' | 'skill'
  slot: number // 0..5 (A..H), 6..203 (Skill Window 5 tabs), 216..221 (F1..F6)
  x: number
  y: number
  w: number
  h: number
}

interface ItemSlotRect {
  owner: 'hud' | 'inv'
  wire: 0 | 1 | 3 // 0 = Main Bag & Quickslots 3..8, 1 = Avatar Bag 0..104, 3 = Worn 0..18
  slot: number
  x: number
  y: number
  w: number
  h: number
}

type ActiveSlotDrag =
  | {
      kind: 'skill'
      srcSlot: number
      skillId: number
      level: number
      icon: IconRef | null
      startX: number
      startY: number
      dragging: boolean
    }
  | {
      kind: 'item'
      srcWire: 0 | 1 | 3
      srcSlot: number
      itemId: number
      count: number
      icon: IconRef | null
      startX: number
      startY: number
      dragging: boolean
    }

const SKILL_TAB_LABELS: Record<number, [string, string, string, string, string]> = {
  0: ['波动', '武器技', '血气', '鬼神', '通用'],
  1: ['体术', '念气', '狂暴', '武术', '通用'],
  2: ['射术', '机械', '战术', '重火器', '通用'],
  3: ['元素', '召唤', '战斗魔法', '魔道', '通用'],
  4: ['启示', '神击', '驱魔', '恶魔', '通用'],
  5: ['射术', '机械', '战术', '重火器', '通用'],
  6: ['迅捷', '忍术', '死灵', '暗杀', '通用'],
  7: ['体术', '念气', '狂暴', '武术', '通用'],
}

const PLAYER_JOB_TAG: Record<number, string> = {
  0: 'swordman',
  1: 'fighter',
  2: 'gunner',
  3: 'mage',
  4: 'priest',
  5: 'at gunner',
  6: 'thief',
  7: 'at fighter',
}

// Exact 7-class Create Character layout matching A12 NewCreateCharacter.img & user reference screenshots
const CREATE_JOBS: Array<{
  job: number
  label: string
  illustFrame: number
  logoFrame: number
  statFrame: number
  portraitBase: number // normal, hover, press, selected-gray
}> = [
  { job: 0, label: '鬼剑士', illustFrame: 1, logoFrame: 7, statFrame: 37, portraitBase: 13 },
  { job: 1, label: '格斗家', illustFrame: 2, logoFrame: 8, statFrame: 38, portraitBase: 17 },
  { job: 2, label: '神枪手', illustFrame: 3, logoFrame: 9, statFrame: 39, portraitBase: 21 },
  { job: 5, label: '神枪手(女)', illustFrame: 6, logoFrame: 12, statFrame: 42, portraitBase: 33 },
  { job: 3, label: '魔法师', illustFrame: 4, logoFrame: 10, statFrame: 40, portraitBase: 25 },
  { job: 4, label: '圣职者', illustFrame: 5, logoFrame: 11, statFrame: 41, portraitBase: 29 },
  { job: 6, label: '暗夜使者', illustFrame: 45, logoFrame: 50, statFrame: 44, portraitBase: 46 },
]

const UI_IMGS = {
  channelBase: 'interface/newwindowui/channelbase.img',
  channelBg: 'interface/newwindowui/channelbackground.img',
  channelSlot: 'interface/newwindowui/channelslot.img',
  selectChar: 'interface/newselectcharacter.img',
  createChar: 'interface/newcreatecharacter.img',
  winCommon: 'interface/windowcommon.img',
  mainHud: 'interface/mainhud.img',
  chatVer4: 'interface/newstyle/windows/chatting/chatting_ver4.img',
  cursor: 'interface/newstyle/windows/cursor.img',
  questNpcIcon: 'interface/quest/quest_npcicon.img',
  inventory: 'interface/newstyle/windows/inventory/inventory.img',
  titleAcc: 'interface/newwindowui/titleaccessory.img',
  skillShop: 'interface/skillshop.img',
  npcDialog: 'interface/npc_dialog_ui.img',
} as const

/**
 * t99（PVF 依据 docs/reverse/pickup-portal-hint-assets.md §4.4/§4.5#1，t96）：城镇传送门自绘辅助标记开关。
 * PC 无「8px 脉冲条 + 浮动 → 目标名」UI——全 PVF 无 [portal] 标签；门的外观是地图 [animation] 的门柱/光效动画
 * （GatePillar.ani [close]、GatePillarLight.ani、GateLight1.ani [normal]、GateBack.ani/GateOutLight.ani [closeback]、Gate03/04.ani 等，
 * 由 map.anims 的 [closeback]/[bottom]/[close] 层正常绘制）。默认 false：不绘制脉冲条、不显示目标名
 * （getPortalTargetLabel 不在默认路径调用）；仅调试对照时可置 true。
 */
const TOWN_PORTAL_DEBUG_MARKERS = false

async function loadGoWasm(): Promise<DnfCoreWasm> {
  if (window.DnfCore) return window.DnfCore
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = './wasm/wasm_exec.js'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('无法加载 wasm_exec.js'))
    document.head.appendChild(s)
  })
  const go = new window.Go()
  const resp = await fetch('./wasm/core.wasm')
  const result = await WebAssembly.instantiateStreaming(resp, go.importObject)
  void go.run(result.instance)
  const start = performance.now()
  while (!window.DnfCore) {
    if (performance.now() - start > 4000) throw new Error('Wasm 内核初始化超时')
    await new Promise((r) => setTimeout(r, 10))
  }
  return window.DnfCore
}

class DnfWebApp {
  private canvas = document.getElementById('game-canvas') as HTMLCanvasElement
  private topStatus = document.getElementById('top-status') as HTMLElement
  private loadingOverlay = document.getElementById('loading-overlay') as HTMLElement
  private loadBar = document.getElementById('load-bar') as HTMLElement
  private loadText = document.getElementById('load-text') as HTMLElement
  private loginOverlay = document.getElementById('login-overlay') as HTMLElement
  private loginUser = document.getElementById('login-user') as HTMLInputElement
  private loginPass = document.getElementById('login-pass') as HTMLInputElement
  private loginError = document.getElementById('login-error') as HTMLElement
  private createNameInput = document.getElementById('create-name-input') as HTMLInputElement
  private chatInput = document.getElementById('chat-input') as HTMLInputElement
  private btnAudio = document.getElementById('btn-audio') as HTMLButtonElement
  private btnTownMap = document.getElementById('btn-townmap') as HTMLButtonElement
  private btnDebugTeleport = document.getElementById('btn-debug-teleport') as HTMLButtonElement
  private btnCharSelect = document.getElementById('btn-charselect') as HTMLButtonElement
  private btnChSelect = document.getElementById('btn-chselect') as HTMLButtonElement

  private renderer!: GL2SpriteRenderer
  private text!: WebGLTextAtlas
  private res!: ResourceManager
  private catalog!: PvfCatalog
  private tooltipEngine!: PvfTooltipEngine
  private audio!: GameAudio
  private input!: InputSampler
  /** t137：用户在设置面板主动静音（=true）；与「尚未 unlock」区分，避免任意手势把静音重新打开。 */
  private audioMutedByUser = false
  /** t137：地图 [sound] 无 MUSIC 标签的告警去重。 */
  private bgmSkippedWarned = new Set<string>()
  private core!: DnfCoreWasm
  private client!: A12Client
  /** 线 A 版本化物理/受击 profile（城镇与副本共用同一份；默认 ch12 基线，可由版本档案覆盖）。 */
  private physicsProfile: PhysicsProfile = DEFAULT_PHYSICS_PROFILE

  /** 供 t20/t24 按版本档案注入引擎物理 profile（ch5 必须使用自带档案，不得沿用 A12 常量）。 */
  public setPhysicsProfile(profile: PhysicsProfile): void {
    this.physicsProfile = profile
    this.dungeon?.setPhysicsProfile(profile)
  }
  private panels!: PvfPanelsManager
  private dungeon!: PvfDungeonEngine

  private screen: ScreenState = 'boot'
  private elapsedMs = 0
  private logicFrame = 0
  /** 协议 UI 面板是否打开（t22 挂载：打开时屏蔽游戏快捷键/焦点）。 */
  private protocolUiOpen = false
  /** 线 B VersionProfile（combat/monster 数据化；由版本识别 profileId 注入 dungeon）。 */
  private versionProfile: VersionProfile | null = null
  /** t62：消耗品回退告警去重（键=告警文案；每条只告警一次，避免每 tick 刷屏）。 */
  private stackableWarned = new Set<string>()

  /**
   * t62（E-13）：按 itemId 取 PVF stackable 消耗品恢复数值（t61 数据侧接口 catalog.peekStackable）。
   *  - 返回 null（数据未就绪/无该 itemId）→ resolveStackableAck 走显式回退 35% + 告警；
   *  - 返回 {}（就绪但无 hp/mp recovery 字段，buff/功能类）→ 按 PVF 数值应用（0 恢复），不回退 35%；
   *  - 返回 { hpFlat/hpRatePermille/mpFlat/mpRatePermille } → 按 PVF 数值恢复。
   * peekStackable 未就绪时会自行触发异步 loadStackable；发送点也会预热，使 ack 到达时通常已就绪。
   */
  private resolveConsumableValues(itemId: number): ConsumableEffectValues | null {
    const stk = this.catalog.peekStackable(itemId)
    if (!stk) return null
    return consumableValuesFromPvf(stk)
  }

  // Session & Account
  private bridgePort = 7001
  private username = ''
  private ticket = ''
  private channels: ChannelEntry[] = []
  private selectedChannelIdx = 0
  private activeChannel: ChannelEntry | null = null

  // Roster & Create Character
  private roster: RosterChar[] = []
  private rosterRigs = new Map<number, PaperdollRig>()
  private selectedCharIdx = 0
  private deleteConfirmOpen = false
  private createClassIdx = 0
  private createScrollLine = 0
  private createNameModalOpen = false
  private statusToast = ''
  private statusToastTimer = 0
  /** t116：toast 队列（FIFO；statusToast/statusToastTimer 为当前显示项的镜像，供既有渲染使用）。 */
  private toastQueue = createToastQueue()
  /** t110（t97 §6）：城镇底部引导条状态（文本来自 PVF `tutorial_text_6`；X 关闭后本会话不再显示）。 */
  private guideBar = createTownGuideBarState()
  /** t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 25 条图文提示（title/content 已解析为真实中文）+ 最小显示状态。 */
  private tutorialTips: TutorialTipView[] = []
  private tutorialTipState: TutorialTipState = createTutorialTipState()

  // Active Player & Town State
  private selfActorId = 0
  private selfName = ''
  private selfJob = 0
  private selfGrowType = 0
  private selfAwakening = 0
  private selfLevel = 1
  private selfWorn: WornEquipEntry[] = []
  private selfRig: PaperdollRig | null = null
  private selfMotion: 'rest' | 'move' = 'rest'
  private selfDashing = false
  private selfX = 474
  private selfY = 234
  private selfFacingLeft = false
  // 角色移速属性原值（千分比）：0 = 尚未收到 0:2 属性包 → 不启用属性倍率（moveAttrScale 对 <=0 返回 1.0）。
  // 旧初值 100 会被 /85 放大成 1.176；PC 语义是 attr*0.001（850 → 0.85），由版本 profile 的 speedRateScale 决定。
  private selfMoveSpeed = 0
  /** 角色 [attack speed] 原值（千分比，1000=100%；0=未收到属性包 → boot 回退 1000 并告警）。t49 */
  private selfAttackSpeed = 0
  /** 角色 [cast speed] 原值（千分比；t49 读条/施放缩放）。 */
  private selfCastSpeed = 0
  private lastNetSyncFrame = 0
  private wasMovingLastTick = false

  // Stats, Bag, Quickslots, Skills, Quests, Inventory Window & Hover Tooltips
  private exp = 0
  private sp = 0
  private gold = 0
  private cera = 0
  private coins = 10
  private winPoint = 0
  private stamina = 100
  private selfStats: SelfCharStats | null = null
  private pendingNewbieTutorial = false
  private pendingOpenMailbox = false
  private fatigueUsed = 0
  private fatigueMax = 156
  private hpCur = 1000
  private hpMax = 1000
  private mpCur = 1000
  private mpMax = 1000
  private invWeightGrams = 0
  private invLimitGrams = 58000
  private bagItems = new Map<number, BagCellEntry>() // tab 0: slots 3..168
  private avatarBagItems = new Map<number, BagCellEntry>() // tab 1: slots 0..104
  private cargoItems = new Map<number, BagCellEntry>() // tab 2: personal safe 0..capacity-1
  private cargoCapacity = 16
  private wornSlots = new Map<number, WornEquipEntry & { icon: IconRef | null }>() // slots 0..18
  private quickItems = new Map<number, { itemId: number; count: number; icon: IconRef | null }>() // slot 3..8 -> HUD 1..6
  private allSkillSlots = new Map<number, { slot: number; skillId: number; level: number; icon: IconRef | null }>() // 0..203 & 216..221
  private quickSkills = new Map<number, { skillId: number; level: number; icon: IconRef | null }>() // 0..5 (A..H), 216..221 (F1..F6)
  private allJobSkills: PvfSkillDetail[] = []
  private selectedLearnSkillId = 0
  private skillFeatureMode = false
  private acceptableQuests = new Set<number>()
  private activeQuests = new Set<number>()
  private activeQuestSlots = new Map<number, ActiveQuestSlot>()
  private mailAttachments: MailAttachmentRow[] = []
  private mailLetters: MailLetterRow[] = []

  // Inventory / Avatar Window (装备栏 I / 装扮栏 U) — positioned cleanly above Quickslots 1..6
  private inventoryOpen = false
  private invMainTab: 0 | 1 | 2 = 0 // 0 物品栏, 1 装扮, 2 宠物
  private invSubTab: 0 | 1 | 2 | 3 | 4 = 0 // 0 装备(9..40), 1 消耗品(41..72), 2 材料(73..104), 3 副职材料(105..136), 4 任务(137..168)
  private invAvatarScrollRow = 0
  private invX = 80
  private invY = 6
  private invDragging = false
  private invDragOffX = 0
  private invDragOffY = 0

  // Skill Window (技能栏 K) — positioned cleanly above Skill Quickslots F1..F6 & A..H
  private skillWindowOpen = false
  private skillWinTab: 0 | 1 | 2 | 3 | 4 = 0
  private skillWinTabInitialized = false
  private skillWinX = 356
  private skillWinY = 12
  private skillWinDragging = false
  private skillWinDragOffX = 0
  private skillWinDragOffY = 0
  private topFloatingWindow: 'inv' | 'skill' = 'inv'

  // Per-frame Drag-and-Drop Slot Hitboxes & Active Drag State
  private skillSlotRects: SkillSlotRect[] = []
  private itemSlotRects: ItemSlotRect[] = []
  private slotDrag: ActiveSlotDrag | null = null

  private tooltipDetailedMode = false
  private activeTooltip: ActiveHoverTooltip | null = null
  private rightClickZones: Array<{ x: number; y: number; w: number; h: number; action: () => void }> = []

  // Town Scene, Camera, Portals, Peers, NPC Interaction
  private currentVillage = 1
  private currentArea = 1
  private prevTownBeforeGuild = { village: 1, area: 1 }
  private currentMap: LoadedTownMap | null = null
  private mapLoading = false
  private portalCooldownTicks = 0
  private camX = 0
  private camY = -120
  private townTitleAniPath = ''
  private townTitleTimerMs = 0
  private peers = new Map<number, PeerTownActor>()

  // NPC Popup & Dialog & Debug Teleport Overlay (unbound from N key; N opens authentic Town Map!)
  private hoveredNpc: MapNpcPlacement | null = null
  private popupNpc: { placement: MapNpcPlacement; sx: number; sy: number } | null = null
  /**
   * t116（t109 HINT-NPC-03/04）：NPC 对话状态——`script` 为任务态脚本（标题/PVF 文本/来源），`cursor` 为分页光标
   * （`dialogIdx` 仍镜像当前条目索引，兼容既有语义）。
   */
  private dialogNpc: {
    def: NpcDef
    dialogIdx: number
    customText?: string
    script?: NpcDialogScript
    cursor?: DialogCursor
  } | null = null
  private debugTeleportOpen = false
  private townMapSelectedVillage = 1

  // Docked Right Chat Panel
  private chatTab = 0 // 0 普通, 1 队伍, 2 公会, 3 师徒, 4 悄悄话
  private chatLogs: ChatEntry[] = []

  // Dynamic per-frame hit-test button list
  private buttons: UiButtonRect[] = []

  async start(): Promise<void> {
    this.renderer = new GL2SpriteRenderer(this.canvas)
    this.text = new WebGLTextAtlas(this.renderer)
    this.res = new ResourceManager(this.renderer)
    this.catalog = new PvfCatalog(this.res)
    this.tooltipEngine = new PvfTooltipEngine(this.catalog)
    this.audio = new GameAudio(this.res)
    this.input = new InputSampler(this.canvas, 960, 480)

    this.bindDomControls()

    try {
      // 线 A（t46/R2-A1/A9）：版本身份 = 内容指纹（/api/update/manifest 的 files[]：Script.pvf sha256/size +
      // DNF.exe/DNF_test.exe sha256），复用 data-pvf 的 fingerprintFromManifest + resolveVersionProfile 规则；
      // manifestVersion 只作诊断/缓存键（随目录文件变化，不是版本身份）。
      // 获取失败（网络/HTTP）≠ 未识别版本：前者提示网络错误可重试，后者才 rejected 遮罩。
      let cfg: { bridgePort?: number; manifestVersion?: string; exe?: string } = {}
      try {
        const cfgResp = await fetch('/api/launcher/config')
        if (cfgResp.ok) cfg = await cfgResp.json()
      } catch {
        // 登录配置只提供 bridgePort；取不到不阻断版本识别（指纹来自 update/manifest）。
      }
      if (cfg.bridgePort) this.bridgePort = Number(cfg.bridgePort)
      this.setBootProgress(2, '正在获取客户端更新清单并识别版本（内容指纹）…')
      let manifest: { version?: string; files?: Array<{ path: string; size?: number; sha256?: string }> } | null = null
      try {
        const mfResp = await fetch('/api/update/manifest', { cache: 'no-cache' })
        if (!mfResp.ok) throw new Error(`HTTP ${mfResp.status}`)
        manifest = await mfResp.json()
      } catch (err) {
        this.showVersionFetchError(
          `获取客户端更新清单失败（${err instanceof Error ? err.message : String(err)}）：网络错误/服务暂不可用，无法识别版本（非版本未识别）；请重试，或待 /api/update/manifest 恢复后重新获取指纹。`,
        )
        return
      }
      let vres = manifest ? resolvePhysicsVersion(manifest) : resolvePhysicsVersion({})
      // 非 exact（PVF sha 漂移 / 无 PVF 精确指纹、仅有 exe 指纹如 ch5）：需真实 PVF 结构校验才能判 drifted/compatible。
      // 指纹完全缺失（manifest 无 Script.pvf 且无 exe）→ 直接 rejected，不做结构探针。
      const hasAnyFingerprint = !!vres.pvfSha256 || !!vres.exeSha256
      if (vres.mode !== 'exact' && hasAnyFingerprint && manifest) {
        this.setBootProgress(3, '正在读取 PVF 头/目录/规则文件做结构校验（drifted/compatible 判定）…')
        const pr = await probePvfStructureFromManifest(manifest)
        if (!pr.ok || !pr.materials) {
          this.showVersionFetchError(
            `读取 Script.pvf 结构失败（${pr.error ?? '未知错误'}）：网络错误/服务暂不可用（非版本未识别）；请重试。`,
          )
          return
        }
        vres = resolvePhysicsVersion(manifest, { structureMaterials: pr.materials })
      }
      for (const w of vres.warnings) console.warn(`[line-a] version: ${w}`)
      if (vres.mode === 'rejected' || !vres.profileId) {
        this.showVersionReject(
          `未识别的客户端版本（matched=${vres.matched}，pvf=${vres.pvfSha256 ? vres.pvfSha256.slice(0, 12) + '…' : '无'}，exe=${vres.exeFile ?? '无'}/${vres.exeSha256 ? vres.exeSha256.slice(0, 12) + '…' : '无'}，manifestVersion=${vres.manifestVersion ?? '无'} 仅诊断）：已拒绝进入玩法（不套用 A12 常量）。`,
        )
        return
      }
      const profileId = vres.profileId
      // 线 B（t20 接线）：combat/monster 数据化用的 VersionProfile（同一 profileId，校验由上面的线 A 版本识别负责）。
      this.versionProfile = findBuiltinProfile(profileId)
      const loadRes = loadPhysicsProfileDetailed(profileId)
      if (!loadRes.profile || vres.mode === 'pvf-only') {
        this.showVersionReject(
          `版本 ${profileId} 命中但 mode=${vres.mode}（engine 未校准/pvf-only）：禁用依赖引擎常量的物理与玩法，等待该版本档案实测。`,
        )
        return
      }
      // matched=drifted/compatible 必须告警（resolvePhysicsVersion 的 warnings 已含；这里确保可见）。
      if (vres.matched !== 'exact') console.warn(`[line-a] version matched=${vres.matched}（profileId=${profileId}）：使用该档案但已记录告警`)
      this.setPhysicsProfile(loadRes.profile)
      this.input.setKeyConfig({
        ...this.physicsProfile.lineA.input.keys,
        dashTapWindowFrames: this.physicsProfile.lineA.input.dashTapWindowFrames,
      })
      // 线 A（R1-A8）：启动时一次性输出版本 profile 的 warnings（去重，不刷屏）。
      // t80/SA2-07：`[lineA:*]` 逐项 provisional/uncertain 告警改由 PvfDungeonEngine 构造器 warnLineAProvisional（warnOnce 去重）
      // 输出（真实启动可见且只一次）；这里只输出非 lineA 的版本告警，避免与引擎告警重复。
      for (const w of Array.from(new Set(loadRes.warnings))) {
        if (w.includes('[lineA:')) continue
        console.warn(`[line-a] profile ${profileId}: ${w}`)
      }

      this.setBootProgress(4, '正在加载 WebAssembly 协议加解密与逻辑内核…')
      this.core = await loadGoWasm()
      this.client = new A12Client(this.core)
      this.panels = new PvfPanelsManager(
        this.renderer,
        this.text,
        this.res,
        this.catalog,
        this.tooltipEngine,
        this.audio,
        this.client,
      )
      this.dungeon = new PvfDungeonEngine(
        this.renderer,
        this.text,
        this.res,
        this.catalog,
        this.tooltipEngine,
        this.audio,
        this.client,
        this.physicsProfile,
      )
      // t80/SA2-07：main.setPhysicsProfile(:510) 早于构造（彼时 this.dungeon 未创建 → no-op）；构造后统一再注入一次
      // （构造器已输出 lineA 告警，此处 warnLineAProvisional 被 warnOnce 去重，不重复输出；满足「new 之后有 dungeon.setPhysicsProfile」巡检）。
      this.dungeon.setPhysicsProfile(this.physicsProfile)
      this.dungeon.setVersionProfile(this.versionProfile)
      this.bindProtocolCallbacks()

      await this.res.init((pct, msg) => this.setBootProgress(pct, msg), { profileId })
      // 线 B（t20）：消费 pvfWorker 的版本解析结果（与线 A 内容指纹识别独立；pvf-only/rejected 不得进入依赖引擎常量的玩法）。
      const wv = this.res.version
      if (wv && (wv.mode === 'rejected' || wv.mode === 'pvf-only' || !wv.engineConstantsAllowed)) {
        this.showVersionReject(
          `PVF 运行时版本解析为 ${wv.mode}（profileId=${wv.profileId ?? '无'}，matched=${wv.matched}）：pvf-only/rejected 不得进入依赖引擎常量的玩法。${wv.warnings.slice(0, 3).join('；')}`,
        )
        return
      }
      if (wv) {
        for (const w of wv.warnings) console.warn(`[data-pvf] version: ${w}`)
      }
      this.setBootProgress(88, '正在解析 PVF 城镇、区域、职业与 NPC 目录…')
      await this.catalog.init()
      // t110（t96 §5 / t97 §6 / t109）：接 PVF 提示文案资源——`etc/etc.chn.str`（string.lst 表 4）的
      // `tutorial_text_6`（城镇底部引导条原文「请点击赛丽亚完成任务， 并接受奖励。」）与 `game_server_msg_133`
      // （清洗出「物品栏空间不足！」）；失败/缺失时保留默认文案，不影响启动。提示覆盖来自版本配置 `HINT_TEXT_OVERRIDES`。
      await this.loadHintTexts()
      // 线 B（t26 RV-05）：1:49 评级映射表从 PVF `etc/ranksysteminfo.etc` 读取（缺失/解析失败时保持 A12 默认表）。
      try {
        const rankText = await this.res.readPvfText('etc/ranksysteminfo.etc', false)
        if (rankText) {
          const cfg = parseA12RankConfig(rankText)
          setPlayResultRankConfig(cfg)
          console.log(`[rankConfig] 已从 PVF etc/ranksysteminfo.etc 接线：grades=[${cfg.grades.join(',')}] averages=${Object.keys(cfg.averages).length} bonuses=${cfg.bonuses.length}`)
        } else {
          console.warn('[rankConfig] PVF 中未找到 etc/ranksysteminfo.etc，沿用默认 A12 段位表')
        }
      } catch (err) {
        console.warn(`[rankConfig] 读取/解析 etc/ranksysteminfo.etc 失败，沿用默认 A12 段位表：${err instanceof Error ? err.message : String(err)}`)
      }

      this.setBootProgress(94, '正在按需加载核心界面精灵图集 (NPK Range + OPFS)…')
      await Promise.all([
        ...Object.values(UI_IMGS).map((im) => this.res.loadImg(im)),
        this.panels.preloadNavSprites(),
      ])

      // t121（t109 HINT-SYS-01）：启动公告迁入 `hints/systemMessages.ts` 表（经验值加成 / 暂时关闭金币寄售系统 — 既有自造、PC 未实测，待证）；
      //   「PVF 引擎就绪：…(OPFS 命中 … 次)」为调试句（PC 不存在）→ 不再进玩家系统栏，仅 console.info 诊断日志。
      for (const m of STARTUP_SYSTEM_MESSAGES) this.pushSystemMsg(m.text, m.r, m.g, m.b)
      console.info(`[t121] ${pvfReadyDiagText(this.res.pvfEntryCount, this.res.stats.cacheHits)}`)

      this.loadingOverlay.classList.add('hidden')
      this.enterLoginScreen()
      this.startMainLoop()
    } catch (err) {
      this.loadText.textContent = `初始化失败：${err instanceof Error ? err.message : String(err)}`
    }
  }

  /**
   * t110（t96 §5 / t97 §6 / t109）：从 PVF 读取提示文本并注入：
   *  - `etc/etc.chn.str`（表 4）`game_server_msg_133` 清洗出「物品栏空间不足！」→ errorText 的 1:46 背包满文案；
   *  - `etc/tutorialinfo.etc` `[text] 6 <4::tutorial_text_6>` → `etc/etc.chn.str`（表 4）`tutorial_text_6`
   *    → 城镇底部引导条（t97 实测「请点击赛丽亚完成任务， 并接受奖励。」）。
   * 缺失/失败 → 保留默认文案、引导条不显示（不抛错）；文案覆盖表来自 `hints/hintTexts.ts` 的版本配置。
   */
  private async loadHintTexts(): Promise<void> {
    try {
      const bagRaw = await this.catalog.getPvfString(4, 'game_server_msg_133')
      const bagFull = cleanPvfHintText(bagRaw, '物品栏空间不足')
      // t116（t109 HINT-ERR-07）：错误码→文案表 profile 化——profile `lineA.hintErrors`（ch12.lineA.json）为主，
      // hints/hintTexts.ts 的 TS 表为附加覆盖；两者都空 → 用 errorText 内置默认文案。
      const profileHints = this.physicsProfile.lineA.hintErrors ?? null
      const tsHints = hintTextOverridesForProfile(this.res.profileId)
      const overrides = profileHints || tsHints ? { ...(profileHints ?? {}), ...(tsHints ?? {}) } : null
      setHintRuntime({ pvfBagFull: bagFull || null, overrides })
      // t121（t109 HINT-ERR-06）：同一份 overrides 注入通用 kind/code 文案表（学习技能/任务完成/强化/分解/邮件/创建角色）。
      setGenericErrorOverrides(overrides)
      if (!bagFull) console.warn('[t110] PVF etc/etc.chn.str#game_server_msg_133 未读到「物品栏空间不足」句，保留默认文案')
    } catch (err) {
      console.warn(`[t110] 读取 PVF 提示文案失败（保留默认文案）：${err instanceof Error ? err.message : String(err)}`)
    }
    try {
      let text: string | null = null
      try {
        const infoTxt = await this.res.readPvfText('etc/tutorialinfo.etc', false)
        if (infoTxt) {
          const e6 = parseTutorialInfoTexts(infoTxt).find((e) => e.index === TOWN_GUIDE_TEXT_INDEX)
          if (e6?.ref) text = await this.catalog.getPvfString(e6.ref.table, e6.ref.key)
        }
      } catch (err) {
        console.warn(`[t110] 解析 etc/tutorialinfo.etc 失败：${err instanceof Error ? err.message : String(err)}`)
      }
      if (!text) text = await this.catalog.getPvfString(TOWN_GUIDE_TEXT_TABLE, TOWN_GUIDE_TEXT_KEY)
      this.guideBar = setTownGuideText(this.guideBar, cleanPvfHintText(text))
      if (!this.guideBar.text) console.warn('[t110] PVF 未读到引导条文本（tutorial_text_6），城镇引导条不显示')
    } catch (err) {
      console.warn(`[t110] 读取城镇引导条文本失败（不显示）：${err instanceof Error ? err.message : String(err)}`)
    }
    // t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 25 条图文提示（title/content 经表 4 `.str` 解析为真实中文；
    // 缺键保留原引用/图片路径）；显示时机 PC 未实测 → 最小闭环：首进城展示第 1 条、可下一条/关闭（见 hints/tutorialTips.ts）。
    try {
      const tipTxt = await this.res.readPvfText('etc/tutorialtip.etc', false)
      if (tipTxt) {
        const rawTips = parseTutorialTips(tipTxt)
        const keys = tutorialTipStrKeys(rawTips)
        const table = await this.catalog.getPvfStrings(4, keys)
        // 展示顺序：priority（A<B<C）→ level → no（t109 HINT-GUIDE-02 建议规则，PC 未实测 → 待证；见 orderTutorialTipViews）。
        this.tutorialTips = orderTutorialTipViews(
          buildTutorialTipViews(rawTips, (ref) => {
            const v = table.get(ref.key)
            return v === null || v === undefined ? undefined : v
          }),
        )
        if (this.tutorialTips.length > 0) {
          const img = this.tutorialTips[0].image
          if (img) {
            try {
              void this.res.loadImg(img).catch(() => undefined)
            } catch {
              /* 图片加载失败 → 仅文本（getFrame 返回 null 时不画图） */
            }
          }
        }
      } else {
        console.warn('[t116] PVF 未找到 etc/tutorialtip.etc → 图文提示不显示')
      }
    } catch (err) {
      console.warn(`[t116] 读取/解析 etc/tutorialtip.etc 失败（图文提示不显示）：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private setBootProgress(pct: number, msg: string): void {
    this.loadBar.style.width = `${Math.max(2, Math.min(100, pct))}%`
    this.loadText.textContent = msg
    this.topStatus.textContent = msg
  }

  /** 版本未识别 / pvf-only：停在加载遮罩显示拒绝原因，不进入登录与玩法（t41/R1-A6）。 */
  private showVersionReject(msg: string): void {
    this.setBootProgress(100, msg)
    this.loadText.textContent = msg
    this.loadingOverlay.classList.remove('hidden')
    this.topStatus.textContent = '版本未校准：已拒绝进入玩法'
    console.error(`[line-a] ${msg}`)
  }

  /**
   * 获取失败（/api/update/manifest 或 PVF 结构读取的网络/HTTP 错误，R2-A9）：与「未识别版本 rejected」区分——
   * 不写死拒绝结论，提示网络错误并给出重试按钮（重新加载页面重新获取指纹）。
   */
  private showVersionFetchError(msg: string): void {
    this.setBootProgress(100, msg)
    this.loadText.textContent = msg
    this.loadingOverlay.classList.remove('hidden')
    this.topStatus.textContent = '获取客户端清单失败：可重试'
    console.error(`[line-a] ${msg}`)
    if (!document.getElementById('version-retry-btn')) {
      const btn = document.createElement('button')
      btn.id = 'version-retry-btn'
      btn.textContent = '重试（重新获取清单与指纹）'
      btn.style.cssText = 'margin-top:10px;padding:6px 14px;cursor:pointer;border-radius:4px;border:1px solid #caa14a;background:#2a2318;color:#f2d58b;font-size:13px'
      btn.addEventListener('click', () => window.location.reload())
      this.loadText.parentElement?.appendChild(btn)
    }
  }

  private bindDomControls(): void {
    const unlockSound = async () => {
      await this.audio.unlock()
      // t137：只有成功解锁才显示「已开启」；unlock 内部已 try/catch 计数（失败保持 enabled=false，下次手势重试）
      if (this.audio.enabled) {
        this.audioMutedByUser = false
        this.btnAudio.textContent = '音效：已开启'
      } else {
        this.btnAudio.textContent = '音效：已静音'
      }
    }
    this.btnAudio.addEventListener('click', () => void unlockSound())
    // t137（AUD-BASE-01）：解锁不再只绑 btnAudio 与「canvas 第一次 mousedown」；
    // 任意用户手势（pointerdown/keydown 捕获阶段——覆盖登录/注册 DOM 按钮、Enter 键、纯键盘玩家）都尝试 unlock；
    // unlock 失败不置 enabled（可重试），由下一次手势再次触发；用户主动静音时不自动恢复。
    const tryGestureUnlock = () => {
      if (!this.audio.enabled && !this.audioMutedByUser) void unlockSound()
    }
    document.addEventListener('pointerdown', tryGestureUnlock, { capture: true, passive: true })
    document.addEventListener('keydown', tryGestureUnlock, { capture: true })

    this.btnTownMap.addEventListener('click', () => {
      if (this.screen === 'town') {
        this.panels.toggleTownMap(this.currentVillage)
      }
    })
    this.btnDebugTeleport.addEventListener('click', () => {
      if (this.screen === 'town') {
        this.debugTeleportOpen = !this.debugTeleportOpen
        this.townMapSelectedVillage = this.currentVillage
      }
    })
    this.btnCharSelect.addEventListener('click', () => {
      if (this.screen === 'town') this.requestReturnToCharSelect()
      else if (this.screen === 'dungeon_select') {
        this.client.sendLeaveDungeonSelect()
        this.screen = 'town'
        this.requestReturnToCharSelect()
      }
    })
    this.btnChSelect.addEventListener('click', () => {
      if (this.screen === 'charselect' || this.screen === 'town' || this.screen === 'dungeon_select') {
        this.panels.closeAllOverlays()
        this.client.close()
        void this.enterChannelSelect()
      }
    })

    const doLogin = async (isRegister: boolean) => {
      await unlockSound()
      const username = this.loginUser.value.trim()
      const password = this.loginPass.value
      this.loginError.classList.add('hidden')
      if (!username || !password) {
        this.showLoginError('请输入游戏账号与密码')
        return
      }
      try {
        if (isRegister) {
          const regResp = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          })
          const regJson = await regResp.json().catch(() => ({}))
          if (!regResp.ok || regJson.error) {
            throw new Error(regJson.error || regJson.message || `注册失败 (${regResp.status})`)
          }
        }
        const resp = await fetch('/api/launcher/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        })
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok || !data.ticket) {
          throw new Error(data.error || data.message || '账号或密码错误')
        }
        this.username = data.username || username
        this.ticket = data.ticket
        if (data.port) this.bridgePort = Number(data.port)
        this.loginOverlay.classList.add('hidden')
        await this.enterChannelSelect()
      } catch (e) {
        this.showLoginError(e instanceof Error ? e.message : String(e))
      }
    }

    document.getElementById('btn-login')!.addEventListener('click', () => void doLogin(false))
    document.getElementById('btn-register')!.addEventListener('click', () => void doLogin(true))
    this.loginPass.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void doLogin(false)
    })

    this.createNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        this.submitCreateCharacter()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        this.closeCreateNameModal()
      }
    })

    this.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        const msg = this.chatInput.value.trim()
        if (msg && (this.screen === 'town' || this.screen === 'dungeon') && this.client.connected) {
          this.client.sendChat(msg, this.chatTab === 1 ? 2 : 0)
        }
        this.chatInput.value = ''
        this.canvas.focus()
      } else if (e.key === 'Escape') {
        this.chatInput.blur()
        this.canvas.focus()
      }
    })
  }

  private showLoginError(msg: string): void {
    this.loginError.textContent = msg
    this.loginError.classList.remove('hidden')
  }

  private showToast(msg: string, durationTicks = 180): void {
    // t116（HINT-TOAST-01）：入队（FIFO，按 durationTicks 计时；同文案去重/上限可配，见 hints/toastQueue.ts）。
    this.toastQueue = enqueueToast(this.toastQueue, msg, durationTicks)
    this.statusToast = toastCurrentText(this.toastQueue)
    this.statusToastTimer = toastCurrentTicks(this.toastQueue)
  }

  private pushSystemMsg(text: string, r = 0.88, g = 0.78, b = 0.56): void {
    this.chatLogs.push({ box: 'sys', tab: 0, text, r, g, b })
    if (this.chatLogs.length > 150) this.chatLogs.shift()
  }

  private enterLoginScreen(): void {
    this.unmountProtocolUi()
    this.screen = 'login'
    this.panels?.closeAllOverlays()
    if (this.panels) this.panels.disconnectModalOpen = false
    this.debugTeleportOpen = false
    this.loginOverlay.classList.remove('hidden')
    this.chatInput.classList.add('hidden')
    this.createNameInput.classList.add('hidden')
    this.btnTownMap.classList.add('hidden')
    this.btnDebugTeleport.classList.add('hidden')
    this.btnCharSelect.classList.add('hidden')
    this.btnChSelect.classList.add('hidden')
    void this.audio.playBgmTag('M_CHARACTER_SELECT_NEW')
    this.loginPass.focus()
  }

  private async enterChannelSelect(): Promise<void> {
    this.screen = 'channel'
    this.panels?.closeAllOverlays()
    this.debugTeleportOpen = false
    this.loginOverlay.classList.add('hidden')
    this.chatInput.classList.remove('hidden')
    this.createNameInput.classList.add('hidden')
    this.btnTownMap.classList.add('hidden')
    this.btnDebugTeleport.classList.add('hidden')
    this.btnCharSelect.classList.add('hidden')
    this.btnChSelect.classList.add('hidden')
    void this.audio.playBgmTag('M_CHARACTER_SELECT_NEW')
    await this.refreshChannelList()
  }

  private async refreshChannelList(): Promise<void> {
    try {
      const list = await this.client.fetchChannels(this.bridgePort)
      this.channels = list
      if (this.selectedChannelIdx >= list.length) this.selectedChannelIdx = 0
      this.showToast(`已刷新频道列表（共 ${list.length} 个频道）`, 100)
    } catch (e) {
      this.showToast(e instanceof Error ? e.message : '频道列表获取失败', 180)
    }
  }

  private async connectSelectedChannel(): Promise<void> {
    const ch = this.channels[this.selectedChannelIdx]
    if (!ch) return
    try {
      this.activeChannel = ch
      this.showToast(`正在连接 ${ch.displayName}…`, 120)
      await this.client.connectChannel(ch.port)
    } catch (e) {
      this.showToast(e instanceof Error ? e.message : '连接频道失败', 180)
    }
  }

  private bindProtocolCallbacks(): void {
    this.client.callbacks = {
      onChannelKey: () => {
        this.client.login(this.username, this.ticket || this.loginPass.value)
      },
      onLoginResult: (ok) => {
        if (!ok) {
          this.showToast('频道登录票据已过期，请重新登录账号', 200)
          this.client.close()
          this.enterLoginScreen()
          return
        }
        this.client.getUserInfo(0, 2)
      },
      onRoster: (chars) => {
        this.roster = chars
        if (this.selectedCharIdx >= chars.length) {
          this.selectedCharIdx = Math.max(0, chars.length - 1)
        }
        this.rosterRigs.clear()
        for (const c of chars) {
          void this.catalog.getPaperdollRig(c.job, c.worn, true, c.growType).then((rig) => {
            this.rosterRigs.set(c.index, rig)
          })
        }
        this.screen = 'charselect'
        this.panels.closeAllOverlays()
        this.debugTeleportOpen = false
        this.btnChSelect.classList.remove('hidden')
        this.btnCharSelect.classList.add('hidden')
        this.btnTownMap.classList.add('hidden')
        this.btnDebugTeleport.classList.add('hidden')
        this.closeCreateNameModal()
        void this.audio.playBgmTag('M_CHARACTER_SELECT_NEW')
      },
      onCreateResult: (ok, code) => {
        if (ok) {
          this.closeCreateNameModal()
          this.showToast('角色创建成功！', 140)
        } else {
          // t121（t109 HINT-ERR-06 可选）：18 既有专门提示；其它码走通用 kind/code 表（未知码保底保留错误码）
          const msg = code === 18 ? '该角色名已存在，请换一个名字' : genericErrorText('char-create', code) ?? `创建失败（错误码 ${code}）`
          this.showToast(msg, 180)
        }
      },
      onDeleteResult: (ok) => {
        this.deleteConfirmOpen = false
        if (ok) {
          this.showToast('角色已删除', 120)
          this.client.getUserInfo(0, 2)
        } else {
          this.showToast('删除角色失败', 150)
        }
      },
      onReturnSelectResult: (ok) => {
        if (ok) {
          this.peers.clear()
          this.popupNpc = null
          this.dialogNpc = null
          this.debugTeleportOpen = false
          this.panels.closeAllOverlays()
          this.inventoryOpen = false
          this.skillWindowOpen = false
          this.slotDrag = null
          this.client.getUserInfo(0, 2)
        }
      },
      onSelectResult: (info) => {
        if (!info.ok) {
          this.showToast('进入游戏失败', 150)
          return
        }
        this.selfActorId = info.actorId
        this.fatigueUsed = info.fatigueUsed
        this.fatigueMax = info.fatigueMax || 156
        this.cera = info.cera
        this.pendingNewbieTutorial = info.newbie
        this.activeQuests = new Set(info.activeQuests)
        this.activeQuestSlots.clear()
        for (const qs of info.activeQuestSlots) {
          this.activeQuestSlots.set(qs.questId, qs)
        }
        if (info.activeQuests.length > 0) {
          void this.catalog.loadQuests(info.activeQuests)
        }
        this.peers.clear()
        this.bagItems.clear()
        this.avatarBagItems.clear()
        this.cargoItems.clear()
        this.wornSlots.clear()
        this.quickItems.clear()
        this.allSkillSlots.clear()
        this.quickSkills.clear()
        this.mailAttachments = []
        this.mailLetters = []
        this.popupNpc = null
        this.dialogNpc = null
        this.debugTeleportOpen = false
        this.panels.closeAllOverlays()
        this.inventoryOpen = false
        this.skillWindowOpen = false
        this.skillWinTabInitialized = false
        this.slotDrag = null

        const picked = this.roster[this.selectedCharIdx]
        if (picked) {
          this.selfName = picked.name
          this.selfJob = picked.job
          this.selfGrowType = picked.growType
          this.selfAwakening = picked.awakening
          this.selfLevel = picked.level
          this.syncWornEntries(picked.worn, false)
          void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, true, this.selfGrowType).then((rig) => {
            this.selfRig = rig
          })
          void this.tooltipEngine.loadAllJobSkills(this.selfJob).then((list) => {
            this.allJobSkills = list
          })
        }

        const town = this.catalog.towns.get(info.village) ?? this.catalog.towns.get(1)!
        this.screen = 'town'
        this.btnTownMap.classList.remove('hidden')
        this.btnDebugTeleport.classList.remove('hidden')
        this.btnCharSelect.classList.remove('hidden')
        this.btnChSelect.classList.remove('hidden')
        // t22 协议 UI：每次进入城镇重新挂载（init 幂等：先还原旧包装/复位 state 再包装回调）。
        this.mountProtocolUi()
        void this.switchTownMapLocal(town.village, town.gateAreaId, town.gateX, town.gateY, false)
      },
      onActorLook: (look: ActorLook) => {
        if (look.actorId === this.selfActorId) {
          const prevJob = this.selfJob
          this.selfName = look.name
          this.selfJob = look.job
          this.selfGrowType = look.growType
          this.selfAwakening = look.awakening
          this.selfLevel = look.level
          this.syncWornEntries(look.worn, false)
          void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, true, this.selfGrowType).then((rig) => {
            this.selfRig = rig
          })
          if (prevJob !== this.selfJob || this.allJobSkills.length === 0) {
            void this.tooltipEngine.loadAllJobSkills(this.selfJob).then((list) => {
              this.allJobSkills = list
            })
          }
        } else {
          let peer = this.peers.get(look.actorId)
          if (!peer) {
            peer = {
              actorId: look.actorId,
              x: 450,
              y: 250,
              targetX: 450,
              targetY: 250,
              dir: 5,
              movingTicks: 0,
              name: look.name,
              job: look.job,
              growType: look.growType,
              awakening: look.awakening,
              level: look.level,
              worn: look.worn,
            }
            this.peers.set(look.actorId, peer)
          } else {
            peer.name = look.name
            peer.job = look.job
            peer.growType = look.growType
            peer.awakening = look.awakening
            peer.level = look.level
            peer.worn = look.worn
          }
          const targetPeer = peer
          void this.catalog.getPaperdollRig(look.job, look.worn, true, look.growType).then((rig) => {
            targetPeer.rig = rig
          })
        }
      },
      onSelfStats: (st) => {
        this.selfStats = st
        this.exp = st.exp
        this.stamina = st.stamina
        this.hpMax = Math.max(1, st.hpMax)
        this.mpMax = Math.max(1, st.mpMax)
        if (this.screen !== 'dungeon') {
          this.hpCur = this.hpMax
          this.mpCur = this.mpMax
        } else {
          this.hpCur = Math.min(this.hpMax, Math.max(1, this.hpCur))
          this.mpCur = Math.min(this.mpMax, Math.max(0, this.mpCur))
        }
        if (st.invLimit > 0) this.invLimitGrams = st.invLimit
        if (st.weight >= 0) this.invWeightGrams = st.weight
        if (st.moveSpeed > 20) this.selfMoveSpeed = st.moveSpeed
        // t49：攻速/施放按千分比原值存（0/非法 → 不覆盖，保持未收到状态由 boot 回退 1000 并告警）
        if (st.attackSpeed > 0) this.selfAttackSpeed = st.attackSpeed
        if (st.castSpeed > 0) this.selfCastSpeed = st.castSpeed
        if (st.wornDetailed.length > 0) {
          this.syncWornEntries(st.wornDetailed, true)
          void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, true, this.selfGrowType).then((rig) => {
            this.selfRig = rig
          })
        }
      },
      onBagItems: (tab, rows: BagItemRow[], isDelta: boolean, capacity?: number) => {
        if (tab === 0) {
          if (!isDelta) {
            this.bagItems.clear()
            this.quickItems.clear()
          }
          for (const r of rows) {
            if (r.slot === 0 && r.itemId === 0) {
              this.gold = r.count
              continue
            }
            if (r.slot === 1) {
              this.coins = r.count
              continue
            }
            if (r.slot >= 3 && r.slot <= 168) {
              if (r.itemId <= 0 || (r.slot <= 8 && r.count <= 0)) {
                this.bagItems.delete(r.slot)
                if (r.slot <= 8) this.quickItems.delete(r.slot)
              } else {
                const cell: BagCellEntry = {
                  slot: r.slot,
                  itemId: r.itemId,
                  count: r.count,
                  upgrade: r.upgrade,
                  durability: r.durability,
                  seal: r.seal,
                  enchant: r.enchant,
                  icon: null,
                }
                this.bagItems.set(r.slot, cell)
                void this.tooltipEngine.loadItem(r.itemId).then(() => {
                  if (r.slot >= 3 && r.slot <= 8) this.syncQuickItemsFromBag()
                })
                void this.catalog.getItemIcon(r.itemId).then((ic) => {
                  cell.icon = ic
                  if (r.slot >= 3 && r.slot <= 8) this.syncQuickItemsFromBag()
                })
              }
            }
          }
          this.syncQuickItemsFromBag()
          this.recomputeBagWeight()
        } else if (tab === 1) {
          if (!isDelta) this.avatarBagItems.clear()
          for (const r of rows) {
            if (r.slot < 0 || r.slot > 104) continue
            if (r.itemId <= 0) {
              this.avatarBagItems.delete(r.slot)
            } else {
              const cell: BagCellEntry = {
                slot: r.slot,
                itemId: r.itemId,
                count: r.count, // remaining seconds (0 = permanent)
                upgrade: r.upgrade,
                durability: r.durability,
                seal: r.seal,
                enchant: r.enchant,
                icon: null,
              }
              this.avatarBagItems.set(r.slot, cell)
              void this.tooltipEngine.loadItem(r.itemId)
              void this.catalog.getItemIcon(r.itemId).then((ic) => {
                cell.icon = ic
              })
            }
          }
        } else if (tab === 2) {
          // Personal Safe / Storage (`wire = 2`)
          if (capacity !== undefined && capacity > 0) this.cargoCapacity = capacity
          if (!isDelta) this.cargoItems.clear()
          for (const r of rows) {
            if (r.slot < 0 || r.slot >= 120) continue
            if (r.itemId <= 0) {
              this.cargoItems.delete(r.slot)
            } else {
              const cell: BagCellEntry = {
                slot: r.slot,
                itemId: r.itemId,
                count: r.count,
                upgrade: r.upgrade,
                durability: r.durability,
                seal: r.seal,
                enchant: r.enchant,
                icon: null,
              }
              this.cargoItems.set(r.slot, cell)
              void this.tooltipEngine.loadItem(r.itemId)
              void this.catalog.getItemIcon(r.itemId).then((ic) => {
                cell.icon = ic
              })
            }
          }
        }
      },
      onItemMoved: (res) => {
        if (!res.ok) {
          this.showToast('物品无法移动到目标栏位', 110)
          return
        }
        this.applyLocalItemMove(res.srcWire, res.srcSlot, res.dstWire, res.dstSlot, res.count)
      },
      onStackableUsed: (ok, slot, wire) => {
        // t62（B-06，P0）：1:47 是成功权威——失败不应用/无需回滚（发送时未预加 HP/MP，dungeonEngine 已改为只发请求）；
        // 成功才按 PVF stackable 数值恢复 HP/MP 并扣 1 个；PVF 数值未就绪/缺失 → 显式回退 35% + 告警（warnOnce）。
        // 城镇路径（onRightClickBagSlot）同样只有成功 ack 才应用（服务端决定城镇是否可用/冷却），本地不再预加。
        if (!ok) {
          // t116（t109 HINT-ERR-05）：按回调第三参 wire 分类（a12Client 丢弃了错误码 19、传出的是第三字节 wire 空间号；
          // 1_47_USE_STACKABLE.js 失败恒 {0,19,wire} → wire=0 主背包常态=规则失败；其它 wire → 通用失败，避免所有失败同一句）。
          this.showToast(useStackableTextForWire(false, wire) ?? '该消耗品当前无法使用（仅限特定场景或冷却中）', 130)
          return
        }
        const cur = this.bagItems.get(slot)
        if (!cur) return
        const values: ConsumableEffectValues | null = this.resolveConsumableValues(cur.itemId)
        const res = resolveStackableAck({
          ok: true,
          count: cur.count,
          hpCur: this.hpCur,
          hpMax: this.hpMax,
          mpCur: this.mpCur,
          mpMax: this.mpMax,
          values,
        })
        // E-13：冷却/限制字段只做诊断消费（不拦截；语义未实证 → 服务端 1:47 权威判定；A12 stackable 无地图限制字段）。
        const gateWarns = describeStackableGates(values ? this.catalog.peekStackable(cur.itemId) : null)
        for (const w of [...gateWarns, ...res.warnings]) {
          if (this.stackableWarned.has(w)) continue
          this.stackableWarned.add(w)
          console.warn(w)
        }
        if (!res.applied) return
        // t68（BF-R4-04，low）：applied===true 即写回（res.hpCur/mpCur 已 clamp）——旧门控 `healHp>0 || healMp>0`
        // 会把「只扣减/零恢复」的写回丢弃（如仅 mpFlat=-1100：healMp<0 时 MP 未写回但数量仍扣 1）。
        // 飘字仅在正向且实际变化时输出（下降/零变化不飘浮字），由纯函数 resolveStackableWriteback 计算。
        const wb = resolveStackableWriteback({
          applied: res.applied,
          hpCur: this.hpCur,
          mpCur: this.mpCur,
          hpMax: this.hpMax,
          mpMax: this.mpMax,
          resHpCur: res.hpCur,
          resMpCur: res.mpCur,
        })
        if (wb.changed) {
          this.hpCur = wb.hpCur
          this.mpCur = wb.mpCur
        }
        if (wb.floatHp > 0 || wb.floatMp > 0) this.dungeon.pushHealFloatText(wb.floatHp, wb.floatMp)
        if (res.countAfter > 0) {
          cur.count = res.countAfter
          const q = this.quickItems.get(slot)
          if (q) q.count = cur.count
        } else {
          this.bagItems.delete(slot)
          this.quickItems.delete(slot)
        }
        this.recomputeBagWeight()
      },
      onSkills: (sp, skills: SkillSlotRow[]) => {
        this.sp = sp
        this.allSkillSlots.clear()
        this.quickSkills.clear()
        for (const sk of skills) {
          if (sk.skillId <= 0 || sk.level <= 0) continue
          if ((sk.slot >= 0 && sk.slot < 204) || (sk.slot >= 216 && sk.slot < 222)) {
            const entry = { slot: sk.slot, skillId: sk.skillId, level: sk.level, icon: null as IconRef | null }
            this.allSkillSlots.set(sk.slot, entry)
            if ((sk.slot >= 0 && sk.slot < 6) || (sk.slot >= 216 && sk.slot < 222)) {
              this.quickSkills.set(sk.slot, entry)
            }
            void this.tooltipEngine.loadSkill(this.selfJob, sk.skillId)
            void this.catalog.getSkillIcon(this.selfJob, sk.skillId).then((ic) => {
              entry.icon = ic
            })
          }
        }
      },
      onSkillSlotChanged: (ok, slotA, slotB) => {
        if (!ok) {
          this.showToast('技能栏位移动失败', 110)
          return
        }
        this.swapSkillSlotsLocal(slotA, slotB)
      },
      onSkillLearned: (res) => {
        if (!res.ok) {
          // t121（t109 HINT-ERR-06 可选）：0x12(18)/0x15(21)/0x16(22) 已知码可读中文；未知码保底带错误码（BUY_SKILL @desc / skills.js）
          this.showToast(genericErrorText('learn-skill', res.error) ?? `学习技能失败（错误码 ${res.error}）`, 130)
          return
        }
        this.sp = res.sp
        if (res.skillId > 0 && res.slot < 255) {
          const existing = this.allSkillSlots.get(res.slot)
          if (existing) {
            existing.skillId = res.skillId
            existing.level = res.level
          } else {
            const entry = { slot: res.slot, skillId: res.skillId, level: res.level, icon: null as IconRef | null }
            this.allSkillSlots.set(res.slot, entry)
            if (this.isSkillHotkeySlot(res.slot)) this.quickSkills.set(res.slot, entry)
            void this.catalog.getSkillIcon(this.selfJob, res.skillId).then((ic) => {
              entry.icon = ic
            })
          }
          const det = this.tooltipEngine.peekSkill(this.selfJob, res.skillId)
          this.showToast(`已学习 [${det?.name ?? '技能#' + res.skillId}] → Lv.${res.level}`, 120)
        }
      },
      onAcceptableQuests: (qids) => {
        this.acceptableQuests = new Set(qids)
        if (qids.length > 0) void this.catalog.loadQuests(qids)
      },
      onQuestAccepted: (questId, trigger, given) => {
        this.acceptableQuests.delete(questId)
        this.activeQuests.add(questId)
        this.activeQuestSlots.set(questId, { questId, trigger })
        void this.catalog.loadQuest(questId)
        for (const g of given) {
          if (g.itemId > 0 && g.slot >= 3) {
            const cell: BagCellEntry = {
              slot: g.slot,
              itemId: g.itemId,
              count: g.count,
              upgrade: 0,
              durability: 0,
              seal: 0,
              enchant: 0,
              icon: null,
            }
            this.bagItems.set(g.slot, cell)
            void this.tooltipEngine.loadItem(g.itemId)
            void this.catalog.getItemIcon(g.itemId).then((ic) => { cell.icon = ic })
          }
        }
        const q = this.catalog.peekQuest(questId)
        this.showToast(`已接受任务：${q?.name ?? '#' + questId}`, 130)
        this.panels.questTab = 0
        this.panels.selectedQuestId = questId
      },
      onQuestAbandoned: (questId) => {
        this.activeQuests.delete(questId)
        this.activeQuestSlots.delete(questId)
        this.acceptableQuests.add(questId)
        this.showToast('已放弃该任务', 110)
      },
      onQuestTriggerUpdated: (questId, trigger) => {
        if (this.activeQuestSlots.has(questId)) {
          this.activeQuestSlots.set(questId, { questId, trigger })
        } else {
          this.activeQuests.add(questId)
          this.activeQuestSlots.set(questId, { questId, trigger })
        }
      },
      onQuestFinished: (res) => {
        if (!res.ok) {
          // t121（t109 HINT-ERR-06 可选）：0x13(19) 未满足完成条件/未接取/材料不足；未知码保底带错误码（quests.js completeCore）
          this.showToast(genericErrorText('quest-finish', res.error) ?? `任务尚未满足完成条件（错误码 ${res.error}）`, 140)
          return
        }
        const q = this.catalog.peekQuest(res.questId)
        this.activeQuests.delete(res.questId)
        this.activeQuestSlots.delete(res.questId)
        if (res.exp > 0) this.exp = res.exp
        for (const c of res.consumed) {
          if (c.count <= 0) this.bagItems.delete(c.slot)
          else {
            const cur = this.bagItems.get(c.slot)
            if (cur) cur.count = c.count
          }
        }
        for (const rw of res.rewards) {
          if (rw.itemId > 0 && rw.slot >= 3) {
            const cell: BagCellEntry = {
              slot: rw.slot,
              itemId: rw.itemId,
              count: rw.count,
              upgrade: rw.upgrade,
              durability: rw.durability,
              seal: 0,
              enchant: 0,
              icon: null,
            }
            this.bagItems.set(rw.slot, cell)
            void this.tooltipEngine.loadItem(rw.itemId)
            void this.catalog.getItemIcon(rw.itemId).then((ic) => { cell.icon = ic })
          }
        }
        this.syncQuickItemsFromBag()
        this.recomputeBagWeight()
        // Refresh character look & stats so Job Advancement (转职) & Awakening (觉醒) take effect immediately!
        this.client.getUserInfo(this.selfActorId, 0)
        this.client.getUserInfo(this.selfActorId, 1)
        this.showToast(`已完成任务：${q?.name ?? '#' + res.questId}！`, 150)
      },
      onShopBought: (res) => {
        if (!res.ok) {
          // t110：1:21 错误码映射（shop.js：10 金币不足 / 17 无法购买 / 18 背包满）
          this.showToast(buyItemText(false, res.error) ?? `购买失败 (错误码 ${res.error})`, 140)
          return
        }
        this.gold = res.gold
        this.winPoint = res.winPoint
        this.cera = res.cera
        if (res.itemId > 0 && res.slot >= 3) {
          const cell: BagCellEntry = {
            slot: res.slot,
            itemId: res.itemId,
            count: res.count,
            upgrade: 0,
            durability: this.tooltipEngine.peekItem(res.itemId)?.maxDurability ?? 0,
            seal: 0,
            enchant: 0,
            icon: null,
          }
          this.bagItems.set(res.slot, cell)
          void this.tooltipEngine.loadItem(res.itemId)
          void this.catalog.getItemIcon(res.itemId).then((ic) => {
            cell.icon = ic
            this.syncQuickItemsFromBag()
          })
          this.syncQuickItemsFromBag()
          this.recomputeBagWeight()
        }
        const det = this.tooltipEngine.peekItem(res.itemId)
        this.showToast(`已购买 [${det?.name ?? '#' + res.itemId}]`, 110)
      },
      onShopSold: (res) => {
        if (!res.ok) {
          // t110：1:24 错误码映射（shop.js：1 无效/锁定、23 任务物品不可出售）
          this.showToast(sellItemText(false, res.error) ?? `出售失败 (错误码 ${res.error})`, 120)
          return
        }
        this.gold = res.gold
        if (res.wire === 0) {
          if (res.count <= 0) this.bagItems.delete(res.slot)
          else {
            const cur = this.bagItems.get(res.slot)
            if (cur) cur.count = res.count
          }
          this.syncQuickItemsFromBag()
          this.recomputeBagWeight()
        }
        this.showToast('已出售物品', 100)
      },
      onEquipRepaired: (res) => {
        if (!res.ok) return
        this.gold = res.gold
        if (res.wire === 3) {
          const wn = this.wornSlots.get(res.slot)
          if (wn) {
            const det = this.tooltipEngine.peekItem(wn.itemId)
            wn.durability = det?.maxDurability ?? wn.durability
          }
        }
        this.showToast('装备耐久度已全部修复', 110)
      },
      onStaminaRecovered: (ok, gold) => {
        if (!ok) {
          this.showToast('当前无需恢复虚弱或金币不足', 120)
          return
        }
        this.gold = gold
        this.stamina = 100
        this.showToast('已恢复全部虚弱状态！', 130)
      },
      onEquipUpgraded: (res) => {
        if (!res.ok) {
          // t121（t109 HINT-ERR-06 可选）：17/19/4/199/22/23/13/10/7 按 lib/upgrade.js 语义；未知码保底带错误码
          this.panels.lastActionBanner = genericErrorText('upgrade', res.error) ?? `强化失败（错误码 ${res.error}）`
          return
        }
        if (res.matLeft <= 0) this.bagItems.delete(res.matSlot)
        else {
          const mat = this.bagItems.get(res.matSlot)
          if (mat) mat.count = res.matLeft
        }
        const eq = this.bagItems.get(res.slot)
        if (res.result === 3) {
          this.bagItems.delete(res.slot)
          this.panels.selectedEquipBagSlot = -1
          this.panels.lastActionBanner = `强化 +${res.before} 碎裂！获得了小晶块补偿`
        } else {
          if (eq) eq.upgrade = res.after
          const tag = res.result === 0 ? '强化成功！' : res.result === 1 ? '强化失败（等级保持）' : '强化失败（等级下降）'
          this.panels.lastActionBanner = `${tag}  +${res.before} → +${res.after}`
        }
        this.showToast(this.panels.lastActionBanner, 140)
      },
      onEquipDisjointed: (res) => {
        if (!res.ok) {
          // t121（t109 HINT-ERR-06 可选）：23/17/4 按 lib/disjoint.js 语义；未知码保底带错误码
          this.panels.lastActionBanner = genericErrorText('disjoint', res.error) ?? `分解失败（错误码 ${res.error}）`
          return
        }
        this.bagItems.delete(res.slot)
        this.panels.selectedEquipBagSlot = -1
        for (const y of res.yields) {
          const cell: BagCellEntry = {
            slot: y.slot,
            itemId: y.itemId,
            count: y.count,
            upgrade: 0,
            durability: 0,
            seal: 0,
            enchant: 0,
            icon: null,
          }
          this.bagItems.set(y.slot, cell)
          void this.tooltipEngine.loadItem(y.itemId)
          void this.catalog.getItemIcon(y.itemId).then((ic) => { cell.icon = ic })
        }
        this.panels.lastActionBanner = `分解成功！获得 ${res.yields.length} 种晶块产物`
        this.showToast(this.panels.lastActionBanner, 130)
      },
      onItemCompounded: (res) => {
        if (!res.ok) {
          // t110：1:27 错误码映射（compound.js：4 背包满 / 10 金币、材料或技能不足 / 17 无效）
          this.panels.lastActionBanner = compoundText(false, res.error) ?? `生产失败 (错误码 ${res.error})`
          this.showToast(this.panels.lastActionBanner, 130)
          return
        }
        this.panels.lastActionBanner = '生产成功！新物品已放入背包'
        this.showToast(this.panels.lastActionBanner, 140)
      },
      onMailList: (atts, lets, append) => {
        if (!append) {
          this.mailAttachments = atts
          this.mailLetters = lets
        } else {
          this.mailAttachments.push(...atts)
          this.mailLetters.push(...lets)
        }
        for (const a of atts) {
          if (a.itemId > 0) {
            void this.tooltipEngine.loadItem(a.itemId)
            void this.catalog.getItemIcon(a.itemId)
          }
        }
      },
      onMailboxOpened: (ok) => {
        if (this.pendingOpenMailbox) {
          this.pendingOpenMailbox = false
          if (ok) {
            this.panels.openMailboxPanel()
          } else {
            this.showToast('打开邮件箱失败', 120)
          }
        }
      },
      onMailExtracted: (ok, mailId) => {
        if (!ok) {
          this.showToast('领取邮件附件失败（背包可能已满）', 130)
          return
        }
        this.mailAttachments = this.mailAttachments.filter((a) => a.mailId !== mailId)
        this.showToast('已领取邮件附件与金币！', 120)
      },
      onMailStatChanged: (ok, mailId, action) => {
        if (!ok) return
        if (action === 0) {
          this.mailLetters = this.mailLetters.filter((l) => l.mailId !== mailId)
          this.showToast('已删除信件', 100)
        }
      },
      onMailSent: (ok, err) => {
        if (!ok) {
          // t121（t109 HINT-ERR-06 可选）：19/7/23/10/17 按 lib/mail.js send 语义；未知码保底带错误码
          this.showToast(genericErrorText('mail-send', err) ?? `发送邮件失败（错误码 ${err}）`, 150)
          return
        }
        this.panels.clearMailComposeInputs()
        this.panels.mailTab = 0
        this.panels.syncDomInputsVisibility()
        this.client.sendMailboxOpen()
        this.showToast('邮件发送成功！', 130)
      },
      onNewMailCount: (cnt) => {
    if (cnt > 0) this.pushSystemMsg(unreadMailSystemText(cnt), 0.55, 0.92, 1.0)
      },
      onDungeonClearList: (unlocked) => {
        this.dungeon.unlockedDungeons = unlocked
      },
      onDungeonSelectEntered: () => {
        if (this.screen === 'dungeon') {
          this.screen = 'dungeon_select'
          this.panels.closeAllOverlays()
          void this.dungeon.openDungeonSelect(this.currentVillage, this.dungeon.currentWorldMapId, this.activeQuests)
        }
      },
      // t35 RV-06（t20 接线）：1:15 回包首字节恒 0（非成功标志），第二字节为结果码：
      // 0x15 = 成功进入地下城选择（随后 0:27 触发 onDungeonSelectEntered 打开选择界面）；0x16 = 疲劳不足（onDungeonEntered 已提示）。
      onStartGameResult: (code) => {
        if (code === 0x16) return // onDungeonEntered(false, 0x16) 已给出疲劳不足提示
        if (code !== 0x15) this.showToast(`进入副本请求失败（结果码 0x${code.toString(16)}）`, 150)
      },
      onDungeonEntered: (ok, err) => {
        if (!ok) {
          // t110（t96 §5.2/§5.3）：1:15/1:16 失败文案（0x16 疲劳不足 → 明确中文；PVF 无专门错误 key，属说明性文案）
          this.showToast(dungeonEnterText(false, err) ?? `进入地下城失败 (错误码 ${err})`, 150)
        }
      },
      onDungeonInfo: (info) => {
        this.panels.closeAllOverlays()
        this.debugTeleportOpen = false
        this.popupNpc = null
        this.dialogNpc = null
        this.inventoryOpen = false
        this.skillWindowOpen = false
        this.screen = 'dungeon'
        this.hpCur = this.hpMax
        this.mpCur = this.mpMax
        this.dungeon.onDungeonInfo(info)
      },
      onDungeonRoom: (room) => {
        this.screen = 'dungeon'
        // 线 A（R2-A3）：进入副本时预载普攻三段 .atk（与房间加载并行），关闭首击异步回退窗口。
        const pctx = this.buildDungeonPlayerContext()
        void this.dungeon.onDungeonRoom(room, this.selfLevel)
        void this.dungeon.preloadBasicAttackAtks(pctx)
      },
      // D1/ROOM-02：0:29 重访精简包（8 字节 mode=0）→ 恢复该房间本地快照，只更新坐标/相机（不调 loadDungeonRoomMap(0)）。
      onDungeonRoomRevisit: (room) => {
        this.screen = 'dungeon'
        this.dungeon.onDungeonRoomRevisit(room)
      },
      onDungeonPlayStart: () => {
        this.dungeon.playStarted = true
      },
      onMonsterDied: (objId, drops) => {
        this.dungeon.onMonsterDiedPacket(objId, drops)
      },
      onItemPickedUp: (objId, actorId, isGold, goldAmount) => {
        // t103（t96 §2.1）：0:39 带 actorId（a12Client.ts:1552-1556）→ 透传 selfActorId/selfRig；
        // 仅 actorId===selfActorId 时在 dungeonEngine 播放一次 GetItem.ani 拾取动作（150/200ms；队友拾取不播）。
        this.dungeon.onItemPickedUpPacket(objId, isGold, goldAmount, actorId, this.selfActorId, this.selfRig)
      },
      // t98（GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04）：1:46 GET_ITEM 失败回包（drops.js:1078-1084 背包满 {0,4}）
      // 原先未注册 → 失败静默且 pickedSent 不复位（掉落物永久不可再拾）。失败：toast 中文+错误码 + 复位最近在途拾取。
      onGetItemResult: (ok, err) => {
        // 成功由 0:39 onItemPickedUp / 0:14 处理，无需提示；失败：toast 中文+错误码 + 复位最近在途拾取的 pickedSent。
        const fb = protocolFeedback('get-item', ok, err)
        if (fb.toast) this.showToast(fb.toast, PROTOCOL_FAIL_TOAST_TICKS)
        if (fb.resetPickup) this.dungeon.resetPickup()
      },
      // t98（GAP-UI-02 / GAP-PORTAL-04）：1:48 MOVE_MAP 失败回包（dungeon.js:1640 不相邻/不存在 {0,19}；tower.js:351 {0,22}）。
      // 失败：toast 中文+错误码 + 清门冷却（onMoveMapFailed，允许立即重试）；成功忽略（0:29 由 onDungeonRoom 处理）。
      onMoveMapResult: (ok, err) => {
        // 成功忽略（0:29 由 onDungeonRoom 处理）；失败：toast 中文+错误码 + 清门冷却并设「须离开门区才重试」守卫。
        const fb = protocolFeedback('move-map', ok, err)
        if (fb.toast) this.showToast(fb.toast, PROTOCOL_FAIL_TOAST_TICKS)
        if (fb.clearMoveMapWait) this.dungeon.onMoveMapFailed()
      },
      // t98（GAP-UI-02）：1:50 DROP_ITEM 失败回包（drops.js:1139/1150 {0,0}）；成功不额外提示。
      onDropItemResult: (ok, err) => {
        const fb = protocolFeedback('drop-item', ok, err)
        if (fb.toast) this.showToast(fb.toast, PROTOCOL_FAIL_TOAST_TICKS)
      },
      // t98：0:40 DROP_ITEM 下行通知（drops.js:1174-1193 丢弃成功后的「落地」广播，非失败回包）→ 不提示（地面掉落展示属后续 GAP-PICK）。
      onDropItem: () => {},
      onBossDiedRankReq: () => {
        this.dungeon.onBossDiedRankReq()
      },
      onDungeonClearReward: (info) => {
        this.dungeon.onDungeonClearReward(info)
      },
      onCardState: (st) => {
        this.dungeon.onCardState(st)
      },
      onCharacterLiveState: (actorId, alive) => {
        if (actorId === this.selfActorId) {
          this.dungeon.onCharacterLiveState(alive, this.buildDungeonPlayerContext())
        }
      },
      onCoinUsed: (ok, _actorId, err) => {
        if (ok) {
          this.coins = Math.max(0, this.coins - 1)
          this.dungeon.onCharacterLiveState(true, this.buildDungeonPlayerContext())
          this.showToast('已使用复活币复活！', 120)
        } else {
          // t110：1:44 错误码映射（2 无复活币 / 19 不在副本或未死亡；1_44_USE_COIN.js @desc）
          this.showToast(useCoinText(false, err) ?? '复活币不足或无法复活', 120)
        }
      },
      onUnlockInput: () => {
        if (this.pendingNewbieTutorial) {
          this.pendingNewbieTutorial = false
          // New character first entry: automatically enter Tutorial Dungeon #10000 (营救赛丽亚)!
          this.showToast('首次进入阿拉德：正在进入新手引导地下城 [营救赛丽亚]…', 150)
          this.client.sendSelectDungeon(10000, 0, 0)
        }
      },
      onUnexpectedDisconnect: (reason) => {
        this.pendingOpenMailbox = false
        this.slotDrag = null
        this.unmountProtocolUi()
        this.panels.disconnectMessage = reason || '网络连接中断'
        this.panels.disconnectModalOpen = true
        this.panels.syncDomInputsVisibility()
      },
      onAreaUsers: (village, area, users) => {
        if (this.screen === 'dungeon' || this.screen === 'dungeon_select') {
          this.screen = 'town'
          this.btnTownMap.classList.remove('hidden')
          this.btnDebugTeleport.classList.remove('hidden')
        }
        const activeIds = new Set<number>()
        for (const u of users) {
          if (u.actorId === this.selfActorId) {
            void this.switchTownMapLocal(village, area, u.x, u.y, u.dir === 3)
          } else {
            activeIds.add(u.actorId)
            let p = this.peers.get(u.actorId)
            if (!p) {
              p = {
                actorId: u.actorId,
                x: u.x,
                y: u.y,
                targetX: u.x,
                targetY: u.y,
                dir: u.dir,
                movingTicks: 0,
                name: `冒险家#${u.actorId}`,
                job: 0,
                growType: 0,
                awakening: 0,
                level: 1,
                worn: [],
              }
              this.peers.set(u.actorId, p)
              this.client.getUserInfo(u.actorId, 0)
            } else {
              p.x = u.x; p.y = u.y; p.targetX = u.x; p.targetY = u.y; p.dir = u.dir
            }
          }
        }
        // Prune peers not in this room
        for (const id of Array.from(this.peers.keys())) {
          if (!activeIds.has(id)) this.peers.delete(id)
        }
      },
      onUserArea: (u) => {
        if (u.actorId === this.selfActorId) return
        if (u.village !== this.currentVillage || u.area !== this.currentArea) {
          this.peers.delete(u.actorId)
          return
        }
        let p = this.peers.get(u.actorId)
        if (!p) {
          p = {
            actorId: u.actorId,
            x: u.x,
            y: u.y,
            targetX: u.x,
            targetY: u.y,
            dir: u.dir,
            movingTicks: 0,
            name: `冒险家#${u.actorId}`,
            job: 0,
            growType: 0,
            awakening: 0,
            level: 1,
            worn: [],
          }
          this.peers.set(u.actorId, p)
          this.client.getUserInfo(u.actorId, 0)
        } else {
          p.x = u.x; p.y = u.y; p.targetX = u.x; p.targetY = u.y; p.dir = u.dir
        }
      },
      onUserMove: (actorId, x, y, dir) => {
        if (actorId === this.selfActorId) return
        const p = this.peers.get(actorId)
        if (p) {
          p.targetX = x
          p.targetY = y
          p.dir = dir
          p.movingTicks = 18
        }
      },
      onUserLeave: (actorId) => {
        this.peers.delete(actorId)
      },
      onChat: (msg) => {
        // t112（t109 HINT-SYS-02）：按 PVF `etc/chatsystem.etc` 的消息类型枚举分类
        //   （旧代码把 3 区域 / 7 好友当喇叭、6 公会当系统——与 chatsystem.etc 不符）。
        const sender = resolveChatSender(msg.actorId, this.selfActorId, this.selfName, this.peers.get(msg.actorId)?.name)
        const route = classifyChatMessage(msg.type, msg.actorId)
        if (route.box === 'sys') {
          this.pushSystemMsg(msg.text, 0.96, 0.82, 0.45)
        } else if (route.box === 'horn') {
          this.chatLogs.push({ box: 'horn', tab: 0, text: formatChatLine(sender, msg.text), r: 1.0, g: 0.86, b: 0.32 })
        } else {
          this.chatLogs.push({ box: 'chat', tab: route.tab, text: formatChatLine(sender, msg.text), r: 0.92, g: 0.92, b: 0.92 })
        }
        if (this.chatLogs.length > 150) this.chatLogs.shift()
      },
      // t112（t109 HINT-SYS-03）：0:130 喇叭 → 现有喇叭栏（horn）。social.js megaphone：u8 type + u8 channel + u16 actor + 名字 + 文本。
      //   PC 喇叭频道标注/颜色未实测 → 沿用现有 horn 栏 `名字 : 文本` 金色行（样式如实标「未实测」）。
      onMegaphone: (m) => {
        this.chatLogs.push({ box: 'horn', tab: 0, text: formatMegaphoneLine(m.name, m.text), r: 1.0, g: 0.86, b: 0.32 })
        if (this.chatLogs.length > 150) this.chatLogs.shift()
      },
      // t112（t109 HINT-SYS-04）：0:65 私聊/公会/师徒 → 按类型进悄悄话/公会/师徒 tab；失败回执（error=1 不在线 / 77 被拉黑）→ 系统栏。
      onWhisper: (m) => {
        const w = describeWhisper(m)
        if (w.box === 'sys') {
          this.pushSystemMsg(w.text, 0.96, 0.82, 0.45)
        } else {
          this.chatLogs.push({ box: 'chat', tab: w.tab, text: w.text, r: 0.92, g: 0.92, b: 0.92 })
          if (this.chatLogs.length > 150) this.chatLogs.shift()
        }
      },
      onFatigue: (used, max) => {
        this.fatigueUsed = used
        this.fatigueMax = max || 156
      },
      onStamina: (stamina) => {
        this.stamina = stamina
      },
      onCera: (cera) => {
        this.cera = cera
      },
      onExpUp: (sp, lv, totalExp, winPt) => {
        const prevLv = this.selfLevel
        this.sp = sp
        this.selfLevel = lv
        this.exp = totalExp
        if (winPt > 0) this.winPoint = winPt
        if (lv > prevLv) {
          this.hpCur = this.hpMax
          this.mpCur = this.mpMax
          this.showToast(`恭喜升级！达到 Lv.${lv} (剩余 SP: ${sp})`, 160)
        }
      },
    }
    // t22/protocol-ui 挂载（t20 接线）：就地在 client.callbacks 上包装协议回调（保留原回调；destroy 还原并复位 state）。
    this.mountProtocolUi()
  }

  /**
   * 挂载协议交互模块（t22）：ctx 以 getter 形式提供 main.ts 的状态（不缓存过期引用）。
   * 面板打开时置 protocolUiOpen（固定循环里屏蔽游戏按键与点击穿透）；关闭时恢复。
   */
  private mountProtocolUi(): void {
    protocolUi.init({
      client: this.client,
      toast: (msg, durationTicks) => this.showToast(msg, durationTicks),
      prompt: (label, initial = '') => window.prompt(label, initial),
      getScreen: () => this.screen,
      getSelfName: () => this.selfName,
      getSelfActorId: () => this.selfActorId,
      getBagItems: () =>
        Array.from(this.bagItems.values()).map((c) => ({
          slot: c.slot,
          itemId: c.itemId,
          count: c.count,
          upgrade: c.upgrade,
          durability: c.durability,
          seal: c.seal,
        })),
      now: () => performance.now(),
      log: (msg) => console.log(`[protocol-ui] ${msg}`),
      sendMoveItem: (srcWire, srcSlot, srcItem, count, dstWire, dstSlot, dstItem) =>
        this.client.sendMoveItem(srcWire, srcSlot, srcItem, count, dstWire, dstSlot, dstItem),
      onPanelVisibilityChange: (open) => {
        this.protocolUiOpen = open
        if (open) this.chatInput.blur()
      },
    })
  }

  /** 卸载协议 UI（回登录/断开/回选角：还原回调、关闭面板、复位 state，t39 RV-UI-07）。 */
  private unmountProtocolUi(): void {
    protocolUi.destroy()
    this.protocolUiOpen = false
  }

  private async switchTownMapLocal(
    village: number,
    area: number,
    x: number,
    y: number,
    facingLeft: boolean,
  ): Promise<void> {
    const prevV = this.currentVillage
    this.currentVillage = village
    this.currentArea = area
    this.selfX = x
    this.selfY = y
    this.selfFacingLeft = facingLeft
    this.portalCooldownTicks = 35
    this.popupNpc = null
    this.dialogNpc = null
    this.mapLoading = true

    try {
      const map = await this.catalog.loadTownMap(village, area)
      if (this.currentVillage !== village || this.currentArea !== area) return
      this.currentMap = map
      const clamped = this.catalog.clampToWalkable(map, this.selfX, this.selfY)
      this.selfX = clamped.x
      this.selfY = clamped.y
      this.updateCamera(true)

      if (map.sounds.length > 0) {
        // t137：旧实现无条件 map.sounds[0]（约 25% 首标签不是 MUSIC → 播成音效或无声）；
        // 改为取首个属于 MUSIC 的标签（audioTags.music 键），无 MUSIC 则告警一次并跳过。
        const bgmTag = this.res.pickBgmTagFromMapSounds(map.sounds)
        if (bgmTag) {
          void this.audio.playBgmTag(bgmTag)
        } else {
          const wk = `t137:bgm:${village}:${area}:${map.sounds[0]}`
          if (!this.bgmSkippedWarned.has(wk)) {
            this.bgmSkippedWarned.add(wk)
            console.warn(`[t137/audio] 地图 [sound] 无 MUSIC 标签（village=${village} area=${area} → ${map.sounds.join(', ')}）：跳过 BGM`)
          }
        }
      }

      // Show town entering title .ani when entering a non-gate town street for the first time
      const townDef = this.catalog.towns.get(village)
      if (townDef?.enteringTitleAni && (prevV !== village || area === 0) && map.areaType !== 'gate') {
        this.townTitleAniPath = townDef.enteringTitleAni
        this.townTitleTimerMs = 2400
      }
    } finally {
      this.mapLoading = false
    }
  }

  private async triggerAreaPortal(targetVillage: number, targetArea: number): Promise<void> {
    if (this.mapLoading || this.portalCooldownTicks > 0) return

    // Dungeon entrance boundary (-1, -1) -> Open PVF Dungeon Selection Screen!
    if (targetVillage === -1 && targetArea === -1) {
      this.portalCooldownTicks = 45
      if (this.currentMap) {
        const midX = this.currentMap.width * 0.5
        this.selfX += this.selfX < midX ? 22 : -22
      }
      const townDef = this.catalog.towns.get(this.currentVillage)
      const areaDef = townDef?.areas.find((a) => a.areaId === this.currentArea)
      this.panels.closeAllOverlays()
      this.debugTeleportOpen = false
      this.popupNpc = null
      this.dialogNpc = null
      this.client.sendStartGame()
      this.screen = 'dungeon_select'
      await this.dungeon.openDungeonSelect(this.currentVillage, areaDef?.worldmapId, this.activeQuests)
      return
    }

    // Guild Hall doorway (-2, -2) on right side of Seria's Room
    let dstV = targetVillage
    let dstA = targetArea
    if (targetVillage === -2 && targetArea === -2) {
      this.prevTownBeforeGuild = { village: this.currentVillage, area: this.currentArea }
      dstV = 8 // GuildAgit.twn
      dstA = 4 // Gate_GuildAgit.map -> connects to GuildAgit_S/B/H0/H1
    } else if (this.currentVillage === 8 && this.currentArea === 4 && targetVillage === 2 && targetArea === 2) {
      // Exiting Guild Hall returns to the town you entered from (or Hendon Myre)
      const backTown = this.catalog.towns.get(this.prevTownBeforeGuild.village)
      if (backTown && this.prevTownBeforeGuild.village !== 8) {
        dstV = backTown.village
        dstA = backTown.areas.find((a) => a.areaType !== 'gate')?.areaId ?? 0
      }
    }

    this.portalCooldownTicks = 45
    this.mapLoading = true
    const srcV = this.currentVillage
    const srcA = this.currentArea
    try {
      const dstMap = await this.catalog.loadTownMap(dstV, dstA)
      const spawn = this.catalog.computePortalSpawn(dstMap, srcV, srcA)
      this.peers.clear()
      await this.switchTownMapLocal(dstMap.village, dstMap.area, spawn.x, spawn.y, spawn.dir === 3)
      this.client.sendChangeArea(dstMap.village, dstMap.area, spawn.x, spawn.y, spawn.dir)
    } finally {
      this.mapLoading = false
    }
  }

  private async teleportToVillage(targetVillage: number, targetArea?: number): Promise<void> {
    const town = this.catalog.towns.get(targetVillage)
    if (!town) return
    const areaId = targetArea ?? (town.areas.find((a) => a.areaType === 'normal')?.areaId ?? town.gateAreaId)
    const dstMap = await this.catalog.loadTownMap(town.village, areaId)
    const spawn =
      dstMap.areaType === 'gate'
        ? { x: town.gateX, y: town.gateY }
        : dstMap.walkRects.length > 0
          ? {
              x: Math.round(dstMap.walkRects[0].x + Math.min(240, dstMap.walkRects[0].w * 0.45)),
              y: Math.round(dstMap.walkRects[0].y + dstMap.walkRects[0].h * 0.55),
            }
          : { x: 420, y: 245 }
    this.peers.clear()
    this.debugTeleportOpen = false
    this.panels.townMapOpen = false
    this.panels.syncDomInputsVisibility()
    await this.switchTownMapLocal(town.village, areaId, spawn.x, spawn.y, false)
    this.client.sendChangeArea(town.village, areaId, spawn.x, spawn.y, 5)
    this.pushSystemMsg(goToMapSystemText(dstMap.mapName))
  }

  private requestReturnToCharSelect(): void {
    this.unmountProtocolUi()
    this.client.returnToSelect()
  }

  private openCreateNameModal(): void {
    this.createNameModalOpen = true
    this.createNameInput.value = ''
    this.createNameInput.classList.remove('hidden')
    setTimeout(() => this.createNameInput.focus(), 0)
  }

  private closeCreateNameModal(): void {
    this.createNameModalOpen = false
    this.createNameInput.classList.add('hidden')
    this.canvas.focus()
  }

  private submitCreateCharacter(): void {
    const nm = this.createNameInput.value.trim()
    if (!nm) {
      this.showToast('请输入角色名字', 120)
      return
    }
    const spec = CREATE_JOBS[this.createClassIdx]
    this.client.createCharacter(spec.job, nm)
  }

  // ============================================================================
  // Fixed 60Hz Logic Loop (strictly decoupled from requestAnimationFrame dt)
  // ============================================================================
  private startMainLoop(): void {
    const STEP_MS = 1000 / 60
    const MAX_CATCHUP_STEPS = 5
    let lastTs = performance.now()
    let acc = 0

    const frame = (now: number) => {
      const rawDt = Math.max(0, now - lastTs)
      lastTs = now
      acc += Math.min(rawDt, STEP_MS * MAX_CATCHUP_STEPS)

      let steps = 0
      while (acc >= STEP_MS && steps < MAX_CATCHUP_STEPS) {
        this.fixedStep(STEP_MS)
        acc -= STEP_MS
        steps++
      }

      this.render()
      requestAnimationFrame(frame)
    }

    requestAnimationFrame(frame)
  }

  private fixedStep(dtMs: number): void {
    this.logicFrame++
    this.elapsedMs += dtMs
    // t116：推进 toast 队列（当前项倒计时 → 归零弹出下一项；镜像到 statusToast/statusToastTimer）。
    this.toastQueue = tickToastQueue(this.toastQueue)
    this.statusToast = toastCurrentText(this.toastQueue)
    this.statusToastTimer = toastCurrentTicks(this.toastQueue)
    if (this.portalCooldownTicks > 0) this.portalCooldownTicks--
    if (this.townTitleTimerMs > 0) this.townTitleTimerMs = Math.max(0, this.townTitleTimerMs - dtMs)

    const snap = this.input.sampleFrame()

    // 0. Disconnect Modal ("网络连接中断") blocks all game input until confirmed
    if (this.panels.disconnectModalOpen) {
      if (snap.justPressedCodes.has('Enter') || snap.justPressedCodes.has('Escape')) {
        this.executeButton('modal_disconnect_ok')
        return
      }
      if (snap.mouseClicked) {
        this.handleUiClick(snap)
      }
      return
    }

    // t22 协议 UI（t20 挂载）：面板打开时接管输入——Escape 关闭面板、点击交给 handleEvent（不穿透世界/快捷键）；
    // 面板未打开时，下方的点击分发会先让邀请横幅的命中区有机会消费。
    if (this.protocolUiOpen) {
      if (snap.justPressedCodes.has('Escape')) {
        protocolUi.handleEvent({ type: 'key', code: 'Escape' })
        return
      }
      if (snap.mouseClicked) {
        protocolUi.handleEvent({ type: 'click', x: snap.mouseX, y: snap.mouseY })
      }
      return
    }

    // Global Enter -> focus chat box when in town
    if (this.screen === 'town' && snap.justPressedCodes.has('Enter') && !this.dialogNpc && !this.panels.townMapOpen) {
      this.chatInput.focus()
    }

    // Handle inventory & skill window title-bar drags
    if (this.invDragging) {
      if (snap.mouseDown) {
        this.invX = Math.max(2, Math.min(638 - 264, Math.round(snap.mouseX - this.invDragOffX)))
        this.invY = Math.max(2, Math.min(478 - 422, Math.round(snap.mouseY - this.invDragOffY)))
      } else {
        this.invDragging = false
      }
    }
    if (this.skillWinDragging) {
      if (snap.mouseDown) {
        this.skillWinX = Math.max(2, Math.min(638 - 264, Math.round(snap.mouseX - this.skillWinDragOffX)))
        this.skillWinY = Math.max(2, Math.min(478 - 398, Math.round(snap.mouseY - this.skillWinDragOffY)))
      } else {
        this.skillWinDragging = false
      }
    }

    // Handle active skill / item slot drag-and-drop lifecycle (sampled strictly at 60Hz tick boundary)
    if (this.slotDrag) {
      if (snap.mouseDown && !snap.mouseJustReleased) {
        if (
          !this.slotDrag.dragging &&
          Math.hypot(snap.mouseX - this.slotDrag.startX, snap.mouseY - this.slotDrag.startY) >= 5
        ) {
          this.slotDrag.dragging = true
          this.popupNpc = null
          this.onSlotDragThresholdReached(this.slotDrag)
        }
      } else {
        const finished = this.slotDrag
        this.slotDrag = null
        if (finished.dragging) {
          this.finishSlotDragDrop(finished, snap.mouseX, snap.mouseY)
          return
        } else if (finished.kind === 'skill') {
          // Simple click+release on a learned skill slot selects it for SP Level-Up in Skill Window!
          this.selectedLearnSkillId = finished.skillId
        }
      }
    }

    // 1. mousedown (`mousePressed`) ONLY starts window drags or slot drags — NEVER fires button/NPC clicks!
    if (snap.mousePressed) {
      this.handleUiPress(snap)
    }

    // 2. mouseup without drag (`mouseClicked`) fires button, menu, tab, and NPC interactions!
    // t22 协议 UI：邀请横幅等命中区优先（面板打开的情况已在顶部接管）。
    if (snap.mouseClicked && (this.screen === 'town' || this.screen === 'dungeon' || this.screen === 'dungeon_select')) {
      if (protocolUi.handleEvent({ type: 'click', x: snap.mouseX, y: snap.mouseY })) return
    }
    if (snap.mouseClicked) {
      if (this.handleUiClick(snap)) return
    }
    if (snap.mouseRightClicked) {
      this.slotDrag = null
      for (let i = this.rightClickZones.length - 1; i >= 0; i--) {
        const z = this.rightClickZones[i]
        if (snap.mouseX >= z.x && snap.mouseX <= z.x + z.w && snap.mouseY >= z.y && snap.mouseY <= z.y + z.h) {
          z.action()
          return
        }
      }
    }
    if (snap.mouseDoubleClicked) {
      this.handleUiDoubleClick(snap)
    }

    if (this.screen === 'create') {
      if (snap.wheelDelta !== 0 && !this.createNameModalOpen) {
        this.createScrollLine = Math.max(0, this.createScrollLine + snap.wheelDelta * 2)
      }
      if (!this.createNameModalOpen) {
        if (snap.justPressedCodes.has('ArrowLeft')) {
          this.createClassIdx = (this.createClassIdx + CREATE_JOBS.length - 1) % CREATE_JOBS.length
          this.createScrollLine = 0
        } else if (snap.justPressedCodes.has('ArrowRight')) {
          this.createClassIdx = (this.createClassIdx + 1) % CREATE_JOBS.length
          this.createScrollLine = 0
        } else if (snap.justPressedCodes.has('Escape')) {
          this.screen = 'charselect'
        }
      }
    } else if (this.screen === 'charselect') {
      if (!this.deleteConfirmOpen && this.roster.length > 0) {
        if (snap.justPressedCodes.has('ArrowLeft')) {
          this.selectedCharIdx = Math.max(0, this.selectedCharIdx - 1)
        } else if (snap.justPressedCodes.has('ArrowRight')) {
          this.selectedCharIdx = Math.min(this.roster.length - 1, this.selectedCharIdx + 1)
        } else if (snap.justPressedCodes.has('Enter')) {
          this.client.selectCharacter(this.roster[this.selectedCharIdx].index)
        }
      }
    } else if (this.screen === 'town') {
      this.stepTown(snap, dtMs)
    } else if (this.screen === 'dungeon_select') {
      if (snap.justPressedCodes.has('Escape')) {
        this.executeButton('dgsel:leave')
      } else if (snap.justPressedCodes.has('Enter') || snap.justPressedCodes.has('Space')) {
        this.executeButton('dgsel:enter')
      } else if (snap.justPressedCodes.has('ArrowUp')) {
        this.dungeon.cycleSelectedDungeon(-1)
      } else if (snap.justPressedCodes.has('ArrowDown')) {
        this.dungeon.cycleSelectedDungeon(1)
      } else if (snap.justPressedCodes.has('ArrowLeft')) {
        this.dungeon.cycleSelectedDifficulty(-1)
      } else if (snap.justPressedCodes.has('ArrowRight')) {
        this.dungeon.cycleSelectedDifficulty(1)
      }
    } else if (this.screen === 'dungeon') {
      if (snap.justPressedCodes.has('KeyI')) {
        this.inventoryOpen = !this.inventoryOpen
        if (this.inventoryOpen) { this.invMainTab = 0; this.topFloatingWindow = 'inv' }
      }
      if (snap.justPressedCodes.has('KeyK')) {
        this.toggleSkillWindow()
      }
      if (snap.justPressedCodes.has('KeyM')) {
        this.panels.activePanel = this.panels.activePanel === 'charinfo' ? 'none' : 'charinfo'
      }
      if (snap.justPressedCodes.has('KeyQ')) {
        if (this.panels.activePanel === 'quests') this.panels.activePanel = 'none'
        else this.panels.openQuestPanel(0)
      }
      if (snap.justPressedCodes.has('Escape')) {
        if (this.panels.activeHudMenu >= 0) this.panels.activeHudMenu = -1
        else if (this.panels.activePanel !== 'none') this.panels.closeAllOverlays()
        else if (this.inventoryOpen) this.inventoryOpen = false
        else if (this.skillWindowOpen) this.skillWindowOpen = false
        else if (this.dungeon.clearPhase === 'cards') this.executeButton('dg:eplp:2')
        else this.panels.activeHudMenu = 4 // Toggle System Menu on ESC in dungeon!
      }
      this.dungeon.stepDungeon(dtMs, snap, this.buildDungeonPlayerContext())
    }

    if (this.logicFrame % 30 === 0) {
      const st = this.res.stats
      const mb = (st.networkBytes / (1024 * 1024)).toFixed(1)
      const loc = this.screen === 'town' && this.currentMap ? ` | ${this.currentMap.mapName} (${Math.round(this.selfX)},${Math.round(this.selfY)})` : ''
      this.topStatus.textContent = `OPFS 缓存命中: ${st.cacheHits} | 网络分片请求: ${st.networkRequests} (${mb} MB) | DrawCalls: ${this.renderer.drawCalls}${loc}`
    }
  }

  private stepTown(snap: FrameInputSnapshot, dtMs = 1000 / 60): void {
    if (snap.justPressedCodes.has('KeyI')) {
      if (this.inventoryOpen && this.invMainTab === 0) {
        this.inventoryOpen = false
      } else {
        this.inventoryOpen = true
        this.invMainTab = 0
        this.topFloatingWindow = 'inv'
      }
    }
    if (snap.justPressedCodes.has('KeyU')) {
      if (this.inventoryOpen && this.invMainTab === 1) {
        this.inventoryOpen = false
      } else {
        this.inventoryOpen = true
        this.invMainTab = 1
        this.topFloatingWindow = 'inv'
      }
    }
    if (snap.justPressedCodes.has('KeyK')) {
      this.skillFeatureMode = false
      this.toggleSkillWindow()
    }
    if (snap.justPressedCodes.has('KeyM')) {
      this.panels.activePanel = this.panels.activePanel === 'charinfo' ? 'none' : 'charinfo'
      this.panels.syncDomInputsVisibility()
    }
    if (snap.justPressedCodes.has('KeyQ')) {
      if (this.panels.activePanel === 'quests') {
        this.panels.closeAllOverlays()
      } else {
        this.panels.openQuestPanel(0)
      }
    }
    if (snap.justPressedCodes.has('KeyR')) {
      this.tooltipDetailedMode = !this.tooltipDetailedMode
    }
    if (this.inventoryOpen && this.invMainTab === 1 && snap.wheelDelta !== 0) {
      if (
        snap.mouseX >= this.invX &&
        snap.mouseX <= this.invX + 264 &&
        snap.mouseY >= this.invY &&
        snap.mouseY <= this.invY + 422
      ) {
        this.invAvatarScrollRow = Math.max(0, Math.min(9, this.invAvatarScrollRow + snap.wheelDelta))
      }
    }
    // N key opens authentic parchment Town Map (`media_1798294950851_96dfe154.jpg`), NOT debug teleport menu!
    if (snap.justPressedCodes.has('KeyN')) {
      this.debugTeleportOpen = false
      this.panels.toggleTownMap(this.currentVillage)
    }
    if (snap.justPressedCodes.has('Escape')) {
      if (this.slotDrag) {
        this.slotDrag = null
        return
      }
      if (this.panels.townMapOpen) {
        this.panels.toggleTownMap(this.currentVillage)
        return
      }
      if (this.panels.activeHudMenu >= 0) {
        this.panels.activeHudMenu = -1
        return
      }
      if (this.panels.activePanel !== 'none') {
        this.panels.closeAllOverlays()
        return
      }
      if (this.dialogNpc) {
        if (this.dialogNpc.def.farewellWav) void this.audio.playSfxTag(this.dialogNpc.def.farewellWav)
        this.dialogNpc = null
        return
      }
      if (this.popupNpc) {
        this.popupNpc = null
        return
      }
      if (this.topFloatingWindow === 'skill' && this.skillWindowOpen) {
        this.skillWindowOpen = false
        return
      }
      if (this.inventoryOpen) {
        this.inventoryOpen = false
        return
      }
      if (this.skillWindowOpen) {
        this.skillWindowOpen = false
        return
      }
      if (this.debugTeleportOpen) {
        this.debugTeleportOpen = false
        return
      }
      // Pressing ESC in town with no open panels toggles the System Menu (Menu 4) just like native DNF!
      this.panels.activeHudMenu = 4
      return
    }

    // Spacebar interacts with nearest NPC or advances dialog
    if (snap.justPressedCodes.has('Space')) {
      if (this.dialogNpc) {
        this.advanceNpcDialog()
        return
      }
      const nearest = this.findNearestNpc(95)
      if (nearest) {
        this.interactWithNpcPlacement(nearest)
        return
      }
    }

    // Update hover state over NPCs inside 640x480 game viewport (skip if cursor is inside open floating panels)
    const overFloating =
      this.getTopOwnerAt(snap.mouseX, snap.mouseY) !== 'hud' ||
      this.panels.isBlockingWorldClick(snap.mouseX, snap.mouseY)
    this.hoveredNpc = null
    if (
      this.currentMap &&
      !overFloating &&
      !this.slotDrag?.dragging &&
      snap.mouseX < 640 &&
      snap.mouseY < 392 &&
      !this.dialogNpc &&
      !this.debugTeleportOpen &&
      !this.panels.townMapOpen
    ) {
      const wx = snap.mouseX + this.camX
      const wy = snap.mouseY + this.camY
      for (const npc of this.currentMap.npcs) {
        if (Math.abs(wx - npc.x) <= 36 && wy >= npc.y - 125 && wy <= npc.y + 16) {
          this.hoveredNpc = npc
          break
        }
      }
    }

    // Interpolate peer online players smoothly
    for (const peer of this.peers.values()) {
      const dx = peer.targetX - peer.x
      const dy = peer.targetY - peer.y
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        peer.x += Math.sign(dx) * Math.min(Math.abs(dx), 3.4)
        peer.y += Math.sign(dy) * Math.min(Math.abs(dy), 2.3)
        peer.movingTicks = Math.max(peer.movingTicks, 4)
      }
      if (peer.movingTicks > 0) peer.movingTicks--
    }

    if (
      !this.currentMap ||
      this.mapLoading ||
      this.dialogNpc ||
      this.debugTeleportOpen ||
      this.panels.townMapOpen
    ) {
      this.selfMotion = 'rest'
      this.selfDashing = false
      return
    }

    const mask = snap.mask
    let dx = 0
    let dy = 0
    if (mask & INPUT.LEFT) dx -= 1
    if (mask & INPUT.RIGHT) dx += 1
    if (mask & INPUT.UP) dy -= 1
    if (mask & INPUT.DOWN) dy += 1

    const isMoving = dx !== 0 || dy !== 0
    // t100（t93 §5.1 方案 A；用户 2027-01-02 03:43 实测「城镇双击方向键 PC 不加速」）：城镇不消费 INPUT.DASH。
    // 双击（16 帧窗）/Shift 仍由 input.ts 产出 INPUT.DASH（副本 dungeonEngine 的 dash 路径不动；真实键位/窗口待 t97 实测）。
    // → isDashing 恒 false（TOWN_DASH_ENABLED=false）：走 walk 表（143/119/114/95）、selfDashing=false（动画不 ×1.55）、1:37 报 walk 速度。
    const isDashing = resolveTownDashing({ isMoving, dashHeld: (mask & INPUT.DASH) !== 0 })

    if (dx < 0) this.selfFacingLeft = true
    else if (dx > 0) this.selfFacingLeft = false

    if (isMoving) {
      this.popupNpc = null
      this.selfMotion = 'move'
      this.selfDashing = isDashing
      // 线 A（MOVE-01..06，城镇与副本统一）：与 dungeonEngine 同一份 profile 表（walk 143/119/114/95、
      // dash 286/238/136/114，斜向按轴取表）；px/s × dt；两段缩放 = 层 A getMoveSpeedRate（25 槽默认空→1.0，不 clamp）
      // × 层 B 属性千分比 s=attr*speedRateScale（attr 850 → 0.85）。旧 2.35/4.1 常量与 clamp(attr/85,0.85,1.45) 作废。
      const prof = this.physicsProfile
      const dtSec = dtMs / 1000
      const attrScale = moveAttrScale(this.selfMoveSpeed, prof.movement.speedRateScale)
      const rate0 = getMoveSpeedRate(null, 0)
      const rate1 = getMoveSpeedRate(null, 1)
      const vel = computeMoveVelocity(prof, { dx, dy, mode: isDashing ? 'dash' : 'walk' }, rate0, rate1, attrScale)
      const vx = vel.vx * dtSec
      const vy = vel.vy * dtSec

      const map = this.currentMap
      const tryX = this.selfX + vx
      const tryY = this.selfY + vy

      if (this.catalog.isWalkable(map, tryX, tryY)) {
        this.selfX = tryX
        this.selfY = tryY
      } else {
        // Axis-separated sliding along [virtual movable area] edges
        if (dx !== 0 && this.catalog.isWalkable(map, tryX, this.selfY)) {
          this.selfX = tryX
        }
        if (dy !== 0 && this.catalog.isWalkable(map, this.selfX, tryY)) {
          this.selfY = tryY
        }
      }

      if (this.logicFrame - this.lastNetSyncFrame >= 12) {
        this.lastNetSyncFrame = this.logicFrame
        // 同步速度按 PC 实际速度上报（px/s，取整；1:37 的 speed u16；旧 140/240 写死值作废）——MOVE-08。
        const syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))
        this.client.sendTownMove(this.selfX, this.selfY, this.selfFacingLeft ? 3 : 5, syncSpeed)
      }

      // Check [town movable area] doorway collision
      // t111（t96 §4.5#2，[待证]）：y±6 为旧 Web 自定容差（PVF `[town movable area]` 只给 x y w h，无容差；PC 触发规则未实测——
      // t97 城镇场景内未见地面传送门）→ 提为 profile `lineA.townPortalTrigger.yTolerancePx`（默认 6 保留现状；设 0 opt-in 严格按门矩形）。
      // 触发方式（isMoving 门控 / x∈[p.x,p.x+p.w] / portalCooldownTicks<=0 / 首个命中 break）与 (-1,-1)/(-2,-2) 特判均未改。
      const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6
      if (this.portalCooldownTicks <= 0) {
        for (const p of map.portals) {
          if (this.selfX >= p.x && this.selfX <= p.x + p.w && this.selfY >= p.y - portalTriggerYTol && this.selfY <= p.y + p.h + portalTriggerYTol) {
            void this.triggerAreaPortal(p.targetVillage, p.targetArea)
            break
          }
        }
      }
    } else {
      this.selfMotion = 'rest'
      this.selfDashing = false
      if (this.wasMovingLastTick) {
        this.client.sendTownMove(this.selfX, this.selfY, this.selfFacingLeft ? 3 : 5, 0)
      }
    }

    this.wasMovingLastTick = isMoving
    this.updateCamera(false)
  }

  private updateCamera(snapImmediate: boolean): void {
    const map = this.currentMap
    if (!map) return
    const targetX = Math.max(0, Math.min(Math.max(0, map.width - 640), this.selfX - 320))
    const maxCamY = Math.max(map.minY, map.maxY - 480)
    const targetY = Math.max(map.minY, Math.min(maxCamY, this.selfY - 260))
    if (snapImmediate) {
      this.camX = targetX
      this.camY = targetY
    } else {
      this.camX += (targetX - this.camX) * 0.22
      this.camY += (targetY - this.camY) * 0.22
    }
  }

  private findNearestNpc(maxDist: number): MapNpcPlacement | null {
    if (!this.currentMap) return null
    let best: MapNpcPlacement | null = null
    let bestD = maxDist
    for (const n of this.currentMap.npcs) {
      const d = Math.hypot(n.x - this.selfX, n.y - this.selfY)
      if (d < bestD) {
        bestD = d
        best = n
      }
    }
    return best
  }

  private openNpcDialog(def: NpcDef, customText?: string): void {
    this.popupNpc = null
    // t137：talkWav 双播去重——统一由 interactWithNpcPlacement（玩家按交互键）播一次；
    // openNpcDialog 的调用点（vending 直接开对话 / popup 点击开对话）都在该交互之后，这里不再重复播放。
    if (def.bigFace) void this.res.loadImg(def.bigFace.img)
    // t116（t109 HINT-NPC-03/04）：按当前任务状态选 PVF 对话文本并显示任务名（PC 任务状态机未实测，顺序见 hints/npcDialog.ts）。
    const script = this.buildNpcDialogScriptFor(def, customText)
    this.dialogNpc = { def, dialogIdx: 0, customText, script, cursor: initialDialogCursor() }
  }

  /**
   * t116：收集该 NPC 相关的进行中/可交付任务（数据来自 `activeQuestSlots` + `evaluateQuestProgress`，不新增任务系统逻辑），
   * 交给 `buildNpcDialogScript` 产出对话脚本（标题任务名 / solveMsg / conditionMsg / dialogs）。
   */
  private buildNpcDialogScriptFor(def: NpcDef, customText?: string): NpcDialogScript {
    let turnIn: NpcDialogQuestInfo[] = []
    let inProgress: NpcDialogQuestInfo[] = []
    try {
      const qSt = this.panels.getNpcQuestStatus(def.id, this.activeQuestSlots, this.acceptableQuests, this.bagItems)
      const toInfo = (q: { id: number; name: string; solveMsg: string; conditionMsg: string; dependMsg?: string }): NpcDialogQuestInfo => ({
        id: q.id,
        name: q.name,
        solveMsg: q.solveMsg,
        conditionMsg: q.conditionMsg,
        dependMsg: q.dependMsg,
      })
      turnIn = qSt.turnIn.map(toInfo)
      inProgress = qSt.inProgress.map(toInfo)
    } catch {
      // 任务数据未就绪/异常 → 回退纯 NPC 对话（不阻断对话打开）
    }
    return buildNpcDialogScript(def, { turnIn, inProgress, customText })
  }

  /** t116：当前对话条目的每页行数/页数（按 `wrapLines` 实际换行，不再 `Math.min(5, …)` 硬截断）。 */
  private npcDialogPageCounts(script: NpcDialogScript): number[] {
    return script.entries.map((entry) => {
      const lines = this.text.wrapLines(entry, NPC_DIALOG_TEXT_WIDTH, 12, false)
      return paginateDialogLines(lines, NPC_DIALOG_LINES_PER_PAGE).length
    })
  }

  private advanceNpcDialog(): void {
    if (!this.dialogNpc) return
    const script = this.dialogNpc.script
    if (!script || this.dialogNpc.customText) {
      // 自定义单条文本（如抽奖机占位提示）或无脚本 → 一次点击关闭（保持既有行为）
      this.dialogNpc = null
      return
    }
    // t116：Space/Enter/点击 → 先翻页（同一条目下一页），再下一条，最后关闭
    const pageCounts = this.npcDialogPageCounts(script)
    const cur = this.dialogNpc.cursor ?? initialDialogCursor()
    const res = advanceDialogCursor(cur, pageCounts)
    if (res.done) {
      if (this.dialogNpc.def.farewellWav) void this.audio.playSfxTag(this.dialogNpc.def.farewellWav)
      this.dialogNpc = null
      return
    }
    this.dialogNpc.cursor = res.cursor
    this.dialogNpc.dialogIdx = res.cursor.entryIdx
  }

  // ============================================================================
  // UI Hit-Testing, Floating Window Z-Order & Actions
  // ============================================================================
  private getTopOwnerAt(mx: number, my: number): 'inv' | 'skill' | 'hud' {
    const inInv =
      this.inventoryOpen &&
      mx >= this.invX &&
      mx <= this.invX + 264 &&
      my >= this.invY &&
      my <= this.invY + 422
    const inSkill =
      this.skillWindowOpen &&
      mx >= this.skillWinX &&
      mx <= this.skillWinX + 264 &&
      my >= this.skillWinY &&
      my <= this.skillWinY + 398
    if (inInv && inSkill) return this.topFloatingWindow
    if (inSkill) return 'skill'
    if (inInv) return 'inv'
    return 'hud'
  }

  private toggleSkillWindow(forceOpen = false): void {
    if (this.skillWindowOpen && !forceOpen) {
      this.skillWindowOpen = false
      this.skillWinDragging = false
      return
    }
    this.skillWindowOpen = true
    this.topFloatingWindow = 'skill'
    if (!this.skillWinTabInitialized) {
      this.skillWinTab = this.getDefaultSkillTabForPlayer()
      this.skillWinTabInitialized = true
    }
  }

  private getDefaultSkillTabForPlayer(): 0 | 1 | 2 | 3 | 4 {
    const g = this.selfGrowType
    if (this.selfJob === 2 || this.selfJob === 5) {
      if (g === 2) return 3 // 枪炮师 -> 重火器
      if (g === 3) return 1 // 机械师 -> 机械
      if (g === 4) return 2 // 弹药专家 -> 战术
      return 0 // 漫游枪手 / 未转职 -> 射术
    }
    if (this.selfJob === 0) {
      if (g === 1) return 1 // 剑魂 -> 武器技
      if (g === 2) return 3 // 鬼泣 -> 鬼神
      if (g === 3) return 2 // 狂战士 -> 血气
      return 0 // 阿修罗 / 未转职 -> 波动
    }
    if (this.selfJob === 1 || this.selfJob === 7) {
      if (g === 1) return 1 // 气功 -> 念气
      if (g === 2) return 3 // 散打 -> 武术
      if (g === 3) return 2 // 街霸 -> 狂暴
      return 0 // 柔道 -> 体术
    }
    if (this.selfJob === 3 || this.selfJob === 4) {
      if (g >= 1 && g <= 4) return (g - 1) as 0 | 1 | 2 | 3
      return 0
    }
    if (this.selfJob === 6) {
      return g === 2 ? 2 : 0
    }
    return 0
  }

  private interactWithNpcPlacement(npc: MapNpcPlacement): void {
    const { def } = npc
    if (def.talkWav) void this.audio.playSfxTag(def.talkWav)
    if (def.directObjectRole) {
      this.popupNpc = null
      this.triggerDirectNpcObject(def)
      return
    }
    if (def.popupFace) void this.res.loadImg(def.popupFace.img)
    const sx = Math.max(8, Math.min(484, Math.round(npc.x - this.camX + 20)))
    const sy = Math.max(12, Math.min(265, Math.round(npc.y - this.camY - 100)))
    this.popupNpc = { placement: npc, sx, sy }
  }

  private triggerDirectNpcObject(def: NpcDef): void {
    switch (def.directObjectRole) {
      case 'storage':
      case 'guild_storage':
        this.panels.openSafePanel()
        break
      case 'postbox':
        // Send 1:99 MAILBOX_OPEN first so the rotating golden-ring cursor flashes while pulling live mail list!
        this.pendingOpenMailbox = true
        this.client.sendMailboxOpen()
        break
      case 'vending': {
        const shopRole = def.roles.find((r) => r.role === 'item shop' || r.role === 'itemshop')
        if (shopRole && shopRole.arg > 0) {
          void this.panels.openNpcShop(def, shopRole.arg)
        } else {
          this.openNpcDialog(def, `[${def.fieldName}] 运转正常，投入硬币即可抽取补给品。`)
        }
        break
      }
      case 'board':
        this.panels.communityTitle = def.fieldName
        this.panels.activePanel = 'community'
        this.panels.syncDomInputsVisibility()
        break
    }
  }

  private npcTeachesPlayerJob(def: NpcDef): boolean {
    if (!def.skillJobTags.length) return false
    const myTag = PLAYER_JOB_TAG[this.selfJob] ?? ''
    return def.skillJobTags.some((t) => t === 'common' || t === 'all' || (myTag && t === myTag))
  }

  /** Called strictly on mousedown (`snap.mousePressed`): initiates window title-bar drags or slot drags ONLY. */
  private handleUiPress(snap: FrameInputSnapshot): void {
    if (this.panels.disconnectModalOpen || this.panels.townMapOpen) return
    const mx = snap.mouseX
    const my = snap.mouseY
    const topOwner = this.screen === 'town' || this.screen === 'dungeon' ? this.getTopOwnerAt(mx, my) : 'hud'

    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i]
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        if (b.id === 'inv_drag_bar' && topOwner === 'inv') {
          this.invDragging = true
          this.topFloatingWindow = 'inv'
          this.invDragOffX = mx - this.invX
          this.invDragOffY = my - this.invY
          return
        }
        if (b.id === 'skill_drag_bar' && topOwner === 'skill') {
          this.skillWinDragging = true
          this.topFloatingWindow = 'skill'
          this.skillWinDragOffX = mx - this.skillWinX
          this.skillWinDragOffY = my - this.skillWinY
          return
        }
      }
    }

    if ((this.screen === 'town' || this.screen === 'dungeon') && !this.panels.isBlockingWorldClick(mx, my)) {
      this.tryBeginSlotDrag(mx, my)
    }
  }

  private tryBeginSlotDrag(mx: number, my: number): boolean {
    if ((this.screen !== 'town' && this.screen !== 'dungeon') || this.dialogNpc || this.debugTeleportOpen || this.panels.townMapOpen) {
      return false
    }
    const topOwner = this.getTopOwnerAt(mx, my)
    if (topOwner === 'inv') this.topFloatingWindow = 'inv'
    else if (topOwner === 'skill') this.topFloatingWindow = 'skill'

    // Check occupied skill slots belonging to topOwner
    for (let i = this.skillSlotRects.length - 1; i >= 0; i--) {
      const sr = this.skillSlotRects[i]
      if (sr.owner !== topOwner) continue
      if (mx >= sr.x && mx < sr.x + sr.w && my >= sr.y && my < sr.y + sr.h) {
        const sk = this.allSkillSlots.get(sr.slot)
        if (sk) {
          this.slotDrag = {
            kind: 'skill',
            srcSlot: sr.slot,
            skillId: sk.skillId,
            level: sk.level,
            icon: sk.icon,
            startX: mx,
            startY: my,
            dragging: false,
          }
          return true
        }
        return topOwner !== 'hud'
      }
    }

    // Check occupied item slots belonging to topOwner
    for (let i = this.itemSlotRects.length - 1; i >= 0; i--) {
      const ir = this.itemSlotRects[i]
      if (ir.owner !== topOwner) continue
      if (mx >= ir.x && mx < ir.x + ir.w && my >= ir.y && my < ir.y + ir.h) {
        if (ir.wire === 0) {
          const cell = this.bagItems.get(ir.slot)
          if (cell) {
            const det = this.tooltipEngine.peekItem(cell.itemId)
            const dispCount = det && det.kind !== 'stackable' ? 1 : cell.count
            this.slotDrag = {
              kind: 'item',
              srcWire: 0,
              srcSlot: ir.slot,
              itemId: cell.itemId,
              count: dispCount,
              icon: cell.icon,
              startX: mx,
              startY: my,
              dragging: false,
            }
            return true
          }
        } else if (ir.wire === 1) {
          const cell = this.avatarBagItems.get(ir.slot)
          if (cell) {
            this.slotDrag = {
              kind: 'item',
              srcWire: 1,
              srcSlot: ir.slot,
              itemId: cell.itemId,
              count: 1,
              icon: cell.icon,
              startX: mx,
              startY: my,
              dragging: false,
            }
            return true
          }
        } else if (ir.wire === 3) {
          const worn = this.wornSlots.get(ir.slot)
          if (worn) {
            this.slotDrag = {
              kind: 'item',
              srcWire: 3,
              srcSlot: ir.slot,
              itemId: worn.itemId,
              count: 1,
              icon: worn.icon,
              startX: mx,
              startY: my,
              dragging: false,
            }
            return true
          }
        }
        return topOwner !== 'hud'
      }
    }

    return false
  }

  /** Called strictly on mouseup (`snap.mouseClicked`): fires click only if both mousedown & mouseup landed on target! */
  private handleUiClick(snap: FrameInputSnapshot): boolean {
    const mx = snap.mouseX
    const my = snap.mouseY
    const dx = snap.mouseDownX
    const dy = snap.mouseDownY
    const isGameWorld = this.screen === 'town' || this.screen === 'dungeon'
    const topOwner = isGameWorld ? this.getTopOwnerAt(mx, my) : 'hud'

    // Check registered UI buttons in reverse (topmost first), requiring press AND release inside button
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i]
      if (b.id === 'inv_drag_bar' || b.id === 'skill_drag_bar') continue
      if (
        mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h &&
        dx >= b.x - 4 && dx <= b.x + b.w + 4 && dy >= b.y - 4 && dy <= b.y + b.h + 4
      ) {
        if (this.panels.disconnectModalOpen && b.id !== 'modal_disconnect_ok') continue
        if (this.panels.townMapOpen && !b.id.startsWith('tmap:') && !b.id.startsWith('chat_tab:')) continue
        if (b.id.startsWith('inv_') && topOwner === 'skill') continue
        if (b.id.startsWith('skill_') && topOwner === 'inv') continue
        if (b.id.startsWith('hud_') && topOwner !== 'hud') continue
        if (b.id.startsWith('inv_')) this.topFloatingWindow = 'inv'
        if (b.id.startsWith('skill_')) this.topFloatingWindow = 'skill'
        // t147：UI 按钮点击音（真实 audio.xml 有 CLICK_BUTTON1..4 四个 EFFECT；用 1，[待证] 具体哪一个/是否随机）。
        // 只在真实鼠标点击入口（handleUiClick 命中按钮）播一次；拖拽/槽位/自动调用 executeButton 不播。
        void this.audio.playSfxTag('CLICK_BUTTON1')
        this.executeButton(b.id)
        return true
      }
    }

    if (this.panels.disconnectModalOpen) return true

    // Close open HUD global popup menu when clicking outside it
    if (this.panels.activeHudMenu >= 0) {
      this.panels.activeHudMenu = -1
      return true
    }

    if (this.panels.isBlockingWorldClick(mx, my)) {
      return true
    }

    // Consume clicks inside floating windows so they never click world NPCs underneath
    if (isGameWorld && topOwner !== 'hud') {
      this.topFloatingWindow = topOwner
      this.popupNpc = null
      return true
    }

    // In town: clicking an NPC on mouseup opens PVF-driven popup menu (or triggers Safe / Mailbox directly!)
    if (this.screen === 'town') {
      if (this.dialogNpc) {
        this.advanceNpcDialog()
        return true
      }
      if (this.hoveredNpc) {
        const wxDown = dx + this.camX
        const wyDown = dy + this.camY
        if (Math.abs(wxDown - this.hoveredNpc.x) <= 44 && wyDown >= this.hoveredNpc.y - 132 && wyDown <= this.hoveredNpc.y + 24) {
          this.interactWithNpcPlacement(this.hoveredNpc)
          return true
        }
      }
      if (this.popupNpc && mx < 640) {
        this.popupNpc = null
      }
    }

    return false
  }

  private handleUiDoubleClick(snap: FrameInputSnapshot): void {
    const mx = snap.mouseX
    const my = snap.mouseY
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i]
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        if (b.id.startsWith('ch_slot:')) {
          this.selectedChannelIdx = parseInt(b.id.split(':')[1], 10)
          void this.connectSelectedChannel()
          return
        }
        if (b.id.startsWith('char_slot:')) {
          const idx = parseInt(b.id.split(':')[1], 10)
          if (idx < this.roster.length) {
            this.selectedCharIdx = idx
            this.client.selectCharacter(this.roster[idx].index)
          }
          return
        }
      }
    }
  }

  private executeButton(id: string): void {
    // t110（t97 §6）：城镇底部引导条右侧 X（关闭后本会话不再显示）
    if (id === TOWN_GUIDE_CLOSE_BUTTON_ID) {
      this.guideBar = dismissTownGuideBar(this.guideBar)
      return
    }
    // t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 图文提示：下一条 / 关闭
    if (id === TUTORIAL_TIP_NEXT_BUTTON_ID) {
      this.tutorialTipState = nextTutorialTip(this.tutorialTipState, this.tutorialTips.length)
      return
    }
    if (id === TUTORIAL_TIP_CLOSE_BUTTON_ID) {
      this.tutorialTipState = closeTutorialTip(this.tutorialTipState)
      return
    }
    if (id.startsWith('chat_tab:')) {
      this.chatTab = parseInt(id.split(':')[1], 10)
      return
    }
    if (id.startsWith('ch_slot:')) {
      this.selectedChannelIdx = parseInt(id.split(':')[1], 10)
      return
    }
    if (id === 'ch_refresh') {
      void this.refreshChannelList()
      return
    }
    if (id === 'ch_start') {
      void this.connectSelectedChannel()
      return
    }
    if (id === 'app_exit') {
      this.client.close()
      this.enterLoginScreen()
      return
    }
    if (id.startsWith('char_slot:')) {
      const idx = parseInt(id.split(':')[1], 10)
      if (idx < this.roster.length) this.selectedCharIdx = idx
      return
    }
    if (id === 'char_create') {
      this.screen = 'create'
      this.createClassIdx = 0
      this.createScrollLine = 0
      this.closeCreateNameModal()
      return
    }
    if (id === 'char_delete') {
      if (this.roster[this.selectedCharIdx]) this.deleteConfirmOpen = true
      return
    }
    if (id === 'del_yes') {
      const c = this.roster[this.selectedCharIdx]
      if (c) this.client.deleteCharacter(c.index)
      this.deleteConfirmOpen = false
      return
    }
    if (id === 'del_no') {
      this.deleteConfirmOpen = false
      return
    }
    if (id === 'char_start') {
      const c = this.roster[this.selectedCharIdx]
      if (c) this.client.selectCharacter(c.index)
      return
    }
    if (id === 'char_channels') {
      this.client.close()
      void this.enterChannelSelect()
      return
    }
    if (id.startsWith('create_job:')) {
      this.createClassIdx = parseInt(id.split(':')[1], 10)
      this.createScrollLine = 0
      return
    }
    if (id === 'create_scroll_up') {
      this.createScrollLine = Math.max(0, this.createScrollLine - 3)
      return
    }
    if (id === 'create_scroll_dn') {
      this.createScrollLine += 3
      return
    }
    if (id === 'create_open_modal') {
      this.openCreateNameModal()
      return
    }
    if (id === 'create_back') {
      this.closeCreateNameModal()
      this.screen = 'charselect'
      return
    }
    if (id === 'create_confirm') {
      this.submitCreateCharacter()
      return
    }
    if (id === 'create_cancel') {
      this.closeCreateNameModal()
      return
    }
    if (id === 'modal_disconnect_ok') {
      this.panels.disconnectModalOpen = false
      this.panels.closeAllOverlays()
      this.client.close()
      this.enterLoginScreen()
      return
    }
    if (id === 'npc_talk' && this.popupNpc) {
      this.openNpcDialog(this.popupNpc.placement.def)
      return
    }
    if (id === 'npc_quest' && this.popupNpc) {
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      const qSt = this.panels.getNpcQuestStatus(def.id, this.activeQuestSlots, this.acceptableQuests, this.bagItems)
      const tab: 0 | 1 = qSt.turnIn.length > 0 || qSt.inProgress.length > 0 ? 0 : 1
      this.panels.openQuestPanel(tab, def.id)
      return
    }
    if (id === 'npc_learn_skill' && this.popupNpc) {
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      this.skillFeatureMode = false
      this.toggleSkillWindow(true)
      this.showToast(`已打开 [${def.fieldName}] 技能学习面板（选中技能可升级/学习）`, 140)
      return
    }
    if (id.startsWith('npc_movetown:') && this.popupNpc) {
      const targetV = parseInt(id.split(':')[1], 10)
      this.popupNpc = null
      void this.teleportToVillage(targetV)
      return
    }
    if (id.startsWith('npc_shop:') && this.popupNpc) {
      const shopId = parseInt(id.split(':')[1], 10)
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      void this.panels.openNpcShop(def, shopId)
      return
    }
    if (id === 'npc_upgrade' && this.popupNpc) {
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      this.panels.openUpgradePanel(def)
      return
    }
    if (id === 'npc_disjoint' && this.popupNpc) {
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      this.panels.openDisjointPanel(def)
      return
    }
    if (id.startsWith('npc_product:') && this.popupNpc) {
      const shopId = parseInt(id.split(':')[1], 10)
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      void this.panels.openCompoundPanel(def, shopId, this.bagItems)
      return
    }
    if (id === 'npc_stamina' && this.popupNpc) {
      this.popupNpc = null
      this.client.sendRecoverStamina()
      return
    }
    if (id.startsWith('npc_role:') && this.popupNpc) {
      const roleLabel = id.slice('npc_role:'.length)
      const def = this.popupNpc.placement.def
      this.popupNpc = null
      this.panels.communityTitle = `${def.fieldName} · ${roleLabel}`
      this.panels.activePanel = 'community'
      this.panels.syncDomInputsVisibility()
      return
    }
    if (id === 'npc_passpad' && this.popupNpc) {
      // t112（t109 HINT-NPC-06）：二级密码 UI/协议未实现（全 src 无 passpad/二级密码 命中）→ 占位提示，不伪造协议。
      this.popupNpc = null
      this.showToast(NPC_PASSPAD_UNOPENED_TOAST, 160)
      return
    }
    if (id === 'npc_close') {
      this.popupNpc = null
      this.dialogNpc = null
      return
    }
    if (id === 'hud_townmap') {
      if (this.screen === 'town') {
        this.debugTeleportOpen = false
        this.panels.toggleTownMap(this.currentVillage)
      }
      return
    }
    if (id === 'hud_inv') {
      if (this.inventoryOpen && this.invMainTab === 0) {
        this.inventoryOpen = false
      } else {
        this.inventoryOpen = true
        this.invMainTab = 0
        this.topFloatingWindow = 'inv'
      }
      return
    }
    if (id === 'hud_avatar') {
      if (this.inventoryOpen && this.invMainTab === 1) {
        this.inventoryOpen = false
      } else {
        this.inventoryOpen = true
        this.invMainTab = 1
        this.topFloatingWindow = 'inv'
      }
      return
    }
    // 5 Bottom HUD Center Buttons -> Toggle Authentic Popup Menus (screenshots 4..8)
    if (id.startsWith('hud_menu:')) {
      const idx = parseInt(id.split(':')[1], 10) as 0 | 1 | 2 | 3 | 4
      this.popupNpc = null
      this.panels.activeHudMenu = this.panels.activeHudMenu === idx ? -1 : idx
      return
    }
    if (id.startsWith('gmenu:')) {
      this.handleGlobalMenuAction(id)
      return
    }
    if (id.startsWith('tmap:')) {
      this.handleTownMapAction(id)
      return
    }
    if (id === 'panel:close') {
      this.panels.closeAllOverlays()
      return
    }
    if (id.startsWith('quest:') || id.startsWith('safe:') || id.startsWith('mail:') || id.startsWith('shop:') ||
        id.startsWith('equip_pick:') || id.startsWith('upgrade:') || id.startsWith('disjoint:') ||
        id.startsWith('comp:') || id.startsWith('settings:')) {
      this.handlePanelAction(id)
      return
    }
    if (id.startsWith('dgsel:') || id.startsWith('dg:')) {
      this.handleDungeonAction(id)
      return
    }
    if (id === 'skill_close') {
      this.skillWindowOpen = false
      this.skillWinDragging = false
      return
    }
    if (id.startsWith('skill_tab:')) {
      this.skillWinTab = parseInt(id.split(':')[1], 10) as 0 | 1 | 2 | 3 | 4
      this.topFloatingWindow = 'skill'
      return
    }
    if (id === 'skill_toggle_ex') {
      this.skillFeatureMode = !this.skillFeatureMode
      this.topFloatingWindow = 'skill'
      return
    }
    if (id.startsWith('skill_pick_unlearned:')) {
      this.selectedLearnSkillId = parseInt(id.split(':')[1], 10)
      this.topFloatingWindow = 'skill'
      return
    }
    if (id.startsWith('skill_learn:')) {
      const sid = parseInt(id.split(':')[1], 10)
      const det = this.tooltipEngine.peekSkill(this.selfJob, sid)
      this.client.sendBuySkill(sid, 1, det?.isFeatureSkill ? 1 : 0)
      return
    }
    if (id === 'inv_close') {
      this.inventoryOpen = false
      this.invDragging = false
      return
    }
    if (id.startsWith('inv_main:')) {
      this.invMainTab = parseInt(id.split(':')[1], 10) as 0 | 1 | 2
      return
    }
    if (id.startsWith('inv_sub:')) {
      this.invSubTab = parseInt(id.split(':')[1], 10) as 0 | 1 | 2 | 3 | 4
      return
    }
    if (id === 'inv_sort') {
      const wire = this.invMainTab === 1 ? 1 : 0
      this.client.sendSortItem(wire)
      this.showToast(wire === 1 ? '已整理装扮栏' : '已整理物品栏', 90)
      return
    }
    if (id === 'inv_av_up') {
      this.invAvatarScrollRow = Math.max(0, this.invAvatarScrollRow - 1)
      return
    }
    if (id === 'inv_av_dn') {
      this.invAvatarScrollRow = Math.min(9, this.invAvatarScrollRow + 1)
      return
    }
    if (id === 'townmap_close') {
      this.debugTeleportOpen = false
      return
    }
    if (id.startsWith('townmap_v:')) {
      this.townMapSelectedVillage = parseInt(id.split(':')[1], 10)
      return
    }
    if (id.startsWith('townmap_go:')) {
      const [, vs, as] = id.split(':')
      void this.teleportToVillage(parseInt(vs, 10), parseInt(as, 10))
      return
    }
  }

  private handleGlobalMenuAction(id: string): void {
    this.panels.activeHudMenu = -1
    if (id === 'gmenu:inv') {
      this.inventoryOpen = true
      this.invMainTab = 0
      this.topFloatingWindow = 'inv'
    } else if (id === 'gmenu:skill') {
      this.skillFeatureMode = false
      this.toggleSkillWindow(true)
    } else if (id === 'gmenu:exskill') {
      this.skillFeatureMode = true
      this.toggleSkillWindow(true)
    } else if (id === 'gmenu:charinfo') {
      this.panels.activePanel = this.panels.activePanel === 'charinfo' ? 'none' : 'charinfo'
    } else if (id === 'gmenu:favor') {
      this.panels.communityTitle = 'NPC 好感度信息'
      this.panels.activePanel = 'community'
    } else if (id === 'gmenu:quest_all') {
      this.panels.openQuestPanel(1)
    } else if (id === 'gmenu:quest_active') {
      this.panels.openQuestPanel(0)
    } else if (id === 'gmenu:prof') {
      // t22 协议 UI：副职业面板（装备修理/分解/制作/附魔边界；替代旧的只读社区面板入口）。
      if (!protocolUi.handleEvent({ type: 'open', panel: 'expert' })) this.showToast('协议 UI 未就绪', 120)
    } else if (id === 'gmenu:map') {
      if (this.screen === 'town') this.panels.toggleTownMap(this.currentVillage)
    } else if (id.startsWith('gmenu:comm:')) {
      // t22 协议 UI：社交入口 → 协议面板（队伍/好友/黑名单师徒/公会）；其它标题仍走原社区面板。
      const sub = id.slice('gmenu:comm:'.length)
      const panel: string | null = sub === '队伍信息' ? 'party' : sub === '公会' ? 'guild' : (sub === '好友' || sub === '黑名单' || sub === '师徒') ? 'friends' : null
      if (panel) {
        if (!protocolUi.handleEvent({ type: 'open', panel: panel as ProtocolPanelId })) this.showToast('协议 UI 未就绪', 120)
      } else {
        this.panels.communityTitle = sub
        this.panels.activePanel = 'community'
      }
    } else if (id === 'gmenu:mailbox') {
      this.pendingOpenMailbox = true
      this.client.sendMailboxOpen()
    } else if (id === 'gmenu:pvp') {
      // t22 协议 UI：决斗场面板（P0/P1 决斗流程）；点按钮发出真实协议帧。
      if (!protocolUi.handleEvent({ type: 'open', panel: 'pvp' })) this.showToast('协议 UI 未就绪', 120)
    } else if (id === 'gmenu:auction') {
      // t22 协议 UI：拍卖行面板（搜索/翻页/出价/一口价/上架/取消）；服务端 0:197 判定开放状态。
      if (!protocolUi.handleEvent({ type: 'open', panel: 'auction' })) this.showToast('协议 UI 未就绪', 120)
    } else if (id.startsWith('gmenu:proto:')) {
      // 协议面板显式入口（gmenu:proto:trade / gmenu:proto:store / gmenu:proto:itemlock 等）。
      const panel = id.slice('gmenu:proto:'.length) as ProtocolPanelId
      if (!protocolUi.handleEvent({ type: 'open', panel })) this.showToast('协议 UI 未就绪', 120)
    } else if (id === 'gmenu:goldmarket') {
      this.showToast('暂时关闭金币寄售系统。', 130)
    } else if (id === 'gmenu:record') {
      this.showToast('浏览器端可使用系统录屏捕获 60fps WebGL2 画面', 130)
    } else if (id === 'gmenu:cashshop') {
      this.inventoryOpen = true
      this.invMainTab = 1
      this.topFloatingWindow = 'inv'
      this.showToast(`当前账号点券余额：${this.cera} 点券`, 130)
    } else if (id === 'gmenu:settings') {
      this.panels.activePanel = 'settings'
    } else if (id === 'gmenu:keybinds') {
      this.panels.activePanel = 'keybinds'
    } else if (id === 'gmenu:charselect') {
      if (this.screen === 'dungeon') {
        this.client.sendGiveupGame()
      }
      this.panels.closeAllOverlays()
      this.requestReturnToCharSelect()
    } else if (id === 'gmenu:chselect') {
      this.panels.closeAllOverlays()
      this.client.close()
      void this.enterChannelSelect()
    } else if (id === 'gmenu:returntown') {
      if (this.screen === 'dungeon') {
        this.client.sendGiveupGame()
      }
    } else if (id === 'gmenu:exit') {
      this.panels.closeAllOverlays()
      this.client.close()
      this.enterLoginScreen()
    }
    this.panels.syncDomInputsVisibility()
  }

  private handleTownMapAction(id: string): void {
    if (id === 'tmap:close') {
      this.panels.toggleTownMap(this.currentVillage)
    } else if (id === 'tmap:search_btn') {
      const inp = document.getElementById('townmap-search-input') as HTMLInputElement | null
      this.panels.townMapSearchQuery = inp?.value.trim() ?? ''
    } else if (id === 'tmap:toggle_func_drop') {
      this.panels.townMapFuncDropOpen = !this.panels.townMapFuncDropOpen
      this.panels.townMapQuestDropOpen = false
    } else if (id === 'tmap:toggle_quest_drop') {
      this.panels.townMapQuestDropOpen = !this.panels.townMapQuestDropOpen
      this.panels.townMapFuncDropOpen = false
    } else if (id.startsWith('tmap:set_func:')) {
      this.panels.townMapFuncFilterIdx = parseInt(id.split(':')[2], 10)
      this.panels.townMapFuncDropOpen = false
    } else if (id.startsWith('tmap:set_quest:')) {
      this.panels.townMapQuestFilterIdx = parseInt(id.split(':')[2], 10)
      this.panels.townMapQuestDropOpen = false
    } else if (id.startsWith('tmap:region:')) {
      const reg = id.split(':')[2] as 'arad' | 'heaven'
      this.panels.townMapRegion = reg
      this.panels.ensureTownMapSheet(reg)
    } else if (id.startsWith('tmap:go:')) {
      const parts = id.split(':')
      const v = parseInt(parts[2], 10)
      const a = parseInt(parts[3], 10)
      this.panels.townMapFuncDropOpen = false
      this.panels.townMapQuestDropOpen = false
      void this.teleportToVillage(v, a)
    }
  }

  private handlePanelAction(id: string): void {
    // Quest actions
    if (id.startsWith('quest:tab:')) {
      this.panels.questTab = parseInt(id.split(':')[2], 10) as 0 | 1
      this.panels.questScroll = 0
      return
    }
    if (id === 'quest:clear_npc_filter') {
      this.panels.questFilterNpcId = 0
      return
    }
    if (id.startsWith('quest:pick:')) {
      this.panels.selectedQuestId = parseInt(id.split(':')[2], 10)
      this.panels.selectedRewardIdx = 0
      return
    }
    if (id === 'quest:up') { this.panels.questScroll = Math.max(0, this.panels.questScroll - 1); return }
    if (id === 'quest:dn') { this.panels.questScroll++; return }
    if (id.startsWith('quest:sel_rw:')) {
      this.panels.selectedRewardIdx = parseInt(id.split(':')[2], 10)
      return
    }
    if (id.startsWith('quest:accept:')) {
      const qid = parseInt(id.split(':')[2], 10)
      this.client.sendAcceptQuest(qid)
      return
    }
    if (id.startsWith('quest:abandon:')) {
      const qid = parseInt(id.split(':')[2], 10)
      this.client.sendGiveupQuest(qid)
      return
    }
    if (id.startsWith('quest:trigger:')) {
      const qid = parseInt(id.split(':')[2], 10)
      this.client.sendQuestTrigger(qid, 0)
      return
    }
    if (id.startsWith('quest:finish:')) {
      const qid = parseInt(id.split(':')[2], 10)
      const q = this.catalog.peekQuest(qid)
      const selIdx = q && q.selectRewards.length > 0 ? this.panels.selectedRewardIdx : -1
      this.client.sendFinishQuest(qid, selIdx, 1)
      return
    }

    // Safe / Storage actions (`wire 2 <-> wire 0`)
    if (id === 'safe:sort') {
      this.client.sendSortItem(2)
      this.showToast('已整理金库', 90)
      return
    }
    if (id === 'safe:up') { this.panels.safeScrollRow = Math.max(0, this.panels.safeScrollRow - 1); return }
    if (id === 'safe:dn') { this.panels.safeScrollRow++; return }
    if (id.startsWith('safe:bagtab:')) {
      this.panels.safeBagTab = parseInt(id.split(':')[2], 10) as 0 | 1 | 2 | 3 | 4
      return
    }
    if (id.startsWith('safe:deposit:')) {
      const bagSlot = parseInt(id.split(':')[2], 10)
      const cell = this.bagItems.get(bagSlot)
      if (!cell) return
      let dstSlot = -1
      for (let s = 0; s < this.cargoCapacity; s++) {
        const existing = this.cargoItems.get(s)
        const det = this.tooltipEngine.peekItem(cell.itemId)
        if (!existing || (det?.kind === 'stackable' && existing.itemId === cell.itemId)) {
          dstSlot = s
          break
        }
      }
      if (dstSlot < 0) {
        this.showToast('金库空间已满', 120)
        return
      }
      const det = this.tooltipEngine.peekItem(cell.itemId)
      const cnt = det && det.kind !== 'stackable' ? 1 : Math.max(1, cell.count)
      this.client.sendMoveItem(0, bagSlot, cell.itemId, cnt, 2, dstSlot, this.cargoItems.get(dstSlot)?.itemId ?? 0)
      return
    }
    if (id.startsWith('safe:withdraw:')) {
      const cargoSlot = parseInt(id.split(':')[2], 10)
      const cell = this.cargoItems.get(cargoSlot)
      if (!cell) return
      const det = this.tooltipEngine.peekItem(cell.itemId)
      const [lo, hi] = det?.bagSlotRange ?? [9, 40]
      let dstBagSlot = -1
      for (let s = lo; s <= hi; s++) {
        const existing = this.bagItems.get(s)
        if (!existing || (det?.kind === 'stackable' && existing.itemId === cell.itemId)) {
          dstBagSlot = s
          break
        }
      }
      if (dstBagSlot < 0) {
        this.showToast('对应背包分类栏已满，无法取出', 120)
        return
      }
      const cnt = det && det.kind !== 'stackable' ? 1 : Math.max(1, cell.count)
      this.client.sendMoveItem(2, cargoSlot, cell.itemId, cnt, 0, dstBagSlot, this.bagItems.get(dstBagSlot)?.itemId ?? 0)
      return
    }

    // Mailbox actions
    if (id.startsWith('mail:tab:')) {
      this.panels.mailTab = parseInt(id.split(':')[2], 10) as 0 | 1
      this.panels.syncDomInputsVisibility()
      return
    }
    if (id === 'mail:refresh') {
      this.client.sendMailboxOpen()
      return
    }
    if (id === 'mail:up') { this.panels.mailScroll = Math.max(0, this.panels.mailScroll - 1); return }
    if (id === 'mail:dn') { this.panels.mailScroll++; return }
    if (id.startsWith('mail:pick:')) {
      this.panels.selectedMailKey = id.slice('mail:pick:'.length)
      if (this.panels.selectedMailKey.startsWith('let:')) {
        const mid = parseInt(this.panels.selectedMailKey.split(':')[1], 10)
        const letRow = this.mailLetters.find((l) => l.mailId === mid)
        if (letRow && letRow.state === 1) {
          letRow.state = 2
          this.client.sendMailChangeStat(mid, 2)
        }
      }
      return
    }
    if (id.startsWith('mail:claim:')) {
      this.client.sendMailExtract(parseInt(id.split(':')[2], 10))
      return
    }
    if (id.startsWith('mail:del:')) {
      this.client.sendMailChangeStat(parseInt(id.split(':')[2], 10), 0)
      return
    }
    if (id.startsWith('mail:pick_att:')) {
      const sl = parseInt(id.split(':')[2], 10)
      this.panels.mailAttachBagSlot = this.panels.mailAttachBagSlot === sl ? -1 : sl
      return
    }
    if (id === 'mail:send_submit') {
      const payload = this.panels.getMailComposePayload()
      if (!payload.to) {
        this.showToast('请输入收件人角色名字', 120)
        return
      }
      const attCell = this.panels.mailAttachBagSlot >= 9 ? this.bagItems.get(this.panels.mailAttachBagSlot) : undefined
      const det = attCell ? this.tooltipEngine.peekItem(attCell.itemId) : null
      const cnt = attCell ? (det && det.kind !== 'stackable' ? 1 : attCell.count) : 0
      this.client.sendMailSend(
        payload.to,
        payload.gold,
        0,
        attCell?.slot ?? 0,
        attCell?.itemId ?? 0,
        cnt,
        payload.body,
      )
      return
    }

    // Shop actions
    if (id.startsWith('shop:pick:')) {
      this.panels.selectedShopItemId = parseInt(id.split(':')[2], 10)
      return
    }
    if (id === 'shop:up') { this.panels.shopScroll = Math.max(0, this.panels.shopScroll - 1); return }
    if (id === 'shop:dn') { this.panels.shopScroll++; return }
    if (id.startsWith('shop:buy:')) {
      const cnt = parseInt(id.split(':')[2], 10)
      if (this.panels.selectedShopItemId > 0 && this.panels.shopId > 0) {
        this.client.sendBuyItem(this.panels.selectedShopItemId, cnt, this.panels.shopId)
      }
      return
    }
    if (id.startsWith('shop:bagtab:')) {
      this.panels.shopBagTab = parseInt(id.split(':')[2], 10) as 0 | 1 | 2 | 3
      return
    }
    if (id.startsWith('shop:sell:')) {
      const sl = parseInt(id.split(':')[2], 10)
      const cell = this.bagItems.get(sl)
      if (!cell) return
      const det = this.tooltipEngine.peekItem(cell.itemId)
      const cnt = det && det.kind !== 'stackable' ? 1 : Math.max(1, cell.count)
      this.client.sendSellItem(0, sl, cnt)
      return
    }
    if (id === 'shop:repair_all') {
      let repairedAny = false
      for (const wn of this.wornSlots.values()) {
        if (wn.slot >= 9) {
          this.client.sendRepairEquip(3, wn.slot, this.panels.shopId || 2)
          repairedAny = true
        }
      }
      if (!repairedAny) this.showToast('当前没有穿戴需要修理的装备', 110)
      return
    }

    // Upgrade / Disjoint / Compound / Settings
    if (id.startsWith('equip_pick:')) {
      this.panels.selectedEquipBagSlot = parseInt(id.split(':')[1], 10)
      return
    }
    if (id === 'upgrade:exec') {
      const cell = this.bagItems.get(this.panels.selectedEquipBagSlot)
      const carbon = findBagSlotByItemId(this.bagItems, 3171)
      if (cell && carbon) {
        this.client.sendUpgradeItem(cell.slot, cell.itemId, carbon.slot)
      }
      return
    }
    if (id === 'disjoint:exec') {
      const cell = this.bagItems.get(this.panels.selectedEquipBagSlot)
      if (cell) this.client.sendDisjointItem(cell.slot, 0)
      return
    }
    if (id.startsWith('comp:pick:')) {
      const rid = parseInt(id.split(':')[2], 10)
      this.panels.selectedRecipeId = rid
      const bagMatch = findBagSlotByItemId(this.bagItems, rid)
      if (bagMatch && this.panels.panelNpc?.roles.every((r) => r.role !== 'product item')) {
        this.panels.compoundMode = 0
        this.panels.compoundBagSlot = bagMatch.slot
      } else {
        this.panels.compoundMode = 1
      }
      return
    }
    if (id === 'comp:exec') {
      if (this.panels.compoundMode === 0 && this.panels.compoundBagSlot >= 9) {
        this.client.sendCompoundItem(this.panels.compoundBagSlot, 0, 1)
      } else if (this.panels.selectedRecipeId > 0) {
        this.client.sendCompoundItem(this.panels.selectedRecipeId, 1, 1)
      }
      return
    }
    if (id === 'settings:toggle_audio') {
      // t137：旧实现只翻转 enabled（不 unlock、不停/恢复 BGM）。
      // 开：走 unlock（AudioContext.resume 需用户手势；成功后 unlock 会恢复 desiredBgmTag）；
      // 关：setEnabled(false) 停 BGM 并保留 desiredBgmTag，重新开启时恢复。
      const nextOn = !this.audio.enabled
      this.audioMutedByUser = !nextOn
      if (nextOn) {
        void this.audio.unlock().then(() => {
          this.btnAudio.textContent = this.audio.enabled ? '音效：已开启' : '音效：已静音'
        })
      } else {
        void this.audio.setEnabled(false)
        this.btnAudio.textContent = '音效：已静音'
      }
      return
    }
    if (id === 'settings:toggle_tip') {
      this.tooltipDetailedMode = !this.tooltipDetailedMode
    }
  }

  private handleDungeonAction(id: string): void {
    if (id === 'dgsel:leave') {
      this.client.sendLeaveDungeonSelect()
      this.screen = 'town'
      return
    }
    if (id.startsWith('dgsel:world:')) {
      const wid = parseInt(id.split(':')[2], 10)
      void this.dungeon.selectWorldMapRegion(wid, this.activeQuests)
      return
    }
    if (id.startsWith('dgsel:pick:')) {
      const did = parseInt(id.split(':')[2], 10)
      this.dungeon.selectedDungeonId = did
      const maxD = this.dungeon.getMaxUnlockedDifficulty(did)
      if (this.dungeon.selectedDifficulty > maxD) this.dungeon.selectedDifficulty = 0
      return
    }
    if (id.startsWith('dgsel:diff:')) {
      this.dungeon.selectedDifficulty = parseInt(id.split(':')[2], 10)
      return
    }
    if (id === 'dgsel:enter') {
      this.dungeon.requestEnterSelectedDungeon(this.buildDungeonPlayerContext())
      return
    }
    if (id === 'dg:giveup') {
      this.client.sendGiveupGame()
      return
    }
    if (id === 'dg:use_coin') {
      this.client.sendUseCoin(this.selfActorId)
      return
    }
    if (id.startsWith('dg:pickup:')) {
      const objId = parseInt(id.split(':')[2], 10)
      const drop = this.dungeon.drops.find((d) => d.objId === objId)
      if (drop && !drop.pickedSent) {
        drop.pickedSent = true
        this.dungeon.notePickupRequest(drop.objId)
        this.client.sendGetItem(drop.objId, drop.x, drop.y)
      }
      return
    }
    if (id === 'dg:to_cards') {
      this.dungeon.enterCardFlipPhase()
      return
    }
    if (id.startsWith('dg:card:')) {
      const [, , tStr, iStr] = id.split(':')
      this.client.sendSelectCard(parseInt(tStr, 10) as 0 | 1, parseInt(iStr, 10))
      return
    }
    if (id.startsWith('dg:eplp:')) {
      const cmd = parseInt(id.split(':')[2], 10) as 0 | 1 | 2
      this.client.sendEplpCommand(1, cmd)
      if (cmd === 0) {
        // Replay same dungeon after brief server settlement cleanup
        const dgId = this.dungeon.activeDungeonId
        const diff = this.dungeon.activeDifficulty
        setTimeout(() => {
          if (this.client.connected) this.client.sendSelectDungeon(dgId, diff, 0)
        }, 380)
      }
    }
  }

  private buildDungeonPlayerContext(): DungeonPlayerContext {
    let eqPhys = 0
    let eqMag = 0
    for (const wn of this.wornSlots.values()) {
      const det = this.tooltipEngine.peekItem(wn.itemId)
      if (det) {
        const upg = wn.upgrade > 0 ? Math.round(wn.upgrade * (det.minLevel + 8) * 1.4) : 0
        eqPhys += det.rawEquipPhysAtk + (det.wearSlot === 9 ? upg : 0)
        eqMag += det.rawEquipMagAtk + (det.wearSlot === 9 ? upg : 0)
      }
    }
    const str = this.selfStats?.str ?? 60 + this.selfLevel * 4
    const intV = this.selfStats?.int ?? 60 + this.selfLevel * 4
    return {
      selfActorId: this.selfActorId,
      selfName: this.selfName,
      selfJob: this.selfJob,
      selfGrowType: this.selfGrowType,
      selfAwakening: this.selfAwakening,
      selfLevel: this.selfLevel,
      selfMoveSpeed: this.selfMoveSpeed,
      selfJumpPower: this.selfStats?.jumpPower,
      selfAttackSpeed: this.selfAttackSpeed,
      selfCastSpeed: this.selfCastSpeed,
      selfHitRecovery: this.selfStats?.hitRecovery,
      selfRig: this.selfRig,
      physAtk: Math.round(eqPhys * (1 + str / 250) + str * 1.3),
      magAtk: Math.round(eqMag * (1 + intV / 250) + intV * 1.3),
      hpCur: this.hpCur,
      hpMax: this.hpMax,
      mpCur: this.mpCur,
      mpMax: this.mpMax,
      gold: this.gold,
      coins: this.coins,
      fatigueUsed: this.fatigueUsed,
      fatigueMax: this.fatigueMax,
      bagItems: this.bagItems,
      quickSkills: this.quickSkills,
      allSkillSlots: this.allSkillSlots,
      activeQuests: this.activeQuests,
      onModifyHpMp: (hp, mp) => {
        this.hpCur = Math.max(0, Math.min(this.hpMax, hp))
        this.mpCur = Math.max(0, Math.min(this.mpMax, mp))
      },
      onToast: (msg, ticks) => this.showToast(msg, ticks),
      onHoverTooltip: (tip) => {
        this.activeTooltip = tip
      },
    }
  }

  private buildPanelRenderContext(): PanelRenderContext {
    const mp = this.input.getMousePos()
    return {
      inDungeon: this.screen === 'dungeon',
      mouseX: mp.x,
      mouseY: mp.y,
      mouseDown: mp.down,
      elapsedMs: this.elapsedMs,
      selfJob: this.selfJob,
      selfGrowType: this.selfGrowType,
      selfAwakening: this.selfAwakening,
      selfLevel: this.selfLevel,
      selfName: this.selfName,
      selfX: this.selfX,
      selfY: this.selfY,
      currentVillage: this.currentVillage,
      currentArea: this.currentArea,
      exp: this.exp,
      sp: this.sp,
      gold: this.gold,
      cera: this.cera,
      winPoint: this.winPoint,
      stamina: this.stamina,
      hpCur: this.hpCur,
      hpMax: this.hpMax,
      mpCur: this.mpCur,
      mpMax: this.mpMax,
      stats: this.selfStats,
      selfRig: this.selfRig,
      selfWorn: this.selfWorn,
      wornSlots: this.wornSlots,
      bagItems: this.bagItems,
      cargoItems: this.cargoItems,
      cargoCapacity: this.cargoCapacity,
      activeQuestSlots: this.activeQuestSlots,
      acceptableQuests: this.acceptableQuests,
      mailAttachments: this.mailAttachments,
      mailLetters: this.mailLetters,
      onlinePeerNames: Array.from(this.peers.values()).map((p) => `Lv.${p.level} ${p.name}`),
      tooltipDetailedMode: this.tooltipDetailedMode,
      buttons: this.buttons,
      onHoverTooltip: (tip) => {
        this.activeTooltip = tip
      },
    }
  }

  // ============================================================================
  // Master WebGL2 Render Pipeline (960x480 = 640x480 Game + 320x480 Docked Chat)
  // ============================================================================
  private render(): void {
    this.buttons.length = 0
    this.rightClickZones.length = 0
    this.skillSlotRects.length = 0
    this.itemSlotRects.length = 0
    this.activeTooltip = null
    const r = this.renderer
    r.begin(0.03, 0.04, 0.07)

    // 1. Clip Main Game Viewport strictly to (0, 0, 640, 480)
    r.setScissor(0, 0, 640, 480)
    switch (this.screen) {
      case 'boot':
      case 'login':
        this.renderHallBackdrop()
        break
      case 'channel':
        this.renderChannelSelect()
        break
      case 'charselect':
        this.renderCharacterSelect()
        break
      case 'create':
        this.renderCreateCharacter()
        break
      case 'town': {
        this.renderTownWorld()
        this.renderTownHud()
        // t110（t97 §6）：城镇底部引导条（PVF `tutorial_text_6` 原文；X 关闭后本会话不再显示）
        this.renderTownGuideBar()
        // t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 图文提示（首进城展示第 1 条；下一条/关闭；状态机 PC 未实测）
        this.tutorialTipState = autoShowTutorialTip(this.tutorialTipState, this.tutorialTips.length)
        const pCtx = this.buildPanelRenderContext()
        if (this.panels.activePanel !== 'none') {
          this.panels.renderActivePanel(pCtx)
        }
        if (this.topFloatingWindow === 'skill') {
          if (this.inventoryOpen) this.renderInventoryWindow()
          if (this.skillWindowOpen) this.renderSkillWindow()
        } else {
          if (this.skillWindowOpen) this.renderSkillWindow()
          if (this.inventoryOpen) this.renderInventoryWindow()
        }
        if (this.popupNpc) this.renderNpcPopupMenu()
        if (this.dialogNpc) this.renderNpcDialogWindow()
        if (this.debugTeleportOpen) this.renderTownMapOverlay()
        if (this.panels.activeHudMenu >= 0) this.panels.renderHudPopupMenu(pCtx)
        if (this.panels.townMapOpen) this.panels.renderTownMap(pCtx)
        if (this.activeTooltip && !this.slotDrag?.dragging && !this.dialogNpc) {
          this.renderActiveTooltip(this.activeTooltip)
        }
        if (this.slotDrag?.dragging) {
          this.renderDraggedSlotGhost()
        }
        // t116：图文提示弹窗（覆盖在城镇各面板之上；按钮在 buttons 末尾 → 命中优先）
        this.renderTutorialTipModal()
        break
      }
      case 'dungeon_select': {
        const mp = this.input.getMousePos()
        this.dungeon.renderDungeonSelect(mp.x, mp.y, mp.down, this.buildDungeonPlayerContext(), this.buttons)
        break
      }
      case 'dungeon': {
        const mp = this.input.getMousePos()
        const dCtx = this.buildDungeonPlayerContext()
        const pCtx = this.buildPanelRenderContext()
        this.dungeon.renderDungeonWorld(this.elapsedMs, mp.x, mp.y, mp.down, dCtx, this.buttons)
        this.renderTownHud()
        if (this.panels.activePanel !== 'none') this.panels.renderActivePanel(pCtx)
        if (this.topFloatingWindow === 'skill') {
          if (this.inventoryOpen) this.renderInventoryWindow()
          if (this.skillWindowOpen) this.renderSkillWindow()
        } else {
          if (this.skillWindowOpen) this.renderSkillWindow()
          if (this.inventoryOpen) this.renderInventoryWindow()
        }
        if (this.panels.activeHudMenu >= 0) this.panels.renderHudPopupMenu(pCtx)
        if (this.activeTooltip && !this.slotDrag?.dragging) {
          this.renderActiveTooltip(this.activeTooltip)
        }
        if (this.slotDrag?.dragging) {
          this.renderDraggedSlotGhost()
        }
        break
      }
    }

    // t22 协议 UI（t20 挂载）：绘制在 640×480 游戏视口内（switch 之后、断连弹窗/聊天栏/光标之前）；
    // 坐标 960×480 逻辑坐标，模块内部按 screen 判断仅 town/dungeon/dungeon_select 绘制。
    {
      const mp = this.input.getMousePos()
      protocolUi.render({
        draw: {
          rect: (x, y, w, h, rr, gg, bb, aa) => r.drawRect(x, y, w, h, rr, gg, bb, aa),
          outline: (x, y, w, h, rr, gg, bb, aa, t = 1) => r.drawOutline(x, y, w, h, rr, gg, bb, aa, t),
          text: (txt, x, y, opt) => {
            this.text.drawText(txt, x, y, opt)
          },
          measure: (txt, size = 12, bold = false) => this.text.measureWidth(txt, size, bold),
        },
        mouseX: mp.x,
        mouseY: mp.y,
      })
      protocolUi.syncDomInputs()
    }

    if (this.panels?.disconnectModalOpen) {
      this.panels.renderDisconnectModal(this.buildPanelRenderContext())
    }

    if (this.statusToastTimer > 0 && this.statusToast) {
      const tw = this.text.measureWidth(this.statusToast, 12, false) + 24
      const tx = Math.round(320 - tw * 0.5)
      r.drawRect(tx, 52, tw, 24, 0.04, 0.08, 0.14, 0.92)
      r.drawOutline(tx, 52, tw, 24, 0.45, 0.68, 0.95, 0.95, 1)
      this.text.drawText(this.statusToast, 320, 58, { align: 'center', r: 1, g: 0.92, b: 0.62 })
    }

    // 2. Render Always-Docked Right Chat Panel at (640, 0, 320, 480)
    r.setScissor(640, 0, 320, 480)
    this.renderDockedChatPanel()

    // 3. Clear scissor and draw authentic A12 Gauntlet Cursor on top
    r.clearScissor()
    this.renderGauntletCursor()

    r.end()
  }

  private getFrame(imgPath: string, idx: number): GpuSpriteFrame | null {
    const sh = this.res.ensureImg(imgPath)
    return sh?.frames[idx] ?? null
  }

  private drawImgFrame(
    imgPath: string,
    idx: number,
    x: number,
    y: number,
    useKeyOffset = false,
    wOverride?: number,
    hOverride?: number,
    alpha = 1,
    blend: BlendMode = BlendMode.Normal,
  ): GpuSpriteFrame | null {
    const f = this.getFrame(imgPath, idx)
    if (!f) return null
    const dx = useKeyOffset ? x + f.keyX : x
    const dy = useKeyOffset ? y + f.keyY : y
    this.renderer.drawSprite(
      f.gpu, f.sx, f.sy, f.w, f.h,
      dx, dy, wOverride ?? f.w, hOverride ?? f.h,
      false, 1, 1, 1, alpha, blend,
    )
    return f
  }

  /** Draw an interactive WindowCommon / NewSelectCharacter sprite button + label & register hit-box. */
  private drawSpriteButton(
    id: string,
    imgPath: string,
    frames: [number, number, number, number], // normal, hover, down, disabled
    x: number,
    y: number,
    label?: string,
    disabled = false,
  ): void {
    const f0 = this.getFrame(imgPath, frames[0])
    const w = f0?.w ?? 77
    const h = f0?.h ?? 23
    const mp = this.input.getMousePos()
    const hover = !disabled && mp.x >= x && mp.x <= x + w && mp.y >= y && mp.y <= y + h
    const fIdx = disabled ? frames[3] : hover ? (mp.down ? frames[2] : frames[1]) : frames[0]
    this.drawImgFrame(imgPath, fIdx, x, y)
    if (label) {
      this.text.drawText(label, x + w * 0.5, y + Math.floor((h - 14) * 0.5) + (hover && mp.down ? 1 : 0), {
        align: 'center',
        r: disabled ? 0.55 : 0.94,
        g: disabled ? 0.55 : 0.89,
        b: disabled ? 0.55 : 0.76,
      })
    }
    if (!disabled) this.buttons.push({ id, x, y, w, h })
  }

  /** Draw a classic DNF metallic dark-blue 9-slice window frame. */
  private drawDnfWindowBox(x: number, y: number, w: number, h: number, title?: string): void {
    const r = this.renderer
    r.drawRect(x, y, w, h, 0.04, 0.08, 0.14, 0.94)
    r.drawOutline(x, y, w, h, 0.42, 0.53, 0.66, 1, 1)
    r.drawOutline(x + 1, y + 1, w - 2, h - 2, 0.08, 0.14, 0.22, 1, 1)
    if (title) {
      r.drawRect(x + 2, y + 2, w - 4, 20, 0.09, 0.18, 0.30, 0.96)
      r.drawRect(x + 2, y + 22, w - 4, 1, 0.32, 0.44, 0.58, 0.9)
      this.text.drawText(title, x + w * 0.5, y + 5, { align: 'center', r: 0.95, g: 0.87, b: 0.66, bold: true })
    }
  }

  private renderHallBackdrop(): void {
    this.drawImgFrame(UI_IMGS.selectChar, 0, 0, 0)
  }

  // ---- Screen 1: Channel Select (`media_1798284115443_a0f8eb71.jpg`) ----
  private renderChannelSelect(): void {
    const r = this.renderer
    // Hall background + top-left Apostle Cain art + "选择频道" header
    this.drawImgFrame(UI_IMGS.selectChar, 0, 0, 0)
    this.drawImgFrame(UI_IMGS.channelBg, 2, 0, 0, true)
    this.drawImgFrame(UI_IMGS.channelBase, 0, 0, 0, true)

    // Main channel list frame (16, 77, 608, 352)
    r.drawRect(16, 77, 608, 352, 0.03, 0.07, 0.13, 0.78)
    r.drawOutline(16, 77, 608, 352, 0.40, 0.50, 0.62, 0.95, 1)
    r.drawOutline(17, 78, 606, 350, 0.10, 0.17, 0.26, 0.95, 1)
    r.drawRect(36, 350, 568, 1, 0.25, 0.36, 0.48, 0.7)

    // 3-column channel cards (186x40 each)
    const startX = 24
    const startY = 114
    const gapX = 197
    const gapY = 44
    const mp = this.input.getMousePos()

    for (let i = 0; i < this.channels.length; i++) {
      const ch = this.channels[i]
      const col = i % 3
      const row = Math.floor(i / 3)
      const cx = startX + col * gapX
      const cy = startY + row * gapY

      this.drawImgFrame(UI_IMGS.channelSlot, 0, cx, cy)
      const selected = i === this.selectedChannelIdx
      const hovered = mp.x >= cx && mp.x <= cx + 186 && mp.y >= cy && mp.y <= cy + 40
      if (selected || hovered) {
        r.drawRect(cx + 1, cy + 1, 184, 38, 0.18, 0.50, 0.92, selected ? 0.28 : 0.14, BlendMode.Additive)
        r.drawOutline(cx, cy, 186, 40, 0.48, 0.86, 1.0, selected ? 0.98 : 0.65, selected ? 2 : 1)
      }

      this.text.drawText(ch.displayName, cx + 42, cy + 12, { r: 0.95, g: 0.95, b: 0.98 })

      const loadRatio = ch.maxUsers > 0 ? ch.users / ch.maxUsers : 0
      const status =
        loadRatio < 0.4
          ? { txt: '顺畅', r: 0.22, g: 0.94, b: 0.42 }
          : loadRatio < 0.75
            ? { txt: '普通', r: 0.95, g: 0.82, b: 0.25 }
            : { txt: '拥挤', r: 0.96, g: 0.36, b: 0.25 }
      this.text.drawText(status.txt, cx + 178, cy + 14, { align: 'right', r: status.r, g: status.g, b: status.b })

      this.buttons.push({ id: `ch_slot:${i}`, x: cx, y: cy, w: 186, h: 40 })
    }

    // Refresh button (ChannelBase #3..6 at bottom-right of inner panel)
    this.drawSpriteButton('ch_refresh', UI_IMGS.channelBase, [3, 4, 5, 6], 568, 402)
    // "游戏开始" green button (NewSelectCharacter #7..10)
    this.drawSpriteButton('ch_start', UI_IMGS.selectChar, [7, 8, 9, 10], 261, 434, undefined, this.channels.length === 0)
    // "结束游戏" button (WindowCommon #90..93)
    this.drawSpriteButton('app_exit', UI_IMGS.winCommon, [90, 91, 92, 93], 534, 444, '结束游戏')
  }

  // ---- Screen 2: Character Select (`media_1798284160196_c15a6a5e.jpg`) ----
  private renderCharacterSelect(): void {
    const r = this.renderer
    // Hall background + "选择角色" header + top-right channel bonus box
    this.drawImgFrame(UI_IMGS.selectChar, 0, 0, 0)
    this.drawImgFrame(UI_IMGS.selectChar, 1, 0, 0, true)
    this.drawImgFrame(UI_IMGS.selectChar, 6, 406, 4)
    const chTitle = this.activeChannel?.displayName.split('.')[1] || '格兰之森'
    this.text.drawText(`通关[${chTitle}]的任意地下城，可`, 508, 9, { align: 'center', size: 11, r: 0.92, g: 0.87, b: 0.75 })
    this.text.drawText('以获得额外的频道经验值加成', 508, 23, { align: 'center', size: 11, r: 0.92, g: 0.87, b: 0.75 })

    // Inner character roster panel frame matching media_1798284160196_c15a6a5e.jpg
    r.drawRect(48, 49, 544, 372, 0.03, 0.07, 0.13, 0.62)
    r.drawOutline(48, 49, 544, 372, 0.40, 0.50, 0.62, 0.95, 1)
    r.drawRect(578, 51, 12, 368, 0.03, 0.06, 0.10, 0.78)
    this.drawImgFrame(UI_IMGS.chatVer4, 2, 578, 52)
    this.drawImgFrame(UI_IMGS.chatVer4, 4, 578, 406)

    // 2x4 Character Pedestal Grid inside (50, 52, 540, 368)
    const baseX = 56
    const baseY = 56
    const cellW = 130
    const cellH = 182

    for (let slot = 0; slot < 8; slot++) {
      const col = slot % 4
      const row = Math.floor(slot / 4)
      const sx = baseX + col * cellW
      const sy = baseY + row * cellH
      const ch = this.roster[slot]
      const footX = sx + 62
      const footY = sy + 132

      if (ch) {
        if (slot === this.selectedCharIdx) {
          r.drawRect(sx + 1, sy + 1, 123, 178, 0.12, 0.36, 0.68, 0.32, BlendMode.Additive)
        }
        // Active glowing cyan magic circle (#11)
        this.drawImgFrame(UI_IMGS.selectChar, 11, sx + 2, footY - 22, false, undefined, undefined, 0.95, BlendMode.Additive)

        // Real PVF multi-layer Paperdoll character + subclass growtype + worn avatars + weapon (Rest.ani)!
        const rig = this.rosterRigs.get(ch.index)
        if (rig) {
          this.catalog.drawPaperdoll(this.renderer, rig, 'rest', footX, footY, this.elapsedMs, false)
        }

        if (slot === this.selectedCharIdx) {
          this.drawImgFrame(UI_IMGS.selectChar, 3, sx, sy)
        }

        const subName = this.catalog.getSubclassDisplayName(ch.job, ch.growType, ch.awakening)
        const isSel = slot === this.selectedCharIdx
        this.text.drawText(`Lv.${ch.level} ${ch.name}`, footX, sy + 146, {
          align: 'center',
          r: isSel ? 1 : 0.88,
          g: isSel ? 0.96 : 0.88,
          b: isSel ? 0.78 : 0.88,
        })
        this.text.drawText(subName, footX, sy + 161, {
          align: 'center',
          r: 0.78,
          g: 0.84,
          b: 0.92,
        })

        this.buttons.push({ id: `char_slot:${slot}`, x: sx, y: sy, w: 125, h: 180 })
      } else {
        // Dim magic circle (#12 has black background -> BlendMode.Additive)
        this.drawImgFrame(UI_IMGS.selectChar, 12, sx + 2, footY - 22, false, undefined, undefined, 0.72, BlendMode.Additive)
      }
    }

    // Bottom 5 buttons matching media_1798284160196_c15a6a5e.jpg
    this.drawSpriteButton('char_create', UI_IMGS.winCommon, [90, 91, 92, 93], 58, 436, '创建角色')
    this.drawSpriteButton('char_delete', UI_IMGS.winCommon, [90, 91, 92, 93], 140, 436, '删除', this.roster.length === 0)
    this.drawSpriteButton('char_start', UI_IMGS.selectChar, [7, 8, 9, 10], 262, 428, undefined, this.roster.length === 0)
    this.drawSpriteButton('char_channels', UI_IMGS.winCommon, [90, 91, 92, 93], 424, 436, '选择频道')
    this.drawSpriteButton('app_exit', UI_IMGS.winCommon, [90, 91, 92, 93], 506, 436, '结束游戏')

    // Delete confirmation modal
    if (this.deleteConfirmOpen && this.roster[this.selectedCharIdx]) {
      const target = this.roster[this.selectedCharIdx]
      this.drawDnfWindowBox(190, 185, 260, 106, '删除角色确认')
      this.text.drawText(`确定要删除 [Lv.${target.level} ${target.name}] 吗？`, 320, 220, { align: 'center', r: 1, g: 0.85, b: 0.75 })
      this.drawSpriteButton('del_yes', UI_IMGS.winCommon, [90, 91, 92, 93], 236, 255, '确认')
      this.drawSpriteButton('del_no', UI_IMGS.winCommon, [90, 91, 92, 93], 326, 255, '取消')
    }
  }

  // ---- Screen 3: Create Character + Name Modal (`media_1798284187843_068fc701.jpg` & `media_1798284208912_e2237e0c.jpg`) ----
  private renderCreateCharacter(): void {
    const r = this.renderer
    const spec = CREATE_JOBS[this.createClassIdx]

    // Hall background + full-body class illustration + English/Chinese class emblem
    this.drawImgFrame(UI_IMGS.createChar, 0, 0, 0)
    this.drawImgFrame(UI_IMGS.createChar, spec.illustFrame, 0, 0, true)
    this.drawImgFrame(UI_IMGS.createChar, spec.logoFrame, 0, 0, true)

    // Right info card (288, 92, 304, 274) matching media_1798284187843_068fc701.jpg
    this.drawDnfWindowBox(288, 92, 304, 274)
    // Stat bars sprite (#37..42, #44: 282x71)
    this.drawImgFrame(UI_IMGS.createChar, spec.statFrame, 299, 102)
    // Lore box background (#43: 290x144)
    this.drawImgFrame(UI_IMGS.createChar, 43, 295, 177)

    // Render scrollable PVF job explanation from etc/jobexplanation.etc + etc/etc.chn.str
    const rawLore = this.catalog.jobs.get(spec.job)?.explanation ?? BASE_JOB_NAMES[spec.job]
    const wrapped = this.text.wrapLines(rawLore, 266, 12, false)
    const maxStart = Math.max(0, wrapped.length - 8)
    if (this.createScrollLine > maxStart) this.createScrollLine = maxStart

    r.setScissor(298, 180, 272, 138)
    for (let i = 0; i < 9; i++) {
      const li = this.createScrollLine + i
      if (li >= wrapped.length) break
      const ln = wrapped[li]
      const isHeader = ln.includes('<') && ln.includes('>')
      this.text.drawText(ln, 301, 182 + i * 16, {
        r: isHeader ? 0.98 : 0.88,
        g: isHeader ? 0.86 : 0.88,
        b: isHeader ? 0.52 : 0.88,
      })
    }
    r.setScissor(0, 0, 640, 480)

    // Scrollbar arrows on right edge of lore box
    this.drawSpriteButton('create_scroll_up', UI_IMGS.winCommon, [16, 17, 18, 19], 574, 180)
    this.drawSpriteButton('create_scroll_dn', UI_IMGS.winCommon, [22, 23, 24, 25], 574, 306)

    // "创建角色" & "返回" buttons inside bottom of info panel
    this.drawSpriteButton('create_open_modal', UI_IMGS.winCommon, [90, 91, 92, 93], 348, 336, '创建角色')
    this.drawSpriteButton('create_back', UI_IMGS.winCommon, [90, 91, 92, 93], 442, 336, '返回')

    // Bottom 7 class portraits (86x58 each, selected class raised 8px and grayscale frame +3)
    const pStartX = 13
    const pGap = 88
    const mp = this.input.getMousePos()
    for (let i = 0; i < CREATE_JOBS.length; i++) {
      const cj = CREATE_JOBS[i]
      const selected = i === this.createClassIdx
      const px = pStartX + i * pGap
      const py = selected ? 392 : 402
      const hov = !this.createNameModalOpen && mp.x >= px && mp.x <= px + 86 && mp.y >= py && mp.y <= py + 58
      const fIdx = selected ? cj.portraitBase + 3 : hov ? cj.portraitBase + 1 : cj.portraitBase
      this.drawImgFrame(UI_IMGS.createChar, fIdx, px, py)
      if (!this.createNameModalOpen) {
        this.buttons.push({ id: `create_job:${i}`, x: px, y: py, w: 86, h: 58 })
      }
    }

    // "请输入角色名字" Modal matching media_1798284208912_e2237e0c.jpg
    if (this.createNameModalOpen) {
      this.drawDnfWindowBox(140, 290, 200, 74)
      this.text.drawText('请输入角色名字', 240, 296, { align: 'center', r: 0.94, g: 0.89, b: 0.76 })
      // Input field sits at (154, 314, 172, 20) via #create-name-input CSS
      this.drawSpriteButton('create_confirm', UI_IMGS.winCommon, [82, 83, 84, 85], 196, 339, '确认')
      this.drawSpriteButton('create_cancel', UI_IMGS.winCommon, [82, 83, 84, 85], 246, 339, '取消')
    }
  }

  // ---- Screen 4: Seria's Room & All 9 Towns / 54 Rooms / 71 NPCs ----
  private renderTownWorld(): void {
    const r = this.renderer
    const map = this.currentMap
    if (!map) {
      r.drawRect(0, 0, 640, 480, 0.04, 0.05, 0.08, 1)
      this.text.drawText('正在从 PVF 加载区域地图资源…', 320, 220, { align: 'center', r: 0.9, g: 0.84, b: 0.65 })
      return
    }

    const cx = Math.round(this.camX)
    const cy = Math.round(this.camY)

    // 1. Parallax background animations ([distantback], [middleback])
    // Exact DNF.exe formula: horizontal scroll = cx * (scrollRate / 100), vertical scroll = cy + 120
    for (const layerName of ['distantback', 'middleback'] as const) {
      const rate = (layerName === 'distantback' ? map.farScroll : map.midScroll) / 100
      const scrollX = Math.round(cx * rate)
      const scrollY = cy + 120
      for (const a of map.anims) {
        if (a.layer !== layerName) continue
        if (a.isBackground) {
          this.drawTiledBackgroundAni(a.aniPath, scrollX, scrollY)
        } else {
          this.catalog.drawAniAt(r, a.aniPath, a.x - scrollX, a.y - a.z - scrollY, this.elapsedMs)
        }
      }
    }

    // 2. Base Floor Tiles ([tile] 480px coordinate space anchored to worldY = map.basicEndY -> top at map.basicEndY - 480)
    const baseTileTopY = map.basicEndY - 480
    for (let col = 0; col < map.tiles.length; col++) {
      const tr = map.tiles[col]
      if (!tr.layers.length) continue
      const wx = col * 224
      if (wx + 224 < cx - 32 || wx > cx + 672) continue
      for (const ly of tr.layers) {
        this.drawImgFrame(ly.imgPath, ly.frameIndex, wx - cx, baseTileTopY - cy, true)
      }
    }

    // 3. Extended Multi-Row Tiles ([extended tile] 2D grid: cols wide x map.extRowHeight rows starting at map.basicEndY)
    const extRowH = map.extRowHeight || 120
    for (let idx = 0; idx < map.extTiles.length; idx++) {
      const tr = map.extTiles[idx]
      if (!tr.layers.length) continue
      const col = idx % map.cols
      const row = Math.floor(idx / map.cols)
      const wx = col * 224
      const wy = map.basicEndY + row * extRowH
      if (wx + 224 < cx - 32 || wx > cx + 672 || wy + extRowH + 20 < cy || wy > cy + 490) continue
      for (const ly of tr.layers) {
        this.drawImgFrame(ly.imgPath, ly.frameIndex, wx - cx, wy - cy, true)
      }
    }

    // 4. [closeback] & [bottom] Map Animations (respecting world z: screenY = y - z - cy)
    for (const layerName of ['closeback', 'bottom'] as const) {
      for (const a of map.anims) {
        if (a.layer !== layerName) continue
        this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, this.elapsedMs)
      }
    }

    // 5. t99（用户 #5「地图传送门和 PC 不一致」；PVF 依据 t96 §4.4/§4.5#1）：城镇传送门自绘辅助标记（8px 脉冲条 + 浮动「→ 目标名」）
    //    是 Web 自加、PC 无此 UI（全 PVF 无 [portal] 标签；PC 门外观 = 地图 [animation] 的门柱/光效动画 GatePillar/GatePillarLight/
    //    GateLight1/GateBack/GateOutLight/Gate03/04 等，已由上方 [closeback]/[bottom] 与下方 [close] 层循环正常绘制）。
    //    → 默认关闭（TOWN_PORTAL_DEBUG_MARKERS=false）：不绘制脉冲条、不显示目标名；getPortalTargetLabel 仅调试对照时调用。
    if (TOWN_PORTAL_DEBUG_MARKERS) {
      const pulse = 0.32 + 0.22 * Math.sin(this.elapsedMs * 0.005)
      for (const p of map.portals) {
        const px = p.x + p.w * 0.5 - cx
        const py = p.y + p.h * 0.5 - cy
        if (px < -80 || px > 720 || py < -60 || py > 520) continue
        const isDungeon = p.targetVillage === -1
        const isGuild = p.targetVillage === -2
        const label = isDungeon
          ? '地下城区域'
          : isGuild
            ? '公会大厅'
            : this.getPortalTargetLabel(p.targetVillage, p.targetArea)
        r.drawRect(
          Math.round(px - Math.min(36, p.w * 0.4)),
          Math.round(py - 4),
          Math.round(Math.min(72, p.w * 0.8)),
          8,
          isDungeon ? 0.95 : 0.35,
          isDungeon ? 0.45 : 0.82,
          1.0,
          pulse * 0.55,
          BlendMode.Additive,
        )
        if (Math.hypot(this.selfX - (p.x + p.w * 0.5), this.selfY - (p.y + p.h * 0.5)) < 170) {
          this.text.drawText(`→ ${label}`, px, py - 18, {
            align: 'center',
            size: 11,
            r: isDungeon ? 1 : 0.65,
            g: isDungeon ? 0.76 : 0.94,
            b: 1,
          })
        }
      }
    }

    // 6. Y-Sorted [normal] Map Animations + Passive Objects + All NPCs + Online Peers + Self Player!
    interface YDrawable {
      sortY: number
      draw: () => void
    }
    const yList: YDrawable[] = []

    for (const a of map.anims) {
      if (a.layer !== 'normal') continue
      yList.push({
        sortY: a.y,
        draw: () => {
          this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, this.elapsedMs)
        },
      })
    }

    // All NPCs in this room
    for (const npc of map.npcs) {
      yList.push({
        sortY: npc.y,
        draw: () => this.renderSingleNpc(npc, cx, cy),
      })
    }

    // Other online players in this room
    for (const peer of this.peers.values()) {
      yList.push({
        sortY: peer.y,
        draw: () => {
          const sx = Math.round(peer.x - cx)
          const sy = Math.round(peer.y - cy)
          let topY = sy - 98
          if (peer.rig) {
            topY = this.catalog.drawPaperdoll(
              r,
              peer.rig,
              peer.movingTicks > 0 ? 'move' : 'rest',
              sx,
              sy,
              this.elapsedMs,
              peer.dir === 3,
            )
            if (peer.rig.titleName) {
              this.text.drawText(peer.rig.titleName, sx, topY - 30, { align: 'center', r: 0.98, g: 0.80, b: 0.28 })
            }
          }
          this.text.drawText(`Lv.${peer.level} ${peer.name}`, sx, topY - 15, { align: 'center', r: 0.90, g: 0.94, b: 1 })
        },
      })
    }

    // Self Player
    yList.push({
      sortY: this.selfY + 0.1,
      draw: () => {
        const sx = Math.round(this.selfX - cx)
        const sy = Math.round(this.selfY - cy)
        let topY = sy - 102
        if (this.selfRig) {
          const animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs
          topY = this.catalog.drawPaperdoll(
            r,
            this.selfRig,
            this.selfMotion,
            sx,
            sy,
            animTime,
            this.selfFacingLeft,
          )
          if (this.selfRig.titleName) {
            this.text.drawText(this.selfRig.titleName, sx, topY - 30, {
              align: 'center',
              r: 1.0,
              g: 0.76,
              b: 0.22,
              bold: true,
            })
          }
        }
        this.text.drawText(`Lv.${this.selfLevel} ${this.selfName}`, sx, topY - 15, {
          align: 'center',
          r: 0.96,
          g: 0.96,
          b: 0.96,
        })
      },
    })

    yList.sort((a, b) => a.sortY - b.sortY)
    for (const item of yList) item.draw()

    // 7. Foreground [close] Map Animations (e.g. GatePillar.ani, GatePillarLight.ani)
    for (const a of map.anims) {
      if (a.layer !== 'close') continue
      this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, this.elapsedMs)
    }

    // 8. Town Entering Title Cut-in Animation (centered at 320, 165)
    if (this.townTitleTimerMs > 0 && this.townTitleAniPath) {
      const alpha = Math.min(1, this.townTitleTimerMs / 500)
      this.catalog.drawAniAt(r, this.townTitleAniPath, 320, 150, 2400 - this.townTitleTimerMs, false, 0, 0, alpha)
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

  private renderSingleNpc(npc: MapNpcPlacement, cx: number, cy: number): void {
    const r = this.renderer
    const sx = Math.round(npc.x - cx)
    const sy = Math.round(npc.y - npc.z - cy)
    if (sx < -140 || sx > 780) return

    const isHover = this.hoveredNpc === npc
    if (!npc.def.directObjectRole) {
      r.drawShadow(sx, sy, 24, 8, 0.55)
    }

    // NPC 22 (Diamond Safe) has StorageDiamond.ani + Storage.ani; Note native NPC sprites face right/front by default
    const aniToUse = npc.def.storageDiamondAniPath || npc.def.fieldAniPath
    const res = this.catalog.drawAniAt(r, aniToUse, sx, sy, this.elapsedMs, false, 0, 0, 1)
    if (isHover) {
      // Subtle additive highlight pass on hover
      this.catalog.drawAniAt(r, aniToUse, sx, sy, this.elapsedMs, false, 0, 0, 0.25)
    }

    const labelY = Math.max(16, Math.round(res.topY - 16))
    this.text.drawText(npc.def.fieldName, sx, labelY, {
      align: 'center',
      r: isHover ? 1.0 : 0.78,
      g: isHover ? 0.95 : 0.92,
      b: isHover ? 0.55 : 0.62,
      bold: true,
    })

    // Floating quest scroll icon strictly when this NPC currently has active / turn-in / acceptable quests for player!
    const qStatus = this.panels.getNpcQuestStatus(npc.npcId, this.activeQuestSlots, this.acceptableQuests, this.bagItems)
    if (qStatus.hasAny) {
      const bob = Math.round(Math.sin(this.elapsedMs * 0.006 + npc.npcId) * 2.5)
      const isHighlight = qStatus.turnIn.length > 0 || qStatus.acceptable.length > 0
      if (isHighlight) {
        const glowPulse = 0.38 + 0.22 * Math.sin(this.elapsedMs * 0.008 + npc.npcId)
        this.drawImgFrame(UI_IMGS.questNpcIcon, 22, sx - 30, labelY - 46 + bob, false, undefined, undefined, glowPulse, BlendMode.Additive)
      }
      this.drawImgFrame(UI_IMGS.questNpcIcon, 23, sx - 30, labelY - 46 + bob, false, undefined, undefined, isHighlight ? 1 : 0.72)
    }

    // t121（t109 HINT-QUEST-04）：NPC 任务气泡（最小近似）——玩家靠近（≤ NPC_QUEST_BUBBLE_RANGE，与交互距离 95 一致）且该 NPC 有
    //   进行中/可交付任务、其 conditionMsg 非空（PVF quest.chn.str）时，在 NPC 头顶绘制气泡（头顶任务图标上方）。
    //   PC t97 state-05 实测文本「找赛丽亚谈谈。」出现在左侧任务详情窗；NPC 头顶气泡的位置/触发时机 PC 未实测 → 待证（见报告遗留）。
    if (!this.dialogNpc && Math.hypot(npc.x - this.selfX, npc.y - this.selfY) <= NPC_QUEST_BUBBLE_RANGE) {
      const bubble = buildNpcQuestBubble({ inProgress: qStatus.inProgress, turnIn: qStatus.turnIn })
      if (bubble) this.renderNpcQuestBubble(sx, labelY, bubble.text)
    }
  }

  /**
   * t121（t109 HINT-QUEST-04）：NPC 任务气泡绘制（最小近似：深底 + 金边 + 淡金字，≤3 行）。文本为 PVF `conditionMsg`（不新造）；
   * 位置在 NPC 名字（labelY）上方、头顶任务图标上方 6px。
   */
  private renderNpcQuestBubble(sx: number, labelY: number, text: string): void {
    const wrapped = this.text.wrapLines(text, 180, 11, false).slice(0, 3)
    if (wrapped.length === 0) return
    let tw = 0
    for (const l of wrapped) tw = Math.max(tw, this.text.measureWidth(l, 11, false))
    const bw = Math.max(40, Math.ceil(tw) + 16)
    const bh = wrapped.length * 14 + 10
    const x = Math.max(4, Math.min(640 - bw - 4, Math.round(sx - bw / 2)))
    const y = Math.max(4, Math.round(labelY - 46 - bh - 6))
    const r = this.renderer
    r.drawRect(x, y, bw, bh, 0.03, 0.05, 0.09, 0.92)
    r.drawOutline(x, y, bw, bh, 0.72, 0.62, 0.32, 0.95, 1)
    for (let i = 0; i < wrapped.length; i++) {
      this.text.drawText(wrapped[i], x + 8, y + 5 + i * 14, { size: 11, r: 0.96, g: 0.92, b: 0.78 })
    }
  }

  private getPortalTargetLabel(tv: number, ta: number): string {
    const t = this.catalog.towns.get(tv)
    if (!t) return `区域 ${tv}-${ta}`
    const a = t.areas.find((x) => x.areaId === ta)
    if (a?.areaType === 'gate') return '赛丽亚房间'
    if (tv !== this.currentVillage) return t.name
    const mp = a?.mapPath.split('/').pop()?.replace('.map', '') || `区域${ta}`
    if (mp.toLowerCase().includes('pub')) return '月光酒馆'
    if (mp.toLowerCase().includes('auction')) return '赫顿玛尔广场/小巷'
    if (mp.toLowerCase().includes('city')) return '赫顿玛尔市政厅街'
    if (mp.toLowerCase().includes('ura')) return '后街'
    if (mp.toLowerCase().includes('magic')) return '魔法师公会路'
    if (mp.toLowerCase().includes('workshop')) return '根特皇宫外围'
    if (mp.toLowerCase().includes('platform')) return '列车站台'
    return `${t.name} (${mp})`
  }

  // ---- Authentic A12 Bottom HUD + Interactive Hover Tooltips ----
  private renderTownHud(): void {
    const r = this.renderer
    const hudY = 392 // 480 - 88
    const mp = this.input.getMousePos()
    const overFloating =
      this.getTopOwnerAt(mp.x, mp.y) !== 'hud' ||
      this.panels.isBlockingWorldClick(mp.x, mp.y)
    const isItemDragging = this.slotDrag?.dragging && this.slotDrag.kind === 'item'
    const isSkillDragging = this.slotDrag?.dragging && this.slotDrag.kind === 'skill'

    if (this.screen === 'town') {
      // Top-right channel badge + green lamp + 决斗场 icon
      r.drawRect(466, 2, 170, 22, 0.03, 0.06, 0.11, 0.72)
      r.drawOutline(466, 2, 170, 22, 0.35, 0.44, 0.54, 0.85, 1)
      const chLabel = this.activeChannel?.displayName ?? 'ch11.格兰之森'
      this.text.drawText(chLabel, 534, 6, { align: 'center', r: 0.90, g: 0.86, b: 0.74 })
      this.drawImgFrame(UI_IMGS.mainHud, 77, 600, 0)
      this.drawImgFrame(UI_IMGS.mainHud, 97, 578, 36)
      this.text.drawText('决斗场', 601, 40, { size: 11, r: 0.96, g: 0.88, b: 0.72 })

      // Map name pill at top-left (clickable to open Town Area Map N)
      const mapTitle = this.currentMap?.mapName ?? '赛丽亚房间'
      const mw = this.text.measureWidth(`${mapTitle} [N]`, 12, false) + 18
      r.drawRect(6, 4, mw, 21, 0.03, 0.07, 0.13, 0.75)
      r.drawOutline(6, 4, mw, 21, 0.35, 0.47, 0.62, 0.85, 1)
      this.text.drawText(`${mapTitle} [N]`, 15, 8, { r: 0.88, g: 0.92, b: 0.98 })
      this.buttons.push({ id: 'hud_townmap', x: 6, y: 4, w: mw, h: 21 })
    }

    // Base HUD frame (640x88 at y=392) FIRST, then live-clipped HP red orb (#1 at 12,407) & MP blue orb (#2 at 572,407)
    this.drawImgFrame(UI_IMGS.mainHud, 0, 0, hudY)
    const hpRatio = Math.max(0, Math.min(1, this.hpCur / Math.max(1, this.hpMax)))
    const mpRatio = Math.max(0, Math.min(1, this.mpCur / Math.max(1, this.mpMax)))
    if (hpRatio > 0) {
      const fillH = Math.round(56 * hpRatio)
      r.setScissor(12, 407 + (56 - fillH), 56, fillH)
      this.drawImgFrame(UI_IMGS.mainHud, 1, 12, 407)
      r.setScissor(0, 0, 640, 480)
    }
    if (mpRatio > 0) {
      const fillH = Math.round(56 * mpRatio)
      r.setScissor(572, 407 + (56 - fillH), 56, fillH)
      this.drawImgFrame(UI_IMGS.mainHud, 2, 572, 407)
      r.setScissor(0, 0, 640, 480)
    }
    this.drawImgFrame(UI_IMGS.mainHud, 30, 60, 468)

    // HP & MP Orb Hover Pill Tooltips (`media_1798290184161_86de3d19.png`: "HP:7134/7134")
    if (!overFloating) {
      if (Math.hypot(mp.x - 40, mp.y - 435) <= 29) {
        this.activeTooltip = { kind: 'pill', x: 52, y: 400, text: `HP:${this.hpCur}/${this.hpMax}` }
      } else if (Math.hypot(mp.x - 600, mp.y - 435) <= 29) {
        this.activeTooltip = { kind: 'pill', x: 588, y: 400, text: `MP:${this.mpCur}/${this.mpMax}` }
      }
    }

    // Bottom-left Lv.XX (centered in 22..56, y=466)
    this.text.drawText(`Lv.${this.selfLevel}`, 39, 466, { align: 'center', size: 11, r: 0.96, g: 0.92, b: 0.82 })

    // Fatigue bar (86x3 groove at 277, 437 above center menu buttons) & EXP bar (497x3 groove at 71, 474)
    const fatRemain = Math.max(0, this.fatigueMax - this.fatigueUsed)
    const fatRemainRatio = Math.max(0, Math.min(1, fatRemain / Math.max(1, this.fatigueMax)))
    if (fatRemainRatio > 0) {
      r.drawRect(277, 437, Math.round(86 * fatRemainRatio), 3, 0.42, 0.90, 0.24, 0.95)
    }
    const expPct = this.selfLevel >= 60 ? 0 : (this.exp % 100000) / 100000
    if (expPct > 0) {
      r.drawRect(71, 474, Math.round(497 * expPct), 3, 0.52, 0.88, 0.12, 0.95)
    }
    if (!overFloating) {
      if (mp.x >= 275 && mp.x <= 365 && mp.y >= 434 && mp.y <= 442) {
        this.activeTooltip = { kind: 'pill', x: 320, y: 432, text: `疲劳值:${fatRemain}/${this.fatigueMax}` }
      } else if (mp.x >= 71 && mp.x <= 568 && mp.y >= 471 && mp.y <= 479) {
        this.activeTooltip = { kind: 'pill', x: mp.x, y: 468, text: `经验值:${this.exp.toLocaleString()}` }
      }
    }

    // Quickslots 1..6 (bag slots 3..8) at exact DNF.exe coordinates: x = 84 + i*30, y = 441 (28x28)
    for (let i = 0; i < 6; i++) {
      const slotNum = 3 + i
      const sx = 84 + i * 30
      const sy = 441
      this.itemSlotRects.push({ owner: 'hud', wire: 0, slot: slotNum, x: sx, y: sy, w: 28, h: 28 })
      const q = this.quickItems.get(slotNum)
      const hov = !overFloating && mp.x >= sx && mp.x < sx + 28 && mp.y >= sy && mp.y < sy + 28
      const isDragSrc =
        isItemDragging &&
        this.slotDrag?.kind === 'item' &&
        this.slotDrag.srcWire === 0 &&
        this.slotDrag.srcSlot === slotNum
      const bagCell = this.bagItems.get(slotNum)
      if (q?.icon) {
        drawPvfItemIcon(r, this.res, q.icon, this.tooltipEngine.peekItem(q.itemId), sx, sy, {
          w: 28,
          h: 28,
          alpha: isDragSrc ? 0.42 : 1,
          seal: bagCell?.seal ?? 0,
          isEquipped: false,
        })
      }
      if (isDragSrc) {
        r.drawOutline(sx, sy, 28, 28, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isItemDragging) {
        r.drawRect(sx, sy, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && q) {
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.42, 0.86, 1.0, 0.98, 2)
        this.activeTooltip = {
          kind: 'item',
          x: sx + 14,
          y: sy,
          inst: {
            itemId: q.itemId,
            countOrSeed: bagCell?.count ?? q.count,
            upgrade: bagCell?.upgrade ?? 0,
            durability: bagCell?.durability ?? 0,
            seal: bagCell?.seal ?? 0,
            isAvatarTab: false,
            isEquipped: false,
          },
        }
      }
      if (q && !overFloating) {
        this.rightClickZones.push({
          x: sx,
          y: sy,
          w: 28,
          h: 28,
          action: () => this.onRightClickBagSlot(0, slotNum),
        })
      }
      if (q && q.count > 1) {
        this.text.drawText(String(q.count), sx + 27, sy + 1, { align: 'right', size: 10, r: 1, g: 1, b: 1 })
      }
      this.text.drawText(String(i + 1), sx + 26, sy + 16, { align: 'right', size: 10, r: 0.95, g: 0.85, b: 0.55 })
    }

    // Center 5 micro-menu icons (MainHUD.img triples [5..7], [8..10], [11..13], [14..16], [17..19] at x = 277 + i*18, y = 444)
    const menuBases = [5, 8, 11, 14, 16 + 1]
    const menuLabels = ['个人信息菜单', '社区菜单', '功能互动菜单', '商城/服务菜单', '系统菜单']
    for (let i = 0; i < 5; i++) {
      const mx = 277 + i * 18
      const my = 444
      const hov = !overFloating && mp.x >= mx && mp.x < mx + 14 && mp.y >= my && mp.y < my + 24
      const isOpenActive = this.panels.activeHudMenu === i
      const fIdx = hov ? (mp.down ? menuBases[i] + 2 : menuBases[i] + 1) : isOpenActive ? menuBases[i] + 1 : menuBases[i]
      this.drawImgFrame(UI_IMGS.mainHud, fIdx, mx, my)
      this.buttons.push({ id: `hud_menu:${i}`, x: mx, y: my, w: 14, h: 24 })
      if (hov && this.panels.activeHudMenu < 0) {
        this.activeTooltip = { kind: 'pill', x: mx + 7, y: 406, text: menuLabels[i] }
      }
    }
    // Green '1' skill deck toggle button (mainHud frame 86) at exact DNF.exe (366, 442)
    this.drawImgFrame(UI_IMGS.mainHud, 86, 366, 442)

    // 5 floating town shortcut buttons above center menu (MainHUD.img #121, #39, #41, #37, #84 at x = 270 + i*20, y = 411)
    const townFloatFrames = [121, 39, 41, 37, 84]
    const townFloatLabels = ['快速移动', '世界地图', '城镇地图(N)', '提示信息', '活动日历']
    for (let i = 0; i < 5; i++) {
      const fx = 270 + i * 20
      const hov = !overFloating && mp.x >= fx && mp.x < fx + 20 && mp.y >= 411 && mp.y < 431
      this.drawImgFrame(UI_IMGS.mainHud, hov ? townFloatFrames[i] + 1 : townFloatFrames[i], fx, 411, true)
      if (i === 0 || i === 1 || i === 2) {
        this.buttons.push({ id: 'hud_townmap', x: fx, y: 411, w: 20, h: 20 })
      }
      if (hov) {
        this.activeTooltip = { kind: 'pill', x: fx + 10, y: 408, text: townFloatLabels[i] }
      }
    }

    // Upper skill row F1..F6 (slots 216..221) at exact DNF.exe coordinates: x = 378 + i*30, y = 405 (28x28)
    const fKeys = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']
    for (let i = 0; i < 6; i++) {
      const slotNum = 216 + i
      const sx = 378 + i * 30
      const sy = 405
      this.skillSlotRects.push({ owner: 'hud', slot: slotNum, x: sx, y: sy, w: 28, h: 28 })
      r.drawRect(sx, sy, 28, 28, 0.06, 0.07, 0.10, 0.85)
      r.drawOutline(sx, sy, 28, 28, 0.28, 0.30, 0.36, 0.92, 1)
      const sk = this.quickSkills.get(slotNum)
      const hov = !overFloating && mp.x >= sx && mp.x < sx + 28 && mp.y >= sy && mp.y < sy + 28
      const isDragSrc = isSkillDragging && this.slotDrag?.kind === 'skill' && this.slotDrag.srcSlot === slotNum
      if (sk?.icon) {
        this.drawImgFrame(sk.icon.img, sk.icon.frame, sx, sy, false, 28, 28, isDragSrc ? 0.42 : 1)
        this.text.drawText(`Lv.${sk.level}`, sx + 1, sy + 1, { size: 9, r: 1, g: 0.95, b: 0.72 })
        const cdRem = this.screen === 'dungeon' ? (this.dungeon.skillCooldownsMs.get(sk.skillId) ?? 0) : 0
        if (cdRem > 0) {
          r.drawRect(sx, sy, 28, 28, 0.02, 0.03, 0.06, 0.72)
          this.text.drawText(`${(cdRem / 1000).toFixed(1)}`, sx + 14, sy + 8, { align: 'center', size: 10, bold: true, r: 1, g: 0.85, b: 0.35 })
        }
      }
      if (isDragSrc) {
        r.drawOutline(sx, sy, 28, 28, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isSkillDragging) {
        r.drawRect(sx, sy, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && sk) {
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.42, 0.86, 1.0, 0.98, 2)
        this.activeTooltip = { kind: 'skill', x: sx + 14, y: 398, skillId: sk.skillId, level: sk.level }
      }
      if (sk && !overFloating) {
        this.rightClickZones.push({
          x: sx,
          y: sy,
          w: 28,
          h: 28,
          action: () => this.onRightClickSkillSlot(slotNum),
        })
      }
      this.text.drawText(fKeys[i], sx + 26, sy + 17, { align: 'right', size: 9, r: 0.95, g: 0.78, b: 0.45 })
    }

    // Lower skill row A S D F G H (slots 0..5) at exact DNF.exe coordinates: x = 378 + i*30, y = 441 (28x28)
    const aKeys = ['A', 'S', 'D', 'F', 'G', 'H']
    for (let i = 0; i < 6; i++) {
      const slotNum = i
      const sx = 378 + i * 30
      const sy = 441
      this.skillSlotRects.push({ owner: 'hud', slot: slotNum, x: sx, y: sy, w: 28, h: 28 })
      const sk = this.quickSkills.get(slotNum)
      const hov = !overFloating && mp.x >= sx && mp.x < sx + 28 && mp.y >= sy && mp.y < sy + 28
      const isDragSrc = isSkillDragging && this.slotDrag?.kind === 'skill' && this.slotDrag.srcSlot === slotNum
      if (sk?.icon) {
        this.drawImgFrame(sk.icon.img, sk.icon.frame, sx, sy, false, 28, 28, isDragSrc ? 0.42 : 1)
        this.text.drawText(`Lv.${sk.level}`, sx + 1, sy + 1, { size: 9, r: 1, g: 0.95, b: 0.72 })
        const cdRem = this.screen === 'dungeon' ? (this.dungeon.skillCooldownsMs.get(sk.skillId) ?? 0) : 0
        if (cdRem > 0) {
          r.drawRect(sx, sy, 28, 28, 0.02, 0.03, 0.06, 0.72)
          this.text.drawText(`${(cdRem / 1000).toFixed(1)}`, sx + 14, sy + 8, { align: 'center', size: 10, bold: true, r: 1, g: 0.85, b: 0.35 })
        }
      }
      if (isDragSrc) {
        r.drawOutline(sx, sy, 28, 28, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isSkillDragging) {
        r.drawRect(sx, sy, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && sk) {
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.42, 0.86, 1.0, 0.98, 2)
        this.activeTooltip = { kind: 'skill', x: sx + 14, y: 398, skillId: sk.skillId, level: sk.level }
      }
      if (sk && !overFloating) {
        this.rightClickZones.push({
          x: sx,
          y: sy,
          w: 28,
          h: 28,
          action: () => this.onRightClickSkillSlot(slotNum),
        })
      }
      this.text.drawText(aKeys[i], sx + 26, sy + 16, { align: 'right', size: 10, r: 0.95, g: 0.82, b: 0.45 })
    }

    // Bottom-right SP counter (centered in 590..618, y=466)
    this.text.drawText(String(this.sp), 605, 466, { align: 'center', size: 11, r: 0.45, g: 0.82, b: 1.0 })
    if (!overFloating && mp.x >= 574 && mp.x <= 632 && mp.y >= 463 && mp.y <= 478) {
      this.activeTooltip = { kind: 'pill', x: 600, y: 460, text: `剩余SP:${this.sp}` }
    }
  }

  // ---- Authentic A12 Inventory & Avatar Window (`装备栏(I)` / `装扮栏(U)`) ----
  private syncWornEntries(list: WornEquipEntry[], preserveDetails: boolean): void {
    const next = new Map<number, WornEquipEntry & { icon: IconRef | null }>()
    for (const w of list) {
      if (w.itemId <= 0) continue
      const prev = this.wornSlots.get(w.slot)
      const entry: WornEquipEntry & { icon: IconRef | null } = {
        slot: w.slot,
        itemId: w.itemId,
        upgrade: w.upgrade ?? prev?.upgrade ?? 0,
        gradeSeed: preserveDetails ? (w.gradeSeed ?? 999) : (prev?.itemId === w.itemId ? prev.gradeSeed : 999),
        durability: preserveDetails ? w.durability : (prev?.itemId === w.itemId ? prev.durability : undefined),
        seal: 0,
        enchant: preserveDetails ? w.enchant : prev?.enchant,
        icon: prev?.itemId === w.itemId ? prev.icon : null,
      }
      next.set(w.slot, entry)
      void this.tooltipEngine.loadItem(w.itemId).then(() => this.recomputeBagWeight())
      if (!entry.icon) {
        void this.catalog.getItemIcon(w.itemId).then((ic) => {
          entry.icon = ic
        })
      }
    }
    this.wornSlots = next
    this.selfWorn = Array.from(next.values())
    this.recomputeBagWeight()
  }

  private recomputeBagWeight(): void {
    let total = 0
    for (const c of this.bagItems.values()) {
      const d = this.tooltipEngine.peekItem(c.itemId)
      if (d) {
        const mult = d.kind === 'stackable' ? Math.max(1, c.count) : 1
        total += d.weightGrams * mult
      }
    }
    for (const w of this.wornSlots.values()) {
      const d = this.tooltipEngine.peekItem(w.itemId)
      if (d) total += d.weightGrams
    }
    if (total > 0) this.invWeightGrams = total
  }

  private onRightClickBagSlot(wire: 0 | 1, slot: number): void {
    const map = wire === 1 ? this.avatarBagItems : this.bagItems
    const cell = map.get(slot)
    if (!cell) return
    const det = this.tooltipEngine.peekItem(cell.itemId)
    if (!det) return

    if (wire === 0 && det.kind === 'stackable') {
      if (det.usableConsumable) {
        // t62（E-13）：发送前预热 PVF stackable 使用效果（t61 接口），使 1:47 成功 ack 到达时数值就绪；未就绪时 ack 端走显式回退 + 告警。
        void this.catalog.loadStackable(cell.itemId)
        this.client.sendUseStackable(slot, 0)
      }
      return
    }
    if (det.wearSlot >= 0 && det.wearSlot <= 18) {
      if (this.selfLevel < det.minLevel) {
        this.showToast(`等级不足（需要 Lv.${det.minLevel}）`, 120)
        return
      }
      const curWorn = this.wornSlots.get(det.wearSlot)
      this.client.sendMoveItem(wire, slot, cell.itemId, 1, 3, det.wearSlot, curWorn?.itemId ?? 0)
    }
  }

  private onRightClickWornSlot(wearSlot: number): void {
    const cur = this.wornSlots.get(wearSlot)
    if (!cur) return
    const isAvatar = wearSlot >= 0 && wearSlot <= 8
    const dstWire = isAvatar ? 1 : 0
    let dstSlot = -1
    if (isAvatar) {
      for (let s = 0; s <= 104; s++) {
        if (!this.avatarBagItems.has(s)) { dstSlot = s; break }
      }
    } else {
      for (let s = 9; s <= 40; s++) {
        if (!this.bagItems.has(s)) { dstSlot = s; break }
      }
    }
    if (dstSlot < 0) {
      this.showToast('对应背包栏已满，无法卸下', 120)
      return
    }
    this.client.sendMoveItem(3, wearSlot, cur.itemId, 1, dstWire, dstSlot, 0)
  }

  private syncQuickItemsFromBag(): void {
    this.quickItems.clear()
    for (let s = 3; s <= 8; s++) {
      const c = this.bagItems.get(s)
      if (c && c.itemId > 0) {
        const det = this.tooltipEngine.peekItem(c.itemId)
        const dispCount = det && det.kind !== 'stackable' ? 1 : c.count
        this.quickItems.set(s, { itemId: c.itemId, count: dispCount, icon: c.icon })
      }
    }
  }

  private swapSkillSlotsLocal(slotA: number, slotB: number): void {
    if (slotA === slotB) return
    const a = this.allSkillSlots.get(slotA)
    const b = this.allSkillSlots.get(slotB)
    if (a) {
      a.slot = slotB
      this.allSkillSlots.set(slotB, a)
    } else {
      this.allSkillSlots.delete(slotB)
    }
    if (b) {
      b.slot = slotA
      this.allSkillSlots.set(slotA, b)
    } else {
      this.allSkillSlots.delete(slotA)
    }
    this.quickSkills.clear()
    for (const [s, entry] of this.allSkillSlots) {
      if ((s >= 0 && s < 6) || (s >= 216 && s < 222)) {
        this.quickSkills.set(s, entry)
      }
    }
  }

  private isSkillHotkeySlot(slot: number): boolean {
    return (slot >= 0 && slot <= 5) || (slot >= 216 && slot <= 221)
  }

  private getSkillCategoryOf(skillId: number): 0 | 1 | 2 | 3 | 4 {
    const det = this.tooltipEngine.peekSkill(this.selfJob, skillId)
    if (det) return Math.max(0, Math.min(4, det.skillClass)) as 0 | 1 | 2 | 3 | 4
    return skillId >= 169 ? 4 : 0
  }

  private findFirstEmptySkillPaletteSlot(cat: number): number {
    const start = 6 + cat * 42
    const end = cat === 4 ? 203 : start + 41
    for (let s = start; s <= end; s++) {
      if (!this.allSkillSlots.has(s)) return s
    }
    return -1
  }

  private findFirstEmptySkillHotkeySlot(): number {
    for (let s = 0; s <= 5; s++) {
      if (!this.allSkillSlots.has(s)) return s
    }
    for (let s = 216; s <= 221; s++) {
      if (!this.allSkillSlots.has(s)) return s
    }
    return -1
  }

  private onRightClickSkillSlot(slot: number): void {
    const entry = this.allSkillSlots.get(slot)
    if (!entry) return
    if (this.isSkillHotkeySlot(slot)) {
      if (!this.skillWindowOpen) return
      const cat = this.getSkillCategoryOf(entry.skillId)
      const emptySlot = this.findFirstEmptySkillPaletteSlot(cat)
      if (emptySlot >= 0) {
        this.skillWinTab = cat
        this.client.sendChangeSkillSlot(slot, emptySlot)
      }
    } else {
      const det = this.tooltipEngine.peekSkill(this.selfJob, entry.skillId)
      if (entry.skillId === 169 || (det && !det.isActive)) {
        this.showToast('被动技能与后跳无法放入技能快捷栏', 120)
        return
      }
      const hk = this.findFirstEmptySkillHotkeySlot()
      if (hk < 0) {
        this.showToast('技能快捷栏已满，可直接将技能拖拽到目标快捷键上替换', 130)
        return
      }
      this.client.sendChangeSkillSlot(slot, hk)
    }
  }

  private onSlotDragThresholdReached(drag: ActiveSlotDrag): void {
    if (drag.kind === 'item' && drag.srcWire === 0 && drag.srcSlot >= 3 && drag.srcSlot <= 8) {
      if (this.inventoryOpen && this.invMainTab === 0) {
        const det = this.tooltipEngine.peekItem(drag.itemId)
        if (det) {
          const catIdx = Math.max(0, Math.min(4, Math.floor((det.bagSlotRange[0] - 9) / 32))) as 0 | 1 | 2 | 3 | 4
          this.invSubTab = catIdx
        }
      }
    } else if (drag.kind === 'skill' && this.isSkillHotkeySlot(drag.srcSlot)) {
      if (this.skillWindowOpen) {
        this.skillWinTab = this.getSkillCategoryOf(drag.skillId)
      }
    }
  }

  private isBagSlotValidForItem(slot: number, itemId: number): boolean {
    if (!itemId) return slot >= 3 && slot <= 168
    const det = this.tooltipEngine.peekItem(itemId)
    if (!det) return true
    if (det.kind === 'avatar') return false
    const [lo, hi] = det.bagSlotRange
    if (slot >= lo && slot <= hi) return true
    return slot >= 3 && slot <= 8 && (lo === 41 || det.kind === 'equip')
  }

  private finishSlotDragDrop(drag: ActiveSlotDrag, mx: number, my: number): void {
    const topOwner = this.getTopOwnerAt(mx, my)
    if (drag.kind === 'skill') {
      for (let i = this.skillSlotRects.length - 1; i >= 0; i--) {
        const sr = this.skillSlotRects[i]
        if (sr.owner !== topOwner) continue
        if (mx >= sr.x && mx < sr.x + sr.w && my >= sr.y && my < sr.y + sr.h) {
          this.executeSkillSlotDrop(drag.srcSlot, sr.slot)
          return
        }
      }
      // Dropping a hotkey skill anywhere inside the open Skill Window returns it to its category palette
      if (topOwner === 'skill' && this.isSkillHotkeySlot(drag.srcSlot)) {
        const cat = this.getSkillCategoryOf(drag.skillId)
        const emptySlot = this.findFirstEmptySkillPaletteSlot(cat)
        if (emptySlot >= 0) {
          this.skillWinTab = cat
          this.client.sendChangeSkillSlot(drag.srcSlot, emptySlot)
        }
      }
      return
    }

    // Item drag drop
    for (let i = this.itemSlotRects.length - 1; i >= 0; i--) {
      const ir = this.itemSlotRects[i]
      if (ir.owner !== topOwner) continue
      if (mx >= ir.x && mx < ir.x + ir.w && my >= ir.y && my < ir.y + ir.h) {
        this.executeItemSlotDrop(drag.srcWire, drag.srcSlot, ir.wire, ir.slot)
        return
      }
    }

    // Convenience: dropping a quickslot item onto one of the 5 sub-tab headers moves it to first empty slot in that category
    if (topOwner === 'inv' && drag.srcWire === 0 && drag.srcSlot >= 3 && drag.srcSlot <= 8 && this.invMainTab === 0) {
      const det = this.tooltipEngine.peekItem(drag.itemId)
      if (det && det.kind !== 'avatar') {
        const [lo, hi] = det.bagSlotRange
        for (let s = lo; s <= hi; s++) {
          if (!this.bagItems.has(s)) {
            this.invSubTab = Math.max(0, Math.min(4, Math.floor((lo - 9) / 32))) as 0 | 1 | 2 | 3 | 4
            this.executeItemSlotDrop(0, drag.srcSlot, 0, s)
            return
          }
        }
      }
    }
  }

  private executeSkillSlotDrop(srcSlot: number, dstSlot: number): void {
    if (srcSlot === dstSlot) return
    const srcEntry = this.allSkillSlots.get(srcSlot)
    if (!srcEntry) return
    const srcDet = this.tooltipEngine.peekSkill(this.selfJob, srcEntry.skillId)
    const srcCat = this.getSkillCategoryOf(srcEntry.skillId)
    const dstEntry = this.allSkillSlots.get(dstSlot)
    const dstDet = dstEntry ? this.tooltipEngine.peekSkill(this.selfJob, dstEntry.skillId) : null

    const srcIsHk = this.isSkillHotkeySlot(srcSlot)
    const dstIsHk = this.isSkillHotkeySlot(dstSlot)

    if (dstIsHk) {
      if (srcEntry.skillId === 169 || (srcDet && !srcDet.isActive)) {
        this.showToast('被动技能与后跳无法放入技能快捷栏', 120)
        return
      }
      if (srcIsHk) {
        // Quickslot <-> Quickslot
        this.client.sendChangeSkillSlot(srcSlot, dstSlot)
        return
      }
      // Skill Window -> Quickslot
      const srcPaletteCat = Math.floor((srcSlot - 6) / 42)
      if (!dstEntry) {
        this.client.sendChangeSkillSlot(srcSlot, dstSlot)
        return
      }
      const dstCat = this.getSkillCategoryOf(dstEntry.skillId)
      if (dstCat === srcPaletteCat) {
        this.client.sendChangeSkillSlot(srcSlot, dstSlot)
      } else {
        // Park displaced quickslot skill into its own category palette first so categories never cross-contaminate
        const parkSlot = this.findFirstEmptySkillPaletteSlot(dstCat)
        if (parkSlot < 0) {
          this.showToast('原快捷栏技能所属分类页签已满，无法替换', 120)
          return
        }
        this.client.sendChangeSkillSlot(dstSlot, parkSlot)
        this.client.sendChangeSkillSlot(srcSlot, dstSlot)
      }
      return
    }

    // Destination is inside Skill Window (slots 6..203)
    const targetTab = Math.floor((dstSlot - 6) / 42) as 0 | 1 | 2 | 3 | 4
    if (!srcIsHk) {
      // Skill Window <-> Skill Window (within current category tab)
      const srcTab = Math.floor((srcSlot - 6) / 42)
      if (srcTab !== targetTab) {
        this.showToast('技能只能在所属分类页签内移动位置', 110)
        return
      }
      this.client.sendChangeSkillSlot(srcSlot, dstSlot)
      return
    }

    // Quickslot -> Skill Window
    if (targetTab !== srcCat) {
      const homeEmpty = this.findFirstEmptySkillPaletteSlot(srcCat)
      if (homeEmpty < 0) {
        this.showToast('该技能所属分类页签已满', 110)
        return
      }
      this.skillWinTab = srcCat
      this.client.sendChangeSkillSlot(srcSlot, homeEmpty)
      return
    }

    if (!dstEntry) {
      this.client.sendChangeSkillSlot(srcSlot, dstSlot)
      return
    }
    if (dstEntry.skillId === 169 || (dstDet && !dstDet.isActive)) {
      // Cannot swap a passive skill into the hotkey, so unequip hotkey to first empty slot in its tab
      const homeEmpty = this.findFirstEmptySkillPaletteSlot(srcCat)
      if (homeEmpty >= 0) {
        this.client.sendChangeSkillSlot(srcSlot, homeEmpty)
      }
      return
    }
    this.client.sendChangeSkillSlot(srcSlot, dstSlot)
  }

  private executeItemSlotDrop(srcWire: 0 | 1 | 3, srcSlot: number, dstWire: 0 | 1 | 3, dstSlot: number): void {
    if (srcWire === dstWire && srcSlot === dstSlot) return

    // 1. Main Bag / Quickslots (wire 0 <-> wire 0)
    if (srcWire === 0 && dstWire === 0) {
      const srcCell = this.bagItems.get(srcSlot)
      if (!srcCell) return
      if (!this.isBagSlotValidForItem(dstSlot, srcCell.itemId)) {
        const det = this.tooltipEngine.peekItem(srcCell.itemId)
        if (dstSlot >= 3 && dstSlot <= 8) {
          this.showToast('只有消耗品或装备可以放入快捷栏 1~6', 120)
        } else if (det) {
          // Auto-route to first empty slot in item's home sub-tab if dropped onto wrong sub-tab while moving out of quickslot
          if (srcSlot >= 3 && srcSlot <= 8) {
            const [lo, hi] = det.bagSlotRange
            for (let s = lo; s <= hi; s++) {
              if (!this.bagItems.has(s)) {
                this.invSubTab = Math.max(0, Math.min(4, Math.floor((lo - 9) / 32))) as 0 | 1 | 2 | 3 | 4
                this.client.sendMoveItem(0, srcSlot, srcCell.itemId, det.kind === 'stackable' ? srcCell.count : 1, 0, s, 0)
                return
              }
            }
          }
          this.showToast('该物品属于其他分类页签，无法放入当前页签', 120)
        }
        return
      }
      const dstCell = this.bagItems.get(dstSlot)
      if (dstCell && dstCell.itemId !== srcCell.itemId && !this.isBagSlotValidForItem(srcSlot, dstCell.itemId)) {
        this.showToast('目标栏位物品类型不同，无法直接互换到当前分类页签', 130)
        return
      }
      const det = this.tooltipEngine.peekItem(srcCell.itemId)
      const sendCount = det && det.kind !== 'stackable' ? 1 : Math.max(1, srcCell.count)
      this.client.sendMoveItem(0, srcSlot, srcCell.itemId, sendCount, 0, dstSlot, dstCell?.itemId ?? 0)
      return
    }

    // 2. Avatar Bag (wire 1 <-> wire 1)
    if (srcWire === 1 && dstWire === 1) {
      const srcCell = this.avatarBagItems.get(srcSlot)
      if (!srcCell) return
      const dstCell = this.avatarBagItems.get(dstSlot)
      this.client.sendMoveItem(1, srcSlot, srcCell.itemId, 1, 1, dstSlot, dstCell?.itemId ?? 0)
      return
    }

    // 3. Equip from Bag / Quickslot / Avatar Bag -> Worn Paperdoll (wire 0/1 -> wire 3)
    if ((srcWire === 0 || srcWire === 1) && dstWire === 3) {
      const bag = srcWire === 1 ? this.avatarBagItems : this.bagItems
      const srcCell = bag.get(srcSlot)
      if (!srcCell) return
      const det = this.tooltipEngine.peekItem(srcCell.itemId)
      if (!det || det.wearSlot < 0) {
        this.showToast('该物品无法穿戴', 110)
        return
      }
      if (this.selfLevel < det.minLevel) {
        this.showToast(`等级不足（需要 Lv.${det.minLevel}）`, 120)
        return
      }
      const targetWear = det.wearSlot
      const curWorn = this.wornSlots.get(targetWear)
      this.client.sendMoveItem(srcWire, srcSlot, srcCell.itemId, 1, 3, targetWear, curWorn?.itemId ?? 0)
      return
    }

    // 4. Unequip from Worn Paperdoll -> Bag / Quickslot / Avatar Bag (wire 3 -> wire 0/1)
    if (srcWire === 3 && (dstWire === 0 || dstWire === 1)) {
      const worn = this.wornSlots.get(srcSlot)
      if (!worn) return
      const isAvatar = srcSlot >= 0 && srcSlot <= 8
      if (isAvatar && dstWire !== 1) {
        this.showToast('装扮只能卸下到装扮栏', 110)
        return
      }
      if (!isAvatar && (dstWire !== 0 || !this.isBagSlotValidForItem(dstSlot, worn.itemId))) {
        this.showToast('装备只能卸下到装备页签或快捷栏', 110)
        return
      }
      const bag = dstWire === 1 ? this.avatarBagItems : this.bagItems
      const dstCell = bag.get(dstSlot)
      if (dstCell) {
        const dstDet = this.tooltipEngine.peekItem(dstCell.itemId)
        if (!dstDet || dstDet.wearSlot !== srcSlot) {
          this.showToast('请拖放到空闲格子或同部位装备上替换', 120)
          return
        }
      }
      this.client.sendMoveItem(3, srcSlot, worn.itemId, 1, dstWire, dstSlot, dstCell?.itemId ?? 0)
    }
  }

  private applyLocalItemMove(srcWire: number, srcSlot: number, dstWire: number, dstSlot: number, movedCount: number): void {
    // 1. Handle Equip / Unequip ((0 or 1, bagSlot) <-> (3, wearSlot))
    if ((srcWire === 0 || srcWire === 1) && dstWire === 3) {
      this.swapBagAndWornLocal(srcWire as 0 | 1, srcSlot, dstSlot)
      return
    }
    if (srcWire === 3 && (dstWire === 0 || dstWire === 1)) {
      this.swapBagAndWornLocal(dstWire as 0 | 1, dstSlot, srcSlot)
      return
    }

    // 2. Handle Bag <-> Bag, Quickslot <-> Quickslot, Bag <-> Quickslot (wire 0), and Avatar <-> Avatar (wire 1)
    if (srcWire === dstWire && (srcWire === 0 || srcWire === 1)) {
      if (srcSlot === dstSlot) return
      const bag = srcWire === 1 ? this.avatarBagItems : this.bagItems
      const a = bag.get(srcSlot)
      const b = bag.get(dstSlot)
      if (!a) return

      const detA = this.tooltipEngine.peekItem(a.itemId)
      const isStackable = srcWire === 0 && detA?.kind === 'stackable'

      if (!b) {
        if (!isStackable || movedCount >= a.count) {
          bag.delete(srcSlot)
          a.slot = dstSlot
          bag.set(dstSlot, a)
        } else {
          a.count -= movedCount
          bag.set(dstSlot, { ...a, slot: dstSlot, count: movedCount })
        }
      } else if (isStackable && b.itemId === a.itemId && !!a.seal === !!b.seal) {
        // Stack merge (cargo.js transfer returns actual merged count `m`)
        const m = Math.max(1, Math.min(a.count, movedCount))
        b.count += m
        if (m >= a.count) {
          bag.delete(srcSlot)
        } else {
          a.count -= m
        }
      } else {
        // Whole-cell swap
        a.slot = dstSlot
        b.slot = srcSlot
        bag.set(dstSlot, a)
        bag.set(srcSlot, b)
      }

      if (srcWire === 0) {
        this.syncQuickItemsFromBag()
        this.recomputeBagWeight()
      }
      return
    }

    // 3. Handle Bag (`wire 0`) <-> Personal Safe / Storage (`wire 2`)
    if ((srcWire === 0 && dstWire === 2) || (srcWire === 2 && dstWire === 0)) {
      const srcMap = srcWire === 2 ? this.cargoItems : this.bagItems
      const dstMap = dstWire === 2 ? this.cargoItems : this.bagItems
      const a = srcMap.get(srcSlot)
      const b = dstMap.get(dstSlot)
      if (!a) return
      const detA = this.tooltipEngine.peekItem(a.itemId)
      const isStackable = detA?.kind === 'stackable'

      if (!b) {
        if (!isStackable || movedCount >= a.count) {
          srcMap.delete(srcSlot)
          dstMap.set(dstSlot, { ...a, slot: dstSlot })
        } else {
          a.count -= movedCount
          dstMap.set(dstSlot, { ...a, slot: dstSlot, count: movedCount })
        }
      } else if (isStackable && b.itemId === a.itemId) {
        const m = Math.max(1, Math.min(a.count, movedCount))
        b.count += m
        if (m >= a.count) srcMap.delete(srcSlot)
        else a.count -= m
      } else {
        srcMap.set(srcSlot, { ...b, slot: srcSlot })
        dstMap.set(dstSlot, { ...a, slot: dstSlot })
      }
      this.syncQuickItemsFromBag()
      this.recomputeBagWeight()
    }
  }

  private swapBagAndWornLocal(wire: 0 | 1, bagSlot: number, wearSlot: number): void {
    const bag = wire === 1 ? this.avatarBagItems : this.bagItems
    const held = bag.get(bagSlot)
    const worn = this.wornSlots.get(wearSlot)

    if (held) {
      this.wornSlots.set(wearSlot, {
        slot: wearSlot,
        itemId: held.itemId,
        upgrade: held.upgrade,
        gradeSeed: wire === 1 ? 999 : held.count,
        durability: held.durability,
        seal: 0,
        enchant: held.enchant,
        icon: held.icon,
      })
    } else {
      this.wornSlots.delete(wearSlot)
    }

    if (worn) {
      const movedBack: BagCellEntry = {
        slot: bagSlot,
        itemId: worn.itemId,
        count: wire === 1 ? 0 : (worn.gradeSeed ?? 999),
        upgrade: worn.upgrade,
        durability: worn.durability ?? 0,
        seal: 0,
        enchant: worn.enchant ?? 0,
        icon: worn.icon,
      }
      bag.set(bagSlot, movedBack)
      if (wire === 0 && bagSlot >= 3 && bagSlot <= 8) {
        this.quickItems.set(bagSlot, { itemId: movedBack.itemId, count: 1, icon: movedBack.icon })
      }
    } else {
      bag.delete(bagSlot)
      if (wire === 0 && bagSlot >= 3 && bagSlot <= 8) this.quickItems.delete(bagSlot)
    }

    this.selfWorn = Array.from(this.wornSlots.values())
    void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, true, this.selfGrowType).then((rig) => {
      this.selfRig = rig
    })
    this.recomputeBagWeight()
  }

  private renderInventoryWindow(): void {
    const r = this.renderer
    const mp = this.input.getMousePos()
    const wx = this.invX
    const wy = this.invY
    const ww = 264
    const wh = 422

    // Outer A12 dark metallic blue window frame + draggable title bar
    r.drawRect(wx, wy, ww, wh, 0.04, 0.07, 0.12, 0.96)
    r.drawOutline(wx, wy, ww, wh, 0.44, 0.56, 0.70, 1, 1)
    r.drawOutline(wx + 1, wy + 1, ww - 2, wh - 2, 0.08, 0.14, 0.24, 1, 1)

    // Title bar gradient strip
    r.drawRect(wx + 3, wy + 3, ww - 6, 20, 0.08, 0.18, 0.32, 0.98)
    r.drawOutline(wx + 3, wy + 3, ww - 6, 20, 0.34, 0.50, 0.68, 0.92, 1)
    const winTitle = this.invMainTab === 1 ? '装扮栏(U)' : this.invMainTab === 2 ? '宠物栏' : '装备栏(I)'
    this.text.drawText(winTitle, wx + Math.round(ww * 0.5), wy + 7, {
      align: 'center',
      r: 0.96,
      g: 0.92,
      b: 0.80,
      bold: true,
    })

    // Protruding top-left circular briefcase emblem (titleaccessory.img#0 30x30)
    r.drawRect(wx - 4, wy - 4, 34, 34, 0.06, 0.12, 0.20, 0.95)
    r.drawOutline(wx - 4, wy - 4, 34, 34, 0.46, 0.60, 0.76, 0.95, 1)
    this.drawImgFrame(UI_IMGS.titleAcc, 0, wx - 2, wy - 2)

    // Top-right gold 'X' close button (WindowCommon.img #42..45) + draggable title region
    this.drawSpriteButton('inv_close', UI_IMGS.winCommon, [42, 43, 44, 45], wx + ww - 18, wy + 8)
    this.buttons.push({ id: 'inv_drag_bar', x: wx, y: wy, w: ww - 22, h: 24 })

    // 3 Top Main Tabs: 物品栏 | 装扮 | 宠物 (WindowCommon.img #86..89, 70x20 each) + green padlock #142
    const mainTabLabels = ['物品栏', '装扮', '宠物']
    for (let i = 0; i < 3; i++) {
      const tx = wx + 12 + i * 71
      const ty = wy + 28
      const active = this.invMainTab === i
      const hov = mp.x >= tx && mp.x < tx + 70 && mp.y >= ty && mp.y < ty + 21
      const fIdx = active ? 88 : hov ? 87 : 86
      this.drawImgFrame(UI_IMGS.winCommon, fIdx, tx, ty - (active ? 1 : 0))
      this.text.drawText(mainTabLabels[i], tx + 35, ty + 4, {
        align: 'center',
        r: active ? 0.98 : 0.78,
        g: active ? 0.96 : 0.78,
        b: active ? 0.88 : 0.78,
        bold: active,
      })
      this.buttons.push({ id: `inv_main:${i}`, x: tx, y: ty, w: 70, h: 21 })
    }
    this.drawImgFrame(UI_IMGS.winCommon, 142, wx + 236, wy + 30)

    if (this.invMainTab === 0) {
      this.renderInvEquipmentTab(wx, wy, mp)
    } else if (this.invMainTab === 1) {
      this.renderInvAvatarTab(wx, wy, mp)
    } else {
      this.renderInvCreatureTab(wx, wy)
    }

    // Bottom 2x2 Currency Panel (inventory.img#13 246x49 at wx + 9, wy + 368)
    const cx = wx + 9
    const cy = wy + 368
    this.drawImgFrame(UI_IMGS.inventory, 13, cx, cy)
    // Replace KR creature icon in top-right cell with CN "G" 代币券 badge matching media_1798290369117_990bc574.jpg
    r.drawRect(cx + 125, cy + 4, 18, 16, 0.04, 0.07, 0.12, 1)
    this.text.drawText('G', cx + 133, cy + 6, { align: 'center', size: 11, r: 0.98, g: 0.78, b: 0.24, bold: true })
    // Row 1: Resurrection Coins & Mileage Tokens
    this.text.drawText(`${this.coins} 个`, cx + 114, cy + 6, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
    this.text.drawText('0 代币券', cx + 238, cy + 6, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
    // Row 2: Cera Cash (#3..5) & Gold (#7..9)
    this.drawImgFrame(UI_IMGS.inventory, 3, cx + 2, cy + 24)
    this.text.drawText(`${this.cera} 点券`, cx + 114, cy + 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
    this.drawImgFrame(UI_IMGS.inventory, 7, cx + 123, cy + 24)
    this.text.drawText(`${this.gold.toLocaleString()} 金币`, cx + 238, cy + 29, {
      align: 'right',
      r: 0.95,
      g: 0.95,
      b: 0.95,
    })
  }

  private renderInvEquipmentTab(wx: number, wy: number, mp: { x: number; y: number }): void {
    const r = this.renderer
    const px = wx + 11
    const py = wy + 52

    // 1. Stone arch cathedral backdrop + live animated character paperdoll clipped inside 242x100
    r.setScissor(px, py, 242, 100)
    this.drawImgFrame(UI_IMGS.selectChar, 0, px - 199, py - 140)
    if (this.selfRig) {
      this.catalog.drawPaperdoll(r, this.selfRig, 'rest', px + 121, py + 132, this.elapsedMs, false)
    }
    r.setScissor(0, 0, 640, 480)

    // 2. Authentic 10-slot equipment overlay (inventory.img#21, 242x100)
    this.drawImgFrame(UI_IMGS.inventory, 21, px, py)

    const equipSlotCoords: Array<{ wearSlot: number; dx: number; dy: number }> = [
      { wearSlot: 12, dx: 3, dy: 3 },    // 护肩
      { wearSlot: 11, dx: 35, dy: 3 },   // 上衣
      { wearSlot: 13, dx: 3, dy: 35 },   // 下装
      { wearSlot: 15, dx: 35, dy: 35 },  // 腰带
      { wearSlot: 14, dx: 3, dy: 67 },   // 鞋
      { wearSlot: 9, dx: 177, dy: 3 },   // 武器
      { wearSlot: 10, dx: 209, dy: 3 },  // 称号
      { wearSlot: 17, dx: 177, dy: 35 }, // 手镯
      { wearSlot: 16, dx: 209, dy: 35 }, // 项链
      { wearSlot: 18, dx: 209, dy: 67 }, // 戒指
    ]
    const isTopInv = this.getTopOwnerAt(mp.x, mp.y) === 'inv'
    const isItemDragging = this.slotDrag?.dragging && this.slotDrag.kind === 'item'

    for (const es of equipSlotCoords) {
      const sx = px + es.dx
      const sy = py + es.dy
      this.itemSlotRects.push({ owner: 'inv', wire: 3, slot: es.wearSlot, x: sx, y: sy, w: 28, h: 28 })
      const worn = this.wornSlots.get(es.wearSlot)
      const hov = isTopInv && mp.x >= sx && mp.x < sx + 28 && mp.y >= sy && mp.y < sy + 28
      const isDragSrc =
        isItemDragging &&
        this.slotDrag?.kind === 'item' &&
        this.slotDrag.srcWire === 3 &&
        this.slotDrag.srcSlot === es.wearSlot
      if (worn) {
        r.drawRect(sx, sy, 28, 28, 0.05, 0.07, 0.11, 0.92)
        drawPvfItemIcon(r, this.res, worn.icon, this.tooltipEngine.peekItem(worn.itemId), sx, sy, {
          w: 28,
          h: 28,
          alpha: isDragSrc ? 0.42 : 1,
          seal: 0,
          isEquipped: true,
        })
        if (worn.upgrade > 0) {
          this.text.drawText(`+${worn.upgrade}`, sx + 1, sy + 1, { size: 9, r: 1, g: 0.84, b: 0.30 })
        }
        if (isTopInv) {
          this.rightClickZones.push({
            x: sx,
            y: sy,
            w: 28,
            h: 28,
            action: () => this.onRightClickWornSlot(es.wearSlot),
          })
        }
      }
      if (isDragSrc) {
        r.drawOutline(sx, sy, 28, 28, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isItemDragging) {
        r.drawRect(sx, sy, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && worn) {
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.42, 0.88, 1.0, 0.98, 2)
        this.activeTooltip = {
          kind: 'item',
          x: sx,
          y: sy + 14,
          inst: {
            itemId: worn.itemId,
            countOrSeed: worn.gradeSeed ?? 999,
            upgrade: worn.upgrade,
            durability: worn.durability ?? 0,
            seal: 0,
            isAvatarTab: false,
            isEquipped: true,
          },
        }
      }
    }

    // 3. 5 Sub-Tabs: 装备 | 消耗品 | 材料 | 副职材料 | 任务 (WindowCommon.img #110..112, 48x20 each)
    const subLabels = ['装备', '消耗品', '材料', '副职材料', '任务']
    for (let i = 0; i < 5; i++) {
      const tx = wx + 12 + i * 48
      const ty = wy + 157
      const active = this.invSubTab === i
      const hov = isTopInv && mp.x >= tx && mp.x < tx + 48 && mp.y >= ty && mp.y < ty + 20
      const fIdx = active ? 112 : hov ? 111 : 110
      this.drawImgFrame(UI_IMGS.winCommon, fIdx, tx, ty - (active ? 1 : 0))
      this.text.drawText(subLabels[i], tx + 24, ty + 4, {
        align: 'center',
        size: i === 3 ? 10 : 11,
        r: active ? 0.98 : 0.76,
        g: active ? 0.95 : 0.76,
        b: active ? 0.84 : 0.76,
        bold: active,
      })
      this.buttons.push({ id: `inv_sub:${i}`, x: tx, y: ty, w: 48, h: 20 })
    }

    // 4. 8x4 Bag Grid (32 cells, 30x30 each at wx + 12, wy + 178)
    const baseSlot = 9 + this.invSubTab * 32
    const gx = wx + 12
    const gy = wy + 178
    r.drawRect(gx - 2, gy - 2, 244, 124, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(gx - 2, gy - 2, 244, 124, 0.24, 0.32, 0.44, 0.9, 1)

    for (let idx = 0; idx < 32; idx++) {
      const col = idx % 8
      const row = Math.floor(idx / 8)
      const cx = gx + col * 30
      const cy = gy + row * 30
      const slot = baseSlot + idx
      this.itemSlotRects.push({ owner: 'inv', wire: 0, slot, x: cx, y: cy, w: 30, h: 30 })

      this.drawImgFrame(UI_IMGS.winCommon, 57, cx, cy)
      const cell = this.bagItems.get(slot)
      const hov = isTopInv && mp.x >= cx && mp.x < cx + 30 && mp.y >= cy && mp.y < cy + 30
      const isDragSrc =
        isItemDragging &&
        this.slotDrag?.kind === 'item' &&
        this.slotDrag.srcWire === 0 &&
        this.slotDrag.srcSlot === slot

      if (cell) {
        drawPvfItemIcon(r, this.res, cell.icon, this.tooltipEngine.peekItem(cell.itemId), cx + 1, cy + 1, {
          w: 28,
          h: 28,
          alpha: isDragSrc ? 0.42 : 1,
          seal: cell.seal,
          isEquipped: false,
        })
        if (this.invSubTab === 0) {
          if (cell.upgrade > 0) {
            this.text.drawText(`+${cell.upgrade}`, cx + 2, cy + 1, { size: 9, r: 1, g: 0.84, b: 0.30 })
          }
        } else if (cell.count > 1) {
          this.text.drawText(String(cell.count), cx + 28, cy + 2, { align: 'right', size: 10, r: 1, g: 1, b: 1 })
        }
        if (isTopInv) {
          this.rightClickZones.push({
            x: cx,
            y: cy,
            w: 30,
            h: 30,
            action: () => this.onRightClickBagSlot(0, slot),
          })
        }
      }

      if (isDragSrc) {
        r.drawOutline(cx, cy, 30, 30, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isItemDragging) {
        r.drawRect(cx + 1, cy + 1, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(cx, cy, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && cell) {
        r.drawRect(cx + 1, cy + 1, 28, 28, 0.20, 0.58, 0.98, 0.24, BlendMode.Additive)
        r.drawOutline(cx, cy, 30, 30, 0.44, 0.90, 1.0, 1, 2)
        this.activeTooltip = {
          kind: 'item',
          x: cx,
          y: cy + 15,
          inst: {
            itemId: cell.itemId,
            countOrSeed: cell.count,
            upgrade: cell.upgrade,
            durability: cell.durability,
            seal: cell.seal,
            isAvatarTab: false,
            isEquipped: false,
          },
        }
      }
    }

    // 5. Weight Bar (inventory.img #2 + #1) & "整理" Blue Button (WindowCommon.img #12..15)
    this.text.drawText('重量', wx + 13, wy + 340, { r: 0.90, g: 0.88, b: 0.80 })
    const wbx = wx + 41
    const wby = wy + 343
    this.drawImgFrame(UI_IMGS.inventory, 2, wbx, wby)
    const wRatio = Math.max(0, Math.min(1, this.invWeightGrams / Math.max(1000, this.invLimitGrams)))
    const fillW = Math.round(149 * wRatio)
    if (fillW > 0) {
      r.setScissor(wbx + 1, wby + 1, fillW, 8)
      this.drawImgFrame(UI_IMGS.inventory, 1, wbx + 1, wby + 1)
      r.setScissor(0, 0, 640, 480)
    }
    if (mp.x >= wbx && mp.x <= wbx + 151 && mp.y >= wby - 3 && mp.y <= wby + 13) {
      const curKg = (this.invWeightGrams / 1000).toFixed(1)
      const maxKg = (this.invLimitGrams / 1000).toFixed(1)
      this.activeTooltip = {
        kind: 'pill',
        x: wbx + 75,
        y: wby - 2,
        text: `负重:${curKg}kg/${maxKg}kg (${Math.round(wRatio * 100)}%)`,
      }
    }
    this.drawSpriteButton('inv_sort', UI_IMGS.winCommon, [12, 13, 14, 15], wx + 198, wy + 336, '整理')
  }

  private renderInvAvatarTab(wx: number, wy: number, mp: { x: number; y: number }): void {
    const r = this.renderer
    const px = wx + 9
    const py = wy + 52

    // 1. Avatar panel base (inventory.img#11, 246x315) + additive magic circle (#18) + full standing paperdoll
    this.drawImgFrame(UI_IMGS.inventory, 11, px, py)
    this.drawImgFrame(UI_IMGS.inventory, 18, px + 15, py + 106, false, undefined, undefined, 0.9, BlendMode.Additive)
    if (this.selfRig) {
      r.setScissor(px + 2, py + 2, 136, 152)
      this.catalog.drawPaperdoll(r, this.selfRig, 'rest', px + 69, py + 136, this.elapsedMs, false)
      r.setScissor(0, 0, 640, 480)
    }

    // 2. 9 Equipped Avatar Slots (3x3 grid inside #11: 头部/帽子/脸部, 胸部/上衣/皮肤, 腰部/下装/鞋)
    const avatarGridSlots = [
      1, 0, 2, // 头部(hair), 帽子(hat), 脸部(face)
      6, 3, 8, // 胸部(breast), 上衣(coat), 皮肤(skin)
      7, 4, 5, // 腰部(waist), 下装(pants), 鞋(shoes)
    ]
    const isTopInv = this.getTopOwnerAt(mp.x, mp.y) === 'inv'
    const isItemDragging = this.slotDrag?.dragging && this.slotDrag.kind === 'item'
    const colXs = [141, 174, 207]
    const rowYs = [29, 63, 97]
    for (let i = 0; i < 9; i++) {
      const wearSlot = avatarGridSlots[i]
      const sx = px + colXs[i % 3]
      const sy = py + rowYs[Math.floor(i / 3)]
      this.itemSlotRects.push({ owner: 'inv', wire: 3, slot: wearSlot, x: sx, y: sy, w: 28, h: 28 })
      const worn = this.wornSlots.get(wearSlot)
      const hov = isTopInv && mp.x >= sx && mp.x < sx + 28 && mp.y >= sy && mp.y < sy + 28
      const isDragSrc =
        isItemDragging &&
        this.slotDrag?.kind === 'item' &&
        this.slotDrag.srcWire === 3 &&
        this.slotDrag.srcSlot === wearSlot
      if (worn) {
        r.drawRect(sx, sy, 28, 28, 0.05, 0.07, 0.11, 0.94)
        drawPvfItemIcon(r, this.res, worn.icon, this.tooltipEngine.peekItem(worn.itemId), sx, sy, {
          w: 28,
          h: 28,
          alpha: isDragSrc ? 0.42 : 1,
          seal: 0,
          isEquipped: true,
        })
        if (isTopInv) {
          this.rightClickZones.push({
            x: sx,
            y: sy,
            w: 28,
            h: 28,
            action: () => this.onRightClickWornSlot(wearSlot),
          })
        }
      }
      if (isDragSrc) {
        r.drawOutline(sx, sy, 28, 28, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isItemDragging) {
        r.drawRect(sx, sy, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && worn) {
        r.drawOutline(sx - 1, sy - 1, 30, 30, 0.44, 0.90, 1.0, 1, 2)
        this.activeTooltip = {
          kind: 'item',
          x: sx,
          y: sy + 14,
          inst: {
            itemId: worn.itemId,
            countOrSeed: 0,
            upgrade: 0,
            durability: 0,
            seal: 0,
            isAvatarTab: true,
            isEquipped: true,
          },
        }
      }
    }

    // 3. "装扮" Sub-Tab + Sort button in middle strip (py + 157)
    this.drawImgFrame(UI_IMGS.winCommon, 112, wx + 12, py + 156)
    this.text.drawText('装扮', wx + 36, py + 161, { align: 'center', size: 11, r: 0.98, g: 0.95, b: 0.84, bold: true })
    this.drawSpriteButton('inv_sort', UI_IMGS.winCommon, [12, 13, 14, 15], wx + 198, py + 155, '整理')

    // 4. 8x4 Scrollable Avatar Bag Grid (tab 1 slots 0..104) + right scrollbar
    const gx = wx + 12
    const gy = py + 183
    for (let idx = 0; idx < 32; idx++) {
      const col = idx % 8
      const row = Math.floor(idx / 8)
      const cx = gx + col * 29
      const cy = gy + row * 31
      const slot = this.invAvatarScrollRow * 8 + idx
      if (slot <= 104) {
        this.itemSlotRects.push({ owner: 'inv', wire: 1, slot, x: cx, y: cy, w: 29, h: 30 })
      }

      this.drawImgFrame(UI_IMGS.winCommon, 57, cx, cy, false, 29, 30)
      const cell = this.avatarBagItems.get(slot)
      const hov = isTopInv && mp.x >= cx && mp.x < cx + 29 && mp.y >= cy && mp.y < cy + 30
      const isDragSrc =
        isItemDragging &&
        this.slotDrag?.kind === 'item' &&
        this.slotDrag.srcWire === 1 &&
        this.slotDrag.srcSlot === slot
      if (cell) {
        drawPvfItemIcon(r, this.res, cell.icon, this.tooltipEngine.peekItem(cell.itemId), cx + 1, cy + 1, {
          w: 27,
          h: 28,
          alpha: isDragSrc ? 0.42 : 1,
          seal: 0,
          isEquipped: false,
        })
        if (isTopInv) {
          this.rightClickZones.push({
            x: cx,
            y: cy,
            w: 29,
            h: 30,
            action: () => this.onRightClickBagSlot(1, slot),
          })
        }
      }
      if (isDragSrc) {
        r.drawOutline(cx, cy, 29, 30, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isItemDragging) {
        r.drawRect(cx + 1, cy + 1, 27, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(cx, cy, 29, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && cell) {
        r.drawRect(cx + 1, cy + 1, 27, 28, 0.22, 0.60, 1.0, 0.26, BlendMode.Additive)
        r.drawOutline(cx, cy, 29, 30, 0.44, 0.90, 1.0, 1, 2)
        this.activeTooltip = {
          kind: 'item',
          x: cx,
          y: cy + 15,
          inst: {
            itemId: cell.itemId,
            countOrSeed: cell.count, // remaining seconds (0 = 无限制)
            upgrade: 0,
            durability: 0,
            seal: 0,
            isAvatarTab: true,
            isEquipped: false,
          },
        }
      }
    }

    // Right scrollbar arrows
    this.drawSpriteButton('inv_av_up', UI_IMGS.winCommon, [16, 17, 18, 19], wx + 245, gy)
    this.drawSpriteButton('inv_av_dn', UI_IMGS.winCommon, [22, 23, 24, 25], wx + 245, gy + 110)
  }

  private renderInvCreatureTab(wx: number, wy: number): void {
    const px = wx + 9
    const py = wy + 52
    this.drawImgFrame(UI_IMGS.inventory, 12, px, py)
    this.drawImgFrame(UI_IMGS.winCommon, 112, wx + 12, py + 156)
    this.text.drawText('宠物', wx + 36, py + 161, { align: 'center', size: 11, r: 0.98, g: 0.95, b: 0.84, bold: true })
    const gx = wx + 12
    const gy = py + 183
    for (let idx = 0; idx < 32; idx++) {
      this.drawImgFrame(UI_IMGS.winCommon, 57, gx + (idx % 8) * 29, gy + Math.floor(idx / 8) * 31, false, 29, 30)
    }
  }

  // ---- Authentic A12 Skill Window (`技能栏(K)`) + 3-Way Skill Drag-and-Drop + PVF Skill Learning (`1:31`) ----
  private renderSkillWindow(): void {
    const r = this.renderer
    const mp = this.input.getMousePos()
    const isTopSkill = this.getTopOwnerAt(mp.x, mp.y) === 'skill'
    const isSkillDragging = this.slotDrag?.dragging && this.slotDrag.kind === 'skill'
    const wx = this.skillWinX
    const wy = this.skillWinY
    const ww = 264
    const wh = 398

    // Outer dark metallic blue window frame + draggable title bar
    r.drawRect(wx, wy, ww, wh, 0.04, 0.07, 0.12, 0.96)
    r.drawOutline(wx, wy, ww, wh, 0.44, 0.56, 0.70, 1, 1)
    r.drawOutline(wx + 1, wy + 1, ww - 2, wh - 2, 0.08, 0.14, 0.24, 1, 1)

    r.drawRect(wx + 3, wy + 3, ww - 6, 20, 0.08, 0.18, 0.32, 0.98)
    r.drawOutline(wx + 3, wy + 3, ww - 6, 20, 0.34, 0.50, 0.68, 0.92, 1)
    this.text.drawText(this.skillFeatureMode ? '特性技能 (EX)' : '技能栏(K)', wx + Math.round(ww * 0.5), wy + 7, {
      align: 'center',
      r: 0.96,
      g: 0.92,
      b: 0.80,
      bold: true,
    })

    // Protruding top-left circular Skill Book emblem (titleaccessory.img#1, 30x30)
    r.drawRect(wx - 4, wy - 4, 34, 34, 0.06, 0.12, 0.20, 0.95)
    r.drawOutline(wx - 4, wy - 4, 34, 34, 0.46, 0.60, 0.76, 0.95, 1)
    this.drawImgFrame(UI_IMGS.titleAcc, 1, wx - 2, wy - 2)

    // Top-right gold 'X' close button + draggable title region
    this.drawSpriteButton('skill_close', UI_IMGS.winCommon, [42, 43, 44, 45], wx + ww - 18, wy + 8)
    this.buttons.push({ id: 'skill_drag_bar', x: wx, y: wy, w: ww - 22, h: 24 })

    // Skill Deck 1 header (skillshop.img#8 115x24) + [特性] filter toggle + subclass badge
    this.drawImgFrame(UI_IMGS.skillShop, 8, wx + 12, wy + 27)
    r.drawRect(wx + 131, wy + 29, 46, 19, this.skillFeatureMode ? 0.36 : 0.08, this.skillFeatureMode ? 0.24 : 0.18, 0.34, 0.95)
    r.drawOutline(wx + 131, wy + 29, 46, 19, 0.55, 0.74, 0.96, 1, 1)
    this.text.drawText(this.skillFeatureMode ? '返回普通' : '特性EX', wx + 154, wy + 33, {
      align: 'center',
      size: 10,
      r: 0.98,
      g: 0.88,
      b: 0.55,
    })
    this.buttons.push({ id: 'skill_toggle_ex', x: wx + 131, y: wy + 29, w: 46, h: 19 })

    const subClassTitle = this.catalog.getSubclassDisplayName(this.selfJob, this.selfGrowType, this.selfAwakening)
    this.text.drawText(subClassTitle, wx + 252, wy + 33, {
      align: 'right',
      size: 11,
      r: 0.95,
      g: 0.86,
      b: 0.58,
      bold: true,
    })

    // 5 Class-Specific PVF Skill Category Tabs (WindowCommon.img #110..112, 48x20 each)
    const tabLabels = SKILL_TAB_LABELS[this.selfJob] ?? SKILL_TAB_LABELS[0]
    for (let i = 0; i < 5; i++) {
      const tx = wx + 12 + i * 48
      const ty = wy + 54
      const active = this.skillWinTab === i
      const hov = isTopSkill && mp.x >= tx && mp.x < tx + 48 && mp.y >= ty && mp.y < ty + 20
      const fIdx = active ? 112 : hov ? 111 : 110
      this.drawImgFrame(UI_IMGS.winCommon, fIdx, tx, ty - (active ? 1 : 0))
      this.text.drawText(tabLabels[i], tx + 24, ty + 4, {
        align: 'center',
        size: tabLabels[i].length >= 4 ? 10 : 11,
        r: active ? 0.98 : 0.76,
        g: active ? 0.95 : 0.76,
        b: active ? 0.84 : 0.76,
        bold: active,
      })
      this.buttons.push({ id: `skill_tab:${i}`, x: tx, y: ty, w: 48, h: 20 })
    }

    // Build map of currently learned skillId -> level (across palette + hotkeys)
    const learnedMap = new Map<number, number>()
    for (const entry of this.allSkillSlots.values()) {
      if (entry.skillId > 0 && entry.level > 0) learnedMap.set(entry.skillId, entry.level)
    }

    // 6x5 Learned Skill Palette Grid + 1 Row of Unlearned PVF Skills (`Lv.0`) for this category!
    const gx = wx + 14
    const gy = wy + 76
    r.drawRect(gx - 2, gy - 2, 240, 214, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(gx - 2, gy - 2, 240, 214, 0.24, 0.32, 0.44, 0.9, 1)

    const cellCount = 30 // 6x5 main draggable palette cells
    const baseSlot = 6 + this.skillWinTab * 42
    for (let idx = 0; idx < cellCount; idx++) {
      const col = idx % 6
      const row = Math.floor(idx / 6)
      const cx = gx + 5 + col * 39
      const cy = gy + 3 + row * 34
      const slot = baseSlot + idx

      this.skillSlotRects.push({ owner: 'skill', slot, x: cx, y: cy, w: 30, h: 30 })
      this.drawImgFrame(UI_IMGS.winCommon, 57, cx, cy)

      const sk = this.allSkillSlots.get(slot)
      const hov = isTopSkill && mp.x >= cx && mp.x < cx + 30 && mp.y >= cy && mp.y < cy + 30
      const isDragSrc = isSkillDragging && this.slotDrag?.kind === 'skill' && this.slotDrag.srcSlot === slot

      if (sk) {
        if (sk.icon) {
          this.drawImgFrame(sk.icon.img, sk.icon.frame, cx + 1, cy + 1, false, 28, 28, isDragSrc ? 0.42 : 1)
        }
        const det = this.tooltipEngine.peekSkill(this.selfJob, sk.skillId)
        const isPassive = sk.skillId === 169 || (det ? !det.isActive : false)
        this.text.drawText(`Lv.${sk.level}`, cx + 2, cy + 1, {
          size: 9,
          r: isPassive ? 0.65 : 1.0,
          g: isPassive ? 0.98 : 0.95,
          b: isPassive ? 0.72 : 0.68,
        })
        if (isPassive) {
          this.text.drawText('被', cx + 28, cy + 17, { align: 'right', size: 9, r: 0.52, g: 0.94, b: 0.64 })
        }
        if (this.selectedLearnSkillId === sk.skillId) {
          r.drawOutline(cx - 1, cy - 1, 32, 32, 1.0, 0.88, 0.26, 1, 2)
        }
        if (isTopSkill) {
          this.rightClickZones.push({
            x: cx,
            y: cy,
            w: 30,
            h: 30,
            action: () => this.onRightClickSkillSlot(slot),
          })
        }
      }

      if (isDragSrc) {
        r.drawOutline(cx, cy, 30, 30, 1.0, 0.82, 0.30, 0.95, 1)
      } else if (hov && isSkillDragging) {
        r.drawRect(cx + 1, cy + 1, 28, 28, 0.22, 0.68, 1.0, 0.25, BlendMode.Additive)
        r.drawOutline(cx, cy, 30, 30, 0.48, 0.95, 1.0, 1, 2)
      } else if (hov && sk) {
        r.drawRect(cx + 1, cy + 1, 28, 28, 0.20, 0.58, 0.98, 0.24, BlendMode.Additive)
        r.drawOutline(cx, cy, 30, 30, 0.44, 0.90, 1.0, 1, 2)
        this.activeTooltip = { kind: 'skill', x: cx, y: cy + 15, skillId: sk.skillId, level: sk.level }
      }
    }

    // Row 6 (y = gy + 176): Unlearned PVF Skills (`Lv.0`) in this category (or EX skills when skillFeatureMode=true)
    const unlearned = this.allJobSkills.filter((sd) => {
      if (learnedMap.has(sd.skillId)) return false
      if (this.skillFeatureMode) return sd.isFeatureSkill
      if (sd.isFeatureSkill) return false
      if (Math.min(4, Math.max(0, sd.skillClass)) !== this.skillWinTab) return false
      if (sd.fitnessGrowTypes.length > 0 && this.selfGrowType > 0 && !sd.fitnessGrowTypes.includes(this.selfGrowType)) {
        return false
      }
      return true
    })
    const uy = gy + 177
    for (let i = 0; i < Math.min(6, unlearned.length); i++) {
      const sd = unlearned[i]
      const cx = gx + 5 + i * 39
      this.drawImgFrame(UI_IMGS.winCommon, 57, cx, uy)
      if (sd.icon) {
        this.drawImgFrame(sd.icon.img, sd.icon.frame, cx + 1, uy + 1, false, 28, 28, 0.46)
      }
      this.text.drawText(`Lv.${sd.requiredLevel}学`, cx + 1, uy + 18, { size: 9, r: 0.72, g: 0.84, b: 0.98 })
      if (this.selectedLearnSkillId === sd.skillId) {
        r.drawOutline(cx - 1, uy - 1, 32, 32, 1.0, 0.88, 0.26, 1, 2)
      }
      const hov = isTopSkill && mp.x >= cx && mp.x < cx + 30 && mp.y >= uy && mp.y < uy + 30
      if (hov) {
        r.drawOutline(cx, uy, 30, 30, 0.44, 0.90, 1.0, 1, 1)
        this.activeTooltip = { kind: 'skill', x: cx, y: uy + 15, skillId: sd.skillId, level: 1 }
      }
      this.buttons.push({ id: `skill_pick_unlearned:${sd.skillId}`, x: cx, y: uy, w: 30, h: 30 })
    }

    // Selected Skill Learning / Level-Up Bar (`1:31 BUY_SKILL`)
    const ly = wy + 294
    r.drawRect(wx + 12, ly, 240, 44, 0.05, 0.09, 0.16, 0.96)
    r.drawOutline(wx + 12, ly, 240, 44, 0.30, 0.44, 0.60, 0.95, 1)

    const selDet =
      this.selectedLearnSkillId > 0 ? this.tooltipEngine.peekSkill(this.selfJob, this.selectedLearnSkillId) : null
    if (selDet) {
      const curLv = learnedMap.get(selDet.skillId) ?? 0
      const maxLv = selDet.growTypeMaxLevels[this.selfGrowType] || selDet.maxLevel || 20
      const needCharLv = selDet.requiredLevel + curLv * Math.max(1, selDet.levelStep)
      const spCost = Math.max(0, selDet.spCost)
      const canLearn = curLv < maxLv && this.selfLevel >= needCharLv && this.sp >= spCost
      this.text.drawText(`${selDet.name} (Lv.${curLv}/${maxLv})`, wx + 18, ly + 6, {
        size: 11,
        bold: true,
        r: 1,
        g: 0.90,
        b: 0.55,
      })
      this.text.drawText(`需角色 Lv.${needCharLv} · 消耗 ${spCost} SP`, wx + 18, ly + 24, {
        size: 10,
        r: canLearn ? 0.56 : 0.96,
        g: canLearn ? 0.95 : 0.56,
        b: 0.65,
      })
      r.drawRect(wx + 182, ly + 10, 64, 24, canLearn ? 0.24 : 0.10, canLearn ? 0.38 : 0.12, canLearn ? 0.14 : 0.16, 0.96)
      r.drawOutline(wx + 182, ly + 10, 64, 24, canLearn ? 0.92 : 0.32, canLearn ? 0.80 : 0.36, 0.35, 1, 1)
      this.text.drawText(curLv === 0 ? '+ 学习' : '+ 升级', wx + 214, ly + 16, {
        align: 'center',
        size: 11,
        bold: true,
        r: canLearn ? 1 : 0.5,
        g: canLearn ? 0.94 : 0.52,
        b: canLearn ? 0.72 : 0.55,
      })
      if (canLearn) {
        this.buttons.push({ id: `skill_learn:${selDet.skillId}`, x: wx + 182, y: ly + 10, w: 64, h: 24 })
      }
    } else {
      this.text.drawText('点击任意已学/下方灰显未学技能可消耗 SP 学习升级', wx + 132, ly + 16, {
        align: 'center',
        size: 10,
        r: 0.75,
        g: 0.84,
        b: 0.95,
      })
    }

    // Bottom SP / TP footer (skillshop.img #0 SP badge, #17 TP badge)
    this.drawImgFrame(UI_IMGS.skillShop, 0, wx + 16, wy + 346)
    r.drawRect(wx + 56, wy + 346, 68, 16, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(wx + 56, wy + 346, 68, 16, 0.28, 0.38, 0.50, 0.9, 1)
    this.text.drawText(String(this.sp), wx + 119, wy + 348, { align: 'right', size: 11, r: 0.48, g: 0.86, b: 1.0 })

    this.drawImgFrame(UI_IMGS.skillShop, 17, wx + 138, wy + 346)
    r.drawRect(wx + 178, wy + 346, 68, 16, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(wx + 178, wy + 346, 68, 16, 0.28, 0.38, 0.50, 0.9, 1)
    this.text.drawText('0', wx + 241, wy + 348, { align: 'right', size: 11, r: 0.95, g: 0.78, b: 0.45 })

    this.text.drawText('提示：左键拖拽移动快捷键，单击技能可学习/升级', wx + 132, wy + 372, {
      align: 'center',
      size: 10,
      r: 0.72,
      g: 0.82,
      b: 0.94,
    })
  }

  private renderDraggedSlotGhost(): void {
    const drag = this.slotDrag
    if (!drag || !drag.dragging) return
    const mp = this.input.getMousePos()
    const gx = Math.round(mp.x - 14)
    const gy = Math.round(mp.y - 14)
    const r = this.renderer
    r.drawRect(gx - 1, gy - 1, 30, 30, 0.04, 0.08, 0.14, 0.85)
    if (drag.kind === 'item') {
      drawPvfItemIcon(r, this.res, drag.icon, this.tooltipEngine.peekItem(drag.itemId), gx, gy, {
        w: 28,
        h: 28,
        alpha: 0.92,
        isEquipped: drag.srcWire === 3,
      })
    } else if (drag.icon) {
      this.drawImgFrame(drag.icon.img, drag.icon.frame, gx, gy, false, 28, 28, 0.92)
    }
    r.drawOutline(gx - 1, gy - 1, 30, 30, 1.0, 0.86, 0.36, 0.98, 2)
    if (drag.kind === 'skill') {
      this.text.drawText(`Lv.${drag.level}`, gx + 1, gy + 1, { size: 9, r: 1, g: 0.95, b: 0.72 })
    } else if (drag.count > 1) {
      this.text.drawText(String(drag.count), gx + 27, gy + 1, { align: 'right', size: 10, r: 1, g: 1, b: 1 })
    }
  }

  private renderActiveTooltip(tip: ActiveHoverTooltip): void {
    if (tip.kind === 'pill') {
      renderPillTooltip(this.renderer, this.text, tip.x, tip.y, tip.text)
      return
    }
    if (tip.kind === 'world') {
      // t112（t109 HINT-TIP-01/05）：Town Map 区域悬停多行 tooltip（PC t97 state-29：黑底白字多行；行来自 PVF worldmap/既有地区名）
      renderWorldTooltip(this.renderer, this.text, tip.x, tip.y, tip.lines)
      return
    }
    if (tip.kind === 'skill') {
      const sk = this.tooltipEngine.peekSkill(this.selfJob, tip.skillId)
      if (!sk) return
      let equippedWeapon: WeaponArchetypeInfo | null = null
      const wornWeapon = this.wornSlots.get(9)
      if (wornWeapon) {
        equippedWeapon = this.tooltipEngine.peekItem(wornWeapon.itemId)?.weaponInfo ?? null
      }
      renderSkillTooltip(
        this.renderer,
        this.text,
        sk,
        tip.level,
        tip.x,
        tip.y,
        this.tooltipDetailedMode,
        equippedWeapon,
      )
      return
    }
    if (tip.kind === 'item') {
      const det = this.tooltipEngine.peekItem(tip.inst.itemId)
      if (!det) return
      renderItemTooltip(
        this.renderer,
        this.text,
        this.tooltipEngine,
        det,
        tip.inst,
        tip.x,
        tip.y,
        this.selfJob,
        this.selfGrowType,
        this.selfLevel,
        this.selfWorn,
        this.tooltipDetailedMode,
      )
    }
  }

  // ---- 100% PVF-Driven NPC Popup Action Menu & Full Portrait Dialog Window ----
  private buildNpcMenuItems(def: NpcDef): Array<{ id: string; label: string }> {
    const items: Array<{ id: string; label: string }> = []
    const seen = new Set<string>()
    const pushItem = (id: string, label: string) => {
      if (!seen.has(id)) {
        seen.add(id)
        items.push({ id, label })
      }
    }

    // Strictly gate "任务" on whether this NPC currently has active / turn-in / acceptable quests for the player!
    const qStatus = this.panels.getNpcQuestStatus(def.id, this.activeQuestSlots, this.acceptableQuests, this.bagItems)
    if (qStatus.hasAny) {
      pushItem('npc_quest', NPC_MENU_LABELS.quest)
    }
    if (def.dialogs.length > 0 || def.questSpeech) {
      pushItem('npc_talk', NPC_MENU_LABELS.talk)
    }

    for (const r of def.roles) {
      switch (r.role) {
        case 'item shop':
        case 'itemshop':
          // t112（t109 HINT-NPC-07）：PC t97 state-11 项名为「物品店」（旧「商店」）
          pushItem(`npc_shop:${r.arg}`, NPC_MENU_LABELS.itemShop)
          break
        case 'sera shop':
          // t112（t109 HINT-NPC-07）：PC t97 state-11 项名为「商城」（旧文案为自造组合）
          pushItem('gmenu:cashshop', NPC_MENU_LABELS.cashShop)
          break
        // t112（t109 HINT-NPC-06）：PVF `[passpad] 0` 已有（seria.npc [role]），此前无分支 → 补「设置二级密码」入口（占位，协议未实现）
        case 'passpad':
          pushItem('npc_passpad', NPC_MENU_LABELS.passpad)
          break
        case 'upgrade item':
          pushItem('npc_upgrade', '装备强化')
          break
        case 'disjoint item':
          pushItem('npc_disjoint', '分解装备')
          break
        case 'product item':
          pushItem(`npc_product:${r.arg}`, '生产')
          break
        case 'job change': {
          const prof =
            r.arg === 1
              ? '副职业 (附魔师)'
              : r.arg === 2
                ? '副职业 (控偶师)'
                : r.arg === 3
                  ? '副职业 (炼金术师)'
                  : r.arg === 4
                    ? '副职业 (分解师)'
                    : '副职业管理'
          pushItem(`npc_role:${prof}`, prof)
          break
        }
        case 'guild':
          pushItem('npc_role:公会管理', '公会管理')
          break
        case 'recover stamina':
          if (this.stamina < 100) {
            pushItem('npc_stamina', '恢复虚弱')
          }
          break
        case 'move town': {
          const dstName = this.catalog.towns.get(r.arg)?.name ?? `城镇 ${r.arg}`
          pushItem(`npc_movetown:${r.arg}`, `区域移动 → ${dstName}`)
          break
        }
      }
    }

    if (this.npcTeachesPlayerJob(def)) {
      pushItem('npc_learn_skill', NPC_MENU_LABELS.learnSkill)
    }
    // Note: "好感度赠礼" is intentionally excluded — unreleased pre-research feature in 2011 CN 60 version!
    if (items.length === 0) {
      pushItem('npc_talk', NPC_MENU_LABELS.talk)
    }
    // t112（t109 HINT-NPC-07）：PC t97 state-11 菜单无「取消」项（6 项：对话/物品店/学习技能/任务/商城/设置二级密码）→ 去掉；
    //   菜单仍可点空白处/ESC 关闭（见 main.ts「关闭 NPC 弹出菜单」）。「取消」是否存在于其它 NPC 属 [待证]。
    // 顺序按 PC 截图：对话 → 物品店 → 学习技能 → 任务 → 商城 → 设置二级密码（其它 role 项排在任务之后、商城之前）。
    return orderNpcMenuItems(items)
  }

  private renderNpcPopupMenu(): void {
    if (!this.popupNpc) return
    const { def } = this.popupNpc.placement
    const items = this.buildNpcMenuItems(def)

    // t112（t109 HINT-NPC-07）：PC t97 state-11 菜单标题为「赛丽亚·克鲁敏」= `def.name`（旧用 `fieldName`「赛丽亚」）
    const title = npcMenuTitle(def)
    let maxW = this.text.measureWidth(title, 12, true) + 32
    for (const it of items) {
      maxW = Math.max(maxW, this.text.measureWidth(it.label, 12, false) + 28)
    }
    const w = Math.max(138, Math.min(200, maxW))
    const h = 28 + items.length * 21
    const x = Math.max(6, Math.min(634 - w, this.popupNpc.sx))
    const y = Math.max(6, Math.min(388 - h, this.popupNpc.sy))
    this.drawDnfWindowBox(x, y, w, h, title)

    const mp = this.input.getMousePos()
    for (let i = 0; i < items.length; i++) {
      const iy = y + 25 + i * 21
      const hov = mp.x >= x + 4 && mp.x <= x + w - 4 && mp.y >= iy && mp.y <= iy + 19
      if (hov) this.renderer.drawRect(x + 4, iy, w - 8, 19, 0.18, 0.34, 0.56, 0.85)
      this.text.drawText(items[i].label, x + w * 0.5, iy + 3, {
        align: 'center',
        r: hov ? 1 : 0.9,
        g: hov ? 0.94 : 0.88,
        b: hov ? 0.65 : 0.82,
      })
      this.buttons.push({ id: items[i].id, x: x + 4, y: iy, w: w - 8, h: 19 })
    }
  }

  /**
   * t110（t97 §6）：城镇底部引导提示条（最小版，按 t97 截图布局：底部 HUD 上方深色半透明条 + 左侧黄色「!」+ 右侧 X）。
   * 文本来自 PVF `etc/tutorialinfo.etc` `[text] 6` → `etc/etc.chn.str` `tutorial_text_6`（见 loadHintTexts）；
   * 未读到文本或已点 X 关闭 → 不绘制。样式为近似最小版（未逐像素复刻，见 docs/verify/t110-hint-batch1.md）。
   */
  private renderTownGuideBar(): void {
    if (!townGuideBarVisible(this.guideBar, this.screen)) return
    const r = this.renderer
    const L = TOWN_GUIDE_BAR_LAYOUT
    const mp = this.input.getMousePos()
    // 条体（深色半透明）+ 细描边
    r.drawRect(L.barX, L.barY, L.barW, L.barH, 0.04, 0.05, 0.09, 0.82)
    r.drawOutline(L.barX, L.barY, L.barW, L.barH, 0.38, 0.4, 0.46, 0.7, 1)
    // 左侧黄色「!」图标（近似：黄色方块 + 深色感叹号，与 PC 圆形图标有差异）
    r.drawRect(L.iconCx - L.iconR, L.iconCy - L.iconR, L.iconR * 2, L.iconR * 2, 0.98, 0.8, 0.22, 1)
    r.drawOutline(L.iconCx - L.iconR, L.iconCy - L.iconR, L.iconR * 2, L.iconR * 2, 0.55, 0.4, 0.08, 1, 1)
    this.text.drawText('!', L.iconCx, L.iconCy - 8, { align: 'center', size: 14, bold: true, r: 0.2, g: 0.12, b: 0.02 })
    // 文本（PVF 原文；白色偏暖）
    this.text.drawText(this.guideBar.text ?? '', L.textX, L.textY, { size: 12, r: 0.96, g: 0.94, b: 0.86 })
    // 右侧关闭 X（hover 高亮；按钮命中区与图标同域）
    const hover = mp.x >= L.closeX && mp.x <= L.closeX + L.closeW && mp.y >= L.closeY && mp.y <= L.closeY + L.closeH
    this.text.drawText('✕', L.closeX + L.closeW / 2, L.closeY + 2, {
      align: 'center',
      size: 12,
      r: hover ? 1 : 0.78,
      g: hover ? 0.92 : 0.76,
      b: hover ? 0.6 : 0.72,
    })
    this.buttons.push({ id: TOWN_GUIDE_CLOSE_BUTTON_ID, x: L.closeX, y: L.closeY, w: L.closeW, h: L.closeH })
  }

  /**
   * t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 图文提示弹窗（最小闭环）。
   *  - 数据：this.tutorialTips（25 条；title/content 已由表 4 `.str` 解析；image 为 `Sprite/Interface/TutorialTip/bNN.img`）。
   *  - 显示时机 PC 未实测：首进城自动展示第 1 条（autoShowTutorialTip），「下一条」按 no 顺序翻页，「关闭」本会话不再显示。
   *  - 图片：若 `getFrame(image, 0)` 已缓存（loadHintTexts 预热/或打开时加载）则等比缩放显示；否则仅文本（不阻断）。
   *  - 样式/坐标/触发为最小占位（非 PC 实测），见 docs/verify/t116-hint-batch3.md 遗留。
   */
  private renderTutorialTipModal(): void {
    const st = this.tutorialTipState
    const tips = this.tutorialTips
    if (st.index < 0 || st.index >= tips.length) return
    const tip = tips[st.index]
    const L = TUTORIAL_TIP_LAYOUT
    this.drawDnfWindowBox(L.x, L.y, L.w, L.h, tip.title)
    const topY = L.textY + 6
    const frame = tip.image ? this.getFrame(tip.image, 0) : null
    if (frame) {
      const scale = Math.min(L.imageMaxW / Math.max(1, frame.w), L.imageMaxH / Math.max(1, frame.h), 1)
      const iw = Math.max(1, Math.round(frame.w * scale))
      const ih = Math.max(1, Math.round(frame.h * scale))
      this.drawImgFrame(tip.image, 0, L.x + L.w - iw - L.padX, topY, false, iw, ih)
    }
    const contentW = frame ? L.w - L.padX * 2 - L.imageMaxW - 10 : L.w - L.padX * 2
    const lines = this.text.wrapLines(tip.content, contentW, 12, false)
    const maxLines = Math.max(1, Math.floor((L.y + L.h - 34 - topY) / 17))
    for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
      this.text.drawText(lines[i], L.x + L.padX, topY + i * 17, { size: 12, r: 0.94, g: 0.92, b: 0.86 })
    }
    // 底部按钮：下一条（还有下一条时）/ 关闭
    const mp = this.input.getMousePos()
    const bh = 22
    const by = L.y + L.h - bh - 10
    const drawTipBtn = (id: string, label: string, bx: number, bw: number): void => {
      const hover = mp.x >= bx && mp.x <= bx + bw && mp.y >= by && mp.y <= by + bh
      const r = this.renderer
      r.drawRect(bx, by, bw, bh, hover ? 0.20 : 0.10, hover ? 0.30 : 0.17, hover ? 0.44 : 0.26, 0.96)
      r.drawOutline(bx, by, bw, bh, 0.55, 0.65, 0.78, 0.95, 1)
      this.text.drawText(label, bx + bw / 2, by + 4, { align: 'center', size: 11, r: 0.95, g: 0.9, b: 0.72 })
      this.buttons.push({ id, x: bx, y: by, w: bw, h: bh })
    }
    const closeW = 78
    const closeX = L.x + L.w - L.padX - closeW
    drawTipBtn(TUTORIAL_TIP_CLOSE_BUTTON_ID, '关闭', closeX, closeW)
    if (st.index + 1 < tips.length) drawTipBtn(TUTORIAL_TIP_NEXT_BUTTON_ID, '下一条', closeX - 88, closeW)
    this.text.drawText(`${st.index + 1}/${tips.length}`, L.x + L.w - L.padX, L.y + 6, {
      align: 'right',
      size: 11,
      r: 0.85,
      g: 0.85,
      b: 0.78,
    })
  }

  private renderNpcDialogWindow(): void {
    if (!this.dialogNpc) return
    const { def, customText } = this.dialogNpc
    // t116：任务态脚本（标题任务名 / solveMsg / conditionMsg / dialogs）+ 分页光标
    const script = this.dialogNpc.script ?? buildNpcDialogScript(def, { customText })
    const cursor0 = this.dialogNpc.cursor ?? initialDialogCursor()

    // Draw NPC Big Portrait behind/above left of native 618x165 dialog window (Map/Npc/NpcFace01..03.img)
    if (def.bigFace) {
      this.drawImgFrame(def.bigFace.img, def.bigFace.frame, 18, 92)
    }

    const bx = 11
    const by = 222
    const bw = 618
    const bh = 165
    if (!this.drawImgFrame(UI_IMGS.npcDialog, 0, bx, by)) {
      this.drawDnfWindowBox(bx, by, bw, bh, def.name)
    }

    const npcName = def.name || def.fieldName
    // t116（t97 state-05）：任务态标题「NPC 名 / 任务名」（如「赛丽亚·克鲁敏 / 与赛丽亚的初次见面」）；
    // 无任务态时仍按 t110：hasFavor → 「好感度：」标签（数值不显示）。
    const header = script.title ? `${npcName} / ${script.title}` : npcName
    this.text.drawText(header, bx + 22, by + 16, {
      size: 13,
      bold: true,
      r: 1.0,
      g: 0.88,
      b: 0.52,
    })
    // t110（t97 §6）：PC 实测无任务态的对话标题为「赛丽亚·克鲁敏   好感度：」（hasFavor = PVF `[favorable relationship]`）。
    // 好感度数值：PVF `[favorable relationship]` 段有 `[default favor] 2100` 等数据，但 parseNpc 当前未解析该段、
    // PC 数值显示格式未实测 → 只显示标签不显示数值（不臆造）；任务态（有任务名标题）时不叠加该标签（t97 state-05 未见）。
    if (!script.title && def.hasFavor) {
      const nw = this.text.measureWidth(npcName, 13, true)
      this.text.drawText('好感度：', bx + 22 + nw + 18, by + 17, { size: 12, r: 0.86, g: 0.83, b: 0.72 })
    }

    // t116（t109 HINT-NPC-04）：长文本按 wrapLines 结果分页（每页 5 行），不再 `Math.min(5, lines.length)` 硬截断；
    // 文本全部来自 PVF（solveMsg / conditionMsg / npc.chn.str dialogs / questSpeech）；
    // 无任何文本时显示明示占位 `（无对话文本）`（原自造问候语已移除）。
    const pageCounts = this.npcDialogPageCounts(script)
    const entryIdx = Math.min(cursor0.entryIdx, script.entries.length - 1)
    const entryText = script.entries[entryIdx] ?? ''
    const lines = this.text.wrapLines(entryText, NPC_DIALOG_TEXT_WIDTH, 12, false)
    const pages = paginateDialogLines(lines, NPC_DIALOG_LINES_PER_PAGE)
    const pageIdx = Math.min(cursor0.pageIdx, pages.length - 1)
    const cur: DialogCursor = { entryIdx, pageIdx }
    const pageLines = pages[pageIdx] ?? []
    for (let i = 0; i < pageLines.length; i++) {
      this.text.drawText(pageLines[i], bx + 24, by + 42 + i * 18, { r: 0.94, g: 0.92, b: 0.86 })
    }

    // 有下一页（翻页）或下一条对话时才显示 Space 提示（PVF 无该文案；PC t97 截图未见；为分页可用性的最小自造提示，见报告遗留）
    const hint = dialogCursorHint(cur, pageCounts)
    if (hint && !customText) {
      this.drawSpriteButton('npc_talk', UI_IMGS.npcDialog, [16, 16, 16, 16], bx + bw - 114, by + bh - 40)
      this.text.drawText(`${dialogCursorCounter(cur, pageCounts)} ${hint}`, bx + bw - 122, by + bh - 28, {
        align: 'right',
        size: 11,
        r: 0.96,
        g: 0.84,
        b: 0.46,
      })
    }
    // Native Chinese red "退出" button (`npc_dialog_ui.img #18`, 66x28) + top-right close X
    this.drawSpriteButton('npc_close', UI_IMGS.npcDialog, [18, 18, 18, 18], bx + bw - 78, by + bh - 36)
    this.drawSpriteButton('npc_close', UI_IMGS.winCommon, [42, 43, 44, 45], bx + bw - 22, by + 10)
  }

  // ---- PVF-Driven Town & World Area Map Navigator (`N`) ----
  private renderTownMapOverlay(): void {
    const r = this.renderer
    const wx = 26
    const wy = 28
    const ww = 588
    const wh = 354
    this.drawDnfWindowBox(wx, wy, ww, wh, '阿拉德 & 天界 · 全城镇区域地图 (PVF 实时驱动)')
    this.drawSpriteButton('townmap_close', UI_IMGS.winCommon, [42, 43, 44, 45], wx + ww - 18, wy + 7)

    // Top tabs for all towns in town/town.lst (1..9)
    const towns = Array.from(this.catalog.towns.values()).filter((t) => t.areas.length > 0)
    let tx = wx + 10
    for (const t of towns) {
      const tw = Math.max(54, this.text.measureWidth(t.name, 11, false) + 12)
      const active = t.village === this.townMapSelectedVillage
      r.drawRect(tx, wy + 28, tw, 20, active ? 0.18 : 0.07, active ? 0.34 : 0.12, active ? 0.54 : 0.20, 0.95)
      r.drawOutline(tx, wy + 28, tw, 20, active ? 0.65 : 0.30, active ? 0.82 : 0.40, active ? 0.98 : 0.52, 1, 1)
      this.text.drawText(t.name, tx + tw * 0.5, wy + 31, {
        align: 'center',
        size: 11,
        r: active ? 1 : 0.78,
        g: active ? 0.94 : 0.82,
        b: active ? 0.65 : 0.88,
      })
      this.buttons.push({ id: `townmap_v:${t.village}`, x: tx, y: wy + 28, w: tw, h: 20 })
      tx += tw + 4
    }

    const selTown = this.catalog.towns.get(this.townMapSelectedVillage)
    if (!selTown) return

    this.text.drawText(
      `当前浏览：[${selTown.name}]（共 ${selTown.areas.length} 个房间/区域，点击任意区域可直接前往验收）`,
      wx + 14,
      wy + 56,
      { size: 11, r: 0.75, g: 0.88, b: 0.98 },
    )

    // Render all areas of selected town as clickable cards with area type & map path
    const cols = 2
    const cardW = 276
    const cardH = 42
    for (let i = 0; i < selTown.areas.length; i++) {
      const a = selTown.areas[i]
      const col = i % cols
      const row = Math.floor(i / cols)
      const cx = wx + 14 + col * (cardW + 8)
      const cy = wy + 76 + row * (cardH + 6)
      if (cy + cardH > wy + wh - 8) break

      const isHere = selTown.village === this.currentVillage && a.areaId === this.currentArea
      const mp = this.input.getMousePos()
      const hov = mp.x >= cx && mp.x <= cx + cardW && mp.y >= cy && mp.y <= cy + cardH

      r.drawRect(
        cx, cy, cardW, cardH,
        isHere ? 0.16 : hov ? 0.12 : 0.06,
        isHere ? 0.30 : hov ? 0.22 : 0.10,
        isHere ? 0.22 : hov ? 0.36 : 0.17,
        0.95,
      )
      r.drawOutline(
        cx, cy, cardW, cardH,
        isHere ? 0.42 : hov ? 0.55 : 0.28,
        isHere ? 0.92 : hov ? 0.75 : 0.38,
        isHere ? 0.55 : hov ? 0.96 : 0.50,
        1, 1,
      )

      const shortMap = a.mapPath.replace(/^map\//, '')
      const badge = a.areaType === 'gate' ? '[赛丽亚房间]' : a.areaType === 'dungeon gate' ? '[副本入口区]' : `[区域 #${a.areaId}]`
      this.text.drawText(`${badge} ${shortMap}`, cx + 8, cy + 6, {
        size: 12,
        r: isHere ? 0.55 : 0.95,
        g: isHere ? 1.0 : 0.90,
        b: isHere ? 0.65 : 0.72,
      })
      this.text.drawText(isHere ? '★ 当前所在位置' : '点击立即前往该角落 →', cx + 8, cy + 23, {
        size: 11,
        r: isHere ? 0.48 : 0.70,
        g: isHere ? 0.95 : 0.80,
        b: isHere ? 0.60 : 0.92,
      })
      this.buttons.push({ id: `townmap_go:${selTown.village}:${a.areaId}`, x: cx, y: cy, w: cardW, h: cardH })
    }
  }

  // ---- Always-Docked Right Chat Panel (`ui/chat/doublechat1..3.ui`, x: 640..960, y: 0..480) ----
  private renderDockedChatPanel(): void {
    const r = this.renderer
    const ox = 640

    // Stone arch hall background inside chat pane (matching user's 6 reference screenshots!)
    this.drawImgFrame(UI_IMGS.selectChar, 0, ox - 160, 0, false, undefined, undefined, 0.48)
    r.drawRect(ox, 0, 320, 480, 0.03, 0.06, 0.10, 0.55)
    r.drawRect(ox, 0, 2, 480, 0.34, 0.42, 0.52, 0.95)

    // Box 1: 系统 (doublechat1.ui: y=4..94)
    this.drawChatSectionFrame(ox + 4, 4, 312, 90, ['系统'], 0)
    const sysLines = this.chatLogs.filter((c) => c.box === 'sys').slice(-4)
    for (let i = 0; i < sysLines.length; i++) {
      const m = sysLines[i]
      this.text.drawText(m.text, ox + 12, 26 + i * 16, { r: m.r, g: m.g, b: m.b })
    }

    // Box 2: 喇叭 (doublechat2.ui: y=98..188)
    this.drawChatSectionFrame(ox + 4, 98, 312, 90, ['喇叭'], 0)
    const hornLines = this.chatLogs.filter((c) => c.box === 'horn').slice(-4)
    for (let i = 0; i < hornLines.length; i++) {
      const m = hornLines[i]
      this.text.drawText(m.text, ox + 12, 120 + i * 16, { r: m.r, g: m.g, b: m.b })
    }

    // Box 3: 普通 | 队伍 | 公会 | 师徒 | 悄悄话 (doublechat3.ui: y=192..476)
    const tabs = ['普通', '队伍', '公会', '师徒', '悄悄话']
    this.drawChatSectionFrame(ox + 4, 192, 312, 284, tabs, this.chatTab, true)

    const chatLines = this.chatLogs
      .filter((c) => c.box === 'chat' && (this.chatTab === 0 || c.tab === this.chatTab))
      .slice(-13)
    for (let i = 0; i < chatLines.length; i++) {
      const m = chatLines[i]
      this.text.drawText(m.text, ox + 12, 218 + i * 17, { r: m.r, g: m.g, b: m.b })
    }
  }

  private drawChatSectionFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    tabs: string[],
    activeIdx: number,
    interactiveTabs = false,
  ): void {
    const r = this.renderer
    const tabW = 58
    const tabH = 18

    // Body box below tab bar
    r.drawRect(x, y + tabH, w, h - tabH, 0.04, 0.09, 0.14, 0.62)
    r.drawOutline(x, y + tabH, w, h - tabH, 0.44, 0.46, 0.36, 0.9, 1)

    // Right scrollbar track + arrows (chatting_ver4.img #2, #4)
    r.drawRect(x + w - 13, y + tabH + 2, 11, h - tabH - 4, 0.03, 0.06, 0.10, 0.75)
    this.drawImgFrame(UI_IMGS.chatVer4, 2, x + w - 13, y + tabH + 2)
    this.drawImgFrame(UI_IMGS.chatVer4, 4, x + w - 13, y + h - 15)

    for (let i = 0; i < tabs.length; i++) {
      const tx = x + 6 + i * 60
      const active = i === activeIdx
      r.drawRect(tx, y, tabW, tabH + (active ? 1 : 0), active ? 0.09 : 0.04, active ? 0.22 : 0.09, active ? 0.36 : 0.15, 0.92)
      r.drawOutline(tx, y, tabW, tabH, active ? 0.68 : 0.36, active ? 0.64 : 0.40, active ? 0.44 : 0.44, 0.95, 1)
      this.text.drawText(tabs[i], tx + 24, y + 3, {
        align: 'center',
        size: 11,
        r: active ? 1 : 0.76,
        g: active ? 0.96 : 0.78,
        b: active ? 0.85 : 0.80,
      })
      // Small '+' button (chatting_ver4.img #141)
      this.drawImgFrame(UI_IMGS.chatVer4, 141, tx + 45, y + 4)
      if (interactiveTabs) {
        this.buttons.push({ id: `chat_tab:${i}`, x: tx, y, w: tabW, h: tabH })
      }
    }
  }

  private renderGauntletCursor(): void {
    const mp = this.input.getMousePos()
    // cursor.img #19..23 (black gauntlet with rotating golden ring) is strictly a protocol-wait spinner!
    const waitingNet = this.client ? this.client.isWaitingNetwork() : false
    const frameIdx = waitingNet
      ? 19 + (Math.floor(this.elapsedMs / 80) % 5)
      : mp.down
        ? 1
        : 0
    this.drawImgFrame(UI_IMGS.cursor, frameIdx, Math.round(mp.x), Math.round(mp.y))
  }
}

void new DnfWebApp().start()
