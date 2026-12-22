import './style.css'
import { A12Client, JOB_NAMES, type AreaUser, type ChannelEntry, type DungeonInfo, type RosterChar } from './a12Client'
import { AssetLoader } from './assetLoader'
import { GameAudio } from './audio'
import { BlendMode, GL2SpriteRenderer, type GpuTexture } from './glRenderer'
import { InputSampler } from './input'
import type { AtlasMeta, SimSnapshot } from './types'

const FIXED_DT_MS = 1000 / 60
const MAX_CATCHUP_STEPS = 4
const CHAR_LAYERS = ['body', 'shoes', 'pants', 'coat', 'hair', 'weapon'] as const
const EXE_GRAVITY = 1500
const HIT_RECOVERY_MAX = 2000
const HIT_DELAY_MAX_MS = 500

type ScreenMode = 'login' | 'charselect' | 'town' | 'dungeon'

interface Portal {
  x: number
  y: number
  w: number
  h: number
  label: string
  action: () => void
}

interface LiveMonster {
  objId: number
  monsterId: number
  level: number
  role: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  kbAccel: number
  facing: number
  hp: number
  hpMax: number
  state: 'idle' | 'move' | 'attack' | 'hit' | 'down' | 'dead'
  animFrame: number
  animMs: number
  hitstunTicks: number
  hitstopTicks: number
  downTicks: number
  atkCooldown: number
}

interface FloatingText { x: number; y: number; z: number; text: string; color: string; ttl: number }
interface HitSpark { x: number; y: number; z: number; ttl: number }
interface GroundDrop { x: number; y: number; z: number; label: string; ttl: number }

interface RawAniFrame { sprite_index: number; pos_x: number; pos_y: number; delay_ms: number }
interface RawAni { loop: boolean; frames: RawAniFrame[] }
interface CoreJsonData {
  swordman: { animations: Record<string, RawAni> }
  gunner?: { animations: Record<string, RawAni> }
  goblin: { animations: Record<string, RawAni>; hitRecovery: number }
}

function areaTitle(village: number, area: number): string {
  if (village === 1 && area === 1) return '赛利亚房间'
  if (village === 1 && area === 0) return '艾尔文防线'
  if (village === 1 && area === 2) return '格兰之森入口'
  if (village === 2) return '赫顿玛尔'
  return `城镇 ${village}-${area}`
}

async function loadGoWasm(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = './wasm/wasm_exec.js'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Failed to load wasm_exec.js'))
    document.head.appendChild(s)
  })
  const go = new window.Go()
  const resp = await fetch('./wasm/core.wasm')
  const bytes = await resp.arrayBuffer()
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject)
  void go.run(instance)
  for (let i = 0; i < 120 && !window.DnfCore; i++) {
    await new Promise((r) => setTimeout(r, 10))
  }
  if (!window.DnfCore) throw new Error('core.wasm did not expose window.DnfCore')
}

async function boot() {
  const $ = (id: string) => document.getElementById(id)!
  const canvas = $('game-canvas') as HTMLCanvasElement
  const topStatus = $('top-status')
  const overlayLoad = $('loading-overlay')
  const loadBar = $('load-bar')
  const loadText = $('load-text')

  const loginScreen = $('login-screen')
  const loginUser = $('login-user') as HTMLInputElement
  const loginPass = $('login-pass') as HTMLInputElement
  const loginChannel = $('login-channel') as HTMLSelectElement
  const loginError = $('login-error')
  const btnLogin = $('btn-login')
  const btnRegister = $('btn-register')
  const btnRefreshCh = $('btn-refresh-ch')

  const charScreen = $('charselect-screen')
  const charGrid = $('char-grid')
  const charError = $('char-error')
  const charAccInfo = $('char-account-info')
  const btnOpenCreate = $('btn-open-create')
  const btnDeleteChar = $('btn-delete-char')
  const btnEnterGame = $('btn-enter-game')

  const createModal = $('create-modal')
  const createJob = $('create-job') as HTMLSelectElement
  const createName = $('create-name') as HTMLInputElement
  const createError = $('create-error')
  const btnCreateConfirm = $('btn-create-confirm')
  const btnCreateCancel = $('btn-create-cancel')

  const dungeonModal = $('dungeon-modal')
  const dgDiff = $('dg-diff') as HTMLSelectElement
  const dgError = $('dg-error')
  const btnDgEnter = $('btn-dg-enter')
  const btnDgCancel = $('btn-dg-cancel')

  const npcDialog = $('npc-dialog')
  const npcName = $('npc-name')
  const npcText = $('npc-text')
  const npcActions = $('npc-actions')

  const hudLeft = $('hud-left')
  const hudRight = $('hud-right')
  const minimap = $('minimap')
  const minimapTitle = $('minimap-title')
  const minimapGrid = $('minimap-grid')
  const chatBox = $('chat-box')
  const chatLog = $('chat-log')
  const chatInput = $('chat-input') as HTMLInputElement
  const btnChatSend = $('btn-chat-send')
  const dnfHud = $('dnf-hud')
  const diffBanner = $('diff-banner')

  const btnAudio = $('btn-audio')
  const btnHitbox = $('btn-hitbox')
  const btnDiff = $('btn-diff')
  const btnToTown = $('btn-to-town')
  const btnToChar = $('btn-to-char')
  const btnLogout = $('btn-logout')

  const renderer = new GL2SpriteRenderer(canvas)
  const loader = new AssetLoader('./assets')
  const input = new InputSampler()
  const audio = new GameAudio()
  const dec = new TextDecoder()

  const setProgress = (pct: number, msg: string) => {
    loadBar.style.width = `${Math.round(pct * 100)}%`
    loadText.textContent = msg
  }

  const showBanner = (msg: string, fail = false, ms = 4500) => {
    diffBanner.textContent = msg
    diffBanner.className = fail ? 'banner fail' : 'banner'
    if (ms > 0) setTimeout(() => diffBanner.classList.add('hidden'), ms)
  }

  const addChat = (text: string, sys = false) => {
    const div = document.createElement('div')
    div.className = sys ? 'chat-line sys' : 'chat-line'
    div.textContent = text
    chatLog.appendChild(div)
    while (chatLog.children.length > 60) chatLog.firstChild?.remove()
    chatLog.scrollTop = chatLog.scrollHeight
  }

  // 1) Boot Go/Wasm kernel + manifest
  setProgress(0.15, '加载 Go/Wasm 物理与加解密内核…')
  const [, manifest] = await Promise.all([loadGoWasm(), loader.loadManifest()])
  const core = window.DnfCore!
  const net = new A12Client(core, window.location.origin)

  // 2) Preload minimal core packs (< 0.7 MB!) into OPFS via Web Worker
  setProgress(0.35, `流式加载核心分片（${(manifest.preloadBytes / 1024).toFixed(0)} KB）…`)
  const [corePack, smPack, gobPack, npcPack, seriaPack] = await Promise.all([
    loader.loadPack('core'),
    loader.loadPack('swordman'),
    loader.loadPack('goblin'),
    loader.loadPack('npc_town'),
    loader.loadPack('map_seria'),
  ])

  const coreJsonStr = dec.decode(corePack.get('packs/core.json')!)
  const coreData = JSON.parse(coreJsonStr) as CoreJsonData
  const initRes = core.init(coreJsonStr)
  if (!initRes.ok) throw new Error(`Core init failed: ${initRes.error}`)

  setProgress(0.72, '上传 WebP 精灵图集到 WebGL2…')
  const smMeta = JSON.parse(dec.decode(smPack.get('packs/swordman_atlas.json')!)) as AtlasMeta
  const gobMeta = JSON.parse(dec.decode(gobPack.get('packs/goblin_atlas.json')!)) as AtlasMeta
  const npcMeta = JSON.parse(dec.decode(npcPack.get('packs/npc_town_atlas.json')!)) as AtlasMeta
  const seriaMeta = JSON.parse(dec.decode(seriaPack.get('packs/map_seria_atlas.json')!)) as AtlasMeta

  const [smTex, gobTex, npcTex, seriaTex] = await Promise.all([
    renderer.createTextureFromBuffer(smPack.get('packs/swordman_atlas.webp')!),
    renderer.createTextureFromBuffer(gobPack.get('packs/goblin_atlas.webp')!),
    renderer.createTextureFromBuffer(npcPack.get('packs/npc_town_atlas.webp')!),
    renderer.createTextureFromBuffer(seriaPack.get('packs/map_seria_atlas.webp')!),
  ])

  // Lazy-loaded assets
  let gnMeta: AtlasMeta | null = null
  let gnTex: GpuTexture | null = null
  let elvMeta: AtlasMeta | null = null
  let elvTex: GpuTexture | null = null
  let hmMeta: AtlasMeta | null = null
  let hmTex: GpuTexture | null = null
  let sfxLoaded = false
  let sfxPackPromise: Promise<Map<string, ArrayBuffer>> | null = null
  const bgmPackPromises = new Map<string, Promise<Map<string, ArrayBuffer>>>()

  const ensureGunner = async () => {
    if (gnTex) return
    const p = await loader.loadPack('gunner')
    gnMeta = JSON.parse(dec.decode(p.get('packs/gunner_atlas.json')!)) as AtlasMeta
    gnTex = await renderer.createTextureFromBuffer(p.get('packs/gunner_atlas.webp')!)
  }
  const ensureElvengard = async () => {
    if (elvTex) return
    const p = await loader.loadPack('map_elvengard')
    elvMeta = JSON.parse(dec.decode(p.get('packs/map_elvengard_atlas.json')!)) as AtlasMeta
    elvTex = await renderer.createTextureFromBuffer(p.get('packs/map_elvengard_atlas.webp')!)
  }
  const ensureHendon = async () => {
    if (hmTex) return
    const p = await loader.loadPack('map_hendon')
    hmMeta = JSON.parse(dec.decode(p.get('packs/map_hendon_atlas.json')!)) as AtlasMeta
    hmTex = await renderer.createTextureFromBuffer(p.get('packs/map_hendon_atlas.webp')!)
  }
  const ensureBgm = async (packId: string) => {
    if (!bgmPackPromises.has(packId)) {
      bgmPackPromises.set(packId, loader.loadPack(packId))
    }
    try {
      const m = await bgmPackPromises.get(packId)!
      for (const [, buf] of m) {
        await audio.setBgm(packId, buf)
        break
      }
    } catch {
      // ignore missing bgm
    }
  }
  const ensureAudio = async () => {
    await audio.unlock()
    if (!sfxLoaded) {
      if (!sfxPackPromise) sfxPackPromise = loader.loadPack('sfx_swordman')
      const m = await sfxPackPromise
      await Promise.all([...m.entries()].map(([p, buf]) => audio.decodeSfx(p.split('/').pop()!, buf)))
      sfxLoaded = true
    }
    btnAudio.textContent = audio.enabled ? '音效：已开启' : '音效：待激活'
    btnAudio.classList.toggle('active', audio.enabled)
    if (mode === 'login' || mode === 'charselect') void ensureBgm('bgm_select')
    else if (mode === 'town' && curVillage === 1 && curArea === 1) void ensureBgm('bgm_seria')
    else if (mode === 'town' && curVillage === 1) void ensureBgm('bgm_elvengard')
    else if (mode === 'town' && curVillage === 2) void ensureBgm('bgm_hendon')
    else if (mode === 'dungeon') void ensureBgm('bgm_lorien')
  }

  // Lazy start pre-fetching SFX in background
  sfxPackPromise = loader.loadPack('sfx_swordman')
  void ensureElvengard()
  void ensureGunner()

  // ---- Game State ----
  let mode: ScreenMode = 'login'
  let channels: ChannelEntry[] = []
  let activePort = 7101
  let accountName = ''
  let accountId = 0
  let roster: RosterChar[] = []
  let selectedIdx = 0
  let selfChar: RosterChar | null = null
  let selfActorId = 0
  let selfJob = 0
  let selfLevel = 1
  let selfExp = 0
  let selfGold = 0
  let selfHp = 100
  let selfHpMax = 100
  let selfMp = 100
  let selfMpMax = 100
  let fatigueUsed = 0
  let fatigueMax = 156

  let curVillage = 1
  let curArea = 1
  let curDg: DungeonInfo | null = null
  let curRoomX = 0
  let curRoomY = 0
  let curMapId = 0
  let roomCleared = false
  let bossCleared = false
  const clearedRooms = new Set<string>()
  let monsters: LiveMonster[] = []
  let peers = new Map<number, AreaUser>()
  let pendingUserName = ''
  let pendingPass = ''
  let selectedDungeonId = 1

  let showHitboxes = false
  let camX = 0
  let lastPosSyncMs = 0
  let lastSyncedX = -1
  let lastSyncedY = -1
  let prevSpace = false
  let prevAttackHit = false
  let npcTick = 0
  let npcSeriaFrame = 0
  let npcLinusFrame = 0
  let npcMs = 0
  let dialogOpen = false

  const sparks: HitSpark[] = []
  const floats: FloatingText[] = []
  const drops: GroundDrop[] = []

  const setScreen = (next: ScreenMode) => {
    mode = next
    loginScreen.classList.toggle('hidden', next !== 'login')
    charScreen.classList.toggle('hidden', next !== 'charselect')
    const inWorld = next === 'town' || next === 'dungeon'
    hudLeft.classList.toggle('hidden', !inWorld)
    hudRight.classList.toggle('hidden', !inWorld)
    minimap.classList.toggle('hidden', !inWorld)
    chatBox.classList.toggle('hidden', !inWorld)
    dnfHud.classList.toggle('hidden', !inWorld)
    btnToTown.classList.toggle('hidden', next !== 'dungeon')
    btnToChar.classList.toggle('hidden', !inWorld)
    btnLogout.classList.toggle('hidden', next === 'login')
    if (next !== 'town') {
      npcDialog.classList.add('hidden')
      dungeonModal.classList.add('hidden')
      dialogOpen = false
    }
    if (next === 'login' || next === 'charselect') {
      void ensureBgm('bgm_select')
    }
    updateHudChrome()
    if (inWorld) canvas.focus()
  }

  const updateHudChrome = () => {
    $('hud-lv').textContent = `Lv.${selfLevel}`
    $('hud-name').textContent = selfChar?.name || '冒险家'
    $('hud-job').textContent = JOB_NAMES[selfJob] || `职业${selfJob}`
    $('hud-gold').textContent = `${selfGold.toLocaleString()} G`
    const areaLbl = mode === 'dungeon' && curDg
      ? `${curDg.dungeonId === 10000 ? '营救赛利亚' : '洛兰'} (${curRoomX},${curRoomY})`
      : areaTitle(curVillage, curArea)
    $('hud-area').textContent = areaLbl
    minimapTitle.textContent = areaLbl
    const fatPct = Math.max(0, Math.min(100, ((fatigueMax - fatigueUsed) / Math.max(1, fatigueMax)) * 100))
    $('fatigue-fill').style.width = `${fatPct}%`
    $('fatigue-text').textContent = `疲劳 ${fatigueUsed} / ${fatigueMax}`
    $('xp-text').textContent = `EXP ${selfExp.toLocaleString()}`
    $('hp-fill').style.height = `${Math.max(0, Math.min(100, (selfHp / Math.max(1, selfHpMax)) * 100))}%`
    $('hp-text').textContent = `${selfHp}`
    $('mp-fill').style.height = `${Math.max(0, Math.min(100, (selfMp / Math.max(1, selfMpMax)) * 100))}%`
    $('mp-text').textContent = `${selfMp}`

    // Minimap grid
    minimapGrid.innerHTML = ''
    if (mode === 'dungeon' && curDg) {
      const gw = curDg.dungeonId === 10000 ? 5 : 2
      const gh = 3
      minimapGrid.style.gridTemplateColumns = `repeat(${gw}, 18px)`
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const cell = document.createElement('div')
          cell.className = 'mm-cell'
          if (x === curRoomX && y === curRoomY) cell.classList.add('cur')
          else if (x === curDg.bossX && y === curDg.bossY) cell.classList.add('boss')
          else if (clearedRooms.has(`${x},${y}`)) cell.classList.add('cleared')
          minimapGrid.appendChild(cell)
        }
      }
    } else {
      minimapGrid.style.gridTemplateColumns = 'repeat(3, 30px)'
      const townCells = [
        { v: 2, a: 1, lbl: '赫' },
        { v: 1, a: 0, lbl: '艾' },
        { v: 1, a: 2, lbl: '图' },
        { v: 0, a: -1, lbl: '' },
        { v: 1, a: 1, lbl: '赛' },
        { v: 0, a: -1, lbl: '' },
      ]
      for (const tc of townCells) {
        const cell = document.createElement('div')
        cell.className = 'mm-cell'
        cell.style.width = '30px'
        cell.style.textAlign = 'center'
        cell.style.fontSize = '9px'
        cell.style.lineHeight = '12px'
        cell.textContent = tc.lbl
        if (tc.v === curVillage && tc.a === curArea) cell.classList.add('cur')
        minimapGrid.appendChild(cell)
      }
    }
  }

  const renderRoster = () => {
    charGrid.innerHTML = ''
    if (roster.length === 0) {
      charGrid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#8b949e;padding:40px">暂无角色，请点击右上角「+ 创建角色」</div>'
      return
    }
    roster.forEach((c, idx) => {
      const card = document.createElement('div')
      card.className = idx === selectedIdx ? 'char-card selected' : 'char-card'
      const icon = c.job === 2 ? '🔫' : c.job === 0 ? '⚔️' : '🧙'
      card.innerHTML = `
        <div class="char-preview"><canvas width="96" height="108" data-job="${c.job}"></canvas></div>
        <div class="cname">${c.name}</div>
        <div class="cmeta">Lv.${c.level} · ${JOB_NAMES[c.job] || '冒险家'}</div>
        <div class="cmeta" style="color:#7c8590">装备 ${c.worn.length} 件</div>
      `
      // Quick 2D preview from real WebP atlas? Fallback icon if CORS/offscreen unavailable
      const cv = card.querySelector('canvas')!
      const ctx = cv.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#f0c36d'
        ctx.font = 'bold 34px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(icon, 48, 54)
      }
      card.onclick = () => {
        selectedIdx = idx
        renderRoster()
      }
      card.ondblclick = () => {
        selectedIdx = idx
        btnEnterGame.click()
      }
      charGrid.appendChild(card)
    })
  }

  const refreshChannels = async () => {
    loginChannel.innerHTML = '<option>连接 Bridge 7000 读取中…</option>'
    try {
      channels = await net.fetchChannels(7000)
      loginChannel.innerHTML = ''
      for (const ch of channels) {
        const opt = document.createElement('option')
        opt.value = String(ch.port)
        opt.textContent = `频道 ${ch.id} (${ch.port}) — ${ch.users}/${ch.maxUsers} 在线`
        loginChannel.appendChild(opt)
      }
      topStatus.textContent = `Bridge 在线 · ${channels.length} 个运行中频道`
    } catch (e) {
      loginChannel.innerHTML = '<option value="7101">频道 11 (7101) — 默认直连</option>'
      topStatus.textContent = `Bridge 读取失败，回退 7101 (${e instanceof Error ? e.message : e})`
    }
  }

  // ---- Wire A12 Live Server Callbacks ----
  net.callbacks = {
    onLog: (m) => { topStatus.textContent = m },
    onClose: () => {
      if (mode === 'town' || mode === 'dungeon') {
        showBanner('与频道服务器断开连接，请重新登录', true, 0)
      }
    },
    onChannelKey: () => {
      topStatus.textContent = `频道 ${activePort} 握手成功，正在登录…`
      net.login(pendingUserName, pendingPass)
    },
    onLoginResult: (ok, accId) => {
      if (!ok) {
        loginError.textContent = '账号或密码错误，或服务器拒绝登录'
        loginError.classList.remove('hidden')
        net.close()
        return
      }
      accountId = accId
      accountName = pendingUserName
      loginError.classList.add('hidden')
      charAccInfo.textContent = `账号: ${accountName} (#${accountId}) · 频道端口: ${activePort}`
      setScreen('charselect')
      net.getUserInfo(0, 2)
    },
    onRoster: (chars) => {
      roster = chars
      if (selectedIdx >= roster.length) selectedIdx = Math.max(0, roster.length - 1)
      renderRoster()
      topStatus.textContent = `已读取 ${roster.length} 个真实角色（来自服务器 MySQL）`
    },
    onCreateResult: (ok, code) => {
      if (!ok) {
        createError.textContent = code === 18 ? '角色名已存在' : `创建失败（错误码 ${code}）`
        createError.classList.remove('hidden')
        return
      }
      createModal.classList.add('hidden')
      createName.value = ''
      showBanner('角色创建成功！')
      net.getUserInfo(0, 2)
    },
    onDeleteResult: (ok) => {
      if (!ok) {
        charError.textContent = '删除角色失败'
        charError.classList.remove('hidden')
        return
      }
      showBanner('已删除角色')
      net.getUserInfo(0, 2)
    },
    onSelectResult: (ok, _charId, actorId, fatU, fatM, _cera, village) => {
      if (!ok) {
        charError.textContent = '进入游戏失败'
        charError.classList.remove('hidden')
        return
      }
      selfChar = roster[selectedIdx] || null
      selfActorId = actorId
      selfJob = selfChar?.job ?? 0
      selfLevel = selfChar?.level ?? 1
      selfHpMax = 180 + selfLevel * 28
      selfHp = selfHpMax
      selfMpMax = 140 + selfLevel * 22
      selfMp = selfMpMax
      fatigueUsed = fatU
      fatigueMax = fatM || 156
      curVillage = village || 1
      if (selfJob === 2) void ensureGunner()
      core.reset()
      addChat(`[系统] 欢迎 ${selfChar?.name || ''}（Lv.${selfLevel} ${JOB_NAMES[selfJob] || ''}）进入频道 ${activePort}！`, true)
      setScreen('town')
      if (curVillage === 1) void ensureBgm('bgm_seria')
      else void ensureBgm('bgm_hendon')
    },
    onSelfLook: (actor, name, job, level) => {
      if (actor === selfActorId) {
        selfJob = job
        selfLevel = level
        if (selfChar) selfChar.name = name
        if (job === 2) void ensureGunner()
        updateHudChrome()
      }
    },
    onPeerLook: (actor, name, job, level) => {
      if (actor === selfActorId) return
      const existing = peers.get(actor)
      if (existing) { existing.name = name; existing.job = job; existing.level = level }
      else peers.set(actor, { actorId: actor, x: 480, y: 400, dir: 5, name, job, level })
    },
    onAreaUsers: (village, area, users) => {
      curVillage = village
      curArea = area
      if (mode !== 'dungeon') {
        setScreen('town')
        if (village === 1 && area === 1) void ensureBgm('bgm_seria')
        else if (village === 1) { void ensureElvengard(); void ensureBgm('bgm_elvengard') }
        else if (village === 2) { void ensureHendon(); void ensureBgm('bgm_hendon') }
      }
      const keepPeers = new Map<number, AreaUser>()
      for (const u of users) {
        if (u.actorId !== selfActorId) {
          const old = peers.get(u.actorId)
          keepPeers.set(u.actorId, { ...old, ...u })
        }
      }
      peers = keepPeers
      updateHudChrome()
      addChat(`[场景] 进入 ${areaTitle(village, area)}（同图玩家 ${users.length} 人）`, true)
    },
    onUserArea: (u) => {
      if (u.actorId === selfActorId) return
      if (u.village === curVillage && u.area === curArea) {
        const old = peers.get(u.actorId)
        peers.set(u.actorId, { ...old, actorId: u.actorId, x: u.x, y: u.y, dir: u.dir })
      } else {
        peers.delete(u.actorId)
      }
    },
    onUserMove: (actor, x, y, dir) => {
      const p = peers.get(actor)
      if (p) { p.x = x; p.y = y; p.dir = dir }
    },
    onUserLeave: (actor) => {
      peers.delete(actor)
    },
    onChat: (msg) => {
      const who = msg.actorId === selfActorId ? (selfChar?.name || '我') : (peers.get(msg.actorId)?.name || `#${msg.actorId}`)
      addChat(`[${who}] ${msg.text}`)
    },
    onFatigue: (used, max) => {
      fatigueUsed = used
      fatigueMax = max || 156
      updateHudChrome()
    },
    onExpUp: (_sp, lv, totalExp) => {
      const delta = Math.max(0, totalExp - selfExp)
      selfExp = totalExp
      if (lv > 0 && lv > selfLevel) {
        selfLevel = lv
        showBanner(`升级了！当前等级 Lv.${lv}`)
        addChat(`[系统] 恭喜升级至 Lv.${lv}！`, true)
      }
      if (delta > 0) addChat(`[经验] 获得 +${delta} EXP（总计 ${totalExp}）`, true)
      updateHudChrome()
    },
    onDungeonInfo: (info) => {
      curDg = info
      clearedRooms.clear()
      bossCleared = false
      dungeonModal.classList.add('hidden')
      void ensureElvengard()
      void ensureBgm('bgm_lorien')
      addChat(`[副本] 进入 ${info.dungeonId === 10000 ? '营救赛利亚' : '洛兰'}（难度 ${info.difficulty}，Boss @ ${info.bossX},${info.bossY}）`, true)
    },
    onStartMap: (room) => {
      curRoomX = room.x
      curRoomY = room.y
      curMapId = room.mapId
      bossCleared = false
      // Spawn REAL server-provided monsters from 0:29!
      monsters = room.monsters.map((m, i) => {
        const hpMax = (m.role === 3 ? 650 : 210) + m.level * 35
        return {
          objId: m.objId,
          monsterId: m.monsterId,
          level: m.level,
          role: m.role,
          x: 520 + (i % 4) * 115 + (Math.floor(i / 4) * 35),
          y: 350 + (i % 3) * 48,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          kbAccel: 0,
          facing: -1,
          hp: hpMax,
          hpMax,
          state: 'idle',
          animFrame: 0,
          animMs: 0,
          hitstunTicks: 0,
          hitstopTicks: 0,
          downTicks: 0,
          atkCooldown: 60 + i * 25,
        }
      })
      roomCleared = room.mode === 2 || monsters.length === 0
      if (roomCleared) clearedRooms.add(`${room.x},${room.y}`)
      core.reset()
      setScreen('dungeon')
      net.finishLoading()
      addChat(`[房间] (${room.x},${room.y}) mapId=${room.mapId} · 怪物数=${monsters.length}`, true)
    },
    onMonsterDie: (objId, dropCount) => {
      if (dropCount > 0) {
        selfGold += dropCount * 35
        addChat(`[掉落] 击杀怪物 #${objId}，掉落 ${dropCount} 件战利品！`, true)
        updateHudChrome()
      }
    },
    onBossDieRankReq: () => {
      bossCleared = true
      showBanner('🏆 地下城通关！点击「回赛利亚房间」或按 Space 返回', false, 0)
      addChat('[系统] Boss 已击败！地下城通关！', true)
    },
    onItems: (_items, gold) => {
      if (gold > 0) selfGold = gold
      updateHudChrome()
    },
  }

  // ---- Wire UI Events ----
  btnRefreshCh.addEventListener('click', () => void refreshChannels())

  btnLogin.addEventListener('click', async () => {
    await ensureAudio()
    const u = loginUser.value.trim()
    const p = loginPass.value
    if (!u || !p) {
      loginError.textContent = '请输入账号和密码'
      loginError.classList.remove('hidden')
      return
    }
    loginError.classList.add('hidden')
    pendingUserName = u
    pendingPass = p
    activePort = parseInt(loginChannel.value || '7101', 10) || 7101
    try {
      topStatus.textContent = `正在连接频道 ${activePort}…`
      await net.connectChannel(activePort)
      // Fallback: if server doesn't push 0:1 immediately, send login after 250ms
      setTimeout(() => {
        if (mode === 'login' && net.connected) net.login(pendingUserName, pendingPass)
      }, 250)
    } catch (e) {
      loginError.textContent = e instanceof Error ? e.message : String(e)
      loginError.classList.remove('hidden')
    }
  })

  btnRegister.addEventListener('click', async () => {
    const u = loginUser.value.trim()
    const p = loginPass.value
    if (!u || !p) {
      loginError.textContent = '请先输入要注册的账号和密码'
      loginError.classList.remove('hidden')
      return
    }
    try {
      const resp = await fetch('./api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p }),
      })
      const d = await resp.json()
      if (!resp.ok || d.error) throw new Error(d.error || `HTTP ${resp.status}`)
      loginError.classList.add('hidden')
      showBanner(`注册成功：${u}，请点击「登录游戏」`)
    } catch (e) {
      loginError.textContent = `注册失败：${e instanceof Error ? e.message : e}`
      loginError.classList.remove('hidden')
    }
  })

  loginPass.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnLogin.click()
  })

  btnOpenCreate.addEventListener('click', () => {
    createError.classList.add('hidden')
    createModal.classList.remove('hidden')
    createName.focus()
  })
  btnCreateCancel.addEventListener('click', () => createModal.classList.add('hidden'))
  btnCreateConfirm.addEventListener('click', () => {
    const nm = createName.value.trim()
    const job = parseInt(createJob.value, 10) || 0
    if (!nm) {
      createError.textContent = '请输入角色名'
      createError.classList.remove('hidden')
      return
    }
    createError.classList.add('hidden')
    net.createCharacter(job, nm)
  })
  btnDeleteChar.addEventListener('click', () => {
    if (roster.length === 0) return
    if (confirm(`确定要删除角色「${roster[selectedIdx].name}」吗？`)) {
      net.deleteCharacter(selectedIdx)
    }
  })
  btnEnterGame.addEventListener('click', () => {
    if (roster.length === 0) {
      charError.textContent = '请先创建角色'
      charError.classList.remove('hidden')
      return
    }
    charError.classList.add('hidden')
    net.selectCharacter(selectedIdx)
  })

  document.querySelectorAll('.dg-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.dg-card').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      selectedDungeonId = parseInt((btn as HTMLElement).dataset.dg || '1', 10)
    })
  })
  btnDgEnter.addEventListener('click', () => {
    dgError.classList.add('hidden')
    const diff = parseInt(dgDiff.value, 10) || 0
    net.startGame()
    setTimeout(() => net.selectDungeon(selectedDungeonId, diff, 0), 120)
  })
  btnDgCancel.addEventListener('click', () => {
    dungeonModal.classList.add('hidden')
    net.leaveDungeonSelect()
    canvas.focus()
  })

  const sendChatNow = () => {
    const txt = chatInput.value.trim()
    if (!txt) return
    net.sendChat(txt, 0)
    chatInput.value = ''
    canvas.focus()
  }
  btnChatSend.addEventListener('click', sendChatNow)
  chatInput.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') sendChatNow()
    if (e.key === 'Escape') { chatInput.blur(); canvas.focus() }
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (mode === 'town' || mode === 'dungeon') && document.activeElement !== chatInput) {
      chatInput.focus()
    }
  })

  btnAudio.addEventListener('click', () => { void ensureAudio(); canvas.focus() })
  btnHitbox.addEventListener('click', () => {
    showHitboxes = !showHitboxes
    btnHitbox.textContent = `判定框：${showHitboxes ? '开' : '关'}`
    btnHitbox.classList.toggle('active', showHitboxes)
    canvas.focus()
  })
  btnDiff.addEventListener('click', async () => {
    const names = ['01_move_dash_turn', '02_jump_air', '03_combo_buffer_cancel', '04_hit_hitstop_juggle']
    let total = 0
    for (const nm of names) {
      const resp = await fetch(`./golden/${nm}.jsonl`)
      if (!resp.ok) { showBanner(`缺少基准文件 ${nm}.jsonl`, true); return }
      const txt = await resp.text()
      const res = core.replayGolden(txt)
      if (!res.ok) { showBanner(`对拍失败 ${nm} @ 第 ${res.frame} 帧`, true); return }
      total += res.frames || 0
    }
    showBanner(`✓ Wasm 逐帧对拍全部通过：4 组用例共 ${total} 帧，0 误差！`)
    core.reset()
    canvas.focus()
  })
  btnToTown.addEventListener('click', () => {
    net.giveupDungeon()
    curDg = null
    monsters = []
    setScreen('town')
    net.sendChangeArea(1, 1, 480, 390, 5)
  })
  btnToChar.addEventListener('click', () => {
    net.returnToSelect()
    curDg = null
    monsters = []
    setScreen('charselect')
    net.getUserInfo(0, 2)
  })
  btnLogout.addEventListener('click', () => {
    net.close()
    curDg = null
    monsters = []
    peers.clear()
    setScreen('login')
  })

  canvas.addEventListener('pointerdown', () => {
    if (!audio.enabled) void ensureAudio()
    canvas.focus()
  })

  // Done loading preload packs -> open real Login screen!
  setProgress(1, '就绪！')
  overlayLoad.classList.add('hidden')
  setScreen('login')
  void refreshChannels()

  // ---- Helper: Portals per current Town / Dungeon Room ----
  const getActivePortals = (): Portal[] => {
    if (mode === 'town') {
      if (curVillage === 1 && curArea === 1) {
        return [
          { x: 410, y: 492, w: 140, h: 36, label: '→ 艾尔文防线 [Space]', action: () => net.sendChangeArea(1, 0, 520, 360, 5) },
          { x: 420, y: 310, w: 120, h: 60, label: '赛利亚 [Space]', action: () => openNpc('赛利亚', '欢迎来到赛利亚的房间！点击下方按钮可以直接出发前往洛兰或营救赛利亚教程副本，或者向下走出房间前往艾尔文防线。', [
            { label: '选择地下城', cls: 'btn gold', fn: () => { npcDialog.classList.add('hidden'); dialogOpen = false; dungeonModal.classList.remove('hidden') } },
            { label: '前往艾尔文防线', cls: 'btn primary', fn: () => { npcDialog.classList.add('hidden'); dialogOpen = false; net.sendChangeArea(1, 0, 520, 360, 5) } },
            { label: '关闭', cls: 'btn', fn: () => { npcDialog.classList.add('hidden'); dialogOpen = false; canvas.focus() } },
          ]) },
        ]
      }
      if (curVillage === 1 && curArea === 0) {
        return [
          { x: 460, y: 300, w: 110, h: 46, label: '↑ 赛利亚房间 [Space]', action: () => net.sendChangeArea(1, 1, 480, 420, 5) },
          { x: 1020, y: 360, w: 110, h: 90, label: '→ 格兰之森入口 [Space]', action: () => net.sendChangeArea(1, 2, 220, 400, 5) },
          { x: 60, y: 360, w: 100, h: 90, label: '← 赫顿玛尔 [Space]', action: () => net.sendChangeArea(2, 1, 860, 410, 5) },
          { x: 740, y: 310, w: 100, h: 70, label: '林纳斯 [Space]', action: () => openNpc('林纳斯', '艾尔文防线外就是格兰之森。向右走进入地下城入口，向左走前往赫顿玛尔！', [
            { label: '进入洛兰副本', cls: 'btn gold', fn: () => { npcDialog.classList.add('hidden'); dialogOpen = false; dungeonModal.classList.remove('hidden') } },
            { label: '关闭', cls: 'btn', fn: () => { npcDialog.classList.add('hidden'); dialogOpen = false; canvas.focus() } },
          ]) },
        ]
      }
      if (curVillage === 1 && curArea === 2) {
        return [
          { x: 60, y: 360, w: 100, h: 90, label: '← 艾尔文防线 [Space]', action: () => net.sendChangeArea(1, 0, 960, 400, 5) },
          { x: 950, y: 340, w: 150, h: 120, label: '⚔ 进入地下城 [Space]', action: () => { dungeonModal.classList.remove('hidden') } },
        ]
      }
      if (curVillage === 2) {
        return [
          { x: 1020, y: 360, w: 120, h: 90, label: '→ 艾尔文防线 [Space]', action: () => net.sendChangeArea(1, 0, 220, 400, 5) },
        ]
      }
    }
    if (mode === 'dungeon' && curDg) {
      if (bossCleared) {
        return [{ x: 460, y: 340, w: 180, h: 120, label: '🏆 通关回城 [Space]', action: () => btnToTown.click() }]
      }
      if (roomCleared) {
        const list: Portal[] = []
        const isTut = curDg.dungeonId === 10000
        if (isTut) {
          if (curRoomX < 4 && curRoomY === 1) list.push({ x: 1020, y: 350, w: 120, h: 100, label: `→ 房间(${curRoomX + 1},${curRoomY})`, action: () => net.moveRoom(curRoomX + 1, curRoomY) })
          if (curRoomX === 3 && curRoomY === 1) list.push({ x: 520, y: 300, w: 120, h: 50, label: '↑ Boss房(3,0)', action: () => net.moveRoom(3, 0) })
          if (curRoomX > 0 && curRoomY === 1) list.push({ x: 60, y: 350, w: 100, h: 100, label: `← 房间(${curRoomX - 1},${curRoomY})`, action: () => net.moveRoom(curRoomX - 1, curRoomY) })
        } else {
          if (curRoomX < 1) list.push({ x: 1020, y: 350, w: 120, h: 100, label: `→ 房间(${curRoomX + 1},${curRoomY})`, action: () => net.moveRoom(curRoomX + 1, curRoomY) })
          if (curRoomX > 0) list.push({ x: 60, y: 350, w: 100, h: 100, label: `← 房间(${curRoomX - 1},${curRoomY})`, action: () => net.moveRoom(curRoomX - 1, curRoomY) })
          if (curRoomY < 2) list.push({ x: 520, y: 470, w: 120, h: 45, label: `↓ 房间(${curRoomX},${curRoomY + 1})`, action: () => net.moveRoom(curRoomX, curRoomY + 1) })
          if (curRoomY > 0) list.push({ x: 520, y: 300, w: 120, h: 45, label: `↑ 房间(${curRoomX},${curRoomY - 1})`, action: () => net.moveRoom(curRoomX, curRoomY - 1) })
        }
        return list
      }
    }
    return []
  }

  const openNpc = (name: string, text: string, actions: { label: string; cls: string; fn: () => void }[]) => {
    npcName.textContent = name
    npcText.textContent = text
    npcActions.innerHTML = ''
    for (const a of actions) {
      const b = document.createElement('button')
      b.className = a.cls
      b.textContent = a.label
      b.onclick = a.fn
      npcActions.appendChild(b)
    }
    npcDialog.classList.remove('hidden')
    dialogOpen = true
  }

  // ---- Drawing Helpers ----
  const drawAtlasFrame = (
    tex: GpuTexture, meta: AtlasMeta, key: string,
    ax: number, ay: number, az: number, facing: number,
    posX = 0, posY = 0, tr = 1, tg = 1, tb = 1, alpha = 1,
    blend: BlendMode = BlendMode.Normal,
  ) => {
    const f = meta.frames[key]
    if (!f) return
    const offX = posX + f.kx
    const offY = posY + f.ky
    const drawX = facing >= 0 ? ax - camX + offX : ax - camX - offX - f.w
    const drawY = ay - az + offY
    renderer.drawSprite(tex, f.x, f.y, f.w, f.h, drawX, drawY, f.w, f.h, facing < 0, tr, tg, tb, alpha, blend)
  }

  const drawCharacter = (
    job: number, animName: string, animFrame: number, spriteIdxFallback: number,
    x: number, y: number, z: number, facing: number, posX = 0, posY = 0,
    alpha = 1,
  ) => {
    const useGunner = job === 2 && gnTex && gnMeta && coreData.gunner
    const tex = useGunner ? gnTex! : smTex
    const meta = useGunner ? gnMeta! : smMeta
    let sprIdx = spriteIdxFallback
    let ox = posX, oy = posY
    if (useGunner) {
      const mapped = coreData.gunner!.animations[animName] || coreData.gunner!.animations['stay']
      if (mapped && mapped.frames.length > 0) {
        const fr = mapped.frames[animFrame % mapped.frames.length]
        sprIdx = fr.sprite_index
        ox = fr.pos_x
        oy = fr.pos_y
      }
    }
    renderer.drawRect(x - camX - 24, y - 4, 48, 10, 0, 0, 0, 0.35 * alpha)
    for (const layer of CHAR_LAYERS) {
      drawAtlasFrame(tex, meta, `${layer}:${sprIdx}`, x, y, z, facing, ox, oy, 1, 1, 1, alpha)
    }
  }

  const drawScene = () => {
    const targetCam = Math.max(0, Math.min(1200 - renderer.logicalW, snap.player.xf - renderer.logicalW * 0.42))
    camX += (targetCam - camX) * 0.16

    // Background per current area
    if (mode === 'town' && curVillage === 1 && curArea === 1) {
      // Seria's Room (centered full-width real A12 gateback.img / gate.img / gatestorage.img!)
      camX = 0
      const gb = seriaMeta.frames['gateback:0']
      const g = seriaMeta.frames['gate:0']
      const roomW = g ? g.w : 800
      const roomX = Math.floor((renderer.logicalW - roomW) / 2)
      // Fill outer side margins seamlessly with matching warm purple wall tone
      renderer.drawRect(0, 0, renderer.logicalW, renderer.logicalH, 0.16, 0.12, 0.24, 1)
      if (gb) renderer.drawSprite(seriaTex, gb.x, gb.y, gb.w, gb.h, roomX, 0, renderer.logicalW - roomX * 2, renderer.logicalH)
      if (g) {
        const scale = Math.max(renderer.logicalW / g.w, 1)
        const dw = Math.round(g.w * scale)
        const dh = Math.round(g.h * scale)
        const dx = Math.floor((renderer.logicalW - dw) / 2)
        const dy = Math.floor((renderer.logicalH - dh) / 2) - 8
        renderer.drawSprite(seriaTex, g.x, g.y, g.w, g.h, dx, dy, dw, dh)
      }
      const gs = seriaMeta.frames['gatestorage:0']
      if (gs) renderer.drawSprite(seriaTex, gs.x, gs.y, gs.w, gs.h, 668, 308, gs.w, gs.h)
      // Animated Seria NPC!
      drawAtlasFrame(npcTex, npcMeta, `seria:${npcSeriaFrame % 8}`, 480, 326, 0, 1, -28, -98)
    } else if (mode === 'town' && curVillage === 2 && hmTex && hmMeta) {
      // Hendon Myre (real A12 hmfar01 / hmmid01 / hmwall / basilica01 / hmtile / barrels!)
      for (let i = 0; i < 12; i++) {
        const t = i / 11
        renderer.drawRect(0, i * 25, renderer.logicalW, 26, 0.36 + t * 0.28, 0.54 + t * 0.24, 0.76 + t * 0.14, 1)
      }
      const far = hmMeta.frames['hmfar01:0']
      if (far) for (let x = -Math.floor((camX * 0.25) % far.w); x < renderer.logicalW; x += far.w) renderer.drawSprite(hmTex, far.x, far.y, far.w, far.h, x, 300 - far.h - 32, far.w, far.h)
      const mid = hmMeta.frames['hmmid01:0']
      if (mid) for (let x = -Math.floor((camX * 0.45) % mid.w); x < renderer.logicalW; x += mid.w) renderer.drawSprite(hmTex, mid.x, mid.y, mid.w, mid.h, x, 300 - mid.h + 10, mid.w, mid.h)
      const wall = hmMeta.frames['hmwall:0']
      if (wall) for (let x = -Math.floor(camX % wall.w); x < renderer.logicalW; x += wall.w) renderer.drawSprite(hmTex, wall.x, wall.y, wall.w, wall.h, x, 300 - wall.h + 8, wall.w, wall.h)
      const bas = hmMeta.frames['basilica01:0']
      if (bas) renderer.drawSprite(hmTex, bas.x, bas.y, bas.w, bas.h, 300 - camX, 300 - bas.h + 10, bas.w, bas.h)
      const tile = hmMeta.frames['hmtile:0']
      if (tile) for (let x = -Math.floor(camX % tile.w); x < renderer.logicalW; x += tile.w) renderer.drawSprite(hmTex, tile.x, tile.y, tile.w, tile.h, x, 290, tile.w, Math.max(tile.h, 250))
      const br = hmMeta.frames['barrels:0']
      if (br) renderer.drawSprite(hmTex, br.x, br.y, br.w, br.h, 810 - camX, 306 - br.h + 18, br.w, br.h)
    } else if (elvTex && elvMeta) {
      // Elvengard / Dungeon Gate / Lorien (real A12 Gran Flores 00far0/mid0/tile OR 01far1/mid1/tile00!)
      const isDungeon = mode === 'dungeon' || (mode === 'town' && curArea === 2)
      for (let i = 0; i < 12; i++) {
        const t = i / 11
        if (isDungeon) renderer.drawRect(0, i * 25, renderer.logicalW, 26, 0.14 + t * 0.14, 0.25 + t * 0.18, 0.22 + t * 0.14, 1)
        else renderer.drawRect(0, i * 25, renderer.logicalW, 26, 0.34 + t * 0.26, 0.56 + t * 0.22, 0.72 + t * 0.12, 1)
      }
      const farKey = isDungeon ? '01far1:0' : '00far0:0'
      const midKey = isDungeon ? '01mid1:0' : '00mid0:0'
      const tileKey = isDungeon ? '01tile00:0' : '00tile:0'
      const far = elvMeta.frames[farKey]
      if (far) for (let x = -Math.floor((camX * 0.25) % far.w); x < renderer.logicalW; x += far.w) renderer.drawSprite(elvTex, far.x, far.y, far.w, far.h, x, 300 - far.h + 8, far.w, far.h)
      const mid = elvMeta.frames[midKey]
      if (mid) for (let x = -Math.floor((camX * 0.5) % mid.w); x < renderer.logicalW; x += mid.w) renderer.drawSprite(elvTex, mid.x, mid.y, mid.w, mid.h, x, 300 - mid.h + 22, mid.w, mid.h)
      const tile = elvMeta.frames[tileKey] || elvMeta.frames['00tile:0']
      if (tile) for (let x = -Math.floor(camX % tile.w); x < renderer.logicalW; x += tile.w) renderer.drawSprite(elvTex, tile.x, tile.y, tile.w, tile.h, x, 290, tile.w, 250)
      if (!isDungeon) {
        const sg = elvMeta.frames['elvensgate:0']
        if (sg) renderer.drawSprite(elvTex, sg.x, sg.y, sg.w, sg.h, 460 - camX, 292 - sg.h + 30, sg.w, sg.h)
        const tr = elvMeta.frames['granfloristree01:0']
        if (tr) renderer.drawSprite(elvTex, tr.x, tr.y, tr.w, tr.h, 240 - camX, 295 - tr.h + 24, tr.w, tr.h)
        // Animated Linus NPC!
        drawAtlasFrame(npcTex, npcMeta, `linus:${npcLinusFrame % 12}`, 780, 326, 0, 1, -28, -98)
      } else {
        const gate = elvMeta.frames['granflorissidegate01:0']
        if (gate) renderer.drawSprite(elvTex, gate.x, gate.y, gate.w, gate.h, 1020 - camX, 340 - gate.h / 2, gate.w, gate.h)
        const tr = elvMeta.frames['granfloristree02:0']
        if (tr) renderer.drawSprite(elvTex, tr.x, tr.y, tr.w, tr.h, 280 - camX, 295 - tr.h + 24, tr.w, tr.h)
      }
    }

    // Draw subtle glowing floor portal indicators (only bright when player is nearby)
    const pulse = 0.08 + 0.07 * Math.sin(performance.now() / 240)
    for (const p of getActivePortals()) {
      const px = p.x - camX
      const near = snap.player.xf >= p.x - 30 && snap.player.xf <= p.x + p.w + 30 &&
                   snap.player.yf >= p.y - 30 && snap.player.yf <= p.y + p.h + 30
      if (mode === 'town' && p.label.includes('赛利亚') && !near) continue
      if (mode === 'town' && p.label.includes('林纳斯') && !near) continue
      const padH = 12
      const padY = p.y + p.h * 0.5 - padH
      renderer.drawRect(px, padY, p.w, padH, near ? 0.96 : 0.35, near ? 0.78 : 0.88, near ? 0.28 : 0.55, near ? pulse + 0.26 : pulse)
    }

    // Y-sorted render list (player, peers, monsters)
    const drawables: { y: number; fn: () => void }[] = []

    // Other online players in same town area!
    for (const peer of peers.values()) {
      drawables.push({
        y: peer.y,
        fn: () => drawCharacter(peer.job ?? 0, 'stay', 0, 90, peer.x, peer.y, 0, peer.dir === 1 ? -1 : 1, 0, 0, 0.92),
      })
    }

    // Self player (exact Wasm physics state!)
    drawables.push({
      y: snap.player.yf,
      fn: () => drawCharacter(selfJob, snap.player.anim, snap.player.anim_frame, snap.player.sprite_idx, snap.player.xf, snap.player.yf, snap.player.zf, snap.player.facing, snap.player.pos_x, snap.player.pos_y, 1),
    })

    // Live server-synced dungeon monsters!
    if (mode === 'dungeon') {
      for (const m of monsters) {
        if (m.state === 'dead') continue
        drawables.push({
          y: m.y,
          fn: () => {
            const animName = m.state === 'hit' ? 'damage1' : m.state === 'down' ? 'down' : m.state === 'move' ? 'move' : m.state === 'attack' ? 'attack1' : 'stay'
            const ani = coreData.goblin.animations[animName] || coreData.goblin.animations['stay']
            const fr = ani.frames[m.animFrame % ani.frames.length]
            renderer.drawRect(m.x - camX - 22, m.y - 4, 44, 9, 0, 0, 0, 0.35)
            const tintG = m.state === 'hit' ? 0.45 : m.role === 3 ? 0.55 : 1
            const tintB = m.state === 'hit' ? 0.45 : m.role === 3 ? 0.45 : 1
            drawAtlasFrame(gobTex, gobMeta, `goblin:${fr.sprite_index}`, m.x, m.y, m.z, m.facing, fr.pos_x, fr.pos_y, 1, tintG, tintB, 1)
            // Monster HP bar
            const bw = m.role === 3 ? 64 : 44
            renderer.drawRect(m.x - camX - bw / 2, m.y - m.z - 84, bw, 6, 0.1, 0.1, 0.1, 0.8)
            renderer.drawRect(m.x - camX - bw / 2 + 1, m.y - m.z - 83, (bw - 2) * Math.max(0, m.hp / m.hpMax), 4, m.role === 3 ? 1.0 : 0.9, m.role === 3 ? 0.3 : 0.18, 0.15, 1)
          },
        })
      }
    }

    drawables.sort((a, b) => a.y - b.y)
    for (const d of drawables) d.fn()

    // Additive hit sparks
    for (const sp of sparks) {
      const a = Math.max(0, sp.ttl / 10)
      renderer.drawRect(sp.x - camX - 18 * a, sp.y - sp.z - 18 * a, 36 * a, 36 * a, 1, 0.86, 0.35, 0.9 * a, BlendMode.Additive)
    }

    // Debug hitboxes
    if (showHitboxes) {
      const hb = snap.player.active_hitbox
      if (hb) renderer.drawRect(hb.x - camX, hb.y - hb.z - hb.d, hb.w, hb.d, 1, 0.18, 0.18, 0.42, BlendMode.Additive)
      const hurt = snap.player.hurtbox
      renderer.drawRect(hurt.x - camX, hurt.y - hurt.z - hurt.d, hurt.w, hurt.d, 0.15, 0.65, 1, 0.25)
    }
  }

  // ---- Dungeon Combat & Monster AI Step (60Hz fixed!) ----
  const stepDungeonMonsters = () => {
    const dt = 1 / 60
    const p = snap.player
    const hb = p.active_hitbox
    const attacking = p.state_id >= 4 && p.state_id <= 6 && hb != null
    if (!attacking) prevAttackHit = false

    for (const m of monsters) {
      if (m.state === 'dead') continue
      if (m.hitstopTicks > 0) { m.hitstopTicks--; continue }

      // Player hitbox vs monster hurtbox!
      if (attacking && !prevAttackHit && m.state !== 'down') {
        const mh = { x: m.x - 24, y: m.y - 18, z: m.z, w: 48, h: 36, d: 80 }
        const hit = hb!.x < mh.x + mh.w && hb!.x + hb!.w > mh.x &&
                    hb!.y < mh.y + mh.h && hb!.y + hb!.h > mh.y &&
                    hb!.z < mh.z + mh.d && hb!.z + hb!.d > mh.z
        if (hit) {
          prevAttackHit = true
          const isFinish = p.state_id === 6
          const dmg = (isFinish ? 155 : p.state_id === 5 ? 105 : 85) + Math.floor(selfLevel * 8 + Math.random() * 18)
          m.hp -= dmg
          m.hitstopTicks = isFinish ? 7 : 4
          m.facing = -p.facing
          const hitDelayMs = Math.max(30, Math.floor((HIT_DELAY_MAX_MS * (HIT_RECOVERY_MAX - coreData.goblin.hitRecovery)) / HIT_RECOVERY_MAX))
          m.hitstunTicks = Math.ceil(hitDelayMs / FIXED_DT_MS)
          const push = isFinish ? 145 : 108
          m.vx = p.facing * push
          m.kbAccel = Math.trunc(m.vx) * -1000 / hitDelayMs
          if (isFinish) { m.vz = 420; m.state = 'hit' }
          else m.state = 'hit'
          m.animFrame = 0; m.animMs = 0
          sparks.push({ x: m.x, y: m.y, z: m.z + 40, ttl: 10 })
          floats.push({ x: m.x, y: m.y, z: m.z + 75, text: `-${dmg}`, color: '#ffde59', ttl: 40 })
          audio.playSfx(isFinish ? 'kata_hit_02.wav' : 'kata_hit_01.wav')
          if (m.hp <= 0) {
            m.state = 'dead'
            m.hp = 0
            drops.push({ x: m.x, y: m.y, z: 0, label: '金币', ttl: 180 })
            net.reportDieMonster(m.objId, selfActorId)
            addChat(`[战斗] 击败 Lv.${m.level} ${m.role === 3 ? 'Boss哥布林' : '哥布林'}（#${m.objId}）！`, true)
          }
          continue
        }
      }

      if (m.state === 'hit') {
        m.x += m.vx * dt
        if (m.z > 0 || m.vz !== 0) {
          m.vz -= EXE_GRAVITY * dt
          m.z += m.vz * dt
          if (m.z <= 0) {
            m.z = 0; m.vz = 0; m.state = 'down'; m.downTicks = 42
          }
        } else {
          const prevS = m.vx >= 0
          m.vx += m.kbAccel * dt
          if ((m.vx >= 0) !== prevS) { m.vx = 0; m.kbAccel = 0 }
          m.hitstunTicks--
          if (m.hitstunTicks <= 0) { m.vx = 0; m.state = 'idle' }
        }
      } else if (m.state === 'down') {
        m.x += m.vx * dt
        m.vx *= 0.82
        m.downTicks--
        if (m.downTicks <= 0) { m.vx = 0; m.state = 'idle' }
      } else {
        // Simple real chase AI
        const dx = p.xf - m.x
        const dy = p.yf - m.y
        const dist = Math.hypot(dx, dy)
        m.facing = dx >= 0 ? 1 : -1
        if (m.atkCooldown > 0) m.atkCooldown--
        if (dist > 56 && dist < 480) {
          m.state = 'move'
          const sp = m.role === 3 ? 72 : 54
          m.x += (dx / dist) * sp * dt
          m.y += (dy / dist) * (sp * 0.72) * dt
        } else if (dist <= 56 && m.atkCooldown <= 0) {
          m.state = 'attack'
          m.atkCooldown = 95
          const edmg = 6 + m.level * 2
          selfHp = Math.max(1, selfHp - edmg)
          audio.playSfx('sm_dmg_01.wav', 0.7)
          floats.push({ x: p.xf, y: p.yf, z: p.zf + 75, text: `-${edmg}`, color: '#ff6b6b', ttl: 36 })
          updateHudChrome()
        } else {
          m.state = 'idle'
        }
      }

      // Advance monster anim
      const aname = m.state === 'hit' ? 'damage1' : m.state === 'down' ? 'down' : m.state === 'move' ? 'move' : m.state === 'attack' ? 'attack1' : 'stay'
      const ani = coreData.goblin.animations[aname] || coreData.goblin.animations['stay']
      m.animMs += FIXED_DT_MS
      const dl = Math.max(60, ani.frames[m.animFrame % ani.frames.length].delay_ms || 120)
      if (m.animMs >= dl) {
        m.animMs -= dl
        m.animFrame = (m.animFrame + 1) % ani.frames.length
      }
      m.x = Math.max(70, Math.min(1120, m.x))
      m.y = Math.max(305, Math.min(505, m.y))
    }

    const alive = monsters.filter((m) => m.state !== 'dead').length
    if (!roomCleared && alive === 0 && monsters.length > 0) {
      roomCleared = true
      clearedRooms.add(`${curRoomX},${curRoomY}`)
      showBanner('房间已清理！绿色传送门已开启')
      addChat('[副本] 房间清理完成！走入传送门按 Space 切换房间', true)
      updateHudChrome()
    }
  }

  // ---- Main 60Hz Fixed-Timestep Loop ----
  let snap = JSON.parse(core.snapshot()) as SimSnapshot
  let accumulator = 0
  let lastTime = performance.now()
  let fpsFrames = 0
  let fpsAccum = 0
  let fps = 60

  const loop = (now: number) => {
    const dtMs = Math.min(100, now - lastTime)
    lastTime = now
    accumulator += dtMs
    fpsAccum += dtMs
    fpsFrames++
    if (fpsAccum >= 500) {
      fps = Math.round((fpsFrames * 1000) / fpsAccum)
      fpsFrames = 0
      fpsAccum = 0
    }

    let steps = 0
    while (accumulator >= FIXED_DT_MS && steps < MAX_CATCHUP_STEPS) {
      accumulator -= FIXED_DT_MS
      steps++
      npcMs += FIXED_DT_MS
      if (npcMs >= 180) {
        npcMs = 0
        npcTick++
        npcSeriaFrame = npcTick % 8
        npcLinusFrame = npcTick % 12
      }

      if ((mode === 'town' || mode === 'dungeon') && !dialogOpen && dungeonModal.classList.contains('hidden')) {
        const typing = document.activeElement === chatInput
        const mask = typing ? 0 : input.sample()
        const raw = core.step(mask)
        if (raw) snap = JSON.parse(raw) as SimSnapshot
        if (snap.events) {
          for (const ev of snap.events) {
            if (ev.kind === 'sfx') audio.playSfx(ev.name)
          }
        }
        if (mode === 'dungeon') stepDungeonMonsters()

        // Space interaction with NPCs / Portals
        const spaceNow = !typing && input.isDown('Space')
        if (spaceNow && !prevSpace) {
          for (const pr of getActivePortals()) {
            if (snap.player.xf >= pr.x - 35 && snap.player.xf <= pr.x + pr.w + 35 &&
                snap.player.yf >= pr.y - 35 && snap.player.yf <= pr.y + pr.h + 35) {
              pr.action()
              break
            }
          }
        }
        prevSpace = spaceNow

        // Throttled real position sync to server (1:37 SET_USER_POSITION)
        if (mode === 'town' && now - lastPosSyncMs > 180) {
          const rx = Math.round(snap.player.xf)
          const ry = Math.round(snap.player.yf)
          if (Math.abs(rx - lastSyncedX) >= 3 || Math.abs(ry - lastSyncedY) >= 3) {
            lastSyncedX = rx; lastSyncedY = ry; lastPosSyncMs = now
            net.sendTownMove(rx, ry, snap.player.facing >= 0 ? 5 : 1, Math.hypot(snap.player.vx, snap.player.vy))
          }
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) if (--sparks[i].ttl <= 0) sparks.splice(i, 1)
      for (let i = floats.length - 1; i >= 0; i--) { floats[i].z += 1.2; if (--floats[i].ttl <= 0) floats.splice(i, 1) }
      for (let i = drops.length - 1; i >= 0; i--) if (--drops[i].ttl <= 0) drops.splice(i, 1)
    }

    renderer.begin(0.05, 0.06, 0.09)
    if (mode === 'town' || mode === 'dungeon') drawScene()
    renderer.end()

    if (mode === 'town' || mode === 'dungeon') {
      const aliveCount = monsters.filter((m) => m.state !== 'dead').length
      const nearPortal = getActivePortals().find((pr) =>
        snap.player.xf >= pr.x - 35 && snap.player.xf <= pr.x + pr.w + 35 &&
        snap.player.yf >= pr.y - 35 && snap.player.yf <= pr.y + pr.h + 35,
      )
      hudLeft.textContent =
        `FPS ${fps} | DC ${renderer.drawCalls} | Spr ${renderer.spriteCount}\n` +
        `位置 (${snap.player.xf.toFixed(0)}, ${snap.player.yf.toFixed(0)}, z=${snap.player.zf.toFixed(0)}) | ${snap.player.state}\n` +
        (mode === 'dungeon' ? `怪物剩余: ${aliveCount}/${monsters.length} | mapId=${curMapId}` : `同图在线: ${peers.size + 1} | 频道 ${activePort}`) +
        (nearPortal ? `\n▶ 按 Space: ${nearPortal.label}` : '')
      hudRight.textContent =
        `OPFS 命中 ${loader.cacheHits} | 网络 ${loader.networkFetches} | ${(loader.loadedBytes / 1048576).toFixed(2)} MB\n` +
        `音效: ${audio.enabled ? 'WebAudio ON' : '点击激活'} | 核心: Wasm 60Hz\n` +
        `服务端: ${net.connected ? 'TCP 已连接' : '离线'}`
    }

    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

boot().catch((err) => {
  const lt = document.getElementById('load-text')
  if (lt) lt.textContent = `启动失败：${err instanceof Error ? err.message : String(err)}`
  console.error(err)
})
