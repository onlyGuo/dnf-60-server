// t116（t109 HINT-GUIDE-02）：etc/tutorialtip.etc 25 条图文提示（解析/真实 .str 解析/最小显示状态）+ main.ts 接线锚点。
//  - 真实夹具（tests/data-pvf/fixtures/t110/，t110 从 game-files/ch12/Script.pvf 导出）：
//      * tutorialtip.etc.txt：25 条 [no]/[priority]/[level]/[title]/[content]/[image]；
//      * etc-chn-subset.str.txt：含 tutorialtip_title_1 / tutorialtip_contents_1 两键（其余 48 键不在子集 → 应保留原引用，不臆造）。
//  - 键格式回归（本轮修复）：tutorialTipStrKeys 返回**纯 key**（不带 `4:` 表前缀）→ 与 PvfCatalog.getPvfStrings(4, keys)
//    的 Map 键一致；buildTutorialTipViews 的 lookup 用 table.get(ref.key) 即可命中。
//  - 状态机：首进城自动展示第 1 条；下一条按 no 顺序；最后一条再下一条 → 关闭；关闭后本会话不再自动显示（最小闭环，PC 未实测，见报告遗留）。
// 运行：cd web-client; node --test tests/data-pvf/t116TutorialTips.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseStringTable } from '../../src/data-pvf/pvfString.ts'
import { parseTutorialTips } from '../../src/hints/guideBar.ts'
import {
  TUTORIAL_TIP_CLOSE_BUTTON_ID,
  TUTORIAL_TIP_LAYOUT,
  TUTORIAL_TIP_NEXT_BUTTON_ID,
  autoShowTutorialTip,
  buildTutorialTipViews,
  closeTutorialTip,
  createTutorialTipState,
  nextTutorialTip,
  orderTutorialTipViews,
  tutorialTipStrKeys,
  type TutorialTipState,
} from '../../src/hints/tutorialTips.ts'

const FIX = (name: string): string =>
  fs.readFileSync(fileURLToPath(new URL('./fixtures/t110/' + name, import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

const ETC = parseStringTable(FIX('etc-chn-subset.str.txt'))
const RAW = parseTutorialTips(FIX('tutorialtip.etc.txt'))
const TITLE_1 = '※当角色达到Lv18时， 可以通过任务完成转职'
const ETC_ALL = parseStringTable(
  fs.readFileSync(fileURLToPath(new URL('./fixtures/t116/tutorialtip-chn-subset.str.txt', import.meta.url)), 'utf8'),
)

test('t116 真实夹具：parseTutorialTips 25 条（no 1..25 升序），首条 title/content 为 <4::…> 引用、image 为 b01.img', () => {
  assert.equal(RAW.length, 25)
  assert.deepEqual(RAW.map((t) => t.no), Array.from({ length: 25 }, (_, i) => i + 1), '[no] 1..25 顺序')
  assert.equal(RAW[0].priority, 'A')
  assert.equal(RAW[0].level, 1)
  assert.equal(RAW[0].title, '<4::tutorialtip_title_1>')
  assert.equal(RAW[0].content, '<4::tutorialtip_contents_1>')
  assert.equal(RAW[0].image, 'Sprite/Interface/TutorialTip/b01.img')
  assert.equal(RAW[24].no, 25)
  assert.equal(RAW[24].image, 'Sprite/Interface/TutorialTip/b25.img')
  // 真实 .str（子集仅 2 个 tutorialtip 键）
  assert.equal(ETC.get('tutorialtip_title_1'), TITLE_1)
  assert.ok((ETC.get('tutorialtip_contents_1') ?? '').startsWith('- 鬼剑士 : 剑魂、 狂战士、 鬼泣、 阿修罗\\n'), '字面 \\n 换行（原文）')
  assert.equal(ETC.get('tutorialtip_title_2'), undefined, '子集只有 title_1/contents_1')
})

test('t116 tutorialTipStrKeys：返回纯 key（不带表号前缀，与 getPvfStrings 的 Map 键一致），去重、按出现顺序', () => {
  const keys = tutorialTipStrKeys(RAW)
  assert.equal(keys.length, 50, '25 条 × (title + content) = 50 个唯一 key')
  assert.equal(keys[0], 'tutorialtip_title_1')
  assert.equal(keys[1], 'tutorialtip_contents_1')
  assert.equal(keys[2], 'tutorialtip_title_2')
  assert.equal(keys[3], 'tutorialtip_contents_2')
  assert.equal(keys[48], 'tutorialtip_title_25')
  assert.equal(keys[49], 'tutorialtip_contents_25')
  assert.ok(keys.every((k) => !k.includes(':')), '纯 key：不含 `表号:` 前缀（否则 getPvfStrings 按 key 查不到）')
  assert.ok(keys.every((k) => !k.includes('<') && !k.includes('>')), '不含 <4:: > 包裹')
  assert.equal(new Set(keys).size, 50, '无重复')
  // 去重：重复引用只保留一次
  const dup = tutorialTipStrKeys([
    { no: 1, priority: 'A', level: 1, title: '<4::same_title>', content: '<4::same_content>', image: '' },
    { no: 2, priority: 'A', level: 1, title: '<4::same_title>', content: '<4::same_content>', image: '' },
  ])
  assert.deepEqual(dup, ['same_title', 'same_content'])
  // 非表 4 引用不进入表 4 批量查询（tutorialtip.etc 只引用表 4）
  const non4 = tutorialTipStrKeys([
    { no: 1, priority: 'A', level: 1, title: '<8::npc_key>', content: '<4::only4_key>', image: '' },
  ])
  assert.deepEqual(non4, ['only4_key'])
})

test('t116 buildTutorialTipViews：用真实子集解析 title_1/contents_1 为中文；未命中的 48 键保留原引用；按 no 升序', () => {
  const keys = tutorialTipStrKeys(RAW)
  // 模拟 main.ts：getPvfStrings(4, keys) 返回以纯 key 为键的 Map（缺失 → null）
  const table = new Map<string, string | null>(keys.map((k) => [k, ETC.get(k) ?? null]))
  const views = buildTutorialTipViews(RAW, (ref) => {
    if (ref.table !== 4) return undefined
    const v = table.get(ref.key)
    return v === null || v === undefined ? undefined : v
  })
  assert.equal(views.length, 25)
  assert.equal(views[0].no, 1)
  assert.equal(views[0].title, TITLE_1, 'title_1 解析为真实中文（键纯 key 后可命中）')
  assert.ok(!views[0].title.includes('tutorialtip_title_1'), '不再保留 <4::…> 原引用')
  assert.ok(views[0].content.startsWith('- 鬼剑士 : 剑魂、 狂战士、 鬼泣、 阿修罗\\n- 格斗家 : 散打、 街霸、 气功师、 柔道家'), `实际：${views[0].content}`)
  assert.ok(views[0].content.includes('魔法师') && views[0].content.includes('圣职者 : 圣骑士'), 'content_1 完整（未截断）')
  assert.equal(views[0].image, 'Sprite/Interface/TutorialTip/b01.img')
  // 子集缺键：保留原引用（不臆造、不置空）
  assert.equal(views[1].title, '<4::tutorialtip_title_2>', '缺键保留原引用')
  assert.equal(views[1].content, '<4::tutorialtip_contents_2>')
  assert.equal(views[24].title, '<4::tutorialtip_title_25>')
  // 按 no 升序（打乱输入顺序后仍按 no 排）
  const shuffled = [RAW[4], RAW[0], RAW[24], RAW[10]]
  const sorted = buildTutorialTipViews(shuffled, (ref) => (ref.key === 'tutorialtip_title_1' ? 'T1' : ref.key === 'tutorialtip_contents_1' ? 'C1' : undefined))
  assert.deepEqual(sorted.map((v) => v.no), [1, 5, 11, 25])
  assert.equal(sorted[0].title, 'T1')
  assert.equal(sorted[0].content, 'C1')
  // 空输入
  assert.deepEqual(buildTutorialTipViews([], () => undefined), [])
})

test('t116 buildTutorialTipViews：lookup 用 ref.key（纯 key）命中自定义文本；table 非 4 时不误用表 4 的 Map', () => {
  const raw = [{ no: 3, priority: 'B', level: 1, title: '<4::custom_title>', content: '<4::custom_content>', image: '' }]
  const map = new Map<string, string>([['custom_title', '自定义标题'], ['custom_content', '自定义内容']])
  const views = buildTutorialTipViews(raw, (ref) => (ref.table === 4 ? map.get(ref.key) : undefined))
  assert.equal(views[0].title, '自定义标题')
  assert.equal(views[0].content, '自定义内容')
  // 若误用带前缀的键（旧 bug：`4:custom_title`）→ 取不到 → 保留原引用（回归保护）
  const wrong = buildTutorialTipViews(raw, (ref) => map.get('4:' + ref.key))
  assert.equal(wrong[0].title, '<4::custom_title>', '旧键格式无法命中（说明纯 key 约定的必要性）')
})

test('t116 全量 50 键（真实 etc/etc.chn.str tutorialtip_title_1..25 + contents_1..25）：25 条 title/content 全部解析为 PVF 原文、无残留 <4::', () => {
  const keys = tutorialTipStrKeys(RAW)
  assert.equal(keys.length, 50)
  assert.ok(keys.every((k) => (ETC_ALL.get(k) ?? '').length > 0), '50 个纯 key 全部命中真实 .str（title 25 + contents 25）')
  // 模拟 main.ts getPvfStrings(4, keys) 的 Map（键 = 纯 key）
  const table = new Map<string, string | null>(keys.map((k) => [k, ETC_ALL.get(k) ?? null]))
  const views = buildTutorialTipViews(RAW, (ref) => {
    if (ref.table !== 4) return undefined
    const v = table.get(ref.key)
    return v === null || v === undefined ? undefined : v
  })
  assert.equal(views.length, 25)
  for (const v of views) {
    assert.ok(v.title.length > 0 && !v.title.includes('<4::'), `no=${v.no} title 未解析：${v.title}`)
    assert.ok(v.content.length > 0 && !v.content.includes('<4::'), `no=${v.no} content 未解析：${v.content.slice(0, 40)}`)
    assert.equal(v.title, ETC_ALL.get(`tutorialtip_title_${v.no}`), `no=${v.no} title 与 PVF 原文一致`)
    assert.equal(v.content, ETC_ALL.get(`tutorialtip_contents_${v.no}`), `no=${v.no} content 与 PVF 原文一致`)
  }
  assert.equal(views[0].title, TITLE_1)
  assert.equal(views[4].title, '※如何查看掉落物品？')
  assert.equal(views[24].title, '※如何立即解除虚弱状态？', 'no=25 最后一条')
  assert.ok(views[0].content.includes('\\n'), '字面 \\n 换行保留（原文）')
  assert.ok(views[24].content.includes('把一定数量的金币支付给月光酒馆的索西雅'), '内容为真实中文原文（buildTutorialTipViews 对解析结果 trim → 前导空白不在视图里）')
  // 每条 tip 的 title/content 引用都被 tutorialTipStrKeys 收录（title N ↔ no N）
  for (const v of views) {
    assert.ok(keys.includes(`tutorialtip_title_${v.no}`), `no=${v.no} title key 已收录`)
    assert.ok(keys.includes(`tutorialtip_contents_${v.no}`), `no=${v.no} content key 已收录`)
  }
})

test('t116 状态机：createTutorialTipState 初始 index=-1；首进城自动展示第 1 条（仅一次）；无数据不展示', () => {
  let st = createTutorialTipState()
  assert.deepEqual(st, { index: -1, closed: false, autoShown: false })
  assert.equal(autoShowTutorialTip(st, 0), st, '无数据（count=0）→ 不变')
  st = autoShowTutorialTip(st, 25)
  assert.deepEqual(st, { index: 0, closed: false, autoShown: true }, '首次有数据 → 展示第 1 条')
  assert.equal(autoShowTutorialTip(st, 25), st, '已展示过 → 后续帧不重置 index（同一状态）')
})

test('t116 状态机：nextTutorialTip 按 no 顺序（index +1）；最后一条再下一条 → 关闭；index=-1 时无操作', () => {
  let st: TutorialTipState = autoShowTutorialTip(createTutorialTipState(), 25)
  for (let i = 1; i < 25; i++) {
    const next = nextTutorialTip(st, 25)
    assert.equal(next.index, i, `第 ${i + 1} 条`)
    assert.equal(next.closed, false)
    st = next
  }
  assert.equal(st.index, 24, '到达最后一条（no 25）')
  const end = nextTutorialTip(st, 25)
  assert.equal(end.index, -1, '最后一条再下一条 → 不显示')
  assert.equal(end.closed, true, '关闭（本会话不再自动显示）')
  // 已关闭：autoShow 不再展示
  assert.equal(autoShowTutorialTip(end, 25), end, '关闭后 autoShow 无效')
  // index=-1：next 原样返回
  const idle = createTutorialTipState()
  assert.equal(nextTutorialTip(idle, 25), idle)
  // 不修改入参（纯函数）
  assert.equal(st.index, 24, '原状态未被 next 修改')
  // 单条数据：下一条即关闭
  const one = nextTutorialTip(autoShowTutorialTip(createTutorialTipState(), 1), 1)
  assert.equal(one.index, -1)
  assert.equal(one.closed, true)
})

test('t116 状态机：closeTutorialTip 立即关闭（index=-1、closed=true），之后 autoShow 不再展示', () => {
  let st = autoShowTutorialTip(createTutorialTipState(), 25)
  st = nextTutorialTip(st, 25)
  assert.equal(st.index, 1)
  const closed = closeTutorialTip(st)
  assert.equal(closed.index, -1)
  assert.equal(closed.closed, true)
  assert.equal(st.index, 1, '原状态未被 close 修改')
  assert.equal(autoShowTutorialTip(closed, 25), closed)
  // 空状态 close 也安全
  const c2 = closeTutorialTip(createTutorialTipState())
  assert.equal(c2.closed, true)
  assert.equal(c2.index, -1)
})

test('t116 orderTutorialTipViews：展示顺序 priority（A<B<C<其它）→ level → no；不修改入参；真实 25 条中 A 优先', () => {
  const mk = (no: number, priority: string, level: number) => ({ no, priority, level, title: `t${no}`, content: '', image: '' })
  const input = [
    mk(1, 'B', 1),
    mk(2, 'A', 2),
    mk(3, 'A', 1),
    mk(4, 'C', 1),
    mk(5, 'A', 1),
    mk(6, 'D', 1),
  ]
  const out = orderTutorialTipViews(input)
  assert.deepEqual(out.map((v) => v.no), [3, 5, 2, 1, 4, 6], 'A(level1: no3,no5 → level2: no2) → B(no1) → C(no4) → 其它(no6)')
  assert.deepEqual(input.map((v) => v.no), [1, 2, 3, 4, 5, 6], '不修改入参')
  // 真实 25 条：priority A 的全部排在 B/C 之前（同 priority 内按 level→no）
  const views = buildTutorialTipViews(RAW, () => undefined)
  const ordered = orderTutorialTipViews(views)
  assert.equal(ordered.length, 25)
  const ranks = ordered.map((v) => (v.priority === 'A' ? 0 : v.priority === 'B' ? 1 : v.priority === 'C' ? 2 : 3))
  for (let i = 1; i < ranks.length; i++) assert.ok(ranks[i] >= ranks[i - 1], `priority 非降序：${ordered[i - 1].priority} → ${ordered[i].priority}`)
  assert.equal(ordered[0].priority, 'A', '首条为 priority A')
  assert.equal(ordered[ordered.length - 1].priority, 'C', '末条为 priority C（真实数据仅 1 条 C）')
  // 首条 priority A 即真实 tutorialtip no=1（A/level1/no1）
  assert.equal(ordered[0].no, 1)
})

test('t116 常量：按钮 id / 最小布局（640×480 视口内）', () => {
  assert.equal(TUTORIAL_TIP_CLOSE_BUTTON_ID, 'tutorialtip_close')
  assert.equal(TUTORIAL_TIP_NEXT_BUTTON_ID, 'tutorialtip_next')
  const L = TUTORIAL_TIP_LAYOUT
  assert.ok(L.x >= 0 && L.y >= 0 && L.x + L.w <= 640 && L.y + L.h <= 480, '弹窗在 640×480 游戏视口内')
  assert.ok(L.imageMaxW > 0 && L.imageMaxH > 0)
})

test('t116 main.ts 源码接线：loadHintTexts 读 tutorialtip.etc + 表 4 批量查纯 key + buildTutorialTipViews；城镇分支自动展示/渲染；按钮处理下一条/关闭', () => {
  // 1) 数据加载：读 etc/tutorialtip.etc → parseTutorialTips → 纯 key → getPvfStrings(4, keys) → buildTutorialTipViews(lookup table.get(ref.key))
  assert.ok(SRC_MAIN.includes("await this.res.readPvfText('etc/tutorialtip.etc', false)"), 'loadHintTexts 读 etc/tutorialtip.etc')
  const loadIdx = SRC_MAIN.indexOf("await this.res.readPvfText('etc/tutorialtip.etc', false)")
  const loadBody = SRC_MAIN.slice(loadIdx, loadIdx + 1200)
  assert.ok(loadBody.includes('const rawTips = parseTutorialTips(tipTxt)'), '复用 t110 parseTutorialTips')
  assert.ok(loadBody.includes('const keys = tutorialTipStrKeys(rawTips)'), '取纯 key 列表')
  assert.ok(loadBody.includes('const table = await this.catalog.getPvfStrings(4, keys)'), '批量查表 4（getPvfStrings 接受纯 key）')
  assert.ok(loadBody.includes('this.tutorialTips = orderTutorialTipViews('), '构建后按 priority/level/no 排序（展示顺序）')
  assert.ok(loadBody.includes('buildTutorialTipViews(rawTips, (ref) => {'), '构建已解析视图')
  assert.ok(loadBody.includes('const v = table.get(ref.key)'), 'lookup 以 ref.key（纯 key）取 Map')
  assert.ok(!loadBody.includes('table.get(`4:'), '不使用带表号前缀的键（已修复键格式 bug）')
  assert.ok(loadBody.includes('void this.res.loadImg(img).catch(() => undefined)'), '首条图片预热加载（失败仅文本）')
  // 2) 字段
  assert.ok(SRC_MAIN.includes('private tutorialTips: TutorialTipView[] = []'))
  assert.ok(SRC_MAIN.includes('private tutorialTipState: TutorialTipState = createTutorialTipState()'))
  // 3) 城镇分支：每帧 autoShow（仅首次生效）+ 末尾渲染弹窗（覆盖其它面板）
  const townStart = SRC_MAIN.indexOf("case 'town': {")
  const townCase = SRC_MAIN.slice(townStart, SRC_MAIN.indexOf("case 'dungeon_select': {", townStart))
  assert.ok(townCase.includes('this.tutorialTipState = autoShowTutorialTip(this.tutorialTipState, this.tutorialTips.length)'), '城镇分支自动展示第 1 条')
  assert.ok(townCase.includes('this.renderTutorialTipModal()'), '城镇分支渲染图文弹窗')
  assert.ok(townCase.indexOf('this.renderTutorialTipModal()') > townCase.indexOf('this.renderTownGuideBar()'), '在引导条/HUD 之后绘制')
  assert.ok(townCase.indexOf('this.renderTutorialTipModal()') > townCase.indexOf('renderActiveTooltip'), '在其它面板/tooltip 之后绘制（置顶）')
  // 4) executeButton：下一条 / 关闭
  const execIdx = SRC_MAIN.indexOf('private executeButton(id: string): void {')
  const execBody = SRC_MAIN.slice(execIdx, execIdx + 700)
  assert.ok(execBody.includes('if (id === TUTORIAL_TIP_NEXT_BUTTON_ID) {'), 'executeButton 处理下一条')
  assert.ok(execBody.includes('this.tutorialTipState = nextTutorialTip(this.tutorialTipState, this.tutorialTips.length)'), 'nextTutorialTip 推进')
  assert.ok(execBody.includes('if (id === TUTORIAL_TIP_CLOSE_BUTTON_ID) {'), 'executeButton 处理关闭')
  assert.ok(execBody.includes('this.tutorialTipState = closeTutorialTip(this.tutorialTipState)'), 'closeTutorialTip 关闭')
  // 5) renderTutorialTipModal 实现
  const rIdx = SRC_MAIN.indexOf('private renderTutorialTipModal(): void {')
  assert.ok(rIdx >= 0, '存在 renderTutorialTipModal')
  const rBody = SRC_MAIN.slice(rIdx, rIdx + 2600)
  assert.ok(rBody.includes('if (st.index < 0 || st.index >= tips.length) return'), '未展示/越界不画')
  assert.ok(rBody.includes('this.drawDnfWindowBox(L.x, L.y, L.w, L.h, tip.title)'), '弹窗标题=PVF title（已解析中文）')
  assert.ok(rBody.includes('const frame = tip.image ? this.getFrame(tip.image, 0) : null'), '图片来自 [image] Sprite/Interface/TutorialTip/bNN.img')
  assert.ok(rBody.includes('this.drawImgFrame(tip.image, 0,'), '等比缩放绘制图片（仅已缓存时）')
  assert.ok(rBody.includes('this.text.wrapLines(tip.content, contentW, 12, false)'), 'content 换行绘制')
  assert.ok(rBody.includes('drawTipBtn(TUTORIAL_TIP_CLOSE_BUTTON_ID,') || rBody.includes('TUTORIAL_TIP_CLOSE_BUTTON_ID'), '注册关闭按钮')
  assert.ok(rBody.includes('drawTipBtn(TUTORIAL_TIP_NEXT_BUTTON_ID,') || rBody.includes('TUTORIAL_TIP_NEXT_BUTTON_ID'), '有下一条时注册下一条按钮')
  assert.ok(rBody.includes('if (st.index + 1 < tips.length) drawTipBtn(TUTORIAL_TIP_NEXT_BUTTON_ID'), '最后一条不显示下一条按钮')
  assert.ok(rBody.includes('${st.index + 1}/${tips.length}'), '显示 (当前/总数)')
  // 6) 导入表符号已接入
  for (const sym of ['TUTORIAL_TIP_CLOSE_BUTTON_ID', 'TUTORIAL_TIP_LAYOUT', 'TUTORIAL_TIP_NEXT_BUTTON_ID', 'autoShowTutorialTip', 'buildTutorialTipViews', 'closeTutorialTip', 'createTutorialTipState', 'nextTutorialTip', 'tutorialTipStrKeys']) {
    assert.ok(SRC_MAIN.includes(sym), `main.ts 引用 ${sym}`)
  }
})
