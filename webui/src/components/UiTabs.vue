<script setup vapor>
import { useSlots } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  /** [{ key, label, icon?, badge?, disabled? }] */
  tabs: { type: Array, default: () => [] },
  /** line | card | pill */
  variant: { type: String, default: 'line' },
  size: { type: String, default: 'md' },
})
const emit = defineEmits(['update:modelValue', 'change'])
const slots = useSlots()
function pick(t) {
  if (t.disabled || t.key === props.modelValue) return
  emit('update:modelValue', t.key)
  emit('change', t.key)
}
</script>

<template>
  <div class="ui-tabs" :class="['ui-tabs--' + variant, 'ui-tabs--' + size]" role="tablist">
    <button v-for="t in tabs" :key="t.key" type="button" role="tab" class="ui-tabs__tab"
      :class="{ 'is-active': t.key === modelValue, 'is-disabled': t.disabled }" :aria-selected="t.key === modelValue" @click="pick(t)">
      <UiIcon v-if="t.icon" :name="t.icon" :size="14" />
      <span>{{ t.label }}</span>
      <span v-if="t.badge !== undefined && t.badge !== null && t.badge !== ''" class="ui-tabs__badge">{{ t.badge }}</span>
    </button>
    <div v-if="slots.extra" class="ui-tabs__extra"><slot name="extra" /></div>
  </div>
</template>
