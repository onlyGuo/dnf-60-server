<script setup vapor>
import { computed } from 'vue'
import { router } from './index.js'

const props = defineProps({
  to: { type: [String, Object], required: true },
  exact: Boolean,
  activeClass: { type: String, default: 'is-active' },
  replace: Boolean,
  title: String,
})
const emit = defineEmits(['navigate'])
const href = computed(() => router.resolve(props.to).fullPath)
const active = computed(() => router.isActive(router.resolve(props.to).path, props.exact))

function onClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  emit('navigate')
  if (props.replace) router.replace(props.to)
  else router.push(props.to)
}
</script>

<template>
  <a :href="href" :title="title" :class="{ [activeClass]: active }" @click="onClick"><slot /></a>
</template>
