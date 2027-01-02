// DNF 2011 CN A12 — 100% Authentic NPK-Sprite & PVF-Driven Town Map (N), 5 HUD Global Menus,
// Character Info (M: profile.img), Quest System (Q: reformquestwindow.img + questreward.img + npc_dialog_ui.img),
// Safe (storagewindowtitle.img + storagewindow.img), Mailbox (mailwindow2.img),
// NPC Shop (stackableshopwindow.img), Kiri Upgrade (newenchantwindow.img), Norton Disjoint (disjointshopwindow.img),
// Recipe Production (compound_ver2.img), Settings / Keybinds (newoptionwindow.img), and Disconnect Modal.

import type {
  A12Client,
  ActiveQuestSlot,
  MailAttachmentRow,
  MailLetterRow,
  SelfCharStats,
  WornEquipEntry,
} from './a12Client'
import type { GameAudio } from './audio'
import { BlendMode, GL2SpriteRenderer } from './glRenderer'
import {
  PvfCatalog,
  type IconRef,
  type NpcDef,
  type PaperdollRig,
  type PvfQuestDef,
  type PvfRecipeDef,
  type PvfShopDef,
  type TownMapSheetDef,
} from './pvfCatalog'
import {
  PvfTooltipEngine,
  drawPvfItemIcon,
  rarityColor,
  type TooltipItemInstance,
} from './pvfTooltip'
import type { GpuSpriteFrame, ResourceManager } from './resourceManager'
import type { WebGLTextAtlas } from './textAtlas'
// t112（t109 HINT-TIP-01）：Town Map 区域悬停多行 tooltip 的行构造（推荐等级 + 地区名 + 副本名列表）
import { buildWorldTooltipLines } from './hints/worldTooltip'
// t121（t109 HINT-QUEST-02/04）：任务面板文案/徽章（PC t97 state-05 实测）与任务态显示
import {
  questAcceptedSectionText,
  questBadgeFor,
  questGradeBadge,
  questPanelEmptyText,
  questPanelHeaderText,
  questPanelWindowTitle,
} from './hints/questHud'
// t121（t109 HINT-TIP-02）：区域名 PVF 化（worldmap.chn.str 表 15 的 wdm [name] + 首副本名），旧硬编码表仅作 fallback
import {
  WORLD_AREA_NAME_KEYS,
  WORLD_AREA_NAME_TABLE,
  WORLD_AREA_NAMES_FALLBACK,
  resolveWorldTooltipAreaLine,
} from './hints/worldAreaNames'

export interface PanelBagCell {
  slot: number
  itemId: number
  count: number
  upgrade: number
  durability: number
  seal: number
  enchant: number
  icon: IconRef | null
}

export interface PanelButtonRect {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export type PanelTooltipReq =
  | { kind: 'pill'; x: number; y: number; text: string }
  | { kind: 'item'; x: number; y: number; inst: TooltipItemInstance }
  // t112（t109 HINT-TIP-01/05）：Town Map 区域悬停多行 tooltip（PC t97 state-29 黑底白字多行；行由 buildWorldTooltipLines 构造）
  | { kind: 'world'; x: number; y: number; lines: string[] }

export type ActiveCenterPanel =
  | 'none'
  | 'charinfo'
  | 'quests'
  | 'safe'
  | 'mailbox'
  | 'shop'
  | 'upgrade'
  | 'disjoint'
  | 'compound'
  | 'settings'
  | 'keybinds'
  | 'community'

export interface PanelRenderContext {
  inDungeon: boolean
  mouseX: number
  mouseY: number
  mouseDown: boolean
  elapsedMs: number
  selfJob: number
  selfGrowType: number
  selfAwakening: number
  selfLevel: number
  selfName: string
  selfX: number
  selfY: number
  currentVillage: number
  currentArea: number
  exp: number
  sp: number
  gold: number
  cera: number
  winPoint: number
  stamina: number
  hpCur: number
  hpMax: number
  mpCur: number
  mpMax: number
  stats: SelfCharStats | null
  selfRig: PaperdollRig | null
  selfWorn: WornEquipEntry[]
  wornSlots: Map<number, WornEquipEntry & { icon: IconRef | null }>
  bagItems: Map<number, PanelBagCell>
  cargoItems: Map<number, PanelBagCell>
  cargoCapacity: number
  activeQuestSlots: Map<number, ActiveQuestSlot>
  acceptableQuests: Set<number>
  mailAttachments: MailAttachmentRow[]
  mailLetters: MailLetterRow[]
  onlinePeerNames: string[]
  tooltipDetailedMode: boolean
  buttons: PanelButtonRect[]
  onHoverTooltip: (tip: PanelTooltipReq) => void
}

export const GLOBAL_NAV_IMGS = {
  myInfo: 'interface/globalnavigation/myinfomenu.img',
  community: 'interface/globalnavigation/communitymenu.img',
  contents: 'interface/globalnavigation/contentsmenu.img',
  service: 'interface/globalnavigation/servicemenu.img',
  system: 'interface/globalnavigation/systemmenu.img',
  minimapTown: 'interface/minimap_minimap_town.img',
  minimapNpc: 'interface/minimap_minimap_npc_icon.img',
  winCommon: 'interface/windowcommon.img',
  questIcon: 'interface/quest/quest_npcicon.img',
  titleAcc: 'interface/newwindowui/titleaccessory.img',
  profile: 'interface/newwindowui/profile.img',
  profileIcon: 'interface/newwindowui/profile_icon.img',
  reformQuest: 'interface/quest/reformquestwindow.img',
  questReward: 'interface/questreward.img',
  npcDialog: 'interface/npc_dialog_ui.img',
  storageTitle: 'interface/newwindowui/storagewindowtitle.img',
  storageWin: 'interface/newwindowui/storagewindow.img',
  mailWin2: 'interface/mailwindow2.img',
  stackShop: 'interface/stackableshopwindow.img',
  enchantWin: 'interface/newwindowui/newenchantwindow.img',
  disjointWin: 'interface/disjointshopwindow.img',
  compoundV2: 'interface/newstyle/windows/popup/compound_ver2.img',
  newOption: 'interface/newwindowui/newoptionwindow.img',
  inventory: 'interface/newstyle/windows/inventory/inventory.img',
} as const

// t121：旧 `WORLD_AREA_NAMES` 硬编码表已迁至 `hints/worldAreaNames.ts`（`WORLD_AREA_NAMES_FALLBACK`），
// 仅作 PVF 未命中时的 fallback；主来源为 PVF（worldmap wdm [name] 表 15 + world 首副本名）。

const NPC_FUNC_FILTERS = [
  { key: 'all', label: 'NPC功能查询' },
  { key: 'shop', label: '商店 / 买卖修理' },
  { key: 'upgrade', label: '装备强化 / 增幅' },
  { key: 'craft', label: '分解 / 生产合成' },
  { key: 'storage', label: '金库 / 邮件箱' },
  { key: 'skill', label: '职业导师 / 学技能' },
  { key: 'move', label: '码头 / 区域移动' },
] as const

const QUEST_FILTERS = [
  { key: 'all', label: '查询任务' },
  { key: 'avail', label: '可接受任务 (!)' },
  { key: 'active', label: '进行中 / 可交付 (?)' },
] as const

export function countBagItemById(bagItems: Map<number, PanelBagCell>, itemId: number): number {
  let sum = 0
  for (const c of bagItems.values()) {
    if (c.itemId === itemId) sum += Math.max(1, c.count)
  }
  return sum
}

export function findBagSlotByItemId(bagItems: Map<number, PanelBagCell>, itemId: number): PanelBagCell | null {
  for (const c of bagItems.values()) {
    if (c.itemId === itemId && c.slot >= 9) return c
  }
  for (const c of bagItems.values()) {
    if (c.itemId === itemId) return c
  }
  return null
}

/** Determine required items & whether an active PVF quest is ready to turn in. */
export function evaluateQuestProgress(
  q: PvfQuestDef,
  slot: ActiveQuestSlot | undefined,
  bagItems: Map<number, PanelBagCell>,
): {
  reqItems: Array<{ itemId: number; need: number; have: number }>
  triggerLeft: number
  ready: boolean
} {
  const reqItems: Array<{ itemId: number; need: number; have: number }> = []
  const qt = q.questType.toLowerCase()
  if (qt.includes('seeking') || qt.includes('collect') || qt.includes('deliver')) {
    for (let i = 0; i + 1 < q.intData.length; i += 2) {
      const id = q.intData[i]
      const need = q.intData[i + 1]
      if (id > 0 && need > 0) {
        reqItems.push({ itemId: id, need, have: countBagItemById(bagItems, id) })
      }
    }
  }
  const triggerLeft = slot ? Math.max(0, slot.trigger) : 0
  const itemsOk = reqItems.every((ri) => ri.have >= ri.need)
  const triggerOk = qt.includes('seeking') ? true : triggerLeft === 0
  return { reqItems, triggerLeft, ready: itemsOk && triggerOk }
}

export function formatQuestGradeBadge(q: PvfQuestDef): { tag: string; r: number; g: number; b: number } {
  // t121（t109 HINT-QUEST-02）：PC t97 state-05 实测徽章文案不带方括号（主线 / 已完成 / 重复 / 普通）；
  // 实现迁至 hints/questHud.ts（含可交付 →「已完成」）。
  return questGradeBadge(q.grade, q.rewardType, q.name)
}

/** Map PVF job/awakening quest to authentic `interface/questreward.img` ribbon frame (`211x38`). */
function matchQuestRewardRibbon(q: PvfQuestDef): number {
  const n = q.name
  const rt = q.rewardType.toLowerCase()
  if (n.includes('深渊')) return 39
  if (rt.includes('awak') || n.includes('觉醒')) {
    if (n.includes('剑圣')) return 21
    if (n.includes('弑魂')) return 22
    if (n.includes('狱血魔神')) return 23
    if (n.includes('大暗黑天')) return 24
    if (n.includes('百花缭乱')) return 25
    if (n.includes('武神')) return 26
    if (n.includes('毒王')) return 27
    if (n.includes('暴风眼')) return 28
    if (n.includes('枪神')) return 29
    if (n.includes('狂暴者')) return 30
    if (n.includes('机械战神')) return 31
    if (n.includes('大将军')) return 32
    if (n.includes('大魔导师')) return 33
    if (n.includes('月之女皇')) return 34
    if (n.includes('贝拉特里克斯')) return 35
    if (n.includes('魔术师') || n.includes('炼金')) return 36
    if (n.includes('天启者')) return 37
    return 30
  }
  if (rt.includes('grow') || n.includes('转职')) {
    if (n.includes('剑魂')) return 0
    if (n.includes('鬼泣')) return 1
    if (n.includes('狂战士')) return 2
    if (n.includes('阿修罗')) return 3
    if (n.includes('气功师')) return 4
    if (n.includes('散打')) return 5
    if (n.includes('街霸')) return 6
    if (n.includes('柔道')) return 7
    if (n.includes('漫游')) return 8
    if (n.includes('枪炮师')) return 9
    if (n.includes('机械师')) return 10
    if (n.includes('弹药')) return 11
    if (n.includes('元素')) return 12
    if (n.includes('召唤')) return 13
    if (n.includes('战斗法师')) return 14
    if (n.includes('魔道')) return 15
    if (n.includes('圣骑士')) return 16
    if (n.includes('蓝拳')) return 17
    if (n.includes('驱魔')) return 18
    return 9
  }
  return -1
}

export class PvfPanelsManager {
  public disconnectModalOpen = false
  public disconnectMessage = '网络连接中断'
  public activeHudMenu: -1 | 0 | 1 | 2 | 3 | 4 = -1

  // Authentic N-Key Town Map state
  public townMapOpen = false
  public townMapRegion: 'arad' | 'heaven' | 'warfare' = 'arad'
  public townMapFuncFilterIdx = 0
  public townMapQuestFilterIdx = 0
  public townMapFuncDropOpen = false
  public townMapQuestDropOpen = false
  public townMapSearchQuery = ''
  private townMapSheets = new Map<string, TownMapSheetDef>()
  // t112（t109 HINT-TIP-01/02）：worldId → PVF 副本名列表（worldmap/*.wdm [dungeon] → dungeon/*.dgn [name]，异步加载后缓存）
  private worldTooltipDungeonNames = new Map<number, string[]>()
  private worldTooltipLoading = new Set<number>()
  // t121（t109 HINT-TIP-02）：worldId → PVF 区域名（WorldMap.chn.str 表 15；由 wdm [name] 引用映射），异步加载后缓存
  private worldAreaNames = new Map<number, string | null>()
  private worldAreaNamesLoading = new Set<number>()
  private worldAreaNameWarned = new Set<number>()

  // Center Active System / NPC Panel
  public activePanel: ActiveCenterPanel = 'none'
  public panelNpc: NpcDef | null = null

  // Quest Window state
  public questTab: 0 | 1 = 0 // 0 执行中的任务, 1 任务列表(可接)
  public questFilterNpcId = 0 // >0 when opened via NPC "任务"
  public selectedQuestId = 0
  public selectedRewardIdx = 0
  public questScroll = 0

  // Safe / Storage state
  public safeScrollRow = 0
  public safeBagTab: 0 | 1 | 2 | 3 | 4 = 0

  // Mailbox state
  public mailTab: 0 | 1 = 0 // 0 收件箱, 1 发邮件
  public selectedMailKey = '' // 'att:ID' | 'let:ID'
  public mailScroll = 0
  public mailAttachBagSlot = -1

  // Shop state
  public shopId = 0
  public shopDef: PvfShopDef | null = null
  public shopScroll = 0
  public selectedShopItemId = 0
  public shopBagTab: 0 | 1 | 2 | 3 = 0

  // Upgrade / Disjoint / Compound state
  public selectedEquipBagSlot = -1
  public lastActionBanner = ''
  public compoundRecipes: PvfRecipeDef[] = []
  public selectedRecipeId = 0
  public compoundMode: 0 | 1 = 1 // 1 = NPC shop recipeId, 0 = bag recipe slot
  public compoundBagSlot = -1

  // Community sub-view title
  public communityTitle = '社区信息'

  private searchInput = document.getElementById('townmap-search-input') as HTMLInputElement | null
  private mailComposeWrap = document.getElementById('mail-compose-inputs') as HTMLElement | null
  private mailToInput = document.getElementById('mail-to-input') as HTMLInputElement | null
  private mailGoldInput = document.getElementById('mail-gold-input') as HTMLInputElement | null
  private mailBodyInput = document.getElementById('mail-body-input') as HTMLTextAreaElement | null

  constructor(
    private renderer: GL2SpriteRenderer,
    private text: WebGLTextAtlas,
    private res: ResourceManager,
    private catalog: PvfCatalog,
    private tooltipEngine: PvfTooltipEngine,
    private audio: GameAudio,
    private client: A12Client,
  ) {
    if (this.searchInput) {
      this.searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          this.townMapSearchQuery = this.searchInput?.value.trim() ?? ''
          this.searchInput?.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          this.searchInput?.blur()
        }
      })
      this.searchInput.addEventListener('input', () => {
        this.townMapSearchQuery = this.searchInput?.value.trim() ?? ''
      })
    }
  }

  async preloadNavSprites(): Promise<void> {
    await Promise.all(Object.values(GLOBAL_NAV_IMGS).map((p) => this.res.loadImg(p)))
  }

  syncDomInputsVisibility(): void {
    if (this.searchInput) {
      const showSearch = this.townMapOpen && !this.disconnectModalOpen
      this.searchInput.classList.toggle('hidden', !showSearch)
    }
    if (this.mailComposeWrap) {
      const showCompose =
        this.activePanel === 'mailbox' &&
        this.mailTab === 1 &&
        !this.townMapOpen &&
        !this.disconnectModalOpen
      this.mailComposeWrap.classList.toggle('hidden', !showCompose)
    }
  }

  closeAllOverlays(): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.townMapFuncDropOpen = false
    this.townMapQuestDropOpen = false
    this.activePanel = 'none'
    this.panelNpc = null
    this.syncDomInputsVisibility()
  }

  toggleTownMap(currentVillage: number): void {
    if (this.townMapOpen) {
      this.townMapOpen = false
      this.townMapFuncDropOpen = false
      this.townMapQuestDropOpen = false
    } else {
      this.townMapOpen = true
      this.activeHudMenu = -1
      this.townMapRegion = currentVillage === 6 ? 'heaven' : currentVillage === 7 ? 'warfare' : 'arad'
      this.ensureTownMapSheet(this.townMapRegion)
    }
    this.syncDomInputsVisibility()
  }

  ensureTownMapSheet(region: 'arad' | 'heaven' | 'warfare'): void {
    if (this.townMapSheets.has(region)) return
    void this.catalog.loadTownMapSheet(region).then((sh) => {
      this.townMapSheets.set(region, sh)
    })
  }

  /**
   * t112（t109 HINT-TIP-01/02）：按 worldId 异步加载「区域副本名列表」：
   * `worldmap/worldmap.lst` → `worldmap/*.wdm` 的 `[dungeon]` 列表 → 各 `dungeon/*.dgn` 的 `[name]`（PVF 原文，不新造文本）。
   * 缓存按 worldId；正在加载时不重复请求。缺数据时列表为空（tooltip 只显示等级行 + 地区名）。
   */
  ensureWorldTooltipDungeonNames(worldId: number): void {
    if (this.worldTooltipDungeonNames.has(worldId) || this.worldTooltipLoading.has(worldId)) return
    this.worldTooltipLoading.add(worldId)
    void (async () => {
      try {
        const wm = await this.catalog.loadWorldMap(worldId)
        if (!wm) return
        const names: string[] = []
        for (const did of wm.dungeonIds) {
          const def = await this.catalog.loadDungeonDef(did)
          const n = def?.name?.trim() ?? ''
          if (n && !names.includes(n)) names.push(n)
        }
        this.worldTooltipDungeonNames.set(worldId, names)
      } catch {
        this.worldTooltipDungeonNames.set(worldId, [])
      } finally {
        this.worldTooltipLoading.delete(worldId)
      }
    })()
  }

  /** 已加载的 worldId → 副本名列表（未加载返回 undefined）。供单测/报告读取。 */
  peekWorldTooltipDungeonNames(worldId: number): string[] | undefined {
    return this.worldTooltipDungeonNames.get(worldId)
  }

  /**
   * t121（t109 HINT-TIP-02）：按 worldId 异步读取 PVF 区域名：`WorldMap/WorldMap.chn.str`（string.lst 表 15）中
   * wdm `[name] <15::key>` 指向的键（worldId → key 表见 `hints/worldAreaNames.ts`；t110 `catalog.getPvfStrings` API）。
   * 未命中 → 缓存 null（调用方回退 fallback 表并 warnOnce）；异常不抛错。
   */
  ensureWorldAreaName(worldId: number): void {
    if (this.worldAreaNames.has(worldId) || this.worldAreaNamesLoading.has(worldId)) return
    const key = WORLD_AREA_NAME_KEYS[worldId]
    if (!key) {
      this.worldAreaNames.set(worldId, null)
      return
    }
    this.worldAreaNamesLoading.add(worldId)
    void (async () => {
      try {
        const tbl = await this.catalog.getPvfStrings(WORLD_AREA_NAME_TABLE, [key])
        const v = tbl.get(key)
        this.worldAreaNames.set(worldId, typeof v === 'string' && v.trim() ? v.trim() : null)
      } catch {
        this.worldAreaNames.set(worldId, null)
      } finally {
        this.worldAreaNamesLoading.delete(worldId)
      }
    })()
  }

  /** 已加载的 worldId → PVF 区域名（未加载或未命中返回 null）。供单测/报告读取。 */
  peekWorldAreaName(worldId: number): string | null {
    return this.worldAreaNames.get(worldId) ?? null
  }

  openQuestPanel(tab: 0 | 1, filterNpcId = 0): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.activePanel = 'quests'
    this.questTab = tab
    this.questFilterNpcId = filterNpcId
    this.selectedQuestId = 0
    this.selectedRewardIdx = 0
    this.questScroll = 0
    this.syncDomInputsVisibility()
  }

  openSafePanel(): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.activePanel = 'safe'
    this.safeScrollRow = 0
    this.syncDomInputsVisibility()
  }

  openMailboxPanel(): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.activePanel = 'mailbox'
    this.mailTab = 0
    this.mailScroll = 0
    this.syncDomInputsVisibility()
  }

  async openNpcShop(npc: NpcDef, shopId: number): Promise<void> {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.panelNpc = npc
    this.shopId = shopId
    this.shopScroll = 0
    this.selectedShopItemId = 0
    this.activePanel = 'shop'
    this.syncDomInputsVisibility()
    const def = await this.catalog.loadShop(shopId)
    this.shopDef = def
    if (def) {
      for (const id of def.itemIds) {
        void this.tooltipEngine.loadItem(id)
        void this.catalog.getItemIcon(id)
      }
      if (def.itemIds.length > 0) this.selectedShopItemId = def.itemIds[0]
    }
  }

  openUpgradePanel(npc: NpcDef): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.panelNpc = npc
    this.selectedEquipBagSlot = -1
    this.lastActionBanner = '请选择背包装备放入强化炉（消耗炉岩炭与金币）'
    this.activePanel = 'upgrade'
    this.syncDomInputsVisibility()
  }

  openDisjointPanel(npc: NpcDef): void {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.panelNpc = npc
    this.selectedEquipBagSlot = -1
    this.lastActionBanner = '请选择背包装备投入分解机，提取有色/无色小晶块'
    this.activePanel = 'disjoint'
    this.syncDomInputsVisibility()
  }

  async openCompoundPanel(npc: NpcDef, shopId: number, bagItems: Map<number, PanelBagCell>): Promise<void> {
    this.activeHudMenu = -1
    this.townMapOpen = false
    this.panelNpc = npc
    this.compoundRecipes = []
    this.selectedRecipeId = 0
    this.compoundBagSlot = -1
    this.lastActionBanner = '正在从 PVF 读取设计图配方…'
    this.activePanel = 'compound'
    this.syncDomInputsVisibility()

    const recipeIds: Array<{ id: number; mode: 0 | 1; bagSlot: number }> = []
    if (shopId > 0) {
      const sh = await this.catalog.loadShop(shopId)
      if (sh) {
        for (const id of sh.itemIds) recipeIds.push({ id, mode: 1, bagSlot: -1 })
      }
    }
    for (const c of bagItems.values()) {
      if (c.slot >= 9 && !recipeIds.some((x) => x.id === c.itemId)) {
        recipeIds.push({ id: c.itemId, mode: 0, bagSlot: c.slot })
      }
    }

    const loaded: PvfRecipeDef[] = []
    for (const entry of recipeIds) {
      const rec = await this.catalog.loadRecipe(entry.id)
      if (rec) {
        loaded.push(rec)
        for (const m of rec.materials) {
          void this.tooltipEngine.loadItem(m.itemId)
          void this.catalog.getItemIcon(m.itemId)
        }
        for (const p of rec.products) {
          void this.tooltipEngine.loadItem(p.itemId)
          void this.catalog.getItemIcon(p.itemId)
        }
      }
    }
    this.compoundRecipes = loaded
    if (loaded.length > 0) {
      this.selectedRecipeId = loaded[0].recipeId
      const match = recipeIds.find((x) => x.id === loaded[0].recipeId)
      this.compoundMode = match?.mode ?? 1
      this.compoundBagSlot = match?.bagSlot ?? -1
      this.lastActionBanner = `共加载 ${loaded.length} 个 PVF 生产配方`
    } else {
      this.lastActionBanner = '当前没有可用的设计图配方'
    }
  }

  getMailComposePayload(): { to: string; gold: number; body: string } {
    return {
      to: this.mailToInput?.value.trim() ?? '',
      gold: Math.max(0, parseInt(this.mailGoldInput?.value || '0', 10) || 0),
      body: this.mailBodyInput?.value.trim() || '您好，请查收邮件。',
    }
  }

  clearMailComposeInputs(): void {
    if (this.mailToInput) this.mailToInput.value = ''
    if (this.mailGoldInput) this.mailGoldInput.value = '0'
    if (this.mailBodyInput) this.mailBodyInput.value = ''
    this.mailAttachBagSlot = -1
  }

  /** Compute active / turn-in / acceptable PVF quests associated with a specific NPC ID. */
  getNpcQuestStatus(
    npcId: number,
    activeQuestSlots: Map<number, ActiveQuestSlot>,
    acceptableQuests: Set<number>,
    bagItems: Map<number, PanelBagCell>,
  ): {
    turnIn: PvfQuestDef[]
    inProgress: PvfQuestDef[]
    acceptable: PvfQuestDef[]
    hasAny: boolean
  } {
    const turnIn: PvfQuestDef[] = []
    const inProgress: PvfQuestDef[] = []
    const acceptable: PvfQuestDef[] = []

    for (const [qid, slot] of activeQuestSlots.entries()) {
      const q = this.catalog.peekQuest(qid)
      if (!q) {
        void this.catalog.loadQuest(qid)
        continue
      }
      const prog = evaluateQuestProgress(q, slot, bagItems)
      if (prog.ready && q.completeNpc === npcId) {
        turnIn.push(q)
      } else if (q.completeNpc === npcId || q.startNpc === npcId) {
        inProgress.push(q)
      }
    }

    for (const qid of acceptableQuests) {
      if (activeQuestSlots.has(qid)) continue
      const q = this.catalog.peekQuest(qid)
      if (!q) {
        void this.catalog.loadQuest(qid)
        continue
      }
      if (q.startNpc === npcId) {
        acceptable.push(q)
      }
    }

    return {
      turnIn,
      inProgress,
      acceptable,
      hasAny: turnIn.length > 0 || inProgress.length > 0 || acceptable.length > 0,
    }
  }

  isBlockingWorldClick(mx: number, my: number): boolean {
    if (this.disconnectModalOpen) return true
    if (this.townMapOpen && mx < 640) return true
    if (this.activeHudMenu !== -1) {
      const rect = this.getHudMenuRect(this.activeHudMenu)
      if (mx >= rect.x && mx <= rect.x + rect.w && my >= rect.y && my <= rect.y + rect.h) return true
    }
    if (this.activePanel !== 'none') {
      const pr = this.getActivePanelRect()
      if (mx >= pr.x && mx <= pr.x + pr.w && my >= pr.y && my <= pr.y + pr.h) return true
    }
    return false
  }

  getActivePanelRect(): { x: number; y: number; w: number; h: number } {
    switch (this.activePanel) {
      case 'charinfo': return { x: 180, y: 8, w: 280, h: 382 }
      case 'quests': return { x: 76, y: 18, w: 488, h: 362 }
      case 'safe': return { x: 38, y: 18, w: 564, h: 362 }
      case 'mailbox': return { x: 179, y: 24, w: 282, h: 334 }
      case 'shop': return { x: 24, y: 8, w: 568, h: 380 }
      case 'upgrade': return { x: 66, y: 22, w: 508, h: 348 }
      case 'disjoint': return { x: 36, y: 36, w: 568, h: 320 }
      case 'compound': return { x: 76, y: 22, w: 488, h: 354 }
      case 'settings': return { x: 196, y: 24, w: 248, h: 346 }
      case 'keybinds': return { x: 58, y: 4, w: 524, h: 386 }
      default: return { x: 150, y: 48, w: 340, h: 296 }
    }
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

  /** Draw vertical slice [srcTop .. srcTop + srcH] of a sprite frame (e.g. lower stat grid of profile.img#15). */
  private drawFrameSubY(
    imgPath: string,
    idx: number,
    srcTop: number,
    srcH: number,
    dx: number,
    dy: number,
    dstW?: number,
    dstH?: number,
  ): boolean {
    const f = this.getFrame(imgPath, idx)
    if (!f || srcTop >= f.h) return false
    const ch = Math.min(srcH, f.h - srcTop)
    this.renderer.drawSprite(f.gpu, f.sx, f.sy + srcTop, f.w, ch, dx, dy, dstW ?? f.w, dstH ?? ch)
    return true
  }

  /** Crop left icon (cropW x cropH) from a GlobalNavigation sprite so Korean text on the right is cleanly excluded. */
  private drawCroppedLeftIcon(imgPath: string, idx: number, dx: number, dy: number, cropW = 23): void {
    const f = this.getFrame(imgPath, idx)
    if (!f) return
    const w = Math.min(cropW, f.w)
    this.renderer.drawSprite(f.gpu, f.sx, f.sy, w, f.h, dx + f.keyX, dy + f.keyY, w, f.h)
  }

  private drawA12FrameWithEmblem(
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    emblemImg?: string,
    emblemFrame?: number,
  ): void {
    const r = this.renderer
    r.drawRect(x, y, w, h, 0.04, 0.07, 0.12, 0.96)
    r.drawOutline(x, y, w, h, 0.44, 0.56, 0.70, 1, 1)
    r.drawOutline(x + 1, y + 1, w - 2, h - 2, 0.08, 0.14, 0.24, 1, 1)
    r.drawRect(x + 3, y + 3, w - 6, 20, 0.08, 0.18, 0.32, 0.98)
    r.drawOutline(x + 3, y + 3, w - 6, 20, 0.34, 0.50, 0.68, 0.92, 1)
    this.text.drawText(title, x + Math.round(w * 0.5), y + 7, {
      align: 'center',
      r: 0.96,
      g: 0.92,
      b: 0.80,
      bold: true,
    })
    if (emblemImg !== undefined && emblemFrame !== undefined) {
      const ef = this.getFrame(emblemImg, emblemFrame)
      if (ef) {
        r.drawRect(x - 4, y - 4, Math.min(36, ef.w + 4), Math.min(36, ef.h + 4), 0.06, 0.12, 0.20, 0.95)
        r.drawOutline(x - 4, y - 4, Math.min(36, ef.w + 4), Math.min(36, ef.h + 4), 0.46, 0.60, 0.76, 0.95, 1)
        this.drawFrame(emblemImg, emblemFrame, x - 2, y - 2)
      }
    }
  }

  private drawSpriteBtn(
    ctx: PanelRenderContext,
    id: string,
    imgPath: string,
    frames: [number, number, number],
    x: number,
    y: number,
    disabled = false,
    fallbackLabel = '',
  ): void {
    const f0 = this.getFrame(imgPath, frames[0])
    if (!f0) {
      this.drawWinBtn(ctx, id, x, y, 58, 22, fallbackLabel || id, disabled, 'gold')
      return
    }
    const hov = !disabled && ctx.mouseX >= x && ctx.mouseX <= x + f0.w && ctx.mouseY >= y && ctx.mouseY <= y + f0.h
    const idx = disabled ? frames[0] : hov ? (ctx.mouseDown ? frames[2] : frames[1]) : frames[0]
    this.drawFrame(imgPath, idx, x, y, false, f0.w, f0.h, disabled ? 0.42 : 1)
    if (!disabled) ctx.buttons.push({ id, x, y, w: f0.w, h: f0.h })
  }

  private drawWinBtn(
    ctx: PanelRenderContext,
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    disabled = false,
    accent: 'blue' | 'gold' | 'red' = 'blue',
  ): void {
    const r = this.renderer
    const hov = !disabled && ctx.mouseX >= x && ctx.mouseX <= x + w && ctx.mouseY >= y && ctx.mouseY <= y + h
    const down = hov && ctx.mouseDown
    // Use authentic WindowCommon.img #12..15 sprite button when size matches 56..72 x 20..24 blue button
    if (accent === 'blue' && w >= 48 && w <= 74 && h >= 19 && h <= 24) {
      const fIdx = disabled ? 15 : hov ? (down ? 14 : 13) : 12
      if (this.drawFrame(GLOBAL_NAV_IMGS.winCommon, fIdx, x, y, false, w, h, disabled ? 0.55 : 1)) {
        this.text.drawText(label, x + Math.round(w * 0.5), y + Math.floor((h - 11) * 0.5) + (down ? 1 : 0), {
          align: 'center',
          size: 11,
          r: disabled ? 0.55 : 0.96,
          g: disabled ? 0.56 : 0.94,
          b: disabled ? 0.60 : 0.86,
        })
        if (!disabled) ctx.buttons.push({ id, x, y, w, h })
        return
      }
    }
    const bg = disabled
      ? [0.10, 0.12, 0.15]
      : accent === 'gold'
        ? hov ? [0.42, 0.32, 0.12] : [0.30, 0.22, 0.08]
        : accent === 'red'
          ? hov ? [0.44, 0.14, 0.14] : [0.30, 0.10, 0.10]
          : hov ? [0.16, 0.34, 0.58] : [0.10, 0.22, 0.38]
    const bd = disabled
      ? [0.28, 0.32, 0.38]
      : accent === 'gold'
        ? [0.88, 0.72, 0.34]
        : accent === 'red'
          ? [0.82, 0.38, 0.38]
          : [0.46, 0.68, 0.94]
    r.drawRect(x, y + (down ? 1 : 0), w, h, bg[0], bg[1], bg[2], 0.96)
    r.drawOutline(x, y + (down ? 1 : 0), w, h, bd[0], bd[1], bd[2], 0.96, 1)
    this.text.drawText(label, x + Math.round(w * 0.5), y + Math.floor((h - 12) * 0.5) + (down ? 1 : 0), {
      align: 'center',
      size: 11,
      r: disabled ? 0.50 : 0.96,
      g: disabled ? 0.52 : 0.92,
      b: disabled ? 0.55 : 0.80,
    })
    if (!disabled) ctx.buttons.push({ id, x, y, w, h })
  }

  private drawCloseX(ctx: PanelRenderContext, id: string, x: number, y: number): void {
    const f0 = this.getFrame(GLOBAL_NAV_IMGS.winCommon, 42)
    const w = f0?.w ?? 11
    const h = f0?.h ?? 11
    const hov = ctx.mouseX >= x - 2 && ctx.mouseX <= x + w + 2 && ctx.mouseY >= y - 2 && ctx.mouseY <= y + h + 2
    const idx = hov ? (ctx.mouseDown ? 44 : 43) : 42
    this.drawFrame(GLOBAL_NAV_IMGS.winCommon, idx, x, y)
    ctx.buttons.push({ id, x: x - 2, y: y - 2, w: w + 4, h: h + 4 })
  }

  private drawSubTab(
    ctx: PanelRenderContext,
    id: string,
    x: number,
    y: number,
    w: number,
    label: string,
    active: boolean,
  ): void {
    const hov = ctx.mouseX >= x && ctx.mouseX < x + w && ctx.mouseY >= y && ctx.mouseY < y + 20
    const fIdx = active ? 112 : hov ? 111 : 110
    this.drawFrame(GLOBAL_NAV_IMGS.winCommon, fIdx, x, y - (active ? 1 : 0), false, w, 20)
    this.text.drawText(label, x + Math.round(w * 0.5), y + 4, {
      align: 'center',
      size: label.length >= 4 ? 10 : 11,
      r: active ? 0.98 : 0.76,
      g: active ? 0.95 : 0.76,
      b: active ? 0.84 : 0.76,
      bold: active,
    })
    ctx.buttons.push({ id, x, y, w, h: 20 })
  }

  private drawItemCell(
    ctx: PanelRenderContext,
    x: number,
    y: number,
    itemId: number,
    count: number,
    upgrade: number,
    durability: number,
    seal: number,
    icon: IconRef | null | undefined,
    btnId: string,
    selected = false,
    drawSlotBg = true,
  ): void {
    const r = this.renderer
    if (drawSlotBg) {
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, x, y, false, 30, 30)
    }
    if (itemId > 0) {
      void this.tooltipEngine.loadItem(itemId)
      if (!icon) void this.catalog.getItemIcon(itemId)
      const det = this.tooltipEngine.peekItem(itemId)
      const effIcon = icon ?? det?.icon ?? null
      drawPvfItemIcon(r, this.res, effIcon, det, x + 1, y + 1, {
        w: 28,
        h: 28,
        seal,
        isEquipped: false,
      })
      if (det?.kind === 'stackable' && count > 1) {
        this.text.drawText(String(count), x + 28, y + 2, { align: 'right', size: 10, r: 1, g: 1, b: 1 })
      } else if (upgrade > 0) {
        this.text.drawText(`+${upgrade}`, x + 2, y + 1, { size: 9, r: 1, g: 0.84, b: 0.30 })
      }
      if (selected) {
        r.drawOutline(x - 1, y - 1, 32, 32, 1.0, 0.86, 0.25, 1, 2)
      }
      if (ctx.mouseX >= x && ctx.mouseX < x + 30 && ctx.mouseY >= y && ctx.mouseY < y + 30) {
        r.drawOutline(x, y, 30, 30, 0.45, 0.90, 1.0, 1, 1)
        ctx.onHoverTooltip({
          kind: 'item',
          x: x + 15,
          y: y + 15,
          inst: {
            itemId,
            countOrSeed: det && det.kind !== 'stackable' ? (count > 0 ? count : 999) : Math.max(1, count),
            upgrade,
            durability: durability || det?.maxDurability || 0,
            seal,
            isAvatarTab: det?.kind === 'avatar',
            isEquipped: false,
          },
        })
      }
    }
    if (btnId) ctx.buttons.push({ id: btnId, x, y, w: 30, h: 30 })
  }

  // ============================================================================
  // 1. Authentic A12 Disconnect Modal (`公告 -> 网络连接中断 -> [确认]`)
  //    Matches `media_1798295877406_e78247c6.jpg`
  // ============================================================================
  renderDisconnectModal(ctx: PanelRenderContext): void {
    if (!this.disconnectModalOpen) return
    const r = this.renderer
    r.drawRect(0, 0, 640, 480, 0, 0, 0, 0.36)
    const wx = 228
    const wy = 186
    const ww = 184
    const wh = 108
    this.drawA12FrameWithEmblem(wx, wy, ww, wh, '公告')
    this.drawCloseX(ctx, 'modal_disconnect_ok', wx + ww - 16, wy + 8)
    this.text.drawText(this.disconnectMessage, wx + 22, wy + 44, {
      r: 0.96,
      g: 0.96,
      b: 0.96,
    })
    const bx = wx + Math.round((ww - 52) * 0.5)
    const by = wy + 74
    this.drawWinBtn(ctx, 'modal_disconnect_ok', bx, by, 52, 22, '确认')
  }

  // ============================================================================
  // 2. Authentic 5 Bottom HUD Global Popup Menus
  // ============================================================================
  private getHudMenuItems(
    menuIdx: 0 | 1 | 2 | 3 | 4,
    inDungeon: boolean,
  ): Array<{
    id: string
    label: string
    img: string
    baseFrame: number
    useFullChineseSprite: boolean
    disabled?: boolean
  }> {
    switch (menuIdx) {
      case 0:
        return [
          { id: 'gmenu:inv', label: '物品栏', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 0, useFullChineseSprite: true },
          { id: 'gmenu:skill', label: '技能栏', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 4, useFullChineseSprite: true },
          { id: 'gmenu:exskill', label: '特性技能', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 32, useFullChineseSprite: true },
          { id: 'gmenu:charinfo', label: '个人信息', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 8, useFullChineseSprite: true },
          { id: 'gmenu:favor', label: '好感度', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 12, useFullChineseSprite: true },
          { id: 'gmenu:quest_all', label: '任务列表', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 16, useFullChineseSprite: true },
          { id: 'gmenu:quest_active', label: '执行中的任务', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 20, useFullChineseSprite: true },
          { id: 'gmenu:prof', label: '副职业', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 24, useFullChineseSprite: true },
          { id: 'gmenu:map', label: '地图', img: GLOBAL_NAV_IMGS.myInfo, baseFrame: 28, useFullChineseSprite: true, disabled: inDungeon },
        ]
      case 1:
        return [
          { id: 'gmenu:comm:推荐伙伴', label: '推荐伙伴', img: GLOBAL_NAV_IMGS.community, baseFrame: 4, useFullChineseSprite: false },
          { id: 'gmenu:comm:队伍信息', label: '队伍信息', img: GLOBAL_NAV_IMGS.community, baseFrame: 8, useFullChineseSprite: false },
          { id: 'gmenu:comm:好友', label: '好友', img: GLOBAL_NAV_IMGS.community, baseFrame: 12, useFullChineseSprite: false },
          { id: 'gmenu:comm:公会', label: '公会', img: GLOBAL_NAV_IMGS.community, baseFrame: 16, useFullChineseSprite: false },
          { id: 'gmenu:comm:师徒', label: '师徒', img: GLOBAL_NAV_IMGS.community, baseFrame: 20, useFullChineseSprite: false },
          { id: 'gmenu:comm:黑名单', label: '黑名单', img: GLOBAL_NAV_IMGS.community, baseFrame: 24, useFullChineseSprite: false },
          { id: 'gmenu:mailbox', label: '邮件箱', img: GLOBAL_NAV_IMGS.community, baseFrame: 28, useFullChineseSprite: false, disabled: inDungeon },
        ]
      case 2:
        return [
          { id: 'gmenu:pvp', label: '决斗场', img: GLOBAL_NAV_IMGS.contents, baseFrame: 0, useFullChineseSprite: true },
          { id: 'gmenu:auction', label: '拍卖行', img: GLOBAL_NAV_IMGS.contents, baseFrame: 8, useFullChineseSprite: true },
          // t22 协议 UI（t20 接线）：补齐交易 / 个人商店（摆摊）/ 物品锁面板的全局入口（其余 6 个面板复用已有菜单项）。
          { id: 'gmenu:proto:trade', label: '交易', img: GLOBAL_NAV_IMGS.contents, baseFrame: 0, useFullChineseSprite: false },
          { id: 'gmenu:proto:store', label: '摆摊', img: GLOBAL_NAV_IMGS.contents, baseFrame: 8, useFullChineseSprite: false },
          { id: 'gmenu:proto:itemlock', label: '物品锁', img: GLOBAL_NAV_IMGS.contents, baseFrame: 12, useFullChineseSprite: false },
          { id: 'gmenu:goldmarket', label: '金币寄售', img: GLOBAL_NAV_IMGS.contents, baseFrame: 12, useFullChineseSprite: false },
        ]
      case 3:
        return [
          { id: 'gmenu:record', label: '录制视频', img: GLOBAL_NAV_IMGS.service, baseFrame: 12, useFullChineseSprite: true },
          { id: 'gmenu:cashshop', label: '商城', img: GLOBAL_NAV_IMGS.service, baseFrame: 0, useFullChineseSprite: true },
        ]
      case 4:
        return [
          { id: 'gmenu:settings', label: '游戏设置', img: GLOBAL_NAV_IMGS.system, baseFrame: 0, useFullChineseSprite: true },
          { id: 'gmenu:keybinds', label: '键盘设置', img: GLOBAL_NAV_IMGS.system, baseFrame: 4, useFullChineseSprite: true },
          { id: 'gmenu:charselect', label: '选择角色', img: GLOBAL_NAV_IMGS.system, baseFrame: 8, useFullChineseSprite: true },
          { id: 'gmenu:chselect', label: '选择频道', img: GLOBAL_NAV_IMGS.system, baseFrame: 12, useFullChineseSprite: true },
          { id: 'gmenu:returntown', label: '返回城镇', img: GLOBAL_NAV_IMGS.system, baseFrame: 16, useFullChineseSprite: false, disabled: !inDungeon },
          { id: 'gmenu:exit', label: '结束游戏', img: GLOBAL_NAV_IMGS.system, baseFrame: 20, useFullChineseSprite: true },
        ]
    }
  }

  getHudMenuRect(menuIdx: 0 | 1 | 2 | 3 | 4, inDungeon = false): { x: number; y: number; w: number; h: number } {
    const items = this.getHudMenuItems(menuIdx, inDungeon)
    const w = 124
    const h = 16 + items.length * 26
    const btnCenterX = 277 + menuIdx * 18 + 7
    const x = Math.max(8, Math.min(632 - w, Math.round(btnCenterX - w * 0.5)))
    const y = 436 - h
    return { x, y, w, h }
  }

  renderHudPopupMenu(ctx: PanelRenderContext): void {
    if (this.activeHudMenu === -1) return
    const items = this.getHudMenuItems(this.activeHudMenu, ctx.inDungeon)
    const rect = this.getHudMenuRect(this.activeHudMenu, ctx.inDungeon)
    const r = this.renderer

    r.drawRect(rect.x, rect.y, rect.w, rect.h, 0.05, 0.10, 0.19, 0.94)
    r.drawOutline(rect.x, rect.y, rect.w, rect.h, 0.52, 0.56, 0.62, 1, 2)
    r.drawOutline(rect.x + 2, rect.y + 2, rect.w - 4, rect.h - 4, 0.08, 0.12, 0.20, 1, 1)

    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      const ix = rect.x + 8
      const iy = rect.y + 8 + i * 26
      const hov =
        !it.disabled &&
        ctx.mouseX >= ix &&
        ctx.mouseX <= ix + 108 &&
        ctx.mouseY >= iy &&
        ctx.mouseY < iy + 26

      if (hov) {
        r.drawRect(ix, iy, 108, 25, 0.16, 0.34, 0.60, 0.85)
        r.drawOutline(ix, iy, 108, 25, 0.44, 0.72, 0.98, 0.9, 1)
      }

      if (it.useFullChineseSprite && !it.disabled) {
        const fIdx = hov ? (ctx.mouseDown ? it.baseFrame + 2 : it.baseFrame + 1) : it.baseFrame
        this.drawFrame(it.img, fIdx, ix, iy, true)
      } else {
        this.drawCroppedLeftIcon(it.img, it.baseFrame, ix, iy, 23)
        this.text.drawText(it.label, ix + 27, iy + 6, {
          size: 12,
          bold: true,
          r: it.disabled ? 0.52 : hov ? 1.0 : 0.95,
          g: it.disabled ? 0.54 : hov ? 0.94 : 0.78,
          b: it.disabled ? 0.58 : hov ? 0.66 : 0.42,
        })
      }

      if (!it.disabled) {
        ctx.buttons.push({ id: it.id, x: ix, y: iy, w: 108, h: 25 })
      }
    }
  }

  // ============================================================================
  // 3. Authentic `N` Key Town Map (`interface/minimap_minimap_town.img` + `.mm`)
  // ============================================================================
  renderTownMap(ctx: PanelRenderContext): void {
    if (!this.townMapOpen) return
    const r = this.renderer
    this.ensureTownMapSheet(this.townMapRegion)
    const sheet = this.townMapSheets.get(this.townMapRegion)

    const bgFrame = this.townMapRegion === 'heaven' ? 20 : this.townMapRegion === 'warfare' ? 24 : 11
    if (!this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, bgFrame, 0, 0)) {
      r.drawRect(0, 0, 640, 480, 0.16, 0.12, 0.08, 0.98)
    }

    const MAP_Y = 38
    if (sheet) {
      this.drawFrame(sheet.mapImg, sheet.mapFrame, 0, MAP_Y, true)
    } else {
      this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 0, 0, MAP_Y, true)
    }

    this.drawWinBtn(ctx, 'tmap:search_btn', 202, 7, 48, 20, '查询')

    const curFuncLabel = NPC_FUNC_FILTERS[this.townMapFuncFilterIdx].label
    r.drawRect(276, 8, 112, 18, 0.04, 0.06, 0.10, 0.92)
    r.drawOutline(276, 8, 112, 18, 0.36, 0.48, 0.64, 0.9, 1)
    this.text.drawText(curFuncLabel, 281, 11, { size: 11, r: 0.92, g: 0.90, b: 0.84 })
    this.text.drawText('▼', 375, 11, { size: 10, r: 0.62, g: 0.82, b: 1.0 })
    ctx.buttons.push({ id: 'tmap:toggle_func_drop', x: 276, y: 8, w: 112, h: 18 })

    const curQuestLabel = QUEST_FILTERS[this.townMapQuestFilterIdx].label
    r.drawRect(416, 8, 112, 18, 0.04, 0.06, 0.10, 0.92)
    r.drawOutline(416, 8, 112, 18, 0.36, 0.48, 0.64, 0.9, 1)
    this.text.drawText(curQuestLabel, 421, 11, { size: 11, r: 0.92, g: 0.90, b: 0.84 })
    this.text.drawText('▼', 515, 11, { size: 10, r: 0.62, g: 0.82, b: 1.0 })
    ctx.buttons.push({ id: 'tmap:toggle_quest_drop', x: 416, y: 8, w: 112, h: 18 })

    this.drawCloseX(ctx, 'tmap:close', 546, 10)

    this.drawWinBtn(ctx, 'tmap:region:arad', 10, 450, 68, 20, '阿拉德', false, this.townMapRegion === 'arad' ? 'gold' : 'blue')
    this.drawWinBtn(ctx, 'tmap:region:heaven', 82, 450, 68, 20, '天界·根特', false, this.townMapRegion === 'heaven' ? 'gold' : 'blue')

    if (sheet) {
      for (const area of sheet.areas) {
        const [px1, py1, px2, py2] = area.projRect
        const aw = Math.max(10, px2 - px1)
        const ah = Math.max(8, py2 - py1)
        const sy1 = MAP_Y + py1
        const isCurrentArea = area.village === ctx.currentVillage && area.area === ctx.currentArea

        if (
          !this.townMapFuncDropOpen &&
          !this.townMapQuestDropOpen &&
          ctx.mouseX >= px1 &&
          ctx.mouseX <= px2 &&
          ctx.mouseY >= sy1 &&
          ctx.mouseY <= sy1 + ah
        ) {
          r.drawRect(px1, sy1, aw, ah, 0.32, 0.72, 1.0, 0.16, BlendMode.Additive)
        }
        ctx.buttons.push({ id: `tmap:go:${area.village}:${area.area}`, x: px1, y: sy1, w: aw, h: ah })

        if (isCurrentArea) {
          const [rx1, ry1, rx2, ry2] = area.realRect
          const tx = Math.max(0, Math.min(1, (ctx.selfX - rx1) / Math.max(1, rx2 - rx1)))
          const ty = Math.max(0, Math.min(1, (ctx.selfY - ry1) / Math.max(1, ry2 - ry1)))
          const plX = Math.round(px1 + tx * aw)
          const plY = Math.round(sy1 + ty * ah)
          this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 7, plX - 22, plY - 22, false, undefined, undefined, 0.85, BlendMode.Additive)
          r.drawRect(plX - 3, plY - 3, 6, 6, 0.25, 1.0, 0.65, 1)
          r.drawOutline(plX - 4, plY - 4, 8, 8, 0.02, 0.15, 0.10, 1, 1)
        }
      }

      for (const wm of sheet.worlds) {
        const sx = wm.x
        const sy = MAP_Y + wm.y
        const pulse = 0.45 + 0.25 * Math.sin(ctx.elapsedMs * 0.005 + wm.worldId)
        this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 2, sx - 23, sy - 23, false, undefined, undefined, pulse, BlendMode.Additive)
        this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 1, sx - 23, sy - 23, true)
        const hov =
          !this.townMapFuncDropOpen &&
          !this.townMapQuestDropOpen &&
          Math.abs(ctx.mouseX - sx) <= 13 &&
          Math.abs(ctx.mouseY - sy) <= 13
    if (hov) {
      // t121（t109 HINT-TIP-02）：区域名 PVF 化——首副本名（PC state-29 tooltip 实测 world 1 →「洛兰」）
      //   → wdm [name]（WorldMap.chn.str 表 15 解析值，如 world 1 →「格兰之森」）→ fallback 表（warnOnce）→ 占位。
      this.ensureWorldAreaName(wm.worldId)
      this.ensureWorldTooltipDungeonNames(wm.worldId)
      const dungeonNames = this.peekWorldTooltipDungeonNames(wm.worldId) ?? []
      const area = resolveWorldTooltipAreaLine(wm.worldId, dungeonNames, this.peekWorldAreaName(wm.worldId))
      const wName = area.name
      if (
        (area.source === 'fallback' || area.source === 'placeholder') &&
        this.worldAreaNames.has(wm.worldId) &&
        this.worldTooltipDungeonNames.has(wm.worldId) &&
        !this.worldAreaNameWarned.has(wm.worldId)
      ) {
        this.worldAreaNameWarned.add(wm.worldId)
        console.warn(`[t121] Town Map 区域名未命中 PVF（world ${wm.worldId}）：回退 ${area.source} → ${area.name}`)
      }
      // t112（t109 HINT-TIP-01/02）：旧单行 pill → PC t97 state-29 样式的多行（黑底白字）：
      //   等级行 `Lv{min}~Lv{max}` + 地区名 + 副本名列表（PVF worldmap [dungeon] → dungeon [name]；缺数据时仅前两行）。
      ctx.onHoverTooltip({
        kind: 'world',
        x: sx,
        y: sy - 14,
        lines: buildWorldTooltipLines(wm.minLv, wm.maxLv, wName, dungeonNames),
      })
    }
      }

      const placedCoords: Array<{ x: number; y: number }> = []
      const qLower = this.townMapSearchQuery.toLowerCase()
      const funcKey = NPC_FUNC_FILTERS[this.townMapFuncFilterIdx].key
      const questKey = QUEST_FILTERS[this.townMapQuestFilterIdx].key

      for (const area of sheet.areas) {
        const [rx1, ry1, rx2, ry2] = area.realRect
        const [px1, py1, px2, py2] = area.projRect
        for (const np of area.npcs) {
          const tx = Math.max(0, Math.min(1, (np.wx - rx1) / Math.max(1, rx2 - rx1)))
          const ty = Math.max(0, Math.min(1, (np.wy - ry1) / Math.max(1, ry2 - ry1)))
          let sx = Math.round(px1 + tx * (px2 - px1))
          const sy = Math.round(MAP_Y + py1 + ty * (py2 - py1))

          for (const prev of placedCoords) {
            if (Math.abs(prev.x - sx) < 15 && Math.abs(prev.y - sy) < 15) {
              sx = prev.x + 16
            }
          }
          placedCoords.push({ x: sx, y: sy })

          const ix = sx - 7
          const iy = sy - 7
          const npcDef = this.catalog['npcDefs'].get(np.npcId)
          const qStatus = this.getNpcQuestStatus(np.npcId, ctx.activeQuestSlots, ctx.acceptableQuests, ctx.bagItems)

          const matchesSearch =
            qLower.length > 0 &&
            !!npcDef &&
            (npcDef.fieldName.toLowerCase().includes(qLower) || npcDef.name.toLowerCase().includes(qLower))
          const matchesFunc = funcKey !== 'all' && !!npcDef && this.npcMatchesFuncFilter(npcDef, funcKey)
          const matchesQuest =
            (questKey === 'avail' && qStatus.acceptable.length > 0) ||
            (questKey === 'active' && (qStatus.turnIn.length > 0 || qStatus.inProgress.length > 0))

          if (matchesSearch || matchesFunc || matchesQuest) {
            this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 2, sx - 23, sy - 23, false, undefined, undefined, 0.9, BlendMode.Additive)
          }

          if (!this.drawFrame(GLOBAL_NAV_IMGS.minimapNpc, np.npcId, ix, iy, false, 15, 15)) {
            r.drawRect(ix, iy, 15, 15, 0.18, 0.28, 0.44, 1)
          }
          r.drawOutline(ix - 1, iy - 1, 17, 17, 0.05, 0.05, 0.08, 0.95, 1)

          if (qStatus.turnIn.length > 0) {
            this.drawFrame(GLOBAL_NAV_IMGS.minimapTown, 6, sx - 12, iy - 19, false, 24, 24, 0.85, BlendMode.Additive)
            this.text.drawText('?', sx, iy - 14, { align: 'center', size: 11, bold: true, r: 1, g: 0.92, b: 0.25 })
          } else if (qStatus.acceptable.length > 0) {
            this.text.drawText('!', sx, iy - 13, { align: 'center', size: 11, bold: true, r: 0.45, g: 0.95, b: 1.0 })
          } else if (qStatus.inProgress.length > 0) {
            this.text.drawText('?', sx, iy - 13, { align: 'center', size: 10, bold: true, r: 0.82, g: 0.84, b: 0.88 })
          }

          const hov =
            !this.townMapFuncDropOpen &&
            !this.townMapQuestDropOpen &&
            ctx.mouseX >= ix - 1 &&
            ctx.mouseX <= ix + 16 &&
            ctx.mouseY >= iy - 1 &&
            ctx.mouseY <= iy + 16
          if (hov) {
            r.drawOutline(ix - 1, iy - 1, 17, 17, 1, 0.90, 0.35, 1, 1)
            const townName = this.catalog.towns.get(area.village)?.name ?? ''
            const npcLabel = npcDef ? `${npcDef.fieldName} (${townName})` : `NPC #${np.npcId}`
            const qSuffix =
              qStatus.turnIn.length > 0
                ? ' · [可交付任务]'
                : qStatus.acceptable.length > 0
                  ? ' · [可接任务]'
                  : ''
            ctx.onHoverTooltip({ kind: 'pill', x: sx, y: iy - 4, text: `${npcLabel}${qSuffix} · 点击前往` })
          }
          ctx.buttons.push({ id: `tmap:go:${area.village}:${area.area}`, x: ix - 1, y: iy - 1, w: 17, h: 17 })
        }
      }
    }

    if (this.townMapFuncDropOpen) {
      const dx = 276
      const dy = 27
      const dw = 126
      const dh = NPC_FUNC_FILTERS.length * 20 + 4
      r.drawRect(dx, dy, dw, dh, 0.04, 0.08, 0.15, 0.97)
      r.drawOutline(dx, dy, dw, dh, 0.46, 0.62, 0.84, 1, 1)
      for (let i = 0; i < NPC_FUNC_FILTERS.length; i++) {
        const ry = dy + 2 + i * 20
        const hov = ctx.mouseX >= dx && ctx.mouseX <= dx + dw && ctx.mouseY >= ry && ctx.mouseY < ry + 20
        if (hov || i === this.townMapFuncFilterIdx) {
          r.drawRect(dx + 2, ry, dw - 4, 19, 0.16, 0.34, 0.58, 0.9)
        }
        this.text.drawText(NPC_FUNC_FILTERS[i].label, dx + 6, ry + 4, { size: 11, r: 0.95, g: 0.92, b: 0.82 })
        ctx.buttons.push({ id: `tmap:set_func:${i}`, x: dx, y: ry, w: dw, h: 20 })
      }
    }
    if (this.townMapQuestDropOpen) {
      const dx = 416
      const dy = 27
      const dw = 128
      const dh = QUEST_FILTERS.length * 20 + 4
      r.drawRect(dx, dy, dw, dh, 0.04, 0.08, 0.15, 0.97)
      r.drawOutline(dx, dy, dw, dh, 0.46, 0.62, 0.84, 1, 1)
      for (let i = 0; i < QUEST_FILTERS.length; i++) {
        const ry = dy + 2 + i * 20
        const hov = ctx.mouseX >= dx && ctx.mouseX <= dx + dw && ctx.mouseY >= ry && ctx.mouseY < ry + 20
        if (hov || i === this.townMapQuestFilterIdx) {
          r.drawRect(dx + 2, ry, dw - 4, 19, 0.16, 0.34, 0.58, 0.9)
        }
        this.text.drawText(QUEST_FILTERS[i].label, dx + 6, ry + 4, { size: 11, r: 0.95, g: 0.92, b: 0.82 })
        ctx.buttons.push({ id: `tmap:set_quest:${i}`, x: dx, y: ry, w: dw, h: 20 })
      }
    }
  }

  private npcMatchesFuncFilter(def: NpcDef, key: string): boolean {
    if (key === 'storage') return def.directObjectRole === 'storage' || def.directObjectRole === 'postbox'
    if (key === 'skill') return def.skillJobTags.length > 0
    for (const r of def.roles) {
      if (key === 'shop' && (r.role === 'item shop' || r.role === 'itemshop' || r.role === 'sera shop')) return true
      if (key === 'upgrade' && (r.role === 'upgrade item' || r.role === 'amplify item')) return true
      if (key === 'craft' && (r.role === 'disjoint item' || r.role === 'product item')) return true
      if (key === 'move' && r.role === 'move town') return true
    }
    return false
  }

  // ============================================================================
  // 4. Active Center Panel Dispatcher
  // ============================================================================
  renderActivePanel(ctx: PanelRenderContext): void {
    switch (this.activePanel) {
      case 'charinfo': this.renderCharInfoPanel(ctx); break
      case 'quests': this.renderQuestPanel(ctx); break
      case 'safe': this.renderSafePanel(ctx); break
      case 'mailbox': this.renderMailboxPanel(ctx); break
      case 'shop': this.renderShopPanel(ctx); break
      case 'upgrade': this.renderUpgradePanel(ctx); break
      case 'disjoint': this.renderDisjointPanel(ctx); break
      case 'compound': this.renderCompoundPanel(ctx); break
      case 'settings': this.renderSettingsPanel(ctx); break
      case 'keybinds': this.renderKeybindsPanel(ctx); break
      case 'community': this.renderCommunityPanel(ctx); break
    }
  }

  // ============================================================================
  // 4A. Authentic Character Info (`个人信息(M)` — `interface/newwindowui/profile.img`)
  // ============================================================================
  private renderCharInfoPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // 280 x 374
    const r = this.renderer
    this.drawA12FrameWithEmblem(x, y, w, h, '个人信息 (M)', GLOBAL_NAV_IMGS.titleAcc, 2)
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    // Native profile.img #0 (266x324: top cathedral arch preview stage + lower dark stat box)
    const px = x + 7
    const py = y + 28
    this.drawFrame(GLOBAL_NAV_IMGS.profile, 0, px, py)
    // Glowing pink-gold pedestal (#12, 109x45) + standing animated character with equipped weapon!
    this.drawFrame(GLOBAL_NAV_IMGS.profile, 12, px + 78, py + 76, false, undefined, undefined, 0.92)
    if (ctx.selfRig) {
      r.setScissor(px + 2, py + 2, 262, 118)
      this.catalog.drawPaperdoll(r, ctx.selfRig, 'rest', px + 133, py + 110, ctx.elapsedMs, false)
      r.setScissor(0, 0, 640, 480)
    }

    // Character Identity Header inside upper stage banner
    const subClass = this.catalog.getSubclassDisplayName(ctx.selfJob, ctx.selfGrowType, ctx.selfAwakening)
    const titleStr = ctx.selfRig?.titleName || ''
    this.text.drawText(`Lv.${ctx.selfLevel} ${ctx.selfName}`, px + 10, py + 8, {
      size: 11,
      bold: true,
      r: 1.0,
      g: 0.92,
      b: 0.65,
    })
    this.text.drawText(subClass, px + 256, py + 8, {
      align: 'right',
      size: 11,
      bold: true,
      r: 0.65,
      g: 0.88,
      b: 1.0,
    })
    if (titleStr) {
      this.text.drawText(titleStr, px + 10, py + 24, { size: 10, r: 1.0, g: 0.78, b: 0.25 })
    }
    this.text.drawText(`胜点 ${ctx.winPoint}`, px + 256, py + 24, {
      align: 'right',
      size: 10,
      r: 0.90,
      g: 0.86,
      b: 0.76,
    })

    // Compute real PVF worn equipment stats
    let eqPhysAtk = 0
    let eqMagAtk = 0
    let eqPhysDef = 0
    let eqMagDef = 0
    for (const wn of ctx.wornSlots.values()) {
      const det = this.tooltipEngine.peekItem(wn.itemId)
      if (det) {
        const upgBonus = wn.upgrade > 0 ? Math.round(wn.upgrade * (det.minLevel + 8) * 1.4) : 0
        eqPhysAtk += det.rawEquipPhysAtk + (det.wearSlot === 9 ? upgBonus : 0)
        eqMagAtk += det.rawEquipMagAtk + (det.wearSlot === 9 ? upgBonus : 0)
        eqPhysDef += det.rawEquipPhysDef + (det.wearSlot >= 11 && det.wearSlot <= 15 ? upgBonus : 0)
        eqMagDef += det.rawEquipMagDef
      }
    }
    const st = ctx.stats
    const str = st?.str ?? 60 + ctx.selfLevel * 4
    const intV = st?.int ?? 60 + ctx.selfLevel * 4
    const vit = st?.vit ?? 55 + ctx.selfLevel * 4
    const spr = st?.spr ?? 55 + ctx.selfLevel * 4
    const physAtk = Math.round(eqPhysAtk * (1 + str / 250) + str * 1.2)
    const magAtk = Math.round(eqMagAtk * (1 + intV / 250) + intV * 1.2)
    const physDef = Math.round(eqPhysDef + vit * 5)
    const magDef = Math.round(eqMagDef + spr * 5)

    // Draw native profile.img #15 lower 2-column attribute table (srcY 86..284 = 198px tall, starting at HP/MP hearts!)
    const sx = px + 18
    const sy = py + 124
    if (!this.drawFrameSubY(GLOBAL_NAV_IMGS.profile, 15, 86, 196, sx, sy, 230, 196)) {
      r.drawRect(sx, sy, 230, 196, 0.03, 0.05, 0.09, 0.96)
    }

    // Overlay crisp numbers aligned to the rows of profile.img #15 (HP/MP, 力量/体力, 智力/精神, 物攻/魔攻, 物防/魔防, 命中/回避, 火冰/光暗)
    const statPairs: Array<[string, string]> = [
      [`${ctx.hpCur}/${ctx.hpMax}`, `${ctx.mpCur}/${ctx.mpMax}`],
      [`${str}`, `${vit}`],
      [`${intV}`, `${spr}`],
      [`${physAtk}`, `${magAtk}`],
      [`${physDef}`, `${magDef}`],
      [
        `攻速 ${st ? (st.attackSpeed >= 0 ? '+' : '') + st.attackSpeed.toFixed(1) : '+0.0'}%`,
        `移速 ${st ? '+' + (st.moveSpeed / 10).toFixed(1) : '+0.0'}%`,
      ],
      [
        `施放 ${st ? (st.castSpeed >= 0 ? '+' : '') + st.castSpeed.toFixed(1) : '+0.0'}%`,
        `硬直 ${st?.hitRecovery ?? 100}`,
      ],
      [
        `火${st?.fireRes ?? 0} / 冰${st?.waterRes ?? 0}`,
        `光${st?.lightRes ?? 0} / 暗${st?.darkRes ?? 0}`,
      ],
    ]
    for (let i = 0; i < statPairs.length; i++) {
      const ry = sy + 6 + i * 22
      this.text.drawText(statPairs[i][0], sx + 109, ry, {
        align: 'right',
        size: 10,
        r: 0.95,
        g: 0.94,
        b: 0.88,
      })
      this.text.drawText(statPairs[i][1], sx + 224, ry, {
        align: 'right',
        size: 10,
        r: 0.95,
        g: 0.94,
        b: 0.88,
      })
    }

    // Bottom EXP progress bar (`profile.img #4` 272x3 or crisp green bar)
    this.text.drawText(`经验 ${ctx.exp.toLocaleString()}   |   剩余 SP ${ctx.sp}   |   体力 ${ctx.stamina}%`, x + w * 0.5, y + h - 18, {
      align: 'center',
      size: 10,
      r: 0.76,
      g: 0.90,
      b: 0.98,
    })
  }

  // ============================================================================
  // 5. Authentic PVF Quest Window (`interface/quest/reformquestwindow.img` + `questreward.img` + `npc_dialog_ui.img`)
  // ============================================================================
  private renderQuestPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // 488 x 362
    const r = this.renderer
    const npcFilterDef = this.questFilterNpcId > 0 ? this.catalog['npcDefs'].get(this.questFilterNpcId) : null
    // t121（t109 HINT-QUEST-02）：PC t97 state-05 实测窗口标题「进行中的任务 (Q)」（Q 为快捷键提示）；按 NPC 过滤时保留旧标题。
    const title = questPanelWindowTitle(npcFilterDef ? npcFilterDef.fieldName : null)
    this.drawA12FrameWithEmblem(x, y, w, h, title)
    // Native protruding 39x39 quest scroll emblem (`reformquestwindow.img #0`)
    this.drawFrame(GLOBAL_NAV_IMGS.reformQuest, 0, x - 6, y - 6)
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    // Top WindowCommon tabs (#86..88, 70x20): 执行中 | 所有任务
    const tabs = [`执行中(${ctx.activeQuestSlots.size})`, `任务列表(${ctx.acceptableQuests.size})`]
    for (let t = 0; t < 2; t++) {
      const tx = x + 36 + t * 92
      const ty = y + 29
      const active = this.questTab === t
      const hov = ctx.mouseX >= tx && ctx.mouseX < tx + 88 && ctx.mouseY >= ty && ctx.mouseY < ty + 20
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, active ? 88 : hov ? 87 : 86, tx, ty - (active ? 1 : 0), false, 88, 20)
      this.text.drawText(tabs[t], tx + 44, ty + 4, {
        align: 'center',
        size: 11,
        bold: active,
        r: active ? 1 : 0.78,
        g: active ? 0.94 : 0.78,
        b: active ? 0.78 : 0.78,
      })
      ctx.buttons.push({ id: `quest:tab:${t}`, x: tx, y: ty, w: 88, h: 20 })
    }
    if (this.questFilterNpcId > 0) {
      this.drawWinBtn(ctx, 'quest:clear_npc_filter', x + 228, y + 29, 72, 20, '全部任务')
    }

    const sourceIds =
      this.questTab === 0
        ? Array.from(ctx.activeQuestSlots.keys())
        : Array.from(ctx.acceptableQuests).filter((id) => !ctx.activeQuestSlots.has(id))

    const quests: PvfQuestDef[] = []
    for (const qid of sourceIds) {
      const q = this.catalog.peekQuest(qid)
      if (!q) {
        void this.catalog.loadQuest(qid)
        continue
      }
      if (this.questFilterNpcId > 0) {
        if (this.questTab === 0 && q.completeNpc !== this.questFilterNpcId && q.startNpc !== this.questFilterNpcId) continue
        if (this.questTab === 1 && q.startNpc !== this.questFilterNpcId) continue
      }
      quests.push(q)
    }

    quests.sort((a, b) => {
      if (this.questTab === 0) {
        const ra = evaluateQuestProgress(a, ctx.activeQuestSlots.get(a.id), ctx.bagItems).ready ? 0 : 1
        const rb = evaluateQuestProgress(b, ctx.activeQuestSlots.get(b.id), ctx.bagItems).ready ? 0 : 1
        if (ra !== rb) return ra - rb
      }
      const ea = a.grade.includes('epic') || a.rewardType.includes('grow') ? 0 : 1
      const eb = b.grade.includes('epic') || b.rewardType.includes('grow') ? 0 : 1
      return ea - eb || a.minLevel - b.minLevel || a.id - b.id
    })

    if (quests.length > 0 && !quests.some((q) => q.id === this.selectedQuestId)) {
      this.selectedQuestId = quests[0].id
      this.selectedRewardIdx = 0
    }

    // Left Quest List Pane: `reformquestwindow.img #3` (216x16 cyan header) + `#6` (230x216 native list body)
    const lx = x + 10
    const ly = y + 54
    this.drawFrame(GLOBAL_NAV_IMGS.reformQuest, 3, lx + 7, ly, false, 216, 16)
    // t121：分区标题带计数——「进行中的任务 (N)」/「可接受的任务 (N)」（PC 实测窗口标题为 进行中的任务 (Q)；空态/可接受分区文案为最小自定，待证）
    this.text.drawText(questPanelHeaderText(this.questTab, quests.length), lx + 14, ly + 3, {
      size: 10,
      bold: true,
      r: 0.88,
      g: 0.96,
      b: 1.0,
    })
    this.drawFrame(GLOBAL_NAV_IMGS.reformQuest, 6, lx, ly + 18, false, 230, 278)

    const visibleRows = 11
    const maxScroll = Math.max(0, quests.length - visibleRows)
    if (this.questScroll > maxScroll) this.questScroll = maxScroll

    if (quests.length === 0) {
      this.text.drawText(questPanelEmptyText(this.questTab), lx + 115, ly + 132, {
        align: 'center',
        r: 0.65,
        g: 0.72,
        b: 0.82,
      })
    } else {
      for (let i = 0; i < visibleRows; i++) {
        const q = quests[this.questScroll + i]
        if (!q) break
        const ry = ly + 24 + i * 24
        const sel = q.id === this.selectedQuestId
        const hov = ctx.mouseX >= lx + 4 && ctx.mouseX <= lx + 210 && ctx.mouseY >= ry && ctx.mouseY < ry + 23
        if (sel || hov) {
          r.drawRect(lx + 4, ry, 206, 22, sel ? 0.18 : 0.10, sel ? 0.34 : 0.20, sel ? 0.56 : 0.36, 0.88)
        }
        const prog = this.questTab === 0 ? evaluateQuestProgress(q, ctx.activeQuestSlots.get(q.id), ctx.bagItems) : null
        // t121（t109 HINT-QUEST-02）：PC t97 state-05 条目 = 徽章（主线/已完成/重复，无方括号）+ NPC 头像 + 任务名 + 右端复选框。
        //   可交付 → 徽章「已完成」（替代旧 [完成] 文本）；徽章/头像/复选框为最小近似样式（PC 徽章有金框底图，未逐像素复刻）。
        const badge = questBadgeFor(q, !!prog?.ready)
        const tagW = Math.ceil(this.text.measureWidth(badge.tag, 10, true)) + 10
        r.drawRect(lx + 6, ry + 3, tagW, 16, 0.18, 0.14, 0.06, 0.92)
        r.drawOutline(lx + 6, ry + 3, tagW, 16, 0.62, 0.50, 0.24, 0.95, 1)
        this.text.drawText(badge.tag, lx + 6 + tagW / 2, ry + 6, {
          align: 'center',
          size: 10,
          bold: true,
          r: badge.r,
          g: badge.g,
          b: badge.b,
        })
        let nameX = lx + 6 + tagW + 4
        const npcId = q.completeNpc > 0 ? q.completeNpc : q.startNpc
        const npcDef = this.catalog['npcDefs'].get(npcId)
        if (npcDef?.bigFace) {
          if (this.drawFrame(npcDef.bigFace.img, npcDef.bigFace.frame, nameX, ry + 2, false, 18, 18)) nameX += 21
        }
        // 任务名按剩余宽度截断（右端复选框占 14px）
        const maxNameW = lx + 188 - nameX
        let nm = q.name
        if (this.text.measureWidth(nm, 11, false) > maxNameW) {
          while (nm.length > 1 && this.text.measureWidth(nm + '…', 11, false) > maxNameW) nm = nm.slice(0, -1)
          nm += '…'
        }
        this.text.drawText(nm, nameX, ry + 5, { size: 11, r: badge.r, g: badge.g, b: badge.b })
        // 右端复选框（PC 实测空方框；勾选行为 PC 未实测 → 仅显示，不新增任务逻辑）
        r.drawRect(lx + 190, ry + 5, 13, 13, 0.02, 0.04, 0.08, 0.9)
        r.drawOutline(lx + 190, ry + 5, 13, 13, 0.55, 0.52, 0.36, 0.95, 1)
        ctx.buttons.push({ id: `quest:pick:${q.id}`, x: lx + 4, y: ry, w: 206, h: 22 })
      }
      this.drawSpriteBtn(ctx, 'quest:up', GLOBAL_NAV_IMGS.winCommon, [16, 17, 18], lx + 213, ly + 22, this.questScroll <= 0, '▲')
      this.drawSpriteBtn(ctx, 'quest:dn', GLOBAL_NAV_IMGS.winCommon, [22, 23, 24], lx + 213, ly + 278, this.questScroll >= maxScroll, '▼')
    }

    // t121（t109 HINT-QUEST-02）：PC t97 state-05 底部「已接取任务」区（最小近似：区名 + 已接取计数）；
    //   该区 PC 截图中被 NPC 对话框部分遮挡，完整内容/交互未实测（待证），此处只显示区名不新造列表逻辑。
    this.text.drawText(questAcceptedSectionText(ctx.activeQuestSlots.size), lx + 14, ly + 297, {
      size: 10,
      bold: true,
      r: 0.88,
      g: 0.96,
      b: 1.0,
    })

    // Right Quest Detail Pane: `reformquestwindow.img #4` (226x16 cyan header) + `#8` (230x216 3-section detail body)
    const rx = lx + 238
    this.drawFrame(GLOBAL_NAV_IMGS.reformQuest, 4, rx + 2, ly, false, 226, 16)
    this.drawFrame(GLOBAL_NAV_IMGS.reformQuest, 8, rx, ly + 18, false, 230, 250)

    const selQ = quests.find((q) => q.id === this.selectedQuestId)
    if (!selQ) return

    const badge = formatQuestGradeBadge(selQ)
    this.text.drawText(`${badge.tag} ${selQ.name} (Lv.${selQ.minLevel})`, rx + 8, ly + 3, {
      size: 10,
      bold: true,
      r: badge.r,
      g: badge.g,
      b: badge.b,
    })

    const startNpcName = this.catalog['npcDefs'].get(selQ.startNpc)?.fieldName ?? `NPC#${selQ.startNpc}`
    const endNpcName = this.catalog['npcDefs'].get(selQ.completeNpc)?.fieldName ?? `NPC#${selQ.completeNpc}`
    if (selQ.startNpc > 0 && !this.catalog['npcDefs'].has(selQ.startNpc)) void this.catalog.getNpc(selQ.startNpc)
    if (selQ.completeNpc > 0 && !this.catalog['npcDefs'].has(selQ.completeNpc)) void this.catalog.getNpc(selQ.completeNpc)

    // Section 1 of `#8`: Story / NPC text (`ly + 24 .. ly + 104`)
    this.text.drawText(`委托: ${startNpcName}  →  交付: ${endNpcName}`, rx + 8, ly + 23, {
      size: 10,
      r: 0.68,
      g: 0.86,
      b: 1.0,
    })
    const activeSlot = ctx.activeQuestSlots.get(selQ.id)
    const prog = activeSlot ? evaluateQuestProgress(selQ, activeSlot, ctx.bagItems) : null
    const story =
      this.questTab === 1
        ? selQ.dependMsg || selQ.conditionMsg
        : prog?.ready
          ? selQ.solveMsg || selQ.conditionMsg
          : selQ.conditionMsg || selQ.dependMsg
    const lines = this.text.wrapLines(story || '请按提示完成任务目标。', 214, 11, false)
    for (let i = 0; i < Math.min(4, lines.length); i++) {
      this.text.drawText(lines[i], rx + 8, ly + 39 + i * 15, { size: 11, r: 0.90, g: 0.88, b: 0.82 })
    }

    // Section 2 of `#8`: Objective Progress (`ly + 108 .. ly + 166`)
    let cy = ly + 110
    if (prog) {
      if (prog.reqItems.length > 0) {
        for (const ri of prog.reqItems.slice(0, 3)) {
          const det = this.tooltipEngine.peekItem(ri.itemId)
          const nm = det?.name ?? `物品#${ri.itemId}`
          const ok = ri.have >= ri.need
          this.text.drawText(`• ${nm}: ${ri.have}/${ri.need}`, rx + 8, cy, {
            size: 11,
            r: ok ? 0.42 : 0.98,
            g: ok ? 0.96 : 0.72,
            b: ok ? 0.58 : 0.42,
          })
          cy += 15
        }
      } else if (prog.triggerLeft > 0) {
        this.text.drawText(`• 剩余目标计数：${prog.triggerLeft}`, rx + 8, cy, { size: 11, r: 0.98, g: 0.80, b: 0.42 })
      } else {
        this.text.drawText('• 条件已达成，可点击[完成]领取奖励！', rx + 8, cy, {
          size: 11,
          bold: true,
          r: 0.40,
          g: 0.98,
          b: 0.58,
        })
      }
    } else {
      const condShort = (selQ.conditionMsg || '接受任务后推进目标').split('\n')[0]
      this.text.drawText(`• ${condShort.slice(0, 18)}`, rx + 8, cy, { size: 11, r: 0.78, g: 0.88, b: 0.96 })
    }

    // Section 3 of `#8`: Authentic `questreward.img` Class/Awakening Ribbon OR PVF Item Rewards (`ly + 174 .. ly + 264`)
    const ribbonFrame = matchQuestRewardRibbon(selQ)
    let rwy = ly + 176
    if (ribbonFrame >= 0) {
      this.drawFrame(GLOBAL_NAV_IMGS.questReward, ribbonFrame, rx + 9, rwy)
      rwy += 40
    }

    let ix = rx + 8
    for (const rwItem of selQ.rewards.slice(0, 5)) {
      if (rwItem.itemId === 0) {
        this.text.drawText(`+${rwItem.count.toLocaleString()}金`, ix, rwy + 8, { size: 10, r: 1, g: 0.88, b: 0.35 })
        ix += 66
        continue
      }
      if (rwItem.itemId === 1) {
        this.text.drawText(`+${rwItem.count.toLocaleString()}经验`, ix, rwy + 8, { size: 10, r: 0.58, g: 0.96, b: 0.58 })
        ix += 78
        continue
      }
      this.drawItemCell(ctx, ix, rwy, rwItem.itemId, rwItem.count, 0, 0, 0, null, '')
      ix += 33
    }

    if (selQ.selectRewards.length > 0 && ribbonFrame < 0) {
      for (let si = 0; si < Math.min(6, selQ.selectRewards.length); si++) {
        const sr = selQ.selectRewards[si]
        this.drawItemCell(
          ctx,
          rx + 8 + si * 35,
          rwy + 34,
          sr.itemId,
          sr.count,
          0,
          0,
          0,
          null,
          `quest:sel_rw:${si}`,
          this.selectedRewardIdx === si,
        )
      }
    }

    // Native Chinese Sprite Buttons from `interface/npc_dialog_ui.img`:
    // `#5..7` ("接受" 53x24), `#8..10` ("放弃" 53x24), `#12..14` ("完成" 53x24)
    const aby = ly + 272
    if (this.questTab === 1) {
      this.drawSpriteBtn(
        ctx,
        `quest:accept:${selQ.id}`,
        GLOBAL_NAV_IMGS.npcDialog,
        [5, 6, 7],
        rx + 174,
        aby,
        ctx.activeQuestSlots.size >= 10,
        '接受',
      )
    } else {
      if (prog && !prog.ready && selQ.questType.includes('meet')) {
        this.drawWinBtn(ctx, `quest:trigger:${selQ.id}`, rx + 4, aby, 66, 22, '完成对话')
      }
      this.drawSpriteBtn(ctx, `quest:abandon:${selQ.id}`, GLOBAL_NAV_IMGS.npcDialog, [8, 9, 10], rx + 114, aby, false, '放弃')
      this.drawSpriteBtn(
        ctx,
        `quest:finish:${selQ.id}`,
        GLOBAL_NAV_IMGS.npcDialog,
        [12, 13, 14],
        rx + 174,
        aby,
        !prog?.ready,
        '完成',
      )
    }
  }

  // ============================================================================
  // 6. Authentic Personal Safe (`金库` — `storagewindowtitle.img` + `storagewindow.img`)
  // ============================================================================
  private renderSafePanel(ctx: PanelRenderContext): void {
    const { x, y, h } = this.getActivePanelRect() // 564 x 362 at (38, 18)
    const r = this.renderer

    // Left Window: Native 284px Diamond Safe (`storagewindowtitle.img #3` 284x39 header + `storagewindow.img #0` footer)
    const sx = x
    const sw = 284
    r.drawRect(sx, y + 36, sw, h - 36, 0.04, 0.07, 0.12, 0.96)
    r.drawOutline(sx, y + 36, sw, h - 36, 0.44, 0.56, 0.70, 1, 1)
    if (!this.drawFrame(GLOBAL_NAV_IMGS.storageTitle, 3, sx, y)) {
      this.drawA12FrameWithEmblem(sx, y, sw, h, '坚固的金刚石金库')
    } else {
      this.text.drawText('坚固的金刚石金库', sx + 146, y + 14, {
        align: 'center',
        bold: true,
        r: 0.98,
        g: 0.92,
        b: 0.76,
      })
    }

    const gx = sx + 22
    const gy = y + 54
    r.drawRect(gx - 2, gy - 2, 244, 154, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(gx - 2, gy - 2, 244, 154, 0.25, 0.35, 0.48, 0.9, 1)

    for (let idx = 0; idx < 40; idx++) {
      const slot = this.safeScrollRow * 8 + idx
      const cx = gx + (idx % 8) * 30
      const cy = gy + Math.floor(idx / 8) * 30
      const locked = slot >= ctx.cargoCapacity
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, cx, cy)
      if (locked) {
        r.drawRect(cx + 1, cy + 1, 28, 28, 0.02, 0.02, 0.04, 0.74)
        continue
      }
      const cell = ctx.cargoItems.get(slot)
      if (cell) {
        this.drawItemCell(
          ctx,
          cx,
          cy,
          cell.itemId,
          cell.count,
          cell.upgrade,
          cell.durability,
          cell.seal,
          cell.icon,
          `safe:withdraw:${slot}`,
          false,
          false,
        )
      }
    }

    const maxSafeRow = Math.max(0, Math.ceil(ctx.cargoCapacity / 8) - 5)
    if (maxSafeRow > 0) {
      this.drawSpriteBtn(ctx, 'safe:up', GLOBAL_NAV_IMGS.winCommon, [16, 17, 18], sx + 266, gy, this.safeScrollRow <= 0, '▲')
      this.drawSpriteBtn(ctx, 'safe:dn', GLOBAL_NAV_IMGS.winCommon, [22, 23, 24], sx + 266, gy + 134, this.safeScrollRow >= maxSafeRow, '▼')
    }

    // Native `storagewindow.img #0` (252x54) capacity footer + `#1` (123x10) capacity bar + `整理` button
    const fy = y + 220
    this.drawFrame(GLOBAL_NAV_IMGS.storageWin, 0, sx + 16, fy)
    this.drawFrame(GLOBAL_NAV_IMGS.storageWin, 3, sx + 82, fy + 8)
    const capRatio = Math.max(0, Math.min(1, ctx.cargoItems.size / Math.max(1, ctx.cargoCapacity)))
    if (capRatio > 0) {
      r.setScissor(sx + 82, fy + 8, Math.round(123 * capRatio), 10)
      this.drawFrame(GLOBAL_NAV_IMGS.storageWin, 1, sx + 82, fy + 8)
      r.setScissor(0, 0, 640, 480)
    }
    this.text.drawText(`金库空间: ${ctx.cargoItems.size} / ${ctx.cargoCapacity} 格 (点击直接取出)`, sx + 26, fy + 30, {
      size: 11,
      r: 0.90,
      g: 0.88,
      b: 0.78,
    })
    this.drawWinBtn(ctx, 'safe:sort', sx + 206, y + h - 34, 58, 21, '整理')

    // Right Companion Window: Player Bag Deposit Window (268px wide, matching native inventory sub-tabs)
    const bx = sx + sw + 12
    const bw = 268
    this.drawA12FrameWithEmblem(bx, y, bw, h, '物品栏 (点击存入金库)', GLOBAL_NAV_IMGS.titleAcc, 0)
    this.drawCloseX(ctx, 'panel:close', bx + bw - 18, y + 8)

    const tabNames = ['装备', '消耗品', '材料', '副职材料', '任务']
    for (let t = 0; t < 5; t++) {
      this.drawSubTab(ctx, `safe:bagtab:${t}`, bx + 14 + t * 48, y + 36, 48, tabNames[t], this.safeBagTab === t)
    }

    const bgx = bx + 14
    const bgy = y + 58
    r.drawRect(bgx - 2, bgy - 2, 244, 124, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(bgx - 2, bgy - 2, 244, 124, 0.25, 0.35, 0.48, 0.9, 1)
    const baseBagSlot = 9 + this.safeBagTab * 32
    for (let idx = 0; idx < 32; idx++) {
      const slot = baseBagSlot + idx
      const cx = bgx + (idx % 8) * 30
      const cy = bgy + Math.floor(idx / 8) * 30
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, cx, cy)
      const cell = ctx.bagItems.get(slot)
      if (cell) {
        this.drawItemCell(
          ctx,
          cx,
          cy,
          cell.itemId,
          cell.count,
          cell.upgrade,
          cell.durability,
          cell.seal,
          cell.icon,
          `safe:deposit:${slot}`,
          false,
          false,
        )
      }
    }

    // Native bottom currency box (`inventory.img #13`)
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 13, bx + 11, y + h - 58)
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 3, bx + 13, y + h - 34)
    this.text.drawText(`${ctx.cera} 点券`, bx + 125, y + h - 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 7, bx + 134, y + h - 34)
    this.text.drawText(`${ctx.gold.toLocaleString()} 金币`, bx + 249, y + h - 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
  }

  // ============================================================================
  // 7. Authentic Mailbox (`邮件箱` — `interface/mailwindow2.img #0..#26`)
  // ============================================================================
  private renderMailboxPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // 282 x 334 at (179, 24)
    const r = this.renderer

    // Native `mailwindow2.img #0` (282x334 full parchment window with built-in "邮件箱" title!)
    if (!this.drawFrame(GLOBAL_NAV_IMGS.mailWin2, 0, x, y)) {
      this.drawA12FrameWithEmblem(x, y, w, h, '邮件箱')
    }
    this.drawCloseX(ctx, 'panel:close', x + w - 20, y + 10)

    // Native Chinese Sprite Tabs: `#1..3` ("已收邮件" 78x22) & `#5..7` ("发送邮件" 78x22)
    this.drawSpriteBtn(
      ctx,
      'mail:tab:0',
      GLOBAL_NAV_IMGS.mailWin2,
      this.mailTab === 0 ? [3, 3, 3] : [1, 2, 3],
      x + 20,
      y + 38,
      false,
      '已收邮件',
    )
    this.drawSpriteBtn(
      ctx,
      'mail:tab:1',
      GLOBAL_NAV_IMGS.mailWin2,
      this.mailTab === 1 ? [7, 7, 7] : [5, 6, 7],
      x + 100,
      y + 38,
      false,
      '发送邮件',
    )
    this.drawWinBtn(ctx, 'mail:refresh', x + 204, y + 39, 58, 20, '刷新')

    // Parchment body sheet (`mailwindow2.img #23` 245x239 at x+18, y+64)
    const px = x + 18
    const py = y + 64
    this.drawFrame(GLOBAL_NAV_IMGS.mailWin2, 23, px, py)

    if (this.mailTab === 1) {
      // Compose Mail view (#mail-compose-inputs sits at 202, 96, 236 inside parchment!)
      this.text.drawText('附加背包物品 (点击选中)：', px + 8, py + 132, {
        size: 11,
        bold: true,
        r: 1.0,
        g: 0.94,
        b: 0.78,
      })
      const gy = py + 148
      const bagCandidates = Array.from(ctx.bagItems.values()).filter((c) => c.slot >= 9).slice(0, 7)
      for (let i = 0; i < 7; i++) {
        const cx = px + 8 + i * 33
        this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, cx, gy)
        const c = bagCandidates[i]
        if (c) {
          this.drawItemCell(
            ctx,
            cx,
            gy,
            c.itemId,
            c.count,
            c.upgrade,
            c.durability,
            c.seal,
            c.icon,
            `mail:pick_att:${c.slot}`,
            this.mailAttachBagSlot === c.slot,
            false,
          )
        }
      }
      this.drawWinBtn(ctx, 'mail:send_submit', px + 158, py + 208, 80, 22, '发送邮件', false, 'gold')
      return
    }

    type UnifiedMail =
      | { key: string; kind: 'att'; att: MailAttachmentRow }
      | { key: string; kind: 'let'; letRow: MailLetterRow }

    const unified: UnifiedMail[] = [
      ...ctx.mailAttachments.map((a) => ({ key: `att:${a.mailId}`, kind: 'att' as const, att: a })),
      ...ctx.mailLetters.map((l) => ({ key: `let:${l.mailId}`, kind: 'let' as const, letRow: l })),
    ]
    if (unified.length > 0 && !unified.some((m) => m.key === this.selectedMailKey)) {
      this.selectedMailKey = unified[0].key
    }

    if (unified.length === 0) {
      this.text.drawText('当前没有收到任何邮件', px + 122, py + 108, {
        align: 'center',
        bold: true,
        r: 0.98,
        g: 0.94,
        b: 0.84,
      })
      return
    }

    // 3 visible native `mailwindow2.img #17` (227x42 parchment row cards with built-in "附件" slot box!)
    const maxSc = Math.max(0, unified.length - 3)
    if (this.mailScroll > maxSc) this.mailScroll = maxSc
    for (let i = 0; i < 3; i++) {
      const m = unified[this.mailScroll + i]
      if (!m) break
      const rx = px + 5
      const ry = py + 6 + i * 45
      const sel = m.key === this.selectedMailKey
      this.drawFrame(GLOBAL_NAV_IMGS.mailWin2, 17, rx, ry)
      if (sel) {
        r.drawOutline(rx - 1, ry - 1, 229, 44, 0.95, 0.52, 0.16, 1, 2)
      }
      if (m.kind === 'att') {
        const det = m.att.itemId > 0 ? this.tooltipEngine.peekItem(m.att.itemId) : null
        this.text.drawText(`发件人: ${m.att.sender}`, rx + 8, ry + 6, {
          size: 11,
          bold: true,
          r: 1.0,
          g: 0.94,
          b: 0.75,
        })
        const sub =
          m.att.itemId > 0
            ? `${det?.name ?? '#' + m.att.itemId} x${Math.max(1, m.att.count)}`
            : `金币 +${m.att.gold.toLocaleString()}`
        this.text.drawText(sub.slice(0, 16), rx + 8, ry + 23, { size: 10, r: 0.95, g: 0.92, b: 0.84 })
        if (m.att.itemId > 0) {
          this.drawItemCell(ctx, rx + 193, ry + 6, m.att.itemId, Math.max(1, m.att.count), 0, 0, 0, null, '', false, false)
        }
      } else {
        const tag = m.letRow.state === 1 ? '[未读] ' : ''
        this.text.drawText(`${tag}${m.letRow.sender}`, rx + 8, ry + 6, {
          size: 11,
          bold: true,
          r: 1.0,
          g: 0.94,
          b: 0.75,
        })
        this.text.drawText(m.letRow.body.slice(0, 16), rx + 8, ry + 23, { size: 10, r: 0.96, g: 0.95, b: 0.90 })
      }
      ctx.buttons.push({ id: `mail:pick:${m.key}`, x: rx, y: ry, w: 227, h: 42 })
    }
    this.drawSpriteBtn(ctx, 'mail:up', GLOBAL_NAV_IMGS.winCommon, [16, 17, 18], px + 233, py + 6, this.mailScroll <= 0, '▲')
    this.drawSpriteBtn(ctx, 'mail:dn', GLOBAL_NAV_IMGS.winCommon, [22, 23, 24], px + 233, py + 120, this.mailScroll >= maxSc, '▼')

    // Reading Mail Header (`mailwindow2.img #26` 246x20 "阅读邮件") + Bottom Action Area
    const dy = py + 144
    this.drawFrame(GLOBAL_NAV_IMGS.mailWin2, 26, px, dy)
    const cur = unified.find((m) => m.key === this.selectedMailKey)
    if (!cur) return

    if (cur.kind === 'att') {
      const a = cur.att
      const det = a.itemId > 0 ? this.tooltipEngine.peekItem(a.itemId) : null
      this.text.drawText(`附寄金币: ${a.gold.toLocaleString()} 金币`, px + 8, dy + 26, {
        size: 11,
        bold: true,
        r: 1.0,
        g: 0.92,
        b: 0.56,
      })
      if (a.itemId > 0) {
        this.text.drawText(`附件: ${det?.name ?? '#' + a.itemId}`, px + 8, dy + 44, {
          size: 11,
          r: 0.96,
          g: 0.95,
          b: 0.88,
        })
      }
      this.drawWinBtn(ctx, `mail:claim:${a.mailId}`, px + 156, dy + 66, 82, 22, '接收附件', false, 'gold')
    } else {
      const l = cur.letRow
      const lines = this.text.wrapLines(l.body || '（无正文）', 152, 11, false)
      for (let i = 0; i < Math.min(3, lines.length); i++) {
        this.text.drawText(lines[i], px + 8, dy + 24 + i * 15, { size: 11, r: 0.98, g: 0.96, b: 0.90 })
      }
      this.drawWinBtn(ctx, `mail:del:${l.mailId}`, px + 164, dy + 66, 74, 22, '删除邮件', false, 'red')
    }
  }

  // ============================================================================
  // 8. Authentic NPC Shop (`interface/stackableshopwindow.img #0` 291x380 + Bag Sell Window)
  // ============================================================================
  private renderShopPanel(ctx: PanelRenderContext): void {
    const { x, y, h } = this.getActivePanelRect() // (24, 8, 568, 380)
    const r = this.renderer
    const npcName = this.panelNpc?.fieldName ?? '商店'

    // Left: Native `stackableshopwindow.img #0` (291x380 red-gold filigree merchant frame!)
    const sx = x
    const sy = y
    if (!this.drawFrame(GLOBAL_NAV_IMGS.stackShop, 0, sx, sy)) {
      this.drawA12FrameWithEmblem(sx, sy, 291, 380, `${npcName} · 商店`)
    }
    this.text.drawText(`${npcName} · 商店`, sx + 145, sy + 7, {
      align: 'center',
      size: 11,
      bold: true,
      r: 1.0,
      g: 0.92,
      b: 0.72,
    })

    // Top Featured Selected Item Box inside `stackableshopwindow.img #0` (x+24, y+32, 242x68)
    const selId = this.selectedShopItemId
    if (selId > 0) {
      const selDet = this.tooltipEngine.peekItem(selId)
      const rc = selDet ? rarityColor(selDet.rarity, selDet.kind === 'avatar') : [1, 1, 1]
      this.drawItemCell(ctx, sx + 34, sy + 49, selId, 1, 0, 0, 0, null, '')
      this.text.drawText(selDet?.name ?? `商品 #${selId}`, sx + 84, sy + 40, {
        size: 12,
        bold: true,
        r: rc[0],
        g: rc[1],
        b: rc[2],
      })
      const price = selDet ? Math.max(1, selDet.price) : 0
      this.text.drawText(`售价: ${price.toLocaleString()} 金币`, sx + 84, sy + 59, {
        size: 11,
        r: ctx.gold >= price ? 1.0 : 0.98,
        g: ctx.gold >= price ? 0.88 : 0.42,
        b: 0.36,
      })
      if (selDet && selDet.minLevel > 1) {
        this.text.drawText(`要求等级: Lv.${selDet.minLevel}`, sx + 84, sy + 76, {
          size: 10,
          r: ctx.selfLevel >= selDet.minLevel ? 0.72 : 1.0,
          g: ctx.selfLevel >= selDet.minLevel ? 0.94 : 0.48,
          b: 0.72,
        })
      }
    }

    // Middle 6x6 Ornate Merchant Slot Grid (36 slots per page inside `stackableshopwindow.img #0`!)
    const items = this.shopDef?.itemIds ?? []
    const totalRows = Math.max(6, Math.ceil(items.length / 6))
    const maxRowSc = Math.max(0, totalRows - 6)
    if (this.shopScroll > maxRowSc) this.shopScroll = maxRowSc

    const gx = sx + 27
    const gy = sy + 123
    for (let idx = 0; idx < 36; idx++) {
      const col = idx % 6
      const row = Math.floor(idx / 6)
      const cx = gx + col * 36
      const cy = gy + row * 34
      const itemIdx = (this.shopScroll + row) * 6 + col
      const itemId = items[itemIdx] ?? 0
      if (itemId > 0) {
        this.drawItemCell(
          ctx,
          cx,
          cy,
          itemId,
          1,
          0,
          0,
          0,
          null,
          `shop:pick:${itemId}`,
          itemId === this.selectedShopItemId,
          true,
        )
      }
    }
    this.drawSpriteBtn(ctx, 'shop:up', GLOBAL_NAV_IMGS.winCommon, [16, 17, 18], sx + 255, gy, this.shopScroll <= 0, '▲')
    this.drawSpriteBtn(ctx, 'shop:dn', GLOBAL_NAV_IMGS.winCommon, [22, 23, 24], sx + 255, gy + 184, this.shopScroll >= maxRowSc, '▼')

    // Bottom Shop Action Buttons inside `stackableshopwindow.img #0` footer
    const selDet = selId > 0 ? this.tooltipEngine.peekItem(selId) : null
    this.drawWinBtn(ctx, 'shop:buy:1', sx + 24, sy + 342, 74, 22, '购买 1 个', !selId, 'gold')
    if (selDet?.kind === 'stackable') {
      this.drawWinBtn(ctx, 'shop:buy:10', sx + 104, sy + 342, 78, 22, '购买 10 个', false)
    }
    this.drawWinBtn(ctx, 'shop:repair_all', sx + 188, sy + 342, 82, 22, '修理装备')

    // Right Companion Window: Player Bag (268x380) to sell items & view live gold
    const bx = sx + 300
    const bw = 268
    this.drawA12FrameWithEmblem(bx, sy, bw, h, '物品栏 (点击出售)', GLOBAL_NAV_IMGS.titleAcc, 0)
    this.drawCloseX(ctx, 'panel:close', bx + bw - 18, sy + 8)

    const tabLabels = ['装备', '消耗品', '材料', '副职材料']
    for (let t = 0; t < 4; t++) {
      this.drawSubTab(ctx, `shop:bagtab:${t}`, bx + 14 + t * 60, sy + 36, 58, tabLabels[t], this.shopBagTab === t)
    }
    const bgx = bx + 14
    const bgy = sy + 58
    r.drawRect(bgx - 2, bgy - 2, 244, 124, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(bgx - 2, bgy - 2, 244, 124, 0.25, 0.35, 0.48, 0.9, 1)
    const baseSlot = 9 + this.shopBagTab * 32
    for (let idx = 0; idx < 32; idx++) {
      const slot = baseSlot + idx
      const cx = bgx + (idx % 8) * 30
      const cy = bgy + Math.floor(idx / 8) * 30
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, cx, cy)
      const cell = ctx.bagItems.get(slot)
      if (cell) {
        this.drawItemCell(
          ctx,
          cx,
          cy,
          cell.itemId,
          cell.count,
          cell.upgrade,
          cell.durability,
          cell.seal,
          cell.icon,
          `shop:sell:${slot}`,
          false,
          false,
        )
      }
    }

    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 13, bx + 11, sy + h - 58)
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 3, bx + 13, sy + h - 34)
    this.text.drawText(`${ctx.cera} 点券`, bx + 125, sy + h - 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 7, bx + 134, sy + h - 34)
    this.text.drawText(`${ctx.gold.toLocaleString()} 金币`, bx + 249, sy + h - 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
  }

  // ============================================================================
  // 9A. Authentic Kiri Equipment Upgrade (`newenchantwindow.img #0, #4` + `disjointshopwindow.img #37..39`)
  // ============================================================================
  private renderUpgradePanel(ctx: PanelRenderContext): void {
    const { x, y, h } = this.getActivePanelRect() // (66, 22, 508, 348)
    const r = this.renderer

    // Left: Native Kiri Stone Magic Wheel Window (232x348)
    const lx = x
    const lw = 232
    this.drawA12FrameWithEmblem(lx, y, lw, h, '装备强化 (凯丽)')
    // Native `newenchantwindow.img #0` (213x150 stone magic circle wheel!)
    const wx = lx + 9
    const wy = y + 32
    this.drawFrame(GLOBAL_NAV_IMGS.enchantWin, 0, wx, wy)
    const picked = this.selectedEquipBagSlot >= 9 ? ctx.bagItems.get(this.selectedEquipBagSlot) : undefined
    if (picked) {
      // Ornate glowing slot ring `newenchantwindow.img #4` (64x64) centered over stone wheel slot
      this.drawFrame(GLOBAL_NAV_IMGS.enchantWin, 4, wx + 75, wy + 72)
      this.drawItemCell(
        ctx,
        wx + 92,
        wy + 89,
        picked.itemId,
        picked.count,
        picked.upgrade,
        picked.durability,
        picked.seal,
        picked.icon,
        '',
        false,
        false,
      )
    }

    const dy = y + 190
    r.drawRect(lx + 10, dy, lw - 20, 110, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(lx + 10, dy, lw - 20, 110, 0.25, 0.35, 0.48, 0.9, 1)
    let canExec = false
    if (picked) {
      const det = this.tooltipEngine.peekItem(picked.itemId)
      const rc = det ? rarityColor(det.rarity, false) : [1, 0.9, 0.55]
      this.text.drawText(`+${picked.upgrade} ${det?.name ?? '#' + picked.itemId}`, lx + 18, dy + 10, {
        size: 11,
        bold: true,
        r: rc[0],
        g: rc[1],
        b: rc[2],
      })
      const needCarbon = picked.upgrade + 1
      const haveCarbon = countBagItemById(ctx.bagItems, 3171)
      canExec = haveCarbon >= needCarbon
      this.text.drawText(`强化等级: +${picked.upgrade}  →  +${picked.upgrade + 1}`, lx + 18, dy + 32, {
        size: 11,
        r: 0.55,
        g: 0.92,
        b: 1.0,
      })
      this.text.drawText(`无色炉岩炭: ${haveCarbon} / ${needCarbon}`, lx + 18, dy + 52, {
        size: 11,
        r: canExec ? 0.45 : 0.98,
        g: canExec ? 0.96 : 0.45,
        b: 0.55,
      })
    } else {
      this.text.drawText('请点击右侧背包中的装备放入强化炉', lx + 18, dy + 36, {
        size: 11,
        r: 0.72,
        g: 0.80,
        b: 0.92,
      })
    }
    if (this.lastActionBanner) {
      this.text.drawText(this.lastActionBanner.slice(0, 18), lx + 18, dy + 84, { size: 10, r: 0.98, g: 0.84, b: 0.46 })
    }

    // Native Chinese Sprite Button `disjointshopwindow.img #37..39` ("装备强化" 56x23)
    this.drawSpriteBtn(
      ctx,
      'upgrade:exec',
      GLOBAL_NAV_IMGS.disjointWin,
      [37, 38, 39],
      lx + 88,
      y + h - 36,
      !picked || !canExec,
      '装备强化',
    )

    // Right Companion Equipment Picker (268x348)
    this.renderCompanionEquipBag(ctx, lx + lw + 8, y, 268, h)
  }

  // ============================================================================
  // 9B. Authentic Norton Disjoint Grinder (`interface/disjointshopwindow.img #0, #2, #7..13`)
  // ============================================================================
  private renderDisjointPanel(ctx: PanelRenderContext): void {
    const { x, y, h } = this.getActivePanelRect() // (36, 36, 568, 320)
    const picked = this.selectedEquipBagSlot >= 9 ? ctx.bagItems.get(this.selectedEquipBagSlot) : undefined

    // Left: Native `disjointshopwindow.img #0` (291x250 red-gold filigree grinder frame!)
    const lx = x
    const ly = y + 20
    if (!this.drawFrame(GLOBAL_NAV_IMGS.disjointWin, 0, lx, ly)) {
      this.drawA12FrameWithEmblem(lx, ly, 291, 250, '诺顿的分解机')
    }
    this.text.drawText('诺顿的装备分解机', lx + 145, ly + 7, {
      align: 'center',
      size: 11,
      bold: true,
      r: 1.0,
      g: 0.92,
      b: 0.72,
    })

    // Animated purple grinder gear wheel (`disjointshopwindow.img #2` idle, `#7..13` spinning vortex when item loaded!)
    const gx = lx + 18
    const gy = ly + 28
    this.drawFrame(GLOBAL_NAV_IMGS.disjointWin, 2, gx, gy)
    if (picked) {
      const animIdx = 7 + (Math.floor(ctx.elapsedMs / 90) % 7)
      this.drawFrame(GLOBAL_NAV_IMGS.disjointWin, animIdx, gx, gy, false, undefined, undefined, 0.88, BlendMode.Additive)
      this.drawItemCell(
        ctx,
        gx + 30,
        gy + 24,
        picked.itemId,
        picked.count,
        picked.upgrade,
        picked.durability,
        picked.seal,
        picked.icon,
        '',
        false,
        true,
      )
      const det = this.tooltipEngine.peekItem(picked.itemId)
      const rc = det ? rarityColor(det.rarity, false) : [1, 1, 1]
      this.text.drawText(det?.name ?? `装备 #${picked.itemId}`, lx + 118, ly + 46, {
        size: 12,
        bold: true,
        r: rc[0],
        g: rc[1],
        b: rc[2],
      })
      this.text.drawText('点击下方[分解装备]提取小晶块', lx + 118, ly + 68, {
        size: 10,
        r: 0.95,
        g: 0.88,
        b: 0.72,
      })
    } else {
      this.text.drawText('请从右侧背包装备栏选择', lx + 118, ly + 50, { size: 11, r: 0.95, g: 0.88, b: 0.72 })
      this.text.drawText('需要分解的装备投入分解机', lx + 118, ly + 68, { size: 11, r: 0.95, g: 0.88, b: 0.72 })
    }

    if (this.lastActionBanner) {
      this.text.drawText(this.lastActionBanner.slice(0, 22), lx + 26, ly + 146, {
        size: 11,
        r: 0.98,
        g: 0.96,
        b: 0.88,
        bold: true,
      })
    }
    this.drawWinBtn(ctx, 'disjoint:exec', lx + 98, ly + 214, 94, 24, '分解装备', !picked, 'red')

    // Right Companion Equipment Picker (268x320)
    this.renderCompanionEquipBag(ctx, lx + 300, y, 268, h)
  }

  private renderCompanionEquipBag(ctx: PanelRenderContext, bx: number, by: number, bw: number, bh: number): void {
    const r = this.renderer
    this.drawA12FrameWithEmblem(bx, by, bw, bh, '装备栏 (点击选择目标装备)', GLOBAL_NAV_IMGS.titleAcc, 0)
    this.drawCloseX(ctx, 'panel:close', bx + bw - 18, by + 8)

    this.drawSubTab(ctx, 'noop_eq', bx + 14, by + 36, 48, '装备', true)
    const gx = bx + 14
    const gy = by + 58
    r.drawRect(gx - 2, gy - 2, 244, 124, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(gx - 2, gy - 2, 244, 124, 0.25, 0.35, 0.48, 0.9, 1)

    for (let idx = 0; idx < 32; idx++) {
      const slot = 9 + idx
      const cx = gx + (idx % 8) * 30
      const cy = gy + Math.floor(idx / 8) * 30
      this.drawFrame(GLOBAL_NAV_IMGS.winCommon, 57, cx, cy)
      const cell = ctx.bagItems.get(slot)
      if (cell) {
        this.drawItemCell(
          ctx,
          cx,
          cy,
          cell.itemId,
          cell.count,
          cell.upgrade,
          cell.durability,
          cell.seal,
          cell.icon,
          `equip_pick:${slot}`,
          this.selectedEquipBagSlot === slot,
          false,
        )
      }
    }

    this.text.drawText('提示：穿戴中的装备请先按 I 右键卸下至背包', bx + 14, by + 196, {
      size: 10,
      r: 0.72,
      g: 0.84,
      b: 0.96,
    })
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 13, bx + 11, by + bh - 58)
    this.drawFrame(GLOBAL_NAV_IMGS.inventory, 7, bx + 134, by + bh - 34)
    this.text.drawText(`${ctx.gold.toLocaleString()} 金币`, bx + 249, by + bh - 29, { align: 'right', r: 0.95, g: 0.95, b: 0.95 })
  }

  // ============================================================================
  // 10. Authentic Recipe Production (`compound_ver2.img #0, #3, #13, #15`)
  // ============================================================================
  private renderCompoundPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // (76, 22, 488, 354)
    const r = this.renderer
    const npcName = this.panelNpc?.fieldName ?? '生产'
    this.drawA12FrameWithEmblem(x, y, w, h, `${npcName} · 设计图生产合成`)
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    const lx = x + 12
    const ly = y + 34
    r.drawRect(lx, ly, 219, h - 48, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(lx, ly, 219, h - 48, 0.25, 0.35, 0.48, 0.9, 1)

    for (let i = 0; i < Math.min(10, this.compoundRecipes.length); i++) {
      const rec = this.compoundRecipes[i]
      const ry = ly + 4 + i * 30
      const sel = rec.recipeId === this.selectedRecipeId
      // Native `compound_ver2.img #0` (selected gold banner 211x28) / `#3` (normal banner 211x28)
      this.drawFrame(GLOBAL_NAV_IMGS.compoundV2, sel ? 0 : 3, lx + 4, ry)
      const prodId = rec.products[0]?.itemId ?? rec.recipeId
      const det = this.tooltipEngine.peekItem(prodId)
      const rc = det ? rarityColor(det.rarity, false) : [0.95, 0.92, 0.82]
      this.text.drawText((det?.name ?? `配方 #${rec.recipeId}`).slice(0, 15), lx + 14, ry + 8, {
        size: 11,
        bold: sel,
        r: rc[0],
        g: rc[1],
        b: rc[2],
      })
      ctx.buttons.push({ id: `comp:pick:${rec.recipeId}`, x: lx + 4, y: ry, w: 211, h: 28 })
    }

    const rx = lx + 229
    const rw = w - 253
    r.drawRect(rx, ly, rw, h - 48, 0.03, 0.05, 0.09, 0.96)
    r.drawOutline(rx, ly, rw, h - 48, 0.25, 0.35, 0.48, 0.9, 1)

    const selRec = this.compoundRecipes.find((rc) => rc.recipeId === this.selectedRecipeId)
    if (selRec) {
      // Native `compound_ver2.img #13` (215x33 cyan-gold product header banner)
      this.drawFrame(GLOBAL_NAV_IMGS.compoundV2, 13, rx + 10, ly + 8)
      const prod = selRec.products[0]
      if (prod) {
        const pDet = this.tooltipEngine.peekItem(prod.itemId)
        const rc = pDet ? rarityColor(pDet.rarity, false) : [1, 0.9, 0.55]
        this.drawItemCell(ctx, rx + 12, ly + 46, prod.itemId, prod.count, 0, 0, 0, null, '', true)
        this.text.drawText(pDet?.name ?? `产物 #${prod.itemId}`, rx + 48, ly + 50, {
          bold: true,
          r: rc[0],
          g: rc[1],
          b: rc[2],
        })
        this.text.drawText(`费用: ${selRec.gold.toLocaleString()} 金币`, rx + 48, ly + 66, {
          size: 10,
          r: ctx.gold >= selRec.gold ? 0.95 : 0.98,
          g: ctx.gold >= selRec.gold ? 0.86 : 0.42,
          b: 0.42,
        })
      }

      let allOk = ctx.gold >= selRec.gold
      this.text.drawText('所需材料：', rx + 12, ly + 88, { size: 11, r: 0.72, g: 0.88, b: 1 })
      for (let i = 0; i < Math.min(5, selRec.materials.length); i++) {
        const m = selRec.materials[i]
        const my = ly + 106 + i * 33
        const have = countBagItemById(ctx.bagItems, m.itemId)
        const ok = have >= m.count
        if (!ok) allOk = false
        this.drawItemCell(ctx, rx + 12, my, m.itemId, m.count, 0, 0, 0, null, '')
        const mDet = this.tooltipEngine.peekItem(m.itemId)
        this.text.drawText(`${(mDet?.name ?? '#' + m.itemId).slice(0, 12)} (${have}/${m.count})`, rx + 48, my + 9, {
          size: 11,
          r: ok ? 0.45 : 0.98,
          g: ok ? 0.96 : 0.48,
          b: 0.56,
        })
      }

      this.drawWinBtn(ctx, 'comp:exec', rx + rw - 98, ly + h - 80, 86, 24, '开始生产', !allOk, 'gold')
    }
  }

  // ============================================================================
  // 11. Authentic Game Options & Keybinds (`interface/newwindowui/newoptionwindow.img`)
  // ============================================================================
  private renderSettingsPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // (196, 24, 248, 346)
    this.drawA12FrameWithEmblem(x, y, w, h, '游戏设置')
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    // Native Chinese `newoptionwindow.img #0` (218x286 checklist & audio sliders!)
    const ox = x + 15
    const oy = y + 28
    this.drawFrame(GLOBAL_NAV_IMGS.newOption, 0, ox, oy)

    // Overlay active checkmarks (`newoptionwindow.img #11` / crisp cyan ticks) & audio slider fill (`#10` 139x3)
    const r = this.renderer
    // Audio sliders inside `#0` sit around oy + 125 (音效) and oy + 143 (背景音乐)
    if (this.audio.enabled) {
      this.drawFrame(GLOBAL_NAV_IMGS.newOption, 10, ox + 64, oy + 131)
      this.drawFrame(GLOBAL_NAV_IMGS.newOption, 10, ox + 64, oy + 149)
    }
    r.drawRect(x + 14, y + h - 32, w - 28, 1, 0.25, 0.36, 0.50, 0.6)
    this.drawWinBtn(
      ctx,
      'settings:toggle_audio',
      x + 18,
      y + h - 27,
      102,
      21,
      this.audio.enabled ? '音效: 已开启' : '音效: 已静音',
      false,
      this.audio.enabled ? 'gold' : 'blue',
    )
    this.drawWinBtn(
      ctx,
      'settings:toggle_tip',
      x + 128,
      y + h - 27,
      102,
      21,
      ctx.tooltipDetailedMode ? '说明: 详细(R)' : '说明: 简洁(R)',
    )
  }

  private renderKeybindsPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect() // (58, 16, 524, 366)
    this.drawA12FrameWithEmblem(x, y, w, h, '键盘设置')
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    // Native Chinese `newoptionwindow.img #12` (1.基本操作 240x182), `#14` (3.技能快捷栏 240x125), `#13` (2.窗口快捷栏 240x220), `#16` (5.物品快捷栏 240x125)
    const lx = x + 14
    const rx = x + 270
    const ty = y + 28
    this.drawFrame(GLOBAL_NAV_IMGS.newOption, 12, lx, ty)
    this.drawFrame(GLOBAL_NAV_IMGS.newOption, 14, lx, ty + 200)
    this.drawFrame(GLOBAL_NAV_IMGS.newOption, 13, rx, ty)
    this.drawFrame(GLOBAL_NAV_IMGS.newOption, 16, rx, ty + 224)

    // Fill key names cleanly inside the `[      ]` brackets of each native sprite table
    const basicKeys = ['↑', '←', '↓', '→', 'X', 'C', 'Z', 'Space', 'V']
    for (let i = 0; i < basicKeys.length; i++) {
      this.text.drawText(basicKeys[i], lx + 198, ty + 21 + i * 18, {
        align: 'center',
        size: 10,
        r: 1.0,
        g: 0.90,
        b: 0.48,
      })
    }
    const skillKeys = ['A', 'S', 'D', 'F', 'G', 'H']
    for (let i = 0; i < 6; i++) {
      this.text.drawText(skillKeys[i], lx + 198, ty + 219 + i * 18, {
        align: 'center',
        size: 10,
        r: 1.0,
        g: 0.90,
        b: 0.48,
      })
    }
    const winKeys = ['M', 'K', 'I', 'ESC', 'Q', 'U', 'F5', 'N', 'V', 'R', 'J']
    for (let i = 0; i < winKeys.length; i++) {
      this.text.drawText(winKeys[i], rx + 198, ty + 21 + i * 18, {
        align: 'center',
        size: 10,
        r: 0.58,
        g: 0.92,
        b: 1.0,
      })
    }
    for (let i = 0; i < 6; i++) {
      this.text.drawText(String(i + 1), rx + 198, ty + 243 + i * 18, {
        align: 'center',
        size: 10,
        r: 1.0,
        g: 0.90,
        b: 0.48,
      })
    }
  }

  private renderCommunityPanel(ctx: PanelRenderContext): void {
    const { x, y, w, h } = this.getActivePanelRect()
    this.drawA12FrameWithEmblem(x, y, w, h, this.communityTitle)
    this.drawCloseX(ctx, 'panel:close', x + w - 18, y + 8)

    this.text.drawText(`当前角色：Lv.${ctx.selfLevel} ${ctx.selfName}`, x + 18, y + 38, { bold: true, r: 1, g: 0.90, b: 0.55 })
    this.text.drawText(`同区域在线冒险家 (${ctx.onlinePeerNames.length} 人)：`, x + 18, y + 66, {
      size: 11,
      r: 0.72,
      g: 0.90,
      b: 1.0,
    })
    if (ctx.onlinePeerNames.length === 0) {
      this.text.drawText('当前房间暂无其他在线玩家', x + 24, y + 92, { size: 11, r: 0.68, g: 0.74, b: 0.82 })
    } else {
      for (let i = 0; i < Math.min(8, ctx.onlinePeerNames.length); i++) {
        this.text.drawText(`• ${ctx.onlinePeerNames[i]}`, x + 24, y + 90 + i * 19, { size: 11, r: 0.90, g: 0.95, b: 0.90 })
      }
    }
  }
}
