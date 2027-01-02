// A12 C2S 上行包体编码器：覆盖 t8 §3 的 112 个缺失命令（P0 46 / P1 54 / P2 12）。
// 每个函数返回包体字节（不含 13 字节帧头/AES，由 transport 负责加密与封帧）。
// 字段顺序/宽度严格对应 scripts-ch12/channel/1_<id>_*.js 与 lib/*.js 的 reader 调用。

import { ByteWriter, encodeGbk } from './codec'
import { A12_RANK_CODES, getPlayResultRankGrades } from './rankConfig'

// ============================ 组队 ============================

/** 10 REQ_PEER：u16 目标 actor + u8 类型（0 组队 / 1 交易 / 2 决斗）+ u32 参数。 */
export function encodeReqPeer(targetActor: number, type: number, arg = 0): Uint8Array {
  return new ByteWriter().u16(targetActor & 0xffff).u8(type & 0xff).u32(arg >>> 0).toBytes()
}

/**
 * 11 RES_PEER：u16 邀请方 actor + u8 类型 + 4 字节 + u8 标志（0x83 拒绝）。
 * 服务端读 `pkt.peek(2) === 1` 判断交易；party.accept 读 u16 source，party.reject 读 `pkt.seek(7); u8()===0x83`。
 */
export function encodeResPeer(sourceActor: number, type: number, accept: boolean, arg = 0, extra = 0): Uint8Array {
  const w = new ByteWriter().u16(sourceActor & 0xffff).u8(type & 0xff).u32(arg >>> 0)
  w.u8(accept ? extra & 0xff : 0x83)
  return w.toBytes()
}

/** 12 SET_PARTY_INFO：u8 标题(0..6；0 时 u32 长度 + 队名≤31 字节) + u8 人数上限(1..4) + 2 字节。 */
export function encodeSetPartyInfo(title: number, capacity: number, name = ''): Uint8Array {
  const w = new ByteWriter().u8(title & 0xff)
  if ((title & 0xff) === 0) {
    const b = encodeGbk(name)
    const n = Math.min(31, b.length)
    w.u32(n).bytes(b.subarray(0, n))
  }
  w.u8(Math.max(1, Math.min(4, capacity | 0))).zero(2)
  return w.toBytes()
}

/** 13 LEAVE_PARTY：空载荷。 */
export function encodeLeaveParty(): Uint8Array {
  return new Uint8Array(0)
}

/** 14 WALKOUT_PARTY：u8 座位。 */
export function encodeWalkoutParty(seat: number): Uint8Array {
  return new ByteWriter().u8(seat & 0xff).toBytes()
}

/** 131 CHANGE_HOST：u8 座位。 */
export function encodeChangeHost(seat: number): Uint8Array {
  return new ByteWriter().u8(seat & 0xff).toBytes()
}

/**
 * 2 SET_IP：u8 NAT(1..4) + u32 内网 IP + u32 外网 IP + u16 端口 + u32 MTU(576..65507) + u32 长度 + 字符串。
 * 外网 IP 必须等于 TCP 连接的来源地址（经 WebSocket→本机桥时恒为 127.0.0.1）；Web 端无 UDP，只有 UI 主动上报时才发送。
 */
export function encodeSetIp(nat: number, innerIp: number, outerIp: number, port: number, mtu: number, extra = ''): Uint8Array {
  const w = new ByteWriter().u8(nat & 0xff).u32(innerIp >>> 0).u32(outerIp >>> 0).u16(port & 0xffff).u32(mtu >>> 0)
  const b = encodeGbk(extra)
  w.u32(b.length).bytes(b)
  return w.toBytes()
}

/** 227 UDP_CHARACTERISTIC：u16 类别 + u16 + u16。 */
export function encodeUdpCharacteristic(category: number, first = 0, second = 0): Uint8Array {
  return new ByteWriter().u16(category & 0xffff).u16(first & 0xffff).u16(second & 0xffff).toBytes()
}

// ============================ 师徒（79/80/81/82） ============================

/** 79 REQUEST_MEMBER_ENTER：u32 长度 + 角色名（<30 字节）。 */
export function encodeMentorRequest(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 80 REQUEST_MEMBER_ENTER_REPLY：u8 决定（0/1 接受、2..4 拒绝）。 */
export function encodeMentorReply(decision: number): Uint8Array {
  return new ByteWriter().u8(decision & 0xff).toBytes()
}

/** 81 MEMBER_SECEDE：u32 长度 + 角色名。 */
export function encodeMentorSecede(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 82 CALL_MEMBER_LIST：空载荷。 */
export function encodeMentorList(): Uint8Array {
  return new Uint8Array(0)
}

// ============================ 交易 ============================

/** 26 SET_TRADE_STATE：u8 状态（0/1 准备、2 取消、3 确认、4 重置）。 */
export function encodeSetTradeState(state: number): Uint8Array {
  return new ByteWriter().u8(state & 0xff).toBytes()
}

// ============================ 好友 / 黑名单 ============================

/** 63/64/128/129：u32 长度 + 角色名（<30 字节）。 */
export function encodeNameCmd(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 130 REQUEST_BLACKLIST：空载荷。 */
export function encodeRequestBlacklist(): Uint8Array {
  return new Uint8Array(0)
}

/** 273 CHANGE_EMOTION：u16 表情编号。 */
export function encodeChangeEmotion(emotion: number): Uint8Array {
  return new ByteWriter().u16(emotion & 0xffff).toBytes()
}

// ============================ 公会 ============================

/** 70 / 149 / 150 / 151 / 71 / 76 / 77 / 168：空载荷。 */
export function encodeEmpty(): Uint8Array {
  return new Uint8Array(0)
}

/** 136 SET_SUB_GUILD_MASTER：u32 长度 + 名字 + u8 职位(0/2/3/4)。 */
export function encodeSetGuildGrade(name: string, grade: number): Uint8Array {
  return new ByteWriter().lenStrGbk(name).u8(grade & 0xff).toBytes()
}

/** 161 CALL_GUILD_INVITE：u32 长度 + 名字。 */
export function encodeGuildInvite(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 162 REPLY_GUILD_INVITE：u8 1 接受 / 0 拒绝。 */
export function encodeReplyGuildInvite(accept: boolean): Uint8Array {
  return new ByteWriter().u8(accept ? 1 : 0).toBytes()
}

/** 163 REQUEST_GUILD_SECEDE：u32 长度 + 名字（长度 0 = 自己退出）。 */
export function encodeGuildSecede(name = ''): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 164 NOTIFY_MESSAGE_TO_GUILD：u32 长度 + 公告 ≤100 字节。 */
export function encodeGuildMessage(message: string): Uint8Array {
  const b = encodeGbk(message)
  const n = Math.min(100, b.length)
  return new ByteWriter().u32(n).bytes(b.subarray(0, n)).toBytes()
}

/** 165 GUILD_MASTER_DELEGATE：u32 长度 + 名字。 */
export function encodeGuildDelegate(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 166 CHECK_GUILD_NAME_DOUBLE：u32 长度 + 公会名（1..22 字节 GBK）。 */
export function encodeCheckGuildName(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

/** 167 CHECK_GUILD_ADDRESS_DOUBLE：u32 长度 + 地址（1..12 字节）。 */
export function encodeCheckGuildAddress(address: string): Uint8Array {
  return new ByteWriter().lenStrGbk(address).toBytes()
}

// ============================ 拍卖 ============================

/** 192 AUCTION_ASK_AVERAGE_PRICE：u32 物品 + u8 强化。 */
export function encodeAuctionAverage(itemId: number, upgrade = 0): Uint8Array {
  return new ByteWriter().u32(itemId >>> 0).u8(upgrade & 0xff).toBytes()
}

/** 193 AUCTION_REGIST_ITEM：u8 空间 + u8 槽 + u32 物品 + u32 数量 + u32 起拍价 + u32 一口价。 */
export function encodeAuctionRegist(space: number, slot: number, itemId: number, count: number, bid: number, buyout: number): Uint8Array {
  return new ByteWriter()
    .u8(space & 0xff).u8(slot & 0xff).u32(itemId >>> 0).u32(count >>> 0).u32(bid >>> 0).u32(buyout >>> 0).toBytes()
}

/** 194 AUCTION_REGIST_CANCEL：u32 拍卖 id + u32 高位（服务端读低 32 位，高位非 0 回 151）。 */
export function encodeAuctionCancel(auctionId: number): Uint8Array {
  return new ByteWriter().u32(auctionId >>> 0).u32(0).toBytes()
}

/** 195 AUCTION_BIDDING：u32 出价 + u32 拍卖 id + u32 高位（高位非 0 回 154）。 */
export function encodeAuctionBid(amount: number, auctionId: number): Uint8Array {
  return new ByteWriter().u32(amount >>> 0).u32(auctionId >>> 0).u32(0).toBytes()
}

/** 196 AUCTION_SEARCH_BY_ITEM_KEY：u32 偏移 + u8 最低强化 + u8 最高强化 + u8 数(1..20) + u16 分类 + N×u32 物品。 */
export function encodeAuctionSearchByItem(offset: number, minUp: number, maxUp: number, category: number, items: number[]): Uint8Array {
  const list = items.slice(0, 20)
  const w = new ByteWriter().u32(offset >>> 0).u8(minUp & 0xff).u8(maxUp & 0xff).u8(list.length & 0xff).u16(category & 0xffff)
  for (const it of list) w.u32(it >>> 0)
  return w.toBytes()
}

/** 197 AUCTION_SEARCH_BY_NO_ITEM_KEY：u32 偏移 + u16 分类 + u8 稀有度(6 不限) + u8 最低强化 + u8 最高强化 + u8 最低等级 + u8 最高等级。 */
export function encodeAuctionSearchByCondition(offset: number, category: number, rarity: number, minUp: number, maxUp: number, minLevel: number, maxLevel: number): Uint8Array {
  return new ByteWriter()
    .u32(offset >>> 0).u16(category & 0xffff).u8(rarity & 0xff).u8(minUp & 0xff).u8(maxUp & 0xff)
    .u8(minLevel & 0xff).u8(maxLevel & 0xff).toBytes()
}

/** 198 / 199：空载荷。 */
export function encodeAuctionMine(): Uint8Array {
  return new Uint8Array(0)
}

// ============================ 决斗 ============================

/** 53 MAKE_PVP_ROOM：u8 标题(0=自定义) + [标题 0：u32 长 + 房名≤29] + u16 地图 + u8 有密码 + [u32 长 + 密码≤8] + u8 练习。 */
export function encodeMakePvpRoom(title: number, name: string, map: number, password: string, practice: boolean): Uint8Array {
  const w = new ByteWriter().u8(title & 0xff)
  if ((title & 0xff) === 0) {
    const b = encodeGbk(name)
    const n = Math.min(29, b.length)
    w.u32(n).bytes(b.subarray(0, n))
  }
  w.u16(map & 0xffff)
  if (password && password.length > 0) {
    const pb = encodeGbk(password)
    const pn = Math.min(8, pb.length)
    w.u8(1).u32(pn).bytes(pb.subarray(0, pn))
  } else {
    w.u8(0)
  }
  w.u8(practice ? 1 : 0)
  return w.toBytes()
}

/** 54 ENTER_PVP_ROOM：u16 房间号 + u8 有密码 + [u32 长 + 密码]。 */
export function encodeEnterPvpRoom(roomId: number, password = ''): Uint8Array {
  const w = new ByteWriter().u16(roomId & 0xffff)
  if (password && password.length > 0) {
    const pb = encodeGbk(password)
    const n = Math.min(8, pb.length)
    w.u8(1).u32(n).bytes(pb.subarray(0, n))
  } else {
    w.u8(0)
  }
  return w.toBytes()
}

/** 55 SET_PVP_SEAT_STATE：u8 座位 + u8 状态（0..4 队伍、254 离开/踢出、255 关闭空座）。 */
export function encodeSetPvpSeat(seat: number, state: number): Uint8Array {
  return new ByteWriter().u8(seat & 0xff).u8(state & 0xff).toBytes()
}

/** 56 SET_PVP_READY_STATE：u8 准备(0/1)。 */
export function encodeSetPvpReady(ready: boolean): Uint8Array {
  return new ByteWriter().u8(ready ? 1 : 0).toBytes()
}

/** 57 SET_PVP_TEAM_MODE：u8 线上模式 0..4。 */
export function encodeSetPvpMode(mode: number): Uint8Array {
  return new ByteWriter().u8(mode & 0xff).toBytes()
}

/** 58 DIE_PVP_CHARACTER：u16 击杀者 actor（0xFFFF 无）。 */
export function encodePvpDied(killerActor: number): Uint8Array {
  return new ByteWriter().u16(killerActor & 0xffff).toBytes()
}

/** 59 PVP_TIME_OUT：服务端不读取载荷（空包体即可）。 */
export function encodePvpTimeout(): Uint8Array {
  return new Uint8Array(0)
}

/** 60 END_PVP_RESULT：空载荷。 */
export function encodePvpEndResult(): Uint8Array {
  return new Uint8Array(0)
}

/**
 * 61 RES_PVP_RANK：66 字节。[22..53] 8×u32 得分项、[58..61] u32 战斗毫秒；其余字节 0。
 * 服务端 pvp.opReport 用 8 项求和作为成绩并校验 total ≤ 0x7FFFFFFF。
 */
export function encodePvpReport(scores: number[], elapsedMs: number): Uint8Array {
  const buf = new Uint8Array(66)
  const dv = new DataView(buf.buffer)
  for (let i = 0; i < 8; i++) dv.setUint32(22 + i * 4, (scores[i] || 0) >>> 0, true)
  dv.setUint32(58, Math.max(0, elapsedMs | 0) >>> 0, true)
  return buf
}

/** 62 SET_PVP_MAP_INDEX：u16 地图序号。 */
export function encodeSetPvpMap(map: number): Uint8Array {
  return new ByteWriter().u16(map & 0xffff).toBytes()
}

/** 101 QUICK_JOIN_ROOM：u8 0。 */
export function encodeQuickJoin(): Uint8Array {
  return new ByteWriter().u8(0).toBytes()
}

// ============================ 个人商店 ============================

/** 85 BUY_PRIVATE_STORE_ITEM：u16 摊位格 + u32 数量。 */
export function encodePrivateStoreBuy(slot: number, count: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).u32(Math.max(1, count | 0) >>> 0).toBytes()
}

/** 86 ENTER_PRIVATE_STORE：u16 店主 actor。 */
export function encodePrivateStoreEnter(actor: number): Uint8Array {
  return new ByteWriter().u16(actor & 0xffff).toBytes()
}

/** 87 EXIT_PRIVATE_STORE / 88 CREATE_PRIVATE_STORE / 89 REMOVE_PRIVATE_STORE：空载荷。 */
export function encodePrivateStoreEmpty(): Uint8Array {
  return new Uint8Array(0)
}

/** 90 COMPLETE_PRIVATE_STORE：u32 标题长度 + 标题 + u8 件数 + N×(u16 摊位格<14, u32 单价, u8 空间, u16 背包槽, u32 数量)。 */
export function encodePrivateStoreComplete(
  title: string,
  listings: Array<{ slot: number; price: number; space: number; bagSlot: number; count: number }>,
): Uint8Array {
  const tb = encodeGbk(title)
  const tn = Math.min(40, tb.length)
  const list = listings.slice(0, 14)
  const w = new ByteWriter().u32(tn).bytes(tb.subarray(0, tn)).u8(list.length & 0xff)
  for (const l of list) {
    w.u16(l.slot & 0xffff).u32(l.price >>> 0).u8(l.space & 0xff).u16(l.bagSlot & 0xffff).u32(l.count >>> 0)
  }
  return w.toBytes()
}

/** 86/85 等回包解码已放在 notify.ts；此处仅 C2S。 */

// ============================ 物品 / 强化 / 时装 ============================

/** 18 DELETE_ITEM：u8 空间 + u8 条数(1..100) + N×(u16 原因, u16 槽, u32 物品, u32 数量)。 */
export function encodeDeleteItems(space: number, entries: Array<{ reason: number; slot: number; itemId: number; count: number }>): Uint8Array {
  const list = entries.slice(0, 100)
  const w = new ByteWriter().u8(space & 0xff).u8(list.length & 0xff)
  for (const e of list) w.u16(e.reason & 0xffff).u16(e.slot & 0xffff).u32(e.itemId >>> 0).u32(e.count >>> 0)
  return w.toBytes()
}

/** 29 LOTTERY：u16 主背包槽。 */
export function encodeLottery(slot: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).toBytes()
}

/** 32 USE_ETC_ITEM：u16 主背包槽（脚本兼容 2 或 16 字节载荷，这里按 2 字节发）。 */
export function encodeUseEtcItem(slot: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).toBytes()
}

/** 51 USE_EQUIP：u8 穿戴栏位 0..22。 */
export function encodeReportEquipWear(slot: number): Uint8Array {
  return new ByteWriter().u8(slot & 0xff).toBytes()
}

/** 170 USE_BOOSTER_ITEM：u16 主背包槽。 */
export function encodeUseBooster(slot: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).toBytes()
}

/** 220 GET_FREE_COIN：空载荷。 */
export function encodeGetFreeCoin(): Uint8Array {
  return new Uint8Array(0)
}

/** 221 MULTI_BOX_LOTTERY：u8 种类(0/3 普通,1,2) + u16 箱子槽 + u16 钥匙槽。 */
export function encodeMultiBoxLottery(kind: number, boxSlot: number, keySlot: number): Uint8Array {
  return new ByteWriter().u8(kind & 0xff).u16(boxSlot & 0xffff).u16(keySlot & 0xffff).toBytes()
}

/** 286/287/288 REQUEST_ITEM_LOCK / UNLOCK / UNLOCK_CANCEL：u8 空间 + u16 槽。 */
export function encodeItemLock(wire: number, slot: number): Uint8Array {
  return new ByteWriter().u8(wire & 0xff).u16(slot & 0xffff).toBytes()
}

/** 84 MOD_ITEM_ATTR：u16 装备槽 + u32 装备编号 + u16 道具槽。 */
export function encodeModItemAttr(slot: number, itemId: number, waxSlot: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).u32(itemId >>> 0).u16(waxSlot & 0xffff).toBytes()
}

/** 218 INVEST_ITEM_AMPLIFY_OPTION：u8 模式 + u16 装备槽 + u32 装备编号 + u16 材料槽 + u32 材料编号。 */
export function encodeAmplify(mode: number, slot: number, itemId: number, matSlot: number, matItemId: number): Uint8Array {
  return new ByteWriter().u8(mode & 0xff).u16(slot & 0xffff).u32(itemId >>> 0).u16(matSlot & 0xffff).u32(matItemId >>> 0).toBytes()
}

/** 290 ENCHANT_BY_BEAD：u8 0 + u16 宝珠槽 + u8 0 + u16 装备槽。 */
export function encodeBeadEnchant(beadSlot: number, equipSlot: number): Uint8Array {
  return new ByteWriter().u8(0).u16(beadSlot & 0xffff).u8(0).u16(equipSlot & 0xffff).toBytes()
}

/** 102 COMPOUND_AVATAR：22 字节。 */
export function encodeCompoundAvatar(req: {
  toolSlot: number; firstSlot: number; firstItem: number; secondSlot: number; secondItem: number
  requestedItem: number; option: number; random: number; mode: number
}): Uint8Array {
  return new ByteWriter()
    .u16(req.toolSlot & 0xffff).u16(req.firstSlot & 0xffff).u32(req.firstItem >>> 0)
    .u16(req.secondSlot & 0xffff).u32(req.secondItem >>> 0).u32(req.requestedItem >>> 0)
    .u16(req.option & 0xffff).u8(req.random & 0xff).u8(req.mode & 0xff).toBytes()
}

/** 214 USE_AVATAR_EMBLEM：u16 时装槽 + u32 时装编号 + u8 0 + u8 N + N×(u16 徽章槽, u32 徽章编号, u8 插槽序号)。 */
export function encodeUseAvatarEmblem(slot: number, itemId: number, entries: Array<{ slot: number; emblem: number; socket: number }>): Uint8Array {
  const list = entries.slice(0, 5)
  const w = new ByteWriter().u16(slot & 0xffff).u32(itemId >>> 0).u8(0).u8(list.length & 0xff)
  for (const e of list) w.u16(e.slot & 0xffff).u32(e.emblem >>> 0).u8(e.socket & 0xff)
  return w.toBytes()
}

/** 215 DISJOINT_AVATAR：u16 时装槽 + u32 时装编号。 */
export function encodeDisjointAvatar(slot: number, itemId: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).u32(itemId >>> 0).toBytes()
}

/** 219 ADD_AVATAR_SOCKET：u16 时装槽 + u32 时装编号 + u16 道具槽。 */
export function encodeAddAvatarSocket(slot: number, itemId: number, toolSlot: number): Uint8Array {
  return new ByteWriter().u16(slot & 0xffff).u32(itemId >>> 0).u16(toolSlot & 0xffff).toBytes()
}

// ============================ 商业 ============================

export interface CashShopPurchaseEntry {
  payment: number
  option?: number
  period: number
  goods: number
  itemOptions?: Array<{ itemId: number; option: number }>
  choices?: Array<{ pkg: number; grp: number; idx: number }>
}

/**
 * 67 BUY_CERASHOP_ITEM：u8 0 + u8 件数 + N×(u8 付款方式, u8 选项(A12), u8 期限, u32 商品,
 * u8 选项数, N×(u32, u8), u8 礼包选择数, N×(u32, u16, u16))。共 1..36 件。
 */
export function encodeBuyCashShop(entries: CashShopPurchaseEntry[]): Uint8Array {
  const list = entries.slice(0, 36)
  const w = new ByteWriter().u8(0).u8(list.length & 0xff)
  for (const e of list) {
    w.u8(e.payment & 0xff).u8((e.option ?? 0) & 0xff).u8(e.period & 0xff).u32(e.goods >>> 0)
    const opts = (e.itemOptions || []).slice(0, 16)
    w.u8(opts.length & 0xff)
    for (const o of opts) w.u32(o.itemId >>> 0).u8(o.option & 0xff)
    const choices = (e.choices || []).slice(0, 16)
    w.u8(choices.length & 0xff)
    for (const c of choices) w.u32(c.pkg >>> 0).u16(c.grp & 0xffff).u16(c.idx & 0xffff)
  }
  return w.toBytes()
}

/** 68 A12_CASH_BUTTON_PROBE：空载荷。 */
export function encodeCashButtonProbe(): Uint8Array {
  return new Uint8Array(0)
}

/** 234 USE_VENDING_MACHINE：u32 售货机编号 + u32 分组 + u16 材料槽。 */
export function encodeUseVendingMachine(machine: number, group: number, slot: number): Uint8Array {
  return new ByteWriter().u32(machine >>> 0).u32(group >>> 0).u16(slot & 0xffff).toBytes()
}

/** 305 SECRET_SHOP_BUY：u32 物品 + u32 数量。 */
export function encodeSecretShopBuy(itemId: number, count: number): Uint8Array {
  return new ByteWriter().u32(itemId >>> 0).u32(Math.max(1, count | 0) >>> 0).toBytes()
}

// ============================ 副职业 ============================

/** 179 TRY_ENCHANT：服务端未实现，统一回 {0,17}；模式 0/1 带配方与条目，模式 2 空。 */
export function encodeTryEnchant(mode: number, recipeId = 0, entries: Array<{ space: number; slot: number }> = []): Uint8Array {
  const w = new ByteWriter().u8(mode & 0xff)
  if (mode === 0 || mode === 1) {
    const list = entries.slice(0, 16)
    w.u32(recipeId >>> 0).u8(list.length & 0xff)
    for (const e of list) w.u8(e.space & 0xff).u16(e.slot & 0xffff)
  }
  return w.toBytes()
}

/** 253 CREATE_DISJOINT_STORE：u32 标题长度(≤256) + 标题 + u32 手续费 + u16 x + u16 y。 */
export function encodeCreateDisjointStore(title: string, fee: number, x: number, y: number): Uint8Array {
  const tb = encodeGbk(title)
  const tn = Math.min(256, tb.length)
  return new ByteWriter().u32(tn).bytes(tb.subarray(0, tn)).u32(fee >>> 0).u16(x & 0xffff).u16(y & 0xffff).toBytes()
}

/** 254 REQUEST_DISJOINT_ITEM：u16 店主 actor + u16 槽 + u8 空间。 */
export function encodeRequestDisjoint(owner: number, slot: number, wire: number): Uint8Array {
  return new ByteWriter().u16(owner & 0xffff).u16(slot & 0xffff).u8(wire & 0xff).toBytes()
}

/** 255 / 258 / 259 / 261：空载荷。 */
export function encodeExpertEmpty(): Uint8Array {
  return new Uint8Array(0)
}

/** 257 COMPOUND_ITEM_BY_EXPERT_JOB：u32 配方编号 + u8 次数。 */
export function encodeExpertCompound(recipeId: number, count: number): Uint8Array {
  return new ByteWriter().u32(recipeId >>> 0).u8(count & 0xff).toBytes()
}

/** 260 ENTER_DISJOINT_STORE：u16 店主 actor。 */
export function encodeEnterDisjointStore(owner: number): Uint8Array {
  return new ByteWriter().u16(owner & 0xffff).toBytes()
}

/** 270 LEARN_EXPERT_RECIPE：u32 配方编号 + u16 槽。 */
export function encodeLearnExpertRecipe(recipeId: number, slot: number): Uint8Array {
  return new ByteWriter().u32(recipeId >>> 0).u16(slot & 0xffff).toBytes()
}

// ============================ NPC / 副本 / 系统 / 设置 / GM / 邮件 ============================

/** 241 GIVE_GIFT_TO_NPC：u16 NPC + u8 空间 + u16 槽 + u32 物品 + u32 数量。 */
export function encodeGiveGift(npc: number, wire: number, slot: number, itemId: number, count: number): Uint8Array {
  return new ByteWriter().u16(npc & 0xffff).u8(wire & 0xff).u16(slot & 0xffff).u32(itemId >>> 0).u32(count >>> 0).toBytes()
}

/** 50 DROP_ITEM：i16 x + i16 y + u8 页签 + u16 槽 + u32 数量(0 视为 1) + u8 标志。 */
export function encodeDropItemInDungeon(x: number, y: number, tab: number, slot: number, count: number, flag = 0): Uint8Array {
  return new ByteWriter().i16(Math.round(x)).i16(Math.round(y)).u8(tab & 0xff).u16(slot & 0xffff).u32(count >>> 0).u8(flag & 0xff).toBytes()
}

/** 169 DEATHTOWER_STAGE_COMMAND：u8 阶段(1 开始 / 2 完成)。 */
export function encodeTowerStage(stage: number): Uint8Array {
  return new ByteWriter().u8(stage & 0xff).toBytes()
}

/** 204 DUNGEON_EVENT_STORY_PAUSE：u8 暂停(0/1) + u8 阶段(0/1)。 */
export function encodeStoryPause(pause: boolean, phase: number): Uint8Array {
  return new ByteWriter().u8(pause ? 1 : 0).u8(phase & 0xff).toBytes()
}

/** 274 DIE_BLOOD_MONSTER：u8 数量 + N×u16 uid。 */
export function encodeAltarDieMonsters(uids: number[]): Uint8Array {
  const list = uids.slice(0, 64)
  const w = new ByteWriter().u8(list.length & 0xff)
  for (const u of list) w.u16(u & 0xffff)
  return w.toBytes()
}

/** 277 BLOOD_ROUND_UI_PREPARE_FINISH：空载荷（全 0）。 */
export function encodeAltarPrepareFinish(): Uint8Array {
  return new Uint8Array(0)
}

/** 3 EXIT：u8 原因（可省略；这里发 0）。 */
export function encodeExit(reason = 0): Uint8Array {
  return new ByteWriter().u8(reason & 0xff).toBytes()
}

/** 296 CHANGE_CHARAC_SLOT：u32 原下标 + u32 新下标。 */
export function encodeReorderCharacters(from: number, to: number): Uint8Array {
  return new ByteWriter().u32(from >>> 0).u32(to >>> 0).toBytes()
}

/** 351 CHANGE_SKILL_COMMAND：服务端不解析请求体，仅回 {1}；发空载荷。 */
export function encodeChangeSkillCommand(): Uint8Array {
  return new Uint8Array(0)
}

/** 210 SAVE_GAME_OPTION_1：u32 48 + 48 字节（24×int16 LE）。 */
export function encodeSaveGameOptions(options: Uint8Array): Uint8Array {
  const buf = options.length === 48 ? options : new Uint8Array(48)
  return new ByteWriter().u32(48).bytes(buf).toBytes()
}

/** 235 SAVE_GAME_OPTION_2_CN（脚本 1_235 的 @name；t8 称“键位保存 CN”）：u32 长度 + 键位字节（A12 客户端 160 字节，服务端校验 132..512 且偶数长度）。 */
export function encodeSaveKeyBindings(keyBindings: Uint8Array): Uint8Array {
  return new ByteWriter().u32(keyBindings.length).bytes(keyBindings).toBytes()
}

/** 211 SAVE_GAME_OPTION_2（A12 遥测，服务端忽略）：仅提供常量/编码器，UI 不调用。 */
export function encodeTelemetry211(payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  return payload
}

/** 39/41/127/133/207 遥测：透传原始字节（服务端静默接收）。 */
export function encodeTelemetry(payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  return payload
}

/** 297 A12_COMMAND_297：空载荷。 */
export function encodeLoadingAck(): Uint8Array {
  return new Uint8Array(0)
}

/** 65 DEBUG_COMMAND：按子命令编码。 */
export const GM_CMD = Object.freeze({
  ACTIVATE: 0, UP: 1, DOWN: 2, JOB: 3, RESET_SKILLS: 4, SKILL: 5, ITEM: 6, LEVEL: 7,
  KICK: 12, QUERY: 23, EXP: 100, MOVE: 101,
})

export function encodeGmCommand(cmd: number, arg: Record<string, number | string> = {}): Uint8Array {
  const w = new ByteWriter().u8(cmd & 0xff)
  switch (cmd) {
    case GM_CMD.LEVEL: w.u8(Number(arg.level) & 0xff); break
    case GM_CMD.JOB: w.u8(Number(arg.flag ?? 1) & 0xff).u8(Number(arg.grow) & 0xff); break
    case GM_CMD.SKILL: w.u8(Number(arg.skill) & 0xff).u8(Number(arg.level) & 0xff); break
    case GM_CMD.ITEM: w.u32(Number(arg.key) >>> 0).u32(Number(arg.count) >>> 0); break
    case GM_CMD.EXP: w.u32(Number(arg.exp) >>> 0); break
    case GM_CMD.MOVE: w.u8(Number(arg.village) & 0xff).u8(Number(arg.area) & 0xff).u16(Number(arg.x) & 0xffff).u16(Number(arg.y) & 0xffff); break
    case GM_CMD.KICK: case GM_CMD.QUERY: w.lenStrGbk(String(arg.name || '')); break
    default: break // ACTIVATE/UP/DOWN/RESET_SKILLS 无参数
  }
  return w.toBytes()
}

/**
 * 298 MAILBOX_SEND_MULTI：同 97，金币后多 u8 件数(2..10)，N×(u8 空间, u16 槽, u32 物品, u32 数量) + lenStr 正文(<512) + u32 0。
 * 每件附件一封邮件（第一封带金币与正文）。
 */
export function encodeMailSendMulti(
  recipient: string,
  gold: number,
  items: Array<{ space: number; slot: number; itemId: number; count: number }>,
  body: string,
): Uint8Array {
  const list = items.slice(0, 10)
  const w = new ByteWriter().lenStrGbk(recipient).u32(Math.max(0, gold >>> 0)).u8(list.length & 0xff)
  for (const it of list) w.u8(it.space & 0xff).u16(it.slot & 0xffff).u32(it.itemId >>> 0).u32(it.count >>> 0)
  w.lenStrGbk(body).u32(0)
  return w.toBytes()
}

/** 299 QUERY_CHARAC_INFO_MAILBOX：u32 长度 + 角色名（<30）。 */
export function encodeQueryMailRecipient(name: string): Uint8Array {
  return new ByteWriter().lenStrGbk(name).toBytes()
}

// ============================ 已覆盖 45 项的字段漂移修复 ============================

/**
 * 30 CHANGE_SKILLSLOT（t8 §5 必修 ①）：t8 的最终口径要求发送 `u8 tree + u8 slotA + u8 slotB`，
 * 且服务端回包为 `{1, tree, A, B}`。注意当前 ch12 服务端脚本实际只读 3 字节（tree, a, b）并回 4 字节，
 * 因此这里按 3 字节发送。
 */
export function encodeChangeSkillSlot(tree: number, slotA: number, slotB: number): Uint8Array {
  return new ByteWriter().u8(tree & 0xff).u8(slotA & 0xff).u8(slotB & 0xff).toBytes()
}

/**
 * 49 SET_PLAY_RESULT（t8 §5 必修 ③ / RESULT-01 / t35 RV-05）：settlement.playResult 只采信 body[0]。
 * - `score` 在 0..100：直接作为 A12 实时评分写入首字节（PC 语义：实时评分，不是累计分）；
 * - `score` > 100（现有调用方 dungeonEngine 传的是 0..8000+ 的副本累计 rawScore）：按当前生效的
 *   `[rank grade]` 表（rankConfig.ts，默认 A12 表 99/97/95/81/76/71/66/61）把 rankCode 折算为对应档位的
 *   段位分数写入首字节，使服务端 buildA12PlayResult 在无耗时奖励时反推的段位与本地 rankCode 一致。
 *   `score` 不在 0..100（含负数/NaN）同样走 rankCode 映射。
 * 表可由版本 profile / PVF `etc/ranksysteminfo.etc` 注入（setPlayResultRankConfig），缺失/不足 5 档回退默认表。
 * 服务端随后回 1:49 {1}，Boss 已死未结算时还会发 0:34 + 0:35。
 */
export function encodePlayResult(score: number, rankCode = 85): Uint8Array {
  let s: number
  if (Number.isFinite(score) && score >= 0 && score <= 100) {
    s = Math.round(score)
  } else {
    const grades = getPlayResultRankGrades()
    s = 30 // 低于最低档（或 rankCode 非法）→ F 档最低分，服务端无 grade <= 30 → rankCode 30
    for (let i = 0; i < A12_RANK_CODES.length; i++) {
      if (rankCode >= A12_RANK_CODES[i]) {
        s = i < grades.length ? grades[i] : 30
        break
      }
    }
  }
  return new ByteWriter().u8(s & 0xff).toBytes()
}
