import { ref, watch, onBeforeUnmount, nextTick } from 'vue'

let zSeed = 3000
/** 弹层层级：后打开的在上面。 */
export function nextZ() {
  return ++zSeed
}

/**
 * 浮层定位（fixed + Teleport 到 body），自动翻转到上方，滚动/缩放时跟随，点击外部关闭。
 * @param {import('vue').Ref<HTMLElement|null>} trigger
 * @param {import('vue').Ref<HTMLElement|null>} pop
 * @param {import('vue').Ref<boolean>} open
 * @param {{ matchWidth?: boolean, placement?: 'bottom-start'|'bottom-end', offset?: number, maxHeight?: number }} opts
 */
export function usePopover(trigger, pop, open, opts = {}) {
  const style = ref({ top: '0px', left: '0px', zIndex: 3000 })
  const offset = opts.offset ?? 4

  function place() {
    const t = trigger.value
    if (!t) return
    const r = t.getBoundingClientRect()
    const p = pop.value
    const ph = p ? p.offsetHeight : 200
    const pw = p ? p.offsetWidth : r.width
    const vh = window.innerHeight
    const vw = window.innerWidth
    let top = r.bottom + offset
    if (top + ph > vh - 8 && r.top - offset - ph > 8) top = r.top - offset - ph
    let left = opts.placement === 'bottom-end' ? r.right - pw : r.left
    if (left + pw > vw - 8) left = Math.max(8, vw - pw - 8)
    if (left < 8) left = 8
    const s = { top: top + 'px', left: left + 'px', zIndex: style.value.zIndex }
    if (opts.matchWidth) s.minWidth = r.width + 'px'
    style.value = s
  }

  function onDocDown(e) {
    if (!open.value) return
    const t = trigger.value, p = pop.value
    if ((t && t.contains(e.target)) || (p && p.contains(e.target))) return
    open.value = false
  }
  function onScroll(e) {
    if (!open.value) return
    if (pop.value && pop.value.contains(e.target)) return
    place()
  }
  function onKey(e) {
    if (open.value && e.key === 'Escape') {
      open.value = false
      e.stopPropagation()
    }
  }

  watch(open, async (v) => {
    if (v) {
      style.value = { ...style.value, zIndex: nextZ() }
      place()
      await nextTick()
      place()
      document.addEventListener('mousedown', onDocDown, true)
      window.addEventListener('scroll', onScroll, true)
      window.addEventListener('resize', place)
      document.addEventListener('keydown', onKey, true)
    } else {
      cleanup()
    }
  })
  function cleanup() {
    document.removeEventListener('mousedown', onDocDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', place)
    document.removeEventListener('keydown', onKey, true)
  }
  onBeforeUnmount(cleanup)
  return { style, place }
}
