// A12 下行分发：0:x 通知（t8 §4 的 66 缺口 + 4 个 sendToArea 补充）与 112 缺口命令的回包（cls=1）。
// A12Client.dispatch 对既有 45 项保持原有的 if/else 分支；未被既有分支处理的帧再来到这里。
// 返回 true 表示该帧被协议层处理（回调已触发或明确静默），false 表示未识别。

import { ByteReader } from './codec'
import { C2S, S2C } from './ids'
import type { ProtocolCallbacks } from './callbacks'
import type {
  AuctionRowKind,
} from './types'
import {
  decodeAltarCountdown,
  decodeAltarCrazy,
  decodeAltarDungeonInfo,
  decodeAltarItems,
  decodeAltarResult,
  decodeAltarSpawn,
  decodeAltarStartMap,
  decodeAuctionAverage,
  decodeAuctionList,
  decodeAuctionServiceState,
  decodeBlacklist,
  decodeCashShopStatus,
  decodeComicCut,
  decodeDropNotice,
  decodeExpertInfo,
  decodeFreeCoinEligibility,
  decodeFriendList,
  decodeFriendStatus,
  decodeGameOptions,
  decodeGmAuth,
  decodeGmQueryAccount,
  decodeGuildCreated,
  decodeGuildDelegated,
  decodeGuildGrade,
  decodeGuildInfo,
  decodeGuildInvitation,
  decodeGuildInvitationResult,
  decodeGuildMembers,
  decodeGuildMemberLeft,
  decodeGuildMessage,
  decodeItemLockList,
  decodeMegaphone,
  decodeMentorInvite,
  decodeMentorList,
  decodeMentorResult,
  decodeNpcFavor,
  decodeNpcMood,
  decodePartyAccepted,
  decodePartyHost,
  decodePartyInfo,
  decodePartyInvite,
  decodePartyIpInfo,
  decodePartyKick,
  decodePartySelection,
  decodePlayResult,
  decodePrivateStoreBrowse,
  decodePrivateStoreBuy,
  decodePvpDeath,
  decodePvpReady,
  decodePvpRecord,
  decodePvpResult,
  decodePvpRoomState,
  decodePvpRooms,
  decodePvpSeats,
  decodePvpStart,
  decodeSecretShop,
  decodeSharedEffect,
  decodeStoreSold,
  decodeStoreStock,
  decodeStoreTitle,
  decodeStoryPause,
  decodeTowerEplp,
  decodeTowerFloor,
  decodeTowerInfo,
  decodeTowerRanking,
  decodeTowerReward,
  decodeTradeClose,
  decodeTradeDone,
  decodeTradeOffer,
  decodeTradeState,
  decodeWhisper,
} from './notify'

// ---------------------------------------------------------------------------
// cls=0 下行通知
// ---------------------------------------------------------------------------

export function dispatchProtocolNotify(cb: ProtocolCallbacks, id: number, r: ByteReader): boolean {
  switch (id) {
    // ---- 组队 ----
    case 3: cb.onPartySelectionState?.(decodePartySelection(r)); return true
    case 7: {
      // t35 RV-01：u8 type 决定布局与回调。type=1 为交易邀请（u32 createdAt），只触发 onTradeInvite。
      const inv = decodePartyInvite(r)
      if (inv.type === 1) cb.onTradeInvite?.({ actor: inv.actor, arg: inv.arg, createdAt: inv.createdAt ?? 0 })
      else cb.onPartyInvite?.(inv)
      return true
    }
    case 8: {
      // t35 RV-02：type=1 为交易接受（arg + u8 0 + createdAt，12 字节），只触发 onTradeAccepted。
      const acc = decodePartyAccepted(r)
      if (acc.type === 1) cb.onTradeAccepted?.({ actor: acc.actor, arg: acc.arg ?? 0, createdAt: acc.createdAt ?? 0 })
      else cb.onPartyAccepted?.(acc)
      return true
    }
    case 9: cb.onPartyInfo?.(decodePartyInfo(r)); return true
    case 10: cb.onPartyKick?.(decodePartyKick(r)); return true
    case 11: cb.onPartyIpInfo?.(decodePartyIpInfo(r)); return true
    case 26: cb.onPartyHost?.(decodePartyHost(r)); return true

    // ---- 交易 ----
    case 15: cb.onTradeOffer?.(decodeTradeOffer(r)); return true
    case 16: {
      const c = decodeTradeClose(r)
      cb.onTradeClose?.(c.code, c.reason)
      return true
    }
    case 17: cb.onTradeState?.(decodeTradeState(r)); return true
    case 18: cb.onTradeDone?.(decodeTradeDone(r)); return true

    // ---- 决斗 ----
    case 41: cb.onPvpRooms?.(decodePvpRooms(r)); return true
    case 42: cb.onPvpRoomState?.(decodePvpRoomState(r)); return true
    case 43: cb.onPvpSeats?.(decodePvpSeats(r)); return true
    case 44: cb.onPvpReady?.(decodePvpReady(r)); return true
    case 45: cb.onPvpStart?.(decodePvpStart(r)); return true
    case 46: cb.onPvpDeath?.(decodePvpDeath(r)); return true
    case 47: cb.onPvpResult?.(decodePvpResult(r)); return true
    case 48: cb.onPvpRecord?.(decodePvpRecord(r)); return true
    case 49: cb.onPvpReportRequest?.(); return true

    // ---- 好友 / 黑名单 / 师徒 ----
    case 54: cb.onFriendStatus?.(decodeFriendStatus(r, true)); return true
    case 55: cb.onFriendStatus?.(decodeFriendStatus(r, false)); return true
    case 56: cb.onFriendList?.(decodeFriendList(r)); return true
    case 73: cb.onMentorInvite?.(decodeMentorInvite(r)); return true
    case 74: cb.onMentorResult?.(decodeMentorResult(r)); return true

    // ---- 聊天扩展 ----
    case 65: cb.onWhisper?.(decodeWhisper(r)); return true
    case 130: cb.onMegaphone?.(decodeMegaphone(r)); return true

    // ---- 公会 ----
    case 59: cb.onGuildMemberLeft?.(decodeGuildMemberLeft(r)); return true
    case 70: cb.onGuildInfo?.(decodeGuildInfo(r)); return true
    case 71: cb.onGuildCreated?.(decodeGuildCreated(r)); return true
    case 139: cb.onGuildGrade?.(decodeGuildGrade(r)); return true
    case 152: cb.onGuildGradeChanged?.(decodeGuildGrade(r)); return true
    case 153: cb.onGuildMessage?.(decodeGuildMessage(r)); return true
    case 159: cb.onGuildInvite?.(decodeGuildInvitation(r)); return true
    case 160: cb.onGuildInviteResult?.(decodeGuildInvitationResult(r)); return true
    case 161: cb.onGuildDelegated?.(decodeGuildDelegated(r)); return true
    case 162: cb.onYouAreGuildMaster?.(); return true

    // ---- 拍卖 ----
    case 197: cb.onAuctionServiceState?.(decodeAuctionServiceState(r)); return true

    // ---- 个人商店 ----
    case 81: cb.onStoreTitle?.(decodeStoreTitle(r)); return true
    case 82: cb.onStoreSold?.(decodeStoreSold(r)); return true
    case 83: cb.onStoreStock?.(decodeStoreStock(r)); return true

    // ---- 物品 / 强化 / 时装 / 商业 / 副职业 ----
    case 270: cb.onItemLockList?.(decodeItemLockList(r)); return true
    // 0:4 城镇定时恢复虚弱（fatigue.js:116：u8 新虚弱）→ 复用 A12Client 既有的 onStamina 回调。
    case 4: (cb as ProtocolCallbacks & { onStamina?: (stamina: number) => void }).onStamina?.(r.u8()); return true
    case 66: cb.onCashShopStatus?.(decodeCashShopStatus(r)); return true
    case 219: cb.onExpertInfo?.(decodeExpertInfo(r)); return true
    case 220: cb.onDisjointStoreInfo?.(decodeDisjointStoreInfoCompat(r)); return true
    case 231: cb.onDisjointStoreClosed?.(r.u16()); return true
    case 233: cb.onSharedEffect?.(decodeSharedEffect(r)); return true
    case 208: cb.onNpcFavor?.(decodeNpcFavor(r)); return true
    case 209: cb.onNpcMood?.(decodeNpcMood(r)); return true
    case 283: cb.onSecretShop?.(decodeSecretShop(r)); return true

    // ---- 塔 / 祭坛 ----
    case 154: cb.onTowerInfo?.(decodeTowerInfo(r)); return true
    case 155: cb.onTowerFloor?.(decodeTowerFloor(r)); return true
    case 156: cb.onTowerRanking?.(decodeTowerRanking(r)); return true
    case 157: cb.onTowerReward?.(decodeTowerReward(r)); return true
    case 158: cb.onTowerEplp?.(decodeTowerEplp(r)); return true
    case 222: cb.onAltarResult?.(decodeAltarResult(r)); return true
    case 223: cb.onAltarItems?.(decodeAltarItems(r)); return true
    case 224: cb.onAltarSpawn?.(decodeAltarSpawn(r)); return true
    case 225: cb.onAltarStartMap?.(decodeAltarStartMap(r)); return true
    case 226: cb.onAltarDungeonInfo?.(decodeAltarDungeonInfo(r)); return true
    case 227: cb.onAltarCrazy?.(decodeAltarCrazy(r)); return true
    case 229: cb.onAltarCountdown?.(decodeAltarCountdown(r)); return true

    // ---- 副本 / 结算 / 系统 ----
    case 34: cb.onPlayResult?.(decodePlayResult(r)); return true
    case 40: cb.onDropItem?.(decodeDropNotice(r)); return true
    case 183: cb.onStoryPause?.(decodeStoryPause(r)); return true
    case 176: decodeComicCut(r); cb.onComicCut?.(); return true
    case 187: cb.onGameOptions?.(decodeGameOptions(r)); return true
    case 252: cb.onGmAuth?.(decodeGmAuth(r)); return true
    case 138: cb.onGmQueryAccount?.(decodeGmQueryAccount(r)); return true
    case 191: cb.onFreeCoinEligibility?.(decodeFreeCoinEligibility(r)); return true
  }
  return false
}

/** 与 notify.ts 的 decodeDisjointStoreInfo 同构（延迟解耦以保持 import 清单简单）。 */
function decodeDisjointStoreInfoCompat(r: ByteReader): { actor: number; title: string; fee: number; x: number; y: number } {
  return { actor: r.u16(), title: r.lenStrGbk(), fee: r.u32(), x: r.u16(), y: r.u16() }
}

// ---------------------------------------------------------------------------
// cls=1 回包（112 缺口）
// ---------------------------------------------------------------------------

/** 解析 {1} / {0, err} 通用结果。返回 [ok, error, consumed]。 */
function readSimple(r: ByteReader): { ok: boolean; error: number } {
  const ok = r.u8() === 1
  return { ok, error: ok ? 0 : r.u8() }
}

export function dispatchProtocolReply(cb: ProtocolCallbacks, id: number, r: ByteReader): boolean {
  switch (id) {
    // ---- 组队 / 交易 / 师徒 invitations（10/11 共用） ----
    case 10: {
      const ok = r.u8() === 1
      const error = ok ? 0 : r.u8()
      const type = ok ? -1 : r.u8()
      cb.onPartyInviteResult?.(ok, error, type)
      return true
    }
    case 11: {
      const ok = r.u8() === 1
      if (ok) {
        const actor = r.u16()
        const type = r.u8()
        if (r.remaining() >= 1) r.u8()
        cb.onPartyRespondResult?.(true, 0, type, actor)
      } else {
        const error = r.u8()
        const type = r.u8()
        cb.onPartyRespondResult?.(false, error, type, 0)
      }
      return true
    }
    case 12: { const s = readSimple(r); cb.onPartySetResult?.(s.ok, s.error); return true }
    case 13: { const s = readSimple(r); cb.onPartyLeaveResult?.(s.ok, s.error); return true }
    case 14: { const s = readSimple(r); cb.onPartyKickResult?.(s.ok, s.error); return true }
    case 131: { const s = readSimple(r); cb.onPartyHostResult?.(s.ok, s.error); return true }
    case 227: return true // 无回包（遥测）

    case 26: { const s = readSimple(r); cb.onTradeStateResult?.(s.ok, s.error); return true }

    // ---- 决斗 53..62 + 101：成功多数不回包，失败 {0, err}；54 成功回 {1, 8×u8 ready} ----
    case 53: case 55: case 56: case 57: case 58: case 60: case 61: case 62: case 101: {
      const ok = r.u8() === 1
      const error = ok ? 0 : r.u8()
      cb.onPvpReply?.(id, ok, error)
      return true
    }
    case 54: {
      const ok = r.u8() === 1
      if (!ok) {
        cb.onPvpReply?.(id, false, r.u8())
      } else {
        const ready: boolean[] = []
        for (let i = 0; i < 8 && r.remaining() >= 1; i++) ready.push(r.u8() === 1)
        cb.onPvpReply?.(id, true, 0, { ready })
      }
      return true
    }
    case 59: return true // 不回包

    // ---- 好友 / 黑名单 / 表情 ----
    case 63: {
      const ok = r.u8() === 1
      if (!ok) { cb.onFriendAddResult?.(false, r.u8()); return true }
      const name = r.lenStrGbk()
      const level = r.u8()
      const job = r.u8()
      const growByte = r.u8()
      const characterId = r.u32()
      const channel = r.u8()
      if (r.remaining() >= 1) r.u8()
      cb.onFriendAddResult?.(true, 0, { name, level, job, growByte, characterId, channel })
      return true
    }
    case 64: {
      const ok = r.u8() === 1
      if (!ok) { cb.onFriendRemoveResult?.(false, r.u8(), ''); return true }
      cb.onFriendRemoveResult?.(true, 0, r.lenStrGbk())
      return true
    }
    case 128: case 129: {
      const ok = r.u8() === 1
      if (!ok) { cb.onBlacklistResult?.(id, false, r.u8(), ''); return true }
      cb.onBlacklistResult?.(id, true, 0, r.lenStrGbk())
      return true
    }
    case 130: {
      const list = decodeBlacklist(r)
      if (list.ok) cb.onBlacklistList?.(list.entries)
      else cb.onBlacklistResult?.(130, false, 0, '')
      return true
    }
    case 273: {
      const ok = r.u8() === 1
      if (!ok) { cb.onEmotionResult?.(false, r.u8(), 0); return true }
      cb.onEmotionResult?.(true, 0, r.u16())
      return true
    }

    // ---- 师徒 79/80/81/82 ----
    case 79: {
      const ok = r.u8() === 1
      const name = r.lenStrGbk()
      const error = ok ? 0 : r.u8()
      cb.onMentorRequestResult?.(ok, error, name)
      return true
    }
    case 80: {
      const ok = r.u8() === 1
      if (!ok) { cb.onMentorReplyResult?.(false, 0, 0, 0, r.lenStrGbk()); return true }
      const relation = r.u8()
      const level = r.u8()
      const name = r.lenStrGbk()
      cb.onMentorReplyResult?.(true, 0, relation, level, name)
      return true
    }
    case 81: {
      const ok = r.u8() === 1
      const name = r.lenStrGbk()
      const error = ok ? 0 : r.u8()
      cb.onMentorSecedeResult?.(ok, error, name)
      return true
    }
    case 82: {
      const ok = r.peek(0) === 1
      if (!ok) { cb.onMentorList?.({ master: null, students: [] }); return true }
      cb.onMentorList?.(decodeMentorList(r))
      return true
    }

    // ---- 公会 ----
    case 70: case 149: case 150: case 151: {
      const page = decodeGuildMembers(r, id)
      cb.onGuildMembers?.(page)
      return true
    }
    case 71: case 76: case 161: case 162: case 164: case 165: case 168: {
      if (id === 168) return true // 不回包
      const s = readSimple(r)
      cb.onGuildSimpleResult?.(id, s.ok, s.error)
      return true
    }
    case 136: {
      const ok = r.u8() === 1
      if (!ok) { cb.onGuildGradeResult?.({ ok: false, error: r.u8(), name: '', grade: 0 }); return true }
      const _zero = r.u8()
      const name = r.lenStrGbk()
      const grade = r.u8()
      void _zero
      cb.onGuildGradeResult?.({ ok: true, error: 0, name, grade })
      return true
    }
    case 163: {
      const ok = r.u8() === 1
      if (!ok) { cb.onGuildSecedeResult?.({ ok: false, error: r.u8(), action: 0, guildName: '', name: '' }); return true }
      const action = r.u8()
      const guildName = r.lenStrGbk()
      const name = r.lenStrGbk()
      cb.onGuildSecedeResult?.({ ok: true, error: 0, action, guildName, name })
      return true
    }
    case 166: case 167: {
      const s = readSimple(r)
      cb.onGuildCheckResult?.(id === 166 ? 'name' : 'address', s.ok, s.error)
      return true
    }
    case 77: return true // 重发同步，不回包

    // ---- 拍卖 ----
    case 192: {
      const a = decodeAuctionAverage(r)
      if (a.ok) cb.onAuctionAverage?.(a.price)
      else cb.onAuctionRows?.({ kind: 'search', ok: false, error: 151, total: 0, rows: [] })
      return true
    }
    case 193: { const s = readSimple(r); cb.onAuctionActionResult?.('regist', s.ok, s.error); return true }
    case 194: { const s = readSimple(r); cb.onAuctionActionResult?.('cancel', s.ok, s.error); return true }
    case 195: { const s = readSimple(r); cb.onAuctionActionResult?.('bid', s.ok, s.error); return true }
    case 196: {
      const kind: AuctionRowKind = 'search'
      cb.onAuctionRows?.(decodeAuctionList(r, kind))
      return true
    }
    case 197: {
      // 197 的**请求**回包号是 1:196；这里保留 197 以防未来版本直接用 197 回。
      cb.onAuctionRows?.(decodeAuctionList(r, 'search'))
      return true
    }
    case 198: cb.onAuctionRows?.(decodeAuctionList(r, 'mine')); return true
    case 199: cb.onAuctionRows?.(decodeAuctionList(r, 'bids')); return true

    // ---- 个人商店 ----
    case 85: cb.onPrivateStoreBought?.(decodePrivateStoreBuy(r)); return true
    case 86: cb.onStoreBrowse?.(decodePrivateStoreBrowse(r)); return true
    case 87: case 88: case 89: case 90: {
      const s = readSimple(r)
      cb.onPrivateStoreActionResult?.(id, s.ok, s.error)
      return true
    }

    // ---- 物品 / 强化 / 时装 ----
    case 18: {
      const ok = r.u8() === 1
      if (!ok) { cb.onDeleteItemsResult?.({ ok: false, error: r.u8(), space: r.u8(), entries: [] }); return true }
      const space = r.u8()
      const n = r.u8()
      const entries: Array<{ slot: number; count: number }> = []
      for (let i = 0; i < n && r.remaining() >= 6; i++) entries.push({ slot: r.u16(), count: r.u32() })
      cb.onDeleteItemsResult?.({ ok: true, error: 0, space, entries })
      return true
    }
    case 29: {
      const ok = r.u8() === 1
      if (!ok) {
        cb.onLotteryResult?.({
          ok: false, error: r.u8(), boxSlot: 0, resultSlot: 0, itemId: 0, count: 0,
          durability: 0, upgrade: 0, amplifyType: 0, amplifyValue: 0, deleteOnly: false,
        })
        return true
      }
      if (r.remaining() <= 2 && !(r.remaining() >= 15)) {
        // C# 兼容：非礼盒可丢弃删除，回 {1, u16 槽}
        cb.onLotteryResult?.({
          ok: true, error: 0, boxSlot: r.u16(), resultSlot: 0, itemId: 0, count: 0,
          durability: 0, upgrade: 0, amplifyType: 0, amplifyValue: 0, deleteOnly: true,
        })
        return true
      }
      const boxSlot = r.u16()
      const resultSlot = r.u16()
      const itemId = r.u32()
      const count = r.u32()
      const durability = r.u16()
      const upgrade = r.u8()
      const amplifyType = r.u8()
      const amplifyValue = r.u16()
      cb.onLotteryResult?.({
        ok: true, error: 0, boxSlot, resultSlot, itemId, count, durability, upgrade,
        amplifyType, amplifyValue, deleteOnly: false,
      })
      return true
    }
    case 32: {
      const ok = r.u8() === 1
      if (!ok) { cb.onEtcItemResult?.({ ok: false, error: r.u8(), slot: 0, effectType: 0, amount: 0, bonusSp: 0, bonusTp: 0 }); return true }
      const slot = r.u16()
      const effectType = r.u8()
      const amount = r.u32()
      const bonusSp = r.u16()
      const bonusTp = r.u16()
      cb.onEtcItemResult?.({ ok: true, error: 0, slot, effectType, amount, bonusSp, bonusTp })
      return true
    }
    case 51: {
      const ok = r.u8() === 1
      if (!ok) { cb.onEquipWearResult?.(false, r.u8(), 0); return true }
      cb.onEquipWearResult?.(true, 0, r.u8())
      return true
    }
    case 170: {
      const ok = r.u8() === 1
      if (!ok) { cb.onBoosterResult?.({ ok: false, error: r.u8(), slot: 0, remaining: 0, rewards: [] }); return true }
      const slot = r.u16()
      const remaining = r.u32()
      const n = r.u16()
      const rewards: Array<{ itemId: number; count: number }> = []
      for (let i = 0; i < n && r.remaining() >= 8; i++) rewards.push({ itemId: r.u32(), count: r.u32() })
      cb.onBoosterResult?.({ ok: true, error: 0, slot, remaining, rewards })
      return true
    }
    case 220: {
      const ok = r.u8() === 1
      if (!ok) { cb.onFreeCoinResult?.({ ok: false, granted: false }); return true }
      cb.onFreeCoinResult?.({ ok: true, granted: r.u8() === 1 })
      return true
    }
    case 221: {
      const ok = r.u8() === 1
      if (!ok) { cb.onMultiBoxResult?.({ ok: false, error: r.u8(), kind: 0, boxSlot: 0, keySlot: 0, entries: [] }); return true }
      const kind = r.u8()
      const boxSlot = r.u16()
      const keySlot = r.u16()
      const n = r.u16()
      const entries: Array<{ slot: number; itemId: number; count: number; durability: number; notice: boolean }> = []
      for (let i = 0; i < n && r.remaining() >= 13; i++) {
        entries.push({ slot: r.u16(), itemId: r.u32(), count: r.u32(), durability: r.u16(), notice: r.u8() === 2 })
      }
      cb.onMultiBoxResult?.({ ok: true, error: 0, kind, boxSlot, keySlot, entries })
      return true
    }
    case 286: case 287: case 288: {
      const ok = r.u8() === 1
      if (!ok) {
        const error = r.u8()
        if (id === 287 && r.remaining() >= 4) r.u32()
        cb.onItemLockResult?.({ cmd: id, ok: false, error, wire: 0, slot: 0, unlockSeconds: 0 })
        return true
      }
      const wire = r.u8()
      const slot = r.u16()
      const unlockSeconds = id === 287 && r.remaining() >= 4 ? r.u32() : 0
      cb.onItemLockResult?.({ cmd: id, ok: true, error: 0, wire, slot, unlockSeconds })
      return true
    }
    case 84: {
      const ok = r.u8() === 1
      if (!ok) { cb.onModItemAttrResult?.({ ok: false, error: r.u8(), waxSlot: 0, remaining: 0, operation: 0 }); return true }
      const waxSlot = r.u16()
      const remaining = r.u32()
      const operation = r.u16()
      cb.onModItemAttrResult?.({ ok: true, error: 0, waxSlot, remaining, operation })
      return true
    }
    case 218: {
      const ok = r.u8() === 1
      if (!ok) { cb.onAmplifyResult?.({ ok: false, error: r.u8(), mode: 0, matSlot: 0, matLeft: 0, equipSlot: 0, amplifyType: 0, amplifyValue: 0 }); return true }
      const mode = r.u8()
      const matSlot = r.u16()
      const matLeft = r.u32()
      const equipSlot = r.u16()
      const amplifyType = r.u8()
      const amplifyValue = r.u16()
      cb.onAmplifyResult?.({ ok: true, error: 0, mode, matSlot, matLeft, equipSlot, amplifyType, amplifyValue })
      return true
    }
    case 290: {
      const ok = r.u8() === 1
      cb.onBeadEnchantResult?.({ ok, error: ok ? 0 : r.u8() })
      return true
    }
    case 102: {
      const ok = r.u8() === 1
      if (!ok) {
        cb.onAvatarCompoundResult?.({
          ok: false, error: r.u8(), consumed: [], resultSlot: 0, itemId: 0, remainingSeconds: 0,
          durability: 0, option: 0, sockets: new Uint8Array(0),
        })
        return true
      }
      const n = r.u8()
      const consumed: Array<{ space: number; slot: number; count: number }> = []
      for (let i = 0; i < n && r.remaining() >= 7; i++) consumed.push({ space: r.u8(), slot: r.u16(), count: r.u32() })
      const resultSlot = r.u16()
      const itemId = r.u32()
      const remainingSeconds = r.u32()
      const durability = r.u16()
      r.u32() // 30
      const sockets = r.bytes(30)
      cb.onAvatarCompoundResult?.({
        ok: true, error: 0, consumed, resultSlot, itemId, remainingSeconds, durability,
        option: 0, sockets,
      })
      return true
    }
    case 214: {
      const ok = r.u8() === 1
      if (!ok) { cb.onAvatarEmblemResult?.({ ok: false, error: r.u8(), used: [] }); return true }
      const n = r.u8()
      const used: Array<{ slot: number; left: number }> = []
      for (let i = 0; i < n && r.remaining() >= 6; i++) used.push({ slot: r.u16(), left: r.u32() })
      cb.onAvatarEmblemResult?.({ ok: true, error: 0, used })
      return true
    }
    case 215: {
      const ok = r.u8() === 1
      if (!ok) { cb.onAvatarDisjointResult?.({ ok: false, error: r.u8(), slot: 0, yields: [] }); return true }
      const slot = r.u16()
      const n = r.u16()
      const yields: Array<{ slot: number; itemId: number; count: number }> = []
      for (let i = 0; i < n && r.remaining() >= 9; i++) yields.push({ slot: r.u8(), itemId: r.u32(), count: r.u32() })
      cb.onAvatarDisjointResult?.({ ok: true, error: 0, slot, yields })
      return true
    }
    case 219: {
      const ok = r.u8() === 1
      if (!ok) { cb.onAvatarSocketResult?.({ ok: false, error: r.u8(), avatarSlot: 0, toolSlot: 0 }); return true }
      const avatarSlot = r.u16()
      const toolSlot = r.u16()
      cb.onAvatarSocketResult?.({ ok: true, error: 0, avatarSlot, toolSlot })
      return true
    }

    // ---- 商业 ----
    case 67: {
      // 每件一条回包：{ok, [err], u8 0, u32 category, u32 goods, u32 ordinal, u32 total, u32 0xFFFFFFFF, [u16 n, n×(u32,u32)]}
      while (r.remaining() >= 2) {
        const before = r.pos
        const ok = r.u8() === 1
        const error = ok ? 0 : r.u8()
        const zero = r.u8()
        const category = r.u32()
        const goodsId = r.u32()
        const ordinal = r.u32()
        const total = r.u32()
        r.u32()
        const rewards: Array<{ itemId: number; count: number }> = []
        if (ok) {
          const n = r.u16()
          for (let i = 0; i < Math.min(n, 32) && r.remaining() >= 8; i++) rewards.push({ itemId: r.u32(), count: r.u32() })
        }
        cb.onCashShopBuyResult?.({ ok, error, category, goodsId, ordinal, total, rewards })
        void zero
        if (r.pos === before) break
        if (r.remaining() < 2) break
      }
      return true
    }
    case 68: {
      const ok = r.u8() === 1
      r.u32(); r.u32()
      cb.onCashButtonProbe?.(ok)
      return true
    }
    case 234: {
      const ok = r.u8() === 1
      if (!ok) { cb.onVendingMachineResult?.({ ok: false, error: r.u8(), slot: 0, materialLeft: 0, rewardItemId: 0, rewardCount: 0, changes: [] }); return true }
      const slot = r.u16()
      const materialLeft = r.u32()
      const rewardItemId = r.u32()
      const rewardCount = r.u32()
      r.u32(); r.u32()
      const n = r.u16()
      const changes: Uint8Array[] = []
      // t35 RV-03：服务端每项为 u8 空间 0 + inventory.writeRow（25 字节）→ 26 字节/项。
      for (let i = 0; i < n && r.remaining() >= 26; i++) {
        r.u8() // 空间 0
        changes.push(r.bytes(25))
      }
      cb.onVendingMachineResult?.({ ok: true, error: 0, slot, materialLeft, rewardItemId, rewardCount, changes })
      return true
    }
    case 305: {
      if (r.remaining() < 1) return true
      const ok = r.u8() === 1
      if (!ok) {
        cb.onSecretShopBuyResult?.({
          ok: false, error: r.u8(), gold: 0, slot: 0, itemId: 0, count: 0, amplifyType: 0,
          amplifyValue: 0, materialKey: 0, materialLeft: 0, remaining: 0,
        })
        return true
      }
      const gold = r.u32()
      const slot = r.u16()
      const itemId = r.u32()
      const count = r.u32()
      const amplifyType = r.u8()
      const amplifyValue = r.u16()
      const materialKey = r.u32()
      const materialLeft = r.u32()
      const remaining = r.u32()
      cb.onSecretShopBuyResult?.({
        ok: true, error: 0, gold, slot, itemId, count, amplifyType, amplifyValue,
        materialKey, materialLeft, remaining,
      })
      return true
    }

    // ---- 副职业 ----
    case 179: {
      const ok = r.u8() === 1
      cb.onExpertEnchantResult?.(ok, ok ? 0 : r.u8())
      return true
    }
    case 253: case 261: {
      const s = readSimple(r)
      cb.onExpertSimpleResult?.(id, s.ok, s.error)
      return true
    }
    case 254: {
      const ok = r.u8() === 1
      if (!ok) {
        cb.onExpertDisjointResult?.({ ok: false, error: r.u8(), slot: 0, wire: 0, yields: [], gold: 0, endurance: 0 })
        return true
      }
      const slot = r.u16()
      const wire = r.u8()
      const n = r.u8()
      const yields: Array<{ slot: number; itemId: number; count: number }> = []
      for (let i = 0; i < n && r.remaining() >= 10; i++) yields.push({ slot: r.u16(), itemId: r.u32(), count: r.u32() })
      const gold = r.u32()
      const endurance = r.u32()
      cb.onExpertDisjointResult?.({ ok: true, error: 0, slot, wire, yields, gold, endurance })
      return true
    }
    case 255: case 258: case 259: {
      const ok = r.u8() === 1
      if (!ok) { cb.onExpertManageResult?.(id, { ok: false, error: r.u8(), gold: 0, value: 0 }); return true }
      const gold = r.u32()
      const value = id === 258 ? r.u8() : r.u32()
      cb.onExpertManageResult?.(id, { ok: true, error: 0, gold, value })
      return true
    }
    case 257: {
      const ok = r.u8() === 1
      if (!ok) { cb.onExpertProduceResult?.({ ok: false, error: r.u8(), products: [], successes: 0, failures: 0, consumed: [] }); return true }
      const pn = r.u8()
      const products: Array<{ itemId: number; count: number }> = []
      for (let i = 0; i < pn && r.remaining() >= 8; i++) products.push({ itemId: r.u32(), count: r.u32() })
      const successes = r.u32()
      const failures = r.u32()
      const cn = r.u8()
      const consumed: Array<{ space: number; slot: number; count: number }> = []
      for (let i = 0; i < cn && r.remaining() >= 7; i++) consumed.push({ space: r.u8(), slot: r.u16(), count: r.u32() })
      if (r.remaining() >= 1) r.u8()
      cb.onExpertProduceResult?.({ ok: true, error: 0, products, successes, failures, consumed })
      return true
    }
    case 260: {
      const ok = r.u8() === 1
      if (!ok) { cb.onExpertStoreEnter?.({ ok: false, error: r.u8(), level: 0, fee: 0, endurance: 0 }); return true }
      const level = r.u8()
      const fee = r.u32()
      const endurance = r.u32()
      cb.onExpertStoreEnter?.({ ok: true, error: 0, level, fee, endurance })
      return true
    }
    case 270: {
      const ok = r.u8() === 1
      if (!ok) { cb.onExpertLearnResult?.({ ok: false, error: r.u8(), slot: 0 }); return true }
      cb.onExpertLearnResult?.({ ok: true, error: 0, slot: r.u16() })
      return true
    }

    // ---- NPC ----
    case 241: {
      const ok = r.u8() === 1
      if (!ok) { cb.onNpcGiftResult?.({ ok: false, error: r.u8(), npc: 0, slot: 0, itemId: 0, left: 0, levelChange: 0, favorChange: 0, limited: 0, favor: 0, rewardItemId: 0, rewardCount: 0 }); return true }
      r.u8() // 0
      const npc = r.u16()
      r.u8(); r.u8() // 0, 心情
      r.u8() // 空间
      const slot = r.u16()
      const itemId = r.u32()
      const left = r.u32()
      r.u8() // 心情礼物
      const levelChange = r.u8()
      const favorChange = r.u8()
      const limited = r.u8()
      const favor = r.u16()
      const rewardItemId = r.u32()
      const rewardCount = r.u32()
      cb.onNpcGiftResult?.({ ok: true, error: 0, npc, slot, itemId, left, levelChange, favorChange, limited, favor, rewardItemId, rewardCount })
      return true
    }

    // ---- 副本 / 塔 / 祭坛 / 系统 ----
    case 50: {
      const ok = r.u8() === 1
      if (!ok) { cb.onDropItemResult?.(false, r.u8(), 0, 0, 0); return true }
      const tab = r.u8()
      const slot = r.u16()
      const count = r.u32()
      cb.onDropItemResult?.(true, 0, tab, slot, count)
      return true
    }
    case 169: {
      const ok = r.u8() === 1
      cb.onTowerStageResult?.(ok, ok ? 0 : r.u8())
      return true
    }
    case 204: return true // 不回包
    case 274: return true // 不回包
    case 277: return true // 不回包

    case 3: {
      const ok = r.u8() === 1
      cb.onExitResult?.(ok)
      return true
    }
    case 296: return true // 不回包
    case 351: {
      const ok = r.u8() === 1
      cb.onSkillCommandResult?.(ok)
      return true
    }
    case 297: {
      const ok = r.u8() === 1
      cb.onLoadingAck?.(ok)
      return true
    }
    case 298: {
      const s = readSimple(r)
      cb.onMailMultiResult?.(s.ok, s.error)
      return true
    }
    case 299: {
      const ok = r.u8() === 1
      if (!ok) { cb.onMailRecipientResult?.({ ok: false, error: r.u8(), name: '', level: 0, job: 0, growType: 0 }); return true }
      const name = r.lenStrGbk()
      const level = r.u16()
      const job = r.u8()
      const growType = r.u8()
      if (r.remaining() >= 1) r.u8()
      cb.onMailRecipientResult?.({ ok: true, error: 0, name, level, job, growType })
      return true
    }

    // ---- 设置（不回包）与遥测 ----
    case 2: return true // SET_IP 不回包
    case 210: case 235: return true
    case 39: case 41: case 127: case 133: case 207: case 211: return true

    // ---- GM ----
    case 65: {
      const ok = r.u8() === 1
      const cmd = r.u8()
      cb.onGmCommandResult?.(ok, cmd)
      return true
    }
  }
  return false
}

/** 供 UI/集成判断 id 是否已由协议层消费（调试用）。 */
export function isProtocolReplyId(id: number): boolean {
  switch (id) {
    case 2: case 3: case 10: case 11: case 12: case 13: case 14: case 18: case 26: case 29: case 32: case 50: case 51:
    case 53: case 54: case 55: case 56: case 57: case 58: case 59: case 60: case 61: case 62: case 63: case 64: case 65:
    case 67: case 68: case 70: case 71: case 76: case 77: case 79: case 80: case 81: case 82: case 84: case 85: case 86:
    case 87: case 88: case 89: case 90: case 101: case 102: case 128: case 129: case 130: case 131: case 136: case 149:
    case 150: case 151: case 161: case 162: case 163: case 164: case 165: case 166: case 167: case 168: case 169: case 170:
    case 179: case 192: case 193: case 194: case 195: case 196: case 197: case 198: case 199: case 204: case 214: case 215:
    case 218: case 219: case 220: case 221: case 227: case 234: case 235: case 241: case 253: case 254: case 255: case 257:
    case 258: case 259: case 260: case 261: case 270: case 273: case 274: case 277: case 286: case 287: case 288: case 290:
    case 296: case 297: case 298: case 299: case 305: case 351:
    case 39: case 41: case 127: case 133: case 207: case 210: case 211:
    // 既有缺口：1:49 与 1:15/1:46/1:48 由 a12Client 既有分支处理
      return true
  }
  return false
}

export const C2S_IDS = C2S
export const S2C_IDS = S2C
