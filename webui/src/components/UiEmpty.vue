<script setup vapor>
import UiIcon from './UiIcon.vue'
const props = defineProps({
  text: { type: String, default: '暂无数据' },
  icon: { type: String, default: 'box' },
  desc: String,
  compact: Boolean,
})
</script>

<template>
  <div class="ui-empty" :class="{ 'is-compact': compact }">
    <div class="ui-empty__icon"><UiIcon :name="icon" :size="compact ? 22 : 34" :stroke="1.5" /></div>
    <div class="ui-empty__text">{{ text }}</div>
    <div v-if="desc" class="ui-empty__desc">{{ desc }}</div>
    <div class="ui-empty__extra"><slot /></div>
  </div>
</template>
