// Main-thread Resource Manager:
// Coordinates Web Worker PVF/NPK/Audio streaming, deduplicates in-flight requests,
// uploads decoded NImgF frames into WebGL2 textures (packing small sprites into 2048x2048 GPU atlases
// for maximal sprite batching!), and exposes high-level PVF catalog queries.

import { GL2SpriteRenderer, type GpuTexture } from './glRenderer'
import { normalizeImgPath, normalizePvfPath, type AniDef, type DecodedImg } from './pvfFormat'

export interface GpuSpriteFrame {
  gpu: GpuTexture
  sx: number
  sy: number
  w: number
  h: number
  keyX: number
  keyY: number
  canvasW: number
  canvasH: number
}

export interface GpuImgSheet {
  path: string
  frames: Array<GpuSpriteFrame | null>
}

export interface WorkerStats {
  cacheHits: number
  networkRequests: number
  networkBytes: number
}

// Dynamic shelf atlas packer for sprites <= 512px so draw calls stay ultra-low
const ATLAS_SIZE = 2048
const MAX_PACKABLE_DIM = 512

class DynamicGpuAtlasPage {
  public gpu: GpuTexture
  private curX = 1
  private curY = 1
  private rowH = 0

  constructor(private renderer: GL2SpriteRenderer) {
    this.gpu = renderer.createEmptyAtlasTexture(ATLAS_SIZE, ATLAS_SIZE)
  }

  tryPack(w: number, h: number, rgba: Uint8Array): { sx: number; sy: number } | null {
    const pw = w + 2
    const ph = h + 2
    if (this.curX + pw > ATLAS_SIZE) {
      this.curX = 1
      this.curY += this.rowH
      this.rowH = 0
    }
    if (this.curY + ph > ATLAS_SIZE) return null
    const sx = this.curX
    const sy = this.curY
    this.renderer.uploadSubTexture(this.gpu, sx, sy, w, h, rgba)
    this.curX += pw
    if (ph > this.rowH) this.rowH = ph
    return { sx, sy }
  }
}

export class ResourceManager {
  private worker: Worker
  private nextId = 1
  private pending = new Map<
    number,
    {
      resolve: (v: any) => void
      reject: (e: Error) => void
      onProgress?: (pct: number, text: string) => void
    }
  >()

  private atlasPages: DynamicGpuAtlasPage[] = []
  private imgCache = new Map<string, GpuImgSheet>()
  private imgInflight = new Map<string, Promise<GpuImgSheet>>()
  private aniCache = new Map<string, AniDef>()
  private textCache = new Map<string, string>()
  private lstCache = new Map<string, Map<number, string>>()

  public stats: WorkerStats = { cacheHits: 0, networkRequests: 0, networkBytes: 0 }
  public manifestVersion = ''
  public pvfEntryCount = 0

  constructor(private renderer: GL2SpriteRenderer) {
    this.worker = new Worker(new URL('./pvfWorker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data
      const entry = this.pending.get(data.id)
      if (!entry) return
      if (data.progress) {
        entry.onProgress?.(data.pct, data.text)
        return
      }
      this.pending.delete(data.id)
      if (data.stats) this.stats = data.stats
      if (data.ok) entry.resolve(data)
      else entry.reject(new Error(data.error || 'Worker request failed'))
    }
  }

  private call(op: string, payload: Record<string, unknown> = {}, onProgress?: (pct: number, text: string) => void): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject, onProgress })
      this.worker.postMessage({ id, op, ...payload })
    })
  }

  async init(onProgress?: (pct: number, text: string) => void): Promise<void> {
    const res = await this.call('init', {}, onProgress)
    this.manifestVersion = res.result.manifestVersion
    this.pvfEntryCount = res.result.pvfEntries
  }

  async pvfListDir(prefix: string): Promise<string[]> {
    const res = await this.call('pvfListDir', { prefix })
    return res.files as string[]
  }

  async readPvfTexts(paths: string[], resolveLinks = true): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    const missing: string[] = []
    for (const p of paths) {
      const norm = normalizePvfPath(p)
      if (!norm) continue
      const key = `${resolveLinks ? '1' : '0'}:${norm}`
      const hit = this.textCache.get(key)
      if (hit !== undefined) out.set(norm, hit)
      else missing.push(norm)
    }
    if (missing.length > 0) {
      const res = await this.call('readPvfTexts', { paths: missing, resolveLinks })
      const texts = res.texts as Record<string, string>
      for (const [norm, txt] of Object.entries(texts)) {
        this.textCache.set(`${resolveLinks ? '1' : '0'}:${norm}`, txt)
        out.set(norm, txt)
      }
    }
    return out
  }

  async readPvfText(path: string, resolveLinks = true): Promise<string | null> {
    const norm = normalizePvfPath(path)
    const m = await this.readPvfTexts([norm], resolveLinks)
    return m.get(norm) ?? null
  }

  async readLst(lstPath: string): Promise<Map<number, string>> {
    const norm = normalizePvfPath(lstPath)
    const hit = this.lstCache.get(norm)
    if (hit) return hit
    const txt = await this.readPvfText(norm, false)
    const map = new Map<number, string>()
    if (txt) {
      const slash = norm.lastIndexOf('/')
      const dir = slash >= 0 ? norm.slice(0, slash + 1) : ''
      const isRoot = norm === 'string.lst'
      for (const raw of txt.split(/\r?\n/)) {
        const line = raw.split('//')[0].trim()
        if (!line || line.startsWith('#')) continue
        let sep = 0
        while (sep < line.length && ((line[sep] >= '0' && line[sep] <= '9') || line[sep] === '-')) sep++
        if (sep === 0) continue
        const id = parseInt(line.slice(0, sep), 10)
        const rest = line.slice(sep).replace(/[`"]/g, '').trim()
        if (!Number.isNaN(id) && rest) {
          map.set(id, isRoot ? normalizePvfPath(rest) : normalizePvfPath(dir + rest))
        }
      }
    }
    this.lstCache.set(norm, map)
    return map
  }

  async readAnis(paths: string[]): Promise<Map<string, AniDef>> {
    const out = new Map<string, AniDef>()
    const missing: string[] = []
    for (const p of paths) {
      const norm = normalizePvfPath(p)
      if (!norm) continue
      const hit = this.aniCache.get(norm)
      if (hit) out.set(norm, hit)
      else missing.push(norm)
    }
    if (missing.length > 0) {
      const res = await this.call('readAnis', { paths: missing })
      const anis = res.anis as Record<string, AniDef>
      for (const [norm, ad] of Object.entries(anis)) {
        this.aniCache.set(norm, ad)
        out.set(norm, ad)
      }
    }
    return out
  }

  getCachedAni(path: string): AniDef | undefined {
    return this.aniCache.get(normalizePvfPath(path))
  }

  getCachedImg(imgPath: string): GpuImgSheet | undefined {
    return this.imgCache.get(normalizeImgPath(imgPath))
  }

  /** Request an .img sprite sheet; returns immediately if cached, or triggers async load once. */
  ensureImg(imgPath: string): GpuImgSheet | undefined {
    const norm = normalizeImgPath(imgPath)
    const hit = this.imgCache.get(norm)
    if (hit) return hit
    void this.loadImg(norm)
    return undefined
  }

  loadImg(imgPath: string): Promise<GpuImgSheet> {
    const norm = normalizeImgPath(imgPath)
    const hit = this.imgCache.get(norm)
    if (hit) return Promise.resolve(hit)
    const inf = this.imgInflight.get(norm)
    if (inf) return inf

    const p = (async () => {
      try {
        const res = await this.call('loadImg', { path: norm })
        const decoded = res.img as DecodedImg
        const sheet = this.uploadDecodedImg(decoded)
        this.imgCache.set(norm, sheet)
        return sheet
      } catch {
        const empty: GpuImgSheet = { path: norm, frames: [] }
        this.imgCache.set(norm, empty)
        return empty
      } finally {
        this.imgInflight.delete(norm)
      }
    })()
    this.imgInflight.set(norm, p)
    return p
  }

  private uploadDecodedImg(decoded: DecodedImg): GpuImgSheet {
    const frames: Array<GpuSpriteFrame | null> = []
    // Deduplicate identical ArrayBuffers caused by reference frames (0x11)
    const uploadedByBuf = new Map<Uint8Array, { gpu: GpuTexture; sx: number; sy: number }>()

    for (const f of decoded.frames) {
      if (!f.rgba || f.width <= 0 || f.height <= 0) {
        frames.push(null)
        continue
      }
      let loc = uploadedByBuf.get(f.rgba)
      if (!loc) {
        if (f.width <= MAX_PACKABLE_DIM && f.height <= MAX_PACKABLE_DIM) {
          for (const page of this.atlasPages) {
            const packed = page.tryPack(f.width, f.height, f.rgba)
            if (packed) {
              loc = { gpu: page.gpu, sx: packed.sx, sy: packed.sy }
              break
            }
          }
          if (!loc) {
            const page = new DynamicGpuAtlasPage(this.renderer)
            this.atlasPages.push(page)
            const packed = page.tryPack(f.width, f.height, f.rgba)!
            loc = { gpu: page.gpu, sx: packed.sx, sy: packed.sy }
          }
        } else {
          // Large full-screen background / illustration -> dedicated texture
          const gpu = this.renderer.createTextureFromRgba(f.width, f.height, f.rgba)
          loc = { gpu, sx: 0, sy: 0 }
        }
        uploadedByBuf.set(f.rgba, loc)
      }

      frames.push({
        gpu: loc.gpu,
        sx: loc.sx,
        sy: loc.sy,
        w: f.width,
        h: f.height,
        keyX: f.keyX,
        keyY: f.keyY,
        canvasW: f.canvasW,
        canvasH: f.canvasH,
      })
    }

    return { path: decoded.path, frames }
  }

  async loadAudio(tagOrPath: string): Promise<{ kind: 'bgm' | 'sfx'; buf: ArrayBuffer } | null> {
    const res = await this.call('loadAudio', { tagOrPath })
    return res.audio ?? null
  }
}
