// Real DNF 2011 CN A12 Binary Protocol Client over WebSocket <-> TCP gateway (TCP_NODELAY).
// Speaks exact wire framing of scripts-ch12/ & FrameDecoders.java via Go/Wasm crypto primitives,
// including fast browser-built GBK encoding so Chinese character names & Chinese chat work natively.

import type { DnfCoreWasm } from './types'

const A12_KEY = new TextEncoder().encode('7:;:78675;51;385')
const ZERO_KEY = new Uint8Array(16)
const GBK_DECODER = new TextDecoder('gbk')

// Build inverse GBK lookup map once from browser's native TextDecoder('gbk') (~3ms)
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
        if (cp !== 0xfffd && !map.has(cp)) {
          map.set(cp, (hi << 8) | lo)
        }
      }
    }
  }
  gbkEncodeTable = map
  return map
}

export function encodeGbk(str: string): Uint8Array {
  const tbl = getGbkTable()
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    const cp = str.charCodeAt(i)
    if (cp < 0x80) {
      out.push(cp)
    } else {
      const pair = tbl.get(cp)
      if (pair !== undefined) {
        out.push((pair >> 8) & 0xff, pair & 0xff)
      } else {
        out.push(0x3f) // '?'
      }
    }
  }
  return new Uint8Array(out)
}

export const BASE_JOB_NAMES: Record<number, string> = {
  0: '鬼剑士',
  1: '格斗家',
  2: '神枪手',
  3: '魔法师',
  4: '圣职者',
  5: '神枪手(女)',
  6: '暗夜使者',
  7: '格斗家(男)',
}

export interface ChannelEntry {
  id: number
  name: string
  displayName: string
  maxUsers: number
  users: number
  host: string
  port: number
}

export interface WornEquipEntry {
  slot: number
  itemId: number
  upgrade: number
}

export interface RosterChar {
  index: number
  name: string
  job: number
  growType: number
  awakening: number
  level: number
  pvpGrade: number
  worn: WornEquipEntry[]
}

export interface ActorLook {
  actorId: number
  name: string
  job: number
  growType: number
  awakening: number
  level: number
  worn: WornEquipEntry[]
}

export interface AreaUser {
  actorId: number
  x: number
  y: number
  dir: number
}

export interface ChatMsg {
  type: number
  actorId: number
  text: string
}

export interface BagItemRow {
  tab: number
  slot: number
  itemId: number
  count: number
  upgrade: number
  durability: number
}

export interface SkillSlotRow {
  slot: number
  skillId: number
  level: number
}

export interface SelfCharStats {
  exp: number
  hpMax: number
  mpMax: number
  moveSpeed: number
  stamina: number
}

export class ByteWriter {
  private buf: number[] = []
  u8(v: number): this { this.buf.push(v & 0xff); return this }
  u16(v: number): this { this.buf.push(v & 0xff, (v >> 8) & 0xff); return this }
  u32(v: number): this {
    const x = v >>> 0
    this.buf.push(x & 0xff, (x >> 8) & 0xff, (x >> 16) & 0xff, (x >> 24) & 0xff)
    return this
  }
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
  toBytes(): Uint8Array { return new Uint8Array(this.buf) }
}

export class ByteReader {
  private dv: DataView
  public pos = 0
  constructor(private data: Uint8Array) {
    this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
  remaining(): number { return Math.max(0, this.data.length - this.pos) }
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
  bytes(n: number): Uint8Array {
    const take = Math.min(n, this.remaining())
    const out = this.data.slice(this.pos, this.pos + take)
    this.pos += take
    return out
  }
  skip(n: number): this { this.pos = Math.min(this.data.length, this.pos + n); return this }
  lenStrGbk(): string {
    const n = this.u32()
    if (n === 0 || n > 2048 || n > this.remaining()) return ''
    const raw = this.bytes(n)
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
}

export interface A12Callbacks {
  onChannelKey?: () => void
  onLoginResult?: (ok: boolean, accountId: number) => void
  onRoster?: (chars: RosterChar[]) => void
  onCreateResult?: (ok: boolean, code: number) => void
  onDeleteResult?: (ok: boolean) => void
  onReturnSelectResult?: (ok: boolean) => void
  onSelectResult?: (info: {
    ok: boolean
    charId: number
    actorId: number
    fatigueUsed: number
    fatigueMax: number
    cera: number
    village: number
    newbie: boolean
    activeQuests: number[]
  }) => void
  onActorLook?: (look: ActorLook) => void
  onSelfStats?: (stats: SelfCharStats) => void
  onAreaUsers?: (village: number, area: number, users: AreaUser[]) => void
  onUserArea?: (u: AreaUser & { village: number; area: number }) => void
  onUserMove?: (actorId: number, x: number, y: number, dir: number, speed: number) => void
  onUserLeave?: (actorId: number) => void
  onChat?: (msg: ChatMsg) => void
  onFatigue?: (used: number, max: number) => void
  onExpUp?: (sp: number, level: number, exp: number) => void
  onBagItems?: (tab: number, rows: BagItemRow[], isDelta: boolean) => void
  onSkills?: (sp: number, skills: SkillSlotRow[]) => void
  onAcceptableQuests?: (questIds: number[]) => void
  onUnlockInput?: () => void
  onLog?: (msg: string) => void
  onClose?: (reason: string) => void
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

function formatChannelDisplayName(id: number, rawName: string): string {
  // Authentic A12 CN channel naming matching user reference screenshot:
  // ch11.格兰之森 / ch12.格兰之森 B / ch21.天空之城 / ch31.天帷巨兽
  if (id === 11) return 'ch11.格兰之森'
  if (id === 12) return 'ch12.格兰之森 B'
  if (id === 21) return 'ch21.天空之城'
  if (id === 31) return 'ch31.天帷巨兽'
  if (rawName && !/^ch\d+$/i.test(rawName)) return `ch${id}.${rawName}`
  return `ch${id}.阿拉德频道`
}

export class A12Client {
  private ws: WebSocket | null = null
  private recvBuf: Uint8Array = new Uint8Array(0)
  private seq = 1
  public connected = false
  public callbacks: A12Callbacks = {}

  constructor(private core: DnfCoreWasm, private gatewayBase = window.location.origin) {}

  /** Query live running channel list directly from the real Bridge TCP server (0x0B -> 0x0C, 0x11 -> 0x12). */
  async fetchChannels(bridgePort = 7001): Promise<ChannelEntry[]> {
    return new Promise((resolve, reject) => {
      const wsUrl = this.gatewayBase.replace(/^http/, 'ws') + `/ws/bridge?port=${bridgePort}`
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      let buf: Uint8Array = new Uint8Array(0)
      let done = false

      const sendBridge = (id: number, body: Uint8Array = new Uint8Array(0)) => {
        const total = 11 + body.length
        const w = new ByteWriter().u8(0).u8(id).u32(total).u32(0).u8(1).bytes(body)
        ws.send(w.toBytes())
      }

      const timer = setTimeout(() => {
        if (!done) { done = true; ws.close(); reject(new Error('获取频道列表超时')) }
      }, 5000)

      ws.onopen = () => sendBridge(0x0b)
      ws.onerror = () => {
        if (!done) { done = true; clearTimeout(timer); reject(new Error(`无法连接本地 WS↔TCP 网关 (${wsUrl})`)) }
      }
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return
        buf = concatBytes(buf, new Uint8Array(ev.data))
        while (buf.length >= 11) {
          const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
          const id = buf[1]
          const total = dv.getUint32(2, true)
          if (total < 11 || buf.length < total) break
          const body = buf.slice(11, total)
          buf = buf.slice(total)
          if (id === 0x0c) {
            sendBridge(0x11)
          } else if (id === 0x12) {
            try {
              const decZ = this.core.zlibDecompress(body)
              if (!decZ) throw new Error('Bridge zlib 解压失败')
              const plain = this.core.aesDecrypt(decZ, ZERO_KEY)
              if (!plain) throw new Error('Bridge AES 解密失败')
              const r = new ByteReader(plain)
              r.u16() // status 0
              const count = r.u32()
              const list: ChannelEntry[] = []
              for (let i = 0; i < count; i++) {
                const rawName = r.fixedGbk(20)
                const maxUsers = r.u32()
                const users = r.u32()
                const host = r.fixedAscii(16)
                const port = r.u32()
                const num = parseInt(rawName.replace(/\D+/g, ''), 10) || (11 + i)
                list.push({
                  id: num,
                  name: rawName,
                  displayName: formatChannelDisplayName(num, rawName),
                  maxUsers,
                  users,
                  host,
                  port,
                })
              }
              done = true
              clearTimeout(timer)
              ws.close()
              resolve(list)
            } catch (err) {
              done = true
              clearTimeout(timer)
              ws.close()
              reject(err)
            }
            return
          }
        }
      }
    })
  }

  connectChannel(port: number): Promise<void> {
    this.close()
    return new Promise((resolve, reject) => {
      const wsUrl = this.gatewayBase.replace(/^http/, 'ws') + `/ws/channel/${port}`
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      this.recvBuf = new Uint8Array(0)
      this.seq = 1
      let opened = false

      ws.onopen = () => {
        opened = true
        this.ws = ws
        this.connected = true
        this.callbacks.onLog?.(`已连接频道端口 ${port}`)
        resolve()
      }
      ws.onerror = () => {
        if (!opened) reject(new Error(`连接频道端口 ${port} 失败`))
      }
      ws.onclose = () => {
        this.connected = false
        this.ws = null
        this.callbacks.onClose?.('频道连接已断开')
      }
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return
        this.recvBuf = concatBytes(this.recvBuf, new Uint8Array(ev.data))
        this.drainFrames()
      }
    })
  }

  close(): void {
    if (this.ws) {
      const old = this.ws
      this.ws = null
      this.connected = false
      old.onclose = null
      old.close()
    }
  }

  /** Send a 13-byte AES-128-ECB encrypted A12 channel command frame (cls=1). */
  sendCmd(id: number, body: Uint8Array = new Uint8Array(0)): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const seq = this.seq++ & 0xffff
    const enc = this.core.aesEncrypt(body, A12_KEY)
    if (!enc) return
    const crcIn = new Uint8Array(2 + enc.length)
    crcIn[0] = seq & 0xff
    crcIn[1] = (seq >> 8) & 0xff
    crcIn.set(body.subarray(0, Math.min(body.length, enc.length)), 2)
    const crc = this.core.checksum(crcIn) >>> 0
    const total = 13 + enc.length
    const frame = new ByteWriter().u8(1).u16(id).u32(total).u32(crc).u16(seq).bytes(enc).toBytes()
    this.ws.send(frame)
  }

  // ---- High-level C2S commands ----
  login(username: string, ticketOrPassword: string): void {
    this.sendCmd(1, new ByteWriter().lenStrAscii(username).lenStrAscii(ticketOrPassword).toBytes())
  }
  getUserInfo(actor = 0, mode = 2): void {
    this.sendCmd(8, new ByteWriter().u16(actor).u8(mode).toBytes())
  }
  createCharacter(job: number, name: string): void {
    this.sendCmd(5, new ByteWriter().u8(job).lenStrGbk(name).toBytes())
  }
  deleteCharacter(index: number): void {
    this.sendCmd(6, new ByteWriter().u8(index).toBytes())
  }
  selectCharacter(index: number): void {
    this.sendCmd(4, new ByteWriter().u8(index).toBytes())
  }
  returnToSelect(): void {
    this.sendCmd(7)
  }
  sendTownMove(x: number, y: number, dir: number, speed = 0): void {
    this.sendCmd(37, new ByteWriter().u16(Math.max(0, Math.round(x))).u16(Math.max(0, Math.round(y))).u8(dir & 0xff).u16(Math.round(speed)).toBytes())
  }
  sendChangeArea(village: number, area: number, x: number, y: number, dir = 5): void {
    this.sendCmd(38, new ByteWriter().u8(village & 0xff).u8(area & 0xff).u16(Math.max(0, Math.round(x))).u16(Math.max(0, Math.round(y))).u8(dir & 0xff).toBytes())
  }
  sendChat(text: string, type = 0): void {
    const raw = encodeGbk(text)
    if (raw.length === 0 || raw.length > 240) return
    this.sendCmd(17, new ByteWriter().u8(type).u16(0).u32(0).u32(raw.length).bytes(raw).toBytes())
  }

  private drainFrames(): void {
    while (this.recvBuf.length >= 7) {
      const dv = new DataView(this.recvBuf.buffer, this.recvBuf.byteOffset, this.recvBuf.byteLength)
      const cls = this.recvBuf[0]
      const id = dv.getUint16(1, true)
      const total = dv.getUint32(3, true)
      if (total < 7 || total > 4 * 1024 * 1024) {
        this.callbacks.onLog?.(`非法下行帧 total=${total}，重置接收缓冲`)
        this.recvBuf = new Uint8Array(0)
        return
      }
      if (this.recvBuf.length < total) return
      const bodyRaw = this.recvBuf.slice(7, total)
      this.recvBuf = this.recvBuf.slice(total)
      let plain: Uint8Array | null
      if (bodyRaw.length >= 2 && bodyRaw[0] === 0x78 && (bodyRaw[1] === 0x9c || bodyRaw[1] === 0xda)) {
        const inf = this.core.zlibDecompress(bodyRaw)
        plain = inf ? this.core.deobfuscate(inf) : bodyRaw
      } else {
        plain = this.core.deobfuscate(bodyRaw)
      }
      if (!plain) plain = bodyRaw
      this.dispatch(cls, id, new ByteReader(plain))
    }
  }

  private dispatch(cls: number, id: number, r: ByteReader): void {
    const cb = this.callbacks
    if (cls === 1) {
      if (id === 1) {
        const ok = r.u8() === 1
        if (!ok) { cb.onLoginResult?.(false, 0); return }
        r.skip(5)
        const accountId = r.u32()
        cb.onLoginResult?.(true, accountId)
      } else if (id === 5) {
        const ok = r.u8() === 1
        const code = ok ? 0 : r.u8()
        cb.onCreateResult?.(ok, code)
      } else if (id === 6) {
        cb.onDeleteResult?.(r.u8() === 1)
      } else if (id === 7) {
        cb.onReturnSelectResult?.(r.u8() === 1)
      } else if (id === 4) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onSelectResult?.({
            ok: false, charId: 0, actorId: 0, fatigueUsed: 0, fatigueMax: 156, cera: 0, village: 1, newbie: false, activeQuests: [],
          })
          return
        }
        const charId = r.u32()
        r.u32()
        const actorId = r.u16()
        const fatigueUsed = r.u16()
        const fatigueMax = r.u16()
        r.u16() // buff
        const svc = r.u8()
        if (svc > 0) r.skip(svc * 5)
        const cera = r.u32()
        const activeQuests: number[] = []
        for (let i = 0; i < 10; i++) {
          const qid = r.u16()
          r.u32() // trigger
          if (qid !== 0xffff && qid > 0) activeQuests.push(qid)
        }
        const bc = r.u8()
        for (let i = 0; i < bc; i++) { r.u8(); const ml = r.u32(); r.skip(ml) }
        const village = r.u8()
        const newbie = r.u8() === 0
        cb.onSelectResult?.({ ok: true, charId, actorId, fatigueUsed, fatigueMax, cera, village, newbie, activeQuests })
      }
      return
    }

    // cls === 0 notifications
    switch (id) {
      case 1:
        cb.onChannelKey?.()
        break
      case 2: {
        const mode = r.u8()
        const count = r.u16()
        if (mode === 2) {
          const chars: RosterChar[] = []
          for (let i = 0; i < count; i++) {
            const idx = r.u16()
            const name = r.lenStrGbk()
            r.u8() // rename flag
            const job = r.u8()
            const gByte = r.u8()
            const level = r.u8()
            const pvpGrade = r.u8()
            r.u8()
            const wn = r.u8()
            const worn: WornEquipEntry[] = []
            for (let j = 0; j < wn; j++) {
              const slot = r.u8()
              const itemId = r.u32()
              const upgrade = r.u8() >> 1
              r.u32(); r.u32()
              if (itemId > 0) worn.push({ slot, itemId, upgrade })
            }
            r.skip(1 + 4 + 1 + 1 + 4 + 1 + 1 + 4 + 1)
            chars.push({ index: idx, name, job, growType: gByte & 0x0f, awakening: gByte >> 4, level, pvpGrade, worn })
          }
          cb.onRoster?.(chars)
        } else if (mode === 0 && count > 0) {
          // A12 BuildCurrentCharacterInfo (charlist.js lines 39-57)
          const actorId = r.u16()
          const name = r.lenStrGbk()
          const job = r.u8()
          const gByte = r.u8()
          const level = r.u8()
          r.u8() // pvpGrade
          r.u8(); r.u8() // extra, ghost
          const wn = r.u8()
          const worn: WornEquipEntry[] = []
          for (let j = 0; j < wn; j++) {
            const slot = r.u8()
            const itemId = r.u32()
            const upgrade = r.u8() >> 1
            r.u32(); r.u32()
            if (itemId > 0) worn.push({ slot, itemId, upgrade })
          }
          cb.onActorLook?.({
            actorId,
            name,
            job,
            growType: gByte & 0x0f,
            awakening: gByte >> 4,
            level,
            worn,
          })
        } else if (mode === 1 && count > 0) {
          // A12 buildStats (charstats.js lines 105-107)
          r.u16() // actorId
          const exp = r.u32()
          const blobLen = r.u32()
          if (blobLen >= 82 && r.remaining() >= blobLen) {
            const blob = r.bytes(blobLen)
            const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
            const hpMax = dv.getUint32(0, true)
            const mpMax = dv.getUint32(4, true)
            const moveSpeed = dv.getUint32(66, true) / 10
            const stamina = blobLen >= 83 ? blob[82] : 100
            cb.onSelfStats?.({ exp, hpMax, mpMax, moveSpeed, stamina })
          }
        }
        break
      }
      case 6: {
        cb.onUserLeave?.(r.u16())
        break
      }
      case 12: {
        // 1_17_CHAT.js & social.js: u8 type + u16 actorId + [u8 serverGroup in A12] + lenStrGbk
        const type = r.u8()
        const actorId = r.u16()
        const savePos = r.pos
        // Detect whether A12 serverGroup u8 precedes u32 len:
        let text = ''
        if (r.remaining() >= 5) {
          const maybeLenDirect = new DataView(r['data'].buffer, r['data'].byteOffset + r.pos, 4).getUint32(0, true)
          if (maybeLenDirect > 0 && maybeLenDirect <= r.remaining() - 4) {
            text = r.lenStrGbk()
          } else {
            r.pos = savePos + 1 // skip serverGroup u8
            text = r.lenStrGbk()
          }
        }
        if (text) cb.onChat?.({ type, actorId, text })
        break
      }
      case 13:
      case 14: {
        // inventory.js sendFull / sendDelta: u8 tab + u16 count + N * row (25 bytes for tab 0, +34 if avatar socket)
        const tab = r.u8()
        const n = r.u16()
        const rows: BagItemRow[] = []
        for (let i = 0; i < n && r.remaining() >= 25; i++) {
          const slot = r.u16()
          const itemId = r.u32()
          const count = r.u32()
          const upgrade = r.u8()
          const durability = r.u16()
          r.u8() // seal
          r.u32() // enchant
          r.u8() // ampType
          r.u16() // ampVal
          if (tab === 1 && itemId > 0 && r.remaining() >= 38) {
            const sockLen = r.u32()
            if (sockLen <= 64 && r.remaining() >= sockLen) r.skip(sockLen)
          }
          r.u32() // A12 extra u32
          rows.push({ tab, slot, itemId, count, upgrade, durability })
        }
        cb.onBagItems?.(tab, rows, id === 14)
        break
      }
      case 19: {
        // skills.js sendSkillList: u16 sp + u8 n + N*(u8 slot, u8 skillId, u8 level, u8 cmdCount)
        const sp = r.u16()
        const n = r.u8()
        const skills: SkillSlotRow[] = []
        for (let i = 0; i < n && r.remaining() >= 4; i++) {
          const slot = r.u8()
          const skillId = r.u8()
          const level = r.u8()
          const cmdCnt = r.u8()
          if (cmdCnt > 0) r.skip(cmdCnt * 2)
          skills.push({ slot, skillId, level })
        }
        cb.onSkills?.(sp, skills)
        break
      }
      case 21: {
        const cnt = r.u16()
        const qids: number[] = []
        for (let i = 0; i < cnt && r.remaining() >= 2; i++) {
          qids.push(r.u16())
        }
        cb.onAcceptableQuests?.(qids)
        break
      }
      case 22: {
        const actorId = r.u16()
        const x = r.u16()
        const y = r.u16()
        const dir = r.u8()
        const speed = r.remaining() >= 2 ? r.u16() : 0
        cb.onUserMove?.(actorId, x, y, dir, speed)
        break
      }
      case 23: {
        const actorId = r.u16()
        const village = r.u8()
        const area = r.u8()
        const x = r.u16()
        const y = r.u16()
        const dir = r.u8()
        cb.onUserArea?.({ actorId, village, area, x, y, dir })
        break
      }
      case 24: {
        const village = r.u8()
        const area = r.u8()
        const count = r.u16()
        const users: AreaUser[] = []
        for (let i = 0; i < count && r.remaining() >= 8; i++) {
          const actorId = r.u16()
          const x = r.i16()
          const y = r.i16()
          const dir = r.u8()
          r.u8()
          users.push({ actorId, x, y, dir })
        }
        cb.onAreaUsers?.(village, area, users)
        break
      }
      case 36: {
        const used = r.u16()
        const max = r.u16()
        cb.onFatigue?.(used, max)
        break
      }
      case 37: {
        const lv = r.u8()
        const totalExp = r.u32()
        r.u32(); r.u32()
        const sp = r.remaining() >= 2 ? r.u16() : 0
        cb.onExpUp?.(sp, lv, totalExp)
        break
      }
      case 136: {
        cb.onUnlockInput?.()
        break
      }
    }
  }
}
