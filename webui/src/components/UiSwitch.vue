<script setup vapor>
const props = defineProps({
  modelValue: { type: [Boolean, Number], default: false },
  disabled: Boolean,
  loading: Boolean,
  size: { type: String, default: 'md' },
  /** 开关右侧文字 */
  label: String,
  onText: String,
  offText: String,
})
const emit = defineEmits(['update:modelValue', 'change'])
function toggle() {
  if (props.disabled || props.loading) return
  const v = !props.modelValue
  emit('update:modelValue', v)
  emit('change', v)
}
</script>

<template>
  <label class="ui-switch-wrap" :class="{ 'is-disabled': disabled }" @click.prevent="toggle">
    <span class="ui-switch" role="switch" tabindex="0" :aria-checked="!!modelValue"
      :class="['ui-switch--' + size, { 'is-on': !!modelValue, 'is-loading': loading }]"
      @keydown.space.prevent="toggle" @keydown.enter.prevent="toggle">
      <span class="ui-switch__dot"></span>
    </span>
    <span v-if="label || onText || offText" class="ui-switch__label">{{ label || (modelValue ? onText : offText) }}</span>
  </label>
</template>
