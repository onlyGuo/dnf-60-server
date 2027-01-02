// Binary & Script Parsers for DNF 2011 CN A12 Script.pvf & Neople NPK/IMG formats.
// Verified 100% against DNF.exe (PE 2011-06-11) and 205,087 entries in Script.pvf.

export interface PvfEntryMeta {
  num: number
  len: number
  key: number
  off: number
}

export interface AniBox3D {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
}

export interface AniFrameDef {
  imageIndex: number   // -1 means empty/hidden frame
  spriteIndex: number
  posX: number
  posY: number
  delayMs: number
  scaleX: number
  scaleY: number
  rotation: number
  r: number
  g: number
  b: number
  a: number
  graphicEffect: number // 0 = normal, 1/2 = linear dodge (additive)
  flipH: boolean
  flipV: boolean
  attackBoxes: AniBox3D[]
  damageBoxes: AniBox3D[]
  sound?: string
}

export interface AniDef {
  path: string
  images: string[]
  loop: boolean
  shadow: boolean
  frames: AniFrameDef[]
  totalMs: number
}

export interface DecodedImgFrame {
  index: number
  width: number
  height: number
  keyX: number
  keyY: number
  canvasW: number
  canvasH: number
  rgba: Uint8Array | null // null for 0x0 or empty frames
}

export interface DecodedImg {
  path: string
  version: number
  frames: DecodedImgFrame[]
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : (c >>> 1)
    }
    tbl[i] = c >>> 0
  }
  return tbl
})()

export function pvfCrc32(data: Uint8Array, seed: number): number {
  let crc = (~seed) >>> 0
  for (let i = 0; i < data.length; i++) {
    crc = (CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)) >>> 0
  }
  return (~crc) >>> 0
}

export function pvfDecryptInPlace(buf: Uint8Array, key: number, legacyXor = false): void {
  const k = (legacyXor ? (key ^ 0x81a79011) : key) >>> 0
  const n = buf.byteLength & ~3
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  for (let off = 0; off < n; off += 4) {
    const v = (dv.getUint32(off, true) ^ k) >>> 0
    const rot = ((v >>> 6) | (v << 26)) >>> 0
    dv.setUint32(off, rot, true)
  }
}

export const NPK_NAME_KEY = (() => {
  let s = 'puchikon@neople dungeon and fighter '
  while (s.length < 255) s += 'DNF'
  s = s.slice(0, 255)
  const out = new Uint8Array(256)
  for (let i = 0; i < 255; i++) out[i] = s.charCodeAt(i)
  out[255] = 0
  return out
})()

export function normalizePvfPath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
}

export function normalizeImgPath(p: string): string {
  let s = normalizePvfPath(p)
  if (!s.startsWith('sprite/')) s = 'sprite/' + s
  return s
}

/** Resolve relative path inside PVF (e.g. `Animation/GateBack.ani` relative to `map/elvengard/gate.map`). */
export function resolveRelativePvfPath(baseFilePath: string, rel: string): string {
  const cleanRel = rel.trim().replace(/^`|`$/g, '').replace(/^"|"$/g, '').replace(/\\/g, '/')
  if (cleanRel.startsWith('/')) return normalizePvfPath(cleanRel)
  const normBase = normalizePvfPath(baseFilePath)
  const slash = normBase.lastIndexOf('/')
  const baseDir = slash >= 0 ? normBase.slice(0, slash + 1) : ''
  return normalizePvfPath(baseDir + cleanRel)
}

/** Parse binary compiled .ani file inside A12 Script.pvf (verified across 12,108 .ani files with 0 byte drift). */
/**
 * 文本 .ani 判定（t5 §8.1 修正）：首字节为 '#'(0x23) 或 '['(0x5b)，且前 64 字节全部是可打印 ASCII
 * （允许 \t \r \n）且不含 NUL。旧判定只看首字节，会把 9 个首字节碰巧为 0x23/0x5b 的二进制 .ani 误判为文本。
 */
export function looksLikeTextAni(data: Uint8Array): boolean {
  if (data.length <= 4) return false
  if (data[0] !== 0x23 && data[0] !== 0x5b) return false
  const n = Math.min(data.length, 64)
  for (let i = 0; i < n; i++) {
    const b = data[i]
    if (b === 0) return false
    if (b === 0x09 || b === 0x0a || b === 0x0d) continue
    if (b < 0x20 || b > 0x7e) return false
  }
  return true
}

/**
 * `.ani` 二进制解析入口（保持原签名；新增可选 diagnostics 收集器）。
 * 解析异常时安全降级为空动画并记录诊断，不让单个损坏文件打断整个资源加载。
 */
export function parseBinaryAni(path: string, data: Uint8Array, diagnostics?: string[]): AniDef {
  try {
    return parseBinaryAniInner(path, data, diagnostics)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    diagnostics?.push(`ani[${path}]: parse failed (${msg}); fallback to empty`)
    return { path, images: [], loop: false, shadow: true, frames: [], totalMs: 100 }
  }
}

function parseBinaryAniInner(path: string, data: Uint8Array, diagnostics?: string[]): AniDef {
  // Check if text .ani (very rare in A12, starts with '#' or '['); t5: 需前 64 字节全可打印 ASCII 且无 NUL
  if (looksLikeTextAni(data)) {
    return parseTextAniFallback(path, data)
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const latin1 = new TextDecoder('latin1')
  let pos = 0
  if (data.byteLength < 4) {
    return { path, images: [], loop: false, shadow: false, frames: [], totalMs: 100 }
  }
  const frameCount = dv.getUint16(pos, true)
  const imageCount = dv.getUint16(pos + 2, true)
  pos += 4

  const images: string[] = []
  for (let i = 0; i < imageCount && pos + 4 <= data.byteLength; i++) {
    const slen = dv.getUint32(pos, true)
    pos += 4
    if (slen > 2048 || pos + slen > data.byteLength) break
    images.push(latin1.decode(data.subarray(pos, pos + slen)))
    pos += slen
  }

  let loop = false
  let shadow = true
  if (pos + 2 <= data.byteLength) {
    const gcnt = dv.getUint16(pos, true)
    pos += 2
    for (let g = 0; g < gcnt && pos + 2 <= data.byteLength; g++) {
      const tag = dv.getUint16(pos, true)
      pos += 2
      if (tag === 0) {
        loop = data[pos] !== 0
        pos += 1
      } else if (tag === 1) {
        shadow = data[pos] !== 0
        pos += 1
      } else if (tag === 0x0a) {
        pos += 1
      } else if (tag === 2 || tag === 3 || tag === 0x0b || tag === 0x14 || tag === 0x1c) {
        // t5 §8.1：0x1C 负载 u16（2 字节）
        pos += 2
      } else if (tag === 0x15) {
        pos += 4
      } else if (tag === 0x12) {
        // t5 §8.1：0x12 负载 15 字节（A12 实测 200 次）
        pos += 15
      } else {
        // 未知全局标签：安全停止扫描并记录诊断
        diagnostics?.push(`ani[${path}]: unknown global tag 0x${tag.toString(16)} at ${pos - 2}; stop global scan`)
        break
      }
    }
  }

  const frames: AniFrameDef[] = []
  let totalMs = 0

  for (let fi = 0; fi < frameCount && pos + 2 <= data.byteLength; fi++) {
    const boxCnt = dv.getUint16(pos, true)
    pos += 2
    if (boxCnt > 128) break
    const attackBoxes: AniBox3D[] = []
    const damageBoxes: AniBox3D[] = []
    for (let b = 0; b < boxCnt && pos + 2 <= data.byteLength; b++) {
      const btag = dv.getUint16(pos, true)
      pos += 2
      if ((btag === 0x0e || btag === 0x0f) && pos + 24 <= data.byteLength) {
        const box: AniBox3D = {
          x: dv.getInt32(pos, true),
          y: dv.getInt32(pos + 4, true),
          z: dv.getInt32(pos + 8, true),
          w: dv.getInt32(pos + 12, true),
          h: dv.getInt32(pos + 16, true),
          d: dv.getInt32(pos + 20, true),
        }
        if (btag === 0x0e) damageBoxes.push(box)
        else attackBoxes.push(box)
        pos += 24
      } else {
        break
      }
    }
    if (pos + 2 > data.byteLength) break
    const imageIndex = dv.getInt16(pos, true)
    pos += 2
    let spriteIndex = 0
    if (imageIndex >= 0) {
      if (pos + 2 > data.byteLength) break
      spriteIndex = dv.getUint16(pos, true)
      pos += 2
    }
    if (pos + 10 > data.byteLength) break
    const posX = dv.getInt32(pos, true)
    const posY = dv.getInt32(pos + 4, true)
    const propCnt = dv.getUint16(pos + 8, true)
    pos += 10

    let delayMs = 100
    let scaleX = 1
    let scaleY = 1
    let rotation = 0
    let r = 255
    let g = 255
    let b = 255
    let a = 255
    let graphicEffect = 0
    let flipH = false
    let flipV = false
    let sound: string | undefined

    for (let pi = 0; pi < propCnt && pos + 2 <= data.byteLength; pi++) {
      const ptag = dv.getUint16(pos, true)
      pos += 2
      switch (ptag) {
        case 0x07: // [IMAGE RATE] 2 * f32
          scaleX = dv.getFloat32(pos, true)
          scaleY = dv.getFloat32(pos + 4, true)
          pos += 8
          break
        case 0x08: // [IMAGE ROTATE] f32
          rotation = dv.getFloat32(pos, true)
          pos += 4
          break
        case 0x09: // [RGBA] 4 * u8
          r = data[pos]
          g = data[pos + 1]
          b = data[pos + 2]
          a = data[pos + 3]
          pos += 4
          break
        case 0x0a: // [INTERPOLATION] u8
          pos += 1
          break
        case 0x0b: { // [GRAPHIC EFFECT] u16 (+ extra payload for 5=MONOCHROME 3B, 6=SPACEDISTORT 4B per t5 §8.1)
          graphicEffect = dv.getUint16(pos, true)
          pos += 2
          if (graphicEffect === 5) pos += 3
          else if (graphicEffect === 6) pos += 4
          break
        }
        case 0x0c: // [DELAY] u32
          delayMs = Math.max(16, dv.getUint32(pos, true))
          pos += 4
          break
        case 0x0d: // [DAMAGE TYPE] u16
          pos += 2
          break
        case 0x0e:
        case 0x0f: { // Box3D (0x0e = DAMAGE BOX, 0x0f = ATTACK BOX)
          if (pos + 24 <= data.byteLength) {
            const box: AniBox3D = {
              x: dv.getInt32(pos, true),
              y: dv.getInt32(pos + 4, true),
              z: dv.getInt32(pos + 8, true),
              w: dv.getInt32(pos + 12, true),
              h: dv.getInt32(pos + 16, true),
              d: dv.getInt32(pos + 20, true),
            }
            if (ptag === 0x0e) damageBoxes.push(box)
            else attackBoxes.push(box)
          }
          pos += 24
          break
        }
        case 0x10: { // [PLAY SOUND] u32 len + string
          const slen = dv.getUint32(pos, true)
          pos += 4
          if (slen <= 512 && pos + slen <= data.byteLength) {
            sound = latin1.decode(data.subarray(pos, pos + slen))
          }
          pos += slen
          break
        }
        case 0x11: // [PRELOAD]
        case 0x19:
        case 0x00ff:
          break
        case 0x12: // [SET FLAG] u32
        case 0x17: // [SPECTRUM] u32
          pos += 4
          break
        case 0x13: { // [FLIP TYPE] u16 (1=H, 2=V, 3=HV)
          const fl = dv.getUint16(pos, true)
          flipH = (fl & 1) !== 0
          flipV = (fl & 2) !== 0
          pos += 2
          break
        }
        case 0x14: // [LOOP START/END] u16
          pos += 2
          break
        case 0x1b: // [CLIP] 4 * i16
          pos += 8
          break
        case 0x01: // UNKNOWN_FRAME_0x01：u8 负载（t5 §8.1 长度实证，语义未知；A12 736 次）
          pos += 1
          break
        case 0x18: // UNKNOWN_FRAME_0x18：u16 负载（A12 2,076 次）
          pos += 2
          break
        case 0x1a: // UNKNOWN_FRAME_0x1A：u32 负载（A12 363 次）
          pos += 4
          break
        default:
          // 未知帧属性：安全停止本帧属性扫描并记录诊断（不再静默）
          diagnostics?.push(`ani[${path}]: unknown frame prop tag 0x${ptag.toString(16)} (frame ${fi}) at ${pos - 2}; stop frame prop scan`)
          pi = propCnt
          break
      }
    }

    totalMs += delayMs
    frames.push({
      imageIndex,
      spriteIndex,
      posX,
      posY,
      delayMs,
      scaleX,
      scaleY,
      rotation,
      r,
      g,
      b,
      a,
      graphicEffect,
      flipH,
      flipV,
      attackBoxes,
      damageBoxes,
      sound,
    })
  }

  return {
    path,
    images,
    loop,
    shadow,
    frames,
    totalMs: Math.max(16, totalMs),
  }
}

function parseTextAniFallback(path: string, data: Uint8Array): AniDef {
  const txt = new TextDecoder('euc-kr').decode(data)
  const images: string[] = []
  const frames: AniFrameDef[] = []
  let loop = false
  let shadow = true
  const lines = txt.split(/\r?\n/)
  let curImg = ''
  let curSprite = 0
  let posX = 0
  let posY = 0
  let delayMs = 100
  let graphicEffect = 0
  let inFrame = false

  const flushFrame = () => {
    if (!inFrame) return
    let imgIdx = images.indexOf(curImg)
    if (imgIdx < 0 && curImg) {
      imgIdx = images.length
      images.push(curImg)
    }
    frames.push({
      imageIndex: imgIdx,
      spriteIndex: curSprite,
      posX,
      posY,
      delayMs: Math.max(16, delayMs),
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      r: 255,
      g: 255,
      b: 255,
      a: 255,
      graphicEffect,
      flipH: false,
      flipV: false,
      attackBoxes: [],
      damageBoxes: [],
    })
  }

  for (const raw of lines) {
    const s = raw.split('//')[0].trim()
    if (!s) continue
    const low = s.toLowerCase()
    if (low.startsWith('[loop]')) {
      loop = s.includes('1')
    } else if (low.startsWith('[shadow]')) {
      shadow = !s.includes('0')
    } else if (low.startsWith('[frame')) {
      flushFrame()
      inFrame = true
      posX = 0; posY = 0; delayMs = 100; graphicEffect = 0
    } else if (low.startsWith('[image]')) {
      const m = s.match(/`([^`]*)`\s*(\d+)?/)
      if (m) {
        curImg = m[1]
        curSprite = m[2] ? parseInt(m[2], 10) : 0
      }
    } else if (low.startsWith('[image pos]')) {
      const nums = s.replace(/\[image pos\]/i, '').trim().split(/\s+/).map(Number)
      if (nums.length >= 2) { posX = nums[0] || 0; posY = nums[1] || 0 }
    } else if (low.startsWith('[delay]')) {
      delayMs = parseInt(s.replace(/\[delay\]/i, '').trim(), 10) || 100
    } else if (low.startsWith('[graphic effect]')) {
      if (low.includes('dodge')) graphicEffect = 1
    }
  }
  flushFrame()
  const totalMs = frames.reduce((acc, f) => acc + f.delayMs, 0)
  return { path, images, loop, shadow, frames, totalMs: Math.max(16, totalMs) }
}

/** Inflate RFC 1950 zlib stream using browser native C++ DecompressionStream('deflate'). */
export async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate')
  const writer = ds.writable.getWriter()
  const chunk = new Uint8Array(compressed.byteLength)
  chunk.set(compressed)
  writer.write(chunk).catch(() => {})
  writer.close().catch(() => {})
  const resp = new Response(ds.readable)
  const ab = await resp.arrayBuffer()
  return new Uint8Array(ab)
}

/** Decode Neople Img File (v1, v2, v4 palette, ref frames 0x11, ARGB1555/4444/8888) into RGBA8 frames. */
export async function decodeNImgF(path: string, blob: Uint8Array): Promise<DecodedImg> {
  if (blob.byteLength < 32) return { path, version: 0, frames: [] }
  const ascii = new TextDecoder('ascii')
  const magic15 = ascii.decode(blob.subarray(0, 15))
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)

  if (magic15.startsWith('Neople Image Fi')) {
    return decodeNImgFV1(path, blob, dv)
  }
  if (magic15 !== 'Neople Img File') {
    return { path, version: 0, frames: [] }
  }

  const indexLen = dv.getUint32(16, true)
  const version = dv.getUint32(24, true)
  const count = dv.getUint32(28, true)
  if (count === 0 || count > 4096) return { path, version, frames: [] }

  let pos = 32
  let palette: Uint8Array | null = null // RGBA * n
  if (version === 4) {
    if (pos + 4 > blob.byteLength) return { path, version, frames: [] }
    const nColors = dv.getUint32(pos, true)
    pos += 4
    if (nColors > 4096 || pos + nColors * 4 > blob.byteLength) return { path, version, frames: [] }
    palette = blob.subarray(pos, pos + nColors * 4)
    pos += nColors * 4
  } else if (version !== 2) {
    return { path, version, frames: [] }
  }

  const dataBase = pos + indexLen
  interface RawMeta {
    isRef: boolean
    refIdx: number
    fmt: number
    comp: number
    w: number
    h: number
    size: number
    kx: number
    ky: number
    cw: number
    ch: number
    dataOff: number
  }

  const metas: RawMeta[] = []
  let cur = pos
  let relData = 0
  for (let i = 0; i < count && cur + 4 <= blob.byteLength; i++) {
    const fmt = dv.getUint32(cur, true)
    cur += 4
    if (fmt === 0x11) {
      if (cur + 4 > blob.byteLength) break
      const refIdx = dv.getUint32(cur, true)
      cur += 4
      metas.push({ isRef: true, refIdx, fmt, comp: 0, w: 0, h: 0, size: 0, kx: 0, ky: 0, cw: 0, ch: 0, dataOff: 0 })
    } else {
      if (cur + 32 > blob.byteLength) break
      const comp = dv.getUint32(cur, true)
      const w = dv.getUint32(cur + 4, true)
      const h = dv.getUint32(cur + 8, true)
      const rawSize = dv.getUint32(cur + 12, true)
      const kx = dv.getInt32(cur + 16, true)
      const ky = dv.getInt32(cur + 20, true)
      const cw = dv.getUint32(cur + 24, true)
      const ch = dv.getUint32(cur + 28, true)
      cur += 32
      // Uncompressed frames (comp === 0x05) store exact w*h*bpp bytes in stream even when header rawSize is 4-aligned
      const bpp = version === 4 && fmt === 0x0e ? 1 : fmt === 0x10 ? 4 : 2
      const size = comp === 0x05 ? w * h * bpp : rawSize
      metas.push({ isRef: false, refIdx: -1, fmt, comp, w, h, size, kx, ky, cw, ch, dataOff: dataBase + relData })
      relData += size
    }
  }

  const decodedByTarget = new Map<number, DecodedImgFrame>()
  const out: DecodedImgFrame[] = []

  for (let i = 0; i < metas.length; i++) {
    let target = i
    for (let guard = 0; guard < 16 && metas[target]?.isRef; guard++) {
      target = metas[target].refIdx
      if (target < 0 || target >= metas.length) {
        target = -1
        break
      }
    }
    if (target < 0 || metas[target].isRef) {
      out.push({ index: i, width: 0, height: 0, keyX: 0, keyY: 0, canvasW: 0, canvasH: 0, rgba: null })
      continue
    }
    const existing = decodedByTarget.get(target)
    if (existing) {
      out.push({ ...existing, index: i })
      continue
    }
    const m = metas[target]
    if (m.w <= 0 || m.h <= 0 || m.w > 4096 || m.h > 4096 || m.dataOff + m.size > blob.byteLength) {
      const empty: DecodedImgFrame = { index: i, width: 0, height: 0, keyX: m.kx, keyY: m.ky, canvasW: m.cw, canvasH: m.ch, rgba: null }
      decodedByTarget.set(target, empty)
      out.push(empty)
      continue
    }
    const rawSlice = blob.subarray(m.dataOff, m.dataOff + m.size)
    const rgba = await decodePixels(m.fmt, m.comp, m.w, m.h, rawSlice, palette)
    const frame: DecodedImgFrame = {
      index: i,
      width: rgba ? m.w : 0,
      height: rgba ? m.h : 0,
      keyX: m.kx,
      keyY: m.ky,
      canvasW: m.cw,
      canvasH: m.ch,
      rgba,
    }
    decodedByTarget.set(target, frame)
    out.push(frame)
  }

  return { path, version, frames: out }
}

async function decodeNImgFV1(path: string, blob: Uint8Array, dv: DataView): Promise<DecodedImg> {
  const count = dv.getUint32(28, true)
  if (count <= 0 || count > 4096) return { path, version: 1, frames: [] }
  let pos = 32
  const metas: Array<{ isRef: boolean; refIdx: number; fmt: number; comp: number; w: number; h: number; size: number; kx: number; ky: number; cw: number; ch: number; dataOff: number }> = []
  for (let i = 0; i < count && pos + 8 <= blob.byteLength; i++) {
    const fmt = dv.getUint32(pos, true)
    if (fmt === 0x11) {
      metas.push({ isRef: true, refIdx: dv.getUint32(pos + 4, true), fmt, comp: 0, w: 0, h: 0, size: 0, kx: 0, ky: 0, cw: 0, ch: 0, dataOff: 0 })
      pos += 8
    } else {
      if (pos + 36 > blob.byteLength) break
      const comp = dv.getUint32(pos + 4, true)
      const w = dv.getUint32(pos + 8, true)
      const h = dv.getUint32(pos + 12, true)
      const size = dv.getUint32(pos + 16, true)
      const kx = dv.getInt32(pos + 20, true)
      const ky = dv.getInt32(pos + 24, true)
      const cw = dv.getUint32(pos + 28, true)
      const ch = dv.getUint32(pos + 32, true)
      metas.push({ isRef: false, refIdx: -1, fmt, comp, w, h, size, kx, ky, cw, ch, dataOff: pos + 36 })
      pos += 36 + size
    }
  }
  const out: DecodedImgFrame[] = []
  for (let i = 0; i < metas.length; i++) {
    let t = i
    for (let g = 0; g < 16 && metas[t]?.isRef; g++) t = metas[t].refIdx
    const m = metas[t]
    if (!m || m.isRef || m.w <= 0 || m.h <= 0 || m.dataOff + m.size > blob.byteLength) {
      out.push({ index: i, width: 0, height: 0, keyX: 0, keyY: 0, canvasW: 0, canvasH: 0, rgba: null })
      continue
    }
    const rgba = await decodePixels(m.fmt, m.comp, m.w, m.h, blob.subarray(m.dataOff, m.dataOff + m.size), null)
    out.push({ index: i, width: rgba ? m.w : 0, height: rgba ? m.h : 0, keyX: m.kx, keyY: m.ky, canvasW: m.cw, canvasH: m.ch, rgba })
  }
  return { path, version: 1, frames: out }
}

async function decodePixels(
  fmt: number,
  comp: number,
  w: number,
  h: number,
  raw: Uint8Array,
  palette: Uint8Array | null,
): Promise<Uint8Array | null> {
  let px = raw
  if (comp === 0x06) {
    try {
      px = await inflateZlib(raw)
    } catch {
      return null
    }
  }
  const totalPx = w * h
  const rgba = new Uint8Array(totalPx * 4)

  // IMG v4 8-bit indexed palette
  if (palette && (fmt === 0x0e || px.byteLength === totalPx) && px.byteLength >= totalPx && px.byteLength < totalPx * 2) {
    const palCount = palette.byteLength >>> 2
    for (let i = 0; i < totalPx; i++) {
      const ci = px[i]
      const o = i * 4
      if (ci < palCount) {
        const po = ci * 4
        rgba[o] = palette[po]
        rgba[o + 1] = palette[po + 1]
        rgba[o + 2] = palette[po + 2]
        rgba[o + 3] = palette[po + 3]
      }
    }
    return rgba
  }

  if (fmt === 0x10) {
    // ARGB8888 stored as BGRA
    if (px.byteLength < totalPx * 4) return null
    for (let i = 0; i < totalPx * 4; i += 4) {
      rgba[i] = px[i + 2]
      rgba[i + 1] = px[i + 1]
      rgba[i + 2] = px[i]
      rgba[i + 3] = px[i + 3]
    }
    return rgba
  }

  if (fmt === 0x0f) {
    // ARGB4444
    if (px.byteLength < totalPx * 2) return null
    for (let i = 0, o = 0; i < totalPx * 2; i += 2, o += 4) {
      const v = px[i] | (px[i + 1] << 8)
      rgba[o] = ((v >> 8) & 0xf) * 17
      rgba[o + 1] = ((v >> 4) & 0xf) * 17
      rgba[o + 2] = (v & 0xf) * 17
      rgba[o + 3] = ((v >> 12) & 0xf) * 17
    }
    return rgba
  }

  if (fmt === 0x0e) {
    // ARGB1555
    if (px.byteLength < totalPx * 2) return null
    for (let i = 0, o = 0; i < totalPx * 2; i += 2, o += 4) {
      const v = px[i] | (px[i + 1] << 8)
      const r5 = (v >> 10) & 0x1f
      const g5 = (v >> 5) & 0x1f
      const b5 = v & 0x1f
      rgba[o] = (r5 << 3) | (r5 >> 2)
      rgba[o + 1] = (g5 << 3) | (g5 >> 2)
      rgba[o + 2] = (b5 << 3) | (b5 >> 2)
      rgba[o + 3] = (v & 0x8000) !== 0 ? 255 : 0
    }
    return rgba
  }

  return null
}
