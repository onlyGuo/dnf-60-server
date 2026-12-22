import { INPUT } from './types'

// Frame-sampled input snapshot manager:
// NEVER triggers game actions inside DOM keydown/keyup handlers!
// Instead records exact hardware key states into a bitmap sampled once per 60Hz logic tick.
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

export class InputSampler {
  private held = new Set<string>()
  private onDown: (e: KeyboardEvent) => void
  private onUp: (e: KeyboardEvent) => void
  private onBlur: () => void

  constructor() {
    this.onDown = (e: KeyboardEvent) => {
      if (BLOCKED_CODES.has(e.code)) e.preventDefault()
      this.held.add(e.code)
    }
    this.onUp = (e: KeyboardEvent) => {
      if (BLOCKED_CODES.has(e.code)) e.preventDefault()
      this.held.delete(e.code)
    }
    this.onBlur = () => this.held.clear()

    window.addEventListener('keydown', this.onDown, { passive: false })
    window.addEventListener('keyup', this.onUp, { passive: false })
    window.addEventListener('blur', this.onBlur)
  }

  /** Sample the complete input bitmask at the boundary of a fixed logic tick. */
  sample(): number {
    let m = 0
    if (this.held.has('ArrowLeft') || this.held.has('KeyA')) m |= INPUT.LEFT
    if (this.held.has('ArrowRight') || this.held.has('KeyD')) m |= INPUT.RIGHT
    if (this.held.has('ArrowUp') || this.held.has('KeyW')) m |= INPUT.UP
    if (this.held.has('ArrowDown') || this.held.has('KeyS')) m |= INPUT.DOWN
    if (this.held.has('KeyC')) m |= INPUT.JUMP
    if (this.held.has('KeyX') || this.held.has('KeyJ')) m |= INPUT.ATTACK
    if (this.held.has('KeyZ') || this.held.has('KeyK')) m |= INPUT.SKILL1
    if (this.held.has('ShiftLeft') || this.held.has('ShiftRight')) m |= INPUT.DASH
    return m
  }

  isDown(code: string): boolean {
    return this.held.has(code)
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onDown)
    window.removeEventListener('keyup', this.onUp)
    window.removeEventListener('blur', this.onBlur)
  }
}
