// A12 下行通知（cls=0）解码器：覆盖 t8 §4 的 66 个缺口 + 4 个 sendToArea 补充号。
// 每个解码函数的字段宽度取自 scripts-ch12/lib/*.js 的 writer() 调用顺序（见 docs/impl/protocol-layer.md）。
// 解码结果以「一个通知一个结构化对象」返回，由 A12Client.dispatch 分发给 A12Callbacks 的可选新回调。

import { ByteReader, decodeGbk } from './codec'
import { S2C } from './ids'
import type {
  AltarCountdown,
  AltarItems,
  AltarResult,
  AltarSpawn,
  AltarStartMap,
  AuctionList,
  AuctionRow,
  AuctionRowKind,
  CashShopStatus,
  DropNotice,
  FriendListEntry,
  FriendStatus,
  GameOptions,
  GmAuth,
  GmQueryAccount,
  GuildInfo,
  GuildMemberLeft,
  GuildMembersPage,
  GuildMemberRow,
  ItemLockListEntry,
  MegaphoneMessage,
  MentorInvite,
  MentorList,
  MentorListEntry,
  MentorResult,
  NpcFavorEntry,
  PartyInfo,
  PartyInvite,
  PartyAccepted,
  PartyKick,
  PartyIpEntry,
  PartyMemberSlot,
  PartySelectionState,
  PlayResult,
  PrivateStoreStock,
  PrivateStoreTitle,
  PvpDeath,
  PvpRankRow,
  PvpReady,
  PvpRecord,
  PvpResult,
  PvpRoom,
  PvpRoomState,
  PvpSeats,
  PvpStart,
  SecretShopSale,
  StoryPause,
  TowerFloor,
  TowerInfo,
  TowerRanking,
  TowerRankEntry,
  TowerReward,
  TradeDoneEntry,
  TradeOffer,
  TradeStateEntry,
  WhisperMessage,
} from './types'

// ---------------------------------------------------------------------------
// 组队
// ---------------------------------------------------------------------------

/** 0:3 选择界面成员状态（party.beginSelection）：u8 人数 + N×(u16 actor, u8 1)。 */
export function decodePartySelection(r: ByteReader): PartySelectionState {
  const n = r.u8()
  const members: Array<{ actor: number; ready: boolean }> = []
  for (let i = 0; i < n && r.remaining() >= 3; i++) members.push({ actor: r.u16(), ready: r.u8() === 1 })
  return { members }
}

/**
 * 0:7 邀请（t35 RV-01）：按 u8 type 区分两种真实布局
 * - type=0 组队（party.js:278）：u16 邀请者 actor + u8 0 + u32 参数 + u16 已用疲劳 + u16 健康度（11 字节）
 * - type=1 交易（trade.js:60）：u16 邀请者 actor + u8 1 + u32 参数 + u32 创建时间（10 字节）
 * 保留 type 字段，由 dispatch 按 type 分派 onPartyInvite / onTradeInvite。
 */
export function decodePartyInvite(r: ByteReader): PartyInvite {
  const actor = r.u16()
  const type = r.u8()
  if (type === 1) {
    const arg = r.u32()
    const createdAt = r.remaining() >= 4 ? r.u32() : 0
    return { type, actor, arg, fatigueUsed: 0, stamina: 0, createdAt }
  }
  const arg = r.u32()
  const fatigueUsed = r.remaining() >= 2 ? r.u16() : 0
  const stamina = r.remaining() >= 2 ? r.u16() : 100
  return { type, actor, arg, fatigueUsed, stamina }
}

/**
 * 0:8 邀请被接受（t35 RV-02）：按 u8 type 区分
 * - type=0 组队（party.js:327）：u16 应答者 actor + u8 0 + u32 邀请方 actor（7 字节）
 * - type=1 交易（trade.js beginPeer）：u16 应答者 actor + u8 1 + u32 参数 + u8 0 + u32 对方创建时间（12 字节）
 */
export function decodePartyAccepted(r: ByteReader): PartyAccepted {
  const actor = r.u16()
  const type = r.u8()
  if (type === 1) {
    const arg = r.u32()
    r.u8() // 固定 0
    const createdAt = r.remaining() >= 4 ? r.u32() : 0
    return { type, actor, inviterActor: 0, arg, createdAt }
  }
  const inviterActor = r.u32()
  return { type, actor, inviterActor }
}

/**
 * 0:9 队伍信息（party.infoBody）。模式 0 全量 / 1 仅标题与上限 / 2 成员与队长 / 3 解散。
 * 布局：u16 1 + u16 队伍号 + u8 模式
 *   + 模式≤1：[u8 标题 + (标题 0 → u32 0) + u8 上限 + u8 0 + u16 0xFFFF + u8 0]
 *   + 模式 0/2：4×(u16 actor, u8 present) + u8 队长 + u8 0
 */
export function decodePartyInfo(r: ByteReader): PartyInfo {
  if (r.remaining() >= 2) r.u16() // 常量 1
  const partyId = r.u16()
  const mode = r.u8()
  const info: PartyInfo = {
    mode, partyId, title: 0, customName: '', capacity: 4, members: [], leader: 0,
  }
  if (mode <= 1) {
    info.title = r.u8()
    if (info.title === 0) r.u32()
    info.capacity = r.u8()
    r.u8()
    r.u16()
    r.u8()
  }
  if (mode === 0 || mode === 2) {
    const members: PartyMemberSlot[] = []
    for (let i = 0; i < 4; i++) {
      const actor = r.u16()
      const flag = r.u8()
      members.push({ seat: i, actor, present: actor !== 0xffff && flag !== 0xff })
    }
    info.members = members
    info.leader = r.u8()
    r.u8()
  }
  return info
}

/** 0:10 踢出队员（party.js:401）：u8 座位 + u8 0。 */
export function decodePartyKick(r: ByteReader): PartyKick {
  return { seat: r.u8() }
}

/** 0:11 P2P 地址（party.sendNetwork）：u8 数 + N×(u16 actor, u32 inner, u32 outer, u16 port, u32 account, u8 nat, u32 mtu, u8 stamina)。 */
export function decodePartyIpInfo(r: ByteReader): PartyIpEntry[] {
  const n = r.u8()
  const out: PartyIpEntry[] = []
  // 每条 = u16 actor + u32 inner + u32 outer + u16 port + u32 account + u8 nat + u32 mtu + u8 stamina = 22 字节
  for (let i = 0; i < n && r.remaining() >= 22; i++) {
    out.push({
      actor: r.u16(), innerIp: r.u32(), outerIp: r.u32(), port: r.u16(),
      accountId: r.u32(), nat: r.u8(), mtu: r.u32(), stamina: r.u8(),
    })
  }
  return out
}

/** 0:26 房主座位（party.js:427 / dungeon.js:445）：u8 座位。 */
export function decodePartyHost(r: ByteReader): number {
  return r.u8()
}

// ---------------------------------------------------------------------------
// 交易
// ---------------------------------------------------------------------------

/** 0:15 交易栏更新（trade.js:227）：u16 槽 + u32 物品/0xFFFFFFFF + u32 数量 + u8 强化 + u16 耐久 + u32 0 + u8 0 + u16 0 + u32 均价。 */
export function decodeTradeOffer(r: ByteReader): TradeOffer {
  const tslot = r.u16()
  const itemId = r.u32()
  const count = r.u32()
  const upgrade = r.u8()
  const durability = r.u16()
  r.u32(); r.u8(); r.u16()
  const avgPrice = r.remaining() >= 4 ? r.u32() : 0
  return { tslot, itemId, count, upgrade, durability, avgPrice }
}

/** 0:16 交易关闭：u8 0 + u8 0（只读两个字节以兼容其它值的帧）。 */
export function decodeTradeClose(r: ByteReader): { code: number; reason: number } {
  return { code: r.u8(), reason: r.u8() }
}

/** 0:17 交易状态：u16 actor + u8 状态。 */
export function decodeTradeState(r: ByteReader): TradeStateEntry {
  return { actor: r.u16(), state: r.u8() }
}

/** 0:18 交易完成：u16 数量 + N×(u16 交易槽, u16 背包槽)。 */
export function decodeTradeDone(r: ByteReader): TradeDoneEntry[] {
  const n = r.u16()
  const out: TradeDoneEntry[] = []
  for (let i = 0; i < n && r.remaining() >= 4; i++) out.push({ tradeSlot: r.u16(), bagSlot: r.u16() })
  return out
}

// ---------------------------------------------------------------------------
// 决斗
// ---------------------------------------------------------------------------

/** 0:41 房间列表（pvp.roomsBody）。 */
export function decodePvpRooms(r: ByteReader): PvpRoom[] {
  const n = r.u16()
  const rooms: PvpRoom[] = []
  for (let i = 0; i < n && r.remaining() >= 20; i++) {
    const id = r.u16()
    const title = r.u8()
    const name = title === 0 ? r.lenStrGbk() : ''
    const state = r.u8()
    const host = r.u8()
    const map = r.u16()
    const mode = r.u8()
    const seats = []
    for (let s = 0; s < 8; s++) seats.push({ team: r.u8(), actor: r.u16() })
    const hasPassword = r.u8() === 1
    const extra = r.u32()
    rooms.push({ id, title, name, state, host, map, mode, seats, hasPassword, extra })
  }
  return rooms
}

/** 0:42 房间状态：u16 id + u8 状态 + u8 房主 + u16 地图 + u8 模式 + u32 扩展。 */
export function decodePvpRoomState(r: ByteReader): PvpRoomState {
  const id = r.u16()
  const state = r.u8()
  const host = r.u8()
  const map = r.u16()
  const mode = r.u8()
  const extra = r.u32()
  return { id, state, host, map, mode, extra }
}

/** 0:43 座位：u16 id + u8 模式 + u8 8 + 8×(u8 座位, u8 队伍, u16 actor)。 */
export function decodePvpSeats(r: ByteReader): PvpSeats {
  const id = r.u16()
  const mode = r.u8()
  const count = r.u8()
  const seats: Array<{ seat: number; team: number; actor: number }> = []
  for (let i = 0; i < count && r.remaining() >= 4; i++) seats.push({ seat: r.u8(), team: r.u8(), actor: r.u16() })
  return { id, mode, seats }
}

/** 0:44 准备：u8 座位 + u8 是否准备。 */
export function decodePvpReady(r: ByteReader): PvpReady {
  return { seat: r.u8(), ready: r.u8() === 1 }
}

/** 0:45 开战：u8 地图 + u8 模式。 */
export function decodePvpStart(r: ByteReader): PvpStart {
  return { map: r.u8(), mode: r.u8() }
}

/** 0:46 阵亡：u8 阵亡座位 + u8 击杀者座位（255 无）。 */
export function decodePvpDeath(r: ByteReader): PvpDeath {
  return { seat: r.u8(), killerSeat: r.u8() }
}

/** 0:47 结算（pvp.js:623-629）：u8 胜者座 + u32 胜点 + u8 段位 + i32 经验增减 + u8 排名数 + N×行 + u16 第一名 actor + u16 0xFFFF + u32 0 + u8 平局。 */
export function decodePvpResult(r: ByteReader): PvpResult {
  const winnerSeat = r.u8()
  const winPoint = r.u32()
  const grade = r.u8()
  const expDelta = r.i32()
  const n = r.u8()
  const rows: PvpRankRow[] = []
  // 每条 = u16 actor + u32 score + u8 grade + u32 exp + u32 lower + u32 upper + u32 kills + u32 deaths = 27 字节
  for (let i = 0; i < n && r.remaining() >= 27; i++) {
    rows.push({
      actor: r.u16(), score: r.u32(), grade: r.u8(), exp: r.u32(),
      lower: r.u32(), upper: r.u32(), kills: r.u32(), deaths: r.u32(),
    })
  }
  const firstActor = r.u16()
  r.u16()
  r.u32()
  const draw = r.remaining() >= 1 ? r.u8() === 1 : false
  return { winnerSeat, winPoint, grade, expDelta, rows, firstActor, draw }
}

/** 0:48 战绩（pvp.js:622）：u32 胜 + u32 负 + u32 决斗经验 + u32 下限 + u32 上限 + u8 段位 + u8 0。 */
export function decodePvpRecord(r: ByteReader): PvpRecord {
  const wins = r.u32()
  const losses = r.u32()
  const exp = r.u32()
  const lower = r.u32()
  const upper = r.u32()
  const grade = r.u8()
  r.u8()
  return { wins, losses, exp, lower, upper, grade }
}

// ---------------------------------------------------------------------------
// 好友 / 黑名单 / 师徒
// ---------------------------------------------------------------------------

/** 0:54 / 0:55 好友上下线（friends.js:52,64）：u8 频道 + lenStr 名字 + u8 对方拉黑我。 */
export function decodeFriendStatus(r: ByteReader, online: boolean): FriendStatus {
  const channel = r.u8()
  const name = r.lenStrGbk()
  const blocksMe = r.u8() === 1
  return { online, channel, name, blocksMe }
}

/** 0:56 好友列表（friends.js:34-43）：u8 数 + N×(u8 频道, u8 拉黑, u8 在线, 30 字节名字, u16 等级, u8 职业, u8 转职, u32 角色id, u8 频道)。 */
export function decodeFriendList(r: ByteReader): FriendListEntry[] {
  const n = r.u8()
  const out: FriendListEntry[] = []
  for (let i = 0; i < n && r.remaining() >= 42; i++) {
    const channel = r.u8()
    const blocksMe = r.u8() === 1
    const online = r.u8() === 1
    const name = r.fixedGbk(30)
    const level = r.u16()
    const job = r.u8()
    const growByte = r.u8()
    const characterId = r.u32()
    r.u8()
    out.push({ channel, blocksMe, online, name, level, job, growByte, characterId })
  }
  return out
}

/** 0:73 师徒邀请（mentor.js:81）：u16 等级 + lenStr 名字。 */
export function decodeMentorInvite(r: ByteReader): MentorInvite {
  return { level: r.u16(), name: r.lenStrGbk() }
}

/** 0:74 师徒答复结果（mentor.js:105,115）：u8 决定 + u8 0/1/2 + u8 等级 + lenStr 名字。 */
export function decodeMentorResult(r: ByteReader): MentorResult {
  return { decision: r.u8(), relation: r.u8(), level: r.u8(), name: r.lenStrGbk() }
}

function decodeMentorEntry(r: ByteReader): MentorListEntry {
  const channel = r.u8()
  const level = r.u8()
  const name = r.lenStrGbk()
  r.u8()
  const expLevel = r.u8()
  const expInLevel = r.u32()
  const expSpan = r.u32()
  return { channel, level, name, expLevel, expInLevel, expSpan }
}

/** 1:82 师徒列表（mentor.sendList）：u8 1 + 师父条目 + u8 徒弟数 + 徒弟条目×N。 */
export function decodeMentorList(r: ByteReader): MentorList {
  r.u8() // 1
  const master = decodeMentorEntry(r)
  const n = r.u8()
  const students: MentorListEntry[] = []
  for (let i = 0; i < n && r.remaining() >= 10; i++) students.push(decodeMentorEntry(r))
  return { master, students }
}

// ---------------------------------------------------------------------------
// 公会
// ---------------------------------------------------------------------------

/** 0:139 / 0:152 职位：u8 职位（无公会 5）。 */
export function decodeGuildGrade(r: ByteReader): number {
  return r.u8()
}

/** 0:70 公会信息（guild.js:81-82）。 */
export function decodeGuildInfo(r: ByteReader): GuildInfo {
  const name = r.lenStrGbk()
  const isMaster = r.u8() === 1
  const level = r.u8()
  const levelActive = r.u8() !== 0
  const members = r.u16()
  r.u8() // 2
  const points = r.u32()
  const rank = r.u8()
  const experience = r.u32()
  const skillPoints = r.u16()
  r.u8() // 技能数 0
  const message = r.lenStrGbk()
  r.u8(); r.u8(); r.u32()
  return { name, isMaster, level, levelActive, members, points, rank, experience, skillPoints, message }
}

/** 0:71 公会创建（guild.js:185）：u32 公会id + lenStr 名字。 */
export function decodeGuildCreated(r: ByteReader): { guildId: number; name: string } {
  return { guildId: r.u32(), name: r.lenStrGbk() }
}

/** 0:59 成员离开（guild.js:331）：u32 公会 + u32 目标 + u8 1/2 + lenStr 公会名 + lenStr 名字。 */
export function decodeGuildMemberLeft(r: ByteReader): GuildMemberLeft {
  return { guildId: r.u32(), characterId: r.u32(), action: r.u8(), guildName: r.lenStrGbk(), name: r.lenStrGbk() }
}

/** 0:153 公会公告：lenStr 公告。 */
export function decodeGuildMessage(r: ByteReader): string {
  return r.lenStrGbk()
}

/** 0:159 公会邀请：lenStr 公会名 + lenStr 邀请人。 */
export function decodeGuildInvitation(r: ByteReader): { guildName: string; inviterName: string } {
  return { guildName: r.lenStrGbk(), inviterName: r.lenStrGbk() }
}

/** 0:160 公会邀请结果：u8 结果 + [接受时 lenStr 名字]。 */
export function decodeGuildInvitationResult(r: ByteReader): { decision: number; name: string } {
  const decision = r.u8()
  const name = r.remaining() > 0 ? r.lenStrGbk() : ''
  return { decision, name }
}

/** 0:161 新会长：lenStr 名字。 */
export function decodeGuildDelegated(r: ByteReader): string {
  return r.lenStrGbk()
}

/** 1:70 / 1:150 / 1:149 / 1:151 成员列表（guild.sendMembers）。 */
export function decodeGuildMembers(r: ByteReader, cmd: number): GuildMembersPage {
  const ok = r.u8() === 1
  if (!ok) {
    return { cmd, guildId: 0, guildName: '', points: 0, totalMembers: 0, members: [], append: false }
  }
  const guildId = r.u32()
  const append = cmd === S2C_CMD_CALL_GUILD_MEMBERS_NEXT || cmd === S2C_CMD_CALL_GUILD_ALL_MEMBERS_NEXT
  let guildName = ''
  let points = 0
  let totalMembers = 0
  if (!append) {
    guildName = r.lenStrGbk()
    points = r.u32()
    totalMembers = r.u16()
  }
  const count = r.u8()
  const members: GuildMemberRow[] = []
  for (let i = 0; i < count && r.remaining() >= 5; i++) {
    const name = r.lenStrGbk()
    const memo = r.lenStrGbk()
    const level = r.u16()
    const job = r.u8()
    const growByte = r.u8()
    const channel = r.u8()
    r.u8(); r.u8()
    const grade = r.u8()
    r.u32()
    members.push({ name, memo, level, job, growByte, channel, grade })
  }
  return { cmd, guildId, guildName, points, totalMembers, members, append }
}

const S2C_CMD_CALL_GUILD_MEMBERS = 70
const S2C_CMD_CALL_GUILD_ALL_MEMBERS = 150
const S2C_CMD_CALL_GUILD_MEMBERS_NEXT = 149
const S2C_CMD_CALL_GUILD_ALL_MEMBERS_NEXT = 151

// ---------------------------------------------------------------------------
// 拍卖
// ---------------------------------------------------------------------------

function decodeAuctionItem(r: ByteReader): { seal: boolean; itemId: number; upgrade: number; count: number; durability: number } {
  const seal = r.u8() === 1
  const itemId = r.u32()
  const upgrade = r.u8()
  const count = r.u32()
  const durability = r.u16()
  r.u32(); r.u8(); r.u16(); r.u32(); r.u32(); r.u32(); r.u32()
  return { seal, itemId, upgrade, count, durability }
}

/**
 * 1:196 搜索回包 / 1:198 我的上架 / 1:199 我的竞拍（auction.rowsBody）。
 * kind 由调用方按命令号给出：196=search、198=mine、199=bids。
 */
export function decodeAuctionList(r: ByteReader, kind: AuctionRowKind): AuctionList {
  const ok = r.u8() === 1
  if (!ok) return { kind, ok: false, error: r.remaining() >= 1 ? r.u8() : 0, total: 0, rows: [] }
  let total = 0
  let count = 0
  if (kind === 'mine') count = r.u8()
  else if (kind === 'search') { total = r.u32(); count = r.u16() }
  else { count = r.u16(); total = count }
  // 搜索行回包实际含 u32 总数；某些搜索路径（1:196）由 search() 传入 total。空结果时 total 保持 0。
  const rows: AuctionRow[] = []
  for (let i = 0; i < count && r.remaining() >= 20; i++) {
    const lo = r.u32()
    const hi = r.u32()
    const auctionId = lo
    const price = r.u32()
    const buyout = r.u32()
    if (kind === 'search') r.u32()
    const sellerName = r.fixedGbk(kind === 'search' ? 21 : 13)
    let highestBid = 0
    if (kind === 'bids') { highestBid = r.u32(); r.u32() }
    const hoursLeft = r.u8()
    const item = decodeAuctionItem(r)
    if (kind === 'search') r.u32()
    // rowsBody 的 id 是 u32 低 32 位 + u32 0（u64），因此第二项恒为 0，这里只保留低 32 位。
    void hi
    rows.push({ auctionId, price, buyout, sellerName, highestBid, hoursLeft, item })
  }
  return { kind, ok: true, error: 0, total, rows }
}

/** 1:130 黑名单列表：u8 1 + u8 数 + N×(lenStr 名字 + u8 年-1900 + u8 月-1 + u8 日)。 */
export function decodeBlacklist(r: ByteReader): { ok: boolean; entries: Array<{ name: string; year: number; month: number; day: number }> } {
  const ok = r.u8() === 1
  if (!ok) return { ok: false, entries: [] }
  const n = r.u8()
  const entries: Array<{ name: string; year: number; month: number; day: number }> = []
  for (let i = 0; i < n && r.remaining() >= 7; i++) {
    const name = r.lenStrGbk()
    entries.push({ name, year: r.u8(), month: r.u8(), day: r.u8() })
  }
  return { ok: true, entries }
}

/** 1:192 均价：{1, u32 均价}。 */
export function decodeAuctionAverage(r: ByteReader): { ok: boolean; price: number } {
  const ok = r.u8() === 1
  return { ok, price: ok ? r.u32() : 0 }
}

// ---------------------------------------------------------------------------
// 个人商店
// ---------------------------------------------------------------------------

/** 1:86 浏览摊位回包：{1, u16 店主, u8 件数, N×(u16 格, u32 单价, u32 物品, u32 数量, u8 强化, u16 耐久, u32 附魔, u8 增幅类型, u16 增幅数值)}；失败 {0, 3}。 */
export function decodePrivateStoreBrowse(r: ByteReader): {
  ok: boolean; error: number; sellerActor: number
  listings: Array<{ slot: number; price: number; itemId: number; count: number; upgrade: number; durability: number; enchant: number; amplifyType: number; amplifyValue: number }>
} {
  const ok = r.u8() === 1
  if (!ok) return { ok: false, error: r.u8(), sellerActor: 0, listings: [] }
  const sellerActor = r.u16()
  const n = r.u8()
  const listings = []
  // 每条 = u16 slot + u32 price + u32 itemId + u32 count + u8 upgrade + u16 durability + u32 enchant + u8 ampType + u16 ampVal = 24 字节
  for (let i = 0; i < n && r.remaining() >= 24; i++) {
    listings.push({
      slot: r.u16(), price: r.u32(), itemId: r.u32(), count: r.u32(), upgrade: r.u8(),
      durability: r.u16(), enchant: r.u32(), amplifyType: r.u8(), amplifyValue: r.u16(),
    })
  }
  return { ok: true, error: 0, sellerActor, listings }
}

/** 1:85 购买回包：成功 {1, u32 金币, u32 胜点, u32 点券, u16 槽位, u32 物品, u32 数量, u8 强化, u16 耐久, u32 附魔, u8 增幅类型, u16 增幅数值}。 */
export function decodePrivateStoreBuy(r: ByteReader): {
  ok: boolean; error: number; gold: number; winPoint: number; cera: number; slot: number
  itemId: number; count: number; upgrade: number; durability: number; enchant: number
  amplifyType: number; amplifyValue: number
} {
  const ok = r.u8() === 1
  if (!ok) {
    return {
      ok: false, error: r.u8(), gold: 0, winPoint: 0, cera: 0, slot: 0, itemId: 0, count: 0,
      upgrade: 0, durability: 0, enchant: 0, amplifyType: 0, amplifyValue: 0,
    }
  }
  const gold = r.u32()
  const winPoint = r.u32()
  const cera = r.u32()
  const slot = r.u16()
  const itemId = r.u32()
  const count = r.u32()
  const upgrade = r.u8()
  const durability = r.u16()
  const enchant = r.u32()
  const amplifyType = r.u8()
  const amplifyValue = r.u16()
  return {
    ok: true, error: 0, gold, winPoint, cera, slot, itemId, count, upgrade, durability,
    enchant, amplifyType, amplifyValue,
  }
}

/** 0:82 售出通知（privatestore.js:129）：u8 1 + u32 金币 + u32 物品 + u16 摊位格 + u32 数量 + lenStr 买家名 + u32 金额 + u32 0。 */
export function decodeStoreSold(r: ByteReader): {
  gold: number; itemId: number; slot: number; count: number; buyerName: string; amount: number
} {
  const ok = r.u8() === 1
  const gold = r.u32()
  const itemId = r.u32()
  const slot = r.u16()
  const count = r.u32()
  const buyerName = r.lenStrGbk()
  const amount = r.u32()
  r.u32()
  void ok
  return { gold, itemId, slot, count, buyerName, amount }
}

/** 0:83 摊位库存：u16 格 + u32 剩余。 */
export function decodeStoreStock(r: ByteReader): PrivateStoreStock {
  return { slot: r.u16(), left: r.u32() }
}

/** 0:81 摊位标题：u16 actor + lenStr 标题（收摊时发送 u32 0，即标题为空）。 */
export function decodeStoreTitle(r: ByteReader): PrivateStoreTitle {
  return { actor: r.u16(), title: r.lenStrGbk() }
}

// ---------------------------------------------------------------------------
// 物品 / 强化 / 时装
// ---------------------------------------------------------------------------

/** 0:270 物品锁列表：u16 数 + N×(u8 空间, u16 槽, u8 1, u32 0)。 */
export function decodeItemLockList(r: ByteReader): ItemLockListEntry[] {
  const n = r.u16()
  const out: ItemLockListEntry[] = []
  for (let i = 0; i < n && r.remaining() >= 8; i++) {
    out.push({ space: r.u8(), slot: r.u16(), locked: r.u8() === 1, unlockSeconds: r.u32() })
  }
  return out
}

/** 0:66 商城状态：u16 2 + u8 kind + u32 剩余秒；或 u16 7 + u16 新容量。 */
export function decodeCashShopStatus(r: ByteReader): CashShopStatus {
  const tag = r.u16()
  if (tag === 7) return { kind: 7, remainSeconds: 0, cargoCapacity: r.u16() }
  return { kind: r.u8(), remainSeconds: r.u32(), cargoCapacity: 0 }
}

/** 0:219 副职业信息：u8 放弃次数 + u8 副职业 + u32 等级 + u32 耐久 + u8 配方数 + N×u32。 */
export function decodeExpertInfo(r: ByteReader): { giveups: number; expertJob: number; machineLevel: number; endurance: number; recipes: number[] } {
  const giveups = r.u8()
  const expertJob = r.u8()
  const machineLevel = r.u32()
  const endurance = r.u32()
  const n = r.u8()
  const recipes: number[] = []
  for (let i = 0; i < n && r.remaining() >= 4; i++) recipes.push(r.u32())
  return { giveups, expertJob, machineLevel, endurance, recipes }
}

/** 0:220 分解店信息：u16 actor + lenStr 标题 + u32 手续费 + u16 x + u16 y。 */
export function decodeDisjointStoreInfo(r: ByteReader): { actor: number; title: string; fee: number; x: number; y: number } {
  return { actor: r.u16(), title: r.lenStrGbk(), fee: r.u32(), x: r.u16(), y: r.u16() }
}

/** 0:231 分解店关闭：u16 actor。 */
export function decodeDisjointStoreClosed(r: ByteReader): number {
  return r.u16()
}

/** 0:233 共享特效：u16 actor + u32 物品。 */
export function decodeSharedEffect(r: ByteReader): { actor: number; itemId: number } {
  return { actor: r.u16(), itemId: r.u32() }
}

/** 0:208 好感度：u16 数 + N×(u16 NPC, u16 好感)。 */
export function decodeNpcFavor(r: ByteReader): NpcFavorEntry[] {
  const n = r.u16()
  const out: NpcFavorEntry[] = []
  for (let i = 0; i < n && r.remaining() >= 4; i++) out.push({ npc: r.u16(), favor: r.u16() })
  return out
}

/** 0:209 心情：u16 数 + N×(u16 NPC, u8 0)。 */
export function decodeNpcMood(r: ByteReader): number[] {
  const n = r.u16()
  const out: number[] = []
  for (let i = 0; i < n && r.remaining() >= 3; i++) { out.push(r.u16()); r.u8() }
  return out
}

/** 0:283 神秘商店：u32 数 + N×(u32 物品, u8 类型, u32 价格, u32 限购, u32 材料, u32 材料数, u8 0)。 */
export function decodeSecretShop(r: ByteReader): SecretShopSale[] {
  const n = r.u32()
  const out: SecretShopSale[] = []
  for (let i = 0; i < n && r.remaining() >= 22; i++) {
    const itemId = r.u32()
    const type = r.u8()
    const price = r.u32()
    const limit = r.u32()
    const material = r.u32()
    const materialCount = r.u32()
    r.u8()
    out.push({ itemId, type, price, limit, material, materialCount })
  }
  return out
}

// ---------------------------------------------------------------------------
// 塔 / 祭坛
// ---------------------------------------------------------------------------

/** 0:154 塔信息：u32 副本 + u16 总层数 + u8 0。 */
export function decodeTowerInfo(r: ByteReader): TowerInfo {
  const dungeonId = r.u32()
  const totalFloors = r.u16()
  r.u8()
  return { dungeonId, totalFloors }
}

/** 0:155 塔楼层：u16 floor + u32 seed + u16 mapId + u8 数 + N×(u32 spawnIdx, u16 objId, u16 怪物, u8 lv, u8 kind, u8 0, u8 0) + u8 0。 */
export function decodeTowerFloor(r: ByteReader): TowerFloor {
  const floor = r.u16()
  const seed = r.u32()
  const mapId = r.u16()
  const n = r.u8()
  const monsters: TowerFloor['monsters'] = []
  for (let i = 0; i < n && r.remaining() >= 12; i++) {
    monsters.push({
      spawnIndex: r.u32(), objId: r.u16(), monsterId: r.u16(), level: r.u8(), kind: r.u8(),
    })
    r.u8(); r.u8()
  }
  if (r.remaining() >= 1) r.u8()
  return { floor, seed, mapId, monsters }
}

/**
 * 0:156 塔排行：u32 elapsed + u32 floor + u8 1 + u32 1 + u8 1 + 6 条记录。
 * 记录（tower.writeRankingRecord）：lenStr 名 + u8 job + u8 grow + 3×(u32 0, u8 0, u8 0) + u16 层 + u32 ms + u32 rank；
 * writeEmptyRankingRecord 4×(u32 0, u8 0, u8 0) 与「空名 + job 0 + grow 0 + 3 组」的布局等价（lenStr('')=u32 0），故统一按记录解码。
 */
export function decodeTowerRanking(r: ByteReader): TowerRanking {
  const elapsed = r.u32()
  const floor = r.u32()
  r.u8(); r.u32(); r.u8()
  const entries: TowerRankEntry[] = []
  for (let i = 0; i < 6 && r.remaining() >= 8; i++) {
    const name = r.lenStrGbk()
    const job = r.u8()
    const growType = r.u8()
    for (let m = 1; m < 4; m++) { r.u32(); r.u8(); r.u8() }
    entries.push({ name, job, growType, floor: r.u16(), ms: r.u32(), rank: r.u32() })
  }
  return { elapsed, floor, entries }
}

/** 0:157 塔奖励：u32 exp + 4×(u8 数 + N×(u32 itemId, u32 addInfo))。 */
export function decodeTowerReward(r: ByteReader): TowerReward {
  const exp = r.u32()
  const cards: Array<{ itemId: number; addInfo: number }> = []
  for (let seat = 0; seat < 4 && r.remaining() >= 1; seat++) {
    const n = r.u8()
    for (let i = 0; i < n && r.remaining() >= 8; i++) cards.push({ itemId: r.u32(), addInfo: r.u32() })
  }
  return { exp, cards }
}

/** 0:158 可再入场：u8。 */
export function decodeTowerEplp(r: ByteReader): boolean {
  return r.u8() === 1
}

/** 0:222 祭坛结算：6×u32 (time, rounds, bestTime, bestRound, maxRounds, exp)。 */
export function decodeAltarResult(r: ByteReader): AltarResult {
  return {
    time: r.u32(), rounds: r.u32(), bestTime: r.u32(), bestRound: r.u32(), maxRounds: r.u32(), exp: r.u32(),
  }
}

/** 0:223 祭坛奖励展示：u8 rounds + u8 maxRounds + 4×(u8 数 + N×(u32 itemId, u32 addInfo))。 */
export function decodeAltarItems(r: ByteReader): AltarItems {
  const rounds = r.u8()
  const maxRounds = r.u8()
  const seats: Array<Array<{ itemId: number; addInfo: number }>> = []
  for (let seat = 0; seat < 4 && r.remaining() >= 1; seat++) {
    const n = r.u8()
    const list: Array<{ itemId: number; addInfo: number }> = []
    for (let i = 0; i < n && r.remaining() >= 8; i++) list.push({ itemId: r.u32(), addInfo: r.u32() })
    seats.push(list)
  }
  return { rounds, maxRounds, seats }
}

/** 0:224 祭坛刷怪：u16 数 + N×15 字节 (u8 attr, u16 uid, u16 怪物, u8 kind, u8 lv, u16 scale, u16 x, u16 y, u16 z) + u16 interval。 */
export function decodeAltarSpawn(r: ByteReader): AltarSpawn {
  const n = r.u16()
  const monsters: AltarSpawn['monsters'] = []
  for (let i = 0; i < n && r.remaining() >= 15; i++) {
    monsters.push({
      attr: r.u8(), uid: r.u16(), monsterId: r.u16(), kind: r.u8(), level: r.u8(),
      scale: r.u16(), x: r.u16(), y: r.u16(), z: r.u16(),
    })
  }
  const interval = r.remaining() >= 2 ? r.u16() : 0
  return { monsters, interval }
}

/** 0:225 祭坛进入房间：u8 x + u8 y + u32 seed + u8 hellDiff + u8 mode + u16 mapId + u8 0 + u8 0 + u8 0。 */
export function decodeAltarStartMap(r: ByteReader): AltarStartMap {
  return {
    x: r.u8(), y: r.u8(), seed: r.u32(), hellDiff: r.u8(), mode: r.u8(), mapId: r.u16(),
  }
}

/** 0:226 祭坛副本信息：u16 dungeonId + u8 diff + u8 maze + u8 bx + u8 by + u8 sealX + u8 sealY + u8 flag。 */
export function decodeAltarDungeonInfo(r: ByteReader): { dungeonId: number; difficulty: number; maze: number; bossX: number; bossY: number; sealX: number; sealY: number; flag: number } {
  return {
    dungeonId: r.u16(), difficulty: r.u8(), maze: r.u8(), bossX: r.u8(), bossY: r.u8(),
    sealX: r.u8(), sealY: r.u8(), flag: r.u8(),
  }
}

/** 0:227 祭坛疯狂属性：u32 怪物 id + u8 attr。 */
export function decodeAltarCrazy(r: ByteReader): { monsterId: number; attr: number } {
  return { monsterId: r.u32(), attr: r.u8() }
}

/** 0:229 祭坛倒计时：u8 回合 + u32 倒计时毫秒。 */
export function decodeAltarCountdown(r: ByteReader): AltarCountdown {
  return { round: r.u8(), countdownMs: r.u32() }
}

// ---------------------------------------------------------------------------
// 副本 / 结算 / 系统
// ---------------------------------------------------------------------------

/** 0:34 通关评分（settlement.js:242）：u8 rankByte + u32 clearMs + u8 timeBonus + u8 rawScore。 */
export function decodePlayResult(r: ByteReader): PlayResult {
  return { rankByte: r.u8(), clearMs: r.u32(), timeBonus: r.u8(), rawScore: r.u8() }
}

/** 0:40 副本内丢弃（drops.js）：u16 actor + i16 x + i16 y + u16 obj + u32 物品 + u8 强化 + u32 数量 + u16 耐久 + u32 附魔 + u8 增幅类型 + u16 增幅值 + u32 0。 */
export function decodeDropNotice(r: ByteReader): DropNotice {
  const actorId = r.u16()
  const x = r.i16()
  const y = r.i16()
  const obj = r.u16()
  const itemId = r.u32()
  const upgrade = r.u8()
  const count = r.u32()
  const durability = r.u16()
  const enchant = r.u32()
  const amplifyType = r.u8()
  const amplifyValue = r.u16()
  r.u32()
  return { actorId, x, y, obj, itemId, upgrade, count, durability, enchant, amplifyType, amplifyValue }
}

/** 0:183 剧情暂停：u16 actor + u8 暂停。 */
export function decodeStoryPause(r: ByteReader): StoryPause {
  return { actorId: r.u16(), pause: r.u8() === 1 }
}

/** 0:176 漫画关闭：u8 0。 */
export function decodeComicCut(r: ByteReader): void {
  r.u8()
}

/** 0:187 游戏设置：u32 48 + 48 字节 + u32 键位长 + 键位 + u32 0 + u32 0。 */
export function decodeGameOptions(r: ByteReader): GameOptions {
  const optLen = r.u32()
  const options = r.bytes(Math.min(optLen, 256))
  const keyLen = r.u32()
  const keyBindings = r.bytes(Math.min(keyLen, 1024))
  r.u32(); r.u32()
  return { options, keyBindings }
}

/** 0:252 GM 鉴权：u8 isGm + u32 账号 + u32 角色 + 32 字节令牌。 */
export function decodeGmAuth(r: ByteReader): GmAuth {
  const isGm = r.u8() === 1
  const accountId = r.u32()
  const characterId = r.u32()
  const raw = r.bytes(32)
  let end = raw.length
  while (end > 0 && raw[end - 1] === 0) end--
  return { isGm, accountId, characterId, token: end > 0 ? decodeGbk(raw.subarray(0, end)) : '' }
}

/** 0:138 查账号：u32 账号 id（0xFFFFFFFF 无）+ [lenStr 名字]。 */
export function decodeGmQueryAccount(r: ByteReader): GmQueryAccount {
  const accountId = r.u32()
  const name = accountId === 0xffffffff || r.remaining() < 4 ? '' : r.lenStrGbk()
  return { accountId, name }
}

/** 0:191 免费复活币资格：u8 0 可领 / 1 不可领。 */
export function decodeFreeCoinEligibility(r: ByteReader): boolean {
  return r.u8() === 0
}

/** 0:197 拍卖行开放：u8 1。 */
export function decodeAuctionServiceState(r: ByteReader): boolean {
  return r.u8() === 1
}

/** 0:65 私聊/公会/师徒聊天（social.chatBody）：u8 type + u8 err + lenStr 名字 + u8 1 + lenStr 文本。 */
export function decodeWhisper(r: ByteReader): WhisperMessage {
  const type = r.u8()
  const error = r.u8()
  const name = r.lenStrGbk()
  if (r.remaining() >= 1) r.u8()
  const text = r.lenStrGbk()
  return { type, error, name, text }
}

/** 0:130 喇叭：u8 type + u8 频道 + u16 actor + lenStr 名字 + lenStr 文本。 */
export function decodeMegaphone(r: ByteReader): MegaphoneMessage {
  return { type: r.u8(), channel: r.u8(), actor: r.u16(), name: r.lenStrGbk(), text: r.lenStrGbk() }
}

// 用于对外抛出「未处理通知」的调试信息
export function describeUnhandledS2c(id: number, r: ByteReader): string {
  const preview = Array.from(r.bytes(Math.min(16, r.remaining()))).map(b => b.toString(16).padStart(2, '0')).join(' ')
  return `未处理下行通知 0:${id} len=${r.length()} hex=${preview}`
}