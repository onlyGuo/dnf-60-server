// 协议交互模块对外出口（t22）。
// 集成方式（t20，main.ts）：
//   import * as protocolUi from './protocol-ui'
//   1) 进城镇/挂回调时：protocolUi.init({ client: this.client, toast: (m, d) => this.showToast(m, d), prompt: ..., getScreen: () => this.screen, getSelfName: ..., getSelfActorId: ..., getBagItems: ..., sendMoveItem: (...) => this.client.sendMoveItem(...) })
//   2) 输入分发（mousedown/mouseup 的 click、Escape 键、HUD 按钮）：if (protocolUi.handleEvent({ type: 'click', x, y })) return
//   3) render() 末尾：protocolUi.render({ draw: adaptDraw(this.renderer, this.text), mouseX, mouseY })
//   4) 每次面板可见性可能变化后：protocolUi.syncDomInputs()
//   5) 断开/回登录：protocolUi.destroy()（还原回调 + 关闭面板 + 复位 state，t39 RV-UI-07）
// 说明：渲染坐标是 960×480 逻辑坐标（与 main.ts 画布一致），draw 适配器把 rect→renderer.drawRect、outline→renderer.drawOutline、text→textAtlas.drawText、measure→textAtlas.measureWidth。

export * from './types'
export { ProtocolUiState, attachCallbacks } from './state'
export type { ProtocolUiHandle, ProtocolUiEnv } from './handle'
export { ProtocolUiModule, errorText } from './module'
export { dispatchHit } from './actions'
export { PANEL_X, PANEL_Y, PANEL_W, PANEL_H, PANEL_TITLES, currentHits, hitAt, renderPanel } from './panels'
export { TONE_COLORS, button, clipText, frame, row, text } from './widgets'

import type { ProtocolRenderCtx, ProtocolUiContext, ProtocolUiEvent } from './types'
import { ProtocolUiModule } from './module'

/** 模块单例（浏览器运行时一个实例；Node 测试用 new ProtocolUiModule() 隔离）。 */
export const protocolUi = new ProtocolUiModule()

/** 挂载（t11 §4.3 接口①）：安装回调聚合并重置全部 UI 状态（t39 RV-UI-07，不再只清日志）。可重复调用（会先还原上次挂载的回调再重装）。 */
export function init(ctx: ProtocolUiContext): void {
  protocolUi.init(ctx)
}

/** 事件处理（接口②）：click(x,y) / key(code) / open(panel)。返回是否已消费。 */
export function handleEvent(ev: ProtocolUiEvent): boolean {
  return protocolUi.handleEvent(ev)
}

/** 渲染（接口③）：在 main.ts render() 内调用（面板打开时绘制面板；否则仅在收到邀请时画横幅）。 */
export function render(ctx: ProtocolRenderCtx): void {
  protocolUi.render(ctx)
}

/** DOM 输入状态同步（接口④）：面板可见性变化时通知 integrator（无新增 DOM 元素）。 */
export function syncDomInputs(): void {
  protocolUi.syncDomInputs()
}

/** 卸载（接口⑤）：还原被包装的回调、关闭面板、重置 state。 */
export function destroy(): void {
  protocolUi.destroy()
}

/** 查询当前模块是否已挂载。 */
export function isInitialized(): boolean {
  return protocolUi.isInitialized
}
