// t116（t109 HINT-NPC-03/04）：任务态 NPC 对话脚本 + 长文本分页测试。
//  - 真实数据：tests/data-pvf/fixtures/t116/ 从 game-files/ch12/Script.pvf 导出（CP949/GBK 解码）：
//      * sq.qst.txt = quest/seria/sq.qst（任务 1016，`[npc index] 2` / `[complete npc index] 2` / `[type] [meet npc]`）；
//      * quest-chn-subset.str.txt = Quest/Quest.chn.str 中 name_1915 / solve_message_11105 / condition_message_11100 等行。
//    用 PvfCatalog.loadQuest(1016) 走真实解析（resolveStrLinks 模拟 worker 的字符串链接解析）。
//  - 纯逻辑（src/hints/npcDialog.ts）：turnIn → 任务名标题 + solveMsg；inProgress → 任务名 + conditionMsg；
//    无任务 → dialogs / questSpeech / 空占位；customText 原样；分页（每页 5 行、不截断）；光标推进（翻页 → 下一条 → done）。
//  - main.ts 源码锚点：buildNpcDialogScriptFor / npcDialogPageCounts / advanceNpcDialog / renderNpcDialogWindow。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t116NpcDialog.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'
import { parseStringTable, resolveStrLinks } from '../../src/data-pvf/pvfString.ts'
import {
  NPC_DIALOG_EMPTY_TEXT,
  NPC_DIALOG_LINES_PER_PAGE,
  NPC_DIALOG_MORE_HINT,
  NPC_DIALOG_NEXT_HINT,
  NPC_DIALOG_TEXT_WIDTH,
  advanceDialogCursor,
  buildNpcDialogScript,
  dialogCursorCounter,
  dialogCursorHint,
  initialDialogCursor,
  paginateDialogLines,
  type NpcDialogQuestInfo,
} from '../../src/hints/npcDialog.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/t116/' + name, import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

const QUEST_CHN = parseStringTable(FIX('quest-chn-subset.str.txt'))
const QST_RAW = FIX('sq.qst.txt')
const QST_RESOLVED = resolveStrLinks(QST_RAW, (t, k) => (t === 11 ? QUEST_CHN.get(k) : undefined))

async function loadQuest1016(): Promise<any> {
  const res: any = {
    readLst: async (_p: string) => new Map<number, string>([[1016, 'quest/seria/sq.qst']]),
    readPvfText: async (_p: string, _resolve?: boolean) => QST_RESOLVED,
    readPvfTexts: async (paths: string[]) => new Map(paths.map((p) => [p, QST_RESOLVED])),
  }
  const cat = new PvfCatalog(res)
  return await cat.loadQuest(1016)
}

function toInfo(q: any): NpcDialogQuestInfo {
  return { id: q.id, name: q.name, solveMsg: q.solveMsg, conditionMsg: q.conditionMsg, dependMsg: q.dependMsg }
}

test('t116 真实 PVF 任务 1016（quest/seria/sq.qst + Quest.chn.str）：name/solveMsg/conditionMsg 来自 PVF 原文', async () => {
  // 先验证夹具与 .str 原文（GBK 解码后的真实中文）
  assert.equal(QUEST_CHN.get('name_1915'), '与赛丽亚的初次见面')
  assert.equal(QUEST_CHN.get('solve_message_11105'), '要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。')
  // parseStringTable 逐行解析时 trim 两侧空白（PVF 原文 key>    找赛丽亚谈谈。 前有 4 个空格）
  assert.equal(QUEST_CHN.get('condition_message_11100'), '找赛丽亚谈谈。')
  assert.ok(QST_RAW.includes('[npc index] 2') && QST_RAW.includes('[complete npc index] 2'), '任务 1016 的交接 NPC 都是 2（赛丽亚）')
  const q = await loadQuest1016()
  assert.ok(q, 'loadQuest(1016) 应返回定义')
  assert.equal(q.id, 1016)
  assert.equal(q.path, 'quest/seria/sq.qst')
  assert.equal(q.name, '与赛丽亚的初次见面', '任务名（quest.chn.str name_1915）')
  assert.equal(q.startNpc, 2)
  assert.equal(q.completeNpc, 2)
  assert.equal(q.questType, '[meet npc]')
  assert.equal(q.solveMsg, '要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。', 'solveMsg 来自 solve_message_11105（t97 state-05 观测文本）')
  assert.equal(q.conditionMsg, '找赛丽亚谈谈。', 'conditionMsg 来自 condition_message_11100（原值前有 4 个空格；readMsg → unquote → trim 去掉前导空白）')
})

test('t116 任务态对话（turnIn）：可交付任务 → 标题=任务名，文本=solveMsg，source=quest-solve，questId=1016', async () => {
  const q = await loadQuest1016()
  const def = {
    dialogs: [{ text: '您好！ 我叫赛丽亚。' }, { text: '今天也是美好的一天。' }],
    questSpeech: '愿阿拉德的微风指引您的旅途。',
    name: '赛丽亚·克鲁敏',
  }
  const s = buildNpcDialogScript(def, { turnIn: [toInfo(q)] })
  assert.equal(s.title, '与赛丽亚的初次见面', '标题为任务名（PC t97 state-05「与赛丽亚的初次见面」）')
  assert.deepEqual(s.entries, ['要不是你， 我早就被哥布林……这是我亲手为你准备的一点小礼物， 请你收下。'], 'solveMsg 原文，单条')
  assert.equal(s.source, 'quest-solve')
  assert.equal(s.questId, 1016)
  // turnIn 优先于 inProgress（同一 NPC 同时有可交付与进行中任务时）
  const s2 = buildNpcDialogScript(def, { turnIn: [toInfo(q)], inProgress: [toInfo(q)] })
  assert.equal(s2.source, 'quest-solve')
  assert.equal(s2.questId, 1016)
})

test('t116 任务态对话（inProgress）：进行中任务 → 标题=任务名，文本=conditionMsg，source=quest-progress', async () => {
  const q = await loadQuest1016()
  const def = { dialogs: [{ text: 'dialogs 文本' }], questSpeech: 'questSpeech 文本', name: '赛丽亚·克鲁敏' }
  const s = buildNpcDialogScript(def, { inProgress: [toInfo(q)] })
  assert.equal(s.title, '与赛丽亚的初次见面')
  assert.deepEqual(s.entries, ['找赛丽亚谈谈。'], 'conditionMsg 优先于 dialogs/questSpeech')
  assert.equal(s.source, 'quest-progress')
  assert.equal(s.questId, 1016)
})

test('t116 任务态文本缺失时的回退：solveMsg/conditionMsg 为空 → questSpeech → dialogs[0] → 空占位（不臆造）', () => {
  const baseQuest = { id: 7, name: '任务七', solveMsg: '', conditionMsg: '', dependMsg: '' }
  const withAll = { dialogs: [{ text: 'dialogs 第一句' }, { text: 'dialogs 第二句' }], questSpeech: 'questSpeech 文本' }
  const emptyBoth = { dialogs: [], questSpeech: '' }
  // turnIn：solveMsg 空 → questSpeech
  assert.deepEqual(buildNpcDialogScript(withAll, { turnIn: [baseQuest] }).entries, ['questSpeech 文本'])
  // turnIn：solveMsg 与 questSpeech 都空 → dialogs[0]
  assert.deepEqual(buildNpcDialogScript({ dialogs: withAll.dialogs, questSpeech: '' }, { turnIn: [baseQuest] }).entries, ['dialogs 第一句'])
  // turnIn：全空 → 明示占位
  const e1 = buildNpcDialogScript(emptyBoth, { turnIn: [baseQuest] })
  assert.deepEqual(e1.entries, [NPC_DIALOG_EMPTY_TEXT])
  assert.equal(e1.title, '任务七', '标题仍为任务名')
  // inProgress：conditionMsg 空 → questSpeech
  const prog = { ...baseQuest, solveMsg: '不该用的 solveMsg' }
  assert.deepEqual(buildNpcDialogScript(withAll, { inProgress: [prog] }).entries, ['questSpeech 文本'])
  assert.deepEqual(buildNpcDialogScript(emptyBoth, { inProgress: [prog] }).entries, [NPC_DIALOG_EMPTY_TEXT])
  // 任务名为空 → title null（不显示「/ 」）
  const noName = { ...baseQuest, name: '   ', conditionMsg: '条件文本' }
  assert.equal(buildNpcDialogScript(emptyBoth, { inProgress: [noName] }).title, null)
})

test('t116 无任务对话：dialogs 多句依次显示（保留现状）；dialogs 空 → questSpeech；全空 → 「（无对话文本）」', () => {
  const def = {
    dialogs: [{ text: '您好！ 我叫赛丽亚。' }, { text: '   ' }, { text: '今天也是美好的一天。' }],
    questSpeech: 'questSpeech 文本',
  }
  const s = buildNpcDialogScript(def)
  assert.equal(s.title, null, '无任务 → 不显示任务名（标题仍为 NPC 名 + 好感度标签）')
  assert.deepEqual(s.entries, ['您好！ 我叫赛丽亚。', '今天也是美好的一天。'], 'dialogs 全部文本；空文本项被过滤')
  assert.equal(s.source, 'dialogs')
  assert.equal(s.questId, null)
  // dialogs 为空 → questSpeech
  const s2 = buildNpcDialogScript({ dialogs: [], questSpeech: 'questSpeech 文本' })
  assert.deepEqual(s2.entries, ['questSpeech 文本'])
  assert.equal(s2.source, 'quest-speech')
  assert.equal(s2.title, null)
  // 全空 → 明示占位（旧的自造问候语已删除）
  const s3 = buildNpcDialogScript({ dialogs: [], questSpeech: '  ' })
  assert.deepEqual(s3.entries, ['（无对话文本）'])
  assert.equal(s3.source, 'none')
  assert.equal(NPC_DIALOG_EMPTY_TEXT, '（无对话文本）')
  // dialogs 优先于 questSpeech
  assert.equal(buildNpcDialogScript({ dialogs: [{ text: 'd1' }], questSpeech: 'q1' }).source, 'dialogs')
  // 空 dialogs 项不算文本
  assert.equal(buildNpcDialogScript({ dialogs: [{ text: '  ' }], questSpeech: '' }).source, 'none')
})

test('t116 customText（抽奖机占位等）：原样单条、无任务标题、source=custom；前后空白被裁剪', () => {
  const def = { dialogs: [{ text: 'd1' }], questSpeech: 'q1', name: '某 NPC' }
  const s = buildNpcDialogScript(def, { customText: '该功能尚未开放，敬请期待。', turnIn: [{ id: 1, name: '任务', solveMsg: 'solve', conditionMsg: '' }] })
  assert.equal(s.title, null)
  assert.deepEqual(s.entries, ['该功能尚未开放，敬请期待。'])
  assert.equal(s.source, 'custom')
  assert.equal(s.questId, null)
  assert.deepEqual(buildNpcDialogScript(def, { customText: '  前后空白  ' }).entries, ['前后空白'])
  // 仅空白 customText 视为未传 → 回落到普通对话
  assert.equal(buildNpcDialogScript(def, { customText: '   ' }).source, 'dialogs')
})

test('t116 paginateDialogLines：每页 ≤5 行、超过则分页、不截断（拼接等于原行）；空行数组 = 1 空页；非法 pagesize 归 1', () => {
  assert.equal(NPC_DIALOG_LINES_PER_PAGE, 5)
  assert.equal(NPC_DIALOG_TEXT_WIDTH, 562)
  // 12 行 → 5 + 5 + 2（3 页）
  const lines12 = Array.from({ length: 12 }, (_, i) => `line-${i}`)
  const pages = paginateDialogLines(lines12)
  assert.equal(pages.length, 3, '12 行 → 3 页（旧实现 Math.min(5, lines.length) 会丢 7 行）')
  assert.deepEqual(pages.map((p) => p.length), [5, 5, 2])
  assert.deepEqual(pages.flat(), lines12, '所有行都被保留（不截断、不丢行）')
  // 正好 5 行 / 6 行 / 1 行
  assert.equal(paginateDialogLines(lines12.slice(0, 5)).length, 1)
  assert.deepEqual(paginateDialogLines(lines12.slice(0, 6)).map((p) => p.length), [5, 1])
  assert.deepEqual(paginateDialogLines(['only']), [['only']])
  // 空行数组 → [[]]（渲染空页，不崩）
  assert.deepEqual(paginateDialogLines([]), [[]])
  // 自定义每页行数
  assert.deepEqual(paginateDialogLines(lines12, 2).map((p) => p.length), [2, 2, 2, 2, 2, 2])
  // 非法每页行数：0/负 → 至少 1；小数向下取整
  assert.equal(paginateDialogLines(lines12, 0).length, 12)
  assert.equal(paginateDialogLines(lines12, -3).length, 12)
  assert.deepEqual(paginateDialogLines(lines12.slice(0, 5), 2.9).map((p) => p.length), [2, 2, 1])
  // 每页都不超过 linesPerPage
  for (const p of paginateDialogLines(lines12)) assert.ok(p.length <= NPC_DIALOG_LINES_PER_PAGE)
})

test('t116 advanceDialogCursor / dialogCursorHint / dialogCursorCounter：翻页 → 下一条 → done（多处翻页）', () => {
  assert.deepEqual(initialDialogCursor(), { entryIdx: 0, pageIdx: 0 })
  // 条目 0 有 3 页，条目 1 有 2 页
  const counts = [3, 2]
  let cur = initialDialogCursor()
  assert.equal(dialogCursorHint(cur, counts), NPC_DIALOG_MORE_HINT, '第 1 页还有下一页 → Space 下一页')
  assert.equal(dialogCursorCounter(cur, counts), '(1/3)')
  // 第 1 页 → 第 2 页
  let r = advanceDialogCursor(cur, counts)
  assert.equal(r.done, false)
  assert.deepEqual(r.cursor, { entryIdx: 0, pageIdx: 1 })
  cur = r.cursor
  assert.equal(dialogCursorHint(cur, counts), NPC_DIALOG_MORE_HINT)
  assert.equal(dialogCursorCounter(cur, counts), '(2/3)')
  // 第 2 页 → 第 3 页
  r = advanceDialogCursor(cur, counts)
  assert.equal(r.done, false)
  assert.deepEqual(r.cursor, { entryIdx: 0, pageIdx: 2 })
  cur = r.cursor
  assert.equal(dialogCursorHint(cur, counts), NPC_DIALOG_NEXT_HINT, '条目 0 末页但还有下一条 → Space 继续')
  assert.equal(dialogCursorCounter(cur, counts), '(3/3)')
  // 条目 0 末页 → 条目 1 第 1 页
  r = advanceDialogCursor(cur, counts)
  assert.equal(r.done, false)
  assert.deepEqual(r.cursor, { entryIdx: 1, pageIdx: 0 })
  cur = r.cursor
  assert.equal(dialogCursorHint(cur, counts), NPC_DIALOG_MORE_HINT)
  assert.equal(dialogCursorCounter(cur, counts), '(1/2)')
  // 条目 1 第 1 页 → 第 2 页
  r = advanceDialogCursor(cur, counts)
  assert.equal(r.done, false)
  assert.deepEqual(r.cursor, { entryIdx: 1, pageIdx: 1 })
  cur = r.cursor
  assert.equal(dialogCursorHint(cur, counts), null, '最后一条末页 → 无提示')
  assert.equal(dialogCursorCounter(cur, counts), '(2/2)')
  // 最后一条末页再推进 → done（调用方关闭对话）
  r = advanceDialogCursor(cur, counts)
  assert.equal(r.done, true)
  // 单条单页：无提示，一次推进即 done
  const one = [1]
  assert.equal(dialogCursorHint(initialDialogCursor(), one), null)
  assert.equal(advanceDialogCursor(initialDialogCursor(), one).done, true)
  // 多条各 1 页：Space 继续 → 下一条 → done
  const two = [1, 1]
  assert.equal(dialogCursorHint({ entryIdx: 0, pageIdx: 0 }, two), NPC_DIALOG_NEXT_HINT)
  const r2 = advanceDialogCursor({ entryIdx: 0, pageIdx: 0 }, two)
  assert.deepEqual(r2.cursor, { entryIdx: 1, pageIdx: 0 })
  assert.equal(advanceDialogCursor(r2.cursor, two).done, true)
  // 缺失页数按 1 页处理（不崩、不越界）
  assert.equal(dialogCursorHint({ entryIdx: 0, pageIdx: 0 }, []), null)
  assert.equal(dialogCursorCounter({ entryIdx: 0, pageIdx: 0 }, []), '(1/1)')
  assert.equal(advanceDialogCursor({ entryIdx: 0, pageIdx: 0 }, []).done, true)
})

test('t116 main.ts 源码锚点：任务态脚本接入 getNpcQuestStatus → buildNpcDialogScript；分页光标驱动推进与渲染', () => {
  // 1) 构建脚本：从 panels.getNpcQuestStatus（turnIn/inProgress）取真实任务定义，转 NpcDialogQuestInfo 后走纯函数
  assert.ok(SRC_MAIN.includes('private buildNpcDialogScriptFor(def: NpcDef, customText?: string): NpcDialogScript {'), '存在 buildNpcDialogScriptFor')
  assert.ok(SRC_MAIN.includes('this.panels.getNpcQuestStatus(def.id, this.activeQuestSlots, this.acceptableQuests, this.bagItems)'), '任务状态来自 getNpcQuestStatus（既有任务数据，不新增状态机）')
  assert.ok(SRC_MAIN.includes('turnIn = qSt.turnIn.map(toInfo)') && SRC_MAIN.includes('inProgress = qSt.inProgress.map(toInfo)'), 'turnIn/inProgress 传入脚本构建')
  assert.ok(SRC_MAIN.includes('return buildNpcDialogScript(def, { turnIn, inProgress, customText })'), '调用纯函数 buildNpcDialogScript')
  // 2) 打开对话：记录脚本 + 光标
  const openIdx = SRC_MAIN.indexOf('private openNpcDialog(def: NpcDef, customText?: string): void {')
  const openBody = SRC_MAIN.slice(openIdx, openIdx + 600)
  assert.ok(openBody.includes('const script = this.buildNpcDialogScriptFor(def, customText)'), 'openNpcDialog 构建任务态脚本')
  assert.ok(openBody.includes('script, cursor: initialDialogCursor()'), '对话状态携带 script + 光标')
  // 3) 推进：先翻页，再下一条，done → 播 farewell 并关闭；页数按 wrapLines + paginateDialogLines 计算（不再 Math.min 截断）
  const advIdx = SRC_MAIN.indexOf('private advanceNpcDialog(): void {')
  const advBody = SRC_MAIN.slice(advIdx, SRC_MAIN.indexOf('\n  }\n', advIdx) + 5)
  assert.ok(advBody.includes('const pageCounts = this.npcDialogPageCounts(script)'), '按脚本计算每条页数')
  assert.ok(advBody.includes('const res = advanceDialogCursor(cur, pageCounts)'), '纯函数推进光标')
  assert.ok(advBody.includes('if (res.done) {'), 'done → 关闭')
  assert.ok(advBody.includes('this.dialogNpc.dialogIdx = res.cursor.entryIdx'), 'dialogIdx 镜像当前条目索引')
  assert.ok(advBody.includes('if (!script || this.dialogNpc.customText) {'), '无脚本/customText 保持一次关闭')
  const cntIdx = SRC_MAIN.indexOf('private npcDialogPageCounts(script: NpcDialogScript): number[] {')
  const cntBody = SRC_MAIN.slice(cntIdx, SRC_MAIN.indexOf('\n  }\n', cntIdx) + 5)
  assert.ok(cntBody.includes('this.text.wrapLines(entry, NPC_DIALOG_TEXT_WIDTH, 12, false)'), 'wrapLines 实际换行（宽度 562）')
  assert.ok(cntBody.includes('paginateDialogLines(lines, NPC_DIALOG_LINES_PER_PAGE).length'), '按每页 5 行分页求页数')
  // 4) 渲染：任务名标题 / 无任务态好感度标签 / 只画当前页行 / 提示与页码
  const winIdx = SRC_MAIN.indexOf('private renderNpcDialogWindow(): void {')
  const winBody = SRC_MAIN.slice(winIdx, winIdx + 3600)
  assert.ok(winBody.includes('const script = this.dialogNpc.script ?? buildNpcDialogScript(def, { customText })'), '渲染取脚本（回退纯函数）')
  assert.ok(winBody.includes('script.title ? `') && winBody.includes('${npcName} / ${script.title}'), '任务态标题「NPC 名 / 任务名」')
  assert.ok(winBody.includes('if (!script.title && def.hasFavor) {'), '无任务标题时才显示「好感度：」标签')
  assert.ok(winBody.includes('const pages = paginateDialogLines(lines, NPC_DIALOG_LINES_PER_PAGE)'), '渲染分页')
  assert.ok(winBody.includes('const pageLines = pages[pageIdx] ?? []'), '只取当前页')
  assert.ok(winBody.includes('for (let i = 0; i < pageLines.length; i++) {'), '逐行绘制当前页（≤5 行）')
  assert.ok(winBody.includes('const hint = dialogCursorHint(cur, pageCounts)'), '提示来自 dialogCursorHint')
  assert.ok(winBody.includes('if (hint && !customText) {'), '有下一页/下一条且非 customText 才显示提示')
  assert.ok(winBody.includes('dialogCursorCounter(cur, pageCounts)'), '显示页码')
  assert.ok(winBody.includes('${dialogCursorCounter(cur, pageCounts)} ${hint}'), '页码 + 提示')
  // 5) 旧实现已移除
  const winCode = winBody
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n')
  assert.ok(!winCode.includes('Math.min(5, lines.length)'), '不再硬截断 5 行（HINT-NPC-04；仅注释中提及旧写法）')
  assert.ok(!SRC_MAIN.includes('def.dialogs[dialogIdx]?.text'), '不再直读 def.dialogs[dialogIdx]（改为 script.entries 分页）')
  assert.ok(!SRC_MAIN.includes('愿阿拉德的微风指引您的旅途'), '旧的自造问候语 fallback 已删除')
})
