// 协议层公共类型：与 A12Callbacks 解耦，供 protocol-ui（t22）与集成阶段引用。
// 所有字段名/宽度依据 scripts-ch12/lib/*.js 的 writer()/reader 实现（见 docs/impl/protocol-layer.md 对照表）。

// ============================ 组队（party.js） ============================

export interface PartyMemberSlot {
  seat: number
  actor: number
  /** 0xFF = 空位（脚本写 u8 0xFF 或 0） */
  present: boolean
}

/** 0:9 队伍信息（party.infoBody）。模式 0 全量 / 1 仅标题与上限 / 2 成员与队长 / 3 解散。 */
export interface PartyInfo {
  mode: number
  partyId: number
  title: number
  customName: string
  capacity: number
  members: PartyMemberSlot[]
  leader: number
}

export interface PartyInvite {
  /** 0 = 组队邀请（party.js:278）；1 = 交易邀请（trade.js:60，t35 RV-01）。 */
  type: number
  actor: number
  arg: number
  /** 仅 type=0 有意义（0:7 组队体尾部 u16）；type=1 时为 0。 */
  fatigueUsed: number
  /** 仅 type=0 有意义（0:7 组队体尾部 u16）；type=1 时为 0。 */
  stamina: number
  /** 仅 type=1 有意义：交易邀请的创建时间（0:7 交易体尾部 u32）。 */
  createdAt?: number
}

export interface PartyAccepted {
  /** 0 = 组队邀请被接受（party.js:327，7 字节）；1 = 交易邀请被接受（trade.js beginPeer，12 字节，t35 RV-02）。 */
  type: number
  actor: number
  /** 仅 type=0 有意义：邀请方 actor；type=1 时为 0（交易体该位置是 arg）。 */
  inviterActor: number
  /** 仅 type=1 有意义：交易参数（0:8 交易体 u32）。 */
  arg?: number
  /** 仅 type=1 有意义：对方创建时间（0:8 交易体尾部 u32）。 */
  createdAt?: number
}

export interface PartySelectionState {
  members: Array<{ actor: number; ready: boolean }>
}

export interface PartyKick {
  seat: number
}

export interface PartyIpEntry {
  actor: number
  innerIp: number
  outerIp: number
  port: number
  accountId: number
  nat: number
  mtu: number
  stamina: number
}

// ============================ 交易（trade.js） ============================

export interface TradeOffer {
  /** 交易槽 3..26；金币 0 */
  tslot: number
  /** 0xFFFFFFFF 表示取回清空 */
  itemId: number
  /** 数量或品级种子 */
  count: number
  upgrade: number
  durability: number
  avgPrice: number
}

export interface TradeStateEntry {
  actor: number
  state: number
}

export interface TradeDoneEntry {
  tradeSlot: number
  bagSlot: number
}

export interface TradeInvite {
  actor: number
  arg: number
  createdAt: number
}

export interface TradeAccepted {
  actor: number
  arg: number
  createdAt: number
}

// ============================ 决斗（pvp.js） ============================

export interface PvpRoomSeat {
  team: number
  actor: number
}

export interface PvpRoom {
  id: number
  title: number
  name: string
  state: number
  host: number
  map: number
  /** 线上模式 0..4 */
  mode: number
  seats: PvpRoomSeat[]
  hasPassword: boolean
  extra: number
}

export interface PvpRoomState {
  id: number
  state: number
  host: number
  map: number
  mode: number
  extra: number
}

export interface PvpSeats {
  id: number
  mode: number
  seats: Array<{ seat: number; team: number; actor: number }>
}

export interface PvpReady {
  seat: number
  ready: boolean
}

export interface PvpStart {
  map: number
  mode: number
}

export interface PvpDeath {
  seat: number
  killerSeat: number
}

export interface PvpRankRow {
  actor: number
  score: number
  grade: number
  exp: number
  lower: number
  upper: number
  kills: number
  deaths: number
}

export interface PvpResult {
  winnerSeat: number
  winPoint: number
  grade: number
  expDelta: number
  rows: PvpRankRow[]
  firstActor: number
  draw: boolean
}

export interface PvpRecord {
  wins: number
  losses: number
  exp: number
  lower: number
  upper: number
  grade: number
}

// ============================ 好友 / 黑名单 / 师徒 ============================

export interface FriendListEntry {
  channel: number
  blocksMe: boolean
  online: boolean
  name: string
  level: number
  job: number
  growByte: number
  characterId: number
}

export interface FriendStatus {
  online: boolean
  channel: number
  name: string
  blocksMe: boolean
}

export interface FriendAddResult {
  name: string
  level: number
  job: number
  growByte: number
  characterId: number
  channel: number
}

export interface BlacklistEntry {
  name: string
  year: number
  month: number
  day: number
}

export interface MentorInvite {
  level: number
  name: string
}

export interface MentorResult {
  decision: number
  /** 0/1 我是师父 / 2 对方是师父 */
  relation: number
  level: number
  name: string
}

export interface MentorListEntry {
  channel: number
  level: number
  name: string
  expLevel: number
  expInLevel: number
  expSpan: number
}

export interface MentorList {
  master: MentorListEntry | null
  students: MentorListEntry[]
}

// ============================ 公会（guild.js） ============================

export interface GuildMemberRow {
  name: string
  memo: string
  level: number
  job: number
  growByte: number
  channel: number
  grade: number
}

export interface GuildMembersPage {
  /** 1:70 / 1:150 */
  cmd: number
  guildId: number
  guildName: string
  points: number
  totalMembers: number
  members: GuildMemberRow[]
  /** 是否为续页（1:149 / 1:151） */
  append: boolean
}

export interface GuildInfo {
  name: string
  isMaster: boolean
  level: number
  levelActive: boolean
  members: number
  points: number
  rank: number
  experience: number
  skillPoints: number
  message: string
}

export interface GuildCreated {
  guildId: number
  name: string
}

export interface GuildMemberLeft {
  guildId: number
  characterId: number
  /** 1 退出 / 2 开除 */
  action: number
  guildName: string
  name: string
}

export interface GuildInvitation {
  guildName: string
  inviterName: string
}

export interface GuildInvitationResult {
  decision: number
  name: string
}

export interface GuildGradeResult {
  ok: boolean
  error: number
  name: string
  grade: number
}

export interface GuildSecedeResult {
  ok: boolean
  error: number
  /** 1 退出 / 2 开除 */
  action: number
  guildName: string
  name: string
}

export interface GuildSimpleResult {
  ok: boolean
  error: number
}

// ============================ 拍卖（auction.js） ============================

export interface AuctionItemBlock {
  seal: boolean
  itemId: number
  upgrade: number
  /** 数量 / 品级种子（wireCount） */
  count: number
  durability: number
}

export type AuctionRowKind = 'search' | 'mine' | 'bids'

export interface AuctionRow {
  auctionId: number
  price: number
  buyout: number
  sellerName: string
  highestBid: number
  hoursLeft: number
  item: AuctionItemBlock
}

export interface AuctionList {
  kind: AuctionRowKind
  ok: boolean
  error: number
  total: number
  rows: AuctionRow[]
}

// ============================ 个人商店（privatestore.js） ============================

export interface PrivateStoreListing {
  slot: number
  price: number
  itemId: number
  count: number
  upgrade: number
  durability: number
  enchant: number
  amplifyType: number
  amplifyValue: number
}

export interface PrivateStoreBrowse {
  ok: boolean
  error: number
  sellerActor: number
  listings: PrivateStoreListing[]
}

export interface PrivateStoreBought {
  ok: boolean
  error: number
  gold: number
  winPoint: number
  cera: number
  slot: number
  itemId: number
  count: number
  upgrade: number
  durability: number
  enchant: number
  amplifyType: number
  amplifyValue: number
}

export interface PrivateStoreSold {
  gold: number
  itemId: number
  slot: number
  count: number
  buyerName: string
  amount: number
}

export interface PrivateStoreStock {
  slot: number
  left: number
}

export interface PrivateStoreTitle {
  actor: number
  title: string
}

// ============================ 物品 / 强化 / 时装 ============================

export interface DeleteItemsRequestEntry {
  reason: number
  slot: number
  itemId: number
  count: number
}

export interface DeleteItemsResult {
  ok: boolean
  error: number
  space: number
  entries: Array<{ slot: number; count: number }>
}

export interface ItemLockResult {
  cmd: number
  ok: boolean
  error: number
  wire: number
  slot: number
  unlockSeconds: number
}

export interface ItemLockListEntry {
  space: number
  slot: number
  locked: boolean
  unlockSeconds: number
}

export interface LotteryResult {
  ok: boolean
  error: number
  /** 成功且有礼盒：源槽 + 结果；否则 C# 兼容的「删除」回包只有 slot */
  boxSlot: number
  resultSlot: number
  itemId: number
  count: number
  durability: number
  upgrade: number
  amplifyType: number
  amplifyValue: number
  /** 回包只有 u8 1 + u16 槽（非礼盒可丢弃删除路径） */
  deleteOnly: boolean
}

export interface UseEtcItemResult {
  ok: boolean
  error: number
  slot: number
  effectType: number
  amount: number
  bonusSp: number
  bonusTp: number
}

export interface BoosterResult {
  ok: boolean
  error: number
  slot: number
  remaining: number
  rewards: Array<{ itemId: number; count: number }>
}

export interface MultiBoxResult {
  ok: boolean
  error: number
  kind: number
  boxSlot: number
  keySlot: number
  entries: Array<{ slot: number; itemId: number; count: number; durability: number; notice: boolean }>
}

export interface FreeCoinResult {
  ok: boolean
  granted: boolean
}

export interface ModItemAttrResult {
  ok: boolean
  error: number
  waxSlot: number
  remaining: number
  operation: number
}

export interface AmplifyResult {
  ok: boolean
  error: number
  mode: number
  matSlot: number
  matLeft: number
  equipSlot: number
  amplifyType: number
  amplifyValue: number
}

export interface BeadEnchantResult {
  ok: boolean
  error: number
}

export interface CompoundAvatarResult {
  ok: boolean
  error: number
  consumed: Array<{ space: number; slot: number; count: number }>
  resultSlot: number
  itemId: number
  remainingSeconds: number
  durability: number
  option: number
  sockets: Uint8Array
}

export interface UseEmblemResult {
  ok: boolean
  error: number
  used: Array<{ slot: number; left: number }>
}

export interface DisjointAvatarResult {
  ok: boolean
  error: number
  slot: number
  yields: Array<{ slot: number; itemId: number; count: number }>
}

export interface AddAvatarSocketResult {
  ok: boolean
  error: number
  avatarSlot: number
  toolSlot: number
}

// ============================ 商业 / 副职业 / NPC / 邮件 ============================

export interface CashShopBuyResult {
  ok: boolean
  error: number
  category: number
  goodsId: number
  ordinal: number
  total: number
  rewards: Array<{ itemId: number; count: number }>
}

export interface CashShopStatus {
  kind: number
  remainSeconds: number
  cargoCapacity: number
}

export interface VendingMachineResult {
  ok: boolean
  error: number
  slot: number
  materialLeft: number
  rewardItemId: number
  rewardCount: number
  changes: Uint8Array[]
}

export interface SecretShopBuyResult {
  ok: boolean
  error: number
  gold: number
  slot: number
  itemId: number
  count: number
  amplifyType: number
  amplifyValue: number
  materialKey: number
  materialLeft: number
  remaining: number
}

export interface SecretShopSale {
  itemId: number
  type: number
  price: number
  limit: number
  material: number
  materialCount: number
}

export interface ExpertInfo {
  giveups: number
  expertJob: number
  machineLevel: number
  endurance: number
  recipes: number[]
}

export interface ExpertManageResult {
  ok: boolean
  error: number
  gold: number
  value: number
}

export interface ExpertLearnResult {
  ok: boolean
  error: number
  slot: number
}

export interface ExpertProduceResult {
  ok: boolean
  error: number
  products: Array<{ itemId: number; count: number }>
  successes: number
  failures: number
  consumed: Array<{ space: number; slot: number; count: number }>
}

export interface ExpertStoreResult {
  ok: boolean
  error: number
  level: number
  fee: number
  endurance: number
}

export interface ExpertDisjointResult {
  ok: boolean
  error: number
  slot: number
  wire: number
  yields: Array<{ slot: number; itemId: number; count: number }>
  gold: number
  endurance: number
}

export interface NpcGiftResult {
  ok: boolean
  error: number
  npc: number
  slot: number
  itemId: number
  left: number
  levelChange: number
  favorChange: number
  limited: number
  favor: number
  rewardItemId: number
  rewardCount: number
}

export interface NpcFavorEntry {
  npc: number
  favor: number
}

/** 1:253 开店 / 1:261 关店 / 1:270 学配方等简单回包。 */
export interface SimpleResult {
  ok: boolean
  error: number
}

export interface TowerInfo {
  dungeonId: number
  totalFloors: number
}

export interface TowerFloor {
  floor: number
  seed: number
  mapId: number
  monsters: Array<{ spawnIndex: number; objId: number; monsterId: number; level: number; kind: number }>
}

export interface TowerRankEntry {
  name: string
  job: number
  growType: number
  floor: number
  ms: number
  rank: number
}

export interface TowerRanking {
  elapsed: number
  floor: number
  entries: TowerRankEntry[]
}

export interface TowerReward {
  exp: number
  cards: Array<{ itemId: number; addInfo: number }>
}

export interface AltarResult {
  time: number
  rounds: number
  bestTime: number
  bestRound: number
  maxRounds: number
  exp: number
}

export interface AltarItems {
  rounds: number
  maxRounds: number
  /** 4 个席位的卡片；仅第一个席位通常有数据 */
  seats: Array<Array<{ itemId: number; addInfo: number }>>
}

export interface AltarSpawn {
  monsters: Array<{ attr: number; uid: number; monsterId: number; kind: number; level: number; scale: number; x: number; y: number; z: number }>
  interval: number
}

export interface AltarCountdown {
  round: number
  countdownMs: number
}

export interface AltarStartMap {
  x: number
  y: number
  seed: number
  hellDiff: number
  mode: number
  mapId: number
}

export interface DropNotice {
  actorId: number
  x: number
  y: number
  obj: number
  itemId: number
  upgrade: number
  count: number
  durability: number
  enchant: number
  amplifyType: number
  amplifyValue: number
}

export interface StoryPause {
  actorId: number
  pause: boolean
}

export interface PlayResult {
  rankByte: number
  clearMs: number
  timeBonus: number
  rawScore: number
}

export interface GameOptions {
  options: Uint8Array
  keyBindings: Uint8Array
}

export interface GmQueryAccount {
  accountId: number
  name: string
}

export interface GmAuth {
  isGm: boolean
  accountId: number
  characterId: number
  token: string
}

export interface WhisperMessage {
  /** 1 私聊 / 6 公会 / 8 师徒 / 33 等 */
  type: number
  error: number
  name: string
  text: string
}

export interface MegaphoneMessage {
  type: number
  channel: number
  actor: number
  name: string
  text: string
}

export interface MailSendMultiResult {
  ok: boolean
  error: number
}

export interface MailRecipientResult {
  ok: boolean
  error: number
  name: string
  level: number
  job: number
  growType: number
}

/** 1:25 / 1:24 / 1:83 等既有命令的错误码语义只做常量表，便于 UI 提示。 */
export const ERROR_TEXT: Record<number, string> = {
  1: '目标不存在或不可用',
  3: '目标不在线',
  4: '背包已满/队伍已满/房间已满（取决于协议）',
  7: '不能对自己或状态不允许',
  8: '没有权限',
  10: '金币不足',
  11: '耐久不足或条件不满足',
  13: '已达上限',
  17: '条件不满足或物品不可用',
  18: '已在队伍/已有交易/已有关系',
  19: '当前状态不允许',
  21: '不是对应关系或物品不存在',
  22: '有人未准备或人数不足',
  23: '物品不可交易/不可丢弃',
  31: '金币不足',
  32: '已在公会',
  33: '名称或地址冲突',
  34: '不在公会',
  36: '权限不足',
  38: '公会人数已满',
  75: '不在黑名单',
  76: '名字非法',
  77: '被拉黑',
  78: '黑名单已满',
  85: '不能对自己操作',
  86: '只能转让给副会长',
  87: '目标是会长',
  88: '职位非法',
  89: '副会长已满',
  101: '职位相同',
  102: '需要会长操作',
  103: '邀请不存在或已过期',
  107: '公会名已存在',
  108: '名称非法',
  111: '公会地址已存在',
  112: '公会地址非法',
  144: '数量不足',
  145: '金币/押金不足',
  146: '物品不符',
  149: '不可交易或上架已满',
  150: '价格非法',
  151: '拍卖不存在或状态不允许',
  153: '不能拍自己的拍卖',
  154: '拍卖已结束或被抢先',
  155: '出价不符合规则',
  57: '摊位失效',
}
