import { INPUT } from './types'

// Per-frame Hardware Input Snapshot Manager (60Hz fixed logic tick):
// NEVER triggers game actions inside DOM keydown/keyup/mousedown handlers!
// Instead records hardware state into bitmaps & queues that are sampled ONCE per logic tick.

const BLOCKED_CODES = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'Tab',
  'AltLeft',
  'AltRight',
])

export interface FrameInputSnapshot {
  mask: number
  justPressedCodes: ReadonlySet<string>
  heldCodes: ReadonlySet<string>
  mouseX: number
  mouseY: number
  mouseDownX: number
  mouseDownY: number
  mouseDown: boolean
  mousePressed: boolean      // button-0 mousedown this tick (for starting drags only)
  mouseClicked: boolean      // button-0 mouseup this tick without dragging (< 6px)
  mouseJustReleased: boolean // button-0 mouseup this tick
  mouseDoubleClicked: boolean
  mouseRightClicked: boolean
  wheelDelta: number
}

/** 键位配置（来自版本 profile lineA.input；旧 input.ts 写死的键位外置，PC 键位实测属 MOVE-07 P1 待 t4）。 */
export interface InputKeyConfig {
  left: string
  right: string
  up: string
  down: string
  jump: string
  attack: string
  skill1: string
  dashKeys: string[]
  dashTapWindowFrames: number
}

const DEFAULT_INPUT_KEYS: InputKeyConfig = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  jump: 'KeyC',
  attack: 'KeyX',
  skill1: 'KeyZ',
  dashKeys: ['ShiftLeft', 'ShiftRight'],
  dashTapWindowFrames: 16,
}

export class InputSampler {
  private held = new Set<string>()
  private pendingPressed = new Set<string>()
  private tickJustPressed = new Set<string>()
  private tickHeld = new Set<string>()
  private keys: InputKeyConfig = { ...DEFAULT_INPUT_KEYS }

  // Double-tap dash detection in 60Hz logic frames (window = profile lineA.input.dashTapWindowFrames, default 16)
  private frameCounter = 0
  private lastLeftTapFrame = -100
  private lastRightTapFrame = -100
  private dashLatchedDir: -1 | 0 | 1 = 0

  // Logical mouse state (mapped to 960x480)
  private mx = 320
  private my = 240
  private downX = 320
  private downY = 240
  private maxDragDist = 0
  private mDown = false
  private pendingPress = false
  private pendingClick = false
  private pendingRelease = false
  private pendingDblClick = false
  private pendingRightClick = false
  private pendingWheel = 0

  private onKeyDown: (e: KeyboardEvent) => void
  private onKeyUp: (e: KeyboardEvent) => void
  private onBlur: () => void
  private onMouseMove: (e: MouseEvent) => void
  private onMouseDown: (e: MouseEvent) => void
  private onMouseUp: (e: MouseEvent) => void
  private onDblClick: (e: MouseEvent) => void
  private onContextMenu: (e: MouseEvent) => void
  private onWheel: (e: WheelEvent) => void

  constructor(private canvas: HTMLCanvasElement, private logicalW = 960, private logicalH = 480) {
    const isTypingInInput = () => {
      const el = document.activeElement
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
    }

    this.onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput()) {
        if (e.code === 'Escape') (document.activeElement as HTMLElement)?.blur()
        return
      }
      if (BLOCKED_CODES.has(e.code)) e.preventDefault()
      if (!this.held.has(e.code)) {
        this.pendingPressed.add(e.code)
      }
      this.held.add(e.code)
    }

    this.onKeyUp = (e: KeyboardEvent) => {
      if (!isTypingInInput() && BLOCKED_CODES.has(e.code)) e.preventDefault()
      this.held.delete(e.code)
    }

    this.onBlur = () => {
      this.held.clear()
      this.mDown = false
      this.dashLatchedDir = 0
    }

    const updateMouseCoords = (e: MouseEvent) => {
      const rect = this.canvas.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      this.mx = ((e.clientX - rect.left) / rect.width) * this.logicalW
      this.my = ((e.clientY - rect.top) / rect.height) * this.logicalH
    }

    this.onMouseMove = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (this.mDown) {
        this.maxDragDist = Math.max(this.maxDragDist, Math.hypot(this.mx - this.downX, this.my - this.downY))
      }
    }
    this.onMouseDown = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (e.button === 0) {
        this.mDown = true
        this.downX = this.mx
        this.downY = this.my
        this.maxDragDist = 0
        this.pendingPress = true
      } else if (e.button === 2) {
        this.pendingRightClick = true
      }
    }
    this.onMouseUp = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (e.button === 0) {
        if (this.mDown) {
          this.maxDragDist = Math.max(this.maxDragDist, Math.hypot(this.mx - this.downX, this.my - this.downY))
          if (this.maxDragDist < 6) {
            this.pendingClick = true
          }
        }
        this.mDown = false
        this.pendingRelease = true
      }
    }
    this.onDblClick = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (e.button === 0) this.pendingDblClick = true
    }
    this.onContextMenu = (e: MouseEvent) => e.preventDefault()
    this.onWheel = (e: WheelEvent) => {
      this.pendingWheel += Math.sign(e.deltaY)
    }

    window.addEventListener('keydown', this.onKeyDown, { passive: false })
    window.addEventListener('keyup', this.onKeyUp, { passive: false })
    window.addEventListener('blur', this.onBlur)
    canvas.addEventListener('mousemove', this.onMouseMove)
    canvas.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mouseup', this.onMouseUp)
    canvas.addEventListener('dblclick', this.onDblClick)
    canvas.addEventListener('contextmenu', this.onContextMenu)
    canvas.addEventListener('wheel', this.onWheel, { passive: true })
  }

  /** Sample complete input state ONCE at the start of a fixed 60Hz logic tick. */
  sampleFrame(): FrameInputSnapshot {
    this.frameCounter++
    this.tickJustPressed.clear()
    for (const c of this.pendingPressed) this.tickJustPressed.add(c)
    this.pendingPressed.clear()
    this.tickHeld.clear()
    for (const c of this.held) this.tickHeld.add(c)

    const K = this.keys
    const leftDown = this.held.has(K.left)
    const rightDown = this.held.has(K.right)
    const upDown = this.held.has(K.up)
    const downDown = this.held.has(K.down)

    // Classic DNF double-tap -> dash latch (window from version profile, not hardcoded)
    if (this.tickJustPressed.has(K.left)) {
      if (this.frameCounter - this.lastLeftTapFrame <= K.dashTapWindowFrames) this.dashLatchedDir = -1
      this.lastLeftTapFrame = this.frameCounter
    }
    if (this.tickJustPressed.has(K.right)) {
      if (this.frameCounter - this.lastRightTapFrame <= K.dashTapWindowFrames) this.dashLatchedDir = 1
      this.lastRightTapFrame = this.frameCounter
    }
    if ((this.dashLatchedDir === -1 && !leftDown) || (this.dashLatchedDir === 1 && !rightDown)) {
      if (!upDown && !downDown) this.dashLatchedDir = 0
    }

    let m = 0
    if (leftDown) m |= INPUT.LEFT
    if (rightDown) m |= INPUT.RIGHT
    if (upDown) m |= INPUT.UP
    if (downDown) m |= INPUT.DOWN
    if (this.held.has(K.jump)) m |= INPUT.JUMP
    if (this.held.has(K.attack)) m |= INPUT.ATTACK
    if (this.held.has(K.skill1)) m |= INPUT.SKILL1
    if (K.dashKeys.some((c) => this.held.has(c)) || this.dashLatchedDir !== 0) {
      m |= INPUT.DASH
    }

    const snap: FrameInputSnapshot = {
      mask: m,
      justPressedCodes: this.tickJustPressed,
      heldCodes: this.tickHeld,
      mouseX: this.mx,
      mouseY: this.my,
      mouseDownX: this.downX,
      mouseDownY: this.downY,
      mouseDown: this.mDown,
      mousePressed: this.pendingPress,
      mouseClicked: this.pendingClick,
      mouseJustReleased: this.pendingRelease,
      mouseDoubleClicked: this.pendingDblClick,
      mouseRightClicked: this.pendingRightClick,
      wheelDelta: this.pendingWheel,
    }

    this.pendingPress = false
    this.pendingClick = false
    this.pendingRelease = false
    this.pendingDblClick = false
    this.pendingRightClick = false
    this.pendingWheel = 0
    return snap
  }

  /** 注入版本 profile 的键位配置（不调用则使用 DEFAULT_INPUT_KEYS，与旧行为一致）。 */
  setKeyConfig(cfg: Partial<InputKeyConfig>): void {
    this.keys = { ...DEFAULT_INPUT_KEYS, ...cfg }
  }

  getMousePos(): { x: number; y: number; down: boolean } {
    return { x: this.mx, y: this.my, down: this.mDown }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.canvas.removeEventListener('mousemove', this.onMouseMove)
    this.canvas.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mouseup', this.onMouseUp)
    this.canvas.removeEventListener('dblclick', this.onDblClick)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.canvas.removeEventListener('wheel', this.onWheel)
  }
}
