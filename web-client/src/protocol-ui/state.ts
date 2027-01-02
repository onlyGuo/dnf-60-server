// 协议 UI 状态聚合：把 t21 协议层回调（A12Callbacks 的 ProtocolCallbacks 部分）累加到可渲染的响应式状态。
// 不回写服务端权威值：这里只是「收到的通知/回包的客户端镜像」，所有金额/物品/胜负以服务端为准。

import type { A12Callbacks } from '../a12Client'
import type {
  AuctionList,
  BlacklistEntry,
  ExpertInfo,
  FriendListEntry,
  FriendStatus,
  GuildInfo,
  GuildMembersPage,
  MentorList,
  PartyInfo,
  PartyAccepted,
  PartyInvite,
  PartyIpEntry,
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
  TradeOffer,
  TradeStateEntry,
  TradeDoneEntry,
  ItemLockListEntry,
  NpcFavorEntry,
  PlayResult,
  WhisperMessage,
  MegaphoneMessage,
  GuildMemberLeft,
  GuildInvitation,
  FriendAddResult,
} from '../protocol/types'
import type { ProtocolUiHandle } from './handle'

/** 一条可显示的文本（面板底部/日志区）。 */
export interface UiLine {
  text: string
  tone: 'info' | 'ok' | 'warn' | 'err'
}

const MAX_LOG = 40
const MAX_WS = 60

/**
 * 协议 UI 的状态存储。每个面板读取这里的字段渲染；回调（attachCallbacks）负责更新。
 * 单测可直接构造并模拟回调/动作。
 */
export class ProtocolUiState {
  // ---- 组队 ----
  party: PartyInfo | null = null
  partyInvite: PartyInvite | null = null
  partyInvitePending = false
  partyHost = 0
  partySelection: Array<{ actor: number; ready: boolean }> = []
  partyIpInfo: PartyIpEntry[] = []
  partyResult: string = ''
  partySeatSelected = -1

  // ---- 交易 ----
  tradeOffers: TradeOffer[] = []
  tradeStates: TradeStateEntry[] = []
  tradeOpen = false
  tradeDone: TradeDoneEntry[] = []
  tradeCloseCode = -1
  tradeInvite: { actor: number; arg: number; createdAt: number } | null = null
  tradeAccepted: { actor: number; arg: number; createdAt: number } | null = null
  tradeTargetSlot = 3
  tradeBagSelected = -1

  // ---- 好友 / 黑名单 / 师徒 ----
  friends: FriendListEntry[] = []
  friendStatusByActor: Map<number, FriendStatus> = new Map()
  blacklist: BlacklistEntry[] = []
  friendSelected = -1
  blacklistSelected = -1
  mentorList: MentorList | null = null
  mentorInvite: { level: number; name: string } | null = null

  // ---- 公会 ----
  guildInfo: GuildInfo | null = null
  guildGrade = 5
  guildMembers: GuildMembersPage | null = null
  guildMembersAll: GuildMembersPage | null = null
  guildMembersPage = 0
  /** 当前查看的成员视图（t39 RV-UI-02）：online=70/149，all=150/151。 */
  guildView: 'online' | 'all' = 'online'
  guildInvite: GuildInvitation | null = null
  guildInviteResult = ''
  guildMessage = ''
  guildGradeCheck: { name: 'idle' | 'ok' | 'fail'; address: 'idle' | 'ok' | 'fail'; error: number } = {
    name: 'idle', address: 'idle', error: 0,
  }
  guildCreatePending = false
  guildLastResult = ''
  guildSelected = ''

  // ---- 拍卖 ----
  auctionList: AuctionList | null = null
  auctionSelected = -1
  auctionAverage = 0
  auctionOpen = true
  auctionLastAction = ''
  auctionOffset = 0
  auctionBagSelected = -1
  /** 上次搜索的完整参数（t39 RV-UI-03）：翻页按此重发，不能丢 minL/maxL/rarity/minUp/maxUp/category。 */
  auctionLastQuery:
    | { kind: 'item'; items: number[]; minUp: number; maxUp: number; category: number }
    | { kind: 'cond'; minL: number; maxL: number; rarity: number; minUp: number; maxUp: number; category: number }
    | null = null

  // ---- 决斗 ----
  pvpRooms: PvpRoom[] = []
  pvpRoomState: PvpRoomState | null = null
  pvpSeats: PvpSeats | null = null
  pvpReady: boolean[] = []
  pvpStart: PvpStart | null = null
  pvpDeath: PvpDeath | null = null
  pvpResult: PvpResult | null = null
  pvpRecord: PvpRecord | null = null
  pvpReportRequested = false
  pvpReported = false
  pvpBattleStartedAt = 0
  pvpRoomSelected = -1
  pvpReply = ''

  // ---- 个人商店 ----
  storeBrowse: PrivateStoreBrowse | null = null
  storeSelected = -1
  storeSold: PrivateStoreSold | null = null
  storeStock: PrivateStoreStock | null = null
  storeTitles: Map<number, string> = new Map()
  storeSetup = false
  storeDraft: Array<{ slot: number; price: number; space: number; bagSlot: number; count: number }> = []
  storeTitle = ''
  storeBagSelected = -1
  storeDraftSelected = -1
  storeSellerActor = 0
  storeBrowseActor = 0

  // ---- 物品锁 / 副职业 / NPC / 其它 ----
  itemLocks: ItemLockListEntry[] = []
  lockSelected = -1
  lockBagSelected = -1
  expertInfo: ExpertInfo | null = null
  expertBagSelected = -1
  npcFavor: NpcFavorEntry[] = []
  playResult: PlayResult | null = null
  gmAuth: { isGm: boolean; accountId: number; characterId: number } | null = null

  // ---- 日志 ----
  lines: UiLine[] = []
  whisperLines: WhisperMessage[] = []
  megaphoneLines: MegaphoneMessage[] = []
  lastError: string = ''

  log(text: string, tone: UiLine['tone'] = 'info'): void {
    this.lines.push({ text, tone })
    if (this.lines.length > MAX_LOG) this.lines.shift()
  }

  clearLog(): void {
    this.lines.length = 0
  }

  /** 恢复所有状态字段初值（t39 RV-UI-07：init/destroy 调用，避免换角色后残留旧队伍/邀请/拍卖等）。 */
  reset(): void {
    Object.assign(this, new ProtocolUiState())
  }

  /** 错误码文本（t21 的 ERROR_TEXT + 兜底）。 */
  noteError(context: string, error: number, errorText: (code: number) => string): void {
    if (error === 0) return
    const msg = `[${context}] 失败：${errorText(error)}（错误码 ${error}）`
    this.lastError = msg
    this.log(msg, 'err')
  }
}

/** 把协议 UI 回调安装到 A12Callbacks（就地包装，保留既有回调）。返回解绑函数。 */
export function attachCallbacks(cb: A12Callbacks, h: ProtocolUiHandle): () => void {
  const saved = new Map<keyof A12Callbacks, unknown>()
  const wrap = <K extends keyof A12Callbacks>(key: K, next: (this: void, ...args: any[]) => void): void => {
    saved.set(key, cb[key])
    const prev = cb[key] as ((...args: any[]) => void) | undefined
    ;(cb as any)[key] = (...args: any[]) => {
      try {
        next(...args)
      } catch (e) {
        h.state.log(`UI 回调异常 ${String(key)}: ${e instanceof Error ? e.message : String(e)}`, 'err')
      }
      prev?.(...args)
    }
  }

  wrap('onPartyInfo', (info: PartyInfo) => { h.state.party = info; h.state.partyResult = `队伍 #${info.partyId} 模式 ${info.mode}` })
  wrap('onPartyInvite', (inv: PartyInvite) => {
    // t35 RV-01 / t39 RV-UI-06：协议层已按 u8 type 分派（type=1 → onTradeInvite，不再经本回调）。
    // 优先按 type：1=交易邀请、0=组队邀请；仅 type 缺失（旧帧/兼容对象）时回退启发式
    // （createdAt 高 16 位 >100 或 fatigueUsed>156 视为交易）。createdAt=0/1/65536 等小值也凭 type 正确归类。
    const t = (inv as { type?: number }).type
    const isTrade = t === 1 || (t !== 0 && (inv.stamina > 100 || inv.fatigueUsed > 156))
    if (isTrade) {
      h.state.tradeInvite = { actor: inv.actor, arg: inv.arg, createdAt: inv.createdAt ?? 0 }
      h.state.log(`收到交易邀请：actor=${inv.actor}`, 'info')
      return
    }
    h.state.partyInvite = inv
    h.state.partyInvitePending = true
    h.state.log(`收到组队邀请：actor=${inv.actor}`, 'info')
  })
  wrap('onPartyAccepted', (a: PartyAccepted) => {
    // t35 RV-02 / t39 RV-UI-05：type=1 是 0:8 交易接受（12 字节）；t21 已改由 onTradeAccepted 触发，
    // 这里对绕过 dispatch 的旧调用也按 type 防御：设 tradeAccepted/tradeOpen，不写组队文案、不动 partyInvitePending。
    if (a.type === 1) {
      h.state.tradeAccepted = { actor: a.actor, arg: a.arg ?? 0, createdAt: a.createdAt ?? 0 }
      h.state.tradeOpen = true
      h.state.log(`交易邀请已被接受：actor=${a.actor}`, 'ok')
      return
    }
    h.state.partyInvitePending = false
    h.state.partyResult = `队员 ${a.actor} 已接受邀请`
  })
  wrap('onPartySelectionState', (s: { members: Array<{ actor: number; ready: boolean }> }) => { h.state.partySelection = s.members })
  wrap('onPartyKick', (k: { seat: number }) => { h.state.partyResult = `座位 ${k.seat} 被移出队伍` })
  wrap('onPartyIpInfo', (l: PartyIpEntry[]) => { h.state.partyIpInfo = l })
  wrap('onPartyHost', (seat: number) => { h.state.partyHost = seat })
  wrap('onPartyInviteResult', (ok: boolean, err: number, type: number) => {
    const what = type === 1 ? '交易邀请' : '组队邀请'
    h.state.partyResult = ok ? `${what}已发送` : `${what}失败（错误码 ${err}）`
  })
  wrap('onPartyRespondResult', (ok: boolean, err: number, type: number, actor: number) => {
    if (type !== 1) h.state.partyInvitePending = false
    const what = type === 1 ? '交易' : '组队'
    h.state.partyResult = ok ? `已接受 actor=${actor} 的${what}邀请` : `${what}应答失败（错误码 ${err}）`
  })
  wrap('onPartySetResult', (ok: boolean, err: number) => { h.state.partyResult = ok ? '队伍信息已更新' : `设置队伍失败（错误码 ${err}）` })
  wrap('onPartyLeaveResult', (ok: boolean, err: number) => { if (ok) { h.state.party = null; h.state.partyResult = '已离开队伍' } else h.state.partyResult = `离开队伍失败（错误码 ${err}）` })
  wrap('onPartyKickResult', (ok: boolean, err: number) => { h.state.partyResult = ok ? '已移出队员' : `移出队员失败（错误码 ${err}）` })
  wrap('onPartyHostResult', (ok: boolean, err: number) => { h.state.partyResult = ok ? '已移交队长' : `移交队长失败（错误码 ${err}）` })

  wrap('onTradeOffer', (o: TradeOffer) => {
    h.state.tradeOpen = true
    const i = h.state.tradeOffers.findIndex(x => x.tslot === o.tslot)
    if (o.itemId === 0xffffffff) {
      if (i >= 0) h.state.tradeOffers.splice(i, 1)
    } else if (i >= 0) h.state.tradeOffers[i] = o
    else h.state.tradeOffers.push(o)
  })
  wrap('onTradeState', (s: TradeStateEntry) => {
    const i = h.state.tradeStates.findIndex(x => x.actor === s.actor)
    if (i >= 0) h.state.tradeStates[i] = s
    else h.state.tradeStates.push(s)
  })
  wrap('onTradeDone', (d: TradeDoneEntry[]) => {
    h.state.tradeDone = d
    h.state.tradeOffers = []
    h.state.tradeStates = []
    h.state.tradeOpen = false
    h.state.log(`交易完成：${d.length} 项物品已交换`, 'ok')
  })
  wrap('onTradeClose', (code: number) => {
    h.state.tradeCloseCode = code
    h.state.tradeOpen = false
    h.state.tradeOffers = []
    h.state.tradeStates = []
  })
  wrap('onTradeStateResult', (ok: boolean, err: number) => {
    if (!ok) { h.state.tradeOpen = false; h.state.log(`交易状态请求失败（错误码 ${err}）`, 'err') }
  })
  wrap('onTradeInvite', (t: { actor: number; arg: number; createdAt?: number }) => {
    h.state.tradeInvite = { actor: t.actor, arg: t.arg, createdAt: t.createdAt ?? 0 }
    h.state.log(`收到交易邀请：actor=${t.actor}`, 'info')
  })
  wrap('onTradeAccepted', (t: { actor: number; arg: number; createdAt?: number }) => {
    h.state.tradeAccepted = { actor: t.actor, arg: t.arg, createdAt: t.createdAt ?? 0 }
    h.state.tradeOpen = true
    h.state.log(`交易邀请已被接受：actor=${t.actor}`, 'ok')
  })

  wrap('onFriendList', (l: FriendListEntry[]) => { h.state.friends = l; if (h.state.friendSelected >= l.length) h.state.friendSelected = -1 })
  wrap('onFriendStatus', (s: FriendStatus) => {
    const i = h.state.friends.findIndex(f => f.name === s.name)
    if (i >= 0) {
      const f = h.state.friends[i]
      f.online = s.online
      f.channel = s.channel
      f.blocksMe = s.blocksMe
    }
  })
  wrap('onFriendAddResult', (ok: boolean, err: number, e?: FriendAddResult) => {
    if (ok && e) h.state.log(`已添加好友 ${e.name}`, 'ok')
    else h.state.log(`添加好友失败（错误码 ${err}）`, 'err')
  })
  wrap('onFriendRemoveResult', (ok: boolean, err: number, name: string) => {
    if (ok) h.state.log(`已删除好友 ${name}`, 'ok')
    else h.state.log(`删除好友失败（错误码 ${err}）`, 'err')
  })
  wrap('onBlacklistResult', (cmd: number, ok: boolean, err: number, name: string) => {
    h.state.log(ok ? `${cmd === 128 ? '已加入黑名单' : '已移出黑名单'} ${name}` : `黑名单操作失败（错误码 ${err}）`, ok ? 'ok' : 'err')
  })
  wrap('onBlacklistList', (l: Array<{ name: string; year: number; month: number; day: number }>) => { h.state.blacklist = l })
  wrap('onMentorList', (l: MentorList) => { h.state.mentorList = l })
  wrap('onMentorInvite', (m: { level: number; name: string }) => { h.state.mentorInvite = m })
  wrap('onEmotionResult', (ok: boolean, err: number, e: number) => { h.state.log(ok ? `表情 ${e} 已发送` : `表情发送失败（错误码 ${err}）`, ok ? 'ok' : 'err') })

  wrap('onGuildInfo', (info: GuildInfo) => { h.state.guildInfo = info })
  wrap('onGuildGrade', (g: number) => { h.state.guildGrade = g })
  wrap('onGuildGradeChanged', (g: number) => { h.state.guildGrade = g })
  wrap('onGuildMessage', (m: string) => { h.state.guildMessage = m; if (h.state.guildInfo) h.state.guildInfo.message = m })
  wrap('onGuildInvite', (inv: GuildInvitation) => { h.state.guildInvite = inv })
  wrap('onGuildInviteResult', (r: { decision: number; name: string }) => {
    // t39 RV-UI-08：0:160 首字节 0=拒绝、1=接受、>1=错误码（38 满员/103 无邀请等），不能都显示「被拒绝」。
    if (r.decision === 1) h.state.guildInviteResult = `${r.name || '成员'} 接受了公会邀请`
    else if (r.decision === 0) h.state.guildInviteResult = `公会邀请被拒绝（${r.name || '未知'}）`
    else h.state.guildInviteResult = `公会邀请失败（错误码 ${r.decision}）`
  })
  wrap('onGuildDelegated', (n: string) => { h.state.guildLastResult = `会长已转让给 ${n}` })
  wrap('onYouAreGuildMaster', () => { h.state.guildLastResult = '你已成为会长'; if (h.state.guildInfo) h.state.guildInfo.isMaster = true })
  wrap('onGuildMemberLeft', (m: GuildMemberLeft) => {
    h.state.guildLastResult = `${m.name} ${m.action === 1 ? '退出了公会' : '被开除'}`
    // t39 RV-UI-11：在线与全部两个列表都要过滤（按名字）。
    if (h.state.guildMembers) h.state.guildMembers.members = h.state.guildMembers.members.filter(x => x.name !== m.name)
    if (h.state.guildMembersAll) h.state.guildMembersAll.members = h.state.guildMembersAll.members.filter(x => x.name !== m.name)
  })
  wrap('onGuildMembers', (page: GuildMembersPage) => {
    // t39 RV-UI-01：服务端对一次 70/150 请求连续回多帧（每页 ≤96，续页 149/151 只有 append 成员行，
    // 头部 guildName/points/totalMembers 为空/0）。续页追加到对应列表并保留首页头部，不能整页覆盖。
    const view: 'online' | 'all' = (page.cmd === 70 || page.cmd === 149) ? 'online' : 'all'
    h.state.guildView = view
    const key = view === 'online' ? 'guildMembers' : 'guildMembersAll'
    const prev = h.state[key]
    if (page.append && prev) {
      const seen = new Set(prev.members.map(m => m.name))
      const add = page.members.filter(m => !seen.has(m.name))
      prev.members = prev.members.concat(add)
    } else {
      h.state[key] = { ...page, members: page.members.slice() }
    }
  })
  wrap('onGuildSimpleResult', (id: number, ok: boolean, err: number) => {
    const names: Record<number, string> = { 71: '创建公会', 76: '公会升级', 161: '公会邀请', 162: '答复公会邀请', 164: '公会公告', 165: '转让会长' }
    h.state.guildLastResult = ok ? `${names[id] || '公会操作'}成功` : `${names[id] || '公会操作'}失败（错误码 ${err}）`
    if (ok && id === 162) h.state.guildInvite = null
    if (ok && id === 71) h.state.guildCreatePending = false
  })
  wrap('onGuildCheckResult', (kind: 'name' | 'address', ok: boolean, err: number) => {
    if (kind === 'name') h.state.guildGradeCheck.name = ok ? 'ok' : 'fail'
    else h.state.guildGradeCheck.address = ok ? 'ok' : 'fail'
    h.state.guildGradeCheck.error = ok ? 0 : err
    if (ok && h.state.guildCreatePending && h.state.guildGradeCheck.name === 'ok' && h.state.guildGradeCheck.address === 'ok') {
      h.state.guildCreatePending = false
      h.state.log('公会名称与地址查重通过，提交创建', 'info')
      h.client.protocol.sendCreateGuild()
    }
  })
  wrap('onGuildGradeResult', (r: { ok: boolean; error: number; name: string; grade: number }) => {
    h.state.guildLastResult = r.ok ? `${r.name} 职位已改为 ${r.grade}` : `设置职位失败（错误码 ${r.error}）`
  })
  wrap('onGuildSecedeResult', (r: { ok: boolean; error: number; action: number; guildName: string; name: string }) => {
    h.state.guildLastResult = r.ok ? `${r.name} ${r.action === 1 ? '退出' : '被开除'}` : `退出/开除失败（错误码 ${r.error}）`
    if (r.ok && r.action === 1) h.state.guildInfo = null
  })

  wrap('onAuctionRows', (l: AuctionList) => {
    h.state.auctionList = l
    h.state.auctionSelected = -1
    if (l.kind === 'search') h.state.auctionLastAction = `搜索到 ${l.total} 条（本页 ${l.rows.length}）`
    else if (l.kind === 'mine') h.state.auctionLastAction = `我的上架 ${l.rows.length} 件`
    else h.state.auctionLastAction = `我的竞拍 ${l.rows.length} 件`
  })
  wrap('onAuctionAverage', (p: number) => { h.state.auctionAverage = p; h.state.auctionLastAction = `近 30 天成交均价：${p}` })
  wrap('onAuctionActionResult', (op: string, ok: boolean, err: number) => {
    const names: Record<string, string> = { regist: '上架', cancel: '取消拍卖', bid: '出价' }
    h.state.auctionLastAction = ok ? `${names[op] || op}成功` : `${names[op] || op}失败（错误码 ${err}）`
  })
  wrap('onAuctionServiceState', (open: boolean) => { h.state.auctionOpen = open })

  wrap('onPvpRooms', (rooms: PvpRoom[]) => { h.state.pvpRooms = rooms; if (h.state.pvpRoomSelected >= rooms.length) h.state.pvpRoomSelected = -1 })
  wrap('onPvpRoomState', (s: PvpRoomState) => { h.state.pvpRoomState = s })
  wrap('onPvpSeats', (s: PvpSeats) => { h.state.pvpSeats = s })
  wrap('onPvpReady', (r: PvpReady) => { while (h.state.pvpReady.length < 8) h.state.pvpReady.push(false); h.state.pvpReady[r.seat] = r.ready })
  wrap('onPvpStart', (s: PvpStart) => {
    h.state.pvpStart = s
    h.state.pvpReportRequested = false
    h.state.pvpReported = false
    h.state.pvpBattleStartedAt = h.now()
  })
  wrap('onPvpDeath', (d: PvpDeath) => { h.state.pvpDeath = d })
  wrap('onPvpResult', (r: PvpResult) => { h.state.pvpResult = r })
  wrap('onPvpRecord', (r: PvpRecord) => { h.state.pvpRecord = r })
  wrap('onPvpReportRequest', () => { h.state.pvpReportRequested = true; h.state.log('决斗结束：请上报成绩（1:61）', 'info') })
  wrap('onPvpReply', (id: number, ok: boolean, err: number) => {
    h.state.pvpReply = ok ? `决斗请求 ${id} 成功` : `决斗请求 ${id} 失败（错误码 ${err}）`
  })

  wrap('onStoreBrowse', (b: PrivateStoreBrowse) => { h.state.storeBrowse = b })
  wrap('onPrivateStoreBought', (r: { ok: boolean; error: number; itemId: number; count: number }) => {
    h.state.log(r.ok ? `已在摊位购买物品 ${r.itemId} ×${r.count}` : `摊位购买失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onPrivateStoreActionResult', (id: number, ok: boolean, err: number) => {
    if (id === 88 && ok) h.state.storeSetup = true
    if (id === 89 && ok) { h.state.storeSetup = false; h.state.storeBrowse = null }
    if (id === 90 && ok) {
      // t39 RV-UI-09：完成摆摊后清草稿/标题/选中，避免再次完成复用旧草稿。
      h.state.storeSetup = false
      h.state.storeDraft = []
      h.state.storeTitle = ''
      h.state.storeBagSelected = -1
      h.state.storeDraftSelected = -1
    }
    h.state.log(ok ? `摊位操作 ${id} 成功` : `摊位操作 ${id} 失败（错误码 ${err}）`, ok ? 'ok' : 'err')
  })
  wrap('onStoreSold', (s: PrivateStoreSold) => { h.state.storeSold = s })
  wrap('onStoreStock', (s: PrivateStoreStock) => {
    h.state.storeStock = s
    if (h.remountStoreListing) h.remountStoreListing(s.slot, s.left)
  })
  wrap('onStoreTitle', (t: PrivateStoreTitle) => {
    if (t.title) h.state.storeTitles.set(t.actor, t.title)
    else h.state.storeTitles.delete(t.actor)
  })

  wrap('onItemLockList', (l: ItemLockListEntry[]) => { h.state.itemLocks = l; if (h.state.lockSelected >= l.length) h.state.lockSelected = -1 })
  wrap('onItemLockResult', (r: { cmd: number; ok: boolean; error: number; slot: number }) => {
    h.state.log(r.ok ? `物品锁操作 ${r.cmd} 成功（槽 ${r.slot}）` : `物品锁操作 ${r.cmd} 失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })

  wrap('onExpertInfo', (info: ExpertInfo) => { h.state.expertInfo = info })
  wrap('onExpertManageResult', (id: number, r: { ok: boolean; error: number }) => {
    h.state.log(r.ok ? `副职业操作 ${id} 成功` : `副职业操作 ${id} 失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onExpertLearnResult', (r: { ok: boolean; error: number; slot: number }) => {
    h.state.log(r.ok ? `已学习配方（槽 ${r.slot}）` : `学习配方失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onExpertProduceResult', (r: { ok: boolean; error: number; successes: number; failures: number }) => {
    h.state.log(r.ok ? `制作完成：成功 ${r.successes} 次，失败 ${r.failures} 次` : `制作失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onExpertStoreEnter', (r: { ok: boolean; error: number }) => {
    h.state.log(r.ok ? '已进入分解店' : `进入分解店失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onExpertDisjointResult', (r: { ok: boolean; error: number }) => {
    h.state.log(r.ok ? '分解成功' : `分解失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })
  wrap('onExpertSimpleResult', (id: number, ok: boolean, err: number) => {
    h.state.log(ok ? `分解店操作 ${id} 成功` : `分解店操作 ${id} 失败（错误码 ${err}）`, ok ? 'ok' : 'err')
  })
  wrap('onExpertEnchantResult', (ok: boolean, err: number) => {
    h.state.log(ok ? '附魔成功' : `附魔失败（错误码 ${err}；服务端未实现附魔时恒为 17）`, ok ? 'ok' : 'err')
  })

  wrap('onNpcFavor', (l: NpcFavorEntry[]) => { h.state.npcFavor = l })
  wrap('onNpcGiftResult', (r: { ok: boolean; error: number; favor: number }) => {
    h.state.log(r.ok ? `送礼成功，好感度 ${r.favor}` : `送礼失败（错误码 ${r.error}）`, r.ok ? 'ok' : 'err')
  })

  wrap('onPlayResult', (r: PlayResult) => {
    h.state.playResult = r
    h.state.log(`通关结算：评级 ${r.rankByte} 分 ${r.rawScore} 时间奖励 ${r.timeBonus}`, 'ok')
  })
  wrap('onWhisper', (m: WhisperMessage) => {
    h.state.whisperLines.push(m)
    if (h.state.whisperLines.length > MAX_WS) h.state.whisperLines.shift()
  })
  wrap('onMegaphone', (m: MegaphoneMessage) => {
    h.state.megaphoneLines.push(m)
    if (h.state.megaphoneLines.length > MAX_WS) h.state.megaphoneLines.shift()
  })
  wrap('onGmAuth', (a: { isGm: boolean; accountId: number; characterId: number }) => {
    h.state.gmAuth = { isGm: a.isGm, accountId: a.accountId, characterId: a.characterId }
  })

  return () => {
    for (const [k, v] of saved) {
      if (v === undefined) delete (cb as any)[k]
      else (cb as any)[k] = v
    }
  }
}

/** 类型再导出，避免上层仅 import state 时找不到 BlacklistEntry。 */
export type { BlacklistEntry }
