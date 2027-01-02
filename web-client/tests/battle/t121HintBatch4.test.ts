// t121（提示体系第四批，t109）：任务面板文案/计数/徽章 + NPC 任务气泡 + 飘字 kind 解耦 + 系统调试句删除 + 通用错误码表。
//  - questHud.ts 纯逻辑：PC t97 state-05 实测文案（进行中的任务 (Q)、徽章 主线/已完成/重复/普通 无方括号、已接取任务区）；
//    buildNpcQuestBubble（inProgress → turnIn → null；PVF conditionMsg；空/空白不显示）。
//  - systemMessages.ts：STARTUP_SYSTEM_MESSAGES 不含调试句（PVF 引擎就绪/OPFS 命中）；pvfReadyDiagText 只进 console.info。
//  - dungeonEngine floatingDmgStyle：gold/item 独立 kind；缺省 kind 与旧 crit/isHeal/isElectro 规则一致；0:39 拾取推送 kind。
//  - genericErrors.ts（可选 HINT-ERR-06）：已知码可读中文无后缀、未知码保底带错误码、overrides 覆盖。
//  - main.ts / pvfPanels.ts / dungeonEngine.ts 源码锚点。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t121HintBatch4.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine, floatingDmgStyle } from '../../src/dungeonEngine.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'
import {
  NPC_QUEST_BUBBLE_RANGE,
  QUEST_PANEL_TEXTS,
  buildNpcQuestBubble,
  questAcceptedSectionText,
  questBadgeFor,
  questGradeBadge,
  questPanelEmptyText,
  questPanelHeaderText,
  questPanelWindowTitle,
} from '../../src/hints/questHud.ts'
import {
  STARTUP_SYSTEM_MESSAGES,
  goToMapSystemText,
  pvfReadyDiagText,
  unreadMailSystemText,
} from '../../src/hints/systemMessages.ts'
import {
  GENERIC_ERROR_BASE,
  GENERIC_ERROR_CODES,
  genericErrorText,
  setGenericErrorOverrides,
} from '../../src/hints/genericErrors.ts'
import { PvfPanelsManager, formatQuestGradeBadge } from '../../src/pvfPanels.ts'

const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_PANELS = fs.readFileSync(fileURLToPath(new URL('../../src/pvfPanels.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

/* ============================== HINT-QUEST-02：任务面板显示层 ============================== */

test('t121 questHud：徽章文案按 PC state-05 实测（主线/已完成/重复/普通，无方括号）；可交付→已完成', () => {
  assert.deepEqual(questGradeBadge('[epic]', '[item]', '与赛丽亚的初次见面').tag, '主线')
  assert.deepEqual(questGradeBadge('[repeat]', '[item]', '铜牌升级').tag, '重复')
  assert.deepEqual(questGradeBadge('[daily]', '[item]', '每日').tag, '重复')
  assert.deepEqual(questGradeBadge('[normal]', '[item]', '普通任务').tag, '普通')
  assert.deepEqual(questGradeBadge('[common unique]', '[item]', '铁匠林纳斯').tag, '普通')
  // 既有自造徽章保留（PC 未实测）但不再带方括号
  assert.deepEqual(questGradeBadge('[grow]', '[item]', '转职').tag, '转职')
  assert.deepEqual(questGradeBadge('[awakening]', '[item]', '觉醒').tag, '觉醒')
  for (const q of [
    { grade: '[epic]', rewardType: '[item]', name: 'x' },
    { grade: '[repeat]', rewardType: '[item]', name: 'x' },
    { grade: '[normal]', rewardType: '[item]', name: 'x' },
  ]) {
    const b = questGradeBadge(q.grade, q.rewardType, q.name)
    assert.ok(!b.tag.includes('[') && !b.tag.includes(']'), `徽章无方括号：${b.tag}`)
    assert.ok(b.r >= 0 && b.r <= 1 && b.g >= 0 && b.g <= 1 && b.b >= 0 && b.b <= 1, '颜色分量在 [0,1]')
  }
  // 可交付（ready）→「已完成」徽章（PC 第二行）；未 ready → 按 grade
  const q = { grade: '[epic]', rewardType: '[item]', name: '任务名' }
  assert.equal(questBadgeFor(q, true).tag, '已完成')
  assert.equal(questBadgeFor(q, false).tag, '主线')
  // pvfPanels.formatQuestGradeBadge 已委托（旧 [主线]/[重复] 移除）
  assert.equal(formatQuestGradeBadge({ grade: '[epic]', rewardType: '[item]', name: 'x' } as any).tag, '主线')
  assert.ok(!SRC_PANELS.includes("'[主线]'") && !SRC_PANELS.includes("'[重复]'"), '旧带方括号徽章已移除')
})

test('t121 questHud：窗口标题「进行中的任务 (Q)」/ NPC 过滤标题；分区计数 (N)、空态、底部「已接取任务」', () => {
  assert.equal(QUEST_PANEL_TEXTS.windowTitleActive, '进行中的任务 (Q)')
  assert.equal(questPanelWindowTitle(null), '进行中的任务 (Q)', 'PC state-05 实测标题（Q=快捷键提示）')
  assert.equal(questPanelWindowTitle(''), '进行中的任务 (Q)')
  assert.equal(questPanelWindowTitle('赛丽亚'), '任务 · 赛丽亚', '按 NPC 过滤时保留旧标题')
  assert.equal(questPanelHeaderText(0, 0), '进行中的任务 (0)')
  assert.equal(questPanelHeaderText(0, 3), '进行中的任务 (3)')
  assert.equal(questPanelHeaderText(1, 2), '可接受的任务 (2)')
  assert.equal(questPanelHeaderText(0, -5), '进行中的任务 (0)', '负数归 0')
  assert.equal(questPanelHeaderText(1, Number.NaN), '可接受的任务 (0)')
  assert.equal(questPanelEmptyText(0), '暂无进行中的任务')
  assert.equal(questPanelEmptyText(1), '暂无可接受的任务')
  assert.equal(questAcceptedSectionText(0), '已接取任务 (0)')
  assert.equal(questAcceptedSectionText(4), '已接取任务 (4)')
  assert.equal(QUEST_PANEL_TEXTS.acceptedSection, '已接取任务')
  // 旧自造标题/空态已不在 pvfPanels 源码
  for (const old of ['执行中的任务目录', '可接受的任务目录', '暂无执行中的任务', '暂无可接受的新任务']) {
    assert.ok(!SRC_PANELS.includes(old), `旧目录/空态文案已移除：${old}`)
  }
})

test('t121 pvfPanels 源码锚点：任务面板 标题/计数/徽章/头像/复选框/已接取区 与 resolveWorldTooltipAreaLine', () => {
  assert.ok(SRC_PANELS.includes('const title = questPanelWindowTitle(npcFilterDef ? npcFilterDef.fieldName : null)'), '窗口标题走 questPanelWindowTitle')
  assert.ok(SRC_PANELS.includes('questPanelHeaderText(this.questTab, quests.length)'), '分区标题带计数')
  assert.ok(SRC_PANELS.includes('questPanelEmptyText(this.questTab)'), '空态走 questPanelEmptyText')
  assert.ok(SRC_PANELS.includes('const badge = questBadgeFor(q, !!prog?.ready)'), '条目徽章：ready→已完成')
  assert.ok(SRC_PANELS.includes("this.text.drawText(badge.tag, lx + 6 + tagW / 2, ry + 6,"), '徽章独立绘制')
  assert.ok(SRC_PANELS.includes('if (npcDef?.bigFace) {'), '条目 NPC 头像（bigFace）')
  assert.ok(SRC_PANELS.includes('this.drawFrame(npcDef.bigFace.img, npcDef.bigFace.frame, nameX, ry + 2, false, 18, 18)'), '头像 18x18 绘制')
  assert.ok(SRC_PANELS.includes('r.drawOutline(lx + 190, ry + 5, 13, 13, 0.55, 0.52, 0.36, 0.95, 1)'), '右端复选框')
  assert.ok(SRC_PANELS.includes('questAcceptedSectionText(ctx.activeQuestSlots.size)'), '底部「已接取任务」区')
  // 不再使用旧 [完成] 文本绘制（条件详情里的说明文案不算）
  assert.ok(!SRC_PANELS.includes("this.text.drawText('[完成]'"), '旧 [完成] 文本已移除（改用「已完成」徽章）')
  assert.ok(!SRC_PANELS.includes('WORLD_AREA_NAMES['), '不再直接索引旧硬编码区域名表')
})

/* ============================== HINT-QUEST-04：NPC 任务气泡 ============================== */

const QUEST_EPIC = { id: 1016, name: '与赛丽亚的初次见面', grade: '[common unique]', rewardType: '[item]', conditionMsg: '找赛丽亚谈谈。', solveMsg: '要不是你……' }
const QUEST_REPEAT = { id: 7, name: '铜牌升级', grade: '[repeat]', rewardType: '[item]', conditionMsg: '  ', solveMsg: '' }

test('t121 buildNpcQuestBubble：进行中优先取 conditionMsg（PC 实测「找赛丽亚谈谈。」）；无任务/空文本不显示', () => {
  assert.equal(NPC_QUEST_BUBBLE_RANGE, 95, '与既有交互距离一致')
  const b = buildNpcQuestBubble({ inProgress: [QUEST_EPIC], turnIn: [] })
  assert.ok(b)
  assert.equal(b!.text, '找赛丽亚谈谈。', 'PVF conditionMsg（quest 1016 真实值 trimmed）')
  assert.equal(b!.questId, 1016)
  assert.equal(b!.questName, '与赛丽亚的初次见面')
  assert.equal(b!.gradeTag, '普通')
  assert.equal(b!.from, 'in-progress')
  // 第一条 conditionMsg 为空 → 取下一条；进行中全空 → 可交付 turnIn 的 conditionMsg
  const b2 = buildNpcQuestBubble({ inProgress: [QUEST_REPEAT, QUEST_EPIC] })
  assert.equal(b2!.questId, 1016)
  assert.equal(b2!.from, 'in-progress')
  const b3 = buildNpcQuestBubble({ inProgress: [QUEST_REPEAT], turnIn: [{ ...QUEST_EPIC, id: 9 }] })
  assert.equal(b3!.questId, 9)
  assert.equal(b3!.from, 'turn-in')
  // 无任务 / 都无 conditionMsg → null（不臆造）
  assert.equal(buildNpcQuestBubble({}), null)
  assert.equal(buildNpcQuestBubble({ inProgress: [], turnIn: [] }), null)
  assert.equal(buildNpcQuestBubble({ inProgress: [{ ...QUEST_EPIC, conditionMsg: '   ' }] }), null)
  assert.equal(buildNpcQuestBubble({ inProgress: [QUEST_REPEAT], turnIn: [] }), null)
})

test('t121 buildNpcQuestBubble：conditionMsg 空白折叠为单行（多行/制表/全角空格保留原字面）；纯函数不改入参', () => {
  const q = { ...QUEST_EPIC, conditionMsg: '  找赛丽亚\n\t谈谈。  然后  再来。 ' }
  const b = buildNpcQuestBubble({ inProgress: [q] })
  assert.equal(b!.text, '找赛丽亚 谈谈。 然后 再来。')
  const arr = [q]
  buildNpcQuestBubble({ inProgress: arr })
  assert.equal(arr.length, 1)
  assert.equal(arr[0].conditionMsg, q.conditionMsg, '不修改入参对象')
})

test('t121 main.ts 源码锚点：NPC 气泡——靠近距离/取 getNpcQuestStatus 的 inProgress+turnIn/非对话态/绘制方法', () => {
  assert.ok(SRC_MAIN.includes("import { NPC_QUEST_BUBBLE_RANGE, buildNpcQuestBubble } from './hints/questHud.ts'"), '导入气泡纯逻辑')
  assert.ok(SRC_MAIN.includes('if (!this.dialogNpc && Math.hypot(npc.x - this.selfX, npc.y - this.selfY) <= NPC_QUEST_BUBBLE_RANGE) {'), '靠近（≤95）且非对话态才显示')
  assert.ok(SRC_MAIN.includes('const bubble = buildNpcQuestBubble({ inProgress: qStatus.inProgress, turnIn: qStatus.turnIn })'), '输入来自既有 getNpcQuestStatus')
  assert.ok(SRC_MAIN.includes('if (bubble) this.renderNpcQuestBubble(sx, labelY, bubble.text)'), '有文本才画气泡')
  assert.ok(SRC_MAIN.includes('private renderNpcQuestBubble(sx: number, labelY: number, text: string): void {'), '存在气泡绘制方法')
  assert.ok(SRC_MAIN.includes('const wrapped = this.text.wrapLines(text, 180, 11, false).slice(0, 3)'), 'PVF 文本按宽换行（≤3 行）')
  // 气泡渲染位于 renderSingleNpc 内（NPC 名字/任务图标之后）
  const singleStart = SRC_MAIN.indexOf('private renderSingleNpc(npc: MapNpcPlacement, cx: number, cy: number): void {')
  const singleEnd = SRC_MAIN.indexOf('private renderNpcQuestBubble(sx: number, labelY: number, text: string): void {')
  const singleBody = SRC_MAIN.slice(singleStart, singleEnd)
  assert.ok(singleBody.includes('buildNpcQuestBubble({ inProgress: qStatus.inProgress, turnIn: qStatus.turnIn })'), '在 renderSingleNpc 内接入')
  assert.ok(singleBody.indexOf('this.drawImgFrame(UI_IMGS.questNpcIcon, 23') < singleBody.indexOf('buildNpcQuestBubble('), '气泡在任务图标绘制之后')
})

/* ============================== HINT-SYS-01：系统消息清理 ============================== */

test('t121 systemMessages：启动公告表保留必要提示、不含调试句；辅助文案格式', () => {
  assert.equal(STARTUP_SYSTEM_MESSAGES.length, 2)
  assert.deepEqual(STARTUP_SYSTEM_MESSAGES.map((m) => m.text), ['经验值加成', '暂时关闭金币寄售系统。'])
  for (const m of STARTUP_SYSTEM_MESSAGES) {
    assert.ok(!/PVF 引擎就绪|OPFS 命中/.test(m.text), '启动公告不含调试句')
    assert.ok(m.r >= 0 && m.r <= 1 && m.g >= 0 && m.g <= 1 && m.b >= 0 && m.b <= 1)
  }
  assert.equal(unreadMailSystemText(3), '您有 3 封未读新邮件，可在邮件箱查收')
  assert.equal(unreadMailSystemText(-1), '您有 0 封未读新邮件，可在邮件箱查收')
  assert.equal(goToMapSystemText('赫顿玛尔'), '已前往 [赫顿玛尔]')
  assert.equal(goToMapSystemText(' 赫顿玛尔 '), '已前往 [赫顿玛尔]')
  assert.equal(pvfReadyDiagText(1234, 5), 'PVF 引擎就绪：1,234 条目 (OPFS 命中 5 次)')
  assert.equal(pvfReadyDiagText(Number.NaN, -3), 'PVF 引擎就绪：0 条目 (OPFS 命中 0 次)')
})

test('t121 main.ts 源码锚点：启动公告走表；调试句改 console.info 不再 pushSystemMsg；未读邮件/前往地图走表', () => {
  const boot = SRC_MAIN.slice(SRC_MAIN.indexOf("this.pushSystemMsg('经验值加成')") >= 0 ? SRC_MAIN.indexOf("this.pushSystemMsg('经验值加成')") : SRC_MAIN.indexOf('for (const m of STARTUP_SYSTEM_MESSAGES)'), SRC_MAIN.indexOf('this.loadingOverlay.classList.add(\'hidden\')', SRC_MAIN.indexOf('for (const m of STARTUP_SYSTEM_MESSAGES)')))
  assert.ok(SRC_MAIN.includes('for (const m of STARTUP_SYSTEM_MESSAGES) this.pushSystemMsg(m.text, m.r, m.g, m.b)'), '启动公告循环入系统栏')
  assert.ok(SRC_MAIN.includes('console.info(`[t121] ${pvfReadyDiagText(this.res.pvfEntryCount, this.res.stats.cacheHits)}`)'), '调试句仅 console.info')
  // 调试句不再作为系统栏文本：启动块内不能出现 pushSystemMsg( 带 PVF 引擎就绪/OPFS 命中
  assert.ok(!/pushSystemMsg\([^)]*PVF 引擎就绪/.test(SRC_MAIN), 'PVF 引擎就绪不再进 pushSystemMsg')
  assert.ok(!/pushSystemMsg\([^)]*OPFS 命中/.test(SRC_MAIN), 'OPFS 命中不再进 pushSystemMsg')
  // 保留必要显示（经验值加成）；启动硬编码 '经验值加成' 直接 pushSystemMsg 已移除（改走表）
  assert.ok(!SRC_MAIN.includes("this.pushSystemMsg('经验值加成')"), '启动硬编码已迁入表')
  assert.ok(STARTUP_SYSTEM_MESSAGES.some((m) => m.text === '经验值加成'), '经验值加成仍显示（表内）')
  assert.ok(SRC_MAIN.includes('if (cnt > 0) this.pushSystemMsg(unreadMailSystemText(cnt), 0.55, 0.92, 1.0)'), '未读邮件提示走表')
  assert.ok(SRC_MAIN.includes('this.pushSystemMsg(goToMapSystemText(dstMap.mapName))'), '已前往提示走表')
  // 引导/启动块仍保留
  assert.ok(SRC_MAIN.includes('for (const m of STARTUP_SYSTEM_MESSAGES)'))
  void boot
})

/* ============================== HINT-GAIN-01/02：飘字 kind 解耦 ============================== */

test('t121 floatingDmgStyle：gold/item 独立样式（沿用既有颜色）；heal/crit/damage；缺省 kind 与旧规则一致', () => {
  // 新 kind 语义独立（不再读 crit/isHeal）
  assert.deepEqual(floatingDmgStyle({ kind: 'gold', crit: false }), { size: 15, r: 1.0, g: 0.84, b: 0.18 })
  assert.deepEqual(floatingDmgStyle({ kind: 'gold', crit: true, isHeal: true }), { size: 15, r: 1.0, g: 0.84, b: 0.18 }, 'gold 优先于旧通道')
  assert.deepEqual(floatingDmgStyle({ kind: 'item', crit: true, isHeal: true }), { size: 13, r: 0.42, g: 1.0, b: 0.62 })
  assert.deepEqual(floatingDmgStyle({ kind: 'item' }), { size: 13, r: 0.42, g: 1.0, b: 0.62 })
  assert.deepEqual(floatingDmgStyle({ kind: 'heal' }), { size: 13, r: 0.42, g: 1.0, b: 0.62 })
  assert.deepEqual(floatingDmgStyle({ kind: 'crit' }), { size: 15, r: 1.0, g: 0.84, b: 0.18 })
  assert.deepEqual(floatingDmgStyle({ kind: 'damage' }), { size: 13, r: 0.98, g: 0.95, b: 0.78 })
  // 缺省 kind：旧规则（isElectro → isHeal → crit → 普通）
  assert.deepEqual(floatingDmgStyle({ crit: true }), { size: 15, r: 1.0, g: 0.84, b: 0.18 }, '暴击伤害不变')
  assert.deepEqual(floatingDmgStyle({ crit: false, isHeal: true }), { size: 13, r: 0.42, g: 1.0, b: 0.62 }, '治疗不变')
  assert.deepEqual(floatingDmgStyle({ crit: false, isElectro: true }), { size: 13, r: 0.55, g: 0.94, b: 1.0 }, '感电不变')
  assert.deepEqual(floatingDmgStyle({ crit: true, isElectro: true }), { size: 15, r: 0.55, g: 0.94, b: 1.0 }, '感电优先于暴击（旧规则）')
  assert.deepEqual(floatingDmgStyle({ crit: false }), { size: 13, r: 0.98, g: 0.95, b: 0.78 }, '普通伤害不变')
  assert.deepEqual(floatingDmgStyle({}), { size: 13, r: 0.98, g: 0.95, b: 0.78 })
})

test('t121 引擎 0:39：金币飘字 kind=gold（+N 金币）、获得物品 kind=item（获得 [name]）；沿用位置/时长；旧字段保留兼容', () => {
  const origWarn = console.warn
  console.warn = () => {}
  try {
    const tooltip: any = { peekItem: () => ({ name: '测试物品' }) }
    const engine = new PvfDungeonEngine({} as any, {} as any, {} as any, {} as any, tooltip, {} as any, {} as any, DEFAULT_PHYSICS_PROFILE) as any
    engine.drops = [
      { objId: 1, itemId: 0, count: 1, x: 100, y: 120, z: 0, vz: 0, pickedSent: true },
      { objId: 2, itemId: 1001, count: 1, x: 140, y: 120, z: 0, vz: 0, pickedSent: true },
    ]
    engine.onItemPickedUpPacket(1, true, 500)
    engine.onItemPickedUpPacket(2, false, 0)
    assert.equal(engine.dmgTexts.length, 2)
    const gold = engine.dmgTexts[0]
    assert.equal(gold.text, '+500 金币')
    assert.equal(gold.kind, 'gold', '金币用语义 kind（不再借 crit 通道）')
    assert.equal(gold.lifeMs, 950, '时长不变')
    assert.equal(gold.y, 120 - 24, '位置不变')
    const item = engine.dmgTexts[1]
    assert.equal(item.text, '获得 [测试物品]')
    assert.equal(item.kind, 'item', '获得物品用语义 kind（不再借 isHeal 通道）')
    assert.equal(item.lifeMs, 1100)
    assert.equal(item.y, 120 - 28)
    // 兼容字段保留（旧测试/读码可继续读）
    assert.equal(gold.crit, true)
    assert.equal(item.isHeal, true)
    // 样式来自 kind
    assert.deepEqual(floatingDmgStyle(gold), { size: 15, r: 1.0, g: 0.84, b: 0.18 })
    assert.deepEqual(floatingDmgStyle(item), { size: 13, r: 0.42, g: 1.0, b: 0.62 })
    // 治疗飘字仍走旧通道（t62 的 filter isHeal 语义不变）
    engine.pushHealFloatText(120, 0)
    const heal = engine.dmgTexts[2]
    assert.equal(heal.isHeal, true)
    assert.equal(heal.kind, undefined, '治疗飘字未强制 kind（旧行为）')
    assert.equal(heal.text, '+120 HP')
  } finally {
    console.warn = origWarn
  }
})

test('t121 dungeonEngine.ts 源码锚点：kind 推送与渲染统一走 floatingDmgStyle', () => {
  assert.ok(SRC_ENGINE.includes("export type FloatingDmgKind = 'gold' | 'item' | 'damage' | 'heal' | 'crit'"), '导出 kind 类型')
  assert.ok(SRC_ENGINE.includes('export function floatingDmgStyle('), '导出纯样式函数')
  assert.ok(SRC_ENGINE.includes("kind: 'gold'"), '金币推送 kind')
  assert.ok(SRC_ENGINE.includes("kind: 'item'"), '物品推送 kind')
  assert.ok(SRC_ENGINE.includes('const st = floatingDmgStyle(dt)'), '渲染用 floatingDmgStyle')
  assert.ok(SRC_ENGINE.includes('size: st.size,') && SRC_ENGINE.includes('r: st.r,') && SRC_ENGINE.includes('g: st.g,') && SRC_ENGINE.includes('b: st.b,'), '渲染按样式输出')
  // 旧内联三色只保留在 floatingDmgStyle 的「缺省 kind 回退旧规则」分支里（1 处）；渲染循环改用 st.*
  const legacyTriplet = 'r: dt.isElectro ? 0.55 : dt.isHeal ? 0.42 : dt.crit ? 1.0 : 0.98'
  assert.equal(SRC_ENGINE.split(legacyTriplet).length - 1, 1, '旧三色仅在 floatingDmgStyle 缺省分支出现一次')
  const styleFnStart = SRC_ENGINE.indexOf('export function floatingDmgStyle(')
  const styleFnEnd = SRC_ENGINE.indexOf('\n}', SRC_ENGINE.indexOf('// 缺省 kind：旧规则', styleFnStart))
  assert.ok(styleFnStart >= 0 && SRC_ENGINE.indexOf(legacyTriplet) > styleFnStart && SRC_ENGINE.indexOf(legacyTriplet) < styleFnEnd, '旧三色位于 floatingDmgStyle 内')
})

/* ============================== HINT-ERR-06/07（可选）：通用错误码表 ============================== */

test('t121 genericErrors：已知码可读中文（无「（错误码」）；未知码保底保留错误码；未知 kind → null', () => {
  assert.equal(genericErrorText('learn-skill', 18), '等级、前置技能或技能等级上限不满足')
  assert.equal(genericErrorText('learn-skill', 21), '技能参数无效，无法学习该技能')
  assert.equal(genericErrorText('learn-skill', 22), '技能点（SP）不足，无法学习该技能')
  assert.equal(genericErrorText('quest-finish', 19), '任务尚未满足完成条件')
  assert.equal(genericErrorText('upgrade', 10), '金币不足，无法强化')
  assert.equal(genericErrorText('upgrade', 7), '背包空间不足，无法接收破碎产物')
  assert.equal(genericErrorText('disjoint', 23), '该物品不可分解')
  assert.equal(genericErrorText('mail-send', 19), '收件人不存在，无法发送邮件')
  assert.equal(genericErrorText('mail-send', 7), '不能给自己发送邮件')
  assert.equal(genericErrorText('mail-send', 23), '该物品不可邮寄')
  assert.equal(genericErrorText('mail-send', 10), '金币不足，无法支付邮费')
  for (const [kind, code] of Object.entries(GENERIC_ERROR_CODES)) {
    const [k, c] = kind.split(':')
    const t = genericErrorText(k, Number(c))
    assert.ok(t && !t.includes('（错误码'), `${kind} 已知码无后缀`)
  }
  // 未知码保底带错误码；非有限错误码按 0
  assert.equal(genericErrorText('learn-skill', 99), '学习技能失败（错误码 99）')
  assert.equal(genericErrorText('quest-finish', 5), '任务尚未满足完成条件（错误码 5）')
  assert.equal(genericErrorText('upgrade', 42), '强化失败（错误码 42）')
  assert.equal(genericErrorText('mail-send', Number.NaN), '发送邮件失败（错误码 0）')
  assert.equal(genericErrorText('char-create', 18), '创建失败（错误码 18）', '18 的专门提示在 main.ts 保留，不在表内')
  assert.equal(genericErrorText('no-such-kind', 1), null)
  assert.ok(Object.keys(GENERIC_ERROR_BASE).length >= 6)
})

test('t121 genericErrors：overrides（profile hintErrors）kind:code 优先、kind 回退；空串不生效；可重置', () => {
  try {
    setGenericErrorOverrides(null)
    assert.equal(genericErrorText('upgrade', 10), '金币不足，无法强化')
    setGenericErrorOverrides({ 'upgrade:10': '（自定义）金币不足', upgrade: '（自定义）强化失败', 'mail-send': '（自定义）发信失败' })
    assert.equal(genericErrorText('upgrade', 10), '（自定义）金币不足', 'kind:code 优先')
    assert.equal(genericErrorText('upgrade', 99), '（自定义）强化失败', 'kind 回退（覆盖未知码）')
    assert.equal(genericErrorText('mail-send', 17), '（自定义）发信失败')
    assert.equal(genericErrorText('learn-skill', 18), '等级、前置技能或技能等级上限不满足', '未覆盖的 kind 走默认')
    setGenericErrorOverrides({ upgrade: '   ' })
    assert.equal(genericErrorText('upgrade', 99), '强化失败（错误码 99）', '空串不生效')
    setGenericErrorOverrides(null)
    assert.equal(genericErrorText('upgrade', 99), '强化失败（错误码 99）', '重置后回默认')
  } finally {
    setGenericErrorOverrides(null)
  }
})

test('t121 main.ts 源码锚点：剩余直出改走 genericErrorText；overrides 注入；6 类 kind 已接入', () => {
  assert.ok(SRC_MAIN.includes('setGenericErrorOverrides(overrides)'), 'loadHintTexts 注入 overrides')
  assert.ok(SRC_MAIN.includes("genericErrorText('char-create', code)"), '创建角色')
  assert.ok(SRC_MAIN.includes("genericErrorText('learn-skill', res.error)"), '学习技能')
  assert.ok(SRC_MAIN.includes("genericErrorText('quest-finish', res.error)"), '任务完成')
  assert.ok(SRC_MAIN.includes("genericErrorText('upgrade', res.error)"), '强化')
  assert.ok(SRC_MAIN.includes("genericErrorText('disjoint', res.error)"), '分解')
  assert.ok(SRC_MAIN.includes("genericErrorText('mail-send', err)"), '发送邮件')
  // 旧直出内联文案已替换（保留未知码保底 fallback 的 `?? ...（错误码` 形式）
  assert.ok(!SRC_MAIN.includes('`学习技能失败 (错误码 ${res.error})`'), '学习技能旧直出已移除')
  assert.ok(!SRC_MAIN.includes('`任务尚未满足完成条件 (错误码 ${res.error})`'), '任务完成旧直出已移除')
  assert.ok(!SRC_MAIN.includes('`强化失败 (错误码 ${res.error})`'), '强化旧直出已移除')
  assert.ok(!SRC_MAIN.includes('`分解失败 (错误码 ${res.error})`'), '分解旧直出已移除')
  assert.ok(!SRC_MAIN.includes('`发送邮件失败 (错误码 ${err}，请检查收件人名称与手续费)`'), '邮件旧直出已移除')
  // 既有 errorText 映射不回退（t110/t116 保留）
  assert.ok(SRC_MAIN.includes('buyItemText(false, res.error)'), '购买仍走 errorText')
  assert.ok(SRC_MAIN.includes('sellItemText(false, res.error)'), '出售仍走 errorText')
  assert.ok(SRC_MAIN.includes('compoundText(false, res.error)'), '生产仍走 errorText')
  assert.ok(SRC_MAIN.includes('dungeonEnterText(false, err)'), '进入地下城仍走 errorText')
})

/* ============================== 区域名 PVF 化（真实读取路径） ============================== */

test('t121 PvfPanelsManager.ensureWorldAreaName（真实方法）：getPvfStrings(15,[key]) 命中缓存 PVF 名；未命中缓存 null；不重复请求', async () => {
  const calls: Array<[number, string[]]> = []
  const fakeCatalog: any = {
    getPvfStrings: async (table: number, keys: string[]) => {
      calls.push([table, keys])
      const m = new Map<string, string | null>()
      for (const k of keys) m.set(k, k === 'name_3805' ? ' 格兰之森 ' : null)
      return m
    },
  }
  const api: any = Object.create(PvfPanelsManager.prototype)
  api.worldAreaNames = new Map<number, string | null>()
  api.worldAreaNamesLoading = new Set<number>()
  api.catalog = fakeCatalog
  assert.equal(api.peekWorldAreaName(1), null, '未加载 → null')
  api.ensureWorldAreaName(1)
  api.ensureWorldAreaName(1) // 进行中不重复
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(calls, [[15, ['name_3805']]], '表 15 + 纯 key（与 wdm [name] 一致）')
  assert.equal(api.peekWorldAreaName(1), '格兰之森', '命中并 trim')
  // 未命中键（world 3 → name_18155 在 fake 中返回 null）
  api.ensureWorldAreaName(3)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(api.peekWorldAreaName(3), null, '未命中缓存 null')
  assert.deepEqual(calls[1], [15, ['name_18155']])
  // 未知 worldId：不请求
  api.ensureWorldAreaName(999)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(calls.length, 2, '未知 worldId 不发请求')
  assert.equal(api.peekWorldAreaName(999), null)
})
