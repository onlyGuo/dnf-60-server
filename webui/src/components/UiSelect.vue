<script setup vapor>
import { ref, computed, watch, nextTick } from 'vue'
import UiIcon from './UiIcon.vue'
import { usePopover } from './popover.js'

const props = defineProps({
  modelValue: { type: [String, Number, Boolean, null], default: null },
  /** [{ label, value, disabled?, desc?, color? }] 或基本类型数组 */
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' },
  clearable: Boolean,
  filterable: Boolean,
  disabled: Boolean,
  size: { type: String, default: 'md' },
  invalid: Boolean,
  /** 弹层宽度（默认与触发器同宽） */
  popWidth: String,
  emptyText: { type: String, default: '无选项' },
})
const emit = defineEmits(['update:modelValue', 'change'])

const trigger = ref(null)
const pop = ref(null)
const input = ref(null)
const open = ref(false)
const query = ref('')
const active = ref(-1)
const { style } = usePopover(trigger, pop, open, { matchWidth: true })

const normalized = computed(() => props.options.map((o) => (o !== null && typeof o === 'object' ? o : { label: String(o), value: o })))
const selected = computed(() => normalized.value.find((o) => o.value === props.modelValue) || null)
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return normalized.value
  return normalized.value.filter((o) => String(o.label).toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q) || (o.desc && String(o.desc).toLowerCase().includes(q)))
})
const hasValue = computed(() => props.modelValue !== null && props.modelValue !== undefined && props.modelValue !== '')

function toggle() {
  if (props.disabled) return
  open.value = !open.value
}
watch(open, async (v) => {
  if (v) {
    query.value = ''
    active.value = filtered.value.findIndex((o) => o.value === props.modelValue)
    await nextTick()
    if (props.filterable) input.value?.focus()
    scrollActive()
  }
})
function choose(o) {
  if (o.disabled) return
  emit('update:modelValue', o.value)
  if (o.value !== props.modelValue) emit('change', o.value, o)
  open.value = false
}
function clear(e) {
  e.stopPropagation()
  emit('update:modelValue', null)
  emit('change', null, null)
}
function scrollActive() {
  nextTick(() => {
    const el = pop.value?.querySelector('.ui-select__opt.is-active')
    el?.scrollIntoView({ block: 'nearest' })
  })
}
function onKey(e) {
  if (props.disabled) return
  if (!open.value && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
    if (e.target.tagName !== 'INPUT' || e.key !== ' ') { e.preventDefault(); open.value = true }
    return
  }
  if (!open.value) return
  const list = filtered.value
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = Math.min(list.length - 1, active.value + 1); scrollActive() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = Math.max(0, active.value - 1); scrollActive() }
  else if (e.key === 'Enter') { e.preventDefault(); const o = list[active.value]; if (o) choose(o) }
  else if (e.key === 'Tab') open.value = false
}
</script>

<template>
  <div ref="trigger" class="ui-select" tabindex="0"
    :class="['ui-select--' + size, { 'is-open': open, 'is-disabled': disabled, 'is-invalid': invalid }]"
    @click="toggle" @keydown="onKey">
    <input v-if="filterable && open" ref="input" class="ui-select__filter" v-model="query"
      :placeholder="selected ? String(selected.label) : '输入关键字筛选'" @click.stop />
    <span v-else-if="selected" class="ui-select__value" :style="selected.color ? { color: selected.color } : null">{{ selected.label }}</span>
    <span v-else class="ui-select__placeholder">{{ placeholder }}</span>
    <button v-if="clearable && hasValue && !disabled" type="button" class="ui-select__clear" tabindex="-1" title="清除" @click="clear">
      <UiIcon name="x" :size="12" />
    </button>
    <UiIcon class="ui-select__arrow" name="chevronDown" :size="14" />
  <Teleport to="body">
    <div v-if="open" ref="pop" class="ui-pop ui-select__pop" :style="[style, popWidth ? { width: popWidth } : null]">
      <div v-if="!filtered.length" class="ui-select__empty">{{ emptyText }}</div>
      <div v-for="(o, i) in filtered" :key="String(o.value)" class="ui-select__opt"
        :class="{ 'is-selected': o.value === modelValue, 'is-active': i === active, 'is-disabled': o.disabled }"
        @mouseenter="active = i" @mousedown.prevent @click="choose(o)">
        <span class="ellipsis" :style="o.color ? { color: o.color } : null">{{ o.label }}</span>
        <span v-if="o.desc" class="ui-select__desc">{{ o.desc }}</span>
        <UiIcon v-if="o.value === modelValue" class="ui-select__check" name="check" :size="13" />
      </div>
    </div>
  </Teleport>
  </div>
</template>
