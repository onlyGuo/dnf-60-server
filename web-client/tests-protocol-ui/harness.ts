// tests-protocol-ui 公共夹具：假 draw（记录绘制文本/矩形）、假客户端（收集 protocol 发送）、上下文构造。
import { ProtocolUiModule } from '../src/protocol-ui/module'
import { createCollectingSender } from '../src/protocol/index'
import type { A12Callbacks } from '../src/a12Client'
import type { ProtocolDrawApi, ProtocolRenderCtx, ProtocolUiBagItem, ProtocolUiClient, ProtocolUiContext } from '../src/protocol-ui/types'

export interface RecordingDraw extends ProtocolDrawApi {
  texts: Array<{ text: string; x: number; y: number; size: number; align: string }>
  rects: number
  outlines: number
}

/** 假 draw：measure 用等宽近似（CJK 按 size，ASCII 按 0.6*size），保证文字不溢出判定稳定。 */
export function makeDraw(): RecordingDraw {
  const d: RecordingDraw = {
    texts: [],
    rects: 0,
    outlines: 0,
    rect: () => { d.rects++ },
    outline: () => { d.outlines++ },
    text: (text, x, y, opt) => {
      d.texts.push({ text, x, y, size: opt?.size ?? 12, align: opt?.align ?? 'left' })
    },
    measure: (s, size = 12) => {
      let w = 0
      for (const ch of s) w += ch.charCodeAt(0) > 0x2e7f ? size : size * 0.6
      return w
    },
  }
  return d
}

export interface PromptAnswers {
  [labelStarts: string]: string | null
}

export interface Harness {
  mod: ProtocolUiModule
  sent: Array<{ id: number; body: Uint8Array }>
  callbacks: A12Callbacks
  ctx: ProtocolUiContext
  draw: RecordingDraw
  toasts: string[]
  logs: string[]
  bagItems: ProtocolUiBagItem[]
  visibility: boolean[]
  rctx(): ProtocolRenderCtx
  /** 渲染当前面板并返回命中列表。 */
  renderHits(): Array<{ id: string; x: number; y: number; w: number; h: number }>
  click(id: string): boolean
}

export function makeHarness(opts: {
  prompt?: ((label: string, initial?: string) => string | null) | null
  screen?: string
  bag?: ProtocolUiBagItem[]
  selfName?: string
  selfActor?: number
} = {}): Harness {
  const { sent, commands } = createCollectingSender()
  const callbacks: A12Callbacks = {}
  const client: ProtocolUiClient = { protocol: commands, callbacks }
  const mod = new ProtocolUiModule()
  const toasts: string[] = []
  const logs: string[] = []
  const visibility: boolean[] = []
  const bagItems = opts.bag ?? []
  const h = {
    mod,
    sent,
    callbacks,
    toasts,
    logs,
    bagItems,
    visibility,
    draw: makeDraw(),
  } as unknown as Harness
  h.ctx = {
    client,
    toast: (m: string) => { toasts.push(m) },
    // prompt 显式传 null 表示「未接入 prompt」（actions 会降级提示）；不传则默认返回 null（用户取消）。
    prompt: opts.prompt === null ? undefined : (opts.prompt ?? (() => null)),
    getScreen: () => opts.screen ?? 'town',
    getSelfName: () => opts.selfName ?? '测试者',
    getSelfActorId: () => opts.selfActor ?? 100,
    getBagItems: () => bagItems,
    log: (m: string) => { logs.push(m) },
    onPanelVisibilityChange: (open: boolean) => { visibility.push(open) },
  }
  h.rctx = () => ({ draw: h.draw, mouseX: 0, mouseY: 0 })
  h.renderHits = () => {
    h.draw = makeDraw()
    mod.render({ draw: h.draw, mouseX: 0, mouseY: 0 })
    return mod.hits().map(x => ({ ...x }))
  }
  h.click = (id: string) => {
    const hit = h.mod.hits().find(x => x.id === id)
    if (!hit) throw new Error(`命中矩形不存在：${id}（当前：${h.mod.hits().map(x => x.id).join(', ')}）`)
    return mod.handleEvent({ type: 'click', x: hit.x + Math.floor(hit.w / 2), y: hit.y + Math.floor(hit.h / 2) })
  }
  return h
}

/** 从绘制文本里找包含某子串的条目。 */
export function hasText(d: RecordingDraw, sub: string): boolean {
  return d.texts.some(t => t.text.includes(sub))
}
