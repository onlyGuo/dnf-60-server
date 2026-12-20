<script setup vapor>
import { ref, computed, watch } from 'vue'
import { iconUrl } from '../api/index.js'

/** 物品图标：加载失败显示占位图；边框颜色表示稀有度 */
const props = defineProps({
  item: { type: Object, default: null },
  size: { type: Number, default: 32 },
  rarity: { type: Number, default: null },
  /** 角标（强化 +10 / 数量） */
  badge: [String, Number],
  count: [String, Number],
})
const failed = ref(false)
const src = computed(() => iconUrl(props.item))
watch(src, () => { failed.value = false })
const r = computed(() => props.rarity ?? props.item?.rarity ?? null)
</script>

<template>
  <span class="item-icon" :class="r !== null ? 'is-rarity-' + r : ''" :style="{ width: size + 'px', height: size + 'px' }">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" draggable="false" @error="failed = true" />
    <svg v-else class="item-icon__ph" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="3" width="26" height="26" rx="4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2" />
      <path d="M11 12.5a5 5 0 0 1 9.6 1.6c0 3.2-4.6 3.4-4.6 6M16 23.5v.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
    <span v-if="badge" class="item-icon__badge">{{ badge }}</span>
    <span v-if="count && Number(count) > 1" class="item-icon__count">{{ count }}</span>
  </span>
</template>
