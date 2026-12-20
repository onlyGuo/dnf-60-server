<script setup vapor>
import { computed, ref, watch } from 'vue'
import UiIcon from './UiIcon.vue'
import UiSelect from './UiSelect.vue'

const props = defineProps({
  total: { type: Number, default: 0 },
  page: { type: Number, default: 1 },
  size: { type: Number, default: 20 },
  sizes: { type: Array, default: () => [10, 20, 50, 100] },
  small: Boolean,
  hideSizes: Boolean,
})
const emit = defineEmits(['update:page', 'update:size', 'change'])
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.size)))
const jump = ref('')

const list = computed(() => {
  const n = pages.value, c = props.page
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  const out = [1]
  let s = Math.max(2, c - 2), e = Math.min(n - 1, c + 2)
  if (c <= 4) { s = 2; e = 6 }
  if (c >= n - 3) { s = n - 5; e = n - 1 }
  if (s > 2) out.push('…l')
  for (let i = s; i <= e; i++) out.push(i)
  if (e < n - 1) out.push('…r')
  out.push(n)
  return out
})
const sizeOptions = computed(() => props.sizes.map((s) => ({ label: s + ' 条/页', value: s })))

function go(p) {
  if (p === '…l') p = Math.max(1, props.page - 5)
  else if (p === '…r') p = Math.min(pages.value, props.page + 5)
  p = Math.min(pages.value, Math.max(1, p))
  if (p === props.page) return
  emit('update:page', p)
  emit('change', { page: p, size: props.size })
}
function setSize(s) {
  emit('update:size', s)
  emit('update:page', 1)
  emit('change', { page: 1, size: s })
}
function doJump() {
  const n = parseInt(jump.value, 10)
  if (n) go(n)
  jump.value = ''
}
watch(() => props.total, () => { if (props.page > pages.value) go(pages.value) })
</script>

<template>
  <div class="ui-pager" :class="{ 'is-small': small }">
    <span class="ui-pager__total">共 {{ total.toLocaleString() }} 条</span>
    <UiSelect v-if="!hideSizes && !small" class="ui-pager__sizes" size="sm" :model-value="size" :options="sizeOptions" @update:model-value="setSize" />
    <button type="button" class="ui-pager__btn" :disabled="page <= 1" title="上一页" @click="go(page - 1)"><UiIcon name="chevronLeft" :size="14" /></button>
    <template v-for="p in list" :key="p">
      <button v-if="typeof p === 'number'" type="button" class="ui-pager__btn" :class="{ 'is-active': p === page }" @click="go(p)">{{ p }}</button>
      <button v-else type="button" class="ui-pager__btn is-more" :title="p === '…l' ? '向前 5 页' : '向后 5 页'" @click="go(p)">…</button>
    </template>
    <button type="button" class="ui-pager__btn" :disabled="page >= pages" title="下一页" @click="go(page + 1)"><UiIcon name="chevronRight" :size="14" /></button>
    <span v-if="!small && pages > 7" class="ui-pager__jump">跳至 <input v-model="jump" @keydown.enter="doJump" @blur="doJump" /> 页</span>
  </div>
</template>
