<script setup vapor>
import { useSlots } from 'vue'
import UiIcon from './UiIcon.vue'

const props = defineProps({
  /** default | primary | danger | ghost | text | success | warning */
  type: { type: String, default: 'default' },
  size: { type: String, default: 'md' },
  icon: String,
  iconRight: String,
  loading: Boolean,
  disabled: Boolean,
  block: Boolean,
  round: Boolean,
  /** 仅图标的方形按钮 */
  square: Boolean,
  nativeType: { type: String, default: 'button' },
  title: String,
})
const emit = defineEmits(['click'])
const slots = useSlots()

function onClick(e) {
  if (props.loading || props.disabled) return
  emit('click', e)
}
</script>

<template>
  <button class="ui-btn" :type="nativeType" :title="title"
    :class="['ui-btn--' + type, 'ui-btn--' + size, { 'is-block': block, 'is-round': round, 'is-square': square, 'is-loading': loading }]"
    :disabled="disabled || loading" @click="onClick">
    <UiIcon v-if="loading" name="refresh" spin :size="size === 'sm' ? 13 : 15" />
    <UiIcon v-else-if="icon" :name="icon" :size="size === 'sm' ? 13 : 15" />
    <span v-if="slots.default" class="ui-btn__text"><slot /></span>
    <UiIcon v-if="iconRight" :name="iconRight" :size="size === 'sm' ? 13 : 15" />
  </button>
</template>
