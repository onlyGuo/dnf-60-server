// Batched WebGL2 Text Label Texture Atlas.
// Rasterizes unique UI/Nameplate/Dialog text runs ONCE into a 2048x2048 GPU texture atlas
// (with authentic 1px black pixel outline matching DNF SimSun/Gulim 12px UI typography),
// then renders every text label as a single batched WebGL2 quad!

import { BlendMode, GL2SpriteRenderer, type GpuTexture } from './glRenderer'

interface CachedTextEntry {
  sx: number
  sy: number
  w: number
  h: number
}

const TEXT_ATLAS_SIZE = 2048
const FONT_FAMILY = '"SimSun", "NSimSun", "Microsoft YaHei", monospace'

export class WebGLTextAtlas {
  private gpu: GpuTexture
  private scratchCanvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private entries = new Map<string, CachedTextEntry>()
  private curX = 2
  private curY = 2
  private rowH = 0

  constructor(private renderer: GL2SpriteRenderer) {
    // Use NEAREST filter so 12px SimSun pixel strokes stay razor-sharp like DNF.exe
    this.gpu = renderer.createEmptyAtlasTexture(TEXT_ATLAS_SIZE, TEXT_ATLAS_SIZE, false)
    this.scratchCanvas = document.createElement('canvas')
    this.scratchCanvas.width = 1024
    this.scratchCanvas.height = 64
    this.ctx = this.scratchCanvas.getContext('2d', { willReadFrequently: true })!
  }

  private fontSpec(size: number, bold: boolean): string {
    return `${bold ? 'bold ' : ''}${size}px ${FONT_FAMILY}`
  }

  measureWidth(text: string, size = 12, bold = false): number {
    if (!text) return 0
    this.ctx.font = this.fontSpec(size, bold)
    return Math.ceil(this.ctx.measureText(text).width)
  }

  wrapLines(text: string, maxWidth: number, size = 12, bold = false): string[] {
    this.ctx.font = this.fontSpec(size, bold)
    const paragraphs = text.replace(/\\n/g, '\n').split('\n')
    const lines: string[] = []
    for (const para of paragraphs) {
      if (!para) {
        lines.push('')
        continue
      }
      let cur = ''
      for (const ch of para) {
        const next = cur + ch
        if (cur.length > 0 && this.ctx.measureText(next).width > maxWidth) {
          lines.push(cur)
          cur = ch
        } else {
          cur = next
        }
      }
      if (cur) lines.push(cur)
    }
    return lines
  }

  private getOrBake(text: string, size: number, bold: boolean, outline: boolean): CachedTextEntry | null {
    if (!text) return null
    const key = `${size}|${bold ? 1 : 0}|${outline ? 1 : 0}|${text}`
    const hit = this.entries.get(key)
    if (hit) return hit

    const ctx = this.ctx
    ctx.font = this.fontSpec(size, bold)
    const pad = outline ? 2 : 1
    const w = Math.min(1020, Math.max(2, Math.ceil(ctx.measureText(text).width) + pad * 2))
    const h = Math.min(60, size + pad * 2 + 2)

    if (this.curX + w + 2 > TEXT_ATLAS_SIZE) {
      this.curX = 2
      this.curY += this.rowH + 2
      this.rowH = 0
    }
    if (this.curY + h + 2 > TEXT_ATLAS_SIZE) {
      // Atlas full: clear & reuse seamlessly
      this.entries.clear()
      this.curX = 2
      this.curY = 2
      this.rowH = 0
    }

    ctx.clearRect(0, 0, w, h)
    ctx.font = this.fontSpec(size, bold)
    ctx.textBaseline = 'top'

    if (outline) {
      // Classic DNF 4-neighbor + diagonal 1px black pixel outline (crisper than blurry strokeText)
      ctx.fillStyle = '#000000'
      const ox = pad
      const oy = pad
      ctx.fillText(text, ox - 1, oy)
      ctx.fillText(text, ox + 1, oy)
      ctx.fillText(text, ox, oy - 1)
      ctx.fillText(text, ox, oy + 1)
      ctx.fillText(text, ox + 1, oy + 1)
    }
    // Bake pure white foreground so vertex color (r, g, b, a) tints foreground while black outline stays black!
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, pad, pad)

    const imgData = ctx.getImageData(0, 0, w, h)
    const rgba = new Uint8Array(imgData.data.buffer)
    this.renderer.uploadSubTexture(this.gpu, this.curX, this.curY, w, h, rgba)

    const entry: CachedTextEntry = { sx: this.curX, sy: this.curY, w, h }
    this.entries.set(key, entry)
    this.curX += w + 2
    if (h > this.rowH) this.rowH = h
    return entry
  }

  drawText(
    text: string,
    x: number,
    y: number,
    opts?: {
      size?: number
      bold?: boolean
      outline?: boolean
      align?: 'left' | 'center' | 'right'
      r?: number
      g?: number
      b?: number
      a?: number
    },
  ): number {
    if (!text) return 0
    const size = opts?.size ?? 12
    const bold = opts?.bold ?? false
    const outline = opts?.outline ?? true
    const entry = this.getOrBake(text, size, bold, outline)
    if (!entry) return 0

    let dx = x
    if (opts?.align === 'center') dx = x - entry.w * 0.5
    else if (opts?.align === 'right') dx = x - entry.w

    this.renderer.drawSprite(
      this.gpu,
      entry.sx,
      entry.sy,
      entry.w,
      entry.h,
      Math.round(dx),
      Math.round(y),
      entry.w,
      entry.h,
      false,
      opts?.r ?? 1,
      opts?.g ?? 1,
      opts?.b ?? 1,
      opts?.a ?? 1,
      BlendMode.Normal,
    )
    return entry.w
  }
}
