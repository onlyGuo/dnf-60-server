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
  mouseX: number
  mouseY: number
  mouseDown: boolean
  mouseClicked: boolean
  mouseDoubleClicked: boolean
  mouseRightClicked: boolean
  wheelDelta: number
}

export class InputSampler {
  private held = new Set<string>()
  private pendingPressed = new Set<string>()
  private tickJustPressed = new Set<string>()

  // Double-tap dash detection in 60Hz logic frames (classic DNF <= 16 frames window)
  private frameCounter = 0
  private lastLeftTapFrame = -100
  private lastRightTapFrame = -100
  private dashLatchedDir: -1 | 0 | 1 = 0

  // Logical mouse state (mapped to 960x480)
  private mx = 320
  private my = 240
  private mDown = false
  private pendingClick = false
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

    this.onMouseMove = (e: MouseEvent) => updateMouseCoords(e)
    this.onMouseDown = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (e.button === 0) {
        this.mDown = true
        this.pendingClick = true
      } else if (e.button === 2) {
        this.pendingRightClick = true
      }
    }
    this.onMouseUp = (e: MouseEvent) => {
      updateMouseCoords(e)
      if (e.button === 0) this.mDown = false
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

    const leftDown = this.held.has('ArrowLeft')
    const rightDown = this.held.has('ArrowRight')
    const upDown = this.held.has('ArrowUp')
    const downDown = this.held.has('ArrowDown')

    // Classic DNF double-tap -> dash latch
    if (this.tickJustPressed.has('ArrowLeft')) {
      if (this.frameCounter - this.lastLeftTapFrame <= 16) this.dashLatchedDir = -1
      this.lastLeftTapFrame = this.frameCounter
    }
    if (this.tickJustPressed.has('ArrowRight')) {
      if (this.frameCounter - this.lastRightTapFrame <= 16) this.dashLatchedDir = 1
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
    if (this.held.has('KeyC')) m |= INPUT.JUMP
    if (this.held.has('KeyX')) m |= INPUT.ATTACK
    if (this.held.has('KeyZ')) m |= INPUT.SKILL1
    if (this.held.has('ShiftLeft') || this.held.has('ShiftRight') || this.dashLatchedDir !== 0) {
      m |= INPUT.DASH
    }

    const snap: FrameInputSnapshot = {
      mask: m,
      justPressedCodes: this.tickJustPressed,
      mouseX: this.mx,
      mouseY: this.my,
      mouseDown: this.mDown,
      mouseClicked: this.pendingClick,
      mouseDoubleClicked: this.pendingDblClick,
      mouseRightClicked: this.pendingRightClick,
      wheelDelta: this.pendingWheel,
    }

    this.pendingClick = false
    this.pendingDblClick = false
    this.pendingRightClick = false
    this.pendingWheel = 0
    return snap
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
