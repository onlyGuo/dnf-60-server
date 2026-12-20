<script setup vapor>
import { useSlots } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps({
  modelValue: { type: [Boolean, Number], default: false },
  disabled: Boolean,
  label: String,
  indeterminate: Boolean,
})
const emit = defineEmits(['update:modelValue', 'change'])
const slots = useSlots()
function toggle() {
  if (props.disabled) return
  emit('update:modelValue', !props.modelValue)
  emit('change', !props.modelValue)
}
</script>

<template>
  <label class="ui-checkbox" :class="{ 'is-checked': !!modelValue, 'is-disabled': disabled, 'is-indeterminate': indeterminate }"
    @click.prevent="toggle">
    <span class="ui-checkbox__box" tabindex="0" @keydown.space.prevent="toggle">
      <UiIcon v-if="indeterminate" name="minus" :size="11" :stroke="3" />
      <UiIcon v-else-if="modelValue" name="check" :size="11" :stroke="3" />
    </span>
    <span v-if="label || slots.default" class="ui-checkbox__label"><slot>{{ label }}</slot></span>
  </label>
</template>
