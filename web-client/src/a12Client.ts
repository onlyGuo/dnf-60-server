// Real DNF 2011 CN A12 Binary Protocol Client over WebSocket <-> TCP gateway (TCP_NODELAY).
// Speaks exact wire framing of scripts-ch12/ & FrameDecoders.java via Go/Wasm crypto primitives,
// including fast browser-built GBK encoding so Chinese character names & Chinese chat work natively.

import type { DnfCoreWasm } from './types'
import { ByteWriter, ByteReader, encodeGbk } from './protocol/codec'
import { createA12Transport } from './protocol/transports/a12'
import type { ProtocolTransport } from './protocol/transport'
import { dispatchProtocolNotify, dispatchProtocolReply } from './protocol/dispatch'
import type { ProtocolCallbacks } from './protocol/callbacks'
import { encodeChangeSkillSlot, encodePlayResult } from './protocol/encode'
import { ProtocolCommands } from './protocol/commands'

// 保持 a12Client 的既有导出路径可用（实现已迁到 protocol/codec.ts）。
export { ByteWriter, ByteReader, encodeGbk }

const ZERO_KEY = new Uint8Array(16)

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
  gradeSeed?: number
  durability?: number
  seal?: number
  enchant?: number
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
  seal: number
  enchant: number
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
  str: number
  vit: number
  int: number
  spr: number
  fireRes: number
  waterRes: number
  darkRes: number
  lightRes: number
  hpRegen: number
  mpRegen: number
  hitRecovery: number
  jumpPower: number
  invLimit: number
  weight: number
  moveSpeed: number
  attackSpeed: number
  castSpeed: number
  stamina: number
  wornDetailed: WornEquipEntry[]
  learnedSkills: Array<{ skillId: number; level: number }>
}

export interface ActiveQuestSlot {
  questId: number
  trigger: number
}

export interface MailAttachmentRow {
  mailId: number
  sender: string
  gold: number
  itemId: number
  seal: number
  count: number
  durability: number
  upgrade: number
}

export interface MailLetterRow {
  mailId: number
  sender: string
  body: string
  state: number // 1 unread, 2 read, 3 kept
}

export interface DungeonMonsterSpawn {
  spawnIndex: number
  objId: number
  monsterId: number
  level: number
  role: number // 0 normal, 1..3 champion, 4/5 boss
}

export interface GroundDropEntry {
  objId: number
  itemId: number // 0 = gold
  count: number
  durability: number
}

/** 0:29 首访对象条目（`dungeon.js:245-252`）：可破坏物/预生成掉落（ROOM-02，t3 §8.12）。 */
export interface DungeonRoomObject {
  /** u8 binding */
  binding: number
  /** u16 uid（可破坏物 objId / 绑定的 uid） */
  uid: number
  /** u32 itemId（0 = 金币） */
  itemId: number
  /** u32 addInfo（itemId===0 或 dur<=0 时为 count，否则 0） */
  addInfo: number
  /** u16 durability */
  durability: number
  /** u8 upgrade */
  upgrade: number
  /** u16 upgradeValue */
  upgradeValue: number
}

export interface DungeonClearInfo {
  baseExp: number
  rankExp: number
  freeItemId: number
  freeCount: number
  freeBonusGold: number
  goldCardCost: number
  clearMs: number
}

export interface CardSelectState {
  freeIdx: number // 0..3 or 0xff
  goldIdx: number // 0..3 or 0xff
  goldBonusGold: number
  goldItemId: number
  goldCount: number
}


// 既有回调全部保留；新增的协议回调（组队/公会/拍卖/交易/PVP/好友/商店等）作为可选成员由 ProtocolCallbacks 继承而来。
export interface A12Callbacks extends ProtocolCallbacks {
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
    activeQuestSlots: ActiveQuestSlot[]
  }) => void
  onActorLook?: (look: ActorLook) => void
  onSelfStats?: (stats: SelfCharStats) => void
  onAreaUsers?: (village: number, area: number, users: AreaUser[]) => void
  onUserArea?: (u: AreaUser & { village: number; area: number }) => void
  onUserMove?: (actorId: number, x: number, y: number, dir: number, speed: number) => void
  onUserLeave?: (actorId: number) => void
  onChat?: (msg: ChatMsg) => void
  onFatigue?: (used: number, max: number) => void
  onStamina?: (stamina: number) => void
  onCera?: (cera: number) => void
  onExpUp?: (sp: number, level: number, exp: number, winPoint: number) => void
  onBagItems?: (tab: number, rows: BagItemRow[], isDelta: boolean, capacity?: number) => void
  onItemMoved?: (res: {
    ok: boolean
    srcWire: number
    srcSlot: number
    count: number
    dstWire: number
    dstSlot: number
  }) => void
  onStackableUsed?: (ok: boolean, slot: number, wire: number) => void
  onSkills?: (sp: number, skills: SkillSlotRow[]) => void
  onSkillSlotChanged?: (ok: boolean, slotA: number, slotB: number) => void
  onSkillLearned?: (res: {
    ok: boolean
    error: number
    sp: number
    slot: number
    skillId: number
    level: number
  }) => void
  onAcceptableQuests?: (questIds: number[]) => void
  onQuestAccepted?: (questId: number, trigger: number, given: Array<{ slot: number; itemId: number; count: number }>) => void
  onQuestAbandoned?: (questId: number) => void
  onQuestTriggerUpdated?: (questId: number, trigger: number) => void
  onQuestFinished?: (res: {
    ok: boolean
    error: number
    questId: number
    exp: number
    consumed: Array<{ slot: number; count: number }>
    rewards: Array<{ slot: number; itemId: number; count: number; upgrade: number; durability: number }>
    rewardType: number
  }) => void
  onShopBought?: (res: {
    ok: boolean
    error: number
    gold: number
    winPoint: number
    cera: number
    slot: number
    itemId: number
    count: number
  }) => void
  onShopSold?: (res: { ok: boolean; error: number; gold: number; wire: number; slot: number; count: number }) => void
  onEquipRepaired?: (res: { ok: boolean; error: number; gold: number; wire: number; slot: number }) => void
  onStaminaRecovered?: (ok: boolean, gold: number, error: number) => void
  onEquipUpgraded?: (res: {
    ok: boolean
    error: number
    matSlot: number
    matLeft: number
    before: number
    result: number // 0 success, 1 keep, 2 drop, 3 break
    after: number
    slot: number
    yields: Array<{ slot: number; itemId: number; count: number }>
  }) => void
  onEquipDisjointed?: (res: {
    ok: boolean
    error: number
    slot: number
    wire: number
    yields: Array<{ slot: number; itemId: number; count: number }>
  }) => void
  onItemCompounded?: (res: { ok: boolean; error: number }) => void
  onMailList?: (attachments: MailAttachmentRow[], letters: MailLetterRow[], append: boolean, remaining: number) => void
  onMailboxOpened?: (ok: boolean, remaining: number) => void
  onMailExtracted?: (ok: boolean, mailId: number, error: number) => void
  onMailStatChanged?: (ok: boolean, mailId: number, action: number) => void
  onMailSent?: (ok: boolean, error: number) => void
  onNewMailCount?: (count: number) => void
  onDungeonClearList?: (unlocked: Map<number, number>) => void
  onDungeonSelectEntered?: () => void
  onDungeonEntered?: (ok: boolean, error: number) => void
  onDungeonInfo?: (info: { dungeonId: number; difficulty: number; bossX: number; bossY: number }) => void
  onDungeonRoom?: (room: {
    x: number
    y: number
    cleared: boolean
    mapId: number
    monsters: DungeonMonsterSpawn[]
    /** 首访对象条目（ROOM-02，`dungeon.js:245-252`；缺省 []）。 */
    objects?: DungeonRoomObject[]
    /** 首访 hellEnabled 标志（ROOM-02；缺省 false）。 */
    hellEnabled?: boolean
  }) => void
  /**
   * 0:29 重访精简包（8 字节：x,y,seed,hellDifficulty,mode=0；服务端 `dungeon.js:227-231`）。
   * 语义：保留本地已进入房间的状态（已死怪/已破坏物/掉落），只更新坐标与画面（D1/ROOM-02）。
   */
  onDungeonRoomRevisit?: (room: { x: number; y: number; hellDifficulty: number }) => void
  onDungeonPlayStart?: () => void
  onMonsterDied?: (objId: number, drops: GroundDropEntry[]) => void
  onItemPickedUp?: (objId: number, actorId: number, isGold: boolean, goldAmount: number) => void
  onBossDiedRankReq?: () => void
  onDungeonClearReward?: (info: DungeonClearInfo) => void
  onCardState?: (state: CardSelectState) => void
  onCharacterLiveState?: (actorId: number, alive: boolean) => void
  onCoinUsed?: (ok: boolean, actorId: number, error: number) => void
  onUnlockInput?: () => void
  onLog?: (msg: string) => void
  onClose?: (reason: string) => void
  onUnexpectedDisconnect?: (reason: string) => void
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
  private manualClosing = false
  private pendingRpcs = new Map<number, number>() // expected reply id -> expiry timestamp (performance.now())
  private minSpinnerUntil = 0
  public connected = false
  public callbacks: A12Callbacks = {}
  /** 版本专属传输层（默认 A12/ch12，可注入 ch5 等其它实现）；共享层不含任何版本密钥。 */
  private transport: ProtocolTransport
  /** 补齐协议的发送门面（112 个缺口命令），供协议 UI 与集成阶段使用。 */
  public readonly protocol: ProtocolCommands

  constructor(private core: DnfCoreWasm, private gatewayBase = window.location.origin, transport?: ProtocolTransport) {
    this.transport = transport ?? createA12Transport(core)
    this.protocol = new ProtocolCommands((id, body) => this.sendCmd(id, body))
  }

  /** 当前会话使用的传输层 profile（ch12 / ch5 …）。 */
  get transportProfileId(): string {
    return this.transport.profileId
  }

  /** True strictly while awaiting a server protocol reply (drives cursor.img #19..23 rotating golden ring). */
  isWaitingNetwork(): boolean {
    const now = performance.now()
    if (now < this.minSpinnerUntil) return true
    for (const [k, exp] of this.pendingRpcs.entries()) {
      if (now >= exp) this.pendingRpcs.delete(k)
    }
    return this.pendingRpcs.size > 0
  }

  private markRpcPending(expectId: number, minFlashMs = 140, timeoutMs = 4500): void {
    const now = performance.now()
    this.pendingRpcs.set(expectId, now + timeoutMs)
    if (minFlashMs > 0) {
      this.minSpinnerUntil = Math.max(this.minSpinnerUntil, now + minFlashMs)
    }
  }

  private clearRpcPending(replyId: number): void {
    this.pendingRpcs.delete(replyId)
  }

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
    this.manualClosing = false
    this.markRpcPending(1, 220, 6000)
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
        this.pendingRpcs.clear()
        if (!opened) reject(new Error(`连接频道端口 ${port} 失败`))
      }
      ws.onclose = () => {
        const wasConnected = this.connected && !this.manualClosing
        this.connected = false
        this.ws = null
        this.pendingRpcs.clear()
        this.callbacks.onClose?.('频道连接已断开')
        if (wasConnected) {
          this.callbacks.onUnexpectedDisconnect?.('网络连接中断')
        }
      }
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return
        this.recvBuf = concatBytes(this.recvBuf, new Uint8Array(ev.data))
        this.drainFrames()
      }
    })
  }

  close(): void {
    this.manualClosing = true
    this.pendingRpcs.clear()
    if (this.ws) {
      const old = this.ws
      this.ws = null
      this.connected = false
      old.onclose = null
      old.close()
    }
  }

  /** Send a channel command frame (cls=1). 封帧/加密由注入的 transport 完成（默认 A12：13 字节头 + AES-128-ECB）。 */
  sendCmd(id: number, body: Uint8Array = new Uint8Array(0)): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const seq = this.seq++ & 0xffff
    const frame = this.transport.encodeCommand(id, body, seq)
    if (!frame) return
    this.ws.send(frame)
  }

  // ---- High-level C2S commands ----
  login(username: string, ticketOrPassword: string): void {
    this.markRpcPending(1, 180)
    this.sendCmd(1, new ByteWriter().lenStrAscii(username).lenStrAscii(ticketOrPassword).toBytes())
  }
  getUserInfo(actor = 0, mode = 2): void {
    if (actor === 0) this.markRpcPending(1002, 160) // cleared on 0:2 roster/stats
    this.sendCmd(8, new ByteWriter().u16(actor).u8(mode).toBytes())
  }
  createCharacter(job: number, name: string): void {
    this.markRpcPending(5, 180)
    this.sendCmd(5, new ByteWriter().u8(job).lenStrGbk(name).toBytes())
  }
  deleteCharacter(index: number): void {
    this.markRpcPending(6, 180)
    this.sendCmd(6, new ByteWriter().u8(index).toBytes())
  }
  selectCharacter(index: number): void {
    this.markRpcPending(4, 220)
    this.sendCmd(4, new ByteWriter().u8(index).toBytes())
  }
  returnToSelect(): void {
    this.markRpcPending(7, 180)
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
  sendMoveItem(
    srcWire: number,
    srcSlot: number,
    srcItem: number,
    count: number,
    dstWire: number,
    dstSlot: number,
    dstItem: number,
  ): void {
    this.markRpcPending(19, 0)
    this.sendCmd(
      19,
      new ByteWriter()
        .u8(srcWire)
        .u16(srcSlot)
        .u32(srcItem)
        .u32(Math.max(1, count))
        .u8(dstWire)
        .u16(dstSlot)
        .u32(dstItem)
        .toBytes(),
    )
  }
  sendSortItem(wire: number): void {
    this.markRpcPending(1013, 120)
    this.sendCmd(20, new ByteWriter().u8(wire & 0xff).toBytes())
  }
  sendChangeSkillSlot(slotA: number, slotB: number): void {
    this.markRpcPending(30, 0)
    // t8 §5 必修①：ch12 服务端读 u8 tree + u8 A + u8 B（2 字节会被补零成 tree=slotA,a=slotB,b=0 → 静默交换错槽位）
    this.sendCmd(30, encodeChangeSkillSlot(0, slotA, slotB))
  }
  sendBuySkill(skillId: number, count = 1, tree = 0): void {
    this.markRpcPending(31, 140)
    this.sendCmd(31, new ByteWriter().u8(tree & 0xff).u8(skillId & 0xff).u8(Math.max(1, count) & 0xff).toBytes())
  }
  sendUseStackable(slot: number, wire = 0): void {
    this.markRpcPending(47, 0)
    this.sendCmd(47, new ByteWriter().u16(slot).u8(wire & 0xff).toBytes())
  }

  // ---- Quests (1:33, 1:34, 1:35, 1:36) ----
  sendAcceptQuest(questId: number): void {
    this.markRpcPending(33, 160)
    this.sendCmd(33, new ByteWriter().u16(33).u16(questId).toBytes())
  }
  sendGiveupQuest(questId: number): void {
    this.markRpcPending(34, 160)
    this.sendCmd(34, new ByteWriter().u16(34).u16(questId).toBytes())
  }
  sendQuestTrigger(questId: number, flag = 0): void {
    this.markRpcPending(35, 120)
    this.sendCmd(35, new ByteWriter().u16(35).u16(questId).u8(flag & 0xff).toBytes())
  }
  sendFinishQuest(questId: number, selectIdx = -1, repeat = 1): void {
    this.markRpcPending(36, 180)
    this.sendCmd(36, new ByteWriter().u16(36).u16(questId).i16(selectIdx).u16(Math.max(1, repeat)).toBytes())
  }

  // ---- Shop / Sell / Repair / Upgrade / Disjoint / Compound / Stamina ----
  sendBuyItem(itemId: number, count: number, shopId: number): void {
    this.markRpcPending(21, 150)
    this.sendCmd(21, new ByteWriter().u32(itemId).u32(Math.max(1, count)).u32(shopId).toBytes())
  }
  sendSellItem(wire: number, slot: number, count: number): void {
    const c16 = Math.max(1, Math.min(65535, count))
    const check = (wire + slot + c16) >>> 0
    this.markRpcPending(24, 150)
    this.sendCmd(24, new ByteWriter().u8(wire & 0xff).u16(slot).u16(c16).u32(check).toBytes())
  }
  sendRepairEquip(wire: number, slot: number, shopId = 2): void {
    this.markRpcPending(25, 150)
    this.sendCmd(25, new ByteWriter().u8(wire & 0xff).u16(slot).u16(shopId).toBytes())
  }
  sendRecoverStamina(): void {
    this.markRpcPending(9, 150)
    this.sendCmd(9)
  }
  sendUpgradeItem(slot: number, itemId: number, matSlot: number): void {
    this.markRpcPending(83, 200)
    this.sendCmd(83, new ByteWriter().u8(0).u16(slot).u32(itemId).u16(matSlot).toBytes())
  }
  sendDisjointItem(slot: number, wire = 0): void {
    this.markRpcPending(28, 180)
    this.sendCmd(28, new ByteWriter().u16(slot).u8(wire & 0xff).toBytes())
  }
  sendCompoundItem(source: number, mode: 0 | 1, count = 1): void {
    this.markRpcPending(27, 180)
    this.sendCmd(27, new ByteWriter().u32(source).u8(mode).u16(Math.max(1, count)).toBytes())
  }

  // ---- Mailbox (1:99 open, 1:98 extract, 1:144 change stat, 1:97 send) ----
  sendMailboxOpen(): void {
    this.markRpcPending(99, 240) // authentic rotating ring cursor flash while pulling live mail list!
    this.sendCmd(99)
  }
  sendMailExtract(mailId: number): void {
    this.markRpcPending(98, 180)
    this.sendCmd(98, new ByteWriter().u32(mailId).toBytes())
  }
  sendMailChangeStat(mailId: number, action: 0 | 2 | 3): void {
    this.markRpcPending(144, 150)
    this.sendCmd(144, new ByteWriter().u32(mailId).u16(action).toBytes())
  }
  sendMailSend(
    recipient: string,
    gold: number,
    space: number,
    slot: number,
    itemId: number,
    count: number,
    body: string,
  ): void {
    this.markRpcPending(97, 200)
    this.sendCmd(
      97,
      new ByteWriter()
        .lenStrGbk(recipient)
        .u32(Math.max(0, gold))
        .u8(itemId > 0 ? space : 0)
        .u16(itemId > 0 ? slot : 0)
        .u32(itemId > 0 ? itemId : 0)
        .u32(itemId > 0 ? Math.max(1, count) : 0)
        .lenStrGbk(body)
        .u32(0)
        .toBytes(),
    )
  }

  // ---- Full Dungeon Flow (1:15, 1:142, 1:16, 1:40, 1:42..1:49, 1:72..1:75, 1:153) ----
  sendStartGame(): void {
    this.markRpcPending(15, 160)
    this.sendCmd(15)
  }
  sendLeaveDungeonSelect(): void {
    this.sendCmd(142)
  }
  sendSelectDungeon(dungeonId: number, difficulty: number, mode = 0): void {
    this.markRpcPending(16, 220)
    this.sendCmd(16, new ByteWriter().u16(dungeonId).u8(difficulty & 0xff).u8(mode & 0xff).toBytes())
  }
  sendFinishLoading(): void {
    this.sendCmd(40)
  }
  sendDieMonster(objId: number, actorId: number, isObject = false): void {
    this.sendCmd(
      42,
      new ByteWriter()
        .u16(objId)
        .u16(actorId)
        .zero(16)
        .u8(0)
        .zero(5)
        .u8(isObject ? 1 : 0)
        .u8(0)
        .toBytes(),
    )
  }
  sendDieCharacter(x: number, y: number): void {
    this.sendCmd(43, new ByteWriter().u16(Math.max(0, Math.round(x))).u16(Math.max(0, Math.round(y))).toBytes())
  }
  sendUseCoin(actorId: number): void {
    this.markRpcPending(44, 150)
    this.sendCmd(44, new ByteWriter().u16(actorId).toBytes())
  }
  sendGiveupGame(): void {
    this.markRpcPending(45, 200)
    this.sendCmd(45)
  }
  sendGetItem(objId: number, x: number, y: number): void {
    this.sendCmd(
      46,
      new ByteWriter()
        .u16(objId)
        .zero(8)
        .i16(Math.round(x))
        .i16(Math.round(y))
        .zero(2)
        .toBytes(),
    )
  }
  sendMoveMap(x: number, y: number): void {
    this.markRpcPending(48, 160)
    this.sendCmd(48, new ByteWriter().u8(x & 0xff).u8(y & 0xff).toBytes())
  }
  sendPlayResult(score: number, rankCode: number): void {
    // t8 §5 必修③：settlement.playResult 只采信 body[0]（0..100 实时评分，>100 触发服务端回退副本累计分）。
    // 旧 44 字节布局首字节恒 0 → 服务端恒按 0 分算最低段位；现按 encodePlayResult 构造（rawScore/rankCode → A12 百分制）。
    this.sendCmd(49, encodePlayResult(score, rankCode))
  }
  sendScoreScrollState(): void {
    this.sendCmd(72)
  }
  sendCardSelectRightState(): void {
    this.sendCmd(73)
  }
  sendSelectCard(type: 0 | 1, idx: number): void {
    this.markRpcPending(74, 120)
    this.sendCmd(74, new ByteWriter().u8(type).u8(idx & 0x03).toBytes())
  }
  sendEplpCommand(action: 1 | 2, cmd: 0 | 1 | 2): void {
    if (action === 1) this.markRpcPending(75, 180)
    this.sendCmd(75, new ByteWriter().u8(action).u8(cmd).toBytes())
  }
  sendTutorialFlag(flag: number, val = 1): void {
    this.sendCmd(153, new ByteWriter().u32(flag >>> 0).u8(val & 0xff).toBytes())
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
      const plain = this.transport.decodeBody(bodyRaw)
      if (this.transport.dispatchIncoming?.(cls, id, plain)) continue
      this.dispatch(cls, id, new ByteReader(plain))
    }
  }

  private dispatch(cls: number, id: number, r: ByteReader): void {
    const cb = this.callbacks
    if (cls === 1) {
      this.clearRpcPending(id)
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
            ok: false,
            charId: 0,
            actorId: 0,
            fatigueUsed: 0,
            fatigueMax: 156,
            cera: 0,
            village: 1,
            newbie: false,
            activeQuests: [],
            activeQuestSlots: [],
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
        const activeQuestSlots: ActiveQuestSlot[] = []
        for (let i = 0; i < 10; i++) {
          const qid = r.u16()
          const trig = r.u32()
          if (qid !== 0xffff && qid > 0) {
            activeQuests.push(qid)
            activeQuestSlots.push({ questId: qid, trigger: trig })
          }
        }
        const bc = r.u8()
        for (let i = 0; i < bc; i++) { r.u8(); const ml = r.u32(); r.skip(ml) }
        const village = r.u8()
        const newbie = r.u8() === 0
        cb.onSelectResult?.({
          ok: true,
          charId,
          actorId,
          fatigueUsed,
          fatigueMax,
          cera,
          village,
          newbie,
          activeQuests,
          activeQuestSlots,
        })
      } else if (id === 9) {
        const ok = r.u8() === 1
        if (!ok) cb.onStaminaRecovered?.(false, 0, r.u8())
        else cb.onStaminaRecovered?.(true, r.u32(), 0)
      } else if (id === 15) {
        // START_GAME reply（t35 RV-06）：首字节恒 0（不是成功标志），第二个字节才是结果码：
        //   {0, 0x15}    → 成功进入选择界面（A12 安全空分支，dungeon.js:433）
        //   {0, 0x16, 0} → 疲劳不足，拒绝进入（dungeon.js:1223）
        r.u8() // 首字节恒为 0（A12 安全空分支 / 拒绝都写 0），不是成功标志
        const code = r.u8()
        cb.onStartGameResult?.(code)
        if (code === 0x16) {
          cb.onDungeonEntered?.(false, 0x16)
        }
      } else if (id === 16) {
        const ok = r.u8() === 1
        cb.onDungeonEntered?.(ok, ok ? 0 : r.u8())
      } else if (id === 19) {
        const ok = r.u8() === 1
        if (!ok) {
          r.u8() // err 0x15
          const srcWire = r.u8()
          const dstWire = r.u8()
          cb.onItemMoved?.({ ok: false, srcWire, srcSlot: 0, count: 0, dstWire, dstSlot: 0 })
        } else {
          const srcWire = r.u8()
          const srcSlot = r.u16()
          const count = r.u32()
          const dstWire = r.u8()
          const dstSlot = r.u16()
          cb.onItemMoved?.({ ok: true, srcWire, srcSlot, count, dstWire, dstSlot })
        }
      } else if (id === 21) {
        // BUY_ITEM 回包（ch12 每行物品各回一条 1:21，按帧逐条触发 onShopBought；t8 §5：remaining()===4 的
        // Cera 同步分支不适用于 ch12，Cera 走 0:53）。
        const ok = r.u8() === 1
        if (!ok) {
          cb.onShopBought?.({ ok: false, error: r.u8(), gold: 0, winPoint: 0, cera: 0, slot: 0, itemId: 0, count: 0 })
        } else if (r.remaining() >= 28) {
          const gold = r.u32()
          const winPoint = r.u32()
          r.u32()
          const cera = r.u32()
          const slot = r.u16()
          const itemId = r.u32()
          const count = r.u32()
          cb.onShopBought?.({ ok: true, error: 0, gold, winPoint, cera, slot, itemId, count })
        }
      } else if (id === 24) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onShopSold?.({ ok: false, error: r.u8(), gold: 0, wire: 0, slot: 0, count: 0 })
        } else {
          const gold = r.u32()
          const wire = r.u8()
          const slot = r.u16()
          const count = r.u16()
          cb.onShopSold?.({ ok: true, error: 0, gold, wire, slot, count })
        }
      } else if (id === 25) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onEquipRepaired?.({ ok: false, error: r.u8(), gold: 0, wire: 0, slot: 0 })
        } else {
          const gold = r.u32()
          const wire = r.u8()
          const slot = r.u16()
          cb.onEquipRepaired?.({ ok: true, error: 0, gold, wire, slot })
        }
      } else if (id === 27) {
        const ok = r.u8() === 1
        cb.onItemCompounded?.({ ok, error: ok ? 0 : r.u8() })
      } else if (id === 28) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onEquipDisjointed?.({ ok: false, error: r.u8(), slot: 0, wire: 0, yields: [] })
        } else {
          const slot = r.u16()
          const wire = r.u8()
          const n = r.u8()
          const yields: Array<{ slot: number; itemId: number; count: number }> = []
          for (let i = 0; i < n && r.remaining() >= 10; i++) {
            yields.push({ slot: r.u16(), itemId: r.u32(), count: r.u32() })
          }
          cb.onEquipDisjointed?.({ ok: true, error: 0, slot, wire, yields })
        }
      } else if (id === 30) {
        // t8 §5 必修①：ch12 回包 {1, u8 tree, u8 A, u8 B}（旧解析把 tree 当 slotA）
        const ok = r.u8() === 1
        const _tree = r.u8()
        const slotA = r.u8()
        const slotB = r.u8()
        void _tree
        cb.onSkillSlotChanged?.(ok, slotA, slotB)
      } else if (id === 31) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onSkillLearned?.({ ok: false, error: r.u8(), sp: 0, slot: 0xff, skillId: 0, level: 0 })
        } else {
          r.u8() // tree
          const sp = r.u16()
          r.u16() // sfp
          const slot = r.u8()
          const skillId = r.u8()
          const level = r.u8()
          cb.onSkillLearned?.({ ok: true, error: 0, sp, slot, skillId, level })
        }
      } else if (id === 33) {
        const ok = r.u8() === 1
        if (ok) {
          const questId = r.u16()
          const trigger = r.u32()
          const n = r.u8()
          const given: Array<{ slot: number; itemId: number; count: number }> = []
          for (let i = 0; i < n && r.remaining() >= 10; i++) {
            given.push({ slot: r.u16(), itemId: r.u32(), count: r.u32() })
          }
          cb.onQuestAccepted?.(questId, trigger, given)
        }
      } else if (id === 34) {
        const ok = r.u8() === 1
        if (ok) cb.onQuestAbandoned?.(r.u16())
      } else if (id === 35) {
        const ok = r.u8() === 1
        if (ok) cb.onQuestTriggerUpdated?.(r.u16(), r.u32())
      } else if (id === 36) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onQuestFinished?.({
            ok: false,
            error: r.u8(),
            questId: 0,
            exp: 0,
            consumed: [],
            rewards: [],
            rewardType: 0,
          })
        } else {
          const questId = r.u16()
          r.u8()
          const exp = r.u32()
          const cn = r.u8()
          const consumed: Array<{ slot: number; count: number }> = []
          for (let i = 0; i < cn && r.remaining() >= 7; i++) {
            r.u8()
            consumed.push({ slot: r.u16(), count: r.u32() })
          }
          const rewardType = r.remaining() >= 1 ? r.u8() : 0
          const rewards: Array<{ slot: number; itemId: number; count: number; upgrade: number; durability: number }> = []
          if (rewardType === 0 && r.remaining() >= 1) {
            const rn = r.u8()
            for (let i = 0; i < rn && r.remaining() >= 13; i++) {
              rewards.push({
                slot: r.u16(),
                itemId: r.u32(),
                count: r.u32(),
                upgrade: r.u8(),
                durability: r.u16(),
              })
            }
          }
          cb.onQuestFinished?.({ ok: true, error: 0, questId, exp, consumed, rewards, rewardType })
        }
      } else if (id === 44) {
        const ok = r.u8() === 1
        if (!ok) cb.onCoinUsed?.(false, 0, r.u8())
        else cb.onCoinUsed?.(true, r.u16(), 0)
      } else if (id === 46) {
        // GET_ITEM 回包（drops.js：成功 {1}；背包满 {0, 4}）—— t8 §5 交互缺口：原来无此分支，失败无提示。
        const ok = r.u8() === 1
        cb.onGetItemResult?.(ok, ok ? 0 : r.u8())
      } else if (id === 48) {
        // MOVE_MAP 回包（tower.js/dungeon.js：成功 {1}；失败 {0, 19 不相邻/不存在, 22 禁用}）—— 原靠 4.5s 超时消 spinner。
        const ok = r.u8() === 1
        cb.onMoveMapResult?.(ok, ok ? 0 : r.u8())
      } else if (id === 49) {
        // SET_PLAY_RESULT 回包 {1}；Boss 已死未结算时服务端随后发 0:34 + 0:35。
        cb.onPlayResultAck?.(r.u8() === 1)
      } else if (id === 47) {
        const ok = r.u8() === 1
        if (!ok) {
          r.u8()
          const wire = r.u8()
          cb.onStackableUsed?.(false, 0, wire)
        } else {
          const slot = r.u16()
          const wire = r.u8()
          cb.onStackableUsed?.(true, slot, wire)
        }
      } else if (id === 74) {
        const ok = r.u8() === 1
        if (ok) {
          let freeIdx = 0xff
          let goldIdx = 0xff
          let goldBonusGold = 0
          let goldItemId = 0
          let goldCount = 0
          for (let i = 0; i < 4 && r.remaining() >= 4; i++) {
            const fOwner = r.u8()
            const gOwner = r.u8()
            if (fOwner !== 0xff) freeIdx = i
            if (gOwner !== 0xff) goldIdx = i
            const recCnt = r.u8()
            if (recCnt === 2 && r.remaining() >= 16) {
              r.u32() // 0
              goldBonusGold = r.u32()
              goldItemId = r.u32()
              goldCount = r.u32()
            } else if (recCnt === 1 && r.remaining() >= 8) {
              r.u32()
              goldBonusGold = r.u32()
            }
            if (r.remaining() >= 1) r.u8()
          }
          cb.onCardState?.({ freeIdx, goldIdx, goldBonusGold, goldItemId, goldCount })
        }
      } else if (id === 83) {
        const ok = r.u8() === 1
        if (!ok) {
          cb.onEquipUpgraded?.({
            ok: false,
            error: r.u8(),
            matSlot: 0,
            matLeft: 0,
            before: 0,
            result: 1,
            after: 0,
            slot: 0,
            yields: [],
          })
        } else {
          r.u8() // mode
          const matSlot = r.u16()
          const matLeft = r.u32()
          r.u8() // ticket
          const before = r.u8()
          const result = r.u8()
          const after = r.u8()
          const slot = r.u16()
          const yields: Array<{ slot: number; itemId: number; count: number }> = []
          if (result === 3 && r.remaining() >= 1) {
            const yn = r.u8()
            for (let i = 0; i < yn && r.remaining() >= 10; i++) {
              yields.push({ slot: r.u16(), itemId: r.u32(), count: r.u32() })
            }
          }
          cb.onEquipUpgraded?.({ ok: true, error: 0, matSlot, matLeft, before, result, after, slot, yields })
        }
      } else if (id === 97) {
        const ok = r.u8() === 1
        cb.onMailSent?.(ok, ok ? 0 : r.u8())
      } else if (id === 98) {
        const ok = r.u8() === 1
        cb.onMailExtracted?.(ok, ok ? r.u32() : 0, ok ? 0 : r.u8())
      } else if (id === 99) {
        const ok = r.u8() === 1
        cb.onMailboxOpened?.(ok, ok && r.remaining() >= 2 ? r.u16() : 0)
      } else if (id === 144) {
        const ok = r.u8() === 1
        if (!ok) cb.onMailStatChanged?.(false, 0, 0)
        else cb.onMailStatChanged?.(true, r.u32(), r.u16())
      } else {
        // 112 个补齐命令的回包（cls=1）由协议层分发（见 protocol/dispatch.ts）。
        dispatchProtocolReply(cb, id, r)
      }
      return
    }

    // cls === 0 notifications
    switch (id) {
      case 1:
        cb.onChannelKey?.()
        break
      case 2: {
        this.clearRpcPending(1002)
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
          r.u16() // actorId
          const exp = r.u32()
          const blobLen = r.u32()
          if (blobLen >= 82 && r.remaining() >= blobLen) {
            const blob = r.bytes(blobLen)
            const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
            const hpMax = dv.getUint32(0, true)
            const mpMax = dv.getUint32(4, true)
            const str = Math.floor(dv.getUint16(8, true) / 10)
            const vit = Math.floor(dv.getUint16(10, true) / 10)
            const int = Math.floor(dv.getUint16(12, true) / 10)
            const spr = Math.floor(dv.getUint16(14, true) / 10)
            const fireRes = Math.floor(dv.getInt16(16, true) / 10)
            const waterRes = Math.floor(dv.getInt16(18, true) / 10)
            const darkRes = Math.floor(dv.getInt16(20, true) / 10)
            const lightRes = Math.floor(dv.getInt16(22, true) / 10)
            const invLimit = dv.getUint32(58, true)
            const hpRegen = Math.floor(dv.getUint16(62, true) / 10)
            const mpRegen = Math.floor(dv.getUint16(64, true) / 10)
            const moveSpeed = dv.getUint32(66, true) / 10
            const attackSpeed = dv.getInt16(70, true) / 10
            const castSpeed = dv.getInt16(72, true) / 10
            const hitRecovery = Math.floor(dv.getUint16(74, true) / 10)
            const jumpPower = Math.floor(dv.getUint16(76, true) / 10)
            const weight = dv.getUint32(78, true)
            const stamina = blobLen >= 83 ? blob[82] : 100

            const wornDetailed: WornEquipEntry[] = []
            const learnedSkills: Array<{ skillId: number; level: number }> = []
            if (r.remaining() >= 2) {
              r.u8() // userState
              const wn = r.u8()
              for (let i = 0; i < wn && r.remaining() >= 25; i++) {
                const slot = r.u8()
                const itemId = r.u32()
                const gradeSeed = r.u32()
                const upgrade = r.u8()
                const durability = r.u16()
                r.u32() // 0xFFFFFFFF
                const enchant = r.u32()
                r.u8() // ampType
                r.u16() // ampVal
                if (slot < 9 && r.remaining() >= 4) {
                  const sockLen = r.u32()
                  if (sockLen <= 64 && r.remaining() >= sockLen) r.skip(sockLen)
                }
                r.u32() // A12 extra u32
                if (itemId > 0) {
                  wornDetailed.push({ slot, itemId, upgrade, gradeSeed, durability, seal: 0, enchant })
                }
              }
              if (r.remaining() >= 2) {
                r.u8() // skillStyle
                const skCnt = r.u8()
                for (let i = 0; i < skCnt && r.remaining() >= 2; i++) {
                  const skillId = r.u8()
                  const level = r.u8()
                  learnedSkills.push({ skillId, level })
                }
              }
            }
            cb.onSelfStats?.({
              exp, hpMax, mpMax, str, vit, int, spr,
              fireRes, waterRes, darkRes, lightRes,
              hpRegen, mpRegen, hitRecovery, jumpPower,
              invLimit, weight, moveSpeed, attackSpeed, castSpeed, stamina,
              wornDetailed, learnedSkills,
            })
          }
        }
        break
      }
      case 5: {
        // DUNGEON_CLEAR_LIST: u16 count + N*(u16 dgId, u8 maxDiff)
        const cnt = r.u16()
        const unlocked = new Map<number, number>()
        for (let i = 0; i < cnt && r.remaining() >= 3; i++) {
          const dgId = r.u16()
          const maxD = r.u8()
          unlocked.set(dgId, maxD)
        }
        cb.onDungeonClearList?.(unlocked)
        break
      }
      case 6: {
        cb.onUserLeave?.(r.u16())
        break
      }
      case 12: {
        const type = r.u8()
        const actorId = r.u16()
        const savePos = r.pos
        let text = ''
        if (r.remaining() >= 5) {
          const maybeLenDirect = new DataView(r['data'].buffer, r['data'].byteOffset + r.pos, 4).getUint32(0, true)
          if (maybeLenDirect > 0 && maybeLenDirect <= r.remaining() - 4) {
            text = r.lenStrGbk()
          } else {
            r.pos = savePos + 1
            text = r.lenStrGbk()
          }
        }
        if (text) cb.onChat?.({ type, actorId, text })
        break
      }
      case 13:
      case 14: {
        this.clearRpcPending(1013)
        // tab 0 = Bag, tab 1 = Avatar, tab 2 = Personal Safe/Cargo (has extra u16 capacity in 0:13!)
        const tab = r.u8()
        const capacity = id === 13 && tab === 2 ? r.u16() : undefined
        const n = r.u16()
        const rows: BagItemRow[] = []
        for (let i = 0; i < n && r.remaining() >= 25; i++) {
          const slot = r.u16()
          const itemId = r.u32()
          const count = r.u32()
          const upgrade = r.u8()
          const durability = r.u16()
          const seal = r.u8()
          const enchant = r.u32()
          r.u8() // ampType
          r.u16() // ampVal
          if (tab === 1 && itemId > 0 && r.remaining() >= 38) {
            const sockLen = r.u32()
            if (sockLen <= 64 && r.remaining() >= sockLen) r.skip(sockLen)
          }
          r.u32() // A12 extra u32
          rows.push({ tab, slot, itemId, count, upgrade, durability, seal, enchant })
        }
        cb.onBagItems?.(tab, rows, id === 14, capacity)
        break
      }
      case 19: {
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
        // quests.js sendQuestList: u8 ch.level + u16 avail.length + N * u16 questId
        r.u8() // level byte!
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
      case 27: {
        cb.onDungeonSelectEntered?.()
        break
      }
      case 28: {
        // dungeonInfoBody: u16 dg + u8 diff + u8 maze + u8 bx + u8 by
        const dungeonId = r.u16()
        const difficulty = r.u8()
        r.u8() // maze
        const bossX = r.u8()
        const bossY = r.u8()
        cb.onDungeonInfo?.({ dungeonId, difficulty, bossX, bossY })
        break
      }
      case 29: {
        // A12 0:29 enterRoomBody（dungeon.js:227-255）：
        //   u8 x + u8 y + u32 seed + u8 hellDifficulty + u8 mode
        //   mode=0：重访已进入过的房间，仅 8 字节（客户端保留本地状态，D1/ROOM-02）
        //   mode=1/2：首访未清/已清，随后 u16 mapId + u8 mobCnt + N×14B 怪物行
        //             + u8 objCount + N×(u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal)
        //             + u8 hellEnabled
        const x = r.u8()
        const y = r.u8()
        r.u32() // seed
        const hellDifficulty = r.remaining() >= 1 ? r.u8() : 0
        const mode = r.remaining() >= 1 ? r.u8() : 0
        // 只按 mode 或包长判定重访（不猜测其它字段）：mode=0 → 重访；mode=1/2 但不足完整首访头部（余 < 4）→ 重访。
        if (mode === 0 || r.remaining() < 4) {
          cb.onDungeonRoomRevisit?.({ x, y, hellDifficulty })
          break
        }
        const cleared = mode === 2
        const mapId = r.u16()
        const mobCnt = r.u8()
        const monsters: DungeonMonsterSpawn[] = []
        for (let i = 0; i < mobCnt && r.remaining() >= 14; i++) {
          r.u16() // hellWave
          const spawnIndex = r.u32()
          const objId = r.u16()
          const monsterId = r.u16()
          const level = r.u8()
          const role = r.u8()
          r.u8(); r.u8()
          // 怪物元素形状保持五字段（tests/acceptance/d1-revisit-acceptance.test.ts deepEqual 断言）。
          monsters.push({ spawnIndex, objId, monsterId, level, role })
        }
        // ROOM-02 首访对象条目 + hellEnabled（尾字节缺失时安全降级为 [] / false，兼容旧帧）。
        const objects: DungeonRoomObject[] = []
        if (r.remaining() >= 1) {
          const objCount = r.u8()
          for (let i = 0; i < objCount && r.remaining() >= 16; i++) {
            const binding = r.u8()
            const uid = r.u16()
            const itemId = r.u32()
            const addInfo = r.u32()
            const durability = r.u16()
            const upgrade = r.u8()
            const upgradeValue = r.u16()
            objects.push({ binding, uid, itemId, addInfo, durability, upgrade, upgradeValue })
          }
        }
        const hellEnabled = r.remaining() >= 1 ? r.u8() !== 0 : false
        cb.onDungeonRoom?.({ x, y, cleared, mapId, monsters, objects, hellEnabled })
        break
      }
      case 30: {
        cb.onDungeonPlayStart?.()
        break
      }
      case 31: {
        cb.onBossDiedRankReq?.()
        break
      }
      case 32: {
        const actorId = r.u16()
        const alive = r.u8() !== 0
        cb.onCharacterLiveState?.(actorId, alive)
        break
      }
      case 33: {
        if (r.remaining() >= 1) cb.onStamina?.(r.u8())
        break
      }
      case 35: {
        // CLEAR_REWARD (settlement.js sendClear lines 111-132)
        const baseExp = r.u32()
        const rankExp = r.u32()
        r.u32(); r.u32(); r.u8()
        r.skip(36) // 9 * u32
        const itemCnt = r.u8()
        for (let i = 0; i < itemCnt && r.remaining() >= 15; i++) r.skip(15)
        let freeItemId = 0
        let freeCount = 0
        let freeBonusGold = 0
        for (let i = 0; i < 4 && r.remaining() >= 1; i++) {
          const rec = r.u8()
          if (rec === 2 && r.remaining() >= 16) {
            r.u32()
            freeBonusGold = r.u32()
            freeItemId = r.u32()
            freeCount = r.u32()
          } else if (rec === 1 && r.remaining() >= 8) {
            r.u32()
            freeBonusGold = r.u32()
          }
        }
        const goldCardCost = r.remaining() >= 4 ? r.u32() : 0
        r.skip(8) // 4 goldCard + 4 pcroomCard
        const clearMs = r.remaining() >= 4 ? r.u32() : 10000
        cb.onDungeonClearReward?.({
          baseExp,
          rankExp,
          freeItemId,
          freeCount,
          freeBonusGold,
          goldCardCost,
          clearMs,
        })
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
        r.skip(6) // u16 sp2 + 2*u16(0)
        const winPt = r.remaining() >= 4 ? r.u32() : 0
        cb.onExpUp?.(sp, lv, totalExp, winPt)
        break
      }
      case 38: {
        // DIE_MONSTER notification: u16 objId + u8 dropCnt + N*(u16 obj, u32 item, u32 count, u16 dur, u8, u16, u32, u16 = 21 bytes)
        const objId = r.u16()
        const dropCnt = r.u8()
        const drops: GroundDropEntry[] = []
        for (let i = 0; i < dropCnt && r.remaining() >= 21; i++) {
          const dObj = r.u16()
          const itemId = r.u32()
          const count = r.u32()
          const durability = r.u16()
          r.skip(1 + 2 + 4 + 2)
          drops.push({ objId: dObj, itemId, count, durability })
        }
        cb.onMonsterDied?.(objId, drops)
        break
      }
      case 39: {
        const objId = r.u16()
        const actorId = r.u16()
        const isGold = r.u8() === 1
        const goldAmt = isGold ? r.u32() : 0
        cb.onItemPickedUp?.(objId, actorId, isGold, goldAmt)
        break
      }
      case 53: {
        // t8 §5 必修②：0:53 CERA = u8 1 + u32 余额（5 字节）。旧代码直接 u32 读 → 最低字节 0x01 混入金额。
        if (r.remaining() >= 5) {
          const flag = r.u8()
          if (flag === 1) cb.onCera?.(r.u32())
        } else if (r.remaining() >= 4) {
          cb.onCera?.(r.u32())
        }
        break
      }
      case 97: {
        // mail.js buildList (lines 126-139)
        const attLen = r.u8()
        const append = r.u8() === 1
        const attachments: MailAttachmentRow[] = []
        for (let i = 0; i < attLen && r.remaining() >= 20; i++) {
          const mailId = r.u32()
          r.u32()
          const sender = r.lenStrGbk()
          const gold = r.u32()
          const itemId = r.u32()
          const seal = r.u8()
          const count = r.u32()
          const durability = r.u16()
          const upgrade = r.u8()
          r.u32() // enchant
          r.u8() // ampType
          r.u16() // ampVal
          r.u32() // 0
          r.u32() // mailId repeat
          attachments.push({ mailId, sender, gold, itemId, seal, count, durability, upgrade })
        }
        const remaining = r.remaining() >= 2 ? r.u16() : 0
        const letLen = r.remaining() >= 2 ? r.u16() : 0
        const letters: MailLetterRow[] = []
        for (let i = 0; i < letLen && r.remaining() >= 12; i++) {
          const mailId = r.u32()
          r.u32()
          const sender = r.lenStrGbk()
          const body = r.lenStrGbk()
          r.u32()
          const state = r.u16()
          letters.push({ mailId, sender, body, state })
        }
        cb.onMailList?.(attachments, letters, append, remaining)
        break
      }
      case 99: {
        if (r.remaining() >= 2) cb.onNewMailCount?.(r.u16())
        break
      }
      case 136: {
        cb.onUnlockInput?.()
        break
      }
      default:
        // 66+ 个新增下行通知由协议层分发（见 protocol/dispatch.ts）。
        if (!dispatchProtocolNotify(cb, id, r)) {
          // 未识别的下行号保持静默（不破坏既有行为）
        }
        break
    }
  }
}
