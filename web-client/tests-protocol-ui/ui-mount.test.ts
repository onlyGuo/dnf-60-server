// 挂载接口与回调聚合测试：init/handleEvent/render/syncDomInputs/destroy、回调包装还原、状态聚合。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeHarness, hasText } from './harness'
import { ProtocolUiModule } from '../src/protocol-ui/module'
import { ByteWriter, ByteReader } from '../src/protocol/codec'
import { dispatchProtocolNotify } from '../src/protocol/dispatch'

test('init 挂载：包装回调、保留原有 callbacks、destroy 完整还原', () => {
  const h = makeHarness()
  let prevPartyCalled = 0
  h.callbacks.onPartyInfo = () => { prevPartyCalled++ }
  h.mod.init(h.ctx)
  assert.equal(h.mod.isInitialized, true)
  assert.equal(h.logs.length, 1)
  assert.ok(h.logs[0].includes('protocol-ui'))
  // 通过 A12Client 既有 callbacks 对象触发（包装后的 onPartyInfo 应更新 state 并调用原回调）
  const info = { mode: 0, partyId: 7, title: 1, customName: '', capacity: 4, members: [{ seat: 0, actor: 100, present: true }, { seat: 1, actor: 200, present: true }, { seat: 2, actor: 0xffff, present: false }, { seat: 3, actor: 0xffff, present: false }], leader: 0 }
  h.callbacks.onPartyInfo?.(info)
  assert.equal(prevPartyCalled, 1)
  assert.equal(h.mod.state.party?.partyId, 7)
  assert.equal(h.mod.state.party?.members[1].actor, 200)

  // 防御：回调内部异常不影响原回调
  h.mod.state.log = () => { throw new Error('boom') }
  assert.doesNotThrow(() => h.callbacks.onPartyKick?.({ seat: 1 }))
  assert.equal(prevPartyCalled, 1)

  const wrapped = h.callbacks.onPartyInfo
  h.mod.destroy()
  assert.equal(h.mod.isInitialized, false)
  // t39 RV-UI-07：destroy 同时复位 state（换角色/重登不残留旧队伍、邀请、拍卖等）
  assert.equal(h.mod.state.party, null)
  assert.notEqual(h.callbacks.onPartyInfo, wrapped)
  // 还原后为最初的原回调（prevPartyCalled 计数来自它）
  h.callbacks.onPartyInfo?.(info)
  assert.equal(prevPartyCalled, 2)
})

test('destroy 对先前不存在的回调会删除属性（保持 callbacks 形状干净）', () => {
  const cb: Record<string, unknown> = {}
  const h = makeHarness()
  replaceCallbacks(h, cb)
  h.mod.init(h.ctx)
  assert.equal(typeof h.callbacks.onAuctionRows, 'function')
  h.mod.destroy()
  assert.equal('onAuctionRows' in cb, false)
})

function replaceCallbacks(h: ReturnType<typeof makeHarness>, cb: Record<string, unknown>): void {
  // 用 Proxy 形式把 callbacks 替换为普通对象（仅测试用）
  ;(h.ctx.client as any).callbacks = cb
  ;(h as any).callbacks = cb
}

test('未 init 时 handleEvent/render/syncDomInputs 安全空转；重复 init 会先还原上次包装', () => {
  const m = new ProtocolUiModule()
  assert.equal(m.isInitialized, false)
  assert.equal(m.handleEvent({ type: 'open', panel: 'party' }), false)
  assert.equal(m.handleEvent({ type: 'click', x: 1, y: 1 }), false)
  m.render({ draw: { rect() {}, outline() {}, text() {}, measure: () => 0 } })
  assert.equal(m.hits().length, 0)
  m.syncDomInputs()
  m.destroy() // 幂等

  const h = makeHarness()
  h.mod.init(h.ctx)
  const firstWrapped = h.callbacks.onPartyInfo
  h.mod.init(h.ctx) // 重复挂载
  assert.equal(h.mod.isInitialized, true)
  // 第一次的回调已经还原（原为 undefined → 被删除），现在是新的包装
  assert.notEqual(h.callbacks.onPartyInfo, firstWrapped)
  assert.equal(h.logs.filter(x => x.includes('protocol-ui')).length, 2)
})

test('面板可见性通知：openPanel 触发 onPanelVisibilityChange(true)，Escape/关闭触发 false', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  assert.deepEqual(h.visibility, [])
  h.mod.openPanel('party')
  assert.deepEqual(h.visibility, [true])
  h.mod.syncDomInputs()
  assert.deepEqual(h.visibility, [true]) // 未变化不重复通知
  assert.equal(h.mod.handleEvent({ type: 'key', code: 'Escape' }), true)
  assert.deepEqual(h.visibility, [true, false])
  assert.equal(h.mod.currentPanel(), 'none')
  // 面板关闭时 Escape 不消费
  assert.equal(h.mod.handleEvent({ type: 'key', code: 'Escape' }), false)
})

test('事件 open 打开面板；key 非 Escape 不消费；click 在面板外不消费', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  assert.equal(h.mod.handleEvent({ type: 'open', panel: 'guild' }), true)
  assert.equal(h.mod.currentPanel(), 'guild')
  assert.equal(h.mod.handleEvent({ type: 'key', code: 'KeyG' }), false)
  h.renderHits()
  assert.equal(h.mod.handleEvent({ type: 'click', x: 630, y: 470 }), false) // 面板外
  h.mod.handleEvent({ type: 'open', panel: 'none' })
  h.renderHits()
  assert.equal(h.mod.handleEvent({ type: 'click', x: 300, y: 200 }), false) // 无面板无横幅
})

test('状态聚合：回调 → 组队/交易/好友/公会/拍卖/决斗/商店/锁/副职业/结算/聊天', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  const s = h.mod.state
  const cb = h.callbacks as any

  cb.onPartyInfo?.({ mode: 2, partyId: 3, title: 0, customName: '', capacity: 4, members: [{ seat: 0, actor: 100, present: true }, { seat: 1, actor: 0xffff, present: false }, { seat: 2, actor: 0xffff, present: false }, { seat: 3, actor: 0xffff, present: false }], leader: 0 })
  assert.equal(s.party?.mode, 2)
  cb.onPartyHost?.(0)
  assert.equal(s.partyHost, 0)
  cb.onPartyInvite?.({ type: 0, actor: 200, arg: 0, fatigueUsed: 10, stamina: 90 })
  assert.equal(s.partyInvitePending, true)
  assert.equal(s.partyInvite?.actor, 200)

  // t35 RV-01：按 type 判定，不再用 stamina/fatigueUsed 启发式。
  // type=0 即使尾部数值异常也仍是组队（证明启发式已删除）。
  cb.onPartyInvite?.({ type: 0, actor: 202, arg: 0, fatigueUsed: 0x1234, stamina: 0x6b31 })
  assert.equal(s.partyInvite?.actor, 202)
  assert.equal(s.tradeInvite, null)
  // 交易邀请走协议层分派的 onTradeInvite（dispatch case 7 type=1）
  cb.onTradeInvite?.({ actor: 201, arg: 5, createdAt: 0x6b311234 })
  assert.ok(s.tradeInvite)
  assert.equal(s.tradeInvite?.actor, 201)
  assert.equal(s.tradeInvite?.arg, 5)
  assert.equal(s.tradeInvite?.createdAt, 0x6b311234)
  // 0:8 type=1 交易接受 → tradeAccepted + tradeOpen=true（而非「队员已接受邀请」）
  cb.onTradeAccepted?.({ actor: 201, arg: 5, createdAt: 0x6b311234 })
  assert.equal(s.tradeAccepted?.actor, 201)
  assert.equal(s.tradeOpen, true)
  assert.ok(!s.partyResult.includes('已接受邀请'))

  cb.onTradeOffer?.({ tslot: 3, itemId: 1001, count: 2, upgrade: 1, durability: 300, avgPrice: 10 })
  assert.equal(s.tradeOpen, true)
  assert.equal(s.tradeOffers.length, 1)
  cb.onTradeOffer?.({ tslot: 3, itemId: 0xffffffff, count: 0, upgrade: 0, durability: 0, avgPrice: 0 })
  assert.equal(s.tradeOffers.length, 0)
  cb.onTradeOffer?.({ tslot: 4, itemId: 7, count: 1, upgrade: 0, durability: 0, avgPrice: 0 })
  cb.onTradeState?.({ actor: 100, state: 1 })
  cb.onTradeState?.({ actor: 100, state: 3 })
  assert.equal(s.tradeStates.length, 1)
  assert.equal(s.tradeStates[0].state, 3)
  cb.onTradeDone?.([{ tradeSlot: 4, bagSlot: 30 }])
  assert.equal(s.tradeDone.length, 1)
  assert.equal(s.tradeOpen, false)
  assert.equal(s.tradeOffers.length, 0)

  cb.onFriendList?.([{ channel: 11, blocksMe: false, online: true, name: '甲', level: 60, job: 0, growByte: 1, characterId: 9 }])
  assert.equal(s.friends.length, 1)
  cb.onFriendStatus?.({ online: false, channel: 255, name: '甲', blocksMe: true })
  assert.equal(s.friends[0].online, false)
  assert.equal(s.friends[0].blocksMe, true)
  cb.onFriendAddResult?.(true, 0, { name: '乙', level: 1, job: 0, growByte: 0, characterId: 10, channel: 11 })
  assert.ok(s.lines.some(l => l.text.includes('已添加好友 乙')))
  cb.onBlacklistList?.([{ name: '黑', year: 126, month: 0, day: 1 }])
  assert.equal(s.blacklist.length, 1)
  cb.onEmotionResult?.(true, 0, 3)
  assert.ok(s.lines.some(l => l.text.includes('表情 3')))

  cb.onGuildInfo?.({ name: '会', isMaster: true, level: 5, levelActive: true, members: 10, points: 100, rank: 1, experience: 500, skillPoints: 1, message: '公告' })
  assert.equal(s.guildInfo?.name, '会')
  cb.onGuildGrade?.(1)
  assert.equal(s.guildGrade, 1)
  cb.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '会', points: 100, totalMembers: 2, append: false, members: [{ name: '甲', memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 1 }, { name: '乙', memo: '', level: 50, job: 0, growByte: 0, channel: 255, grade: 0 }] })
  assert.equal(s.guildMembers?.members.length, 2)
  cb.onGuildMembers?.({ cmd: 150, guildId: 7, guildName: '会', points: 100, totalMembers: 2, append: false, members: [{ name: '甲', memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 1 }] })
  assert.equal(s.guildMembersAll?.cmd, 150)
  cb.onGuildMemberLeft?.({ guildId: 7, characterId: 9, action: 1, guildName: '会', name: '乙' })
  assert.equal(s.guildMembers?.members.length, 1)
  cb.onGuildInvite?.({ guildName: '会', inviterName: '甲' })
  assert.ok(s.guildInvite)
  cb.onGuildInviteResult?.({ decision: 1, name: '乙' })
  assert.ok(s.guildInviteResult.includes('乙'))
  cb.onGuildSimpleResult?.(162, true, 0)
  assert.equal(s.guildInvite, null)
  cb.onGuildCheckResult?.('name', true, 0)
  assert.equal(s.guildGradeCheck.name, 'ok')
  cb.onGuildCheckResult?.('address', true, 0)
  assert.equal(s.guildGradeCheck.address, 'ok')
  cb.onYouAreGuildMaster?.()
  assert.equal(s.guildInfo?.isMaster, true)

  cb.onAuctionRows?.({ kind: 'search', ok: true, error: 0, total: 5, rows: [{ auctionId: 42, price: 100, buyout: 200, sellerName: '甲', highestBid: 0, hoursLeft: 5, item: { seal: false, itemId: 1001, upgrade: 0, count: 1, durability: 1 } }] })
  assert.equal(s.auctionList?.rows.length, 1)
  assert.equal(s.auctionSelected, -1)
  cb.onAuctionAverage?.(1234)
  assert.equal(s.auctionAverage, 1234)
  cb.onAuctionActionResult?.('regist', false, 145)
  assert.ok(s.auctionLastAction.includes('145'))

  cb.onPvpRooms?.([{ id: 5, title: 0, name: '房', state: 1, host: 0, map: 1, mode: 0, seats: [], hasPassword: false, extra: 0 }])
  assert.equal(s.pvpRooms.length, 1)
  cb.onPvpReady?.({ seat: 2, ready: true })
  assert.equal(s.pvpReady[2], true)
  cb.onPvpStart?.({ map: 1, mode: 1 })
  assert.ok(s.pvpBattleStartedAt > 0)
  cb.onPvpReportRequest?.()
  assert.equal(s.pvpReportRequested, true)
  cb.onPvpResult?.({ winnerSeat: 0, winPoint: 10, grade: 1, expDelta: 5, rows: [], firstActor: 100, draw: false })
  assert.equal(s.pvpResult?.winnerSeat, 0)
  cb.onPvpReply?.(53, false, 19)
  assert.ok(s.pvpReply.includes('19'))

  cb.onStoreBrowse?.({ ok: true, error: 0, sellerActor: 200, listings: [{ slot: 1, price: 100, itemId: 7, count: 2, upgrade: 0, durability: 1, enchant: 0, amplifyType: 0, amplifyValue: 0 }] })
  assert.equal(s.storeBrowse?.listings.length, 1)
  s.storeSelected = 0
  cb.onStoreStock?.({ slot: 1, left: 0 })
  assert.equal(s.storeBrowse?.listings.length, 0) // 库存归零 → 移除
  cb.onStoreTitle?.({ actor: 200, title: '摊' })
  assert.equal(s.storeTitles.get(200), '摊')
  cb.onStoreTitle?.({ actor: 200, title: '' })
  assert.equal(s.storeTitles.has(200), false)
  cb.onPrivateStoreActionResult?.(88, true, 0)
  assert.equal(s.storeSetup, true)
  cb.onPrivateStoreActionResult?.(89, true, 0)
  assert.equal(s.storeSetup, false)

  cb.onItemLockList?.([{ space: 0, slot: 5, locked: true, unlockSeconds: 0 }])
  assert.equal(s.itemLocks.length, 1)
  cb.onExpertInfo?.({ giveups: 1, expertJob: 2, machineLevel: 3, endurance: 100, recipes: [1, 2] })
  assert.equal(s.expertInfo?.recipes.length, 2)
  cb.onExpertEnchantResult?.(false, 17)
  assert.ok(s.lines.some(l => l.text.includes('17') && l.tone === 'err'))
  cb.onPlayResult?.({ rankByte: 95, clearMs: 1000, timeBonus: 1, rawScore: 88 })
  assert.equal(s.playResult?.rankByte, 95)
  cb.onWhisper?.({ type: 1, error: 0, name: '甲', text: 'hi' })
  cb.onMegaphone?.({ type: 13, channel: 11, actor: 1, name: '甲', text: '公告' })
  assert.equal(s.whisperLines.length, 1)
  assert.equal(s.megaphoneLines.length, 1)
  cb.onGmAuth?.({ isGm: true, accountId: 2, characterId: 3, token: '' })
  assert.equal(s.gmAuth?.isGm, true)
})

test('invite 横幅：未打开面板时收到组队邀请会渲染横幅并可点击接受（走 RES_PEER 1:11）', () => {
  const h = makeHarness({ prompt: () => null })
  h.mod.init(h.ctx)
  h.draw = makeHarness().draw
  h.callbacks.onPartyInvite?.({ actor: 200, arg: 0, fatigueUsed: 0, stamina: 90 })
  assert.equal(h.mod.state.partyInvitePending, true)
  const hits = h.renderHits()
  assert.ok(hits.some(x => x.id === 'party:accept'))
  assert.ok(hasText(h.draw, '组队邀请'))
  h.click('party:accept')
  assert.equal(h.sent.length, 1)
  assert.equal(h.sent[0].id, 11)
  assert.equal(h.sent[0].body[7], 0) // 非 0x83 接受
})

function mkMembers(prefix: string, n: number, from = 0): Array<{ name: string; memo: string; level: number; job: number; growByte: number; channel: number; grade: number }> {
  return Array.from({ length: n }, (_, i) => ({ name: `${prefix}${from + i}`, memo: '', level: 60, job: 0, growByte: 0, channel: 11, grade: 0 }))
}

// ---- t39 RV-UI-01：公会成员分页续页（70+149 在线 / 150+151 全部）追加而不是覆盖，头部保留 ----
test('公会成员续页：70(96)+149(4) 两帧 → 在线 100 人、不重复、guildName/points/totalMembers 保留', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.mod.openPanel('guild')
  const first = mkMembers('在', 96)
  h.callbacks.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '大公会', points: 123, totalMembers: 100, append: false, members: first })
  // 续页（149）不带公会名/积分/总人数（decodeGuildMembers 返回 ''/0/append=true）
  h.callbacks.onGuildMembers?.({ cmd: 149, guildId: 7, guildName: '', points: 0, totalMembers: 0, append: true, members: mkMembers('在', 4, 96) })
  const page = h.mod.state.guildMembers!
  assert.equal(page.members.length, 100)
  assert.equal(page.totalMembers, 100)
  assert.equal(page.guildName, '大公会')
  assert.equal(page.points, 123)
  assert.equal(page.guildId, 7)
  assert.equal(new Set(page.members.map(m => m.name)).size, 100) // 不重复
  assert.equal(h.mod.state.guildView, 'online')
  h.renderHits()
  assert.ok(hasText(h.draw, '已加载 100/100'))
  assert.ok(hasText(h.draw, '共 100 人'))
})

test('公会成员续页：150(96)+151(4) 两帧 → 全部 100 人、元数据保留；随后 151 重复帧不重复计', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.callbacks.onGuildMembers?.({ cmd: 150, guildId: 8, guildName: '全部会', points: 456, totalMembers: 100, append: false, members: mkMembers('全', 96) })
  h.callbacks.onGuildMembers?.({ cmd: 151, guildId: 8, guildName: '', points: 0, totalMembers: 0, append: true, members: mkMembers('全', 4, 96) })
  const all = h.mod.state.guildMembersAll!
  assert.equal(all.members.length, 100)
  assert.equal(all.totalMembers, 100)
  assert.equal(all.guildName, '全部会')
  assert.equal(all.points, 456)
  assert.equal(all.guildId, 8)
  assert.equal(new Set(all.members.map(m => m.name)).size, 100)
  assert.equal(h.mod.state.guildView, 'all')
  // 重复收到同一续页（重发）按名字去重，不膨胀
  h.callbacks.onGuildMembers?.({ cmd: 151, guildId: 8, guildName: '', points: 0, totalMembers: 0, append: true, members: mkMembers('全', 4, 96) })
  assert.equal(h.mod.state.guildMembersAll!.members.length, 100)
  // 在线列表不受影响
  assert.equal(h.mod.state.guildMembers, null)
})

// ---- t39 RV-UI-05：0:8 type=0（7 字节组队）与 type=1（12 字节交易）回放 ----
test('0:8 交易接受（12 字节）→ onTradeAccepted：tradeAccepted/tradeOpen=true，不误报组队；type=0 仍组队', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  // 先有一份组队邀请待处理
  h.callbacks.onPartyInvite?.({ type: 0, actor: 300, arg: 0, fatigueUsed: 10, stamina: 90 })
  assert.equal(h.mod.state.partyInvitePending, true)
  // 交易接受（trade.js beginPeer）：u16 actor + u8 1 + u32 arg + u8 0 + u32 createdAt
  const trade = new ByteWriter().u16(0x1234).u8(1).u32(42).u8(0).u32(1790000000).toBytes()
  assert.equal(trade.length, 12)
  assert.equal(dispatchProtocolNotify(h.callbacks, 8, new ByteReader(trade)), true)
  assert.equal(h.mod.state.tradeAccepted?.actor, 0x1234)
  assert.equal(h.mod.state.tradeAccepted?.arg, 42)
  assert.equal(h.mod.state.tradeAccepted?.createdAt, 1790000000)
  assert.equal(h.mod.state.tradeOpen, true)
  assert.equal(h.mod.state.partyResult, '') // 没有「队员 X 已接受邀请」组队文案
  assert.equal(h.mod.state.partyInvitePending, true) // 交易接受不影响组队邀请
  // 组队接受（party.js:327）：u16 actor + u8 0 + u32 inviterActor（7 字节）
  const party = new ByteWriter().u16(200).u8(0).u32(100).toBytes()
  assert.equal(party.length, 7)
  assert.equal(dispatchProtocolNotify(h.callbacks, 8, new ByteReader(party)), true)
  assert.equal(h.mod.state.partyResult, '队员 200 已接受邀请')
  assert.equal(h.mod.state.partyInvitePending, false)
})

// ---- t39 RV-UI-06：0:7 type=1 的 createdAt=0/1/65536 也识别为交易；type=0 高疲劳仍组队 ----
test('0:7 交易邀请按 type 判定：createdAt=0/1/65536 均进 tradeInvite；type=0 高 fatigue 仍进 partyInvite', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  for (const createdAt of [0, 1, 65536]) {
    const body = new ByteWriter().u16(9).u8(1).u32(7).u32(createdAt).toBytes()
    assert.equal(body.length, 11)
    assert.equal(dispatchProtocolNotify(h.callbacks, 7, new ByteReader(body)), true)
    assert.equal(h.mod.state.tradeInvite?.actor, 9, `createdAt=${createdAt}`)
    assert.equal(h.mod.state.tradeInvite?.createdAt, createdAt, `createdAt=${createdAt}`)
    assert.equal(h.mod.state.partyInvitePending, false)
    h.mod.state.tradeInvite = null
  }
  // 组队邀请 type=0：即使尾部数值很大（旧启发式会误判为交易）也进 partyInvite
  const partyBody = new ByteWriter().u16(10).u8(0).u32(7).u16(500).u16(500).toBytes()
  assert.equal(dispatchProtocolNotify(h.callbacks, 7, new ByteReader(partyBody)), true)
  assert.equal(h.mod.state.partyInvite?.actor, 10)
  assert.equal(h.mod.state.tradeInvite, null)
  // 旧帧（无 type 字段，兼容）：保留启发式回退
  h.callbacks.onPartyInvite?.({ actor: 11, arg: 0, fatigueUsed: 0x1234, stamina: 0x6b31 } as any)
  assert.equal(h.mod.state.tradeInvite?.actor, 11)
  // type=1 直接调用 onPartyInvite（绕过 dispatch）也按 type 归交易
  h.callbacks.onPartyInvite?.({ type: 1, actor: 12, arg: 5, fatigueUsed: 0, stamina: 0, createdAt: 0 })
  assert.equal(h.mod.state.tradeInvite?.actor, 12)
  assert.equal(h.mod.state.tradeInvite?.createdAt, 0)
})

// ---- t39 RV-UI-07：destroy → init 状态完全重置 ----
test('destroy→init：旧队伍/邀请/拍卖/公会/摊位/决斗状态清零，新会话干净', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.callbacks.onPartyInfo?.({ mode: 0, partyId: 7, title: 1, customName: '', capacity: 4, members: [{ seat: 0, actor: 100, present: true }, { seat: 1, actor: 0xffff, present: false }, { seat: 2, actor: 0xffff, present: false }, { seat: 3, actor: 0xffff, present: false }], leader: 0 })
  h.callbacks.onPartyInvite?.({ type: 0, actor: 200, arg: 0, fatigueUsed: 10, stamina: 90 })
  h.callbacks.onTradeInvite?.({ actor: 201, arg: 5, createdAt: 123 })
  h.callbacks.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '会', points: 1, totalMembers: 2, append: false, members: mkMembers('甲', 2) })
  h.callbacks.onAuctionRows?.({ kind: 'search', ok: true, error: 0, total: 1, rows: [] })
  h.callbacks.onPvpRooms?.([{ id: 5, title: 0, name: '房', state: 1, host: 0, map: 1, mode: 0, seats: [], hasPassword: false, extra: 0 }])
  h.callbacks.onPrivateStoreActionResult?.(88, true, 0)
  h.callbacks.onStoreTitle?.({ actor: 200, title: '摊' })
  h.mod.state.storeDraft.push({ slot: 0, price: 100, space: 0, bagSlot: 5, count: 1 })
  h.mod.destroy()
  assert.equal(h.mod.state.party, null)
  assert.equal(h.mod.state.partyInvite, null)
  assert.equal(h.mod.state.partyInvitePending, false)
  assert.equal(h.mod.state.tradeInvite, null)
  assert.equal(h.mod.state.tradeOpen, false)
  assert.equal(h.mod.state.guildMembers, null)
  assert.equal(h.mod.state.guildMembersAll, null)
  assert.equal(h.mod.state.auctionList, null)
  assert.equal(h.mod.state.pvpRooms.length, 0)
  assert.equal(h.mod.state.storeDraft.length, 0)
  assert.equal(h.mod.state.storeTitle, '')
  assert.equal(h.mod.state.storeTitles.size, 0)
  assert.equal(h.mod.state.lines.length, 0)
  h.mod.init(h.ctx) // 重新挂载（新角色）
  assert.equal(h.mod.state.party, null)
  assert.equal(h.mod.state.partyInvitePending, false)
  assert.equal(h.mod.state.tradeInvite, null)
  assert.equal(h.mod.state.auctionLastQuery, null)
  assert.equal(h.mod.state.guildView, 'online')
  assert.equal(h.mod.isInitialized, true)
})

// ---- t39 RV-UI-08：0:160 失败错误码显示为失败（38/103），0=拒绝、1=接受 ----
test('0:160 公会邀请结果：38/103 显示「公会邀请失败（错误码 N）」，0 拒绝、1 接受', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.callbacks.onGuildInviteResult?.({ decision: 38, name: '' })
  assert.equal(h.mod.state.guildInviteResult, '公会邀请失败（错误码 38）')
  h.callbacks.onGuildInviteResult?.({ decision: 103, name: '' })
  assert.equal(h.mod.state.guildInviteResult, '公会邀请失败（错误码 103）')
  h.callbacks.onGuildInviteResult?.({ decision: 0, name: '甲' })
  assert.equal(h.mod.state.guildInviteResult, '公会邀请被拒绝（甲）')
  h.callbacks.onGuildInviteResult?.({ decision: 1, name: '乙' })
  assert.equal(h.mod.state.guildInviteResult, '乙 接受了公会邀请')
})

// ---- t39 RV-UI-11：0:59 成员离开同时过滤在线与全部列表 ----
test('0:59 成员离开：guildMembers 与 guildMembersAll 两个列表都过滤该成员', () => {
  const h = makeHarness()
  h.mod.init(h.ctx)
  h.callbacks.onGuildMembers?.({ cmd: 70, guildId: 7, guildName: '会', points: 1, totalMembers: 2, append: false, members: mkMembers('甲', 2) })
  h.callbacks.onGuildMembers?.({ cmd: 150, guildId: 7, guildName: '会', points: 1, totalMembers: 2, append: false, members: mkMembers('甲', 2) })
  h.callbacks.onGuildMemberLeft?.({ guildId: 7, characterId: 9, action: 1, guildName: '会', name: '甲1' })
  assert.equal(h.mod.state.guildMembers?.members.length, 1)
  assert.equal(h.mod.state.guildMembers?.members[0]?.name, '甲0')
  assert.equal(h.mod.state.guildMembersAll?.members.length, 1)
  assert.equal(h.mod.state.guildMembersAll?.members[0]?.name, '甲0')
})
