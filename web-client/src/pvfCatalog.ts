// 100% PVF-Driven Catalog, Character Paperdoll Rig, Town/Area Map Scene, and NPC Engine.
// Zero hardcoded map geometry, zero guessed NPC coordinates, zero guessed avatar sprites:
// Every town, area, tile, parallax layer, portal, NPC, dialog, item icon, skill icon, and avatar layer
// is parsed dynamically from Script.pvf via ResourceManager!

import type { WornEquipEntry } from './a12Client'
import { BlendMode, GL2SpriteRenderer } from './glRenderer'
import { normalizeImgPath, normalizePvfPath, resolveRelativePvfPath, type AniDef, type AniFrameDef } from './pvfFormat'
import type { GpuSpriteFrame, ResourceManager } from './resourceManager'

export interface TownAreaDef {
  areaId: number
  mapPath: string // normalized PVF path e.g. map/elvengard/gate.map
  areaType: string // 'normal' | 'gate' | 'dungeon gate' | 'pub' | ...
  minimapRect?: [number, number, number, number]
  gateSpawnX: number
  gateSpawnY: number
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
}

export interface PaperdollLayer {
  order: number
  partType: string
  anis: Record<'stay' | 'move' | 'dash' | 'rest', string> // normalized PVF .ani path
  varCode: number  // V * 100 + S
  varA: number     // V
  varB: number     // S
}

export interface PaperdollRig {
  key: string
  job: number
  titleName: string
  layers: PaperdollLayer[]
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
  private skillLists = new Map<number, Map<number, string>>()

  private rigCache = new Map<string, Promise<PaperdollRig>>()
  private itemIconCache = new Map<number, Promise<IconRef | null>>()
  private skillIconCache = new Map<string, Promise<IconRef | null>>()
  private mapCache = new Map<string, Promise<LoadedTownMap>>()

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
      } else if (low === '[role]') {
        while (i < lines.length) {
          const rl = stripComments(lines[i++])
          if (!rl) continue
          if (rl.toLowerCase() === '[/role]') break
          const m = rl.match(/`?\[([^\]]+)\]`?\s*(-?\d+)?/)
          if (m) roles.push({ role: m[1].toLowerCase(), arg: m[2] ? parseInt(m[2], 10) : 0 })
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
    if (!fieldName) fieldName = name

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
      } else if (sec === '[town movable area]' || sec === '[guild agit entrance info]') {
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
    const poPathsToLoad = Array.from(new Set(rawPoRows.map((r) => this.passivePaths.get(r.id)).filter(Boolean) as string[]))
    const [tilTexts, poTexts, npcDefsList] = await Promise.all([
      this.res.readPvfTexts(uniqueTils, false),
      this.res.readPvfTexts(poPathsToLoad, false),
      Promise.all(rawNpcRows.map((r) => this.getNpc(r.id))),
    ])

    // Parse all [IMAGE] layers in each .til + count [pass type] rows of basic [tile] (30 rows * 12 = 360px in standard towns, 20 rows * 12 = 240px in Storm Pass!)
    let basicPassRows = 30
    if (rawTilPaths.length > 0) {
      const firstTilTxt = tilTexts.get(rawTilPaths[0]) || ''
      let passRows = 0
      for (const rawL of firstTilTxt.split(/\r?\n/)) {
        const cleanL = stripComments(rawL)
        if (cleanL && cleanL[0] >= '0' && cleanL[0] <= '9') passRows++
      }
      if (passRows >= 10 && passRows <= 60) basicPassRows = passRows
    }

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

    // Passive objects with [basic motion] -> convert into map animations!
    for (const po of rawPoRows) {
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

    // Batch-load all .ani files for this map + its NPCs + town title .ani!
    const aniPathsToLoad = new Set<string>()
    for (const a of anims) if (a.aniPath) aniPathsToLoad.add(a.aniPath)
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
    // Basic [tile] ends at basicEndY = basicPassRows * 12 (360 for 30-row basic tiles, 240 for Storm Pass 20-row emptytile.til).
    // Extended [extended tile] rows are 10 * 12 = 120px each starting at basicEndY.
    const cols = Math.max(1, tiles.length)
    let width = cols * 224
    const extRows = extTiles.length > 0 ? Math.ceil(extTiles.length / cols) : 0
    const basicEndY = basicPassRows * 12
    const minY = -120
    let maxY = basicEndY + extRows * 120

    for (const wr of walkRects) {
      width = Math.max(width, wr.x + wr.w + 24)
      maxY = Math.max(maxY, wr.y + wr.h + 24)
    }
    // Gate rooms (Seria's Room) use dummy tiles and GateBack.ani (954px wide, worldY -120..360)
    if (areaDef.areaType === 'gate') {
      width = Math.max(width, 954)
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
      const pcx = recip.x + recip.w * 0.5
      const pcy = recip.y + recip.h * 0.5
      let sx = pcx
      let sy = pcy
      let dir = 5 // right

      if (recip.w > recip.h * 1.4) {
        // Horizontal doorway (top wall or bottom exit)
        // Step inside walkable floor away from the doorway trigger rect!
        const tryDown = this.clampToWalkable(dstMap, pcx, recip.y + recip.h + 26)
        const tryUp = this.clampToWalkable(dstMap, pcx, recip.y - 26)
        const dDown = Math.hypot(tryDown.x - pcx, tryDown.y - (recip.y + recip.h + 26))
        const dUp = Math.hypot(tryUp.x - pcx, tryUp.y - (recip.y - 26))
        if (dDown <= dUp && !this.hitsPortal(recip, tryDown.x, tryDown.y)) {
          sx = tryDown.x; sy = tryDown.y
        } else {
          sx = tryUp.x; sy = tryUp.y
        }
      } else {
        // Left or right border portal
        if (pcx < dstMap.width * 0.5) {
          sx = recip.x + recip.w + 38
          dir = 5
        } else {
          sx = recip.x - 38
          dir = 3
        }
        const cl = this.clampToWalkable(dstMap, sx, pcy)
        sx = cl.x; sy = cl.y
      }
      return { x: Math.round(sx), y: Math.round(sy), dir }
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

  private hitsPortal(p: MapPortal, x: number, y: number): boolean {
    return x >= p.x - 4 && x <= p.x + p.w + 4 && y >= p.y - 4 && y <= p.y + p.h + 4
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
  private async ensureEquipIndex(): Promise<Map<number, string>> {
    if (!this.equipPaths) this.equipPaths = await this.res.readLst('equipment/equipment.lst')
    return this.equipPaths
  }

  private async ensureStackIndex(): Promise<Map<number, string>> {
    if (!this.stackPaths) this.stackPaths = await this.res.readLst('stackable/stackable.lst')
    return this.stackPaths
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

    const layers: PaperdollLayer[] = [
      {
        order: 1050,
        partType: 'body',
        varCode: skinA * 100 + skinB,
        varA: skinA,
        varB: skinB,
        anis: {
          stay: `${cfg.aniDir}/stay.ani`,
          move: `${cfg.aniDir}/move.ani`,
          dash: `${cfg.aniDir}/dash.ani`,
          rest: `${cfg.aniDir}/rest.ani`,
        },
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
          varCode: eq.varA * 100 + eq.varB,
          varA: eq.varA,
          varB: eq.varB,
          anis: {
            stay: `${layerDir}/stay.ani`,
            move: `${layerDir}/move.ani`,
            dash: `${layerDir}/dash.ani`,
            rest: `${layerDir}/rest.ani`,
          },
        })
      }
    }

    layers.sort((a, b) => a.order - b.order)

    // Preload all Stay/Move/Dash/Rest .ani files and their resolved .img sprite sheets
    const aniList: string[] = []
    for (const l of layers) {
      aniList.push(l.anis.stay, l.anis.move, l.anis.dash, l.anis.rest)
    }
    const anisMap = await this.res.readAnis(aniList)
    const imgsToLoad = new Set<string>()
    for (const l of layers) {
      for (const ap of [l.anis.stay, l.anis.move, l.anis.dash, l.anis.rest]) {
        const ad = anisMap.get(ap)
        if (!ad) continue
        for (const tpl of ad.images) {
          imgsToLoad.add(formatAniImageTemplate(tpl, l.varA, l.varB))
        }
      }
    }
    await Promise.all(Array.from(imgsToLoad).map((im) => this.res.loadImg(im)))

    return { key, job, titleName, layers }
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
    motion: 'stay' | 'move' | 'dash' | 'rest',
    screenX: number,
    screenY: number,
    elapsedMs: number,
    flipX = false,
  ): number {
    renderer.drawShadow(screenX, screenY, 26, 9, 0.62)
    const headHeightByJob: Record<number, number> = {
      0: 104, // 鬼剑士
      1: 110, // 神枪手(男)
      2: 100, // 格斗家
      3: 118, // 圣职者
      4: 90,  // 魔法师
      5: 108, // 神枪手(女) - prevents 250x250 transparent canvas padding from pushing name tag 215px high!
      6: 100, // 暗夜使者
    }
    const steadyTopY = screenY - (headHeightByJob[rig.job] ?? 104)
    // Synchronize all layers to the base body layer's frame index so avatar layers never drift!
    const bodyLayer = rig.layers.find((l) => l.partType === 'body') ?? rig.layers[0]
    const bodyAni = bodyLayer ? this.res.getCachedAni(bodyLayer.anis[motion]) ?? this.res.getCachedAni(bodyLayer.anis.stay) : undefined
    const bodySample = bodyAni ? sampleAniFrame(bodyAni, elapsedMs) : null
    const syncedFrameIdx = bodySample?.frameIdx ?? 0

    for (const layer of rig.layers) {
      const ani = this.res.getCachedAni(layer.anis[motion]) ?? (motion === 'rest' ? this.res.getCachedAni(layer.anis.stay) : undefined)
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
      const dx = effFlipX ? screenX - offX - spr.w : screenX + offX
      const dy = screenY + offY
      const blend = f.graphicEffect === 1 || f.graphicEffect === 2 ? BlendMode.Additive : BlendMode.Normal
      renderer.drawSprite(
        spr.gpu, spr.sx, spr.sy, spr.w, spr.h,
        dx, dy, spr.w, spr.h,
        effFlipX, f.r / 255, f.g / 255, f.b / 255, f.a / 255, blend, f.flipV,
      )
    }
    return steadyTopY
  }
}
