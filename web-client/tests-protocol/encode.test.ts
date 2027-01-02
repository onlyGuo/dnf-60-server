// C2S 编码器与脚本 reader 字段的对拍（按 scripts-ch12/channel/*.js 的读取顺序构造期望字节）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ByteReader, encodeGbk } from '../src/protocol/codec'
import * as enc from '../src/protocol/encode'
import { PRIORITY_P0, PRIORITY_P1, PRIORITY_P2 } from '../src/protocol/ids'
import { createCollectingSender } from '../src/protocol/index'
import {
  A12_CODE_TO_GRADE, A12_DEFAULT_RANK_GRADES, A12_RANK_CODES,
  buildA12PlayResult, getPlayResultRankConfig, getPlayResultRankGrades, parseA12RankConfig,
  resetPlayResultRankConfig, setPlayResultRankConfig,
} from '../src/protocol/rankConfig'

const bytes = (u: Uint8Array) => Array.from(u)

test('组队：10 REQ_PEER / 11 RES_PEER / 12 SET_PARTY_INFO / 13 / 14 / 131', () => {
  assert.deepEqual(bytes(enc.encodeReqPeer(0x1234, 1, 0xdeadbeef)), [0x34, 0x12, 1, 0xef, 0xbe, 0xad, 0xde])
  // 接受：u16 actor + u8 type + u32 arg + u8 非 0x83
  const acc = enc.encodeResPeer(0x0102, 0, true)
  assert.equal(acc.length, 8)
  assert.notEqual(acc[7], 0x83)
  // 拒绝：第 8 字节 0x83（脚本 pkt.seek(7); u8()===0x83）
  const rej = enc.encodeResPeer(0x0102, 0, false)
  assert.equal(rej[7], 0x83)
  // 12：标题 0 → u32 长度 + GBK 队名；再上限 + 2 字节
  const sp = enc.encodeSetPartyInfo(0, 4, '队')
  const gbk = encodeGbk('队')
  assert.deepEqual(bytes(sp.subarray(0, 1)), [0])
  assert.deepEqual(bytes(sp.subarray(1, 5)), [gbk.length, 0, 0, 0])
  assert.equal(sp[5 + gbk.length], 4)
  assert.equal(sp.length, 5 + gbk.length + 3)
  // 标题非 0 时不带队名
  assert.deepEqual(bytes(enc.encodeSetPartyInfo(3, 2)), [3, 2, 0, 0])
  assert.equal(enc.encodeLeaveParty().length, 0)
  assert.deepEqual(bytes(enc.encodeWalkoutParty(2)), [2])
  assert.deepEqual(bytes(enc.encodeChangeHost(3)), [3])
})

test('组队/师徒：79/80/81/82 与 2/227', () => {
  const req = enc.encodeMentorRequest('徒弟')
  const nb = encodeGbk('徒弟')
  assert.deepEqual(bytes(req.subarray(0, 4)), [nb.length, 0, 0, 0])
  assert.equal(req.length, 4 + nb.length)
  assert.deepEqual(bytes(enc.encodeMentorReply(2)), [2])
  assert.equal(enc.encodeMentorSecede('师父').length, 4 + encodeGbk('师父').length)
  assert.equal(enc.encodeMentorList().length, 0)
  const ip = enc.encodeSetIp(1, 0x0100007f, 0x0100007f, 50000, 1400, 'x')
  assert.equal(ip.length, 1 + 4 + 4 + 2 + 4 + 4 + 1)
  assert.deepEqual(bytes(enc.encodeUdpCharacteristic(0, 1, 2)), [0, 0, 1, 0, 2, 0])
})

test('交易 26 / 好友 63/64/128/129/130 / 表情 273', () => {
  assert.deepEqual(bytes(enc.encodeSetTradeState(3)), [3])
  assert.equal(enc.encodeNameCmd('abc').length, 4 + 3)
  assert.equal(enc.encodeRequestBlacklist().length, 0)
  assert.deepEqual(bytes(enc.encodeChangeEmotion(0x0102)), [2, 1])
})

test('公会：136/161/162/163/164/165/166/167 与空包 8 个', () => {
  const g = enc.encodeSetGuildGrade('A', 2)
  assert.equal(g.length, 4 + 1 + 1)
  assert.equal(g[5], 2)
  assert.deepEqual(bytes(enc.encodeReplyGuildInvite(true)), [1])
  assert.equal(enc.encodeGuildSecede().length, 4)
  assert.equal(new ByteReader(enc.encodeGuildSecede()).u32(), 0)
  const msg = enc.encodeGuildMessage('测试')
  assert.equal(msg.length, 4 + 4)
  assert.equal(msg[0], 4)
  assert.equal(enc.encodeGuildInvite('abc').length, 4 + 3)
  assert.equal(enc.encodeGuildDelegate('abc').length, 4 + 3)
  assert.equal(enc.encodeCheckGuildName('abc').length, 4 + 3)
  assert.equal(enc.encodeCheckGuildAddress('abc').length, 4 + 3)
  assert.equal(enc.encodeEmpty().length, 0)
})

test('拍卖：192/193/194/195/196/197/198/199', () => {
  assert.deepEqual(bytes(enc.encodeAuctionAverage(100, 3)), [100, 0, 0, 0, 3])
  assert.equal(enc.encodeAuctionRegist(0, 0, 1, 2, 3, 4).length, 1 + 1 + 16)
  assert.deepEqual(bytes(enc.encodeAuctionCancel(0x11223344)), [0x44, 0x33, 0x22, 0x11, 0, 0, 0, 0])
  const bid = enc.encodeAuctionBid(500, 0x11223344)
  assert.equal(bid.length, 12)
  assert.deepEqual(bytes(bid.subarray(0, 4)), [0xf4, 0x01, 0, 0])
  assert.deepEqual(bytes(bid.subarray(4, 8)), [0x44, 0x33, 0x22, 0x11])
  const s = enc.encodeAuctionSearchByItem(0, 0, 31, 0, [1, 2])
  assert.equal(s.length, 4 + 1 + 1 + 1 + 2 + 8)
  const c = enc.encodeAuctionSearchByCondition(10, 0, 6, 0, 31, 1, 60)
  assert.equal(c.length, 4 + 2 + 5)
  assert.equal(enc.encodeAuctionMine().length, 0)
})

test('决斗：53/54/55/56/57/58/59/60/61/62/101', () => {
  const room = enc.encodeMakePvpRoom(0, '房', 1, 'pw', false)
  // u8 title(0) + u32 len + gbk(2 bytes for 房) + u16 map + u8 1 + u32 len + 'pw' + u8 practice
  assert.equal(room.length, 1 + 4 + encodeGbk('房').length + 2 + 1 + 4 + 2 + 1)
  const room2 = enc.encodeMakePvpRoom(3, '', 1, '', true)
  assert.deepEqual(bytes(room2), [3, 1, 0, 0, 1])
  const enter = enc.encodeEnterPvpRoom(5, '')
  assert.deepEqual(bytes(enter), [5, 0, 0])
  assert.deepEqual(bytes(enc.encodeEnterPvpRoom(5, 'pw')), [5, 0, 1, 2, 0, 0, 0, 0x70, 0x77])
  assert.deepEqual(bytes(enc.encodeSetPvpSeat(2, 254)), [2, 254])
  assert.deepEqual(bytes(enc.encodeSetPvpReady(true)), [1])
  assert.deepEqual(bytes(enc.encodeSetPvpMode(4)), [4])
  assert.deepEqual(bytes(enc.encodePvpDied(0xffff)), [0xff, 0xff])
  assert.equal(enc.encodePvpTimeout().length, 0)
  assert.equal(enc.encodePvpEndResult().length, 0)
  const rep = enc.encodePvpReport([1, 2, 3, 4, 5, 6, 7, 8], 0x00000064)
  assert.equal(rep.length, 66)
  const dv = new DataView(rep.buffer)
  assert.equal(dv.getUint32(22, true), 1)
  assert.equal(dv.getUint32(22 + 7 * 4, true), 8)
  assert.equal(dv.getUint32(58, true), 100)
  assert.equal(dv.getUint32(0, true), 0)
  assert.deepEqual(bytes(enc.encodeSetPvpMap(3)), [3, 0])
  assert.deepEqual(bytes(enc.encodeQuickJoin()), [0])
})

test('个人商店：85/86/87-89/90', () => {
  assert.deepEqual(bytes(enc.encodePrivateStoreBuy(3, 10)), [3, 0, 10, 0, 0, 0])
  assert.deepEqual(bytes(enc.encodePrivateStoreEnter(0x0102)), [2, 1])
  assert.equal(enc.encodePrivateStoreEmpty().length, 0)
  const c = enc.encodePrivateStoreComplete('店', [{ slot: 0, price: 100, space: 0, bagSlot: 5, count: 1 }])
  assert.equal(c.length, 4 + encodeGbk('店').length + 1 + (2 + 4 + 1 + 2 + 4))
  assert.equal(c[4 + encodeGbk('店').length], 1)
})

test('物品/强化/时装：18/29/32/51/170/220/221/286-288/84/218/290/102/214/215/219', () => {
  assert.deepEqual(bytes(enc.encodeDeleteItems(0, [{ reason: 1, slot: 5, itemId: 7, count: 1 }])),
    [0, 1, 1, 0, 5, 0, 7, 0, 0, 0, 1, 0, 0, 0])
  assert.deepEqual(bytes(enc.encodeLottery(3)), [3, 0])
  assert.deepEqual(bytes(enc.encodeUseEtcItem(4)), [4, 0])
  assert.deepEqual(bytes(enc.encodeReportEquipWear(9)), [9])
  assert.deepEqual(bytes(enc.encodeUseBooster(6)), [6, 0])
  assert.equal(enc.encodeGetFreeCoin().length, 0)
  assert.deepEqual(bytes(enc.encodeMultiBoxLottery(0, 5, 6)), [0, 5, 0, 6, 0])
  assert.deepEqual(bytes(enc.encodeItemLock(0, 5)), [0, 5, 0])
  assert.equal(enc.encodeModItemAttr(1, 2, 3).length, 2 + 4 + 2)
  const amp = enc.encodeAmplify(0, 1, 2, 3, 4)
  assert.equal(amp.length, 1 + 2 + 4 + 2 + 4)
  assert.deepEqual(bytes(enc.encodeBeadEnchant(5, 6)), [0, 5, 0, 0, 6, 0])
  const av = enc.encodeCompoundAvatar({
    toolSlot: 1, firstSlot: 2, firstItem: 3, secondSlot: 4, secondItem: 5,
    requestedItem: 6, option: 7, random: 8, mode: 1,
  })
  assert.equal(av.length, 22)
  const em = enc.encodeUseAvatarEmblem(1, 2, [{ slot: 3, emblem: 4, socket: 1 }])
  assert.equal(em.length, 2 + 4 + 1 + 1 + 7)
  assert.deepEqual(bytes(em.subarray(0, 2)), [1, 0])
  assert.equal(enc.encodeDisjointAvatar(1, 2).length, 6)
  assert.equal(enc.encodeAddAvatarSocket(1, 2, 3).length, 8)
})

test('商业/副职业/NPC/副本/系统/设置/GM/邮件', () => {
  const cs = enc.encodeBuyCashShop([{ payment: 0, option: 0, period: 3, goods: 0x03aadb }])
  // u8 0 + u8 n + u8 payment + u8 option + u8 period + u32 goods + u8 opts(0) + u8 choices(0) = 11 字节
  assert.deepEqual(bytes(cs), [0, 1, 0, 0, 3, 0xdb, 0xaa, 0x03, 0x00, 0, 0])
  assert.equal(enc.encodeCashButtonProbe().length, 0)
  assert.equal(enc.encodeUseVendingMachine(1, 2, 3).length, 4 + 4 + 2)
  assert.equal(enc.encodeSecretShopBuy(1, 2).length, 8)
  assert.deepEqual(bytes(enc.encodeTryEnchant(2)), [2])
  assert.deepEqual(bytes(enc.encodeTryEnchant(0, 9, [{ space: 0, slot: 5 }])), [0, 9, 0, 0, 0, 1, 0, 5, 0])
  assert.equal(enc.encodeCreateDisjointStore('店', 100, 1, 2).length, 4 + encodeGbk('店').length + 4 + 2 + 2)
  assert.equal(enc.encodeRequestDisjoint(1, 2, 0).length, 5)
  assert.equal(enc.encodeExpertEmpty().length, 0)
  assert.equal(enc.encodeExpertCompound(1, 2).length, 5)
  assert.equal(enc.encodeEnterDisjointStore(1).length, 2)
  assert.equal(enc.encodeLearnExpertRecipe(1, 2).length, 6)
  assert.equal(enc.encodeGiveGift(1, 0, 2, 3, 4).length, 2 + 1 + 2 + 4 + 4)
  assert.deepEqual(bytes(enc.encodeDropItemInDungeon(-1, 2, 0, 3, 0, 0)), [0xff, 0xff, 2, 0, 0, 3, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(bytes(enc.encodeTowerStage(1)), [1])
  assert.deepEqual(bytes(enc.encodeStoryPause(true, 0)), [1, 0])
  assert.deepEqual(bytes(enc.encodeAltarDieMonsters([1, 2])), [2, 1, 0, 2, 0])
  assert.equal(enc.encodeAltarPrepareFinish().length, 0)
  assert.deepEqual(bytes(enc.encodeExit()), [0])
  assert.equal(enc.encodeReorderCharacters(1, 2).length, 8)
  assert.equal(enc.encodeChangeSkillCommand().length, 0)
  const opts = new Uint8Array(48).fill(7)
  assert.deepEqual(bytes(enc.encodeSaveGameOptions(opts).subarray(0, 8)), [48, 0, 0, 0, 7, 7, 7, 7])
  assert.equal(enc.encodeSaveKeyBindings(new Uint8Array(160)).length, 4 + 160)
  assert.equal(enc.encodeLoadingAck().length, 0)
  assert.deepEqual(bytes(enc.encodeGmCommand(enc.GM_CMD.LEVEL, { level: 10 })), [7, 10])
  assert.deepEqual(bytes(enc.encodeGmCommand(enc.GM_CMD.ITEM, { key: 1, count: 2 })), [6, 1, 0, 0, 0, 2, 0, 0, 0])
  const multi = enc.encodeMailSendMulti('收', 100, [
    { space: 0, slot: 5, itemId: 7, count: 1 },
    { space: 0, slot: 6, itemId: 8, count: 2 },
  ], '正文')
  const gb = encodeGbk('收')
  const bd = encodeGbk('正文')
  assert.equal(multi.length, 4 + gb.length + 4 + 1 + 2 * 11 + 4 + bd.length + 4)
  assert.equal(multi[4 + gb.length + 4], 2)
  assert.equal(enc.encodeQueryMailRecipient('abc').length, 7)
})

test('已覆盖项字段漂移修复：30 技能栏交换 3 字节；49 实时评分首字节', () => {
  const sk = enc.encodeChangeSkillSlot(0, 5, 9)
  assert.deepEqual(bytes(sk), [0, 5, 9])
  // 80 分直接作为首字节
  const p80 = enc.encodePlayResult(80, 85)
  assert.equal(p80.length, 1)
  assert.equal(p80[0], 80)
  // 累计分 8000 + rankCode 105（SSS）→ 99
  assert.equal(enc.encodePlayResult(8000, 105)[0], 99)
  assert.equal(enc.encodePlayResult(6000, 95)[0], 97)
  assert.equal(enc.encodePlayResult(4500, 85)[0], 95)
  assert.equal(enc.encodePlayResult(3000, 70)[0], 81)
  assert.equal(enc.encodePlayResult(2500, 55)[0], 76)
  assert.equal(enc.encodePlayResult(100, 55)[0], 100)
  // 负数/NaN 兜底
  assert.equal(enc.encodePlayResult(Number.NaN, 35)[0], 61)
})

test('112 个缺口都有对应的 ProtocolCommands 发送方法（按编号计数）', () => {
  const { sent, commands } = createCollectingSender()
  // 抽样调用全部组，确保门面能落到 sendCmd 且 id/字节正确
  commands.sendReqPeer(1, 0, 0)
  commands.sendResPeer(1, 0, true, 0)
  commands.sendSetPartyInfo(1, 4)
  commands.sendLeaveParty()
  commands.sendKickParty(0)
  commands.sendChangePartyHost(1)
  commands.sendMentorRequest('a')
  commands.sendReplyMentor(1)
  commands.sendSeverMentor('a')
  commands.sendRequestMentorList()
  commands.sendSetIp(1, 1, 1, 1, 1400)
  commands.sendUdpCharacteristic(0)
  commands.sendSetTradeState(1)
  commands.sendAddFriend('a')
  commands.sendRemoveFriend('a')
  commands.sendAddBlacklist('a')
  commands.sendRemoveBlacklist('a')
  commands.sendRequestBlacklist()
  commands.sendChangeEmotion(1)
  commands.sendGuildMembers()
  commands.sendCreateGuild()
  commands.sendGuildLevelUp()
  commands.sendGuildInfo()
  commands.sendSetGuildGrade('a', 2)
  commands.sendGuildMembersNext()
  commands.sendGuildAllMembers()
  commands.sendGuildAllMembersNext()
  commands.sendGuildInvite('a')
  commands.sendReplyGuildInvite(true)
  commands.sendGuildSecede()
  commands.sendGuildMessage('m')
  commands.sendGuildDelegate('a')
  commands.sendCheckGuildName('a')
  commands.sendCheckGuildAddress('a')
  commands.sendOpenGuildCreate()
  commands.sendAuctionAverage(1)
  commands.sendAuctionRegist(0, 1, 2, 3, 4, 5)
  commands.sendAuctionCancel(1)
  commands.sendAuctionBid(10, 1)
  commands.sendAuctionSearchByItem(0, 0, 31, 0, [1])
  commands.sendAuctionSearchByCondition(0, 0, 6, 0, 31, 1, 60)
  commands.sendMyAuctions()
  commands.sendMyBids()
  commands.sendMakePvpRoom(1, '', 1, '', false)
  commands.sendEnterPvpRoom(1)
  commands.sendSetPvpSeat(0, 1)
  commands.sendSetPvpReady(true)
  commands.sendSetPvpMode(1)
  commands.sendPvpDied(0xffff)
  commands.sendPvpTimeout()
  commands.sendConfirmPvpResult()
  commands.sendPvpReport([0, 0, 0, 0, 0, 0, 0, 0], 1)
  commands.sendSetPvpMap(1)
  commands.sendQuickJoinPvp()
  commands.sendBuyPrivateStore(1, 1)
  commands.sendEnterPrivateStore(1)
  commands.sendExitPrivateStore()
  commands.sendCreatePrivateStore()
  commands.sendRemovePrivateStore()
  commands.sendCompletePrivateStore('t', [])
  commands.sendDeleteItems(0, [])
  commands.sendOpenLottery(1)
  commands.sendUseEtcItem(1)
  commands.sendReportEquipWear(1)
  commands.sendUseBooster(1)
  commands.sendGetFreeCoin()
  commands.sendOpenMultiBox(0, 1, 2)
  commands.sendLockItem(0, 1)
  commands.sendUnlockItem(0, 1)
  commands.sendCancelUnlock(0, 1)
  commands.sendModItemAttr(1, 2, 3)
  commands.sendAmplifyItem(0, 1, 2, 3, 4)
  commands.sendEnchantByBead(1, 2)
  commands.sendCompoundAvatar({ toolSlot: 1, firstSlot: 2, firstItem: 3, secondSlot: 4, secondItem: 5, requestedItem: 6, option: 7, random: 0, mode: 0 })
  commands.sendUseAvatarEmblem(1, 2, [])
  commands.sendDisjointAvatar(1, 2)
  commands.sendAddAvatarSocket(1, 2, 3)
  commands.sendBuyCashShop([])
  commands.sendCashButtonProbe()
  commands.sendUseVendingMachine(1, 2, 3)
  commands.sendSecretShopBuy(1, 2)
  commands.sendTryEnchant(2)
  commands.sendCreateDisjointStore('t', 1, 2, 3)
  commands.sendRequestDisjoint(1, 2, 0)
  commands.sendRepairDisjointMachine()
  commands.sendExpertCompound(1, 2)
  commands.sendGiveupExpertJob()
  commands.sendUpgradeDisjointMachine()
  commands.sendEnterDisjointStore(1)
  commands.sendCloseDisjointStore()
  commands.sendLearnExpertRecipe(1, 2)
  commands.sendGiveGift(1, 0, 2, 3, 4)
  commands.sendDropItemInDungeon(0, 0, 0, 1, 1)
  commands.sendTowerStage(1)
  commands.sendStoryPause(false, 0)
  commands.sendAltarDieMonsters([1])
  commands.sendAltarPrepareFinish()
  commands.sendExitGame()
  commands.sendReorderCharacters(0, 1)
  commands.sendChangeSkillCommand()
  commands.sendSaveGameOptions(new Uint8Array(48))
  commands.sendSaveKeyBindings(new Uint8Array(160))
  commands.sendLoadingAck()
  commands.sendMailMulti('a', 0, [], '')
  commands.sendQueryMailRecipient('a')
  commands.sendGmCommand(0)
  commands.sendTelemetry(39)
  commands.sendTelemetry(41)
  commands.sendTelemetry(127)
  commands.sendTelemetry(133)
  commands.sendTelemetry(207)
  commands.sendTelemetry211()
  const sentIds = new Set(sent.map(s => s.id))
  const missing = [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2].filter(id => !sentIds.has(id))
  assert.deepEqual(missing, [], `缺未调用的发送方法: ${missing.join(',')}`)
  assert.equal(Object.keys(PRIORITY_P0).length + PRIORITY_P1.length + PRIORITY_P2.length, 112)
})

test('ProtocolRegistry 列出 112 条补齐命令，含 P0/P1/P2 分布', async () => {
  const { registry } = await import('../src/protocol/index')
  const list = registry.list()
  assert.equal(list.length, 112)
  assert.equal(registry.byPriority('P0').length, 46)
  assert.equal(registry.byPriority('P1').length, 54)
  assert.equal(registry.byPriority('P2').length, 12)
  assert.equal(registry.get(26)?.group, '社交')
  assert.equal(registry.get(26)?.priority, 'P0')
  assert.equal(registry.has(192), true)
  assert.equal(registry.has(1), false)
})

// ---- t35 RV-05：1:49 评分映射改为版本配置驱动（etc/ranksysteminfo.etc [rank grade]） ----
const PVF_RANK_TEXT = [
  '// etc/ranksysteminfo.etc（A12 默认表样例，与服务端 settlement.js loadRankConfig 同法解析）',
  '[rank grade]',
  '99 97 95 81 76 71 66 61   // 段位阈值，从高到低',
  '[dungeon clear time average]',
  '100 1 60000 60000 60000 60000 60000',
  '100 2 90000 90000 90000 90000 90000',
  '[dungeon clear time reduction bonus]',
  '30000 5',
  '50000 7',
].join('\n')

test('1:49 逐档映射（A12 默认表）：105/95/85/70/55/45/40/35 → 99/97/95/81/76/71/66/61，低于 35 → 30', () => {
  resetPlayResultRankConfig()
  assert.deepEqual([...A12_DEFAULT_RANK_GRADES], [99, 97, 95, 81, 76, 71, 66, 61])
  assert.deepEqual([...A12_RANK_CODES], [105, 95, 85, 70, 55, 45, 40, 35])
  const want: Array<[number, number]> = [[105, 99], [95, 97], [85, 95], [70, 81], [55, 76], [45, 71], [40, 66], [35, 61]]
  for (const [code, grade] of want) {
    assert.equal(enc.encodePlayResult(9000, code)[0], grade, `rankCode ${code}`)
    assert.equal(A12_CODE_TO_GRADE[code], grade)
  }
  // 低于最低档 / 非法 rankCode：发 30（服务端无 grade <= 30 → F 档 rankCode 30）
  assert.equal(enc.encodePlayResult(9000, 30)[0], 30)
  assert.equal(enc.encodePlayResult(9000, 0)[0], 30)
  assert.equal(enc.encodePlayResult(9000, 34)[0], 30)
  assert.equal(enc.encodePlayResult(9000, Number.NaN)[0], 30)
  // 0..100 仍是实时评分直接透传（PC 语义）
  assert.equal(enc.encodePlayResult(0, 85)[0], 0)
  assert.equal(enc.encodePlayResult(95, 105)[0], 95)
  assert.equal(enc.encodePlayResult(100, 85)[0], 100)
  assert.equal(enc.encodePlayResult(99.6, 85)[0], 100)
  // 负数 / >100 走 rankCode 映射
  assert.equal(enc.encodePlayResult(-5, 85)[0], 95)
  assert.equal(enc.encodePlayResult(Number.NaN, 35)[0], 61)
})

test('1:49 对拍：A12 默认表下 buildA12PlayResult 反推段位 = 本地 rankCode（无耗时奖励），有奖励时只升不降', () => {
  resetPlayResultRankConfig()
  const cfg = { grades: [...A12_DEFAULT_RANK_GRADES], averages: {}, bonuses: [] }
  for (const code of A12_RANK_CODES) {
    const sent = enc.encodePlayResult(8000, code)[0]
    const server = buildA12PlayResult(0, 0, sent, 0, cfg)
    assert.equal(server.rawScore, sent)
    assert.equal(server.rankCode, code, `rankCode ${code} → sent ${sent} → server ${server.rankCode}`)
    assert.equal(server.rankByte, sent)
  }
  // 本地 dungeonEngine.computedRankIdx 的阈值（8000/6000/4500/3000 → 105/95/85/70）逐值对拍
  for (const [raw, code] of [[8000, 105], [6000, 95], [4500, 85], [3000, 70]] as Array<[number, number]>) {
    const sent = enc.encodePlayResult(raw, code)[0]
    assert.equal(buildA12PlayResult(0, 0, sent, 0, cfg).rankCode, code, `computedRankIdx raw=${raw}`)
  }
  // F 档：发 30 → 服务端 rankByte 0 / rankCode 30
  const f = buildA12PlayResult(0, 0, enc.encodePlayResult(8000, 30)[0], 0, cfg)
  assert.equal(f.rankCode, 30)
  assert.equal(f.rankByte, 0)
  // 0..100 实时评分路径：发 95 → 服务端 i=2 → rankCode 85
  assert.equal(buildA12PlayResult(0, 0, enc.encodePlayResult(95, 85)[0], 0, cfg).rankCode, 85)

  // 带 PVF 耗时表与奖励：elapsed 10000 → saved 50000 → bonus 7（50000 <= saved）；段位只升不降
  const parsed = parseA12RankConfig(PVF_RANK_TEXT)
  assert.deepEqual(parsed.grades, [99, 97, 95, 81, 76, 71, 66, 61])
  assert.deepEqual(parsed.averages[100], [60000, 60000, 60000, 60000, 60000])
  assert.deepEqual(parsed.bonuses, [{ threshold: 30000, bonus: 5 }, { threshold: 50000, bonus: 7 }])
  const withBonus = buildA12PlayResult(100, 0, enc.encodePlayResult(3000, 55)[0], 10000, parsed)
  assert.equal(withBonus.timeBonus, 7)
  assert.equal(withBonus.rankCode, 70) // 76 + 7 = 83 ≥ 81 → 从 B(55) 升到 A(70)
  // elapsed 30000 → saved 30000 → bonus 5：95 + 5 = 100 → SSS(105)
  const up = buildA12PlayResult(100, 0, enc.encodePlayResult(4500, 85)[0], 30000, parsed)
  assert.equal(up.timeBonus, 5)
  assert.equal(up.rankCode, 105)
  // elapsed 60000 → saved 0 → bonus 0 → 段位与本地一致
  const same = buildA12PlayResult(100, 0, enc.encodePlayResult(4500, 85)[0], 60000, parsed)
  assert.equal(same.timeBonus, 0)
  assert.equal(same.rankCode, 85)
})

test('1:49 配置驱动：注入 PVF [rank grade] 表改变映射；不足 5 档/空表回退 A12 默认表', () => {
  try {
    const custom = parseA12RankConfig(PVF_RANK_TEXT.replace('99 97 95 81 76 71 66 61', '90 80 70 60 50 40 30 20'))
    setPlayResultRankConfig(custom)
    assert.deepEqual(getPlayResultRankGrades(), [90, 80, 70, 60, 50, 40, 30, 20])
    assert.deepEqual(enc.encodePlayResult(8000, 105), new Uint8Array([90]))
    assert.equal(enc.encodePlayResult(8000, 85)[0], 70)
    assert.equal(enc.encodePlayResult(8000, 55)[0], 50)
    assert.equal(enc.encodePlayResult(8000, 45)[0], 40)
    // 用注入表对拍：服务端反推段位仍 = 本地 rankCode
    for (const code of A12_RANK_CODES) {
      const sent = enc.encodePlayResult(8000, code)[0]
      const server = buildA12PlayResult(0, 0, sent, 0, { grades: getPlayResultRankGrades(), averages: {}, bonuses: [] })
      assert.equal(server.rankCode, code, `custom rankCode ${code}`)
    }
    // 不足 5 档 → 整表回退 A12 默认表（与服务端 grades.length >= 5 ? grades : DEFAULT_RANK_GRADES 一致）
    setPlayResultRankConfig({ grades: [80, 70, 60, 50], averages: {}, bonuses: [] })
    assert.deepEqual(getPlayResultRankGrades(), [99, 97, 95, 81, 76, 71, 66, 61])
    assert.equal(enc.encodePlayResult(8000, 105)[0], 99)
    // 空表 / null → 回退默认
    setPlayResultRankConfig(parseA12RankConfig('// no rank grade section'))
    assert.deepEqual(getPlayResultRankConfig().grades, [...A12_DEFAULT_RANK_GRADES])
    setPlayResultRankConfig(null)
    assert.equal(enc.encodePlayResult(8000, 105)[0], 99)
  } finally {
    resetPlayResultRankConfig()
  }
  // 默认情况下不会把外部表带回
  assert.deepEqual(getPlayResultRankGrades(), [...A12_DEFAULT_RANK_GRADES])
})

test('rankConfig.parseA12RankConfig：注释/分段/非法值处理与服务端 loadRankConfig 同口径', () => {
  const cfg = parseA12RankConfig([
    '[Rank Grade]',
    '100 90 // inline comment',
    '80 70 60 50 40',
    '[dungeon clear time average]',
    '200 2 1000 1000 1000 1000 1000 // party=2 不采集',
    '201 1 100 200 300 400 500',
    'bad 1 1 1 1 1 1',
    '[dungeon clear time reduction bonus]',
    '1000 3',
    '2000 999 // bonus > 255 非法，丢弃',
    'x 1',
  ].join('\r\n'))
  assert.deepEqual(cfg.grades, [100, 90, 80, 70, 60, 50, 40])
  assert.deepEqual(cfg.averages[201], [100, 200, 300, 400, 500])
  assert.equal(cfg.averages[200], undefined)
  assert.deepEqual(cfg.bonuses, [{ threshold: 1000, bonus: 3 }])
})
