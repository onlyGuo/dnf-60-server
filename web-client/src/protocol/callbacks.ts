// 协议层新增的可选回调（全部可选，A12Callbacks 继承本接口）。
// 命名遵循 t8 §4「建议回调」：0:3 onPartySelectionState、0:7 onPartyInvite、0:8 onPartyAccepted、
// 0:9 onPartyInfo、0:10 onPartyKick、0:26 onPartyHost、0:15 onTradeOffer、0:16 onTradeClose、
// 0:17 onTradeState、0:18 onTradeDone、0:41-0:49 onPvp*、0:54/55 onFriendStatus、0:56 onFriendList、
// 0:65 onWhisper、0:130 onMegaphone、0:59 onGuildMemberLeft、0:70 onGuildInfo、0:71 onGuildCreated、
// 0:139 onGuildGrade、0:152 onGuildGradeChanged、0:153 onGuildMessage、0:159 onGuildInvite、
// 0:160 onGuildInviteResult、0:161 onGuildDelegated、0:162 onYouAreGuildMaster、0:73 onMentorInvite、
// 0:74 onMentorResult、0:270 onItemLockList、0:34 onPlayResult、0:40 onDropItem、0:183 onStoryPause、
// 0:176 onComicCut、0:187 onGameOptions、0:252 onGmAuth、0:138 onGmQueryAccount、0:191 onFreeCoinEligibility、
// 0:197 onAuctionServiceState、0:82 onStoreSold、0:83 onStoreStock 等。

import type {
  AddAvatarSocketResult,
  AltarCountdown,
  AltarItems,
  AltarResult,
  AltarSpawn,
  AltarStartMap,
  AmplifyResult,
  AuctionList,
  BeadEnchantResult,
  BlacklistEntry,
  BoosterResult,
  CashShopBuyResult,
  CashShopStatus,
  CompoundAvatarResult,
  DeleteItemsResult,
  DisjointAvatarResult,
  DropNotice,
  ExpertDisjointResult,
  ExpertInfo,
  ExpertLearnResult,
  ExpertManageResult,
  ExpertProduceResult,
  ExpertStoreResult,
  FreeCoinResult,
  FriendAddResult,
  FriendListEntry,
  FriendStatus,
  GameOptions,
  GmAuth,
  GmQueryAccount,
  GuildCreated,
  GuildGradeResult,
  GuildInfo,
  GuildInvitation,
  GuildInvitationResult,
  GuildMemberLeft,
  GuildMembersPage,
  GuildSecedeResult,
  ItemLockListEntry,
  ItemLockResult,
  LotteryResult,
  MailRecipientResult,
  MegaphoneMessage,
  MentorInvite,
  MentorList,
  MentorResult,
  ModItemAttrResult,
  MultiBoxResult,
  NpcFavorEntry,
  NpcGiftResult,
  PartyAccepted,
  PartyInfo,
  PartyInvite,
  PartyIpEntry,
  PartyKick,
  PartySelectionState,
  PlayResult,
  PrivateStoreBought,
  PrivateStoreBrowse,
  PrivateStoreSold,
  PrivateStoreStock,
  PrivateStoreTitle,
  PvpDeath,
  PvpReady,
  PvpRecord,
  PvpResult,
  PvpRoom,
  PvpRoomState,
  PvpSeats,
  PvpStart,
  SecretShopBuyResult,
  SecretShopSale,
  SimpleResult,
  StoryPause,
  TowerFloor,
  TowerInfo,
  TowerRanking,
  TowerReward,
  TradeAccepted,
  TradeDoneEntry,
  TradeInvite,
  TradeOffer,
  TradeStateEntry,
  UseEmblemResult,
  UseEtcItemResult,
  VendingMachineResult,
  WhisperMessage,
} from './types'

export interface ProtocolCallbacks {
  // ---------- 组队 ----------
  onPartySelectionState?: (state: PartySelectionState) => void
  onPartyInvite?: (invite: PartyInvite) => void
  onPartyAccepted?: (accepted: PartyAccepted) => void
  onPartyInfo?: (info: PartyInfo) => void
  onPartyKick?: (kick: PartyKick) => void
  onPartyIpInfo?: (entries: PartyIpEntry[]) => void
  onPartyHost?: (seat: number) => void
  onPartyInviteResult?: (ok: boolean, error: number, type: number) => void
  onPartyRespondResult?: (ok: boolean, error: number, type: number, actor: number) => void
  onPartySetResult?: (ok: boolean, error: number) => void
  onPartyLeaveResult?: (ok: boolean, error: number) => void
  onPartyKickResult?: (ok: boolean, error: number) => void
  onPartyHostResult?: (ok: boolean, error: number) => void

  // ---------- 交易 ----------
  onTradeOffer?: (offer: TradeOffer) => void
  onTradeClose?: (code: number, reason: number) => void
  onTradeState?: (state: TradeStateEntry) => void
  onTradeDone?: (entries: TradeDoneEntry[]) => void
  onTradeStateResult?: (ok: boolean, error: number) => void
  /** 0:7 type=1 交易邀请（t35 RV-01）：由 dispatch case 7 按 type 触发，不再经 onPartyInvite。 */
  onTradeInvite?: (invite: TradeInvite) => void
  /** 0:8 type=1 交易接受（t35 RV-02）：由 dispatch case 8 按 type 触发，不再经 onPartyAccepted。 */
  onTradeAccepted?: (accepted: TradeAccepted) => void

  // ---------- 决斗 ----------
  onPvpRooms?: (rooms: PvpRoom[]) => void
  onPvpRoomState?: (state: PvpRoomState) => void
  onPvpSeats?: (seats: PvpSeats) => void
  onPvpReady?: (ready: PvpReady) => void
  onPvpStart?: (start: PvpStart) => void
  onPvpDeath?: (death: PvpDeath) => void
  onPvpResult?: (result: PvpResult) => void
  onPvpRecord?: (record: PvpRecord) => void
  onPvpReportRequest?: () => void
  onPvpReply?: (id: number, ok: boolean, error: number, detail?: { ready?: boolean[]; actor?: number }) => void

  // ---------- 好友 / 黑名单 / 师徒 / 表情 ----------
  onFriendStatus?: (status: FriendStatus) => void
  onFriendList?: (list: FriendListEntry[]) => void
  onFriendAddResult?: (ok: boolean, error: number, entry?: FriendAddResult) => void
  onFriendRemoveResult?: (ok: boolean, error: number, name: string) => void
  onBlacklistResult?: (cmd: number, ok: boolean, error: number, name: string) => void
  onBlacklistList?: (list: BlacklistEntry[]) => void
  onEmotionResult?: (ok: boolean, error: number, emotion: number) => void
  onMentorInvite?: (invite: MentorInvite) => void
  onMentorResult?: (result: MentorResult) => void
  onMentorRequestResult?: (ok: boolean, error: number, name: string) => void
  onMentorReplyResult?: (ok: boolean, error: number, relation: number, level: number, name: string) => void
  onMentorSecedeResult?: (ok: boolean, error: number, name: string) => void
  onMentorList?: (list: MentorList) => void

  // ---------- 公会 ----------
  onGuildInfo?: (info: GuildInfo) => void
  onGuildCreated?: (created: GuildCreated) => void
  onGuildGrade?: (grade: number) => void
  onGuildGradeChanged?: (grade: number) => void
  onGuildMessage?: (message: string) => void
  onGuildInvite?: (invite: GuildInvitation) => void
  onGuildInviteResult?: (result: GuildInvitationResult) => void
  onGuildDelegated?: (name: string) => void
  onYouAreGuildMaster?: () => void
  onGuildMemberLeft?: (info: GuildMemberLeft) => void
  onGuildMembers?: (page: GuildMembersPage) => void
  onGuildSimpleResult?: (id: number, ok: boolean, error: number) => void
  onGuildCheckResult?: (kind: 'name' | 'address', ok: boolean, error: number) => void
  onGuildGradeResult?: (res: GuildGradeResult) => void
  onGuildSecedeResult?: (res: GuildSecedeResult) => void

  // ---------- 拍卖 ----------
  onAuctionRows?: (list: AuctionList) => void
  onAuctionAverage?: (price: number) => void
  onAuctionActionResult?: (op: 'regist' | 'cancel' | 'bid', ok: boolean, error: number) => void
  onAuctionServiceState?: (open: boolean) => void

  // ---------- 个人商店 ----------
  onStoreBrowse?: (browse: PrivateStoreBrowse) => void
  onPrivateStoreBought?: (res: PrivateStoreBought) => void
  onPrivateStoreActionResult?: (id: number, ok: boolean, error: number) => void
  onStoreSold?: (sold: PrivateStoreSold) => void
  onStoreStock?: (stock: PrivateStoreStock) => void
  onStoreTitle?: (title: PrivateStoreTitle) => void

  // ---------- 物品 / 强化 / 时装 ----------
  onItemLockList?: (list: ItemLockListEntry[]) => void
  onDeleteItemsResult?: (res: DeleteItemsResult) => void
  onLotteryResult?: (res: LotteryResult) => void
  onEtcItemResult?: (res: UseEtcItemResult) => void
  onEquipWearResult?: (ok: boolean, error: number, slot: number) => void
  onBoosterResult?: (res: BoosterResult) => void
  onFreeCoinResult?: (res: FreeCoinResult) => void
  onFreeCoinEligibility?: (claimable: boolean) => void
  onMultiBoxResult?: (res: MultiBoxResult) => void
  onItemLockResult?: (res: ItemLockResult) => void
  onModItemAttrResult?: (res: ModItemAttrResult) => void
  onAmplifyResult?: (res: AmplifyResult) => void
  onBeadEnchantResult?: (res: BeadEnchantResult) => void
  onAvatarCompoundResult?: (res: CompoundAvatarResult) => void
  onAvatarEmblemResult?: (res: UseEmblemResult) => void
  onAvatarDisjointResult?: (res: DisjointAvatarResult) => void
  onAvatarSocketResult?: (res: AddAvatarSocketResult) => void

  // ---------- 商业 / 副职业 / NPC / 邮件 / 系统 ----------
  onCashShopBuyResult?: (res: CashShopBuyResult) => void
  onCashButtonProbe?: (ok: boolean) => void
  onCashShopStatus?: (status: CashShopStatus) => void
  onVendingMachineResult?: (res: VendingMachineResult) => void
  onSecretShop?: (list: SecretShopSale[]) => void
  onSecretShopBuyResult?: (res: SecretShopBuyResult) => void
  onExpertInfo?: (info: ExpertInfo) => void
  onExpertEnchantResult?: (ok: boolean, error: number) => void
  onExpertManageResult?: (id: number, res: ExpertManageResult) => void
  onExpertLearnResult?: (res: ExpertLearnResult) => void
  onExpertProduceResult?: (res: ExpertProduceResult) => void
  onExpertStoreEnter?: (res: ExpertStoreResult) => void
  onExpertDisjointResult?: (res: ExpertDisjointResult) => void
  onExpertSimpleResult?: (id: number, ok: boolean, error: number) => void
  onDisjointStoreInfo?: (info: { actor: number; title: string; fee: number; x: number; y: number }) => void
  onDisjointStoreClosed?: (actor: number) => void
  onSharedEffect?: (info: { actor: number; itemId: number }) => void
  onNpcGiftResult?: (res: NpcGiftResult) => void
  onNpcFavor?: (list: NpcFavorEntry[]) => void
  onNpcMood?: (list: number[]) => void
  onMailMultiResult?: (ok: boolean, error: number) => void
  onMailRecipientResult?: (res: MailRecipientResult) => void

  // ---------- 副本 / 塔 / 祭坛 / 系统 ----------
  onPlayResult?: (res: PlayResult) => void
  onPlayResultAck?: (ok: boolean) => void
  onDropItem?: (notice: DropNotice) => void
  onDropItemResult?: (ok: boolean, error: number, tab: number, slot: number, count: number) => void
  onStoryPause?: (pause: StoryPause) => void
  onTowerStageResult?: (ok: boolean, error: number) => void
  onTowerInfo?: (info: TowerInfo) => void
  onTowerFloor?: (floor: TowerFloor) => void
  onTowerRanking?: (ranking: TowerRanking) => void
  onTowerReward?: (reward: TowerReward) => void
  onTowerEplp?: (canReenter: boolean) => void
  onAltarResult?: (result: AltarResult) => void
  onAltarItems?: (items: AltarItems) => void
  onAltarSpawn?: (spawn: AltarSpawn) => void
  onAltarStartMap?: (map: AltarStartMap) => void
  onAltarDungeonInfo?: (info: { dungeonId: number; difficulty: number; maze: number; bossX: number; bossY: number; sealX: number; sealY: number; flag: number }) => void
  onAltarCrazy?: (info: { monsterId: number; attr: number }) => void
  onAltarCountdown?: (countdown: AltarCountdown) => void
  onComicCut?: () => void
  onGameOptions?: (options: GameOptions) => void
  onGmAuth?: (auth: GmAuth) => void
  onGmQueryAccount?: (account: GmQueryAccount) => void
  onGmCommandResult?: (ok: boolean, cmd: number) => void
  onExitResult?: (ok: boolean) => void
  onLoadingAck?: (ok: boolean) => void
  onSkillCommandResult?: (ok: boolean) => void
  onWhisper?: (msg: WhisperMessage) => void
  onMegaphone?: (msg: MegaphoneMessage) => void

  // ---------- 既有命令的回包补齐（字段漂移修复） ----------
  onGetItemResult?: (ok: boolean, error: number) => void
  onMoveMapResult?: (ok: boolean, error: number) => void
  /**
   * 1:15 START_GAME 回包（t35 RV-06）。服务端首字节恒 0，因此不提供 ok：
   * code = 0x15 成功进入选择界面（A12 安全空分支，无提示）；0x16 疲劳不足（见 1:15 后 0:1 提示）。
   */
  onStartGameResult?: (code: number) => void
}
