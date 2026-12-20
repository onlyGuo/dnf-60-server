<script setup vapor>
import { computed, ref, watch, reactive, useSlots } from 'vue'
import UiIcon from './UiIcon.vue'
import UiEmpty from './UiEmpty.vue'
import UiSpinner from './UiSpinner.vue'

const props = defineProps({
  /** [{ key, title, width?, minWidth?, align?, sortable?, mono?, ellipsis?, format?(v,row), class? }] */
  columns: { type: Array, default: () => [] },
  data: { type: Array, default: () => [] },
  rowKey: { type: [String, Function], default: 'id' },
  loading: Boolean,
  emptyText: { type: String, default: '暂无数据' },
  /** { key, order: 'asc' | 'desc' } —— 受控排序（由父组件请求后端） */
  sort: { type: Object, default: null },
  /** 列宽可拖动 */
  resizable: Boolean,
  maxHeight: String,
  rowClass: Function,
  clickable: Boolean,
  size: { type: String, default: 'md' },
  /** 一次最多渲染的行数，超出显示「继续显示」 */
  renderLimit: { type: Number, default: 1000 },
  striped: Boolean,
  bordered: Boolean,
  /** 选中高亮的行 key */
  activeKey: { type: [String, Number, null], default: null },
})
const emit = defineEmits(['update:sort', 'sort-change', 'row-click', 'row-dblclick', 'cell-dblclick', 'cell-click'])

const widths = reactive({})
const limit = ref(props.renderLimit)
watch(() => props.data, () => { limit.value = props.renderLimit })
watch(() => props.columns, (cols) => {
  for (const c of cols) if (widths[c.key] === undefined && c.width) widths[c.key] = parseInt(c.width, 10)
}, { immediate: true })

const shown = computed(() => (props.data.length > limit.value ? props.data.slice(0, limit.value) : props.data))
const fixedLayout = computed(() => props.resizable || props.columns.some((c) => c.width))

function keyOf(row, i) {
  if (typeof props.rowKey === 'function') return props.rowKey(row, i)
  const k = row?.[props.rowKey]
  return k === undefined || k === null ? i : k
}
function display(c, row) {
  const v = row?.[c.key]
  if (c.format) return c.format(v, row)
  if (v === null || v === undefined) return c.nullText ?? '—'
  if (typeof v === 'boolean') return v ? '是' : '否'
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}
const slots = useSlots()
/** 单元格值为空且没有自定义插槽时显示灰色斜体「—」（有插槽的列由插槽自己决定样式，例如操作列） */
function isNull(c, row) {
  return !c.format && !slots['cell-' + c.key] && !slots.cell && (row?.[c.key] === null || row?.[c.key] === undefined)
}
function toggleSort(c) {
  if (!c.sortable) return
  let next
  if (!props.sort || props.sort.key !== c.key) next = { key: c.key, order: 'asc' }
  else if (props.sort.order === 'asc') next = { key: c.key, order: 'desc' }
  else next = null
  emit('update:sort', next)
  emit('sort-change', next)
}
function colStyle(c) {
  const w = widths[c.key]
  if (w) return { width: w + 'px' }
  if (c.minWidth) return { minWidth: c.minWidth }
  return null
}

let drag = null
function startResize(e, c) {
  e.preventDefault()
  e.stopPropagation()
  const th = e.target.closest('th')
  drag = { key: c.key, x: e.clientX, w: th ? th.offsetWidth : (widths[c.key] || 120) }
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
  document.body.classList.add('is-col-resizing')
}
function onMove(e) {
  if (!drag) return
  widths[drag.key] = Math.max(48, drag.w + e.clientX - drag.x)
}
function onUp() {
  drag = null
  document.removeEventListener('mousemove', onMove)
  document.removeEventListener('mouseup', onUp)
  document.body.classList.remove('is-col-resizing')
}
</script>

<template>
  <div class="ui-table-wrap" :class="['ui-table--' + size, { 'is-bordered': bordered, 'is-striped': striped }]" :style="maxHeight ? { maxHeight } : null">
    <table class="ui-table" :class="{ 'is-fixed': fixedLayout }">
      <colgroup>
        <col v-for="c in columns" :key="c.key" :style="colStyle(c)" />
      </colgroup>
      <thead>
        <tr>
          <th v-for="c in columns" :key="c.key" :class="[c.align ? 'is-' + c.align : '', { 'is-sortable': c.sortable, 'is-sorted': sort && sort.key === c.key }]"
            :title="c.tip || null" @click="toggleSort(c)">
            <span class="ui-table__th">
              <slot :name="'head-' + c.key" :column="c">{{ c.title }}</slot>
              <span v-if="c.sortable" class="ui-table__sort">
                <UiIcon v-if="sort && sort.key === c.key && sort.order === 'desc'" name="chevronDown" :size="12" :stroke="2.5" />
                <UiIcon v-else-if="sort && sort.key === c.key" name="chevronUp" :size="12" :stroke="2.5" />
                <UiIcon v-else name="sliders" :size="11" />
              </span>
            </span>
            <span v-if="resizable" class="ui-table__resizer" @mousedown="startResize($event, c)" @click.stop></span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in shown" :key="keyOf(row, i)"
          :class="[rowClass ? rowClass(row, i) : '', { 'is-clickable': clickable, 'is-active': activeKey !== null && keyOf(row, i) === activeKey }]"
          @click="emit('row-click', row, i, $event)" @dblclick="emit('row-dblclick', row, i, $event)">
          <td v-for="c in columns" :key="c.key" :class="[c.align ? 'is-' + c.align : '', c.class || '', { 'is-mono': c.mono, 'is-ellipsis': c.ellipsis !== false && fixedLayout, 'is-null': isNull(c, row) }]"
            @dblclick="emit('cell-dblclick', row, c, $event, i)" @click="emit('cell-click', row, c, $event, i)">
            <slot :name="'cell-' + c.key" :row="row" :value="row?.[c.key]" :index="i" :column="c"><slot name="cell" :row="row" :value="row?.[c.key]" :index="i" :column="c">{{ display(c, row) }}</slot></slot>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="!data.length && !loading" class="ui-table__empty"><UiEmpty :text="emptyText" compact /></div>
    <div v-if="!data.length && loading" class="ui-table__empty"><UiSpinner :size="20" text="加载中…" /></div>
    <div v-if="data.length > limit" class="ui-table__more">
      已显示 {{ limit.toLocaleString() }} / {{ data.length.toLocaleString() }} 行
      <button type="button" class="ui-link-btn" @click="limit += renderLimit">继续显示</button>
      <button type="button" class="ui-link-btn" @click="limit = data.length">全部显示</button>
    </div>
    <div v-if="loading && data.length" class="ui-table__loading"><UiSpinner :size="18" /></div>
  </div>
</template>
