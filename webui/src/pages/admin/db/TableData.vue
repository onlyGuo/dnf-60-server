<script setup vapor>
import { ref, reactive, computed, onMounted, nextTick } from 'vue'
import { dbApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { confirm } from '../../../stores/dialogs.js'
import { fmtNum, fmtTime, copyText, truncate } from '../../../utils/format.js'
import UiTable from '../../../components/UiTable.vue'
import UiButton from '../../../components/UiButton.vue'
import UiInput from '../../../components/UiInput.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiPagination from '../../../components/UiPagination.vue'
import UiTag from '../../../components/UiTag.vue'
import UiDialog from '../../../components/UiDialog.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiTextarea from '../../../components/UiTextarea.vue'

const props = defineProps({ table: { type: String, required: true } })

const meta = ref([])
const pk = ref([])
const rows = ref([])
const total = ref(0)
const page = ref(1)
const size = ref(50)
const search = ref('')
const sort = ref(null)
const filters = ref([])
const loading = ref(false)
const error = ref('')
const newFilter = reactive({ col: null, value: '' })

const isBinaryType = (t) => /binary|blob/i.test(t || '')
const columns = computed(() => [
  { key: '__act', title: '', width: '44px', align: 'center', ellipsis: false },
  ...meta.value.map((c) => ({
    key: c.name,
    title: c.name,
    tip: `${c.type}${c.nullable === 'YES' ? '，可空' : ''}${c.key === 'PRI' ? '，主键' : ''}${c.extra ? '，' + c.extra : ''}${c.comment ? '\n' + c.comment : ''}`,
    width: /int|decimal|float|double|bit/i.test(c.type) ? '110px' : /date|time/i.test(c.type) ? '170px' : isBinaryType(c.type) ? '200px' : '180px',
    sortable: true,
    mono: isBinaryType(c.type) || /int|decimal/i.test(c.type),
    type: c.type,
    pk: c.key === 'PRI',
  })),
])
/** 单元格提示：长文本显示全文；看起来像时间戳（毫秒/秒）的整数列显示为日期时间 */
function cellTip(column, value) {
  const str = String(value)
  if (str.length > 30) return truncate(str, 500)
  if (/time|_at$|At$|date/i.test(column.key) && /^\d{9,13}$/.test(str)) return fmtTime(Number(str))
  return null
}
const colOptions = computed(() => meta.value.map((c) => ({ label: c.name, value: c.name, desc: c.type })))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const fobj = {}
    for (const f of filters.value) fobj[f.col] = f.value
    const r = await dbApi.rows(props.table, {
      filters: fobj, search: search.value.trim(), orderBy: sort.value?.key, orderDir: sort.value?.order, page: page.value, size: size.value,
    })
    meta.value = r.columns || []
    pk.value = r.primaryKey || []
    rows.value = r.rows || []
    total.value = r.total || 0
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
function doSearch() { page.value = 1; load() }
function addFilter() {
  if (!newFilter.col) return toast.warning('请选择列')
  filters.value = [...filters.value.filter((f) => f.col !== newFilter.col), { col: newFilter.col, value: newFilter.value }]
  newFilter.value = ''
  doSearch()
}
function removeFilter(f) {
  filters.value = filters.value.filter((x) => x !== f)
  doSearch()
}
function onSort(s) { sort.value = s; page.value = 1; load() }

function keyOf(row) {
  const k = {}
  for (const c of pk.value) k[c] = row[c]
  return k
}

// ---------- 单元格编辑 ----------
const edit = reactive({ row: null, col: '', value: '', saving: false, multiline: false })
async function startEdit(row, col) {
  if (col.key === '__act') return
  if (!pk.value.length) return toast.warning('该表没有主键，无法按行编辑，请使用 SQL 控制台')
  const v = row[col.key]
  edit.row = row
  edit.col = col.key
  edit.value = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  edit.multiline = edit.value.length > 80 || edit.value.includes('\n')
  edit.saving = false
  if (edit.multiline) return
  await nextTick()
  const el = document.querySelector('.db-cell-edit input')
  el?.focus()
  el?.select()
}
function cancelEdit() { edit.row = null; edit.col = '' }
async function saveEdit(asNull = false) {
  if (!edit.row || edit.saving) return
  const row = edit.row, col = edit.col
  const old = row[col]
  const value = asNull ? null : edit.value
  if (!asNull && String(old ?? '') === value && old !== null) return cancelEdit()
  if (asNull && old === null) return cancelEdit()
  edit.saving = true
  try {
    const r = await dbApi.update(props.table, keyOf(row), { [col]: value })
    if (r.affected === 0) toast.warning('没有行被更新（可能已被修改或删除）')
    else toast.success('已保存 ' + col)
    cancelEdit()
    load()
  } catch {
    edit.saving = false
  }
}
function onCellKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
}

// ---------- 删除 ----------
async function removeRow(row) {
  if (!pk.value.length) return toast.warning('该表没有主键，无法按行删除')
  const key = keyOf(row)
  if (!(await confirm({ title: '删除行', danger: true, message: `从 ${props.table} 删除这一行？此操作不可撤销。`, detail: JSON.stringify(key, null, 2) }))) return
  const r = await dbApi.remove(props.table, key)
  toast.success('已删除 ' + r.affected + ' 行')
  load()
}

// ---------- 新增 ----------
const ins = reactive({ open: false, values: {}, nulls: {}, saving: false })
function openInsert() {
  const v = {}, n = {}
  for (const c of meta.value) { v[c.name] = ''; n[c.name] = false }
  Object.assign(ins, { open: true, values: v, nulls: n, saving: false })
}
async function saveInsert() {
  const out = {}
  for (const c of meta.value) {
    if (ins.nulls[c.name]) out[c.name] = null
    else if (ins.values[c.name] !== '') out[c.name] = ins.values[c.name]
  }
  if (!Object.keys(out).length) return toast.warning('请至少填写一个字段')
  ins.saving = true
  try {
    await dbApi.insert(props.table, out)
    toast.success('已插入 1 行')
    ins.open = false
    load()
  } finally {
    ins.saving = false
  }
}
async function copyCell(v) {
  if (await copyText(v === null || v === undefined ? 'NULL' : String(v))) toast.success('已复制')
}
onMounted(load)
</script>

<template>
  <div class="db-data">
    <div class="filter-bar db-toolbar">
      <UiInput v-model="search" size="sm" icon="search" clearable placeholder="全文搜索（文本与整数列）" style="width: 240px" @enter="doSearch" @clear="doSearch" />
      <span class="db-filter-add">
        <UiSelect v-model="newFilter.col" size="sm" :options="colOptions" filterable placeholder="列" style="width: 140px" pop-width="240px" />
        <span class="muted">=</span>
        <UiInput v-model="newFilter.value" size="sm" placeholder="值" style="width: 120px" @enter="addFilter" />
        <UiButton size="sm" icon="filter" @click="addFilter">筛选</UiButton>
      </span>
      <UiTag v-for="f in filters" :key="f.col" type="primary" closable @close="removeFilter(f)"><span class="mono">{{ f.col }} = {{ f.value === '' ? "''" : f.value }}</span></UiTag>
      <span class="right flex gap-8">
        <UiButton size="sm" icon="refresh" :loading="loading" @click="load">刷新</UiButton>
        <UiButton size="sm" type="primary" icon="plus" :disabled="!meta.length" @click="openInsert">新增行</UiButton>
      </span>
    </div>
    <div v-if="error" class="notice notice--danger" style="margin: 12px"><UiIcon name="alert" :size="14" /><span>{{ error }}</span></div>
    <div class="db-grid">
      <UiTable :columns="columns" :data="rows" :row-key="(r, i) => (pk.length ? pk.map((k) => r[k]).join('\u0001') : i)" :loading="loading"
        :sort="sort" resizable bordered size="sm" max-height="100%" empty-text="没有数据" @sort-change="onSort" @cell-dblclick="startEdit">
        <template #head-__act><UiIcon name="edit" :size="12" class="muted" /></template>
        <template #cell="{ row, column, value }">
          <span v-if="column.key === '__act'" class="row-actions">
            <button type="button" class="db-row-del" title="删除此行" @click.stop="removeRow(row)"><UiIcon name="trash" :size="13" /></button>
          </span>
          <span v-else-if="edit.row === row && edit.col === column.key && !edit.multiline" class="db-cell-edit" @click.stop>
            <input v-model="edit.value" :disabled="edit.saving" spellcheck="false" @keydown.enter.prevent="saveEdit()" @keydown="onCellKey" />
            <button type="button" title="设为 NULL" @mousedown.prevent @click="saveEdit(true)">NULL</button>
          </span>
          <span v-else-if="value === null || value === undefined" class="db-null">NULL</span>
          <span v-else-if="typeof value === 'string' && value.startsWith('0x') && column.mono" class="hex" :title="value">{{ truncate(value, 40) }}</span>
          <span v-else :title="cellTip(column, value)">{{ typeof value === 'object' ? JSON.stringify(value) : value }}</span>
        </template>
      </UiTable>
    </div>
    <div class="hint-bar">
      <span>双击单元格编辑（<kbd>Enter</kbd> 保存，<kbd>Esc</kbd> 取消）</span>
      <span v-if="!pk.length && meta.length" class="warning-text">· 该表没有主键，不能按行编辑/删除</span>
      <span v-else-if="pk.length">· 主键：<span class="mono">{{ pk.join(', ') }}</span></span>
      <span class="right"></span>
      <UiPagination v-model:page="page" v-model:size="size" :total="total" :sizes="[20, 50, 100, 200, 500]" small @change="load" />
    </div>
  </div>

  <!-- 长文本编辑 -->
  <UiDialog :open="!!edit.row && edit.multiline" :title="'编辑 ' + table + '.' + edit.col" width="640px" @close="cancelEdit">
    <UiTextarea v-model="edit.value" mono :rows="12" />
    <template #footer>
      <UiButton class="right" @click="saveEdit(true)">设为 NULL</UiButton>
      <UiButton @click="cancelEdit">取消</UiButton>
      <UiButton type="primary" :loading="edit.saving" @click="saveEdit()">保存</UiButton>
    </template>
  </UiDialog>

  <!-- 新增行 -->
  <UiDialog v-model:open="ins.open" :title="'新增行：' + table" width="640px">
    <div class="notice notice--info mb-12"><UiIcon name="info" :size="14" /><span>留空的字段使用数据库默认值（自增列会自动生成）；二进制列以 0x 开头的十六进制填写。</span></div>
    <UiFormItem v-for="c in meta" :key="c.name" inline :hint="c.type + (c.comment ? ' · ' + c.comment : '') + (c.defaultValue !== null && c.defaultValue !== undefined ? ' · 默认 ' + c.defaultValue : '') + (c.extra ? ' · ' + c.extra : '')">
      <template #default>
        <div class="flex gap-8">
          <span class="db-ins-label mono" :title="c.name">{{ c.name }}<span v-if="c.nullable === 'NO' && c.defaultValue === null && !c.extra" class="danger-text">*</span></span>
          <UiInput v-model="ins.values[c.name]" size="sm" class="flex-1" :disabled="ins.nulls[c.name]" :placeholder="c.extra?.includes('auto_increment') ? '自动生成' : ''" />
          <label v-if="c.nullable === 'YES'" class="small muted nowrap"><input v-model="ins.nulls[c.name]" type="checkbox" /> NULL</label>
        </div>
      </template>
    </UiFormItem>
    <template #footer>
      <UiButton @click="ins.open = false">取消</UiButton>
      <UiButton type="primary" :loading="ins.saving" @click="saveInsert">插入</UiButton>
    </template>
  </UiDialog>
</template>
