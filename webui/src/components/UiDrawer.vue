<script setup vapor>
import { watch, onBeforeUnmount, ref, useSlots } from 'vue'
import UiIcon from './UiIcon.vue'
import { nextZ } from './popover.js'
import { pushLayer, popLayer } from './layer.js'

const props = defineProps({
  open: Boolean,
  title: String,
  width: { type: String, default: '560px' },
  closable: { type: Boolean, default: true },
  maskClosable: { type: Boolean, default: true },
})
const emit = defineEmits(['update:open', 'close'])
const slots = useSlots()
const z = ref(3000)
const layer = { close: () => close(), escClosable: () => props.closable }
let pushed = false

function close() {
  emit('update:open', false)
  emit('close')
}
watch(() => props.open, (v) => {
  if (v && !pushed) { z.value = nextZ(); pushLayer(layer); pushed = true }
  else if (!v && pushed) { popLayer(layer); pushed = false }
}, { immediate: true })
onBeforeUnmount(() => { if (pushed) popLayer(layer) })
</script>

<template>
  <Teleport to="body">
    <Transition name="ui-drawer">
      <div v-if="open" class="ui-mask ui-mask--drawer" :style="{ zIndex: z }" @mousedown.self="maskClosable && close()">
        <aside class="ui-drawer" :style="{ width }">
          <div class="ui-drawer__head">
            <div class="ui-drawer__title"><slot name="header">{{ title }}</slot></div>
            <slot name="extra" />
            <button v-if="closable" type="button" class="ui-dialog__close" title="关闭 (Esc)" @click="close"><UiIcon name="x" :size="16" /></button>
          </div>
          <div class="ui-drawer__body"><slot /></div>
          <div v-if="slots.footer" class="ui-drawer__foot"><slot name="footer" /></div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
