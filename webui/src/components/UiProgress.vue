<script setup vapor>
import { computed } from 'vue'
const props = defineProps({
  value: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  /** 自动按比例着色（绿/黄/红） */
  auto: Boolean,
  color: String,
  height: { type: Number, default: 6 },
  showText: Boolean,
  text: String,
})
const pct = computed(() => (props.max > 0 ? Math.max(0, Math.min(100, (props.value / props.max) * 100)) : 0))
const bg = computed(() => {
  if (props.color) return props.color
  if (!props.auto) return 'var(--primary)'
  if (pct.value >= 85) return 'var(--danger)'
  if (pct.value >= 60) return 'var(--warning)'
  return 'var(--success)'
})
</script>

<template>
  <div class="ui-progress">
    <div class="ui-progress__track" :style="{ height: height + 'px' }">
      <div class="ui-progress__bar" :style="{ width: pct + '%', background: bg }"></div>
    </div>
    <span v-if="showText || text" class="ui-progress__text">{{ text ?? pct.toFixed(0) + '%' }}</span>
  </div>
</template>
