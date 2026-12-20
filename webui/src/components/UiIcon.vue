<script setup vapor>
import { computed } from 'vue'
import { ICONS } from './icons.js'

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 16 },
  stroke: { type: Number, default: 2 },
  spin: Boolean,
})
const d = computed(() => ICONS[props.name] || ICONS.help)
</script>

<template>
  <svg class="ui-icon" :class="{ 'is-spin': spin }" :width="size" :height="size" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" :stroke-width="stroke" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="d" />
  </svg>
</template>
