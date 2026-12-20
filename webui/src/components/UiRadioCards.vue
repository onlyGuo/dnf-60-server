<script setup vapor>
import UiIcon from './UiIcon.vue'

/** 单选卡片：[{ value, label, desc?, icon?, disabled?, tone? }]，tone 为 danger/warning 时选中色调随之变化 */
const props = defineProps({
  modelValue: { type: [String, Number, Boolean, null], default: null },
  options: { type: Array, default: () => [] },
  /** md | sm */
  size: { type: String, default: 'md' },
  /** 每行列数（默认按选项数平分） */
  columns: Number,
  disabled: Boolean,
})
const emit = defineEmits(['update:modelValue', 'change'])
function pick(o) {
  if (props.disabled || o.disabled || o.value === props.modelValue) return
  emit('update:modelValue', o.value)
  emit('change', o.value)
}
</script>

<template>
  <div class="ui-radio-cards" :class="['ui-radio-cards--' + size, { 'is-disabled': disabled }]" role="radiogroup"
    :style="{ gridTemplateColumns: 'repeat(' + (columns || options.length || 1) + ', minmax(0, 1fr))' }">
    <button v-for="o in options" :key="String(o.value)" type="button" role="radio" class="ui-radio-card"
      :class="[o.tone ? 'is-' + o.tone : '', { 'is-checked': o.value === modelValue, 'is-disabled': disabled || o.disabled }]"
      :aria-checked="o.value === modelValue" :disabled="disabled || o.disabled" @click="pick(o)">
      <span class="ui-radio-card__dot"><i></i></span>
      <UiIcon v-if="o.icon" class="ui-radio-card__icon" :name="o.icon" :size="size === 'sm' ? 16 : 20" />
      <span class="ui-radio-card__text">
        <b>{{ o.label }}</b>
        <small v-if="o.desc">{{ o.desc }}</small>
      </span>
    </button>
  </div>
</template>
