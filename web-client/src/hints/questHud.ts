// t121（t109 HINT-QUEST-02/04）：任务面板显示文案/徽章 + NPC 任务气泡（纯逻辑，无 DOM/GL 依赖）。
// 依据 t97 `docs/verify/pc-observed-behavior-2027-01-02.md` §6 的 `analysis/capture-pc-obs/raw/state-05.png` 实拍（本轮放大原图逐项核对）：
//  - 右侧任务窗口标题「进行中的任务 (Q)」——括号内是快捷键提示 Q（t97 §6 文字记录里的「(0)」是 OCR 误读，不是计数）；
//    条目 = 徽章 + NPC 头像 + 任务名 + 右端复选框；徽章实测：主线 / 已完成 / 重复（左侧任务详情窗徽章：普通）。
//  - 左侧任务详情窗口标题「[普通] 与赛丽亚的初次见面」= 任务名（grade 徽章 普通）；正文「找赛丽亚谈谈。」= quest.chn.str conditionMsg。
//  - 任务面板「进行中的任务 (N)」计数为调用方传入的当前列表数量（PC 截图只有 (Q) 快捷键提示，无 (N) 计数 → 计数样式为补充、标待证）。
//  - 气泡文本来源 PVF `PvfQuestDef.conditionMsg`（Quest.chn.str；无任务/无 conditionMsg 不显示，不臆造）。
//  - PC 触发时机/位置未实测（t97 state-05 为对话框打开时；未录屏 NPC 靠近行为）→ 最小实现：玩家靠近 NPC（≤ 既有交互距离 95）
//    时在 NPC 头顶绘制气泡；样式/位置为近似，见 docs/verify/t121-hint-batch4.md 遗留。

export interface QuestHudQuest {
  id: number
  name: string
  grade: string
  rewardType: string
  minLevel?: number
  conditionMsg?: string
  solveMsg?: string
}

export interface QuestBadge {
  tag: string
  r: number
  g: number
  b: number
}

/**
 * 任务 grade/rewardType → 徽章文案与颜色。
 * PC t97 state-05 实测徽章文案**不带方括号**：主线 / 已完成 / 重复（左窗为 普通）；转职/觉醒/紧急/成就/修炼为既有自造徽章
 * （PC 未见，保留并如实标注为待证）。
 */
export function questGradeBadge(grade: string, rewardType: string, name: string): QuestBadge {
  const rt = rewardType.toLowerCase()
  const g = grade.toLowerCase()
  if (rt.includes('grow') || name.includes('转职')) return { tag: '转职', r: 1.0, g: 0.56, b: 0.92 }
  if (rt.includes('awak') || name.includes('觉醒')) return { tag: '觉醒', r: 1.0, g: 0.42, b: 0.36 }
  if (g.includes('epic')) return { tag: '主线', r: 1.0, g: 0.78, b: 0.25 }
  if (g.includes('urgent')) return { tag: '紧急', r: 1.0, g: 0.45, b: 0.35 }
  if (g.includes('achievement') || g.includes('title')) return { tag: '成就', r: 0.55, g: 0.86, b: 1.0 }
  if (g.includes('daily') || g.includes('repeat')) return { tag: '重复', r: 0.52, g: 0.94, b: 0.65 }
  if (g.includes('training')) return { tag: '修炼', r: 0.75, g: 0.85, b: 1.0 }
  return { tag: '普通', r: 0.90, g: 0.90, b: 0.92 }
}

/**
 * 任务列表条目徽章：可交付（`evaluateQuestProgress.ready`）→「已完成」（PC t97 state-05 第二行徽章）；否则按 grade/rewardType。
 * 仅显示层判定（不改变任务状态机/可交付判定本身）。
 */
export function questBadgeFor(q: { grade: string; rewardType: string; name: string }, ready = false): QuestBadge {
  if (ready) return { tag: '已完成', r: 1.0, g: 0.86, b: 0.42 }
  return questGradeBadge(q.grade, q.rewardType, q.name)
}

/** 任务面板文案（PC t97 state-05 实测 + 空态/计数为最小自定，PC 未实测 → 待证）。 */
export const QUEST_PANEL_TEXTS = {
  /** PC t97 state-05 实测标题：进行中的任务 (Q)（Q 为快捷键提示）。 */
  windowTitleActive: '进行中的任务 (Q)',
  windowTitleFilteredPrefix: '任务 · ',
  inProgressHeader: '进行中的任务',
  acceptableHeader: '可接受的任务',
  emptyInProgress: '暂无进行中的任务',
  emptyAcceptable: '暂无可接受的任务',
  /** PC t97 state-05 底部「已接取任务」区（截图被对话框部分遮挡；最小近似）。 */
  acceptedSection: '已接取任务',
} as const

/** 任务面板窗口标题：未按 NPC 过滤 → PC 实测「进行中的任务 (Q)」；按 NPC 过滤 → 既有「任务 · NPC」。 */
export function questPanelWindowTitle(npcFieldName?: string | null): string {
  const f = (npcFieldName ?? '').trim()
  return f ? `${QUEST_PANEL_TEXTS.windowTitleFilteredPrefix}${f}` : QUEST_PANEL_TEXTS.windowTitleActive
}

/** 任务列表分区标题（含计数）：tab 0 → 「进行中的任务 (N)」；tab 1 → 「可接受的任务 (N)」。 */
export function questPanelHeaderText(tab: 0 | 1, count: number): string {
  const n = Math.max(0, Math.floor(Number(count)) || 0)
  return `${tab === 0 ? QUEST_PANEL_TEXTS.inProgressHeader : QUEST_PANEL_TEXTS.acceptableHeader} (${n})`
}

/** 任务列表空态文案（PC 未实测；替换旧自造「暂无执行中的任务」/「暂无可接受的新任务」）。 */
export function questPanelEmptyText(tab: 0 | 1): string {
  return tab === 0 ? QUEST_PANEL_TEXTS.emptyInProgress : QUEST_PANEL_TEXTS.emptyAcceptable
}

/** 底部「已接取任务」区标签（PC t97 state-05 底部的区名；计数为补充）。 */
export function questAcceptedSectionText(activeCount: number): string {
  const n = Math.max(0, Math.floor(Number(activeCount)) || 0)
  return `${QUEST_PANEL_TEXTS.acceptedSection} (${n})`
}

// ---- HINT-QUEST-04：NPC 任务气泡 ----

/** 玩家靠近 NPC 的显示半径（与既有 Space/X 交互距离 95 一致；PC 触发时机未实测 → 最小近似、待证）。 */
export const NPC_QUEST_BUBBLE_RANGE = 95

export interface QuestBubbleInfo {
  questId: number
  questName: string
  gradeTag: string
  /** 气泡文本：PVF `conditionMsg`（空白折叠为单行；空则不显示）。 */
  text: string
  from: 'in-progress' | 'turn-in'
}

function bubbleText(q: QuestHudQuest | null | undefined): string {
  const raw = (q?.conditionMsg ?? '').replace(/\s+/g, ' ').trim()
  return raw
}

/**
 * 根据 NPC 相关任务状态产出 NPC 气泡：
 *  - 优先进行中（`inProgress`）的第一条非空 `conditionMsg`（PC t97 state-05「找赛丽亚谈谈。」= quest.chn.str conditionMsg）；
 *  - 其次可交付（`turnIn`）的第一条非空 `conditionMsg`；
 *  - 无相关任务 / conditionMsg 为空 → null（不显示，不臆造）。
 * 不改任务状态机（入参来自既有 `getNpcQuestStatus`）。
 */
export function buildNpcQuestBubble(opts: {
  inProgress?: ReadonlyArray<QuestHudQuest>
  turnIn?: ReadonlyArray<QuestHudQuest>
}): QuestBubbleInfo | null {
  for (const [list, from] of [
    [opts.inProgress ?? [], 'in-progress'],
    [opts.turnIn ?? [], 'turn-in'],
  ] as const) {
    for (const q of list) {
      const text = bubbleText(q)
      if (!text) continue
      return {
        questId: q.id,
        questName: q.name,
        gradeTag: questGradeBadge(q.grade, q.rewardType, q.name).tag,
        text,
        from,
      }
    }
  }
  return null
}
