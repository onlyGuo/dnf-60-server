// t110（t96 §5 / t97 §6 / t109）：PVF `.str` 字符串表解析 + 提示文本清洗 + 城镇引导条数据/状态（真实 PVF 夹具）。
// 夹具：tests/data-pvf/fixtures/t110/（从 game-files/ch12/Script.pvf 真实条目导出；etc-chn-subset / npc-chn-subset 为原样行子集）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  parseStringTable,
  parseStringLst,
  extractStrRef,
  resolveStrLinks,
  cleanPvfHintText,
} from '../../src/data-pvf/pvfString.ts'
import {
  TOWN_GUIDE_TEXT_INDEX,
  TOWN_GUIDE_TEXT_KEY,
  TOWN_GUIDE_TEXT_TABLE,
  TOWN_GUIDE_CLOSE_BUTTON_ID,
  TOWN_GUIDE_BAR_LAYOUT,
  createTownGuideBarState,
  setTownGuideText,
  dismissTownGuideBar,
  townGuideBarVisible,
  parseTutorialInfoTexts,
  parseTutorialTips,
} from '../../src/hints/guideBar.ts'

const F = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/t110/' + name, import.meta.url)), 'utf8')
const ETC = parseStringTable(F('etc-chn-subset.str.txt'))
const NPC = parseStringTable(F('npc-chn-subset.str.txt'))

test('t110 parseStringTable：真实 `.str` 行 → key/value（game_server_msg_133 原文 / tutorial_text_6 原文）', () => {
  const bagRaw = ETC.get('game_server_msg_133') ?? ''
  assert.ok(bagRaw.startsWith('活动相关，后续确认))物品栏空间不足！'), `实际：${bagRaw}`)
  assert.ok(bagRaw.includes('\\n参加准时活动时'), '原文含字面 \\n 与活动长句')
  assert.equal(ETC.get('tutorial_text_6'), '请点击赛丽亚完成任务， 并接受奖励。', 't97 截图那条（PVF 原文含空格）')
  assert.equal(ETC.get('tutorial_text_7'), '请与林纳斯对话。')
  assert.equal(NPC.get('name_1915'), '赛丽亚·克鲁敏')
  assert.ok((NPC.get('dialog_Ser_All_1') ?? '').includes('您好！ 我叫赛丽亚。'), '赛丽亚问候对话原文（npc/npc.chn.str 表 8）')
  // 注释行 / 空行 / 无 `>` 行被忽略
  const t = parseStringTable('//comment>x\n\nnogt\nk1>v1\nk2>a>b\n')
  assert.equal(t.get('k1'), 'v1')
  assert.equal(t.get('k2'), 'a>b')
  assert.equal(t.has('//comment'), false)
})

test('t110 parseStringLst：string.lst 21 张中文表（0 Character…4 Etc…8 Npc…20 UI）', () => {
  const m = parseStringLst(F('string.lst.txt'))
  assert.equal(m.size, 21)
  assert.equal(m.get(0), 'character/character.chn.str')
  assert.equal(m.get(2), 'dungeon/dungeon.chn.str')
  assert.equal(m.get(3), 'equipment/equipment.chn.str')
  assert.equal(m.get(4), 'etc/etc.chn.str')
  assert.equal(m.get(8), 'npc/npc.chn.str')
  assert.equal(m.get(12), 'skill/skill.chn.str')
  assert.equal(m.get(13), 'stackable/stackable.chn.str')
  assert.equal(m.get(20), 'ui/ui.chn.str')
})

test('t110 extractStrRef / resolveStrLinks：`<4::tutorial_text_6>` → 真实中文；找不到引用原样保留', () => {
  assert.deepEqual(extractStrRef('<4::tutorial_text_6>'), { table: 4, key: 'tutorial_text_6' })
  assert.deepEqual(extractStrRef('  <8::dialog_Ser_All_1>  '), { table: 8, key: 'dialog_Ser_All_1' })
  assert.equal(extractStrRef('no-ref'), null)
  const lookup = (t: number, k: string): string | undefined => (t === 4 ? ETC.get(k) : t === 8 ? NPC.get(k) : undefined)
  const out = resolveStrLinks('<4::tutorial_text_6>', lookup)
  assert.equal(out, '请点击赛丽亚完成任务， 并接受奖励。', 'tutorialinfo [text] 6 → etc.chn.str 真实文本')
  assert.equal(resolveStrLinks('<4::missing_key>', lookup), '<4::missing_key>', '缺键保留原文（与 pvfWorker.resolveStringLinks 一致）')
  assert.equal(resolveStrLinks('plain text', lookup), 'plain text')
  const npcText = resolveStrLinks('<8::dialog_Ser_All_1>', lookup)
  assert.ok(npcText.startsWith('<npc::2>您好！ 我叫赛丽亚。'), `实际：${npcText}`)
})

test('t110 cleanPvfHintText：game_server_msg_133 → 「物品栏空间不足！」（去活动前缀与活动长句；不臆造原文）', () => {
  const raw = ETC.get('game_server_msg_133') ?? ''
  assert.equal(cleanPvfHintText(raw, '物品栏空间不足'), '物品栏空间不足！', '取含关键词的真实原句（t109 要求：不整条直显）')
  assert.equal(cleanPvfHintText(raw), '物品栏空间不足！ 参加准时活动时，请预留足够的空间以避免损失！', '无关键词：去前缀后按句拼接')
  assert.equal(cleanPvfHintText('普通文本'), '普通文本')
  assert.equal(cleanPvfHintText(''), '')
  assert.equal(cleanPvfHintText(null, 'x'), '')
  // tutorial_text_6 无前缀、无换行 → 原样
  assert.equal(cleanPvfHintText(ETC.get('tutorial_text_6')), '请点击赛丽亚完成任务， 并接受奖励。')
})

test('t110 引导条数据链：tutorialinfo.etc [text] 6 → <4::tutorial_text_6> → tutorial_text_6', () => {
  const entries = parseTutorialInfoTexts(F('tutorialinfo.etc.txt'))
  assert.ok(entries.length > 20, `应解析出多条 [text] 条目，实际 ${entries.length}`)
  const e6 = entries.find((e) => e.index === TOWN_GUIDE_TEXT_INDEX)
  assert.ok(e6, '存在 [text] 6')
  assert.deepEqual(e6!.ref, { table: TOWN_GUIDE_TEXT_TABLE, key: TOWN_GUIDE_TEXT_KEY })
  assert.equal(e6!.ref!.table, 4)
  assert.equal(e6!.ref!.key, 'tutorial_text_6')
  const resolved = resolveStrLinks(e6!.raw, (t, k) => (t === 4 ? ETC.get(k) : undefined))
  assert.equal(resolved, ETC.get('tutorial_text_6'), '与 t97 截图文本一致（PVF 原文含空格）')
  // 不是 tutorialtip.etc 的图文提示（那是另一类）
  assert.equal(parseTutorialInfoTexts('[say] 2 <4::tutorial_say_0>\n[text] 51 <4::stamina_recover_dialog_1>')[0].index, 51)
})

test('t110 parseTutorialTips：etc/tutorialtip.etc 真实 25 条（[no]/[priority]/[level]/[title]/[content]/[image]）', () => {
  const tips = parseTutorialTips(F('tutorialtip.etc.txt'))
  assert.equal(tips.length, 25)
  assert.equal(tips[0].no, 1)
  assert.equal(tips[0].priority, 'A')
  assert.equal(tips[0].level, 1)
  assert.equal(tips[0].title, '<4::tutorialtip_title_1>')
  assert.ok(tips[0].content.startsWith('<4::tutorialtip_contents_1>'))
  assert.ok(tips[0].image.includes('Sprite/Interface/TutorialTip/b01.img'), `实际：${tips[0].image}`)
  const tip12 = tips.find((t) => t.no === 12)
  assert.ok(tip12 && tip12.title === '<4::tutorialtip_title_12>')
  // 标题/内容经 .str 表解析后为真实中文（样例第 1 条）
  assert.equal(resolveStrLinks(tips[0].title, (t, k) => (t === 4 ? ETC.get(k) : undefined)), '※当角色达到Lv18时， 可以通过任务完成转职')
})

test('t110 引导条状态：读到文本 → 仅城镇显示；点 X 关闭后本会话隐藏；空文本不显示', () => {
  let st = createTownGuideBarState()
  assert.equal(st.text, null)
  assert.equal(townGuideBarVisible(st, 'town'), false, '未读到文本不显示')
  st = setTownGuideText(st, '请点击赛丽亚完成任务， 并接受奖励。')
  assert.equal(st.text, '请点击赛丽亚完成任务， 并接受奖励。')
  assert.equal(townGuideBarVisible(st, 'town'), true)
  assert.equal(townGuideBarVisible(st, 'dungeon'), false, '副本内不显示（仅在城镇）')
  assert.equal(townGuideBarVisible(st, 'login'), false)
  st = dismissTownGuideBar(st)
  assert.equal(townGuideBarVisible(st, 'town'), false, '点 X 后本会话不再显示')
  assert.equal(st.dismissed, true)
  // 关闭后再次 set 文本也不会重新显示（本会话）
  st = setTownGuideText(st, 'again')
  assert.equal(townGuideBarVisible(st, 'town'), false)
  // 空文本
  let st2 = setTownGuideText(createTownGuideBarState(), '   ')
  assert.equal(st2.text, null)
  assert.equal(townGuideBarVisible(st2, 'town'), false)
  assert.equal(TOWN_GUIDE_CLOSE_BUTTON_ID, 'guide_bar_close')
  assert.ok(TOWN_GUIDE_BAR_LAYOUT.barW > 0 && TOWN_GUIDE_BAR_LAYOUT.barH > 0, '布局常量存在')
})
