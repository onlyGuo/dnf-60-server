// t110（t96 §5 / t97 §6 / t109）：提示体系第一批集成测试。
//  - PvfCatalog.getPvfString：按 string.lst 表号 + key 读 `.str`（真实夹具），命中返回原文；缺键 null + warnOnce（只警告一次）。
//  - 赛丽亚 NPC 对话文本核对：getNpc(2) 的 name/fieldName/dialogs/questSpeech 经 worker resolveStringLinks 后来自
//    npc/Seria.npc + npc/npc.chn.str（表 8）；验证现有对话文本已来自 PVF（非自造）。
//  - main.ts 源码接线锚点：loadHintTexts() 读 tutorial_text_6 / game_server_msg_133；城镇分支调 renderTownGuideBar；
//    executeButton 处理 guide_bar_close；errorText 新映射函数被回调使用。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t110HintBatch1.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'
import { parseStringTable, resolveStrLinks } from '../../src/data-pvf/pvfString.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/t110/' + name, import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')
const SRC_WORKER = fs.readFileSync(fileURLToPath(new URL('../../src/pvfWorker.ts', import.meta.url)), 'utf8')
const SRC_RES = fs.readFileSync(fileURLToPath(new URL('../../src/resourceManager.ts', import.meta.url)), 'utf8')
const SRC_CAT = fs.readFileSync(fileURLToPath(new URL('../../src/pvfCatalog.ts', import.meta.url)), 'utf8')

const ETC = parseStringTable(FIX('etc-chn-subset.str.txt'))
const NPC = parseStringTable(FIX('npc-chn-subset.str.txt'))

function makeStrCatalog(): any {
  const res: any = {
    readPvfStrings: async (_table: number, keys: string[]) => {
      const m = new Map<string, string | null>()
      for (const k of keys) m.set(k, ETC.get(k) ?? null)
      return m
    },
  }
  return new PvfCatalog(res)
}

test('t110 PvfCatalog.getPvfString：tutorial_text_6 / game_server_msg_133 命中真实原文；缺键 → null + warnOnce（只一次）', async () => {
  const cat = makeStrCatalog()
  assert.equal(await cat.getPvfString(4, 'tutorial_text_6'), '请点击赛丽亚完成任务， 并接受奖励。')
  assert.equal(await cat.getPvfString(4, 'tutorial_text_7'), '请与林纳斯对话。')
  assert.ok((await cat.getPvfString(4, 'game_server_msg_133'))?.includes('物品栏空间不足！'))
  assert.equal(await cat.getPvfString(4, 'no_such_key_xyz'), null, '查不到 key → null')
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => warns.push(a.map(String).join(' '))
  try {
    const cat2 = makeStrCatalog()
    assert.equal(await cat2.getPvfString(8, 'dialog_Ser_All_1'), null, 'table 8 不在 fake 的 etc 表 → null')
    assert.equal(await cat2.getPvfString(8, 'dialog_Ser_All_1'), null, '再次查询仍 null')
    assert.equal(await cat2.getPvfString(8, 'dialog_Ser_All_2'), null, '另一个 key')
    const t110w = warns.filter((w) => w.includes('[t110]'))
    assert.equal(t110w.length, 2, '每个缺失 key 只 warnOnce 一次（同一个 key 两次查询 → 1 条）')
    assert.ok(t110w[0].includes('table=8') && t110w[0].includes('dialog_Ser_All_1'))
    assert.ok(t110w[1].includes('dialog_Ser_All_2'))
  } finally {
    console.warn = origWarn
  }
})

test('t110 PvfCatalog.getPvfStrings：批量查询同表（缺失键为 null）', async () => {
  const cat = makeStrCatalog()
  const m = await cat.getPvfStrings(4, ['tutorial_text_6', 'nope'])
  assert.equal(m.get('tutorial_text_6'), '请点击赛丽亚完成任务， 并接受奖励。')
  assert.equal(m.get('nope'), null)
})

test('t110 赛丽亚 NPC 对话文本核对：getNpc(2) 的 name/dialogs/questSpeech 来自 npc/Seria.npc + npc/npc.chn.str（表 8）', async () => {
  const seriaRaw = FIX('seria.npc.raw.txt')
  // 模拟 worker resolveStringLinks（读取 npc.chn.str 表 8 后解析 `<8::key>`；`<npc::2>` 是说话人标记，保留给 parseNpc 处理）
  const resolved = resolveStrLinks(seriaRaw, (t, k) => (t === 8 ? NPC.get(k) : undefined))
  assert.ok(resolved.includes('赛丽亚·克鲁敏') && resolved.includes('您好！ 我叫赛丽亚。'))
  assert.ok(!resolved.includes('<8::dialog_Ser_All_1>'), '表 8 引用已被解析')
  const res: any = { readPvfText: async (_p: string, _resolve?: boolean) => resolved }
  const cat: any = new PvfCatalog(res)
  cat.npcPaths.set(2, 'npc/seria.npc')
  const def = await cat.getNpc(2)
  assert.ok(def, 'getNpc(2) 返回 NPC 定义')
  assert.equal(def!.name, '赛丽亚·克鲁敏', '[name] <8::name_1915> 解析为真实中文名')
  assert.equal(def!.fieldName, '赛丽亚', '[field name] <8::field_name_3540>')
  assert.equal(def!.hasFavor, true, '[favorable relationship] 存在 → 对话框显示好感度标签')
  assert.ok(def!.dialogs.length >= 2, `dialogs 来自 [dialog] 的 <8::dialog_Ser_*>（实际 ${def!.dialogs.length} 条）`)
  assert.ok(def!.dialogs[0].text.startsWith('您好！ 我叫赛丽亚。'), `第 1 条为 PVF 问候对话（实际：${def!.dialogs[0].text.slice(0, 30)}）`)
  assert.ok(!def!.dialogs[0].text.includes('<npc::'), '说话人标签 <npc::N> 已剥离')
  assert.ok(def!.dialogs[0].text.includes('那些有困难的冒险家'), '文案来自 npc/npc.chn.str（真实 PVF 原文）')
  assert.equal(def!.questSpeech, '愿精灵的光芒照耀您……', '[quest speech] <8::quest_speech_3545>')
  // 未解析引用不应被当成对话文本（防止显示 <8::...>）
  assert.ok(def!.dialogs.every((d: any) => !d.text.startsWith('<')), '不把未解析的 <8::...> 引用当对话文本')
})

test('t110 源码接线：worker getPvfStrings op / resourceManager.readPvfStrings / pvfCatalog.getPvfString', () => {
  assert.ok(SRC_WORKER.includes("case 'getPvfStrings':"), 'pvfWorker 新增 getPvfStrings 消息')
  assert.ok(SRC_WORKER.includes('await ensureStringTable(tableId)'), 'worker 按 string.lst 表号懒加载 .str')
  assert.ok(SRC_RES.includes('async readPvfStrings(table: number, keys: string[]): Promise<Map<string, string | null>>'))
  assert.ok(SRC_RES.includes("this.call('getPvfStrings', { table, keys: missing })"))
  assert.ok(SRC_CAT.includes('async getPvfString(table: number, key: string): Promise<string | null>'))
  assert.ok(SRC_CAT.includes('[t110] PVF .str 未找到字符串'), '缺键 warnOnce 文案')
  assert.ok(SRC_CAT.includes('this.strMissWarned'), 'warnOnce 去重集合')
})

test('t110 源码接线：main.ts loadHintTexts 读 PVF（game_server_msg_133 / tutorialinfo [text] 6 → tutorial_text_6）并注入', () => {
  const p = SRC_MAIN.indexOf('private async loadHintTexts()')
  assert.ok(p > 0, '存在 loadHintTexts()')
  const block = SRC_MAIN.slice(p, p + 2400)
  assert.ok(block.includes("getPvfString(4, 'game_server_msg_133')"), '读 game_server_msg_133（表 4）')
  assert.ok(block.includes("cleanPvfHintText(bagRaw, '物品栏空间不足')"), '清洗出「物品栏空间不足！」句（不整条直显）')
  assert.ok(block.includes('setHintRuntime({ pvfBagFull:'), '注入 errorText 运行时（PVF 原文 + profile 覆盖）')
  assert.ok(block.includes("readPvfText('etc/tutorialinfo.etc', false)"), '读 etc/tutorialinfo.etc 原文引用')
  assert.ok(block.includes('parseTutorialInfoTexts(infoTxt)'), '解析 [text] N <4::key>')
  assert.ok(block.includes('TOWN_GUIDE_TEXT_INDEX'), '使用 t97 实测的 [text] 6 索引')
  assert.ok(block.includes('TOWN_GUIDE_TEXT_TABLE, TOWN_GUIDE_TEXT_KEY') || block.includes('TOWN_GUIDE_TEXT_TABLE,TOWN_GUIDE_TEXT_KEY'), '兜底直读 tutorial_text_6（表 4）')
  assert.ok(block.includes('this.guideBar = setTownGuideText(this.guideBar,'), '写入引导条状态')
  assert.ok(SRC_MAIN.includes('await this.loadHintTexts()'), 'catalog.init() 后调用')
  assert.ok(SRC_MAIN.includes('hintTextOverridesForProfile(this.res.profileId)'), '版本 profile 覆盖表接入')
})

test('t110 源码接线：城镇分支绘制引导条；X 关闭走 dismissTownGuideBar；NPC 对话显示好感度标签', () => {
  const townCase = SRC_MAIN.slice(SRC_MAIN.indexOf("case 'town': {"), SRC_MAIN.indexOf("case 'dungeon_select': {"))
  assert.ok(townCase.includes('this.renderTownGuideBar()'), '城镇渲染分支调用引导条')
  assert.ok(SRC_MAIN.includes('private renderTownGuideBar(): void {'), '存在引导条渲染方法')
  const rb = SRC_MAIN.slice(SRC_MAIN.indexOf('private renderTownGuideBar(): void {'), SRC_MAIN.indexOf('private renderNpcDialogWindow(): void {'))
  assert.ok(rb.includes('townGuideBarVisible(this.guideBar, this.screen)'), '仅在城镇/未关闭/有文本时绘制')
  assert.ok(rb.includes('this.buttons.push({ id: TOWN_GUIDE_CLOSE_BUTTON_ID'), '注册关闭按钮命中区')
  assert.ok(rb.includes("this.text.drawText(this.guideBar.text ?? ''"), '显示 PVF 引导文本')
  assert.ok(SRC_MAIN.includes('if (id === TOWN_GUIDE_CLOSE_BUTTON_ID) {'), 'executeButton 处理引导条关闭')
  assert.ok(SRC_MAIN.includes('this.guideBar = dismissTownGuideBar(this.guideBar)'), '关闭走 dismissTownGuideBar')
  // NPC 对话：好感度标签（hasFavor）+ 真实对话来自 PVF（t116 起经 hints/npcDialog.ts 的任务态脚本/分页；无任务态时仍回到 def.dialogs）
  const npcWin = SRC_MAIN.slice(SRC_MAIN.indexOf('private renderNpcDialogWindow(): void {'), SRC_MAIN.indexOf('renderNpcDialogWindow(): void {') + 3200)
  assert.ok(npcWin.includes('def.hasFavor') && npcWin.includes("'好感度：'"), 'hasFavor 时显示好感度标签（t97 实测；t116 起无任务标题时才显示）')
  assert.ok(npcWin.includes('script.entries') && npcWin.includes('paginateDialogLines'), 't116：对话文本来自任务态脚本/分页（buildNpcDialogScript 的 entries）')
})

test('t110 源码接线：main.ts 回调使用升级后的错误码文案映射（1:15/1:16、1:44、1:47、1:21、1:24、1:27）', () => {
  assert.ok(SRC_MAIN.includes('dungeonEnterText(false, err)'), 'onDungeonEntered 走 dungeonEnterText')
  assert.ok(SRC_MAIN.includes('useCoinText(false, err)'), 'onCoinUsed 走 useCoinText')
  assert.ok(SRC_MAIN.includes('useStackableTextForWire(false, wire)'), 't116：onStackableUsed 走 useStackableTextForWire（第三参 wire 分类）')
  assert.ok(SRC_MAIN.includes('buyItemText(false, res.error)'), 'onShopBought 走 buyItemText')
  assert.ok(SRC_MAIN.includes('sellItemText(false, res.error)'), 'onShopSold 走 sellItemText')
  assert.ok(SRC_MAIN.includes('compoundText(false, res.error)'), 'onItemCompounded 走 compoundText')
  // 既有 t98 接线仍保留（protocolFeedback）
  assert.ok(SRC_MAIN.includes("protocolFeedback('get-item', ok, err)"))
  assert.ok(SRC_MAIN.includes("protocolFeedback('move-map', ok, err)"))
  assert.ok(SRC_MAIN.includes("protocolFeedback('drop-item', ok, err)"))
})
