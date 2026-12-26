// DNF 2011 CN A12 — 100% PVF-Driven WebGL2 Client
// Connects locally to live server (192.168.1.25:8080 Launcher Update API + TCP 7001/7101..10002 via WS gateway),
// streams all PVF/NPK/Audio dynamically via HTTP 206 Range into OPFS persistent cache,
// and renders authentic 640x480 Main Game Viewport + 320x480 Docked Right Chat Panel at fixed 60Hz logic step.

import {
  A12Client,
  BASE_JOB_NAMES,
  type ActorLook,
  type BagItemRow,
  type ChannelEntry,
  type RosterChar,
  type SkillSlotRow,
  type WornEquipEntry,
} from './a12Client'
import { GameAudio } from './audio'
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
import { ResourceManager, type GpuSpriteFrame } from './resourceManager'
import './style.css'
import { WebGLTextAtlas } from './textAtlas'
import { INPUT, type DnfCoreWasm } from './types'

type ScreenState = 'boot' | 'login' | 'channel' | 'charselect' | 'create' | 'town'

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
} as const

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
  private btnCharSelect = document.getElementById('btn-charselect') as HTMLButtonElement
  private btnChSelect = document.getElementById('btn-chselect') as HTMLButtonElement

  private renderer!: GL2SpriteRenderer
  private text!: WebGLTextAtlas
  private res!: ResourceManager
  private catalog!: PvfCatalog
  private audio!: GameAudio
  private input!: InputSampler
  private core!: DnfCoreWasm
  private client!: A12Client

  private screen: ScreenState = 'boot'
  private elapsedMs = 0
  private logicFrame = 0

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
  private selfMoveSpeed = 100
  private lastNetSyncFrame = 0
  private wasMovingLastTick = false

  // Stats, Bag, Quickslots, Skills, Quests
  private exp = 0
  private sp = 0
  private gold = 0
  private cera = 0
  private coins = 10
  private fatigueUsed = 0
  private fatigueMax = 156
  private hpMax = 1000
  private mpMax = 1000
  private quickItems = new Map<number, { itemId: number; count: number; icon: IconRef | null }>() // slot 3..8 -> HUD 1..6
  private quickSkills = new Map<number, { skillId: number; level: number; icon: IconRef | null }>() // 0..5 (A..H), 216..221 (F1..F6)
  private acceptableQuests = new Set<number>()
  private activeQuests = new Set<number>()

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

  // NPC Popup & Dialog & Town Navigator Overlay
  private hoveredNpc: MapNpcPlacement | null = null
  private popupNpc: { placement: MapNpcPlacement; sx: number; sy: number } | null = null
  private dialogNpc: { def: NpcDef; dialogIdx: number; customText?: string } | null = null
  private townMapOverlayOpen = false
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
    this.audio = new GameAudio(this.res)
    this.input = new InputSampler(this.canvas, 960, 480)

    this.bindDomControls()

    try {
      this.setBootProgress(4, '正在加载 WebAssembly 协议加解密与逻辑内核…')
      this.core = await loadGoWasm()
      this.client = new A12Client(this.core)
      this.bindProtocolCallbacks()

      // Read server launcher config (/api/launcher/config)
      try {
        const cfgResp = await fetch('/api/launcher/config')
        if (cfgResp.ok) {
          const cfg = await cfgResp.json()
          if (cfg.bridgePort) this.bridgePort = Number(cfg.bridgePort)
        }
      } catch {
        // Keep default 7001
      }

      await this.res.init((pct, msg) => this.setBootProgress(pct, msg))
      this.setBootProgress(88, '正在解析 PVF 城镇、区域、职业与 NPC 目录…')
      await this.catalog.init()

      this.setBootProgress(94, '正在按需加载核心界面精灵图集 (NPK Range + OPFS)…')
      await Promise.all(Object.values(UI_IMGS).map((im) => this.res.loadImg(im)))

      this.pushSystemMsg('经验值加成')
      this.pushSystemMsg('暂时关闭金币寄售系统。', 0.96, 0.32, 0.26)
      this.pushSystemMsg(
        `PVF 引擎就绪：${this.res.pvfEntryCount.toLocaleString()} 条目 (OPFS 命中 ${this.res.stats.cacheHits} 次)`,
        0.55,
        0.88,
        0.62,
      )

      this.loadingOverlay.classList.add('hidden')
      this.enterLoginScreen()
      this.startMainLoop()
    } catch (err) {
      this.loadText.textContent = `初始化失败：${err instanceof Error ? err.message : String(err)}`
    }
  }

  private setBootProgress(pct: number, msg: string): void {
    this.loadBar.style.width = `${Math.max(2, Math.min(100, pct))}%`
    this.loadText.textContent = msg
    this.topStatus.textContent = msg
  }

  private bindDomControls(): void {
    const unlockSound = async () => {
      await this.audio.unlock()
      this.btnAudio.textContent = '音效：已开启'
    }
    this.btnAudio.addEventListener('click', () => void unlockSound())
    this.canvas.addEventListener('mousedown', () => {
      if (!this.audio.enabled) void unlockSound()
    }, { once: true })

    this.btnTownMap.addEventListener('click', () => {
      if (this.screen === 'town') {
        this.townMapOverlayOpen = !this.townMapOverlayOpen
        this.townMapSelectedVillage = this.currentVillage
      }
    })
    this.btnCharSelect.addEventListener('click', () => {
      if (this.screen === 'town') this.requestReturnToCharSelect()
    })
    this.btnChSelect.addEventListener('click', () => {
      if (this.screen === 'charselect' || this.screen === 'town') {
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
        if (msg && this.screen === 'town' && this.client.connected) {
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
    this.statusToast = msg
    this.statusToastTimer = durationTicks
  }

  private pushSystemMsg(text: string, r = 0.88, g = 0.78, b = 0.56): void {
    this.chatLogs.push({ box: 'sys', tab: 0, text, r, g, b })
    if (this.chatLogs.length > 150) this.chatLogs.shift()
  }

  private enterLoginScreen(): void {
    this.screen = 'login'
    this.loginOverlay.classList.remove('hidden')
    this.chatInput.classList.add('hidden')
    this.createNameInput.classList.add('hidden')
    this.btnTownMap.classList.add('hidden')
    this.btnCharSelect.classList.add('hidden')
    this.btnChSelect.classList.add('hidden')
    void this.audio.playBgmTag('M_CHARACTERSELECTSTAGE_NEW')
    this.loginPass.focus()
  }

  private async enterChannelSelect(): Promise<void> {
    this.screen = 'channel'
    this.loginOverlay.classList.add('hidden')
    this.chatInput.classList.remove('hidden')
    this.createNameInput.classList.add('hidden')
    this.btnTownMap.classList.add('hidden')
    this.btnCharSelect.classList.add('hidden')
    this.btnChSelect.classList.add('hidden')
    void this.audio.playBgmTag('M_CHARACTERSELECTSTAGE_NEW')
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
        this.btnChSelect.classList.remove('hidden')
        this.btnCharSelect.classList.add('hidden')
        this.btnTownMap.classList.add('hidden')
        this.closeCreateNameModal()
        void this.audio.playBgmTag('M_CHARACTERSELECTSTAGE_NEW')
      },
      onCreateResult: (ok, code) => {
        if (ok) {
          this.closeCreateNameModal()
          this.showToast('角色创建成功！', 140)
        } else {
          const msg = code === 18 ? '该角色名已存在，请换一个名字' : `创建失败（错误码 ${code}）`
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
          this.townMapOverlayOpen = false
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
        this.activeQuests = new Set(info.activeQuests)
        this.peers.clear()
        this.quickItems.clear()
        this.quickSkills.clear()
        this.popupNpc = null
        this.dialogNpc = null
        this.townMapOverlayOpen = false

        const picked = this.roster[this.selectedCharIdx]
        if (picked) {
          this.selfName = picked.name
          this.selfJob = picked.job
          this.selfGrowType = picked.growType
          this.selfAwakening = picked.awakening
          this.selfLevel = picked.level
          this.selfWorn = picked.worn
          void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, false, this.selfGrowType).then((rig) => {
            this.selfRig = rig
          })
        }

        const town = this.catalog.towns.get(info.village) ?? this.catalog.towns.get(1)!
        this.screen = 'town'
        this.btnTownMap.classList.remove('hidden')
        this.btnCharSelect.classList.remove('hidden')
        this.btnChSelect.classList.remove('hidden')
        void this.switchTownMapLocal(town.village, town.gateAreaId, town.gateX, town.gateY, false)
      },
      onActorLook: (look: ActorLook) => {
        if (look.actorId === this.selfActorId) {
          this.selfName = look.name
          this.selfJob = look.job
          this.selfGrowType = look.growType
          this.selfAwakening = look.awakening
          this.selfLevel = look.level
          this.selfWorn = look.worn
          void this.catalog.getPaperdollRig(this.selfJob, this.selfWorn, false, this.selfGrowType).then((rig) => {
            this.selfRig = rig
          })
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
          void this.catalog.getPaperdollRig(look.job, look.worn, false, look.growType).then((rig) => {
            targetPeer.rig = rig
          })
        }
      },
      onSelfStats: (st) => {
        this.exp = st.exp
        this.hpMax = Math.max(1, st.hpMax)
        this.mpMax = Math.max(1, st.mpMax)
        if (st.moveSpeed > 20) this.selfMoveSpeed = st.moveSpeed
      },
      onBagItems: (tab, rows: BagItemRow[]) => {
        if (tab !== 0) return
        for (const r of rows) {
          if (r.slot === 0 && r.itemId === 0) {
            this.gold = r.count
          } else if (r.slot === 1) {
            this.coins = r.count
          } else if (r.slot >= 3 && r.slot <= 8) {
            if (r.itemId <= 0 || r.count <= 0) {
              this.quickItems.delete(r.slot)
            } else {
              const entry = { itemId: r.itemId, count: r.count, icon: null as IconRef | null }
              this.quickItems.set(r.slot, entry)
              void this.catalog.getItemIcon(r.itemId).then((ic) => {
                entry.icon = ic
              })
            }
          }
        }
      },
      onSkills: (sp, skills: SkillSlotRow[]) => {
        this.sp = sp
        this.quickSkills.clear()
        for (const sk of skills) {
          if ((sk.slot >= 0 && sk.slot < 6) || (sk.slot >= 216 && sk.slot < 222)) {
            const entry = { skillId: sk.skillId, level: sk.level, icon: null as IconRef | null }
            this.quickSkills.set(sk.slot, entry)
            void this.catalog.getSkillIcon(this.selfJob, sk.skillId).then((ic) => {
              entry.icon = ic
            })
          }
        }
      },
      onAcceptableQuests: (qids) => {
        this.acceptableQuests = new Set(qids)
      },
      onAreaUsers: (village, area, users) => {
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
        const sender =
          msg.actorId === this.selfActorId
            ? this.selfName
            : this.peers.get(msg.actorId)?.name ?? (msg.actorId > 0 ? `玩家#${msg.actorId}` : '系统')
        if (msg.type === 3 || msg.type === 7) {
          this.chatLogs.push({ box: 'horn', tab: 0, text: `${sender} : ${msg.text}`, r: 1.0, g: 0.86, b: 0.32 })
        } else if (msg.type === 6 || msg.actorId === 0) {
          this.pushSystemMsg(msg.text, 0.96, 0.82, 0.45)
        } else {
          const tab = msg.type === 2 ? 1 : 0
          this.chatLogs.push({ box: 'chat', tab, text: `${sender} : ${msg.text}`, r: 0.92, g: 0.92, b: 0.92 })
        }
        if (this.chatLogs.length > 150) this.chatLogs.shift()
      },
      onFatigue: (used, max) => {
        this.fatigueUsed = used
        this.fatigueMax = max || 156
      },
      onExpUp: (sp, lv, totalExp) => {
        this.sp = sp
        this.selfLevel = lv
        this.exp = totalExp
      },
    }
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
        void this.audio.playBgmTag(map.sounds[0])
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

    // Dungeon entrance boundary (-1, -1)
    if (targetVillage === -1 && targetArea === -1) {
      this.portalCooldownTicks = 40
      if (this.currentMap) {
        const midX = this.currentMap.width * 0.5
        this.selfX += this.selfX < midX ? 18 : -18
      }
      this.showToast('地下城入口已就绪（当前阶段先验收赛丽亚房间、全城镇区域与全部 NPC）', 180)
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
    this.townMapOverlayOpen = false
    await this.switchTownMapLocal(town.village, areaId, spawn.x, spawn.y, false)
    this.client.sendChangeArea(town.village, areaId, spawn.x, spawn.y, 5)
    this.pushSystemMsg(`已前往 [${dstMap.mapName}]`)
  }

  private requestReturnToCharSelect(): void {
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
    if (this.statusToastTimer > 0) this.statusToastTimer--
    if (this.portalCooldownTicks > 0) this.portalCooldownTicks--
    if (this.townTitleTimerMs > 0) this.townTitleTimerMs = Math.max(0, this.townTitleTimerMs - dtMs)

    const snap = this.input.sampleFrame()

    // Global Enter -> focus chat box when in town
    if (this.screen === 'town' && snap.justPressedCodes.has('Enter') && !this.dialogNpc) {
      this.chatInput.focus()
    }

    // Handle UI button clicks registered on previous render frame
    if (snap.mouseClicked) {
      if (this.handleUiClick(snap)) return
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
      this.stepTown(snap)
    }

    if (this.logicFrame % 30 === 0) {
      const st = this.res.stats
      const mb = (st.networkBytes / (1024 * 1024)).toFixed(1)
      const loc = this.screen === 'town' && this.currentMap ? ` | ${this.currentMap.mapName} (${Math.round(this.selfX)},${Math.round(this.selfY)})` : ''
      this.topStatus.textContent = `OPFS 缓存命中: ${st.cacheHits} | 网络分片请求: ${st.networkRequests} (${mb} MB) | DrawCalls: ${this.renderer.drawCalls}${loc}`
    }
  }

  private stepTown(snap: FrameInputSnapshot): void {
    if (snap.justPressedCodes.has('KeyN')) {
      this.townMapOverlayOpen = !this.townMapOverlayOpen
      this.townMapSelectedVillage = this.currentVillage
    }
    if (snap.justPressedCodes.has('Escape')) {
      if (this.dialogNpc) {
        if (this.dialogNpc.def.farewellWav) void this.audio.playSfxTag(this.dialogNpc.def.farewellWav)
        this.dialogNpc = null
        return
      }
      if (this.popupNpc) {
        this.popupNpc = null
        return
      }
      if (this.townMapOverlayOpen) {
        this.townMapOverlayOpen = false
        return
      }
    }

    // Spacebar interacts with nearest NPC or advances dialog
    if (snap.justPressedCodes.has('Space')) {
      if (this.dialogNpc) {
        this.advanceNpcDialog()
        return
      }
      const nearest = this.findNearestNpc(95)
      if (nearest) {
        this.openNpcDialog(nearest.def)
        return
      }
    }

    // Update hover state over NPCs inside 640x480 game viewport
    this.hoveredNpc = null
    if (this.currentMap && snap.mouseX < 640 && snap.mouseY < 392 && !this.dialogNpc && !this.townMapOverlayOpen) {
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

    if (!this.currentMap || this.mapLoading || this.dialogNpc || this.townMapOverlayOpen) {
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
    const isDashing = isMoving && (mask & INPUT.DASH) !== 0

    if (dx < 0) this.selfFacingLeft = true
    else if (dx > 0) this.selfFacingLeft = false

    if (isMoving) {
      this.popupNpc = null
      this.selfMotion = 'move'
      this.selfDashing = isDashing
      const speedScale = Math.max(0.85, Math.min(1.45, this.selfMoveSpeed / 85))
      const vx = (isDashing ? 4.1 : 2.35) * speedScale * dx
      const vy = (isDashing ? 2.45 : 1.55) * speedScale * dy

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
        this.client.sendTownMove(this.selfX, this.selfY, this.selfFacingLeft ? 3 : 5, isDashing ? 240 : 140)
      }

      // Check [town movable area] doorway collision
      if (this.portalCooldownTicks <= 0) {
        for (const p of map.portals) {
          if (this.selfX >= p.x && this.selfX <= p.x + p.w && this.selfY >= p.y - 6 && this.selfY <= p.y + p.h + 6) {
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
    if (def.talkWav) void this.audio.playSfxTag(def.talkWav)
    if (def.bigFace) void this.res.loadImg(def.bigFace.img)
    this.dialogNpc = { def, dialogIdx: 0, customText }
  }

  private advanceNpcDialog(): void {
    if (!this.dialogNpc) return
    if (this.dialogNpc.customText) {
      this.dialogNpc = null
      return
    }
    const list = this.dialogNpc.def.dialogs
    if (this.dialogNpc.dialogIdx + 1 < list.length) {
      this.dialogNpc.dialogIdx++
    } else {
      if (this.dialogNpc.def.farewellWav) void this.audio.playSfxTag(this.dialogNpc.def.farewellWav)
      this.dialogNpc = null
    }
  }

  // ============================================================================
  // UI Hit-Testing & Actions
  // ============================================================================
  private handleUiClick(snap: FrameInputSnapshot): boolean {
    const mx = snap.mouseX
    const my = snap.mouseY

    // Check registered buttons in reverse (topmost first)
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i]
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        this.executeButton(b.id)
        return true
      }
    }

    // In town: clicking an NPC opens authentic NPC action popup menu!
    if (this.screen === 'town') {
      if (this.dialogNpc) {
        this.advanceNpcDialog()
        return true
      }
      if (this.hoveredNpc) {
        const npc = this.hoveredNpc
        if (npc.def.talkWav) void this.audio.playSfxTag(npc.def.talkWav)
        if (npc.def.popupFace) void this.res.loadImg(npc.def.popupFace.img)
        const sx = Math.max(12, Math.min(500, Math.round(npc.x - this.camX + 20)))
        const sy = Math.max(24, Math.min(280, Math.round(npc.y - this.camY - 100)))
        this.popupNpc = { placement: npc, sx, sy }
        return true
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
    if (id === 'npc_talk' && this.popupNpc) {
      this.openNpcDialog(this.popupNpc.placement.def)
      return
    }
    if (id.startsWith('npc_movetown:') && this.popupNpc) {
      const targetV = parseInt(id.split(':')[1], 10)
      this.popupNpc = null
      void this.teleportToVillage(targetV)
      return
    }
    if (id.startsWith('npc_role:') && this.popupNpc) {
      const roleLabel = id.slice('npc_role:'.length)
      const def = this.popupNpc.placement.def
      this.openNpcDialog(
        def,
        def.questSpeech
          ? `${def.questSpeech}\n\n（[${roleLabel}] 功能将在后续背包/商店阶段开放，当前版本验收赛丽亚房间与全城镇地图/NPC）`
          : `欢迎使用 [${roleLabel}]！（该子面板将在下一阶段开放）`,
      )
      return
    }
    if (id === 'npc_close') {
      this.popupNpc = null
      this.dialogNpc = null
      return
    }
    if (id === 'hud_townmap') {
      this.townMapOverlayOpen = !this.townMapOverlayOpen
      this.townMapSelectedVillage = this.currentVillage
      return
    }
    if (id === 'townmap_close') {
      this.townMapOverlayOpen = false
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

  // ============================================================================
  // Master WebGL2 Render Pipeline (960x480 = 640x480 Game + 320x480 Docked Chat)
  // ============================================================================
  private render(): void {
    this.buttons.length = 0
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
      case 'town':
        this.renderTownWorld()
        this.renderTownHud()
        if (this.popupNpc) this.renderNpcPopupMenu()
        if (this.dialogNpc) this.renderNpcDialogWindow()
        if (this.townMapOverlayOpen) this.renderTownMapOverlay()
        break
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

    // 2. Base Floor Tiles ([tile] 480px canvas ends at worldY = map.basicEndY -> top at map.basicEndY - 480)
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

    // 3. Extended Multi-Row Tiles ([extended tile] 2D grid: cols wide x 120px rows starting at worldY = map.basicEndY)
    for (let idx = 0; idx < map.extTiles.length; idx++) {
      const tr = map.extTiles[idx]
      if (!tr.layers.length) continue
      const col = idx % map.cols
      const row = Math.floor(idx / map.cols)
      const wx = col * 224
      const wy = map.basicEndY + row * 120
      if (wx + 224 < cx - 32 || wx > cx + 672 || wy + 140 < cy || wy > cy + 490) continue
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

    // 5. Subtle Portal Doorway Indicators for [town movable area] so room transitions are crystal clear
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
    if (npc.npcId !== 22 && npc.npcId !== 32) {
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

    // Quest scroll icon above NPCs (matching media_1798284289119_da46a6d7.jpg: #22 additive glow + #23 alpha scroll)
    if (npc.npcId !== 22 && npc.npcId !== 32 && (npc.npcId === 2 || npc.def.dialogs.length > 0)) {
      const bob = Math.round(Math.sin(this.elapsedMs * 0.006 + npc.npcId) * 2.5)
      const glowPulse = 0.35 + 0.20 * Math.sin(this.elapsedMs * 0.008 + npc.npcId)
      this.drawImgFrame(UI_IMGS.questNpcIcon, 22, sx - 30, labelY - 46 + bob, false, undefined, undefined, glowPulse, BlendMode.Additive)
      this.drawImgFrame(UI_IMGS.questNpcIcon, 23, sx - 30, labelY - 46 + bob)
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

  // ---- Authentic A12 Bottom HUD + Top-Right Channel Badge (`media_1798284289119_da46a6d7.jpg`) ----
  private renderTownHud(): void {
    const r = this.renderer
    const hudY = 392 // 480 - 88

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

    // Base HUD frame (640x88 at y=392) FIRST, then HP red orb (#1 at 12,407) & MP blue orb (#2 at 572,407)
    // Exact coordinates decompiled from DNF.exe sub_C80780 (0xc80780) & sub_C75790 (0xc75790)!
    this.drawImgFrame(UI_IMGS.mainHud, 0, 0, hudY)
    this.drawImgFrame(UI_IMGS.mainHud, 1, 12, 407)
    this.drawImgFrame(UI_IMGS.mainHud, 2, 572, 407)
    this.drawImgFrame(UI_IMGS.mainHud, 30, 60, 468)

    // Bottom-left Lv.XX (centered in 22..56, y=466)
    this.text.drawText(`Lv.${this.selfLevel}`, 39, 466, { align: 'center', size: 11, r: 0.96, g: 0.92, b: 0.82 })

    // Fatigue bar (86x3 groove at 277, 437 above center menu buttons) & EXP bar (497x3 groove at 71, 474)
    const fatRemainRatio = Math.max(0, Math.min(1, (this.fatigueMax - this.fatigueUsed) / Math.max(1, this.fatigueMax)))
    if (fatRemainRatio > 0) {
      r.drawRect(277, 437, Math.round(86 * fatRemainRatio), 3, 0.42, 0.90, 0.24, 0.95)
    }
    const expPct = this.selfLevel >= 60 ? 0 : (this.exp % 100000) / 100000
    if (expPct > 0) {
      r.drawRect(71, 474, Math.round(497 * expPct), 3, 0.52, 0.88, 0.12, 0.95)
    }

    // Quickslots 1..6 (bag slots 3..8) at exact DNF.exe coordinates: x = 84 + i*30, y = 441 (28x28)
    for (let i = 0; i < 6; i++) {
      const sx = 84 + i * 30
      const sy = 441
      const q = this.quickItems.get(3 + i)
      if (q?.icon) {
        this.drawImgFrame(q.icon.img, q.icon.frame, sx, sy, false, 28, 28)
      }
      if (q && q.count > 1) {
        this.text.drawText(String(q.count), sx + 2, sy + 1, { size: 10, r: 1, g: 1, b: 1 })
      }
      this.text.drawText(String(i + 1), sx + 26, sy + 16, { align: 'right', size: 10, r: 0.95, g: 0.85, b: 0.55 })
    }

    // Center 5 micro-menu icons (mainHud frames 5, 8, 11, 14, 17) at exact DNF.exe x = 277 + i*18, y = 444
    const menuFrames = [5, 8, 11, 14, 17]
    for (let i = 0; i < 5; i++) {
      this.drawImgFrame(UI_IMGS.mainHud, menuFrames[i], 277 + i * 18, 444)
    }
    // Green '1' skill deck toggle button (mainHud frame 86) at exact DNF.exe (366, 442)
    this.drawImgFrame(UI_IMGS.mainHud, 86, 366, 442)

    // 5 floating town shortcut buttons above center menu (MainHUD.img #121, #39, #41, #37, #84 at x = 270 + i*20, y = 411)
    const townFloatFrames = [121, 39, 41, 37, 84]
    for (let i = 0; i < 5; i++) {
      const fx = 270 + i * 20
      this.drawImgFrame(UI_IMGS.mainHud, townFloatFrames[i], fx, 411, true)
      if (i === 1 || i === 2) {
        this.buttons.push({ id: 'hud_townmap', x: fx, y: 411, w: 20, h: 20 })
      }
    }

    // Upper skill row F1..F6 (slots 216..221) at exact DNF.exe coordinates: x = 378 + i*30, y = 405 (28x28)
    const fKeys = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']
    for (let i = 0; i < 6; i++) {
      const sx = 378 + i * 30
      const sy = 405
      r.drawRect(sx, sy, 28, 28, 0.06, 0.07, 0.10, 0.85)
      r.drawOutline(sx, sy, 28, 28, 0.28, 0.30, 0.36, 0.92, 1)
      const sk = this.quickSkills.get(216 + i)
      if (sk?.icon) {
        this.drawImgFrame(sk.icon.img, sk.icon.frame, sx, sy, false, 28, 28)
        this.text.drawText(`Lv.${sk.level}`, sx + 1, sy + 1, { size: 9, r: 1, g: 0.95, b: 0.72 })
      }
      this.text.drawText(fKeys[i], sx + 26, sy + 17, { align: 'right', size: 9, r: 0.95, g: 0.78, b: 0.45 })
    }

    // Lower skill row A S D F G H (slots 0..5) at exact DNF.exe coordinates: x = 378 + i*30, y = 441 (28x28)
    const aKeys = ['A', 'S', 'D', 'F', 'G', 'H']
    for (let i = 0; i < 6; i++) {
      const sx = 378 + i * 30
      const sy = 441
      const sk = this.quickSkills.get(i)
      if (sk?.icon) {
        this.drawImgFrame(sk.icon.img, sk.icon.frame, sx, sy, false, 28, 28)
        this.text.drawText(`Lv.${sk.level}`, sx + 1, sy + 1, { size: 9, r: 1, g: 0.95, b: 0.72 })
      }
      this.text.drawText(aKeys[i], sx + 26, sy + 16, { align: 'right', size: 10, r: 0.95, g: 0.82, b: 0.45 })
    }

    // Bottom-right SP counter (centered in 590..618, y=466)
    this.text.drawText(String(this.sp), 605, 466, { align: 'center', size: 11, r: 0.45, g: 0.82, b: 1.0 })
  }

  // ---- Authentic NPC Popup Action Menu & Full Portrait Dialog Window ----
  private renderNpcPopupMenu(): void {
    if (!this.popupNpc) return
    const { def } = this.popupNpc.placement
    const items: Array<{ id: string; label: string }> = [{ id: 'npc_talk', label: '对话' }]

    for (const r of def.roles) {
      if (r.role === 'move town') {
        const dstName = this.catalog.towns.get(r.arg)?.name ?? `城镇 ${r.arg}`
        items.push({ id: `npc_movetown:${r.arg}`, label: `区域移动 → ${dstName}` })
      } else if (r.role === 'item shop' || r.role === 'itemshop') {
        items.push({ id: 'npc_role:商店', label: '商店' })
      } else if (r.role === 'item storage') {
        items.push({ id: 'npc_role:金库', label: '打开金库' })
      } else if (r.role === 'post box') {
        items.push({ id: 'npc_role:邮件箱', label: '查看邮件' })
      } else if (r.role === 'upgrade item') {
        items.push({ id: 'npc_role:强化装备', label: '强化装备' })
      } else if (r.role === 'job change') {
        items.push({ id: 'npc_role:技能/转职', label: '技能学习' })
      }
    }
    items.push({ id: 'npc_close', label: '取消' })

    const x = this.popupNpc.sx
    const y = this.popupNpc.sy
    const w = 136
    const h = 28 + items.length * 22
    this.drawDnfWindowBox(x, y, w, h, def.fieldName)

    const mp = this.input.getMousePos()
    for (let i = 0; i < items.length; i++) {
      const iy = y + 25 + i * 22
      const hov = mp.x >= x + 4 && mp.x <= x + w - 4 && mp.y >= iy && mp.y <= iy + 20
      if (hov) this.renderer.drawRect(x + 4, iy, w - 8, 20, 0.18, 0.34, 0.56, 0.85)
      this.text.drawText(items[i].label, x + w * 0.5, iy + 3, {
        align: 'center',
        r: hov ? 1 : 0.9,
        g: hov ? 0.94 : 0.88,
        b: hov ? 0.65 : 0.82,
      })
      this.buttons.push({ id: items[i].id, x: x + 4, y: iy, w: w - 8, h: 20 })
    }
  }

  private renderNpcDialogWindow(): void {
    if (!this.dialogNpc) return
    const { def, dialogIdx, customText } = this.dialogNpc

    // Draw NPC Big Portrait on left above dialog box (Map/Npc/NpcFace01..03.img)
    if (def.bigFace) {
      this.drawImgFrame(def.bigFace.img, def.bigFace.frame, 26, 125)
    }

    const bx = 36
    const by = 258
    const bw = 568
    const bh = 126
    this.drawDnfWindowBox(bx, by, bw, bh, def.name)

    const rawText =
      customText ??
      def.dialogs[dialogIdx]?.text ??
      def.questSpeech ??
      `您好，我是${def.fieldName}！愿阿拉德的微风指引您的旅途。`

    const lines = this.text.wrapLines(rawText, bw - 32, 12, false)
    for (let i = 0; i < Math.min(5, lines.length); i++) {
      this.text.drawText(lines[i], bx + 16, by + 30 + i * 17, { r: 0.93, g: 0.91, b: 0.86 })
    }

    const hasNext = !customText && dialogIdx + 1 < def.dialogs.length
    const hint = hasNext ? `点击继续 (${dialogIdx + 1}/${def.dialogs.length}) ▼` : '点击关闭 [Space / ESC]'
    this.text.drawText(hint, bx + bw - 14, by + bh - 18, { align: 'right', size: 11, r: 0.96, g: 0.82, b: 0.45 })
    this.drawSpriteButton('npc_close', UI_IMGS.winCommon, [42, 43, 44, 45], bx + bw - 18, by + 7)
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
    const frameIdx = mp.down ? 1 : this.hoveredNpc ? 14 : 0
    this.drawImgFrame(UI_IMGS.cursor, frameIdx, Math.round(mp.x), Math.round(mp.y))
  }
}

void new DnfWebApp().start()
