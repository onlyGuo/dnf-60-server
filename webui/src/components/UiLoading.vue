<script setup vapor>
import UiSpinner from './UiSpinner.vue'
const props = defineProps({
  loading: Boolean,
  text: { type: String, default: '加载中…' },
  /** 首次加载用骨架行占位（无内容时） */
  minHeight: { type: String, default: '' },
})
</script>

<template>
  <div class="ui-loading" :style="minHeight ? { minHeight } : null">
    <slot />
    <Transition name="fade">
      <div v-if="loading" class="ui-loading__mask"><UiSpinner :size="22" :text="text" /></div>
    </Transition>
  </div>
</template>
