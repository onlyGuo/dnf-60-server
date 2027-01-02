// 面板渲染 + 动作派发测试：点击命中矩形 → dispatchHit → client.protocol.sendXxx（收集 id/body 断言）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeHarness, hasText } from './harness'
import { C2S } from '../src/protocol/ids'
import { PANEL_H, PANEL_W, PANEL_X, PANEL_Y } from '../src/protocol-ui/panels'

/** 队列式 prompt：按顺序回答；找不到答案时返回 null。 */
function prompts(answers: Array<string | null>): { prompt: (label: string, initial?: string) => string | null } {
  const q = answers.slice()
  return { prompt: () => (q.length ? (q.shift() as string | null) : null) }
}

test('group 面板：打开 → 渲染标题/页签/按钮 → 动作使用正确命令号', () => {
  const h = makeHarness(prompts(['1', '4', '200', '1', '2']))
  h.mod.init(h.ctx)
  h.mod.handleEvent({ type: 'open', panel: 'party' })
  const hits = h.renderHits()
  assert.ok(hasText(h.draw, '队伍'))
  assert.ok(hits.some(x => x.id === 'ui:close'))
  assert.ok(hits.some(x => x.id === 'party:set'))
  for (const [pid] of [['party'], ['trade'], ['guild'], ['auction'], ['pvp'], ['friends'], ['store'], ['itemlock'], ['expert']]) {
    assert.ok(hits.some(x => x.id === `tab:${pid}`), `tab ${pid}`)
  }
  // 设置/创建队伍：title=1 capacity=4
  h.click('party:set')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_PARTY_INFO)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [1, 4, 0, 0])
  // 邀请 actor=200 type 0
  h.click('party:invite')
  assert.equal(h.sent.at(-1)!.id, C2S.REQ_PEER)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [200, 0, 0, 0, 0, 0, 0])
  // 离开队伍（空包）
  h.click('party:leave')
  assert.equal(h.sent.at(-1)!.id, C2S.LEAVE_PARTY)
  assert.equal(h.sent.at(-1)!.body.length, 0)
  // 没有选中座位时踢人/移交只提示不发包
  const before = h.sent.length
  h.click('party:kick')
  assert.equal(h.sent.length, before)
  assert.ok(h.toasts.some(t => t.includes('选中')))
  h.click('party:host')
  assert.equal(h.sent.length, before)

  // 有队伍信息时渲染成员并可选座
  h.callbacks.onPartyInfo?.({ mode: 0, partyId: 9, title: 0, customName: '', capacity: 4, members: [{ seat: 0, actor: 100, present: true }, { seat: 1, actor: 200, present: true }, { seat: 2, actor: 0xffff, present: false }, { seat: 3, actor: 0xffff, present: false }], leader: 0 })
  h.renderHits()
  assert.ok(hasText(h.draw, '★队长'))
  h.click('party:seat:1')
  assert.equal(h.mod.state.partySeatSelected, 1)
  h.renderHits()
  h.click('party:kick') // 座位 1
  assert.equal(h.sent.at(-1)!.id, C2S.WALKOUT_PARTY)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [1])
  h.renderHits()
  h.click('party:host')
  assert.equal(h.sent.at(-1)!.id, C2S.CHANGE_HOST)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [1])
})

test('组队邀请应答：拒绝发 0x83，接受发非 0x83 的 8 字节 RES_PEER', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.mod.openPanel('party')
  h.callbacks.onPartyInvite?.({ actor: 200, arg: 0, fatigueUsed: 10, stamina: 90 })
  h.renderHits()
  h.click('party:reject')
  assert.equal(h.sent.at(-1)!.id, C2S.RES_PEER)
  assert.equal(h.sent.at(-1)!.body.length, 8)
  assert.equal(h.sent.at(-1)!.body[7], 0x83)
  assert.equal(h.mod.state.partyInvitePending, false)

  h.callbacks.onPartyInvite?.({ actor: 300, arg: 0, fatigueUsed: 10, stamina: 90 })
  h.renderHits()
  h.click('party:accept')
  assert.equal(h.sent.at(-1)!.id, C2S.RES_PEER)
  assert.equal(h.sent.at(-1)!.body[7], 0)
})

test('交易面板：发起交易邀请 type=1；准备/确认/取消/重置 26 状态；放入与取回走 1:19（可选适配）', () => {
  const h = makeHarness(prompts(['300', '1000', '5']))
  const moved: number[][] = []
  h.ctx.sendMoveItem = (...args: number[]) => { moved.push(args) }
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  h.mod.openPanel('trade')
  h.renderHits()
  h.click('trade:invite')
  assert.equal(h.sent.at(-1)!.id, C2S.REQ_PEER)
  assert.equal(h.sent.at(-1)!.body[2], 1) // type=1 交易邀请
  for (const [id, state] of [['trade:ready', 1], ['trade:confirm', 3], ['trade:cancel', 2], ['trade:reset', 4]] as Array<[string, number]>) {
    h.renderHits()
    h.click(id)
    assert.equal(h.sent.at(-1)!.id, C2S.SET_TRADE_STATE)
    assert.equal(h.sent.at(-1)!.body[0], state)
  }
  // 放入背包物品（先选 bag 行）
  h.renderHits()
  h.click('trade:bag:0')
  assert.equal(h.mod.state.tradeBagSelected, 0)
  h.renderHits()
  h.click('trade:put')
  assert.equal(moved.length, 1)
  assert.deepEqual(moved[0], [0, 5, 1001, 1, 4, 3, 0])
  // 放入金币
  h.renderHits()
  h.click('trade:gold')
  assert.equal(moved.length, 2)
  assert.deepEqual(moved[1], [0, 0, 0, 1000, 4, 0, 0])
  // 收到对方交易栏 0:15 后，点该行取回
  h.callbacks.onTradeOffer?.({ tslot: 4, itemId: 7, count: 2, upgrade: 0, durability: 0, avgPrice: 0 })
  h.renderHits()
  h.click('trade:take:0')
  assert.equal(moved.length, 3)
  assert.deepEqual(moved[2], [4, 4, 7, 2, 0, 0, 0])
})

test('交易邀请（onTradeInvite）→ 接受发 RES_PEER type 1、arg 与 flag；拒绝 flag=0x83', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  // t35 RV-01：0:7 type=1 由 dispatch 触发 onTradeInvite（不再经 onPartyInvite + 启发式）
  h.callbacks.onTradeInvite?.({ actor: 300, arg: 5, createdAt: 0x6b311234 })
  assert.ok(h.mod.state.tradeInvite)
  h.mod.openPanel('trade')
  h.renderHits()
  h.click('trade:accept')
  assert.equal(h.sent.at(-1)!.id, C2S.RES_PEER)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0x2c, 0x01, 1, 5, 0, 0, 0, 0])
  // t39 RV-UI-05：接受成功后清掉本地邀请，避免横幅残留/重复发送 1:11
  assert.equal(h.mod.state.tradeInvite, null)
  // 重新触发邀请并拒绝
  h.callbacks.onTradeInvite?.({ actor: 301, arg: 0, createdAt: 0x6b311235 })
  h.renderHits()
  h.click('trade:reject')
  assert.equal(h.sent.at(-1)!.body[7], 0x83)
})

test('好友/黑名单/师徒面板：添加/删除/拉黑/移出/表情/师徒动作命令号', () => {
  // 顺序：add→小明、black_add→小红、black_remove→小黑、emotion→3、mentor_invite→师父、mentor_secede→徒弟
  const h = makeHarness(prompts(['小明', '小红', '小黑', '3', '师父', '徒弟']))
  h.mod.init(h.ctx)
  h.mod.openPanel('friends')
  h.renderHits()
  assert.ok(hasText(h.draw, '好友'))
  // 添加好友
  h.click('friends:add')
  assert.equal(h.sent.at(-1)!.id, C2S.ADD_FRIEND)
  // 添加黑名单
  h.click('friends:black_add')
  assert.equal(h.sent.at(-1)!.id, C2S.REGISTER_TO_BLACKLIST)
  // 黑名单列表
  h.click('friends:black_list')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_BLACKLIST)
  // 移出黑名单（prompt 回答 小黑）
  h.click('friends:black_remove')
  assert.equal(h.sent.at(-1)!.id, C2S.DELETE_TO_BLACKLIST)
  // 删除好友（prompt 回答 小红 → 等等，需要对齐队列顺序）
  // 上面已用掉 小明/小红/小黑/小黑；队列剩下 '3','师父','徒弟'
  h.renderHits()
  h.click('friends:emotion')
  assert.equal(h.sent.at(-1)!.id, C2S.CHANGE_EMOTION)
  assert.equal(h.sent.at(-1)!.body[0], 3)
  h.renderHits()
  h.click('friends:mentor_invite')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_MEMBER_ENTER)
  h.renderHits()
  h.click('friends:mentor_secede')
  assert.equal(h.sent.at(-1)!.id, C2S.MEMBER_SECEDE)
  h.renderHits()
  h.click('friends:mentor_list')
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_MEMBER_LIST)

  // 选中好友后删除
  h.callbacks.onFriendList?.([{ channel: 11, blocksMe: false, online: true, name: '甲', level: 60, job: 0, growByte: 1, characterId: 9 }])
  h.renderHits()
  h.click('friends:friend:0')
  h.renderHits()
  h.click('friends:remove')
  assert.equal(h.sent.at(-1)!.id, C2S.REMOVE_FRIEND)

  // 师徒邀请横幅接受/拒绝
  h.callbacks.onMentorInvite?.({ level: 60, name: '师父' })
  h.renderHits()
  h.click('friends:mentor_accept')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_MEMBER_ENTER_REPLY)
  assert.equal(h.sent.at(-1)!.body[0], 1)
  h.callbacks.onMentorInvite?.({ level: 60, name: '师父2' })
  h.renderHits()
  h.click('friends:mentor_reject')
  assert.equal(h.sent.at(-1)!.body[0], 2)
})

test('公会面板：创建走 168→166→167→71；成员/邀请/公告/职位/转让/升级/退出命令号', () => {
  const h = makeHarness(prompts(['测试公会', 'testguild', '小明', '公告内容', '会员1', '2', '新会长', '被开除者']))
  h.mod.init(h.ctx)
  h.mod.openPanel('guild')
  h.renderHits()
  assert.ok(hasText(h.draw, '公会'))
  // 创建公会：prompt 名称+地址，随后依次发 168、166、167；查重都通过后自动 1:71
  h.click('guild:create')
  const ids = h.sent.map(s => s.id)
  assert.deepEqual(ids.slice(-3), [C2S.OPEN_GUILD_CREATE_WINDOW, C2S.CHECK_GUILD_NAME_DOUBLE, C2S.CHECK_GUILD_ADDRESS_DOUBLE])
  assert.equal(h.mod.state.guildCreatePending, true)
  // 先回名称 ok（还不创建）
  h.callbacks.onGuildCheckResult?.('name', true, 0)
  assert.equal(h.sent.at(-1)!.id, C2S.CHECK_GUILD_ADDRESS_DOUBLE) // 尚未发 71
  h.callbacks.onGuildCheckResult?.('address', true, 0)
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_CREATE_RIGHT)
  assert.equal(h.mod.state.guildCreatePending, false)

  // 其他动作
  h.renderHits()
  h.click('guild:members'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_MEMBERS)
  assert.equal(h.mod.state.guildView, 'online')
  // t39 RV-UI-02：在线视图下 next 必须是 149（不是 151）
  h.click('guild:next'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_MEMBERS_NEXT)
  h.click('guild:all'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_ALL_MEMBERS)
  assert.equal(h.mod.state.guildView, 'all')
  h.click('guild:next'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_ALL_MEMBERS_NEXT)
  h.click('guild:invite'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_INVITE)
  h.click('guild:message'); assert.equal(h.sent.at(-1)!.id, C2S.NOTIFY_MESSAGE_TO_GUILD)
  h.click('guild:leave'); assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_GUILD_SECEDE)
  assert.equal(h.sent.at(-1)!.body.length, 4) // 空名字 = 自己退出
  h.click('guild:delegate'); assert.equal(h.sent.at(-1)!.id, C2S.GUILD_MASTER_DELEGATE)
  h.click('guild:levelup'); assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_LEVEL_UP)
  h.click('guild:info'); assert.equal(h.sent.at(-1)!.id, C2S.GUILD_INFO)
  // 选中成员后开除 / 设职位
  h.callbacks.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '会', points: 1, totalMembers: 2, append: false, members: [{ name: '甲', memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 1 }, { name: '乙', memo: '', level: 50, job: 0, growByte: 0, channel: 11, grade: 0 }] })
  h.renderHits()
  h.click('guild:select:1')
  assert.equal(h.mod.state.guildSelected, '乙')
  h.renderHits()
  h.click('guild:expel')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_GUILD_SECEDE)
  assert.equal(new TextDecoder('gbk').decode(h.sent.at(-1)!.body.subarray(4)), '乙')
  h.click('guild:grade')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_SUB_GUILD_MASTER)
  // 公会邀请横幅接受/拒绝
  h.callbacks.onGuildInvite?.({ guildName: '会', inviterName: '甲' })
  h.renderHits()
  h.click('guild:accept')
  assert.equal(h.sent.at(-1)!.id, C2S.REPLY_GUILD_INVITE)
  assert.equal(h.sent.at(-1)!.body[0], 1)
  h.callbacks.onGuildInvite?.({ guildName: '会', inviterName: '甲' })
  h.renderHits()
  h.click('guild:reject')
  assert.equal(h.sent.at(-1)!.body[0], 0)
})

test('拍卖面板：搜索（物品/条件/翻页）、均价、上架（193）、出价/一口价/取消；我的上架/竞拍', () => {
  // 顺序：search_item→'1001,1002'、search_cond→'1,60'、bid→'150'、regist→'1000,2000'
  const h = makeHarness(prompts(['1001,1002', '1,60', '150', '1000,2000']))
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  h.mod.openPanel('auction')
  h.renderHits()
  assert.ok(hasText(h.draw, '拍卖行'))
  // 搜索按物品
  h.click('auction:search_item')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_SEARCH_BY_ITEM_KEY)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body).slice(0, 7), [0, 0, 0, 0, 0, 31, 2])
  // 下一页 offset=60 重发
  h.renderHits()
  h.click('auction:next')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_SEARCH_BY_ITEM_KEY)
  assert.equal(h.sent.at(-1)!.body[0], 60)
  // 条件搜索
  h.renderHits()
  h.click('auction:search_cond')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_SEARCH_BY_NO_ITEM_KEY)
  h.click('auction:mine'); assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_MY_REGISTED_ITEM_INFO)
  h.click('auction:bids'); assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_MY_BIDDING_INFO)
  // 均价：无选中行时 prompt 物品 id（队列只剩 '1000,2000'... 我改成用选中行）
  h.callbacks.onAuctionRows?.({ kind: 'search', ok: true, error: 0, total: 2, rows: [
    { auctionId: 42, price: 100, buyout: 200, sellerName: '甲', highestBid: 0, hoursLeft: 5, item: { seal: false, itemId: 1001, upgrade: 0, count: 1, durability: 1 } },
    { auctionId: 43, price: 300, buyout: 500, sellerName: '乙', highestBid: 0, hoursLeft: 2, item: { seal: false, itemId: 1002, upgrade: 1, count: 1, durability: 1 } },
  ] })
  h.renderHits()
  h.click('auction:row:0')
  assert.equal(h.mod.state.auctionSelected, 0)
  h.renderHits()
  h.click('auction:avg')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_ASK_AVERAGE_PRICE)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0xe9, 0x03, 0, 0, 0]) // 1001
  // 出价 prompt 给 150
  h.renderHits()
  h.click('auction:bid')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_BIDDING)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [150, 0, 0, 0, 42, 0, 0, 0, 0, 0, 0, 0])
  // 一口价
  h.renderHits()
  h.click('auction:buyout')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_BIDDING)
  assert.equal(h.sent.at(-1)!.body[0], 200)
  // 取消
  h.renderHits()
  h.click('auction:cancel')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_REGIST_CANCEL)
  assert.equal(h.sent.at(-1)!.body[0], 42)
  // 上架：选 bag 物品，prompt 起拍一口价
  h.renderHits()
  h.click('auction:bag:0')
  h.renderHits()
  h.click('auction:regist')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_REGIST_ITEM)
  const body = Array.from(h.sent.at(-1)!.body)
  assert.equal(body[0], 0) // space
  assert.equal(body[1], 5) // slot
  assert.equal(body[2] | (body[3] << 8), 1001) // itemId
  assert.equal(body[10] | (body[11] << 8), 1000) // bid
  assert.equal(body[14] | (body[15] << 8), 2000) // buyout
})

test('决斗面板：建房/加入/快速加入/准备/模式/地图/阵亡/上报成绩/结算确认', () => {
  // 队列顺序：pvp:create→'1'（地图），pvp:mode→'0'，pvp:map→'1'，pvp:die→''（空 = 无击杀者 0xFFFF），pvp:report→''（得分全 0）
  const h = makeHarness(prompts(['1', '0', '1', '', '']))
  h.mod.init(h.ctx)
  let nowMs = 100000
  h.ctx.now = () => nowMs
  h.mod.openPanel('pvp')
  h.renderHits()
  assert.ok(hasText(h.draw, '决斗场'))
  h.click('pvp:create')
  assert.equal(h.sent.at(-1)!.id, C2S.MAKE_PVP_ROOM)
  h.renderHits(); h.click('pvp:quick')
  assert.equal(h.sent.at(-1)!.id, C2S.QUICK_JOIN_ROOM)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0])
  h.renderHits(); h.click('pvp:ready')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_PVP_READY_STATE)
  assert.equal(h.sent.at(-1)!.body[0], 1)
  h.renderHits(); h.click('pvp:unready')
  assert.equal(h.sent.at(-1)!.body[0], 0)
  h.renderHits(); h.click('pvp:mode')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_PVP_TEAM_MODE)
  h.renderHits(); h.click('pvp:map')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_PVP_MAP_INDEX)
  h.renderHits(); h.click('pvp:die')
  assert.equal(h.sent.at(-1)!.id, C2S.DIE_PVP_CHARACTER)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0xff, 0xff])
  // 开战计时 + 收到 0:49 → 上报 1:61
  h.callbacks.onPvpStart?.({ map: 1, mode: 0 })
  nowMs = 123456
  h.callbacks.onPvpReportRequest?.()
  h.renderHits()
  assert.ok(hasText(h.draw, '上报成绩'))
  h.click('pvp:report')
  assert.equal(h.sent.at(-1)!.id, C2S.RES_PVP_RANK)
  assert.equal(h.sent.at(-1)!.body.length, 66)
  const dv = new DataView(h.sent.at(-1)!.body.buffer, h.sent.at(-1)!.body.byteOffset)
  assert.equal(dv.getUint32(58, true), 23456)
  assert.equal(h.mod.state.pvpReported, true)
  h.renderHits(); h.click('pvp:confirm')
  assert.equal(h.sent.at(-1)!.id, C2S.END_PVP_RESULT)
  h.renderHits(); h.click('pvp:timeout')
  assert.equal(h.sent.at(-1)!.id, C2S.PVP_TIME_OUT)
  // 房间列表 + 进入
  h.callbacks.onPvpRooms?.([
    { id: 5, title: 0, name: '房', state: 1, host: 0, map: 1, mode: 0, seats: [{ team: 0, actor: 100 }], hasPassword: false, extra: 0 },
    { id: 6, title: 1, name: '', state: 1, host: 0, map: 2, mode: 1, seats: [], hasPassword: true, extra: 0 },
  ])
  h.renderHits()
  assert.ok(hasText(h.draw, '#5'))
  h.click('pvp:room:1')
  assert.equal(h.mod.state.pvpRoomSelected, 1)
  h.renderHits()
  h.click('pvp:enter') // 有密码 → prompt 密码（队列空 → null = 取消 → 不发 1:54，t39 RV-UI-04）
  assert.notEqual(h.sent.at(-1)!.id, C2S.ENTER_PVP_ROOM)
  // 选中无密码房 #5 进入（发 1:54）
  h.click('pvp:room:0')
  h.renderHits()
  h.click('pvp:enter')
  assert.equal(h.sent.at(-1)!.id, C2S.ENTER_PVP_ROOM)
  assert.equal(h.sent.at(-1)!.body[0], 5)
})

test('个人商店面板：浏览/购买/离开/开始摆摊/添加商品/完成摆摊/收摊', () => {
  const h = makeHarness(prompts(['200', '2', '1000', '2', '我的摊位', '12']))
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  h.mod.openPanel('store')
  h.renderHits()
  assert.ok(hasText(h.draw, '个人商店'))
  h.click('store:browse')
  assert.equal(h.sent.at(-1)!.id, C2S.ENTER_PRIVATE_STORE)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [200, 0])
  // 模拟浏览回包
  h.callbacks.onStoreBrowse?.({ ok: true, error: 0, sellerActor: 200, listings: [{ slot: 1, price: 100, itemId: 1001, count: 5, upgrade: 0, durability: 10, enchant: 0, amplifyType: 0, amplifyValue: 0 }] })
  h.renderHits()
  h.click('store:row:0')
  h.renderHits()
  h.click('store:buy') // 数量 2（队列第二个）
  assert.equal(h.sent.at(-1)!.id, C2S.BUY_PRIVATE_STORE_ITEM)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [1, 0, 2, 0, 0, 0])
  h.renderHits(); h.click('store:exit')
  assert.equal(h.sent.at(-1)!.id, C2S.EXIT_PRIVATE_STORE)
  h.renderHits(); h.click('store:create')
  assert.equal(h.sent.at(-1)!.id, C2S.CREATE_PRIVATE_STORE)
  h.callbacks.onPrivateStoreActionResult?.(88, true, 0)
  // 添加商品：选 bag，prompt 单价 1000、数量 2
  h.renderHits()
  h.click('store:bag:0')
  h.renderHits()
  h.click('store:add')
  assert.equal(h.mod.state.storeDraft.length, 1)
  assert.equal(h.mod.state.storeDraft[0].price, 1000)
  assert.equal(h.mod.state.storeDraft[0].count, 2)
  h.renderHits()
  h.click('store:complete') // prompt 标题：队列里剩 '我的摊位'
  assert.equal(h.sent.at(-1)!.id, C2S.COMPLETE_PRIVATE_STORE)
  assert.ok(h.mod.state.storeDraft.length === 1)
  // t39 RV-UI-09：服务端确认 90 成功后清空草稿/标题/选中，再点完成不会复用旧草稿
  h.callbacks.onPrivateStoreActionResult?.(90, true, 0)
  assert.equal(h.mod.state.storeDraft.length, 0)
  assert.equal(h.mod.state.storeTitle, '')
  assert.equal(h.mod.state.storeBagSelected, -1)
  assert.equal(h.mod.state.storeDraftSelected, -1)
  const sentAfterComplete = h.sent.length
  h.renderHits()
  h.click('store:complete')
  assert.equal(h.sent.length, sentAfterComplete) // 草稿空 → 只提示，不再发 1:90
  assert.ok(h.toasts.some(t => t.includes('至少一件商品')))
  h.renderHits(); h.click('store:remove')
  assert.equal(h.sent.at(-1)!.id, C2S.REMOVE_PRIVATE_STORE)
})

test('物品锁与副职业面板：锁/解锁/取消、修理/升级/放弃/分解/学配方/制作/附魔边界', () => {
  const h = makeHarness(prompts(['1', '5', '1', '1', '999']))
  h.bagItems.push({ slot: 5, itemId: 1001, count: 1 })
  h.mod.init(h.ctx)
  h.mod.openPanel('itemlock')
  h.renderHits()
  assert.ok(hasText(h.draw, '物品锁'))
  h.click('lock:bag:0')
  h.renderHits()
  h.click('lock:lock')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_ITEM_LOCK)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0, 5, 0])
  h.callbacks.onItemLockList?.([{ space: 0, slot: 5, locked: true, unlockSeconds: 0 }])
  h.renderHits()
  h.click('lock:row:0')
  h.renderHits()
  h.click('lock:unlock')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_ITEM_UNLOCK)
  h.renderHits()
  h.click('lock:cancel')
  assert.equal(h.sent.at(-1)!.id, C2S.REQUEST_ITEM_UNLOCK_CANCEL)

  h.mod.openPanel('expert')
  h.renderHits()
  assert.ok(hasText(h.draw, '副职业'))
  h.click('expert:repair'); assert.equal(h.sent.at(-1)!.id, C2S.REPAIR_DISJOINT_MACHINE)
  h.click('expert:upgrade'); assert.equal(h.sent.at(-1)!.id, C2S.UPGRADE_DISJOINT_MACHINE)
  h.click('expert:giveup'); assert.equal(h.sent.at(-1)!.id, C2S.GIVEUP_EXPERT_JOB)
  h.click('expert:enchant')
  assert.equal(h.sent.at(-1)!.id, C2S.TRY_ENCHANT)
  assert.equal(h.sent.at(-1)!.body[0], 2)
  assert.ok(h.toasts.some(t => t.includes('1:179')))
  h.click('expert:compound') // prompt 配方 1
  assert.equal(h.sent.at(-1)!.id, C2S.COMPOUND_ITEM_BY_EXPERT_JOB)
  h.click('expert:store_close'); assert.equal(h.sent.at(-1)!.id, C2S.CLOSE_DISJOINT_STORE)
  // 学习配方：选 bag + prompt 999? 队列：'1'（compound 已用？）— 只断言发生 270 即可
  h.renderHits()
  h.click('expert:bag:0')
  h.renderHits()
  h.click('expert:learn')
  assert.equal(h.sent.at(-1)!.id, C2S.LEARN_EXPERT_RECIPE)
})

test('页签切换：点击 tab:xxx 切换面板；ui_close 关闭；9 面板都能渲染不抛异常', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.mod.handleEvent({ type: 'open', panel: 'party' })
  h.renderHits()
  h.click('tab:guild')
  assert.equal(h.mod.currentPanel(), 'guild')
  for (const p of ['party', 'trade', 'guild', 'auction', 'pvp', 'friends', 'store', 'itemlock', 'expert'] as const) {
    h.mod.openPanel(p)
    assert.doesNotThrow(() => h.renderHits())
    assert.ok(h.draw.texts.length > 3, `panel ${p} 应有文本输出`)
  }
  h.mod.openPanel('party')
  h.renderHits()
  h.click('ui:close')
  assert.equal(h.mod.currentPanel(), 'none')
  assert.equal(h.mod.handleEvent({ type: 'click', x: PANEL_X, y: PANEL_Y }), false)
  // 画布非 town 屏幕时不渲染
  const h2 = makeHarness({ screen: 'login' })
  h2.mod.init(h2.ctx)
  h2.mod.openPanel('party')
  assert.equal(h2.renderHits().length, 0)
  void PANEL_W; void PANEL_H
})

test('无 prompt 时带输入的动作只提示不发包（降级安全）', () => {
  const h = makeHarness({ prompt: null }) // 显式「未接入 prompt」
  h.mod.init(h.ctx)
  h.mod.openPanel('party')
  h.renderHits()
  const before = h.sent.length
  h.click('party:invite')
  assert.equal(h.sent.length, before)
  assert.ok(h.toasts.some(t => t.includes('未接入 prompt') || t.includes('需要输入')))
  h.mod.openPanel('auction')
  h.renderHits()
  h.click('auction:search_item')
  assert.equal(h.sent.length, before)
})

// ---- t39 RV-UI-02：guild:next 按当前视图发 149/151；面板按当前视图选列表 ----
test('公会视图切换：all→members→next 发 149；members→all→next 发 151；面板显示当前视图列表', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.mod.openPanel('guild')
  h.callbacks.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '会', points: 1, totalMembers: 2, append: false, members: [
    { name: '在线甲', memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 1 },
  ] })
  h.callbacks.onGuildMembers?.({ cmd: 150, guildId: 7, guildName: '会', points: 1, totalMembers: 3, append: false, members: [
    { name: '在线甲', memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 1 },
    { name: '离线乙', memo: '', level: 50, job: 0, growByte: 0, channel: 255, grade: 0 },
  ] })
  assert.equal(h.mod.state.guildView, 'all')
  // all → members（在线）→ next 必须是 149
  h.renderHits(); h.click('guild:members')
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_MEMBERS)
  assert.equal(h.mod.state.guildView, 'online')
  h.renderHits(); h.click('guild:next')
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_MEMBERS_NEXT)
  // 面板显示的是在线列表（不再被 guildMembersAll 遮蔽）
  h.renderHits()
  assert.ok(hasText(h.draw, '在线甲'))
  assert.ok(!hasText(h.draw, '离线乙'))
  // members → all（全部）→ next 必须是 151
  h.click('guild:all')
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_ALL_MEMBERS)
  assert.equal(h.mod.state.guildView, 'all')
  h.renderHits(); h.click('guild:next')
  assert.equal(h.sent.at(-1)!.id, C2S.CALL_GUILD_ALL_MEMBERS_NEXT)
  h.renderHits()
  assert.ok(hasText(h.draw, '离线乙'))
  // 选中成员按当前（全部）视图的列表索引取；切回在线视图取在线列表索引
  h.click('guild:select:1')
  assert.equal(h.mod.state.guildSelected, '离线乙')
  h.click('guild:members')
  h.renderHits(); h.click('guild:select:0')
  assert.equal(h.mod.state.guildSelected, '在线甲')
})

// ---- t39 RV-UI-03：条件搜索翻页保留 minL/maxL 等完整条件 ----
test('拍卖条件搜索翻页：1,60 → next 仍带 1,60（offset 60），prev 回 offset 0 且条件不变', () => {
  const h = makeHarness(prompts(['1,60']))
  h.mod.init(h.ctx)
  h.mod.openPanel('auction')
  h.renderHits()
  h.click('auction:search_cond')
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_SEARCH_BY_NO_ITEM_KEY)
  // u32 offset + u16 category + u8 rarity + u8 minUp + u8 maxUp + u8 minL + u8 maxL
  const first = Array.from(h.sent.at(-1)!.body)
  assert.equal(first.length, 11)
  assert.deepEqual(first.slice(0, 4), [0, 0, 0, 0])
  assert.deepEqual(first.slice(4), [0, 0, 6, 0, 31, 1, 60])
  h.renderHits(); h.click('auction:next')
  const next = Array.from(h.sent.at(-1)!.body)
  assert.equal(h.sent.at(-1)!.id, C2S.AUCTION_SEARCH_BY_NO_ITEM_KEY)
  assert.deepEqual(next.slice(0, 4), [60, 0, 0, 0])
  assert.deepEqual(next.slice(4), [0, 0, 6, 0, 31, 1, 60]) // 条件不丢
  h.renderHits(); h.click('auction:prev')
  const prev = Array.from(h.sent.at(-1)!.body)
  assert.deepEqual(prev.slice(0, 4), [0, 0, 0, 0])
  assert.deepEqual(prev.slice(4), [0, 0, 6, 0, 31, 1, 60])
  // 再次 next offset=60（上一页减 60 → 0，再加 60）
  h.renderHits(); h.click('auction:next')
  assert.equal(h.sent.at(-1)!.body[0], 60)
  // 保存的参数也保留在 state（供渲染/调试）
  assert.deepEqual(h.mod.state.auctionLastQuery, { kind: 'cond', minL: 1, maxL: 60, rarity: 6, minUp: 0, maxUp: 31, category: 0 })
})

// ---- t39 RV-UI-04：未接入 prompt（null）与用户取消都不得发送请求/入草稿 ----
test('无 prompt 时 9 个面板的带头输入动作都不发包、不入草稿（含 5 处曾误发的路径）', () => {
  const h = makeHarness({ prompt: null })
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  // 预置可被选中的状态，直击「带输入但取消」的分支
  h.callbacks.onPvpRooms?.([{ id: 6, title: 1, name: '', state: 1, host: 0, map: 2, mode: 1, seats: [], hasPassword: true, extra: 0 }])
  const before = h.sent.length

  h.mod.openPanel('party'); h.renderHits(); h.click('party:invite'); h.click('party:set')
  h.mod.openPanel('trade'); h.renderHits(); h.click('trade:invite')
  h.mod.openPanel('friends'); h.renderHits(); h.click('friends:add'); h.click('friends:black_add'); h.click('friends:emotion')
  h.mod.openPanel('guild'); h.renderHits(); h.click('guild:invite'); h.click('guild:create')
  h.mod.openPanel('auction'); h.renderHits(); h.click('auction:search_item'); h.click('auction:search_cond')
  h.mod.openPanel('pvp'); h.renderHits(); h.click('pvp:create'); h.click('pvp:room:0'); h.click('pvp:enter'); h.click('pvp:die'); h.click('pvp:report')
  h.mod.openPanel('store'); h.renderHits(); h.click('store:browse'); h.click('store:bag:0'); h.click('store:add')
  h.mod.openPanel('expert'); h.renderHits(); h.click('expert:store_create'); h.click('expert:enter_store'); h.click('expert:learn'); h.click('expert:compound')
  assert.equal(h.sent.length, before) // 全部未发包
  assert.equal(h.mod.state.storeDraft.length, 0)
  assert.equal(h.mod.state.pvpReported, false)
  assert.ok(h.toasts.some(t => t.includes('未接入 prompt')))
})

test('用户取消（prompt 返回 null）时 5 个关键动作不发送：pvp:create/pvp:enter/pvp:report/expert:store_create/store:add', () => {
  const h = makeHarness() // 默认 prompt 返回 null = 用户取消
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  h.callbacks.onPvpRooms?.([{ id: 6, title: 1, name: '', state: 1, host: 0, map: 2, mode: 1, seats: [], hasPassword: true, extra: 0 }])
  const before = h.sent.length
  h.mod.openPanel('pvp'); h.renderHits()
  h.click('pvp:create')
  assert.equal(h.sent.length, before)
  h.click('pvp:room:0'); h.renderHits(); h.click('pvp:enter')
  assert.equal(h.sent.length, before)
  h.callbacks.onPvpStart?.({ map: 1, mode: 0 })
  h.callbacks.onPvpReportRequest?.()
  h.renderHits(); h.click('pvp:report')
  assert.equal(h.sent.length, before)
  assert.equal(h.mod.state.pvpReported, false)
  h.mod.openPanel('expert'); h.renderHits(); h.click('expert:store_create')
  assert.equal(h.sent.length, before)
  h.mod.openPanel('store'); h.renderHits(); h.click('store:bag:0'); h.click('store:add')
  assert.equal(h.sent.length, before)
  assert.equal(h.mod.state.storeDraft.length, 0)
  assert.ok(h.toasts.some(t => t.includes('已取消输入')))
})

test('留空（显式空串）仍是显式默认语义：pvp:die 发 0xFFFF、pvp:create 留空用默认地图 1、pvp:report 留空全 0', () => {
  const h = makeHarness(prompts(['', '', '', '']))
  h.mod.init(h.ctx)
  h.mod.openPanel('pvp'); h.renderHits()
  h.click('pvp:create')
  assert.equal(h.sent.at(-1)!.id, C2S.MAKE_PVP_ROOM)
  h.renderHits(); h.click('pvp:die')
  assert.equal(h.sent.at(-1)!.id, C2S.DIE_PVP_CHARACTER)
  assert.deepEqual(Array.from(h.sent.at(-1)!.body), [0xff, 0xff])
  h.callbacks.onPvpStart?.({ map: 1, mode: 0 })
  h.callbacks.onPvpReportRequest?.()
  h.renderHits(); h.click('pvp:report')
  assert.equal(h.sent.at(-1)!.id, C2S.RES_PVP_RANK)
  assert.equal(h.sent.at(-1)!.body.length, 66)
  assert.equal(h.mod.state.pvpReported, true)
})

test('补齐此前测试遗漏点击的按钮：pvp:seat(55)、auction:prev、store:draft_remove、guild:open_create', () => {
  // 队列顺序：pvp:seat→'2','0'；store:add→'100','1'
  const h = makeHarness(prompts(['2', '0', '100', '1']))
  h.bagItems.push({ slot: 5, itemId: 1001, count: 3 })
  h.mod.init(h.ctx)
  h.mod.openPanel('pvp'); h.renderHits(); h.click('pvp:seat')
  assert.equal(h.sent.at(-1)!.id, C2S.SET_PVP_SEAT_STATE)
  h.mod.openPanel('guild'); h.renderHits(); h.click('guild:open_create')
  assert.equal(h.sent.at(-1)!.id, C2S.OPEN_GUILD_CREATE_WINDOW)
  h.mod.openPanel('store'); h.renderHits()
  h.callbacks.onPrivateStoreActionResult?.(88, true, 0)
  h.click('store:bag:0'); h.click('store:add')
  assert.equal(h.mod.state.storeDraft.length, 1)
  h.renderHits(); h.click('store:draft:0')
  h.renderHits(); h.click('store:draft_remove') // 选中草稿行后才渲染移除按钮
  assert.equal(h.mod.state.storeDraft.length, 0)
  h.mod.openPanel('auction'); h.renderHits()
  h.click('auction:prev') // 没有查询 → 提示，不发包
  assert.ok(h.toasts.some(t => t.includes('请先执行一次搜索')))
  assert.equal(h.sent.at(-1)!.id, C2S.OPEN_GUILD_CREATE_WINDOW)
})
