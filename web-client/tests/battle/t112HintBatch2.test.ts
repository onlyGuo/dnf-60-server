// t112（t109 HINT-SYS-02/03/04、HINT-NPC-06/07、HINT-TIP-01/02/05）：提示体系第二批集成测试。
//  - 0:12 CHAT 分类：按 PVF `etc/chatsystem.etc` 的消息类型枚举与三页/tab 列表（0 NOTICE、1 PEER、2 PARTY、3 AREA、4 CHANNEL、5 PVP、
//    6 GUILD、7 BUDDY、8 MEMBER、10 PVP_TEAM、11 GM、12..15 MEGAPHONE*、16..30 SYSTEM_*、37 SYSTEM_WARAREA、38 HEART_CHAT2）分类到 sys/horn/chat(tab)。
//  - 0:130 onMegaphone → 喇叭栏（horn）；0:65 onWhisper → 悄悄话/公会/师徒 tab 或失败回执（系统栏）。
//  - NPC 菜单：passpad → 「设置二级密码」；标题用 `def.name`（npc/seria.npc name_1915=赛丽亚·克鲁敏）；「物品店」「商城」；按 PC state-11 顺序；去掉「取消」。
//  - Town Map 悬停多行 tooltip：`Lv1~Lv2` / 区域名 / PVF 副本名列表（worldmap/*.wdm [dungeon] → dungeon/*.dgn [name]）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t112HintBatch2.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CHAT_TABS,
  classifyChatMessage,
  describeWhisper,
  formatChatLine,
  formatMegaphoneLine,
  resolveChatSender,
} from '../../src/hints/chatHint.ts'
import {
  NPC_MENU_LABELS,
  NPC_PASSPAD_UNOPENED_TOAST,
  npcMenuTitle,
  orderNpcMenuItems,
} from '../../src/hints/npcMenu.ts'
import { buildWorldTooltipLines, formatWorldLevelLine, renderWorldTooltip } from '../../src/hints/worldTooltip.ts'

const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_PANELS = fs.readFileSync(fileURLToPath(new URL('../../src/pvfPanels.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_DISPATCH = fs.readFileSync(fileURLToPath(new URL('../../src/protocol/dispatch.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_CAS = fs.readFileSync(fileURLToPath(new URL('../../src/protocol/callbacks.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

test('T112-CHAT-ROUTE：0:12 分类按 chatsystem.etc：0/actorId 0 → 系统；11..15/38 → 喇叭；1→悄悄话；2→队伍；6→公会；8→师徒；3/4/5/7 → 普通', () => {
  // actorId===0 → 系统（GM noticeBody：u8 type 0 + u16 0）
  assert.equal(classifyChatMessage(5, 0).box, 'sys')
  assert.equal(classifyChatMessage(3, 0).box, 'sys')
  // type 0 NOTICE → 系统
  assert.equal(classifyChatMessage(0, 123).box, 'sys')
  // SYSTEM_* 16..30 / 37 → 系统（chatsystem 第 1 页）
  for (const t of [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 37]) {
    assert.equal(classifyChatMessage(t, 123).box, 'sys', `type ${t} 应进系统栏`)
  }
  // 11..15 / 38 → 喇叭（chatsystem 第 2 页；12=MEGAPHONE）
  for (const t of [11, 12, 13, 14, 15, 38]) {
    const r = classifyChatMessage(t, 123)
    assert.equal(r.box, 'horn', `type ${t} 应进喇叭栏`)
    assert.equal(r.tab, 0)
  }
  // 1 PEER → 悄悄话（tab 4）；2 PARTY → 队伍（1）；6 GUILD → 公会（2）；8 MEMBER → 师徒（3）
  assert.deepEqual({ box: classifyChatMessage(1, 123).box, tab: classifyChatMessage(1, 123).tab }, { box: 'chat', tab: CHAT_TABS.whisper })
  assert.equal(classifyChatMessage(2, 123).tab, CHAT_TABS.party)
  assert.equal(classifyChatMessage(6, 123).tab, CHAT_TABS.guild)
  assert.equal(classifyChatMessage(8, 123).tab, CHAT_TABS.member)
  // 3 AREA / 4 CHANNEL / 5 PVP / 7 BUDDY / 10 PVP_TEAM / 32 / 33 → 普通（tab 0）
  for (const t of [3, 4, 5, 7, 10, 32, 33]) {
    const r = classifyChatMessage(t, 123)
    assert.equal(r.box, 'chat', `type ${t} 进聊天区`)
    assert.equal(r.tab, CHAT_TABS.general, `type ${t} 进普通 tab`)
  }
  // 未知 type 保留通用聊天（不臆造归属）
  const u = classifyChatMessage(99, 123)
  assert.equal(u.box, 'chat')
  assert.equal(u.tab, CHAT_TABS.general)
  assert.ok(u.reason.includes('未知'))
  // 旧错误映射回归：3 区域 / 7 好友不再当喇叭；6 公会不再当系统
  assert.notEqual(classifyChatMessage(3, 123).box, 'horn')
  assert.notEqual(classifyChatMessage(7, 123).box, 'horn')
  assert.notEqual(classifyChatMessage(6, 123).box, 'sys')
  assert.equal(classifyChatMessage(6, 123).box, 'chat')
})

test('T112-CHAT-CALLBACKS：main.ts 注册 onMegaphone/onWhisper 并渲染；onChat 使用 classifyChatMessage；dispatch 0:65/0:130 已解码', () => {
  // 源码接线锚点（main.ts）
  assert.ok(SRC_MAIN.includes('const route = classifyChatMessage(msg.type, msg.actorId)'), 'onChat 走 chatsystem.etc 分类')
  assert.ok(SRC_MAIN.includes("if (route.box === 'sys') {"), 'sys 分支')
  assert.ok(SRC_MAIN.includes("} else if (route.box === 'horn') {"), 'horn 分支')
  assert.ok(SRC_MAIN.includes('onMegaphone: (m) => {'), 'main 注册 onMegaphone（0:130）')
  assert.ok(SRC_MAIN.includes('onWhisper: (m) => {'), 'main 注册 onWhisper（0:65）')
  assert.ok(SRC_MAIN.includes('formatMegaphoneLine(m.name, m.text)'), '喇叭文本用 formatMegaphoneLine')
  const hornIdx = SRC_MAIN.indexOf('onMegaphone: (m) => {')
  const hornBlock = SRC_MAIN.slice(hornIdx, hornIdx + 400)
  assert.ok(hornBlock.includes("box: 'horn'"), 'onMegaphone 写 horn 栏')
  assert.ok(hornBlock.includes('r: 1.0, g: 0.86, b: 0.32'), '沿用现有 horn 金色样式')
  const whisIdx = SRC_MAIN.indexOf('onWhisper: (m) => {')
  const whisBlock = SRC_MAIN.slice(whisIdx, whisIdx + 500)
  assert.ok(whisBlock.includes('const w = describeWhisper(m)'), 'onWhisper 用 describeWhisper')
  assert.ok(whisBlock.includes('this.chatLogs.push({ box: \'chat\', tab: w.tab'), '私聊进对应 tab')
  assert.ok(whisBlock.includes('this.pushSystemMsg(w.text, 0.96, 0.82, 0.45)'), '失败回执进系统栏')
  // 协议层既有解码（未改）
  assert.ok(SRC_DISPATCH.includes('case 65: cb.onWhisper?.(decodeWhisper(r)); return true'), 'dispatch 0:65 → onWhisper')
  assert.ok(SRC_DISPATCH.includes('case 130: cb.onMegaphone?.(decodeMegaphone(r)); return true'), 'dispatch 0:130 → onMegaphone')
  assert.ok(SRC_CAS.includes('onWhisper?: (msg: WhisperMessage) => void'))
  assert.ok(SRC_CAS.includes('onMegaphone?: (msg: MegaphoneMessage) => void'))
})

test('T112-WHISPER：0:65 {type,error,name,text}：送达按类型进 tab；error 1 不在线 / 77 被拉黑 → 系统栏；格式 `名字 : 文本`', () => {
  // 送达：type 1/33 → 悄悄话；6 → 公会；8 → 师徒
  const w1 = describeWhisper({ type: 1, error: 0, name: '甲', text: '你好' })
  assert.equal(w1.box, 'chat')
  assert.equal(w1.tab, CHAT_TABS.whisper)
  assert.equal(w1.text, '甲 : 你好')
  const w33 = describeWhisper({ type: 33, error: 0, name: '乙', text: 'hi' })
  assert.equal(w33.box, 'chat')
  assert.equal(w33.tab, CHAT_TABS.whisper)
  const w6 = describeWhisper({ type: 6, error: 0, name: '丙', text: '公会消息' })
  assert.equal(w6.box, 'chat')
  assert.equal(w6.tab, CHAT_TABS.guild)
  assert.equal(w6.text, '丙 : 公会消息')
  const w8 = describeWhisper({ type: 8, error: 0, name: '丁', text: '师徒消息' })
  assert.equal(w8.tab, CHAT_TABS.member)
  // 失败回执（social.js privateChat：自己收到 {type, 1 不在线 | 77 被拉黑, 收件人名, 文本}）
  const e1 = describeWhisper({ type: 1, error: 1, name: '甲', text: 'hi' })
  assert.equal(e1.box, 'sys')
  assert.ok(e1.text.includes('不在线'), 'error 1 → 不在线')
  const e77 = describeWhisper({ type: 1, error: 77, name: '甲', text: 'hi' })
  assert.equal(e77.box, 'sys')
  assert.ok(e77.text.includes('屏蔽'), 'error 77 → 被屏蔽')
  const eOther = describeWhisper({ type: 6, error: 5, name: '甲', text: 'hi' })
  assert.equal(eOther.box, 'sys')
  assert.ok(eOther.text.includes('错误码 5'))
  // 发送者/行格式工具
  assert.equal(formatChatLine('甲', 'hi'), '甲 : hi')
  assert.equal(formatMegaphoneLine('甲', '公告'), '甲 : 公告')
  assert.equal(resolveChatSender(7, 7, '自己', undefined), '自己')
  assert.equal(resolveChatSender(8, 7, '自己', '乙'), '乙')
  assert.equal(resolveChatSender(9, 7, '自己', undefined), '玩家#9')
  assert.equal(resolveChatSender(0, 7, '自己', undefined), '系统')
})

test('T112-NPC-MENU：标题用 def.name（赛丽亚·克鲁敏）、项名「物品店」「商城」「设置二级密码」、PC 顺序、无「取消」', () => {
  assert.equal(npcMenuTitle({ name: '赛丽亚·克鲁敏', fieldName: '赛丽亚' }), '赛丽亚·克鲁敏')
  assert.equal(npcMenuTitle({ name: '', fieldName: '赛丽亚' }), '赛丽亚')
  assert.equal(npcMenuTitle({ name: '   ', fieldName: '' }), '')
  assert.equal(NPC_MENU_LABELS.talk, '对话')
  assert.equal(NPC_MENU_LABELS.itemShop, '物品店')
  assert.equal(NPC_MENU_LABELS.cashShop, '商城')
  assert.equal(NPC_MENU_LABELS.learnSkill, '学习技能')
  assert.equal(NPC_MENU_LABELS.quest, '任务')
  assert.equal(NPC_MENU_LABELS.passpad, '设置二级密码')
  assert.ok(NPC_PASSPAD_UNOPENED_TOAST.includes('尚未开放'))
  // PC t97 state-11 顺序：对话 / 物品店 / 学习技能 / 任务 / 商城 / 设置二级密码
  const seria = [
    { id: 'npc_quest', label: '任务' },
    { id: 'npc_talk', label: '对话' },
    { id: 'npc_shop:15', label: '物品店' },
    { id: 'gmenu:cashshop', label: '商城' },
    { id: 'npc_passpad', label: '设置二级密码' },
    { id: 'npc_learn_skill', label: '学习技能' },
  ]
  const ordered = orderNpcMenuItems(seria).map((x) => x.label)
  assert.deepEqual(ordered, ['对话', '物品店', '学习技能', '任务', '商城', '设置二级密码'])
  // 同权重保持原相对顺序；不修改入参
  const extra = [
    { id: 'npc_role:公会管理', label: '公会管理' },
    { id: 'npc_role:副职业 (附魔师)', label: '副职业 (附魔师)' },
  ]
  assert.deepEqual(orderNpcMenuItems([...seria, ...extra]).slice(4), [
    { id: 'npc_role:公会管理', label: '公会管理' },
    { id: 'npc_role:副职业 (附魔师)', label: '副职业 (附魔师)' },
    { id: 'gmenu:cashshop', label: '商城' },
    { id: 'npc_passpad', label: '设置二级密码' },
  ])
  assert.equal(seria[0].id, 'npc_quest', 'orderNpcMenuItems 不修改入参')
  // main.ts 源码锚点
  assert.ok(SRC_MAIN.includes('case \'passpad\':'), 'buildNpcMenuItems 有 passpad 分支（PVF [passpad] 0）')
  assert.ok(SRC_MAIN.includes('pushItem(\'npc_passpad\', NPC_MENU_LABELS.passpad)'), 'pushItem 设置二级密码')
  assert.ok(SRC_MAIN.includes('const title = npcMenuTitle(def)'), '菜单标题用 def.name（npcMenuTitle）')
  assert.ok(SRC_MAIN.includes('this.drawDnfWindowBox(x, y, w, h, title)'), '标题窗口绘制用 title')
  assert.ok(SRC_MAIN.includes('return orderNpcMenuItems(items)'), '按 PC 截图顺序排序')
  assert.ok(SRC_MAIN.includes('if (id === \'npc_passpad\' && this.popupNpc) {'), 'executeButton 处理 npc_passpad（占位）')
  assert.ok(SRC_MAIN.includes('this.showToast(NPC_PASSPAD_UNOPENED_TOAST, 160)'), '占位提示「尚未开放」')
  // 旧文案/多余项已移除
  assert.equal(SRC_MAIN.includes('装扮 / 商城'), false, '旧「装扮 / 商城」文案已移除')
  assert.equal(SRC_MAIN.includes("pushItem('npc_close', '取消')"), false, '菜单不再加「取消」项（PC state-11 无）')
  const menuStart = SRC_MAIN.indexOf('private buildNpcMenuItems(def: NpcDef)')
  const menuEnd = SRC_MAIN.indexOf('private renderNpcPopupMenu()', menuStart)
  const menuBlock = SRC_MAIN.slice(menuStart, menuEnd)
  assert.equal(menuBlock.includes("'商店'"), false, '旧「商店」文案已移除（改物品店）')
  assert.ok(menuBlock.includes('NPC_MENU_LABELS.itemShop'), '物品店文案来自 NPC_MENU_LABELS')
  assert.ok(menuBlock.includes('NPC_MENU_LABELS.cashShop'), '商城文案来自 NPC_MENU_LABELS')
})

test('T112-TOOLTIP：Town Map 悬停多行 = Lv 行 + 区域名 + 副本名（PVF；去重）；pvfPanels 发 world 请求；main 渲染多行', () => {
  assert.equal(formatWorldLevelLine(1, 2), 'Lv1~Lv2')
  assert.equal(formatWorldLevelLine(16, 28), 'Lv16~Lv28')
  assert.equal(formatWorldLevelLine(5, 5), 'Lv5')
  // 真实 PVF：world 1 = granfloris1.wdm [dungeon] 1,2,1500,1501 → 洛兰 / 洛兰深处 / 比尔马克帝国试验场 / 悲鸣洞穴
  // 区域名（既有 WORLD_AREA_NAMES[1]='洛兰'）与首个副本名重复 → 只输出一次（PC 截图「洛兰」只出现一次）
  const lines = buildWorldTooltipLines(1, 2, '洛兰', ['洛兰', '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴'])
  assert.deepEqual(lines, ['Lv1~Lv2', '洛兰', '洛兰深处', '比尔马克帝国试验场', '悲鸣洞穴'])
  // 缺副本数据时保留等级行 + 地区名（不造副本名）
  assert.deepEqual(buildWorldTooltipLines(4, 17, '格兰之森', []), ['Lv4~Lv17', '格兰之森'])
  // 去重保序
  assert.deepEqual(buildWorldTooltipLines(1, 2, 'A', ['B', 'B', 'C', '']), ['Lv1~Lv2', 'A', 'B', 'C'])
  // pvfPanels：world 悬停发 kind 'world'（不再是旧 pill「推荐 Lv.」）；副本名来自 worldmap/dungeon PVF 加载
  assert.ok(SRC_PANELS.includes("kind: 'world',"), '世界标记悬停发 world 多行请求')
  assert.ok(SRC_PANELS.includes('buildWorldTooltipLines(wm.minLv, wm.maxLv, wName, dungeonNames)'), '行由 buildWorldTooltipLines 构造')
  assert.ok(SRC_PANELS.includes('this.ensureWorldTooltipDungeonNames(wm.worldId)'), '异步加载世界副本名')
  assert.ok(SRC_PANELS.includes('this.catalog.loadWorldMap(worldId)'), '副本列表来自 worldmap/*.wdm（PVF）')
  assert.ok(SRC_PANELS.includes('this.catalog.loadDungeonDef(did)'), '副本名来自 dungeon/*.dgn [name]（PVF）')
  assert.equal(SRC_PANELS.includes('推荐 Lv.'), false, '旧单行「推荐 Lv.」文案已移除')
  // main.ts：ActiveHoverTooltip 支持 world；renderActiveTooltip 调 renderWorldTooltip
  assert.ok(SRC_MAIN.includes("| { kind: 'world'; x: number; y: number; lines: string[] }"), 'ActiveHoverTooltip 增加 world 多行类型')
  assert.ok(SRC_MAIN.includes("if (tip.kind === 'world') {"), 'renderActiveTooltip 处理 world')
  assert.ok(SRC_MAIN.includes('renderWorldTooltip(this.renderer, this.text, tip.x, tip.y, tip.lines)'), '调用多行 tooltip 渲染')
  // renderWorldTooltip：假 renderer/text 验证多行绘制（1 矩形 + N 行文字）
  const rects: number[][] = []
  const texts: string[] = []
  const fakeR: any = {
    drawRect: (...a: number[]) => rects.push(a),
    drawOutline: () => undefined,
  }
  const fakeT: any = {
    measureWidth: (s: string) => s.length * 8,
    drawText: (s: string) => texts.push(s),
  }
  renderWorldTooltip(fakeR, fakeT, 100, 80, lines)
  assert.equal(rects.length, 1, '一个黑底框')
  assert.deepEqual(texts, lines, '逐行绘制 5 行')
  texts.length = 0
  rects.length = 0
  renderWorldTooltip(fakeR, fakeT, 100, 80, [])
  assert.equal(rects.length, 0, '空行不绘制')
  assert.equal(texts.length, 0)
})
