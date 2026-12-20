<script setup vapor>
import { watch, onBeforeUnmount, ref, useSlots } from 'vue'
import UiIcon from './UiIcon.vue'
import { nextZ } from './popover.js'
import { pushLayer, popLayer } from './layer.js'

const props = defineProps({
  open: Boolean,
  title: String,
  width: { type: String, default: '520px' },
  closable: { type: Boolean, default: true },
  maskClosable: { type: Boolean, default: false },
  /** 内容区不加内边距（表格、编辑器等） */
  flush: Boolean,
  /** 占满大部分视口 */
  fullscreen: Boolean,
  bodyClass: String,
})
const emit = defineEmits(['update:open', 'close', 'opened'])
const slots = useSlots()
const z = ref(3000)

const layer = { close: () => close(), escClosable: () => props.closable }
let pushed = false

function close() {
  emit('update:open', false)
  emit('close')
}
watch(() => props.open, (v) => {
  if (v && !pushed) {
    z.value = nextZ()
    pushLayer(layer)
    pushed = true
    setTimeout(() => emit('opened'), 0)
  } else if (!v && pushed) {
    popLayer(layer)
    pushed = false
  }
}, { immediate: true })
onBeforeUnmount(() => { if (pushed) popLayer(layer) })
function onMask(e) {
  if (e.target === e.currentTarget && props.maskClosable && props.closable) close()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="ui-dialog">
      <div v-if="open" class="ui-mask" :style="{ zIndex: z }" @mousedown.self="onMask">
        <div class="ui-dialog" :class="{ 'is-fullscreen': fullscreen }" :style="{ width: fullscreen ? null : width }" role="dialog" aria-modal="true">
          <div v-if="title || slots.header" class="ui-dialog__head">
            <div class="ui-dialog__title"><slot name="header">{{ title }}</slot></div>
            <button v-if="closable" type="button" class="ui-dialog__close" title="关闭 (Esc)" @click="close"><UiIcon name="x" :size="16" /></button>
          </div>
          <div class="ui-dialog__body" :class="[{ 'is-flush': flush }, bodyClass]"><slot /></div>
          <div v-if="slots.footer" class="ui-dialog__foot"><slot name="footer" /></div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
