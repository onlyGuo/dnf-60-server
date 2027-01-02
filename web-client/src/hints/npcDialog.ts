// t116（t109 HINT-NPC-03/04）：任务态 NPC 对话脚本 + 长文本分页（纯逻辑，无 DOM/GL 依赖）。
//  - 任务对话文本均来自 PVF（`PvfQuestDef.solveMsg/conditionMsg` ← `quest.chn.str`；NPC 文本 ← `npc/npc.chn.str`）：
//      * 可交付任务（turnIn，completeNpc===NPC 且 evaluateQuestProgress.ready）→ 标题加任务名，文本优先 `solveMsg`；
//      * 相关进行中任务（inProgress）→ 标题加任务名，文本优先 `conditionMsg`；
//      * 无相关任务 → 维持现状：`def.dialogs` 列表（为空才用 `def.questSpeech`）。
//    PC 的任务对话状态机未实测（t97 仅观测到 state-05 一次 solve 文本「要不是你…」+ 任务名标题「与赛丽亚的初次见面」）；
//    这里按现有任务数据（evaluateQuestProgress）给出最合理顺序，并标注 source 供追溯/后续校准。
//  - 长文本不再硬截断：按 `wrapLines` 结果分页（每页 `NPC_DIALOG_LINES_PER_PAGE` 行），Space/Enter/点击翻页，末页再推进 → 关闭。
//  - 自造 fallback「您好，我是…愿阿拉德的微风指引您的旅途。」已删除：无任何文本时用 `NPC_DIALOG_EMPTY_TEXT`。

/** 纯数据任务信息（PvfQuestDef 的子集，便于纯逻辑测试）。 */
export interface NpcDialogQuestInfo {
  id: number
  name: string
  solveMsg: string
  conditionMsg: string
  dependMsg?: string
}

/** NPC 对话可用的数据子集（NpcDef 的子集）。 */
export interface NpcDialogDefLike {
  dialogs: Array<{ text: string }>
  questSpeech: string
  name?: string
  fieldName?: string
}

export type NpcDialogSource = 'custom' | 'quest-solve' | 'quest-progress' | 'dialogs' | 'quest-speech' | 'none'

export interface NpcDialogScript {
  /** 任务态标题（任务名，PVF quest.chn.str）；null = 不显示任务名。 */
  title: string | null
  /** 对话条目（每条可分多页）。 */
  entries: string[]
  source: NpcDialogSource
  /** 若来自任务：任务 id（溯源）。 */
  questId: number | null
}

/** 每页最大行数（对话框 (11,222,618,165) 现有版式：文本 y=by+42 起、行高 18、5 行到 y=336，底部按钮 y=351）。 */
export const NPC_DIALOG_LINES_PER_PAGE = 5
/** 对话文本换行宽度（对话框宽 618 − 56 = 562，与既有 `wrapLines(rawText, bw - 56, 12, false)` 一致）。 */
export const NPC_DIALOG_TEXT_WIDTH = 562

/** 无任何 PVF 对话文本时的占位（明示缺失，不再自造问候语）。 */
export const NPC_DIALOG_EMPTY_TEXT = '（无对话文本）'

/** 翻页提示（PC t97 截图未见此提示；保留为分页可用性提示，非 PVF 原文，文字为最小自造，见报告遗留）。 */
export const NPC_DIALOG_MORE_HINT = 'Space 下一页'
/** 末页（还有下一条对话）提示。 */
export const NPC_DIALOG_NEXT_HINT = 'Space 继续'

function nonEmpty(s: string | null | undefined): string {
  return (s ?? '').trim()
}

/**
 * 构建 NPC 对话脚本：
 *  - customText（如抽奖机占位提示）原样单条返回；
 *  - turnIn 非空 → 第一条可交付任务：标题 = 任务名；文本 = solveMsg || questSpeech || dialogs[0] || 空占位；
 *  - inProgress 非空 → 第一条相关进行中任务：标题 = 任务名；文本 = conditionMsg || questSpeech || dialogs[0] || 空占位；
 *  - 否则 → def.dialogs 全部文本（现状）；dialogs 为空才用 questSpeech；全无 → 空占位（source='none'）。
 */
export function buildNpcDialogScript(
  def: NpcDialogDefLike,
  opts: { turnIn?: NpcDialogQuestInfo[]; inProgress?: NpcDialogQuestInfo[]; customText?: string } = {},
): NpcDialogScript {
  const custom = nonEmpty(opts.customText)
  if (custom) return { title: null, entries: [custom], source: 'custom', questId: null }

  const dialogs = def.dialogs.map((d) => nonEmpty(d?.text)).filter((t) => t.length > 0)
  const speech = nonEmpty(def.questSpeech)

  const turnIn = opts.turnIn ?? []
  if (turnIn.length > 0) {
    const q = turnIn[0]
    const text = nonEmpty(q.solveMsg) || speech || dialogs[0] || NPC_DIALOG_EMPTY_TEXT
    return { title: nonEmpty(q.name) || null, entries: [text], source: 'quest-solve', questId: q.id }
  }
  const inProgress = opts.inProgress ?? []
  if (inProgress.length > 0) {
    const q = inProgress[0]
    const text = nonEmpty(q.conditionMsg) || speech || dialogs[0] || NPC_DIALOG_EMPTY_TEXT
    return { title: nonEmpty(q.name) || null, entries: [text], source: 'quest-progress', questId: q.id }
  }

  if (dialogs.length > 0) return { title: null, entries: dialogs, source: 'dialogs', questId: null }
  if (speech) return { title: null, entries: [speech], source: 'quest-speech', questId: null }
  return { title: null, entries: [NPC_DIALOG_EMPTY_TEXT], source: 'none', questId: null }
}

/** 把已按宽度换行的行数组按每页行数分页（至少 1 页；每页不超过 linesPerPage 行）。 */
export function paginateDialogLines(lines: string[], linesPerPage: number = NPC_DIALOG_LINES_PER_PAGE): string[][] {
  const per = Math.max(1, Math.floor(linesPerPage))
  if (lines.length === 0) return [[]]
  const pages: string[][] = []
  for (let i = 0; i < lines.length; i += per) pages.push(lines.slice(i, i + per))
  return pages
}

export interface DialogCursor {
  entryIdx: number
  pageIdx: number
}

/** 光标初始化。 */
export function initialDialogCursor(): DialogCursor {
  return { entryIdx: 0, pageIdx: 0 }
}

/**
 * 推进一次（Space/Enter/点击对话区）：当前条目还有下一页 → 翻页；否则进入下一条（合法时）；否则结束（done=true，调用方关闭对话）。
 * `pageCounts[i]` = 第 i 条对话的页数（≥1）。
 */
export function advanceDialogCursor(
  cursor: DialogCursor,
  pageCounts: number[],
): { cursor: DialogCursor; done: boolean } {
  const curPages = Math.max(1, pageCounts[cursor.entryIdx] ?? 1)
  if (cursor.pageIdx + 1 < curPages) {
    return { cursor: { entryIdx: cursor.entryIdx, pageIdx: cursor.pageIdx + 1 }, done: false }
  }
  if (cursor.entryIdx + 1 < pageCounts.length) {
    return { cursor: { entryIdx: cursor.entryIdx + 1, pageIdx: 0 }, done: false }
  }
  return { cursor, done: true }
}

/** 当前位置的提示：还有下一页 → 下一页；当前条目末页但还有下一条 → 继续；最后一条末页 → null（无提示）。 */
export function dialogCursorHint(cursor: DialogCursor, pageCounts: number[]): string | null {
  const curPages = Math.max(1, pageCounts[cursor.entryIdx] ?? 1)
  if (cursor.pageIdx + 1 < curPages) return NPC_DIALOG_MORE_HINT
  if (cursor.entryIdx + 1 < pageCounts.length) return NPC_DIALOG_NEXT_HINT
  return null
}

/** 页码标签（如 `(1/3)`）：PC t97 截图未见；仅在多页/多条时显示（配置化文案，见报告）。 */
export function dialogCursorCounter(cursor: DialogCursor, pageCounts: number[]): string {
  const totalPages = Math.max(1, pageCounts[cursor.entryIdx] ?? 1)
  return `(${cursor.pageIdx + 1}/${totalPages})`
}
