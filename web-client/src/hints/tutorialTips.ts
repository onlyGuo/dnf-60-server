// t116（t109 HINT-GUIDE-02）：`etc/tutorialtip.etc` 25 条图文提示的解析结果 + 最小显示状态（纯逻辑，无 DOM/GL）。
//  - 数据：`etc/tutorialtip.etc` 的 `[no]`/`[priority]`/`[level]`/`[title]<4::tutorialtip_title_N>`/
//    `[content]<4::tutorialtip_contents_N>`/`[image] Sprite/Interface/TutorialTip/bNN.img`（t109 已核实 25 条；t110 `parseTutorialTips` 已解析）。
//  - 本次把 title/content 的 `<4::key>` 经 `resolveStrLinks` 解为真实中文（etc/etc.chn.str 表 4；缺键保留原引用），并按 `[no]` 升序排序。
//  - 显示时机/触发状态机 PC 未实测（t97 只看到引导条，未见图文提示弹窗）→ 最小闭环：首进城展示第 1 条，可「下一条」按 no 顺序翻页 / 关闭；
//    关闭后本会话不再自动显示。样式/坐标/是否该自动弹出均为占位设计（见 docs/verify/t116-hint-batch3.md 遗留）。
import { resolveStrLinks, type StrRef } from '../data-pvf/pvfString.ts'
import type { TutorialTipEntry } from './guideBar.ts'

/** 解析后的图文提示条目（title/content 为真实中文文案）。 */
export interface TutorialTipView {
  no: number
  priority: string
  level: number
  title: string
  content: string
  image: string
}

/**
 * 取出全部 tip 的 `<4::key>` 引用集合（纯 key，去重，按出现顺序；供 main `catalog.getPvfStrings(4, keys)` 批量查 `.str` 表 4）。
 * 注意：返回的是**不带表号**的纯 key（与 `getPvfStrings` 的返回 Map 键一致）；tutorialtip.etc 只引用表 4。
 */
export function tutorialTipStrKeys(raw: TutorialTipEntry[]): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  const re = /<4::([^>`]+)`?>/g
  for (const t of raw) {
    for (const field of [t.title, t.content]) {
      let m: RegExpExecArray | null
      re.lastIndex = 0
      while ((m = re.exec(field)) !== null) {
        const key = m[1].trim()
        if (!seen.has(key)) {
          seen.add(key)
          keys.push(key)
        }
      }
    }
  }
  return keys
}

/** 把 `<4::key>` 解为真实文本（lookup 返回 undefined 时保留原引用，不臆造）。 */
export function buildTutorialTipViews(raw: TutorialTipEntry[], lookup: (ref: StrRef) => string | undefined): TutorialTipView[] {
  const resolve = (s: string): string =>
    resolveStrLinks(s, (table, key) => {
      const v = lookup({ table, key })
      return v !== undefined ? v : undefined
    }).trim()
  return raw
    .map((t) => ({
      no: t.no,
      priority: t.priority,
      level: t.level,
      title: resolve(t.title),
      content: resolve(t.content),
      image: t.image,
    }))
    .sort((a, b) => a.no - b.no)
}

/**
 * 展示顺序（t109 HINT-GUIDE-02 建议的选中规则）：`[priority]` A < B < C < 其它 → `[level]` 升序 → `[no]` 升序。
 * PC 的图文提示选中/排序状态机未实测（t97 未见到弹窗）→ 标待证；`buildTutorialTipViews` 仍按 no 升序（数据视图），
 * main 展示前再经本函数排序。不修改入参（返回新数组）。
 */
export function orderTutorialTipViews(views: TutorialTipView[]): TutorialTipView[] {
  const rank = (p: string): number => (p === 'A' ? 0 : p === 'B' ? 1 : p === 'C' ? 2 : 3)
  return [...views].sort((a, b) => rank(a.priority) - rank(b.priority) || a.level - b.level || a.no - b.no)
}

/** 最小显示状态：index=-1 不显示；closed=true 本会话不再自动显示。 */
export interface TutorialTipState {
  index: number
  closed: boolean
  autoShown: boolean
}
export function createTutorialTipState(): TutorialTipState {
  return { index: -1, closed: false, autoShown: false }
}

/** 首次进城镇时自动展示第 1 条（仅当有数据且未关闭且未展示过）。返回新状态。 */
export function autoShowTutorialTip(state: TutorialTipState, count: number): TutorialTipState {
  if (state.closed || state.autoShown || count <= 0) return state
  return { index: 0, closed: false, autoShown: true }
}

/** 下一条（按 no 顺序）；已是最后一条则关闭。 */
export function nextTutorialTip(state: TutorialTipState, count: number): TutorialTipState {
  if (state.index < 0) return state
  if (state.index + 1 >= count) return { ...state, index: -1, closed: true }
  return { ...state, index: state.index + 1 }
}

/** 关闭（本会话不再自动显示）。 */
export function closeTutorialTip(state: TutorialTipState): TutorialTipState {
  return { ...state, index: -1, closed: true }
}

export const TUTORIAL_TIP_CLOSE_BUTTON_ID = 'tutorialtip_close'
export const TUTORIAL_TIP_NEXT_BUTTON_ID = 'tutorialtip_next'

/** 最小图文提示弹窗布局（640×480 游戏视口居中；非 PC 实测样式）。 */
export const TUTORIAL_TIP_LAYOUT = {
  x: 120,
  y: 72,
  w: 400,
  h: 300,
  padX: 16,
  textY: 106,
  imageMaxW: 140,
  imageMaxH: 90,
} as const
