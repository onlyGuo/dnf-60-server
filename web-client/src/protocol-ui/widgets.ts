// 协议 UI 的绘制小部件：所有坐标都在 960×480 的逻辑坐标系内（游戏区 0..640，聊天栏 640..960）。
// 仅调用 ProtocolRenderCtx.draw 原语，不直接依赖 WebGL。

import type { ProtocolRenderCtx } from './types'

export type DrawTone = 'info' | 'ok' | 'warn' | 'err' | 'title' | 'dim' | 'gold'

export const TONE_COLORS: Record<DrawTone, { r: number; g: number; b: number }> = {
  info: { r: 0.9, g: 0.92, b: 0.96 },
  ok: { r: 0.62, g: 0.95, b: 0.66 },
  warn: { r: 1.0, g: 0.86, b: 0.45 },
  err: { r: 1.0, g: 0.55, b: 0.5 },
  title: { r: 0.98, g: 0.9, b: 0.68 },
  dim: { r: 0.62, g: 0.66, b: 0.72 },
  gold: { r: 1.0, g: 0.82, b: 0.35 },
}

export type HitSink = (id: string, x: number, y: number, w: number, h: number) => void

export function text(r: ProtocolRenderCtx, s: string, x: number, y: number, tone: DrawTone = 'info', size = 12, align: 'left' | 'center' | 'right' = 'left', bold = false): void {
  const c = TONE_COLORS[tone]
  r.draw.text(s, x, y, { align, size, r: c.r, g: c.g, b: c.b, bold })
}

/** 半透明背景面板 + 标题栏 + 关闭按钮。返回内容区起始 y。 */
export function frame(r: ProtocolRenderCtx, hit: HitSink, title: string, x: number, y: number, w: number, h: number): number {
  r.draw.rect(x, y, w, h, 0.05, 0.06, 0.1, 0.94)
  r.draw.outline(x, y, w, h, 0.78, 0.68, 0.42, 1, 2)
  r.draw.rect(x + 2, y + 2, w - 4, 22, 0.2, 0.17, 0.1, 0.95)
  text(r, title, x + 10, y + 6, 'title', 13, 'left', true)
  button(r, hit, 'ui:close', x + w - 24, y + 4, 20, 18, '×', { size: 12 })
  return y + 30
}

export interface ButtonOpts {
  size?: number
  disabled?: boolean
  active?: boolean
}

/** 画一个按钮并登记命中矩形（id 供 handleEvent 分发）。 */
export function button(r: ProtocolRenderCtx, hit: HitSink, id: string, x: number, y: number, w: number, h: number, label: string, opts: ButtonOpts = {}): void {
  const hover = r.mouseX !== undefined && r.mouseY !== undefined
    && r.mouseX >= x && r.mouseX <= x + w && r.mouseY >= y && r.mouseY <= y + h
  const base = opts.disabled ? [0.22, 0.23, 0.26] : opts.active ? [0.36, 0.28, 0.14] : [0.16, 0.2, 0.3]
  const k = hover && !opts.disabled ? 1.25 : 1
  r.draw.rect(x, y, w, h, Math.min(1, base[0] * k), Math.min(1, base[1] * k), Math.min(1, base[2] * k), 0.96)
  r.draw.outline(x, y, w, h, 0.72, 0.62, 0.38, opts.disabled ? 0.4 : 0.95, 1)
  const sz = opts.size ?? 11
  text(r, label, x + w / 2, y + Math.max(2, Math.floor((h - sz) / 2)), opts.disabled ? 'dim' : 'info', sz, 'center')
  if (!opts.disabled) hit(id, x, y, w, h)
}

/** 一条可点击的列表行（选中态高亮）。 */
export function row(r: ProtocolRenderCtx, hit: HitSink, id: string, x: number, y: number, w: number, h: number, label: string, selected: boolean, tone: DrawTone = 'info', size = 11): void {
  r.draw.rect(x, y, w, h, selected ? 0.28 : 0.1, selected ? 0.24 : 0.12, selected ? 0.14 : 0.18, 0.92)
  r.draw.outline(x, y, w, h, selected ? 0.95 : 0.35, selected ? 0.78 : 0.4, selected ? 0.35 : 0.45, 0.8, 1)
  text(r, label, x + 6, y + Math.max(1, Math.floor((h - size) / 2)), tone, size)
  hit(id, x, y, w, h)
}

/** 多行文本（自动截断到 maxW 像素，超出以 … 结尾）。 */
export function clipText(r: ProtocolRenderCtx, s: string, maxW: number, size = 11): string {
  if (r.draw.measure(s, size) <= maxW) return s
  let out = s
  while (out.length > 1 && r.draw.measure(out + '…', size) > maxW) out = out.slice(0, -1)
  return out + '…'
}
