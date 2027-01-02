// 112 个缺口命令的高层发送门面（ProtocolRegistry 的命令侧）。
// A12Client 构造后暴露 `client.protocol`；协议 UI（t22）与集成阶段通过它发起请求。
// 只做「编码 → 交给 transport → 发帧」，不持有连接状态；回调由 A12Client 统一分发。

import { C2S } from './ids'
import * as enc from './encode'

export type RawSender = (id: number, body: Uint8Array) => void

export class ProtocolCommands {
  constructor(private send: RawSender) {}

  // ------------------------ 组队 ------------------------
  /** 2 SET_IP：上报 P2P 地址（外网 IP 必须等于 TCP 来源地址；Web 桥下恒为 127.0.0.1）。 */
  sendSetIp(nat: number, innerIp: number, outerIp: number, port: number, mtu: number, extra = ''): void {
    this.send(C2S.SET_IP, enc.encodeSetIp(nat, innerIp, outerIp, port, mtu, extra))
  }
  /** 227 UDP_CHARACTERISTIC：P2P 统计（仅日志）。 */
  sendUdpCharacteristic(category: number, first = 0, second = 0): void {
    this.send(C2S.UDP_CHARACTERISTIC, enc.encodeUdpCharacteristic(category, first, second))
  }
  /** 10 REQ_PEER type 0：组队邀请。 */
  sendReqPeer(targetActor: number, type: 0 | 1 | 2 = 0, arg = 0): void {
    this.send(C2S.REQ_PEER, enc.encodeReqPeer(targetActor, type, arg))
  }
  /** 11 RES_PEER type 0：应答组队邀请（accept=false 时第 8 字节 0x83）。 */
  sendResPeer(sourceActor: number, type: 0 | 1 | 2, accept: boolean, arg = 0): void {
    this.send(C2S.RES_PEER, enc.encodeResPeer(sourceActor, type, accept, arg))
  }
  /** 12 SET_PARTY_INFO：创建/修改队伍。 */
  sendSetPartyInfo(title: number, capacity: number, name = ''): void {
    this.send(C2S.SET_PARTY_INFO, enc.encodeSetPartyInfo(title, capacity, name))
  }
  /** 13 LEAVE_PARTY。 */
  sendLeaveParty(): void {
    this.send(C2S.LEAVE_PARTY, enc.encodeLeaveParty())
  }
  /** 14 WALKOUT_PARTY：踢出队员（按座位）。 */
  sendKickParty(seat: number): void {
    this.send(C2S.WALKOUT_PARTY, enc.encodeWalkoutParty(seat))
  }
  /** 131 CHANGE_HOST：移交队长（按座位）。 */
  sendChangePartyHost(seat: number): void {
    this.send(C2S.CHANGE_HOST, enc.encodeChangeHost(seat))
  }

  // ------------------------ 师徒 / 社交 ------------------------
  /** 79 REQUEST_MEMBER_ENTER。 */
  sendMentorRequest(name: string): void {
    this.send(C2S.REQUEST_MEMBER_ENTER, enc.encodeMentorRequest(name))
  }
  /** 80 REQUEST_MEMBER_ENTER_REPLY：0/1 接受，2..4 拒绝。 */
  sendReplyMentor(decision: number): void {
    this.send(C2S.REQUEST_MEMBER_ENTER_REPLY, enc.encodeMentorReply(decision))
  }
  /** 81 MEMBER_SECEDE。 */
  sendSeverMentor(name: string): void {
    this.send(C2S.MEMBER_SECEDE, enc.encodeMentorSecede(name))
  }
  /** 82 CALL_MEMBER_LIST。 */
  sendRequestMentorList(): void {
    this.send(C2S.CALL_MEMBER_LIST, enc.encodeMentorList())
  }
  /** 26 SET_TRADE_STATE：0/1 准备、2 取消、3 确认、4 重置。 */
  sendSetTradeState(state: 0 | 1 | 2 | 3 | 4): void {
    this.send(C2S.SET_TRADE_STATE, enc.encodeSetTradeState(state))
  }
  /** 63 ADD_FRIEND。 */
  sendAddFriend(name: string): void {
    this.send(C2S.ADD_FRIEND, enc.encodeNameCmd(name))
  }
  /** 64 REMOVE_FRIEND。 */
  sendRemoveFriend(name: string): void {
    this.send(C2S.REMOVE_FRIEND, enc.encodeNameCmd(name))
  }
  /** 128 REGISTER_TO_BLACKLIST。 */
  sendAddBlacklist(name: string): void {
    this.send(C2S.REGISTER_TO_BLACKLIST, enc.encodeNameCmd(name))
  }
  /** 129 DELETE_TO_BLACKLIST。 */
  sendRemoveBlacklist(name: string): void {
    this.send(C2S.DELETE_TO_BLACKLIST, enc.encodeNameCmd(name))
  }
  /** 130 REQUEST_BLACKLIST。 */
  sendRequestBlacklist(): void {
    this.send(C2S.REQUEST_BLACKLIST, enc.encodeRequestBlacklist())
  }
  /** 273 CHANGE_EMOTION。 */
  sendChangeEmotion(emotion: number): void {
    this.send(C2S.CHANGE_EMOTION, enc.encodeChangeEmotion(emotion))
  }

  // ------------------------ 公会 ------------------------
  /** 70 CALL_GUILD_MEMBERS（在线成员）。 */
  sendGuildMembers(): void {
    this.send(C2S.CALL_GUILD_MEMBERS, enc.encodeEmpty())
  }
  /** 71 CALL_GUILD_CREATE_RIGHT：需先 166/167 查重通过。 */
  sendCreateGuild(): void {
    this.send(C2S.CALL_GUILD_CREATE_RIGHT, enc.encodeEmpty())
  }
  /** 76 CALL_GUILD_LEVEL_UP。 */
  sendGuildLevelUp(): void {
    this.send(C2S.CALL_GUILD_LEVEL_UP, enc.encodeEmpty())
  }
  /** 77 GUILD_INFO：服务端重发同步，不回 1:77。 */
  sendGuildInfo(): void {
    this.send(C2S.GUILD_INFO, enc.encodeEmpty())
  }
  /** 136 SET_SUB_GUILD_MASTER：名字 + 职位(0/2/3/4)。 */
  sendSetGuildGrade(name: string, grade: number): void {
    this.send(C2S.SET_SUB_GUILD_MASTER, enc.encodeSetGuildGrade(name, grade))
  }
  /** 149 CALL_GUILD_MEMBERS_NEXT。 */
  sendGuildMembersNext(): void {
    this.send(C2S.CALL_GUILD_MEMBERS_NEXT, enc.encodeEmpty())
  }
  /** 150 CALL_GUILD_ALL_MEMBERS（含离线）。 */
  sendGuildAllMembers(): void {
    this.send(C2S.CALL_GUILD_ALL_MEMBERS, enc.encodeEmpty())
  }
  /** 151 CALL_GUILD_ALL_MEMBERS_NEXT。 */
  sendGuildAllMembersNext(): void {
    this.send(C2S.CALL_GUILD_ALL_MEMBERS_NEXT, enc.encodeEmpty())
  }
  /** 161 CALL_GUILD_INVITE。 */
  sendGuildInvite(name: string): void {
    this.send(C2S.CALL_GUILD_INVITE, enc.encodeGuildInvite(name))
  }
  /** 162 REPLY_GUILD_INVITE。 */
  sendReplyGuildInvite(accept: boolean): void {
    this.send(C2S.REPLY_GUILD_INVITE, enc.encodeReplyGuildInvite(accept))
  }
  /** 163 REQUEST_GUILD_SECEDE：空名字 = 自己退出。 */
  sendGuildSecede(name = ''): void {
    this.send(C2S.REQUEST_GUILD_SECEDE, enc.encodeGuildSecede(name))
  }
  /** 164 NOTIFY_MESSAGE_TO_GUILD：公告 ≤100 字节。 */
  sendGuildMessage(message: string): void {
    this.send(C2S.NOTIFY_MESSAGE_TO_GUILD, enc.encodeGuildMessage(message))
  }
  /** 165 GUILD_MASTER_DELEGATE：须为副会长。 */
  sendGuildDelegate(name: string): void {
    this.send(C2S.GUILD_MASTER_DELEGATE, enc.encodeGuildDelegate(name))
  }
  /** 166 CHECK_GUILD_NAME_DOUBLE。 */
  sendCheckGuildName(name: string): void {
    this.send(C2S.CHECK_GUILD_NAME_DOUBLE, enc.encodeCheckGuildName(name))
  }
  /** 167 CHECK_GUILD_ADDRESS_DOUBLE。 */
  sendCheckGuildAddress(address: string): void {
    this.send(C2S.CHECK_GUILD_ADDRESS_DOUBLE, enc.encodeCheckGuildAddress(address))
  }
  /** 168 OPEN_GUILD_CREATE_WINDOW：清空查重结果，不回包。 */
  sendOpenGuildCreate(): void {
    this.send(C2S.OPEN_GUILD_CREATE_WINDOW, enc.encodeEmpty())
  }

  // ------------------------ 拍卖 ------------------------
  /** 192 AUCTION_ASK_AVERAGE_PRICE。 */
  sendAuctionAverage(itemId: number, upgrade = 0): void {
    this.send(C2S.AUCTION_ASK_AVERAGE_PRICE, enc.encodeAuctionAverage(itemId, upgrade))
  }
  /** 193 AUCTION_REGIST_ITEM。 */
  sendAuctionRegist(space: number, slot: number, itemId: number, count: number, bid: number, buyout: number): void {
    this.send(C2S.AUCTION_REGIST_ITEM, enc.encodeAuctionRegist(space, slot, itemId, count, bid, buyout))
  }
  /** 194 AUCTION_REGIST_CANCEL。 */
  sendAuctionCancel(auctionId: number): void {
    this.send(C2S.AUCTION_REGIST_CANCEL, enc.encodeAuctionCancel(auctionId))
  }
  /** 195 AUCTION_BIDDING：amount + auctionId（低 32 位）。 */
  sendAuctionBid(amount: number, auctionId: number): void {
    this.send(C2S.AUCTION_BIDDING, enc.encodeAuctionBid(amount, auctionId))
  }
  /** 196 AUCTION_SEARCH_BY_ITEM_KEY：items 1..20 个物品编号。 */
  sendAuctionSearchByItem(offset: number, minUp: number, maxUp: number, category: number, items: number[]): void {
    this.send(C2S.AUCTION_SEARCH_BY_ITEM_KEY, enc.encodeAuctionSearchByItem(offset, minUp, maxUp, category, items))
  }
  /** 197 AUCTION_SEARCH_BY_NO_ITEM_KEY：回包号是 1:196。 */
  sendAuctionSearchByCondition(offset: number, category: number, rarity: number, minUp: number, maxUp: number, minLevel: number, maxLevel: number): void {
    this.send(C2S.AUCTION_SEARCH_BY_NO_ITEM_KEY, enc.encodeAuctionSearchByCondition(offset, category, rarity, minUp, maxUp, minLevel, maxLevel))
  }
  /** 198 AUCTION_MY_REGISTED_ITEM_INFO（会先隐式领取拍卖行系统邮件）。 */
  sendMyAuctions(): void {
    this.send(C2S.AUCTION_MY_REGISTED_ITEM_INFO, enc.encodeAuctionMine())
  }
  /** 199 AUCTION_MY_BIDDING_INFO。 */
  sendMyBids(): void {
    this.send(C2S.AUCTION_MY_BIDDING_INFO, enc.encodeAuctionMine())
  }

  // ------------------------ 决斗 ------------------------
  /** 53 MAKE_PVP_ROOM：成功不回包（看 0:41/0:23），失败 1:53 {0,err}。 */
  sendMakePvpRoom(title: number, name: string, map: number, password: string, practice: boolean): void {
    this.send(C2S.MAKE_PVP_ROOM, enc.encodeMakePvpRoom(title, name, map, password, practice))
  }
  /** 54 ENTER_PVP_ROOM：成功回 {1, 8×u8 ready}。 */
  sendEnterPvpRoom(roomId: number, password = ''): void {
    this.send(C2S.ENTER_PVP_ROOM, enc.encodeEnterPvpRoom(roomId, password))
  }
  /** 55 SET_PVP_SEAT_STATE。 */
  sendSetPvpSeat(seat: number, state: number): void {
    this.send(C2S.SET_PVP_SEAT_STATE, enc.encodeSetPvpSeat(seat, state))
  }
  /** 56 SET_PVP_READY_STATE：房主准备 = 开战。 */
  sendSetPvpReady(ready: boolean): void {
    this.send(C2S.SET_PVP_READY_STATE, enc.encodeSetPvpReady(ready))
  }
  /** 57 SET_PVP_TEAM_MODE：线上模式 0..4。 */
  sendSetPvpMode(mode: number): void {
    this.send(C2S.SET_PVP_TEAM_MODE, enc.encodeSetPvpMode(mode))
  }
  /** 58 DIE_PVP_CHARACTER：击杀者 actor（0xFFFF 无）。 */
  sendPvpDied(killerActor: number): void {
    this.send(C2S.DIE_PVP_CHARACTER, enc.encodePvpDied(killerActor))
  }
  /** 59 PVP_TIME_OUT（服务端扩展，不回包）。 */
  sendPvpTimeout(): void {
    this.send(C2S.PVP_TIME_OUT, enc.encodePvpTimeout())
  }
  /** 60 END_PVP_RESULT：收到 0:47 后确认。 */
  sendConfirmPvpResult(): void {
    this.send(C2S.END_PVP_RESULT, enc.encodePvpEndResult())
  }
  /** 61 RES_PVP_RANK：收到 0:49 后上报 8 项得分与战斗毫秒。 */
  sendPvpReport(scores: number[], elapsedMs: number): void {
    this.send(C2S.RES_PVP_RANK, enc.encodePvpReport(scores, elapsedMs))
  }
  /** 62 SET_PVP_MAP_INDEX。 */
  sendSetPvpMap(map: number): void {
    this.send(C2S.SET_PVP_MAP_INDEX, enc.encodeSetPvpMap(map))
  }
  /** 101 QUICK_JOIN_ROOM。 */
  sendQuickJoinPvp(): void {
    this.send(C2S.QUICK_JOIN_ROOM, enc.encodeQuickJoin())
  }

  // ------------------------ 个人商店 ------------------------
  /** 85 BUY_PRIVATE_STORE_ITEM：店主为最近一次 86 浏览的摊位。 */
  sendBuyPrivateStore(slot: number, count: number): void {
    this.send(C2S.BUY_PRIVATE_STORE_ITEM, enc.encodePrivateStoreBuy(slot, count))
  }
  /** 86 ENTER_PRIVATE_STORE：店主 actor。 */
  sendEnterPrivateStore(actor: number): void {
    this.send(C2S.ENTER_PRIVATE_STORE, enc.encodePrivateStoreEnter(actor))
  }
  /** 87 EXIT_PRIVATE_STORE。 */
  sendExitPrivateStore(): void {
    this.send(C2S.EXIT_PRIVATE_STORE, enc.encodePrivateStoreEmpty())
  }
  /** 88 CREATE_PRIVATE_STORE：进入摆摊设置。 */
  sendCreatePrivateStore(): void {
    this.send(C2S.CREATE_PRIVATE_STORE, enc.encodePrivateStoreEmpty())
  }
  /** 89 REMOVE_PRIVATE_STORE：收摊。 */
  sendRemovePrivateStore(): void {
    this.send(C2S.REMOVE_PRIVATE_STORE, enc.encodePrivateStoreEmpty())
  }
  /** 90 COMPLETE_PRIVATE_STORE：标题 + 1..14 件商品。 */
  sendCompletePrivateStore(title: string, listings: Array<{ slot: number; price: number; space: number; bagSlot: number; count: number }>): void {
    this.send(C2S.COMPLETE_PRIVATE_STORE, enc.encodePrivateStoreComplete(title, listings))
  }

  // ------------------------ 物品 / 强化 / 时装 ------------------------
  /** 18 DELETE_ITEM。 */
  sendDeleteItems(space: number, entries: Array<{ reason: number; slot: number; itemId: number; count: number }>): void {
    this.send(C2S.DELETE_ITEM, enc.encodeDeleteItems(space, entries))
  }
  /** 29 LOTTERY：打开礼盒。 */
  sendOpenLottery(slot: number): void {
    this.send(C2S.LOTTERY, enc.encodeLottery(slot))
  }
  /** 32 USE_ETC_ITEM。 */
  sendUseEtcItem(slot: number): void {
    this.send(C2S.USE_ETC_ITEM, enc.encodeUseEtcItem(slot))
  }
  /** 51 USE_EQUIP：穿戴栏位 0..22。 */
  sendReportEquipWear(slot: number): void {
    this.send(C2S.USE_EQUIP, enc.encodeReportEquipWear(slot))
  }
  /** 170 USE_BOOSTER_ITEM。 */
  sendUseBooster(slot: number): void {
    this.send(C2S.USE_BOOSTER_ITEM, enc.encodeUseBooster(slot))
  }
  /** 220 GET_FREE_COIN。 */
  sendGetFreeCoin(): void {
    this.send(C2S.GET_FREE_COIN, enc.encodeGetFreeCoin())
  }
  /** 221 MULTI_BOX_LOTTERY。 */
  sendOpenMultiBox(kind: number, boxSlot: number, keySlot: number): void {
    this.send(C2S.MULTI_BOX_LOTTERY, enc.encodeMultiBoxLottery(kind, boxSlot, keySlot))
  }
  /** 286 REQUEST_ITEM_LOCK。 */
  sendLockItem(wire: number, slot: number): void {
    this.send(C2S.REQUEST_ITEM_LOCK, enc.encodeItemLock(wire, slot))
  }
  /** 287 REQUEST_ITEM_UNLOCK。 */
  sendUnlockItem(wire: number, slot: number): void {
    this.send(C2S.REQUEST_ITEM_UNLOCK, enc.encodeItemLock(wire, slot))
  }
  /** 288 REQUEST_ITEM_UNLOCK_CANCEL。 */
  sendCancelUnlock(wire: number, slot: number): void {
    this.send(C2S.REQUEST_ITEM_UNLOCK_CANCEL, enc.encodeItemLock(wire, slot))
  }
  /** 84 MOD_ITEM_ATTR。 */
  sendModItemAttr(slot: number, itemId: number, waxSlot: number): void {
    this.send(C2S.MOD_ITEM_ATTR, enc.encodeModItemAttr(slot, itemId, waxSlot))
  }
  /** 218 INVEST_ITEM_AMPLIFY_OPTION。 */
  sendAmplifyItem(mode: number, slot: number, itemId: number, matSlot: number, matItemId: number): void {
    this.send(C2S.INVEST_ITEM_AMPLIFY_OPTION, enc.encodeAmplify(mode, slot, itemId, matSlot, matItemId))
  }
  /** 290 ENCHANT_BY_BEAD。 */
  sendEnchantByBead(beadSlot: number, equipSlot: number): void {
    this.send(C2S.ENCHANT_BY_BEAD, enc.encodeBeadEnchant(beadSlot, equipSlot))
  }
  /** 102 COMPOUND_AVATAR。 */
  sendCompoundAvatar(req: {
    toolSlot: number; firstSlot: number; firstItem: number; secondSlot: number; secondItem: number
    requestedItem: number; option: number; random: number; mode: number
  }): void {
    this.send(C2S.COMPOUND_AVATAR, enc.encodeCompoundAvatar(req))
  }
  /** 214 USE_AVATAR_EMBLEM。 */
  sendUseAvatarEmblem(slot: number, itemId: number, entries: Array<{ slot: number; emblem: number; socket: number }>): void {
    this.send(C2S.USE_AVATAR_EMBLEM, enc.encodeUseAvatarEmblem(slot, itemId, entries))
  }
  /** 215 DISJOINT_AVATAR。 */
  sendDisjointAvatar(slot: number, itemId: number): void {
    this.send(C2S.DISJOINT_AVATAR, enc.encodeDisjointAvatar(slot, itemId))
  }
  /** 219 ADD_AVATAR_SOCKET。 */
  sendAddAvatarSocket(slot: number, itemId: number, toolSlot: number): void {
    this.send(C2S.ADD_AVATAR_SOCKET, enc.encodeAddAvatarSocket(slot, itemId, toolSlot))
  }

  // ------------------------ 商业 / 副职业 / NPC ------------------------
  /** 67 BUY_CERASHOP_ITEM：每件一条回包（1:67），按序回调。 */
  sendBuyCashShop(entries: enc.CashShopPurchaseEntry[]): void {
    this.send(C2S.BUY_CERASHOP_ITEM, enc.encodeBuyCashShop(entries))
  }
  /** 68 A12_CASH_BUTTON_PROBE。 */
  sendCashButtonProbe(): void {
    this.send(C2S.A12_CASH_BUTTON_PROBE, enc.encodeCashButtonProbe())
  }
  /** 234 USE_VENDING_MACHINE。 */
  sendUseVendingMachine(machine: number, group: number, slot: number): void {
    this.send(C2S.USE_VENDING_MACHINE, enc.encodeUseVendingMachine(machine, group, slot))
  }
  /** 305 SECRET_SHOP_BUY。 */
  sendSecretShopBuy(itemId: number, count: number): void {
    this.send(C2S.SECRET_SHOP_BUY, enc.encodeSecretShopBuy(itemId, count))
  }
  /** 179 TRY_ENCHANT：服务端未实现，统一回 {0,17}。 */
  sendTryEnchant(mode: number, recipeId = 0, entries: Array<{ space: number; slot: number }> = []): void {
    this.send(C2S.TRY_ENCHANT, enc.encodeTryEnchant(mode, recipeId, entries))
  }
  /** 253 CREATE_DISJOINT_STORE。 */
  sendCreateDisjointStore(title: string, fee: number, x: number, y: number): void {
    this.send(C2S.CREATE_DISJOINT_STORE, enc.encodeCreateDisjointStore(title, fee, x, y))
  }
  /** 254 REQUEST_DISJOINT_ITEM。 */
  sendRequestDisjoint(owner: number, slot: number, wire: number): void {
    this.send(C2S.REQUEST_DISJOINT_ITEM, enc.encodeRequestDisjoint(owner, slot, wire))
  }
  /** 255 REPAIR_DISJOINT_MACHINE。 */
  sendRepairDisjointMachine(): void {
    this.send(C2S.REPAIR_DISJOINT_MACHINE, enc.encodeExpertEmpty())
  }
  /** 257 COMPOUND_ITEM_BY_EXPERT_JOB。 */
  sendExpertCompound(recipeId: number, count: number): void {
    this.send(C2S.COMPOUND_ITEM_BY_EXPERT_JOB, enc.encodeExpertCompound(recipeId, count))
  }
  /** 258 GIVEUP_EXPERT_JOB。 */
  sendGiveupExpertJob(): void {
    this.send(C2S.GIVEUP_EXPERT_JOB, enc.encodeExpertEmpty())
  }
  /** 259 UPGRADE_DISJOINT_MACHINE。 */
  sendUpgradeDisjointMachine(): void {
    this.send(C2S.UPGRADE_DISJOINT_MACHINE, enc.encodeExpertEmpty())
  }
  /** 260 ENTER_DISJOINT_STORE。 */
  sendEnterDisjointStore(owner: number): void {
    this.send(C2S.ENTER_DISJOINT_STORE, enc.encodeEnterDisjointStore(owner))
  }
  /** 261 CLOSE_DISJOINT_STORE。 */
  sendCloseDisjointStore(): void {
    this.send(C2S.CLOSE_DISJOINT_STORE, enc.encodeExpertEmpty())
  }
  /** 270 LEARN_EXPERT_RECIPE。 */
  sendLearnExpertRecipe(recipeId: number, slot: number): void {
    this.send(C2S.LEARN_EXPERT_RECIPE, enc.encodeLearnExpertRecipe(recipeId, slot))
  }
  /** 241 GIVE_GIFT_TO_NPC。 */
  sendGiveGift(npc: number, wire: number, slot: number, itemId: number, count: number): void {
    this.send(C2S.GIVE_GIFT_TO_NPC, enc.encodeGiveGift(npc, wire, slot, itemId, count))
  }

  // ------------------------ 副本 / 系统 / 邮件 ------------------------
  /** 50 DROP_ITEM（副本内丢弃）。 */
  sendDropItemInDungeon(x: number, y: number, tab: number, slot: number, count: number, flag = 0): void {
    this.send(C2S.DROP_ITEM, enc.encodeDropItemInDungeon(x, y, tab, slot, count, flag))
  }
  /** 169 DEATHTOWER_STAGE_COMMAND：1 开始 / 2 完成。 */
  sendTowerStage(stage: number): void {
    this.send(C2S.DEATHTOWER_STAGE_COMMAND, enc.encodeTowerStage(stage))
  }
  /** 204 DUNGEON_EVENT_STORY_PAUSE：不回包。 */
  sendStoryPause(pause: boolean, phase: number): void {
    this.send(C2S.DUNGEON_EVENT_STORY_PAUSE, enc.encodeStoryPause(pause, phase))
  }
  /** 274 DIE_BLOOD_MONSTER：不回包。 */
  sendAltarDieMonsters(uids: number[]): void {
    this.send(C2S.DIE_BLOOD_MONSTER, enc.encodeAltarDieMonsters(uids))
  }
  /** 277 BLOOD_ROUND_UI_PREPARE_FINISH：不回包。 */
  sendAltarPrepareFinish(): void {
    this.send(C2S.BLOOD_ROUND_UI_PREPARE_FINISH, enc.encodeAltarPrepareFinish())
  }
  /** 3 EXIT：回 {1} 后客户端自行断连。 */
  sendExitGame(reason = 0): void {
    this.send(C2S.EXIT, enc.encodeExit(reason))
  }
  /** 296 CHANGE_CHARAC_SLOT：不回包。 */
  sendReorderCharacters(from: number, to: number): void {
    this.send(C2S.CHANGE_CHARAC_SLOT, enc.encodeReorderCharacters(from, to))
  }
  /** 351 CHANGE_SKILL_COMMAND：回 {1}。 */
  sendChangeSkillCommand(): void {
    this.send(C2S.CHANGE_SKILL_COMMAND, enc.encodeChangeSkillCommand())
  }
  /** 210 SAVE_GAME_OPTION_1：48 字节选项，不回包。 */
  sendSaveGameOptions(options: Uint8Array): void {
    this.send(C2S.SAVE_GAME_OPTION_1, enc.encodeSaveGameOptions(options))
  }
  /** 235 SAVE_GAME_OPTION_2_CN（键位保存，脚本 @name 为 SAVE_GAME_OPTION_2_CN）：键位字节，不回包。 */
  sendSaveKeyBindings(keyBindings: Uint8Array): void {
    this.send(C2S.SAVE_GAME_OPTION_2_CN, enc.encodeSaveKeyBindings(keyBindings))
  }
  /** 297 A12_COMMAND_297：回 {1}。 */
  sendLoadingAck(): void {
    this.send(C2S.A12_COMMAND_297, enc.encodeLoadingAck())
  }
  /** 298 MAILBOX_SEND_MULTI：金币 + 2..10 件附件 + 正文。 */
  sendMailMulti(recipient: string, gold: number, items: Array<{ space: number; slot: number; itemId: number; count: number }>, body: string): void {
    this.send(C2S.MAILBOX_SEND_MULTI, enc.encodeMailSendMulti(recipient, gold, items, body))
  }
  /** 299 QUERY_CHARAC_INFO_MAILBOX。 */
  sendQueryMailRecipient(name: string): void {
    this.send(C2S.QUERY_CHARAC_INFO_MAILBOX, enc.encodeQueryMailRecipient(name))
  }
  /** 65 DEBUG_COMMAND：仅 GM 账号可用；服务端先发 0:12 系统提示再回 1:65。 */
  sendGmCommand(cmd: number, arg: Record<string, number | string> = {}): void {
    this.send(C2S.DEBUG_COMMAND, enc.encodeGmCommand(cmd, arg))
  }
  /** 39/41/127/133/207 遥测：静默发送，服务端无回包。 */
  sendTelemetry(id: 39 | 41 | 127 | 133 | 207, payload: Uint8Array = new Uint8Array(0)): void {
    this.send(id, enc.encodeTelemetry(payload))
  }
  /** 211 A12 遥测（服务端忽略）：不主动调用。 */
  sendTelemetry211(payload: Uint8Array = new Uint8Array(0)): void {
    this.send(C2S.SAVE_GAME_OPTION_2, enc.encodeTelemetry211(payload))
  }
}
