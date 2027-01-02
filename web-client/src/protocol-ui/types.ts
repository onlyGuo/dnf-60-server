// 协议交互模块（t22）的公共类型：挂载上下文、事件、渲染原语与可选背包数据。
// 本模块不依赖 main.ts 的内部实现：integrator 在 t20 把 DnfWebApp 的 renderer/text/client/状态适配成这里的接口即可。

import type { A12Callbacks } from '../a12Client'
import type { ProtocolCommands } from '../protocol/commands'

/** 协议 UI 需要的最小客户端面：A12Client 本身满足（protocol + callbacks）。 */
export interface ProtocolUiClient {
  readonly protocol: ProtocolCommands
  readonly callbacks: A12Callbacks
}

/** 面板内文本输入：由 integrator 适配 DOM 输入框或 window.prompt；返回 null 表示用户取消。 */
export type ProtocolPromptFn = (label: string, initial?: string) => string | null

/** 背包格（供拍卖上架 / 摆摊 / 物品锁需要槽位时使用）；integrator 从 main.ts 的 bagItems 适配。 */
export interface ProtocolUiBagItem {
  slot: number
  itemId: number
  count: number
  upgrade?: number
  durability?: number
  seal?: number
  locked?: boolean
}

/** 挂载上下文（init 参数）。所有状态获取器都应是「调用时取值」，不要缓存过期引用。 */
export interface ProtocolUiContext {
  client: ProtocolUiClient
  /** 可选：提示条（对应 main.ts 的 showToast）。 */
  toast?: (msg: string, durationTicks?: number) => void
  /** 可选：文本输入（未提供时带输入的动作只提示「需要输入」并返回）。 */
  prompt?: ProtocolPromptFn
  /** 可选：当前画面（town / dungeon / charselect …）；仅在 town 与 dungeon 渲染面板。 */
  getScreen?: () => string
  /** 可选：自身角色名 / actor（用于面板标题、判断队长等）。 */
  getSelfName?: () => string
  getSelfActorId?: () => number
  /** 可选：背包物品（拍卖上架、摆摊）；slot 为主背包槽位。 */
  getBagItems?: () => ProtocolUiBagItem[]
  /** 可选：当前毫秒时钟（默认 performance.now / Date.now），用于决斗计时上报。 */
  now?: () => number
  /** 可选：日志输出。 */
  log?: (msg: string) => void
  /** 可选：交易栏（space 4）放入/取回走既有的 1:19（A12Client.sendMoveItem），integrator 适配。 */
  sendMoveItem?: (srcWire: number, srcSlot: number, srcItem: number, count: number, dstWire: number, dstSlot: number, dstItem: number) => void
  /** 可选：面板打开/关闭时通知（integrator 可据此隐藏聊天输入、暂停移动输入等）。 */
  onPanelVisibilityChange?: (open: boolean) => void
}

/** 绘制原语：由 integrator 适配 GL2SpriteRenderer（drawRect/drawOutline）与 WebGLTextAtlas（drawText/measureWidth）。 */
export interface ProtocolDrawApi {
  rect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number): void
  outline(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number, t?: number): void
  text(
    text: string,
    x: number,
    y: number,
    opt?: { align?: 'left' | 'center' | 'right'; size?: number; r?: number; g?: number; b?: number; bold?: boolean },
  ): void
  measure(text: string, size?: number, bold?: boolean): number
}

/** render(ctx) 的参数（main.ts render() 末尾调用时传入）。 */
export interface ProtocolRenderCtx {
  draw: ProtocolDrawApi
  /** 鼠标位置，用于按钮 hover 高亮（可选）。 */
  mouseX?: number
  mouseY?: number
}

/** 面板 id；'none' 表示无面板。 */
export type ProtocolPanelId =
  | 'none'
  | 'party'
  | 'trade'
  | 'guild'
  | 'auction'
  | 'pvp'
  | 'friends'
  | 'store'
  | 'itemlock'
  | 'expert'

/** handleEvent 事件：画布鼠标点击 / 键盘 / 显式打开面板（供 HUD 按钮或快捷键接线）。 */
export type ProtocolUiEvent =
  | { type: 'click'; x: number; y: number }
  | { type: 'key'; code: string }
  | { type: 'open'; panel: ProtocolPanelId }

/** 命中矩形（每次 render 重建）。 */
export interface ProtocolHitRect {
  id: string
  x: number
  y: number
  w: number
  h: number
}

/** 主动发出的请求记录（供测试与调试观察；真实发包由 client.protocol 完成）。 */
export interface ProtocolUiActionRecord {
  action: string
  at: number
  detail?: string
}
