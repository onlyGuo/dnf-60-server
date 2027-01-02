// 协议交互模块的挂载实现（t22）。
// 导出 t11 §4.3 约定的 init / handleEvent / render / syncDomInputs / destroy 五个挂载点（见 index.ts）。
// 本模块不修改 main.ts / a12Client.ts / protocol/**：只读取 A12Callbacks 与 ProtocolCommands，并在 init 时就地包装回调（destroy 还原）。

import type {
  ProtocolHitRect,
  ProtocolPanelId,
  ProtocolRenderCtx,
  ProtocolUiBagItem,
  ProtocolUiClient,
  ProtocolUiContext,
  ProtocolUiEvent,
} from './types'
import { ProtocolUiState, attachCallbacks } from './state'
import type { ProtocolUiEnv } from './handle'
import { dispatchHit } from './actions'
import { PANEL_H, PANEL_W, PANEL_X, PANEL_Y, renderPanel } from './panels'
import { button, text } from './widgets'
import { ERROR_TEXT } from '../protocol/types'

/** 错误码 → 文案（协议层 ERROR_TEXT + 兜底）。 */
export function errorText(code: number): string {
  return ERROR_TEXT[code] || '未知错误'
}

/**
 * 协议 UI 模块。通常使用 index.ts 的单例挂载函数；需要隔离测试时可 `new ProtocolUiModule()` 后 init 自己的 ctx。
 */
export class ProtocolUiModule implements ProtocolUiEnv {
  readonly state = new ProtocolUiState()
  private ctx: ProtocolUiContext | null = null
  private detach: (() => void) | null = null
  private panel: ProtocolPanelId = 'none'
  private lastHits: ProtocolHitRect[] = []
  private lastOpenNotified = false
  private initialized = false

  // ------------------------------ ProtocolUiHandle / Env ------------------------------

  get client(): ProtocolUiClient {
    if (!this.ctx) throw new Error('ProtocolUiModule 未初始化（请先调用 init(ctx)）')
    return this.ctx.client
  }

  now(): number {
    if (this.ctx?.now) return this.ctx.now()
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
    return Date.now()
  }

  openPanel(panel: ProtocolPanelId): void {
    this.panel = panel
    this.lastHits = []
    this.notifyVisibility()
  }

  currentPanel(): ProtocolPanelId {
    return this.panel
  }

  /** 供测试/集成读取当前命中矩形（最近一次 render 的结果）。 */
  hits(): readonly ProtocolHitRect[] {
    return this.lastHits
  }

  remountStoreListing(slot: number, left: number): void {
    const br = this.state.storeBrowse
    if (!br || !br.ok) return
    const i = br.listings.findIndex(l => l.slot === slot)
    if (i < 0) return
    if (left <= 0) br.listings.splice(i, 1)
    else br.listings[i].count = left
    if (this.state.storeSelected >= br.listings.length) this.state.storeSelected = -1
  }

  toast(msg: string, durationTicks = 140): void {
    this.state.log(msg, 'info')
    this.ctx?.toast?.(msg, durationTicks)
  }

  prompt(label: string, initial = ''): string | null {
    if (!this.ctx?.prompt) {
      this.toast(`需要输入：${label}（未接入 prompt）`)
      return null
    }
    return this.ctx.prompt(label, initial)
  }

  bag(): ProtocolUiBagItem[] {
    return this.ctx?.getBagItems?.() ?? []
  }

  selfName(): string {
    return this.ctx?.getSelfName?.() ?? ''
  }

  selfActor(): number {
    return this.ctx?.getSelfActorId?.() ?? 0
  }

  sendMoveItem(srcWire: number, srcSlot: number, srcItem: number, count: number, dstWire: number, dstSlot: number, dstItem: number): void {
    this.ctx?.sendMoveItem?.(srcWire, srcSlot, srcItem, count, dstWire, dstSlot, dstItem)
  }

  // ------------------------------ 挂载生命周期 ------------------------------

  init(ctx: ProtocolUiContext): void {
    if (this.initialized) this.destroy()
    this.ctx = ctx
    // t39 RV-UI-07：destroy→init（换角色/重登）必须清掉旧队伍/邀请/拍卖/摊位等状态，不能只清日志。
    // 同一实例重复 init 也先重置，避免上一段连接的残留邀请被点击后向旧 actor 发包。
    this.state.reset()
    this.initialized = true
    this.detach = attachCallbacks(ctx.client.callbacks, this)
    this.lastOpenNotified = false
    ctx.log?.('协议 UI 已挂载（protocol-ui）')
  }

  destroy(): void {
    this.detach?.()
    this.detach = null
    this.initialized = false
    this.panel = 'none'
    this.lastHits = []
    if (this.lastOpenNotified) {
      this.ctx?.onPanelVisibilityChange?.(false)
      this.lastOpenNotified = false
    }
    // 卸载即清空状态（还原回调 + 关闭面板 + 复位 state）；需保留时由测试直接持有 state 对象，正式挂载走 init 重置。
    this.state.reset()
    this.ctx = null
  }

  get isInitialized(): boolean {
    return this.initialized
  }

  /** 面板可见性同步：main.ts 的 render() 末尾调用；无 DOM 输入框，仅在打开状态变化时通知 integrator。 */
  syncDomInputs(): void {
    this.notifyVisibility()
  }

  private notifyVisibility(): void {
    const open = this.panel !== 'none'
    if (open !== this.lastOpenNotified) {
      this.lastOpenNotified = open
      this.ctx?.onPanelVisibilityChange?.(open)
    }
  }

  private canRenderScreen(): boolean {
    const screen = this.ctx?.getScreen?.()
    if (!screen) return true
    return screen === 'town' || screen === 'dungeon' || screen === 'dungeon_select'
  }

  // ------------------------------ 事件 ------------------------------

  /**
   * 处理事件：click（画布逻辑坐标）/ key（'Escape' 关闭面板）/ open（打开面板）。
   * 返回 true 表示已消费，integrator 应停止继续处理本次点击/按键。
   */
  handleEvent(ev: ProtocolUiEvent): boolean {
    if (!this.initialized) return false
    if (ev.type === 'open') {
      this.openPanel(ev.panel)
      return true
    }
    if (ev.type === 'key') {
      if (ev.code === 'Escape' && this.panel !== 'none') {
        this.openPanel('none')
        return true
      }
      return false
    }
    if (ev.type !== 'click') return false
    // 先查最近一次 render 登记的命中矩形（面板内按钮/行 + 邀请横幅；倒序优先最上层）
    let hit: ProtocolHitRect | null = null
    for (let i = this.lastHits.length - 1; i >= 0; i--) {
      const h = this.lastHits[i]
      if (ev.x >= h.x && ev.x <= h.x + h.w && ev.y >= h.y && ev.y <= h.y + h.h) { hit = h; break }
    }
    if (hit) {
      const handled = dispatchHit(this, hit.id)
      this.syncDomInputs()
      return handled || true
    }
    // 面板打开时，点击面板内空白区也消费，避免穿透到游戏世界
    if (this.panel !== 'none') {
      if (ev.x >= PANEL_X && ev.x <= PANEL_X + PANEL_W && ev.y >= PANEL_Y && ev.y <= PANEL_Y + PANEL_H) return true
    }
    return false
  }

  // ------------------------------ 渲染 ------------------------------

  render(r: ProtocolRenderCtx): void {
    if (!this.initialized) {
      this.lastHits = []
      return
    }
    if (!this.canRenderScreen()) {
      this.lastHits = []
      return
    }
    // 面板打开时渲染面板；未打开时仅渲染邀请横幅（组队/交易/公会/师徒）。
    // renderPanel 内部会重置 panels 模块的命中列表；横幅命中另行收集。
    const panelHits = this.panel === 'none' ? [] : renderPanel(this, r)
    const bannerHits = this.panel === 'none' ? this.renderInviteBanners(r) : []
    this.lastHits = [...panelHits, ...bannerHits]
  }

  /** 未打开面板时，在有邀请（组队/交易/公会/师徒）时显示顶部横幅（可点击接受/拒绝）。 */
  private renderInviteBanners(r: ProtocolRenderCtx): ProtocolHitRect[] {
    const hits: ProtocolHitRect[] = []
    const hit = (id: string, x: number, y: number, w: number, h: number) => { hits.push({ id, x, y, w, h }) }
    let y = 6
    const st = this.state
    const banner = (line: string, left: [string, string], right: [string, string]) => {
      const x = 110
      const w = 420
      r.draw.rect(x, y, w, 30, 0.08, 0.07, 0.04, 0.95)
      r.draw.outline(x, y, w, 30, 0.9, 0.78, 0.4, 1, 1)
      text(r, line, x + 8, y + 8, 'gold', 11)
      button(r, hit, left[0], x + w - 118, y + 5, 52, 20, left[1], { size: 10 })
      button(r, hit, right[0], x + w - 62, y + 5, 52, 20, right[1], { size: 10 })
      y += 34
    }
    if (st.partyInvitePending && st.partyInvite) banner(`组队邀请：actor ${st.partyInvite.actor}`, ['party:accept', '接受'], ['party:reject', '拒绝'])
    if (st.tradeInvite) banner(`交易邀请：actor ${st.tradeInvite.actor}`, ['trade:accept', '接受'], ['trade:reject', '拒绝'])
    if (st.guildInvite) banner(`公会邀请：${st.guildInvite.guildName}（${st.guildInvite.inviterName}）`, ['guild:accept', '接受'], ['guild:reject', '拒绝'])
    if (st.mentorInvite) banner(`师徒邀请：${st.mentorInvite.name}（Lv.${st.mentorInvite.level}）`, ['friends:mentor_accept', '接受'], ['friends:mentor_reject', '拒绝'])
    return hits
  }
}
