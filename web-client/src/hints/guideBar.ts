// t110（t97 §6 / t109）：城镇底部引导提示条 —— 数据解析 + 显示/关闭状态（纯逻辑，无 DOM/GL 依赖）。
//  - 引导条文本（PC 实测 t97 state-04/21「请点击赛丽亚完成任务， 并接受奖励。」）来自
//    `etc/tutorialinfo.etc` 的 `[text] 6 <4::tutorial_text_6>` → `etc/etc.chn.str`（string.lst 表 4）`tutorial_text_6`。
//    注意：不是 `tutorialtip.etc` 的图文提示（那是 25 条 `tutorialtip_title_N`/`tutorialtip_contents_N` 弹窗提示）。
//  - `etc/tutorialtip.etc` 解析：`[no]/[priority]/[level]/[title]<4::…>/[content]<4::…>/[image]`（真实 25 条；保留供后续图文提示）。
//  - 最小版状态机：读到文本后城镇显示；点击右侧 X → 关闭（本会话不再显示）。
import { extractStrRef, type StrRef } from '../data-pvf/pvfString.ts'

/** `etc/tutorialinfo.etc` 的 `[text] <index> <ref>` 条目。 */
export interface TutorialInfoTextEntry {
  index: number
  raw: string
  ref: StrRef | null
}

/** 解析 `etc/tutorialinfo.etc` 中的 `[text] <index> <4::key>` 行（`[say]`/职业分区忽略）。 */
export function parseTutorialInfoTexts(etcText: string): TutorialInfoTextEntry[] {
  const out: TutorialInfoTextEntry[] = []
  for (const rawLine of etcText.split(/\r?\n/)) {
    const line = rawLine.trim()
    const m = /^\[text\]\s+(\d+)\s+(.+)$/i.exec(line)
    if (!m) continue
    const raw = m[2].replace(/\/\/.*$/, '').trim()
    out.push({ index: parseInt(m[1], 10), raw, ref: extractStrRef(raw) })
  }
  return out
}

/** `etc/tutorialtip.etc` 的图文提示条目（原始引用，如 `<4::tutorialtip_title_1>`）。 */
export interface TutorialTipEntry {
  no: number
  priority: string
  level: number
  title: string
  content: string
  image: string
}

/** 解析 `etc/tutorialtip.etc`：`[no]/[priority]/[level]/[title]/[content]/[image]` 块。 */
export function parseTutorialTips(text: string): TutorialTipEntry[] {
  const out: TutorialTipEntry[] = []
  let cur: TutorialTipEntry | null = null
  let pendingKey: keyof TutorialTipEntry | null = null
  const assign = (k: keyof TutorialTipEntry, v: string): void => {
    if (!cur || !v) return
    if (k === 'no') cur.no = parseInt(v, 10) || 0
    else if (k === 'level') cur.level = parseInt(v, 10) || 0
    else if (k === 'priority' || k === 'image') (cur as unknown as Record<string, string>)[k] = v.replace(/^`|`$/g, '').trim()
    else (cur as unknown as Record<string, string>)[k] = v
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    const head = /^\[(no|priority|level|title|content|image)\]\s*(.*)$/i.exec(line)
    if (head) {
      const key = head[1].toLowerCase() as keyof TutorialTipEntry
      const rest = head[2].trim()
      if (key === 'no') {
        if (cur) out.push(cur)
        cur = { no: 0, priority: '', level: 0, title: '', content: '', image: '' }
      }
      if (rest) {
        assign(key, rest)
        pendingKey = null
      } else {
        pendingKey = key
      }
      continue
    }
    if (pendingKey && cur) {
      assign(pendingKey, line)
      pendingKey = null
    }
  }
  if (cur) out.push(cur)
  return out
}

/** t97 实测城镇引导条文本 = `etc/tutorialinfo.etc` `[text] 6` → `<4::tutorial_text_6>`。 */
export const TOWN_GUIDE_TEXT_INDEX = 6
export const TOWN_GUIDE_TEXT_TABLE = 4
export const TOWN_GUIDE_TEXT_KEY = 'tutorial_text_6'

/** 城镇引导条状态（最小版：读到文本即城镇显示，X 关闭后本会话不再显示）。 */
export interface TownGuideBarState {
  text: string | null
  dismissed: boolean
}

export function createTownGuideBarState(): TownGuideBarState {
  return { text: null, dismissed: false }
}

/** 设置引导条文本（PVF 清洗后的真实文本；空文本 → 不显示）。 */
export function setTownGuideText(state: TownGuideBarState, text: string | null | undefined): TownGuideBarState {
  const t = (text ?? '').trim()
  return { text: t ? t : null, dismissed: state.dismissed }
}

/** 点击右侧 X：关闭引导条（本会话保持关闭）。 */
export function dismissTownGuideBar(state: TownGuideBarState): TownGuideBarState {
  return { ...state, dismissed: true }
}

/** 仅城镇显示、且已读到文本、且未被关闭。 */
export function townGuideBarVisible(state: TownGuideBarState, screen: string): boolean {
  return screen === 'town' && !state.dismissed && !!state.text
}

/**
 * 引导条布局（640×480 游戏视口，按 t97 state-04/21 截图定位：底部 HUD 上方、左侧圆形「!」、右侧 X）。
 * 仅布局常量，不是 PC 原版像素级复刻（未逐像素测量）；见 docs/verify/t110-hint-batch1.md。
 */
export const TOWN_GUIDE_BAR_LAYOUT = {
  barX: 78,
  barY: 398,
  barW: 470,
  barH: 28,
  iconCx: 95,
  iconCy: 412,
  iconR: 11,
  textX: 113,
  textY: 405,
  closeX: 524,
  closeY: 402,
  closeW: 20,
  closeH: 20,
} as const

/** 引导条关闭按钮的 UI button id。 */
export const TOWN_GUIDE_CLOSE_BUTTON_ID = 'guide_bar_close'
