<script setup vapor>
const props = defineProps({
  /** default | primary | success | warning | danger | info */
  type: { type: String, default: 'default' },
  size: { type: String, default: 'md' },
  /** 自定义颜色（文字与边框） */
  color: String,
  dot: Boolean,
  plain: Boolean,
  closable: Boolean,
  title: String,
})
const emit = defineEmits(['close', 'click'])
</script>

<template>
  <span class="ui-tag" :title="title"
    :class="['ui-tag--' + type, 'ui-tag--' + size, { 'is-plain': plain }]"
    :style="color ? { color, borderColor: color, background: 'transparent' } : null" @click="emit('click', $event)">
    <i v-if="dot" class="ui-tag__dot"></i><slot />
    <button v-if="closable" type="button" class="ui-tag__close" @click.stop="emit('close')">×</button>
  </span>
</template>
