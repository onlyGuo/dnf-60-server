// 协议 UI 的动作分发：命中矩形 id → 调用 client.protocol 发送请求 / 更新本地选中状态。
// id 规范：`<group>:<action>[:<arg>]`，由 panels.ts 在渲染时登记。所有输入通过 env.prompt 获得（无输入时返回 null 取消）。

import type { ProtocolUiEnv } from './handle'

function askText(env: ProtocolUiEnv, label: string, initial = ''): string | null {
  const v = env.prompt(label, initial)
  if (v === null) {
    // t39 RV-UI-04：null = 未接入 prompt 或用户取消 → 一律不发送并提示；''（留空）才是显式默认语义。
    env.toast('已取消输入，未发送')
    return null
  }
  return v.trim()
}

function askInt(env: ProtocolUiEnv, label: string, initial = ''): number | null {
  const v = askText(env, label, initial)
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

function askInts(env: ProtocolUiEnv, label: string, initial = ''): number[] | null {
  const v = askText(env, label, initial)
  if (v === null || v === '') return null
  return v.split(/[,\s]+/).filter(x => x !== '').map(x => Number(x)).filter(n => Number.isFinite(n)).map(n => Math.trunc(n))
}

function numOr(s: string | null, fallback: number): number {
  if (s === null || s.trim() === '') return fallback
  const n = Number(s)
  return Number.isFinite(n) ? Math.trunc(n) : fallback
}

/**
 * 处理一个命中 id。返回 true 表示已消费（调用方无需继续处理点击）。
 */
export function dispatchHit(env: ProtocolUiEnv, id: string): boolean {
  const st = env.state
  const p = env.client.protocol
  const parts = id.split(':')
  const group = parts[0]
  const action = parts[1] || ''
  const arg = parts[2] || ''

  switch (group) {
    // ------------------------------- 通用 -------------------------------
    case 'ui':
      if (action === 'close') { env.openPanel('none'); return true }
      return false

    case 'tab':
      env.openPanel(action as any)
      return true

    // ------------------------------- 组队 -------------------------------
    case 'party': {
      if (action === 'seat') { st.partySeatSelected = Number(arg); return true }
      if (action === 'open') { env.openPanel('party'); return true }
      if (action === 'set') {
        const tv = askText(env, '队伍标题（0=自定义，1..6 预设）', '1')
        if (tv === null) return true
        const title = Math.max(0, Math.min(6, numOr(tv, 1)))
        const cap = askInt(env, '人数上限（1..4）', '4')
        if (cap === null) return true
        let name = ''
        if (title === 0) {
          const nm = askText(env, '自定义队名（≤31 字节）', '')
          if (nm === null) return true
          name = nm
        }
        p.sendSetPartyInfo(title, Math.max(1, Math.min(4, cap)), name)
        return true
      }
      if (action === 'invite') {
        const actor = askInt(env, '邀请目标 actor', '')
        if (actor === null) return true
        p.sendReqPeer(actor, 0, 0)
        return true
      }
      if (action === 'accept') {
        const inv = st.partyInvite
        if (inv) p.sendResPeer(inv.actor, 0, true)
        st.partyInvitePending = false
        return true
      }
      if (action === 'reject') {
        const inv = st.partyInvite
        if (inv) p.sendResPeer(inv.actor, 0, false)
        st.partyInvitePending = false
        return true
      }
      if (action === 'leave') { p.sendLeaveParty(); return true }
      if (action === 'kick') {
        if (st.partySeatSelected < 0) { env.toast('请先选中一个队友座位'); return true }
        p.sendKickParty(st.partySeatSelected)
        return true
      }
      if (action === 'host') {
        if (st.partySeatSelected < 0) { env.toast('请先选中一个队友座位'); return true }
        p.sendChangePartyHost(st.partySeatSelected)
        return true
      }
      return false
    }

    // ------------------------------- 交易 -------------------------------
    case 'trade': {
      if (action === 'open') { env.openPanel('trade'); return true }
      if (action === 'invite') {
        const actor = askInt(env, '交易目标 actor', '')
        if (actor === null) return true
        p.sendReqPeer(actor, 1, 0)
        return true
      }
      if (action === 'accept') {
        const inv = st.tradeInvite
        if (inv) {
          p.sendResPeer(inv.actor, 1, true, inv.arg)
          st.tradeOpen = true
          st.tradeInvite = null // t39 RV-UI-05：接受后清邀请，避免横幅残留/重复发 1:11
        }
        return true
      }
      if (action === 'reject') {
        const inv = st.tradeInvite
        if (inv) p.sendResPeer(inv.actor, 1, false, inv.arg)
        st.tradeInvite = null
        return true
      }
      if (action === 'ready') { p.sendSetTradeState(1); return true }
      if (action === 'confirm') { p.sendSetTradeState(3); return true }
      if (action === 'cancel') { p.sendSetTradeState(2); return true }
      if (action === 'reset') { p.sendSetTradeState(4); return true }
      if (action === 'bag') { const i = Number(arg); if (Number.isFinite(i)) st.tradeBagSelected = i; return true }
      if (action === 'put') {
        const items = env.bag()
        const b = items[st.tradeBagSelected]
        if (!b) { env.toast('请先选择一个背包物品'); return true }
        if (!env.sendMoveItem) { env.toast('交易栏放入需要 integrator 适配 sendMoveItem'); return true }
        env.sendMoveItem(0, b.slot, b.itemId, 1, 4, st.tradeTargetSlot, 0)
        return true
      }
      if (action === 'gold') {
        const amount = askInt(env, '放入交易栏的金币（从主背包金币槽 0 取）', '1000')
        if (amount === null || amount <= 0) return true
        if (!env.sendMoveItem) { env.toast('交易栏放入需要 integrator 适配 sendMoveItem'); return true }
        env.sendMoveItem(0, 0, 0, amount, 4, 0, 0)
        return true
      }
      if (action === 'take') {
        const i = Number(arg)
        const o = st.tradeOffers[i]
        if (!o) return true
        if (!env.sendMoveItem) { env.toast('交易栏取回需要 integrator 适配 sendMoveItem'); return true }
        env.sendMoveItem(4, o.tslot, o.itemId, o.count, 0, 0, 0)
        return true
      }
      return false
    }

    // --------------------------- 好友/黑名单/师徒 ---------------------------
    case 'friends': {
      if (action === 'open') { env.openPanel('friends'); return true }
      if (action === 'friend') { const i = Number(arg); if (Number.isFinite(i)) st.friendSelected = i; return true }
      if (action === 'black') { const i = Number(arg); if (Number.isFinite(i)) st.blacklistSelected = i; return true }
      if (action === 'add') {
        const name = askText(env, '好友角色名', '')
        if (name) p.sendAddFriend(name)
        return true
      }
      if (action === 'remove') {
        const f = st.friends[st.friendSelected]
        const name = f ? f.name : askText(env, '要删除的好友名字', '')
        if (name) p.sendRemoveFriend(name)
        return true
      }
      if (action === 'black_list') { p.sendRequestBlacklist(); return true }
      if (action === 'black_add') {
        const name = askText(env, '加入黑名单的角色名', '')
        if (name) p.sendAddBlacklist(name)
        return true
      }
      if (action === 'black_remove') {
        const b = st.blacklist[st.blacklistSelected]
        const name = b ? b.name : askText(env, '移出黑名单的角色名', '')
        if (name) p.sendRemoveBlacklist(name)
        return true
      }
      if (action === 'emotion') {
        const e = askInt(env, '表情编号（etc/emotionexpressiondata.etc）', '1')
        if (e !== null) p.sendChangeEmotion(e)
        return true
      }
      if (action === 'mentor_list') { p.sendRequestMentorList(); return true }
      if (action === 'mentor_invite') {
        const name = askText(env, '师徒申请目标名字', '')
        if (name) p.sendMentorRequest(name)
        return true
      }
      if (action === 'mentor_accept') { p.sendReplyMentor(1); st.mentorInvite = null; return true }
      if (action === 'mentor_reject') { p.sendReplyMentor(2); st.mentorInvite = null; return true }
      if (action === 'mentor_secede') {
        const name = askText(env, '解除师徒关系的对象名字', '')
        if (name) p.sendSeverMentor(name)
        return true
      }
      return false
    }

    // ------------------------------- 公会 -------------------------------
    case 'guild': {
      if (action === 'open') { env.openPanel('guild'); return true }
      if (action === 'members') {
        // t39 RV-UI-02：按当前视图记录并重建在线列表，面板按 guildView 选列表，不再用 guildMembersAll 遮蔽。
        st.guildView = 'online'
        p.sendGuildMembers()
        return true
      }
      if (action === 'all') {
        st.guildView = 'all'
        p.sendGuildAllMembers()
        return true
      }
      if (action === 'next') {
        // t39 RV-UI-02：按当前视图发 149（在线）/151（全部）；服务端对每次请求会重发该视图的多页。
        if (st.guildView === 'all') p.sendGuildAllMembersNext()
        else p.sendGuildMembersNext()
        return true
      }
      if (action === 'info') { p.sendGuildInfo(); return true }
      if (action === 'select') {
        const page = st.guildView === 'all' ? st.guildMembersAll : st.guildMembers
        const m = page?.members[Number(arg)]
        st.guildSelected = m ? m.name : ''
        return true
      }
      if (action === 'create') {
        const name = askText(env, '公会名称（1..22 字节）', '')
        if (name === null) return true
        const addr = askText(env, '公会地址（1..12 字符，字母数字下划线）', '')
        if (addr === null) return true
        st.guildGradeCheck = { name: 'idle', address: 'idle', error: 0 }
        st.guildCreatePending = true
        p.sendOpenGuildCreate()
        p.sendCheckGuildName(name)
        p.sendCheckGuildAddress(addr)
        st.log('正在查重公会名称与地址；两项通过后自动提交创建', 'info')
        return true
      }
      if (action === 'invite') {
        const name = askText(env, '要邀请的角色名', '')
        if (name) p.sendGuildInvite(name)
        return true
      }
      if (action === 'accept') { p.sendReplyGuildInvite(true); return true }
      if (action === 'reject') { p.sendReplyGuildInvite(false); st.guildInvite = null; return true }
      if (action === 'leave') { p.sendGuildSecede(''); return true }
      if (action === 'expel') {
        const name = st.guildSelected || askText(env, '要开除的成员名字', '')
        if (name) p.sendGuildSecede(name)
        return true
      }
      if (action === 'grade') {
        const name = st.guildSelected || askText(env, '要变更职位的成员名字', '')
        if (!name) return true
        const grade = askInt(env, '新职位（0 会员 / 2 副会长 / 3,4 干部）', '2')
        if (grade === null) return true
        p.sendSetGuildGrade(name, grade)
        return true
      }
      if (action === 'message') {
        const msg = askText(env, '公会公告（≤100 字节）', '')
        if (msg !== null) p.sendGuildMessage(msg)
        return true
      }
      if (action === 'delegate') {
        const name = st.guildSelected || askText(env, '新会长（须为副会长）', '')
        if (name) p.sendGuildDelegate(name)
        return true
      }
      if (action === 'levelup') { p.sendGuildLevelUp(); return true }
      if (action === 'open_create') { p.sendOpenGuildCreate(); st.guildGradeCheck = { name: 'idle', address: 'idle', error: 0 }; return true }
      return false
    }

    // ------------------------------- 拍卖 -------------------------------
    case 'auction': {
      if (action === 'open') { env.openPanel('auction'); return true }
      if (action === 'row') { const i = Number(arg); if (Number.isFinite(i)) st.auctionSelected = i; return true }
      if (action === 'bag') { const i = Number(arg); if (Number.isFinite(i)) st.auctionBagSelected = i; return true }
      if (action === 'search_item') {
        const ids = askInts(env, '要搜索的物品编号（逗号分隔，1..20 个）', '')
        if (!ids || ids.length === 0) return true
        st.auctionOffset = 0
        st.auctionLastQuery = { kind: 'item', items: ids.slice(0, 20), minUp: 0, maxUp: 31, category: 0 }
        p.sendAuctionSearchByItem(0, 0, 31, 0, ids.slice(0, 20))
        return true
      }
      if (action === 'search_cond') {
        const lv = askText(env, '条件搜索：最低等级,最高等级（留空 = 不限）', '1,60')
        if (lv === null) return true
        const nums = lv.split(/[,\s]+/).map(x => Number(x)).filter(n => Number.isFinite(n))
        const minL = nums[0] ?? 0
        const maxL = nums[1] ?? 255
        st.auctionOffset = 0
        // t39 RV-UI-03：保存完整条件，翻页按同一组参数重发。
        st.auctionLastQuery = { kind: 'cond', minL, maxL, rarity: 6, minUp: 0, maxUp: 31, category: 0 }
        p.sendAuctionSearchByCondition(0, 0, 6, 0, 31, minL, maxL)
        return true
      }
      if (action === 'next' || action === 'prev') {
        const q = st.auctionLastQuery
        if (!q) { env.toast('请先执行一次搜索'); return true }
        st.auctionOffset = Math.max(0, st.auctionOffset + (action === 'next' ? 60 : -60))
        if (q.kind === 'item') p.sendAuctionSearchByItem(st.auctionOffset, q.minUp, q.maxUp, q.category, q.items)
        else p.sendAuctionSearchByCondition(st.auctionOffset, q.category, q.rarity, q.minUp, q.maxUp, q.minL, q.maxL)
        return true
      }
      if (action === 'mine') { p.sendMyAuctions(); return true }
      if (action === 'bids') { p.sendMyBids(); return true }
      if (action === 'avg') {
        const row = st.auctionList?.rows[st.auctionSelected]
        const itemId = row ? row.item.itemId : askInt(env, '查询均价的物品编号', '')
        if (itemId === null) return true
        p.sendAuctionAverage(itemId, row ? row.item.upgrade : 0)
        return true
      }
      if (action === 'bid' || action === 'buyout') {
        const row = st.auctionList?.rows[st.auctionSelected]
        if (!row) { env.toast('请先选中一条拍卖'); return true }
        if (action === 'buyout') { p.sendAuctionBid(row.buyout, row.auctionId); return true }
        const amount = askInt(env, `出价金额（当前价 ${row.price}，一口价 ${row.buyout}）`, String(Math.min(row.buyout, Math.max(row.price + 1, Math.floor(row.price * 1.05) || row.price + 1))))
        if (amount === null) return true
        p.sendAuctionBid(amount, row.auctionId)
        return true
      }
      if (action === 'cancel') {
        const row = st.auctionList?.rows[st.auctionSelected]
        if (!row) { env.toast('请先选中一条拍卖'); return true }
        p.sendAuctionCancel(row.auctionId)
        return true
      }
      if (action === 'regist') {
        const items = env.bag()
        const b = items[st.auctionBagSelected]
        if (!b) { env.toast('请先选择一个背包物品'); return true }
        const prices = askText(env, '起拍价,一口价（均为正整数，一口价>0 且 ≥ 起拍价）', '1000,2000')
        if (prices === null) return true
        const [bidS, buyoutS] = prices.split(/[,\s]+/)
        const bid = numOr(bidS ?? '', 0)
        const buyout = numOr(buyoutS ?? '', 0)
        if (bid <= 0 || buyout <= 0) { env.toast('价格非法'); return true }
        p.sendAuctionRegist(0, b.slot, b.itemId, Math.max(1, Math.min(b.count || 1, 99)), bid, buyout)
        return true
      }
      return false
    }

    // ------------------------------- 决斗 -------------------------------
    case 'pvp': {
      if (action === 'open') { env.openPanel('pvp'); return true }
      if (action === 'room') { const i = Number(arg); if (Number.isFinite(i)) st.pvpRoomSelected = i; return true }
      if (action === 'quick') { p.sendQuickJoinPvp(); return true }
      if (action === 'create') {
        const sub = askText(env, '地图序号（留空 = 默认 1）', '1')
        if (sub === null) return true // t39 RV-UI-04：取消/未接入不发 1:53
        const map = numOr(sub, 1)
        p.sendMakePvpRoom(1, '', Math.max(0, map), '', false)
        return true
      }
      if (action === 'enter') {
        let room = st.pvpRooms[st.pvpRoomSelected]
        if (!room) {
          const rid = askInt(env, '房间号', '')
          if (rid === null) return true
          p.sendEnterPvpRoom(rid, '')
          return true
        }
        let pw = ''
        if (room.hasPassword) {
          const v = askText(env, '房间密码', '')
          if (v === null) return true // t39 RV-UI-04：有密码房取消时不发 1:54
          pw = v
        }
        p.sendEnterPvpRoom(room.id, pw)
        return true
      }
      if (action === 'ready') { p.sendSetPvpReady(true); return true }
      if (action === 'unready') { p.sendSetPvpReady(false); return true }
      if (action === 'seat') {
        const seat = askInt(env, '座位号（0..7）', '0')
        if (seat === null) return true
        const state = askInt(env, '状态（0..4 队伍 / 254 离开 / 255 关闭空座）', '0')
        if (state === null) return true
        p.sendSetPvpSeat(seat, state)
        return true
      }
      if (action === 'mode') {
        const mode = askInt(env, '线上模式（0 个人 / 1 团队 / 2 接力 / 3,4 特殊）', '0')
        if (mode === null) return true
        p.sendSetPvpMode(Math.max(0, Math.min(4, mode)))
        return true
      }
      if (action === 'map') {
        const map = askInt(env, '地图序号（0 随机）', '0')
        if (map === null) return true
        p.sendSetPvpMap(map)
        return true
      }
      if (action === 'die') {
        // 取消/未接入（null）不发送；留空（''）才是「无击杀者 0xFFFF」（t39 RV-UI-04）。
        const ks = askText(env, '击杀者 actor（留空 = 无 0xFFFF）', '')
        if (ks === null) return true
        const n = Number(ks)
        p.sendPvpDied(ks === '' || !Number.isFinite(n) || n < 0 ? 0xffff : Math.trunc(n))
        return true
      }
      if (action === 'timeout') { p.sendPvpTimeout(); return true }
      if (action === 'report') {
        const elapsed = Math.max(0, Math.round(env.now() - (st.pvpBattleStartedAt || env.now())))
        const scores = askText(env, '8 项得分（逗号分隔；留空 = 全 0，耗时自动填入）', '')
        if (scores === null) return true // t39 RV-UI-04：取消/未接入不发 1:61 且不置 pvpReported
        const vals = scores ? scores.split(/[,\s]+/).map(x => Number(x) || 0) : []
        const eight: number[] = []
        for (let i = 0; i < 8; i++) eight.push(vals[i] || 0)
        p.sendPvpReport(eight, elapsed)
        st.pvpReported = true
        return true
      }
      if (action === 'confirm') { p.sendConfirmPvpResult(); return true }
      return false
    }

    // ----------------------------- 个人商店 -----------------------------
    case 'store': {
      if (action === 'open') { env.openPanel('store'); return true }
      if (action === 'browse') {
        const actor = askInt(env, '要浏览的摊位店主 actor', '')
        if (actor === null) return true
        st.storeSellerActor = actor
        p.sendEnterPrivateStore(actor)
        return true
      }
      if (action === 'row') { const i = Number(arg); if (Number.isFinite(i)) st.storeSelected = i; return true }
      if (action === 'buy') {
        const l = st.storeBrowse?.listings[st.storeSelected]
        if (!l) { env.toast('请先选中一件摊位商品'); return true }
        const c = askInt(env, '购买数量', '1')
        if (c === null) return true
        p.sendBuyPrivateStore(l.slot, Math.max(1, c))
        return true
      }
      if (action === 'exit') { p.sendExitPrivateStore(); st.storeBrowse = null; return true }
      if (action === 'create') { p.sendCreatePrivateStore(); return true }
      if (action === 'remove') { p.sendRemovePrivateStore(); st.storeSetup = false; return true }
      if (action === 'bag') { const i = Number(arg); if (Number.isFinite(i)) st.storeBagSelected = i; return true }
      if (action === 'add') {
        const items = env.bag()
        const b = items[st.storeBagSelected]
        if (!b) { env.toast('请先选择一个背包物品'); return true }
        const price = askInt(env, '摊位单价（金币）', '1000')
        if (price === null || price <= 0) return true
        const count = askInt(env, '数量', String(Math.max(1, Math.min(b.count || 1, 99))))
        if (count === null) return true // t39 RV-UI-04：取消/未接入不加入草稿
        if (st.storeDraft.length >= 14) { env.toast('摊位最多 14 件'); return true }
        if (st.storeDraft.some(x => x.bagSlot === b.slot)) { env.toast('该背包槽位已在摊位草稿中'); return true }
        st.storeDraft.push({ slot: st.storeDraft.length, price, space: 0, bagSlot: b.slot, count: Math.max(1, Math.min(count, b.count || 1)) })
        return true
      }
      if (action === 'draft') { const i = Number(arg); if (Number.isFinite(i)) st.storeDraftSelected = i; return true }
      if (action === 'draft_remove') {
        const i = st.storeDraftSelected
        if (i >= 0 && i < st.storeDraft.length) {
          st.storeDraft.splice(i, 1)
          st.storeDraft.forEach((d, idx) => { d.slot = idx })
        }
        st.storeDraftSelected = -1
        return true
      }
      if (action === 'complete') {
        if (st.storeDraft.length === 0) { env.toast('请先添加至少一件商品'); return true }
        const title = askText(env, '摊位标题（1..40 字节）', '')
        if (title === null) return true
        st.storeTitle = title
        p.sendCompletePrivateStore(title, st.storeDraft.slice())
        return true
      }
      return false
    }

    // ----------------------------- 物品锁 -----------------------------
    case 'lock': {
      if (action === 'open') { env.openPanel('itemlock'); return true }
      if (action === 'bag') { const i = Number(arg); if (Number.isFinite(i)) st.lockBagSelected = i; return true }
      if (action === 'row') { const i = Number(arg); if (Number.isFinite(i)) st.lockSelected = i; return true }
      if (action === 'lock') {
        const b = env.bag()[st.lockBagSelected]
        if (!b) { env.toast('请先选择一个背包物品'); return true }
        p.sendLockItem(0, b.slot)
        return true
      }
      if (action === 'unlock' || action === 'cancel') {
        const l = st.itemLocks[st.lockSelected]
        if (!l) { env.toast('请先选中一个已锁定物品'); return true }
        if (action === 'unlock') p.sendUnlockItem(l.space, l.slot)
        else p.sendCancelUnlock(l.space, l.slot)
        return true
      }
      return false
    }

    // ----------------------------- 副职业 -----------------------------
    case 'expert': {
      if (action === 'open') { env.openPanel('expert'); return true }
      if (action === 'bag') { const i = Number(arg); if (Number.isFinite(i)) st.expertBagSelected = i; return true }
      if (action === 'repair') { p.sendRepairDisjointMachine(); return true }
      if (action === 'upgrade') { p.sendUpgradeDisjointMachine(); return true }
      if (action === 'giveup') { p.sendGiveupExpertJob(); return true }
      if (action === 'learn') {
        const b = env.bag()[st.expertBagSelected]
        if (!b) { env.toast('请先选择背包中的配方道具'); return true }
        const recipe = askInt(env, '配方编号', '')
        if (recipe === null) return true
        p.sendLearnExpertRecipe(recipe, b.slot)
        return true
      }
      if (action === 'compound') {
        const recipe = askInt(env, '制作配方编号', '')
        if (recipe === null) return true
        const count = askInt(env, '制作次数', '1')
        if (count === null) return true
        p.sendExpertCompound(recipe, Math.max(1, count))
        return true
      }
      if (action === 'enchant') { p.sendTryEnchant(2); env.toast('服务端未实现附魔（1:179），只会返回错误码 17'); return true }
      if (action === 'store_close') { p.sendCloseDisjointStore(); return true }
      if (action === 'store_create') {
        const title = askText(env, '分解店标题', '分解店')
        if (title === null) return true
        const fee = askInt(env, '手续费（金币）', '100')
        if (fee === null) return true // t39 RV-UI-04：取消/未接入不发 1:253
        p.sendCreateDisjointStore(title, fee, 0, 0)
        return true
      }
      if (action === 'enter_store') {
        const owner = askInt(env, '分解店店主 actor', '')
        if (owner === null) return true
        p.sendEnterDisjointStore(owner)
        return true
      }
      if (action === 'disjoint') {
        const owner = askInt(env, '分解店店主 actor（自己的店可填自己 actor）', String(env.selfActor()))
        if (owner === null) return true
        const b = env.bag()[st.expertBagSelected]
        const slot = b ? b.slot : askInt(env, '要分解的装备槽位', '')
        if (slot === null) return true
        p.sendRequestDisjoint(owner, slot, 0)
        return true
      }
      return false
    }
  }
  return false
}
