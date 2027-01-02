// 协议 UI 句柄与运行环境接口：state.ts 的回调聚合与 panels.ts/module.ts 共用。
// 只描述「模块能做什么」，不持有具体实现（实现见 module.ts 的 ProtocolUiModule）。

import type { ProtocolPanelId, ProtocolUiBagItem, ProtocolUiClient } from './types'
import type { ProtocolUiState } from './state'

export interface ProtocolUiHandle {
  /** UI 侧状态镜像（通知/回包驱动）。 */
  readonly state: ProtocolUiState
  /** 当前挂载的客户端面（protocol 发送门面 + callbacks）。 */
  readonly client: ProtocolUiClient
  /** 当前毫秒时钟（供决斗上报等计时）。 */
  now(): number
  /** 打开/切换面板（'none' 关闭）。 */
  openPanel(panel: ProtocolPanelId): void
  /** 0:83 摊位库存变化时，同步刷新已浏览摊位里该格的数量（0 则移除）。 */
  remountStoreListing(slot: number, left: number): void
}

/** 面板运行环境（integrator 适配 main.ts 的 toast / prompt / 背包数据）。 */
export interface ProtocolUiEnv extends ProtocolUiHandle {
  toast(msg: string, durationTicks?: number): void
  prompt(label: string, initial?: string): string | null
  bag(): ProtocolUiBagItem[]
  selfName(): string
  selfActor(): number
  /** 当前打开的面板（'none' 关闭）。 */
  currentPanel(): ProtocolPanelId
  /** 可选：main.ts 的 client.sendMoveItem（交易栏 space 4 放入/取回）。 */
  sendMoveItem?(srcWire: number, srcSlot: number, srcItem: number, count: number, dstWire: number, dstSlot: number, dstItem: number): void
}
