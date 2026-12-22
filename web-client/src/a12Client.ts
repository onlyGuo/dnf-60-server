// Real DNF 2011 CN A12 Binary Protocol Client over WebSocket <-> TCP gateway (TCP_NODELAY).
// Speaks exact wire framing of scripts-ch12/ & FrameDecoders.java via Go/Wasm crypto primitives.

import type { DnfCoreWasm } from './types'

const A12_KEY = new TextEncoder().encode('7:;:78675;51;385')
const ZERO_KEY = new Uint8Array(16)
const GBK_DECODER = new TextDecoder('gbk')

export const JOB_NAMES = ['鬼剑士', '格斗家', '神枪手', '魔法师', '圣职者', '女神枪手'] as const

export interface ChannelEntry {
  id: number
  name: string
  maxUsers: number
  users: number
  host: string
  port: number
}

export interface RosterChar {
  index: number
  name: string
  job: number
  growType: number
  awakening: number
  level: number
  pvpGrade: number
  worn: { slot: number; itemId: number; upgrade: number }[]
}

export interface AreaUser {
  actorId: number
  x: number
  y: number
  dir: number
  name?: string
  job?: number
  level?: number
}

export interface DungeonMonster {
  spawnIndex: number
  objId: number
  monsterId: number
  level: number
  role: number // 0 normal, 1 champion, 3 boss
}

export interface DungeonInfo {
  dungeonId: number
  difficulty: number
  bossX: number
  bossY: number
}

export interface RoomInfo {
  x: number
  y: number
  mode: number // 1 uncleared, 2 cleared
  mapId: number
  monsters: DungeonMonster[]
}

export interface ChatMsg {
  type: number
  actorId: number
  text: string
}

export interface InventoryItem {
  space: number
  slot: number
  itemId: number
  count: number
  upgrade: number
}

export interface PlayerStats {
  level: number
  exp: number
  sp: number
  hp: number
  mp: number
  hpMax: number
  mpMax: number
  gold: number
  fatigueUsed: number
  fatigueMax: number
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
    if (n === 0 || n > 1024 || n > this.remaining()) return ''
    const raw = this.bytes(n)
    let end = raw.length
    while (end > 0 && raw[end - 1] === 0) end--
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
  onSelectResult?: (ok: boolean, charId: number, actorId: number, fatigueUsed: number, fatigueMax: number, cera: number, village: number, newbie: boolean) => void
  onSelfLook?: (actorId: number, name: string, job: number, level: number) => void
  onPeerLook?: (actorId: number, name: string, job: number, level: number) => void
  onAreaUsers?: (village: number, area: number, users: AreaUser[]) => void
  onUserArea?: (u: AreaUser & { village: number; area: number }) => void
  onUserMove?: (actorId: number, x: number, y: number, dir: number, speed: number) => void
  onUserLeave?: (actorId: number) => void
  onChat?: (msg: ChatMsg) => void
  onFatigue?: (used: number, max: number) => void
  onExpUp?: (gain: number, level: number, exp: number) => void
  onDungeonInfo?: (info: DungeonInfo) => void
  onStartMap?: (room: RoomInfo) => void
  onMonsterDie?: (objId: number, dropCount: number) => void
  onBossDieRankReq?: () => void
  onItems?: (items: InventoryItem[], gold: number) => void
  onLog?: (msg: string) => void
  onClose?: (reason: string) => void
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

export class A12Client {
  private ws: WebSocket | null = null
  private recvBuf: Uint8Array = new Uint8Array(0)
  private seq = 1
  public connected = false
  public callbacks: A12Callbacks = {}

  constructor(private core: DnfCoreWasm, private gatewayBase = window.location.origin) {}

  /** Query live running channel list directly from the real Bridge TCP server (0x0B -> 0x0C, 0x11 -> 0x12). */
  async fetchChannels(bridgePort = 7000): Promise<ChannelEntry[]> {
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
        if (!done) { done = true; ws.close(); reject(new Error('Bridge 频道列表超时')) }
      }, 5000)

      ws.onopen = () => sendBridge(0x0b)
      ws.onerror = () => {
        if (!done) { done = true; clearTimeout(timer); reject(new Error(`无法连接 Bridge 网关 (${wsUrl})`)) }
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
              if (!decZ) throw new Error('zlib 解压失败')
              const plain = this.core.aesDecrypt(decZ, ZERO_KEY)
              if (!plain) throw new Error('AES 解密失败')
              const r = new ByteReader(plain)
              r.u16() // status 0
              const count = r.u32()
              const list: ChannelEntry[] = []
              for (let i = 0; i < count; i++) {
                const rawName = r.fixedAscii(20)
                const maxUsers = r.u32()
                const users = r.u32()
                const host = r.fixedAscii(16)
                const port = r.u32()
                const num = parseInt(rawName.replace(/\D+/g, ''), 10) || 11
                list.push({ id: num, name: rawName, maxUsers, users, host, port })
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
        this.callbacks.onLog?.(`已连接频道 ${port} (${wsUrl})`)
        resolve()
      }
      ws.onerror = () => {
        if (!opened) reject(new Error(`连接频道 ${port} 失败`))
      }
      ws.onclose = () => {
        this.connected = false
        this.ws = null
        this.callbacks.onClose?.('连接已断开')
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

  // ---- High-level commands ----
  login(username: string, password: string): void {
    this.sendCmd(1, new ByteWriter().lenStrAscii(username).lenStrAscii(password).toBytes())
  }
  getUserInfo(actor = 0, mode = 2): void {
    this.sendCmd(8, new ByteWriter().u16(actor).u8(mode).toBytes())
  }
  createCharacter(job: number, name: string): void {
    this.sendCmd(5, new ByteWriter().u8(job).lenStrAscii(name).toBytes())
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
    this.sendCmd(37, new ByteWriter().u16(Math.round(x)).u16(Math.round(y)).u8(dir).u16(Math.round(speed)).toBytes())
  }
  sendChangeArea(village: number, area: number, x: number, y: number, dir = 5): void {
    this.sendCmd(38, new ByteWriter().u8(village).u8(area).u16(Math.round(x)).u16(Math.round(y)).u8(dir).toBytes())
  }
  sendChat(text: string, type = 0): void {
    const raw = new TextEncoder().encode(text)
    this.sendCmd(17, new ByteWriter().u8(type).u16(0).u32(0).u32(raw.length).bytes(raw).toBytes())
  }
  startGame(): void {
    this.sendCmd(15)
  }
  selectDungeon(dungeonId: number, difficulty = 0, mode = 0): void {
    this.sendCmd(16, new ByteWriter().u16(dungeonId).u8(difficulty).u8(mode).toBytes())
  }
  finishLoading(): void {
    this.sendCmd(40)
  }
  reportDieMonster(objId: number, killerActor: number): void {
    const w = new ByteWriter().u16(objId).u16(killerActor).zero(16).u8(0).zero(6)
    this.sendCmd(42, w.toBytes())
  }
  moveRoom(x: number, y: number): void {
    this.sendCmd(48, new ByteWriter().u8(x).u8(y).toBytes())
  }
  giveupDungeon(): void {
    this.sendCmd(45)
  }
  leaveDungeonSelect(): void {
    this.sendCmd(142)
  }

  private drainFrames(): void {
    while (this.recvBuf.length >= 7) {
      const dv = new DataView(this.recvBuf.buffer, this.recvBuf.byteOffset, this.recvBuf.byteLength)
      const cls = this.recvBuf[0]
      const id = dv.getUint16(1, true)
      const total = dv.getUint32(3, true)
      if (total < 7 || total > 4 * 1024 * 1024) {
        this.callbacks.onLog?.(`非法下行帧 total=${total}，重置缓冲`)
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
      } else if (id === 4) {
        const ok = r.u8() === 1
        if (!ok) { cb.onSelectResult?.(false, 0, 0, 0, 156, 0, 1, false); return }
        const charId = r.u32()
        r.u32()
        const actorId = r.u16()
        const fatUsed = r.u16()
        const fatMax = r.u16()
        r.u16() // buff
        const svc = r.u8()
        if (svc > 0) r.skip(svc * 5)
        const cera = r.u32()
        for (let i = 0; i < 10; i++) { r.u16(); r.u32() }
        const bc = r.u8()
        for (let i = 0; i < bc; i++) { r.u8(); const ml = r.u32(); r.skip(ml) }
        const village = r.u8()
        const newbie = r.u8() === 0
        cb.onSelectResult?.(true, charId, actorId, fatUsed, fatMax, cera, village, newbie)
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
            r.u8() // rename
            const job = r.u8()
            const gByte = r.u8()
            const level = r.u8()
            const pvpGrade = r.u8()
            r.u8()
            const wn = r.u8()
            const worn = []
            for (let j = 0; j < wn; j++) {
              const slot = r.u8()
              const itemId = r.u32()
              const upgrade = r.u8() >> 1
              r.u32(); r.u32()
              worn.push({ slot, itemId, upgrade })
            }
            r.skip(1 + 4 + 1 + 1 + 4 + 1 + 1 + 4 + 1)
            chars.push({ index: idx, name, job, growType: gByte & 0x0f, awakening: gByte >> 4, level, pvpGrade, worn })
          }
          cb.onRoster?.(chars)
        } else if (mode === 0 && count > 0) {
          const actorId = r.u16()
          const name = r.lenStrGbk()
          const job = r.u8()
          r.u8() // grow
          const level = r.u8()
          cb.onSelfLook?.(actorId, name, job, level)
          cb.onPeerLook?.(actorId, name, job, level)
        }
        break
      }
      case 12: {
        const type = r.u8()
        const actorId = r.u16()
        const text = r.lenStrGbk()
        cb.onChat?.({ type, actorId, text })
        break
      }
      case 13: {
        // Parse compact item summary if present
        const space = r.u8()
        const gold = r.u32()
        const n = r.u16()
        const items: InventoryItem[] = []
        for (let i = 0; i < Math.min(n, 120) && r.remaining() >= 10; i++) {
          const slot = r.u8()
          const itemId = r.u32()
          if (itemId > 0) items.push({ space, slot, itemId, count: 1, upgrade: 0 })
          // Skip exact item bytes safely (stop if schema differs)
          if (i === 0) break
        }
        cb.onItems?.(items, gold)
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
        for (let i = 0; i < count; i++) {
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
      case 6: {
        cb.onUserLeave?.(r.u16())
        break
      }
      case 28: {
        const dungeonId = r.u16()
        const difficulty = r.u8()
        r.u8() // maze
        const bossX = r.u8()
        const bossY = r.u8()
        cb.onDungeonInfo?.({ dungeonId, difficulty, bossX, bossY })
        break
      }
      case 29: {
        const x = r.u8()
        const y = r.u8()
        r.u32() // seed
        r.u8() // hell diff
        const mode = r.u8()
        const mapId = r.u16()
        const mobCount = r.u8()
        const monsters: DungeonMonster[] = []
        for (let i = 0; i < mobCount && r.remaining() >= 14; i++) {
          r.u16() // hellWave
          const spawnIndex = r.u32()
          const objId = r.u16()
          const monsterId = r.u16()
          const level = r.u8()
          const role = r.u8()
          r.u8(); r.u8()
          monsters.push({ spawnIndex, objId, monsterId, level, role })
        }
        cb.onStartMap?.({ x, y, mode, mapId, monsters })
        break
      }
      case 31:
        cb.onBossDieRankReq?.()
        break
      case 36: {
        const used = r.u16()
        const max = r.u16()
        cb.onFatigue?.(used, max)
        break
      }
      case 37: {
        // 2011 CN A12 0:37 (scripts-ch12/lib/exp.js): u8 lv + u32 totalExp + u32 + u32 + u16 sp
        const lv = r.u8()
        const totalExp = r.u32()
        r.u32(); r.u32()
        const sp = r.remaining() >= 2 ? r.u16() : 0
        cb.onExpUp?.(sp, lv, totalExp)
        break
      }
      case 38: {
        const objId = r.u16()
        const dropCount = r.u8()
        cb.onMonsterDie?.(objId, dropCount)
        break
      }
    }
  }
}
