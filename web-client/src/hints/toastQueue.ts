// t116（t109 HINT-TOAST-01）：showToast 队列化（FIFO，按 durationTicks 计时，多条依次显示，不再后写覆盖前写）。
// 纯逻辑模块（无 DOM/GL 依赖），main.ts 的 showToast 入队、fixedStep 每帧 tick，渲染沿用 statusToast/statusToastTimer 字段。
//  - 队列上限与同文案去重可配置（options）：默认 maxQueue=8（不含当前显示项），dedupe=true。
//  - PC 实测未观测到 toast 样式/时长（t97 §6 `待证`）；时长默认沿用 main.ts 既有 180 ticks @60Hz，样式沿用现渲染。

export interface ToastItem {
  text: string
  /** 剩余显示帧数（ticks @60Hz，每帧 -1）。 */
  remaining: number
}

export interface ToastQueueOptions {
  /** 排队上限（不含当前显示项）；超出时丢弃最旧的排队项。默认 8。 */
  maxQueue?: number
  /** 同文案去重：与当前显示或队列中已有相同文案时不再重复入队（当前项则刷新时长）。默认 true。 */
  dedupe?: boolean
}

export interface ToastQueueState {
  /** 当前正在显示的提示（null = 无）。 */
  current: ToastItem | null
  /** 等待显示的提示（FIFO）。 */
  queue: ToastItem[]
  /** 因队列上限被丢弃的条数（诊断）。 */
  dropped: number
}

export const DEFAULT_TOAST_TICKS = 180
export const DEFAULT_TOAST_MAX_QUEUE = 8

export function createToastQueue(): ToastQueueState {
  return { current: null, queue: [], dropped: 0 }
}

function normalizeTicks(durationTicks: number | undefined): number {
  const n = Math.floor(Number(durationTicks))
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TOAST_TICKS
  return n
}

/**
 * 入队一条提示：无当前项 → 直接显示；否则排队。返回新状态（不修改入参）。
 *  - dedupe：同文案在队列中已存在 → 忽略本次；与当前显示相同 → 刷新当前剩余时长（不重复排队）。
 *  - maxQueue：排队超限时丢弃最旧的排队项（保留最新提示）。
 */
export function enqueueToast(
  state: ToastQueueState,
  msg: string,
  durationTicks: number = DEFAULT_TOAST_TICKS,
  opts: ToastQueueOptions = {},
): ToastQueueState {
  const text = String(msg ?? '')
  if (!text) return state
  const dedupe = opts.dedupe ?? true
  const maxQueue = Math.max(1, Math.floor(Number(opts.maxQueue)) || DEFAULT_TOAST_MAX_QUEUE)
  const ticks = normalizeTicks(durationTicks)
  if (dedupe) {
    if (state.current && state.current.text === text) {
      return { ...state, current: { text, remaining: ticks } }
    }
    if (state.queue.some((q) => q.text === text)) return state
  }
  const item: ToastItem = { text, remaining: ticks }
  if (!state.current) return { ...state, current: item }
  const queue = [...state.queue, item]
  let dropped = state.dropped
  while (queue.length > maxQueue) {
    queue.shift()
    dropped++
  }
  return { ...state, queue, dropped }
}

/**
 * 推进一帧：当前项剩余帧数 -1，归零则弹出队列下一项；无当前项且队列非空则弹出。返回新状态。
 */
export function tickToastQueue(state: ToastQueueState): ToastQueueState {
  if (!state.current) {
    if (state.queue.length === 0) return state
    const [first, ...rest] = state.queue
    return { ...state, current: first, queue: rest }
  }
  const remaining = state.current.remaining - 1
  if (remaining > 0) return { ...state, current: { ...state.current, remaining } }
  if (state.queue.length === 0) return { ...state, current: null }
  const [first, ...rest] = state.queue
  return { ...state, current: first, queue: rest }
}

/** 当前应显示的文案（空串 = 不显示）；供 main.ts 同步 statusToast。 */
export function toastCurrentText(state: ToastQueueState): string {
  return state.current ? state.current.text : ''
}

/** 当前剩余帧数（0 = 不显示）；供 main.ts 同步 statusToastTimer。 */
export function toastCurrentTicks(state: ToastQueueState): number {
  return state.current ? state.current.remaining : 0
}
