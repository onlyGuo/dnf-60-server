// 协议层二进制编解码：与 scripts-ch12/lib/proto.js 的 reader/writer 字段宽度一一对应。
// 放在 protocol/ 下而不是 a12Client.ts 里，是为了让协议层（编码器 / 下行解码器 / 单测）不依赖
// 传输层实现（WebSocket、WASM 加密），A12Client 另行从这里 re-export 以保持既有导入路径不变。

const GBK_DECODER = new TextDecoder('gbk')

/** 按需构建 GBK 反查表（与 a12Client 原先的实现在行为上完全一致）。 */
let gbkEncodeTable: Map<number, number> | null = null
function getGbkTable(): Map<number, number> {
  if (gbkEncodeTable) return gbkEncodeTable
  const map = new Map<number, number>()
  const pair = new Uint8Array(2)
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    pair[0] = hi
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue
      pair[1] = lo
      const s = GBK_DECODER.decode(pair)
      if (s.length === 1) {
        const cp = s.charCodeAt(0)
        if (cp !== 0xfffd && !map.has(cp)) map.set(cp, (hi << 8) | lo)
      }
    }
  }
  gbkEncodeTable = map
  return map
}

/** 把字符串编码成 GBK 字节（A12 的 lenStr 采用 u32 长度 + GBK 字节，不含 \0）。 */
export function encodeGbk(str: string): Uint8Array {
  const tbl = getGbkTable()
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    const cp = str.charCodeAt(i)
    if (cp < 0x80) out.push(cp)
    else {
      const pair = tbl.get(cp)
      if (pair !== undefined) out.push((pair >> 8) & 0xff, pair & 0xff)
      else out.push(0x3f) // '?'
    }
  }
  return new Uint8Array(out)
}

export function decodeGbk(bytes: Uint8Array): string {
  return GBK_DECODER.decode(bytes)
}

/** A12 频道上行/下行共用的包体写入器（Little-Endian）。 */
export class ByteWriter {
  private buf: number[] = []
  u8(v: number): this { this.buf.push(v & 0xff); return this }
  i16(v: number): this {
    const x = v & 0xffff
    this.buf.push(x & 0xff, (x >> 8) & 0xff)
    return this
  }
  u16(v: number): this { this.buf.push(v & 0xff, (v >> 8) & 0xff); return this }
  u32(v: number): this {
    const x = v >>> 0
    this.buf.push(x & 0xff, (x >> 8) & 0xff, (x >> 16) & 0xff, (x >> 24) & 0xff)
    return this
  }
  i32(v: number): this { return this.u32(v >>> 0) }
  bytes(b: Uint8Array | number[]): this {
    for (let i = 0; i < b.length; i++) this.buf.push(b[i] & 0xff)
    return this
  }
  zero(n: number): this {
    for (let i = 0; i < n; i++) this.buf.push(0)
    return this
  }
  lenStrAscii(s: string): this {
    const b = new TextEncoder().encode(s)
    return this.u32(b.length).bytes(b)
  }
  lenStrGbk(s: string): this {
    const b = encodeGbk(s)
    return this.u32(b.length).bytes(b)
  }
  /** 定长 GBK 字符串（定长字段，不足补 0）。 */
  fixedGbk(s: string, width: number): this {
    const b = encodeGbk(s)
    const n = Math.min(width, b.length)
    for (let i = 0; i < n; i++) this.buf.push(b[i])
    for (let i = n; i < width; i++) this.buf.push(0)
    return this
  }
  toBytes(): Uint8Array { return new Uint8Array(this.buf) }
}

/** A12 频道包体读取器。越界读取返回 0（与历史实现一致，避免脚本/网络偶发短包时抛异常）。 */
export class ByteReader {
  private dv: DataView
  public pos = 0
  constructor(private data: Uint8Array) {
    this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
  remaining(): number { return Math.max(0, this.data.length - this.pos) }
  length(): number { return this.data.length }
  u8(): number {
    if (this.pos + 1 > this.data.length) return 0
    return this.dv.getUint8(this.pos++)
  }
  i16(): number {
    if (this.pos + 2 > this.data.length) return 0
    const v = this.dv.getInt16(this.pos, true); this.pos += 2; return v
  }
  u16(): number {
    if (this.pos + 2 > this.data.length) return 0
    const v = this.dv.getUint16(this.pos, true); this.pos += 2; return v
  }
  u32(): number {
    if (this.pos + 4 > this.data.length) return 0
    const v = this.dv.getUint32(this.pos, true); this.pos += 4; return v
  }
  i32(): number {
    if (this.pos + 4 > this.data.length) return 0
    const v = this.dv.getInt32(this.pos, true); this.pos += 4; return v
  }
  bytes(n: number): Uint8Array {
    const take = Math.max(0, Math.min(n, this.remaining()))
    const out = this.data.slice(this.pos, this.pos + take)
    this.pos += take
    return out
  }
  skip(n: number): this { this.pos = Math.min(this.data.length, Math.max(0, this.pos + n)); return this }
  peek(offset: number): number {
    if (offset < 0 || offset >= this.data.length) return 0
    return this.data[offset]
  }
  /** u32 长度 + GBK 字节。与历史实现一致：长度 0 / >2048 / 超过剩余字节时返回空串。 */
  lenStrGbk(): string {
    const n = this.u32()
    if (n === 0 || n > 2048 || n > this.remaining()) return ''
    const raw = this.bytes(n)
    let end = raw.length
    while (end > 0 && raw[end - 1] === 0) end--
    return GBK_DECODER.decode(raw.subarray(0, end))
  }
  /** 读取脚本约定的定长名字（长度前缀 + 名字；截断到 max 字节），用于 29 字节上限的角色名/公会名。 */
  lenStrGbkCapped(max: number): string {
    const n = this.u32()
    if (n === 0 || n > 2048 || n > this.remaining()) return ''
    const take = Math.min(n, max)
    const raw = this.bytes(take)
    this.skip(n - take)
    let end = raw.length
    while (end > 0 && raw[end - 1] === 0) end--
    return GBK_DECODER.decode(raw.subarray(0, end))
  }
  fixedGbk(width: number): string {
    const raw = this.bytes(width)
    let end = 0
    while (end < raw.length && raw[end] !== 0) end++
    return GBK_DECODER.decode(raw.subarray(0, end))
  }
  fixedAscii(width: number): string {
    const raw = this.bytes(width)
    let end = 0
    while (end < raw.length && raw[end] !== 0) end++
    return new TextDecoder('ascii').decode(raw.subarray(0, end))
  }
  /** 读取单条 GM 命令的原始剩余字节（脚本按固定长度读取，不读尽也无害）。 */
  remainingBytes(): Uint8Array { return this.bytes(this.remaining()) }
}
