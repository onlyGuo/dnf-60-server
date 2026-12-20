<script setup vapor>
import { ref } from 'vue'
import UiIcon from './UiIcon.vue'
import { usePopover } from './popover.js'

const props = defineProps({
  /** [{ label, value, icon?, danger?, disabled?, divider? }] */
  items: { type: Array, default: () => [] },
  placement: { type: String, default: 'bottom-end' },
  disabled: Boolean,
})
const emit = defineEmits(['command'])
const trigger = ref(null)
const pop = ref(null)
const open = ref(false)
const { style } = usePopover(trigger, pop, open, { placement: props.placement })

function pick(it) {
  if (it.disabled || it.divider) return
  open.value = false
  emit('command', it.value, it)
}
</script>

<template>
  <span ref="trigger" class="ui-dropdown" @click="!disabled && (open = !open)">
    <slot :open="open" />
    <Teleport to="body">
      <div v-if="open" ref="pop" class="ui-pop ui-menu" :style="style">
        <template v-for="(it, i) in items" :key="i">
          <div v-if="it.divider" class="ui-menu__divider"></div>
          <div v-else class="ui-menu__item" :class="{ 'is-danger': it.danger, 'is-disabled': it.disabled }" @click.stop="pick(it)">
            <UiIcon v-if="it.icon" :name="it.icon" :size="14" />
            <span>{{ it.label }}</span>
          </div>
        </template>
      </div>
    </Teleport>
  </span>
</template>
