<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'

/** 定高虚拟滚动列表：只渲染可视区域附近的行，适合几千上万行日志。 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  itemHeight: { type: Number, default: 24 },
  overscan: { type: Number, default: 12 },
  /** 新数据到达时自动滚到底部（用户手动上翻后暂停） */
  follow: Boolean,
  itemKey: { type: [String, Function], default: 'seq' },
})
const emit = defineEmits(['scroll-state'])
const box = ref(null)
const scrollTop = ref(0)
const viewH = ref(400)
const atBottom = ref(true)

const total = computed(() => props.items.length * props.itemHeight)
const start = computed(() => Math.max(0, Math.floor(scrollTop.value / props.itemHeight) - props.overscan))
const end = computed(() => Math.min(props.items.length, Math.ceil((scrollTop.value + viewH.value) / props.itemHeight) + props.overscan))
const slice = computed(() => {
  const out = []
  for (let i = start.value; i < end.value; i++) out.push({ item: props.items[i], index: i })
  return out
})
function keyOf(x) {
  const it = x.item
  if (typeof props.itemKey === 'function') return props.itemKey(it, x.index)
  return it?.[props.itemKey] ?? x.index
}
let raf = 0
function onScroll() {
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    const el = box.value
    if (!el) return
    scrollTop.value = el.scrollTop
    const b = el.scrollHeight - el.scrollTop - el.clientHeight < props.itemHeight * 1.5
    if (b !== atBottom.value) { atBottom.value = b; emit('scroll-state', { atBottom: b }) }
  })
}
function scrollToBottom() {
  const el = box.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  scrollTop.value = el.scrollTop
  atBottom.value = true
}
function scrollToIndex(i) {
  const el = box.value
  if (!el) return
  el.scrollTop = Math.max(0, i * props.itemHeight - viewH.value / 2)
}
watch(() => props.items.length, () => {
  if (props.follow && atBottom.value) nextTick(scrollToBottom)
})
watch(() => props.follow, (v) => { if (v) nextTick(scrollToBottom) })
let ro
onMounted(() => {
  viewH.value = box.value?.clientHeight || 400
  ro = new ResizeObserver(() => { viewH.value = box.value?.clientHeight || 400 })
  if (box.value) ro.observe(box.value)
  if (props.follow) nextTick(scrollToBottom)
})
onBeforeUnmount(() => { ro?.disconnect(); if (raf) cancelAnimationFrame(raf) })
defineExpose({ scrollToBottom, scrollToIndex, isAtBottom: () => atBottom.value })
</script>

<template>
  <div ref="box" class="ui-vlist" @scroll="onScroll">
    <div class="ui-vlist__spacer" :style="{ height: total + 'px' }">
      <div class="ui-vlist__inner" :style="{ transform: 'translateY(' + start * itemHeight + 'px)' }">
        <div v-for="x in slice" :key="keyOf(x)" class="ui-vlist__row" :style="{ height: itemHeight + 'px' }">
          <slot :item="x.item" :index="x.index" />
        </div>
      </div>
    </div>
    <div v-if="!items.length" class="ui-vlist__empty"><slot name="empty" /></div>
  </div>
</template>
