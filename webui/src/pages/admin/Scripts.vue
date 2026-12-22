<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { scriptApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { toast } from '../../stores/toast.js'
import { versions, viewingIsActive } from '../../stores/clientVersions.js'
import { confirm } from '../../stores/dialogs.js'
import { loadTypings } from '../../monaco/index.js'
import { SCRIPT_KINDS, SCRIPT_SCOPES } from '../../utils/constants.js'
import { fmtNum, fmtMicros, fmtTime, hex, truncate } from '../../utils/format.js'
import { parsePacketId } from './scripts/templates.js'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiTabs from '../../components/UiTabs.vue'
import UiTag from '../../components/UiTag.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiTable from '../../components/UiTable.vue'
import UiCheckbox from '../../components/UiCheckbox.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import ScriptEditor from './scripts/ScriptEditor.vue'
import NewScriptDialog from './scripts/NewScriptDialog.vue'
import JsConsole from './scripts/JsConsole.vue'

const qy = router.current.query
const tab = ref(qy.tab === 'console' ? 'console' : 'scripts')
const scripts = ref([])
const loading = ref(false)
const loadError = ref('')
const q = ref(qy.q || '')
const category = ref(null)
const onlyErrors = ref(false)
const onlyModified = ref(false)
const kindFilter = ref(null)
// ?id= 只接受正整数，其他值（0、非数字）当作未选择，避免打开一个空白的「新建」编辑器
const selectedId = ref(/^[1-9]\d*$/.test(String(qy.id || '')) ? Number(qy.id) : null)
const draft = ref(null)
const draftKey = ref(0)
const editorDirty = ref(false)
const editorRef = ref(null)
const newOpen = ref(false)
const newPreset = ref(null)
const reloading = ref(false)
let timer = 0

watch(tab, (t) => router.setQuery({ tab: t === 'console' ? 'console' : null, session: t === 'console' ? router.current.query.session : null }))
watch(selectedId, (id) => router.setQuery({ id: id ?? (draft.value ? 'new' : null) }))

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    scripts.value = await scriptApi.list({ silent })
    loadError.value = ''
  } catch (e) {
    if (!silent) loadError.value = e.message
  } finally {
    loading.value = false
  }
}
const categories = computed(() => [...new Set(scripts.value.map((s) => s.category).filter(Boolean))].sort())
const catOptions = computed(() => categories.value.map((c) => ({ label: c, value: c, desc: String(scripts.value.filter((s) => s.category === c).length) })))
const kindOptions = Object.entries(SCRIPT_KINDS).map(([value, label]) => ({ label, value }))

const filtered = computed(() => {
  const k = q.value.trim().toLowerCase()
  const pid = parsePacketId(k)
  return scripts.value.filter((s) => {
    if (kindFilter.value && s.kind !== kindFilter.value) return false
    if (category.value && s.category !== category.value) return false
    if (onlyErrors.value && !(s.errors > 0)) return false
    if (onlyModified.value && !s.modified) return false
    if (!k) return true
    if (s.kind === 'PROTOCOL' && Number.isInteger(pid) && s.packetId === pid) return true
    return (s.name || '').toLowerCase().includes(k) || (s.title || '').toLowerCase().includes(k) || (s.description || '').toLowerCase().includes(k) ||
      (s.kind === 'PROTOCOL' && (String(s.packetId).includes(k) || hex(s.packetId, 4).toLowerCase().includes(k)))
  })
})
const GROUPS = [
  { key: 'PROTOCOL:CHANNEL', label: '协议 · 频道', kind: 'PROTOCOL', scope: 'CHANNEL', icon: 'code' },
  { key: 'PROTOCOL:BRIDGE', label: '协议 · 网关', kind: 'PROTOCOL', scope: 'BRIDGE', icon: 'link' },
  { key: 'PROTOCOL:UDP', label: '协议 · UDP', kind: 'PROTOCOL', scope: 'UDP', icon: 'wifi' },
  { key: 'LIBRARY', label: '公共库', kind: 'LIBRARY', icon: 'package' },
  { key: 'EVENT', label: '事件', kind: 'EVENT', icon: 'zap' },
]
/** 总览表排序（前端排序）：{ key, order } 或 null（默认按协议号 / 名称） */
const sort = ref(null)
function cmpBy(key) {
  if (key === 'name') return (a, b) => (a.title || a.name).localeCompare(b.title || b.name, 'zh-CN')
  if (key === 'category') return (a, b) => (a.category || '').localeCompare(b.category || '', 'zh-CN')
  if (key === 'enabled') return (a, b) => Number(!!a.enabled) - Number(!!b.enabled)
  if (key === 'lastError') return (a, b) => (Number(a.lastErrorAt) || 0) - (Number(b.lastErrorAt) || 0) || Number(!!a.lastError) - Number(!!b.lastError)
  return (a, b) => (Number(a[key]) || 0) - (Number(b[key]) || 0)
}
const groups = computed(() => GROUPS.map((g) => {
  const base = (a, b) => (g.kind === 'PROTOCOL' ? a.cls - b.cls || a.packetId - b.packetId : a.name.localeCompare(b.name))
  const sv = sort.value
  const cmp = sv ? ((c) => (a, b) => (sv.order === 'desc' ? -c(a, b) : c(a, b)) || base(a, b))(cmpBy(sv.key)) : base
  return { ...g, items: filtered.value.filter((s) => s.kind === g.kind && (!g.scope || s.scope === g.scope)).sort(cmp) }
}).filter((g) => g.items.length))
const collapsed = ref(new Set())
function toggleGroup(k) {
  const s = new Set(collapsed.value)
  if (s.has(k)) s.delete(k)
  else s.add(k)
  collapsed.value = s
}
const totals = computed(() => ({
  all: scripts.value.length,
  errors: scripts.value.filter((s) => s.errors > 0).length,
  modified: scripts.value.filter((s) => s.modified).length,
  disabled: scripts.value.filter((s) => !s.enabled).length,
}))

const editing = computed(() => selectedId.value !== null || !!draft.value)
async function canLeave() {
  if (!editorDirty.value) return true
  return confirm({ title: '未保存的修改', message: '当前脚本有未保存的修改，确定切换？', danger: true, confirmText: '放弃修改' })
}
async function open(s) {
  if (s.id === selectedId.value && !draft.value) return
  if (!(await canLeave())) return
  draft.value = null
  editorDirty.value = false
  selectedId.value = s.id
  tab.value = 'scripts'
}
async function closeEditor() {
  if (!(await canLeave())) return
  draft.value = null
  editorDirty.value = false
  selectedId.value = null
}
async function onCreate(d) {
  if (!(await canLeave())) return
  editorDirty.value = false
  selectedId.value = null
  draft.value = d
  draftKey.value++
  router.setQuery({ id: 'new' })
}
function newFromPacket() {
  newPreset.value = { scope: 'CHANNEL', cls: 1, packetId: '' }
  newOpen.value = true
}
function newScript() {
  newPreset.value = null
  newOpen.value = true
}
function onSaved(r, wasNew) {
  const i = scripts.value.findIndex((s) => s.id === r.id)
  const summary = { ...r }
  delete summary.content
  if (i >= 0) scripts.value.splice(i, 1, { ...scripts.value[i], ...summary })
  else scripts.value = [...scripts.value, summary]
  if (wasNew) {
    draft.value = null
    editorDirty.value = false
    selectedId.value = r.id
  }
}
function onDeleted(id) {
  scripts.value = scripts.value.filter((s) => s.id !== id)
  editorDirty.value = false
  selectedId.value = null
}
async function toggleEnabled(s, v) {
  const old = s.enabled
  s.enabled = v
  try {
    await scriptApi.update(s.id, { enabled: v, note: v ? '启用' : '停用' })
    toast.success(`${s.title || s.name} 已${v ? '启用' : '停用'}`)
    load(true)
  } catch {
    s.enabled = old
  }
}
async function reloadAll() {
  if (!(await confirm({ title: '全部重新加载', message: '从数据库重新加载全部脚本并重建 JS 上下文？玩家不会掉线，但正在执行的定时器会被重置。', confirmText: '重新加载' }))) return
  reloading.value = true
  try {
    const r = await scriptApi.reload()
    toast.success('已重新加载，代数 ' + r.generation)
    loadTypings(true)
    load(true)
  } finally {
    reloading.value = false
  }
}

const overviewCols = [
  { key: 'cls', title: 'cls', width: '56px', align: 'center' },
  { key: 'packetId', title: '协议号', width: '120px', sortable: true },
  { key: 'name', title: '常量名 / 中文名', minWidth: '240px', sortable: true },
  { key: 'category', title: '分类', width: '100px', sortable: true },
  { key: 'enabled', title: '启用', width: '70px', align: 'center', sortable: true },
  { key: 'version', title: '版本', width: '80px', align: 'center', sortable: true },
  { key: 'calls', title: '调用', width: '90px', align: 'right', sortable: true },
  { key: 'errors', title: '错误', width: '80px', align: 'right', sortable: true },
  { key: 'avgMicros', title: '平均耗时', width: '110px', align: 'right', sortable: true },
  { key: 'lastError', title: '最后错误', minWidth: '200px', sortable: true },
]
const libCols = overviewCols.filter((c) => c.key !== 'cls' && c.key !== 'packetId')

onMounted(() => {
  load()
  timer = setInterval(() => { if (!document.hidden && tab.value === 'scripts') load(true) }, 10000)
  if (qy.id === 'new') newScript()
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="scripts-page">
    <div class="scripts-top">
      <UiTabs v-model="tab" :tabs="[{ key: 'scripts', label: '协议脚本', icon: 'code', badge: totals.all || '' }, { key: 'console', label: 'JS 控制台', icon: 'terminal' }]">
        <template #extra>
          <template v-if="tab === 'scripts'">
            <span v-if="totals.errors" class="small danger-text"><UiIcon name="xCircle" :size="12" /> {{ totals.errors }} 个脚本有错误</span>
            <UiButton size="sm" icon="refresh" :loading="reloading" @click="reloadAll">全部重新加载</UiButton>
            <UiButton size="sm" icon="hash" @click="newFromPacket">从协议号新建</UiButton>
            <UiButton size="sm" type="primary" icon="plus" @click="newScript">新建脚本</UiButton>
          </template>
        </template>
      </UiTabs>
    </div>

    <div v-if="tab === 'console' && !viewingIsActive" class="notice notice--info" style="margin: 12px 12px 0">
      <UiIcon name="info" :size="14" />
      <span>JS 控制台在运行时中执行，使用的是激活版本「{{ versions.items.find((v) => v.active)?.name || versions.active }}」的协议脚本与 PVF，与当前查看的版本无关。</span>
    </div>
    <JsConsole v-if="tab === 'console'" />

    <div v-else class="scripts-body" :class="{ 'is-editing': editing }">
      <!-- 列表 / 筛选 -->
      <aside class="scripts-side">
        <div class="scripts-filter">
          <UiInput v-model="q" size="sm" icon="search" clearable placeholder="协议号（十进制/0x）/ 常量名 / 中文名" />
          <div class="flex gap-8">
            <UiSelect v-model="kindFilter" size="sm" :options="kindOptions" clearable placeholder="全部类型" style="flex: 1" />
            <UiSelect v-model="category" size="sm" :options="catOptions" clearable filterable placeholder="全部分类" style="flex: 1" />
          </div>
          <div class="flex gap-12 wrap">
            <UiCheckbox v-model="onlyErrors" :label="'有错误' + (totals.errors ? ' (' + totals.errors + ')' : '')" />
            <UiCheckbox v-model="onlyModified" :label="'已修改' + (totals.modified ? ' (' + totals.modified + ')' : '')" />
            <span class="right muted small">{{ filtered.length }} / {{ totals.all }}</span>
          </div>
        </div>
        <div v-if="editing" class="scripts-list">
          <div v-if="loading && !scripts.length" class="center" style="padding: 24px"><UiSpinner /></div>
          <div v-if="draft" class="script-item is-active is-draft">
            <div class="script-item__top"><UiTag size="sm" type="success">新建</UiTag><b class="ellipsis">{{ draft.title || draft.name }}</b></div>
            <div class="script-item__sub mono">{{ draft.name }}</div>
          </div>
          <template v-for="g in groups" :key="g.key">
            <div class="script-group" @click="toggleGroup(g.key)">
              <UiIcon :name="collapsed.has(g.key) ? 'chevronRight' : 'chevronDown'" :size="12" />
              <UiIcon :name="g.icon" :size="13" />
              <span>{{ g.label }}</span><span class="muted">{{ g.items.length }}</span>
            </div>
            <template v-if="!collapsed.has(g.key)">
              <div v-for="s in g.items" :key="s.id" class="script-item" :class="{ 'is-active': s.id === selectedId && !draft, 'is-disabled': !s.enabled }" :title="s.description || s.title" @click="open(s)">
                <div class="script-item__top">
                  <span v-if="s.kind === 'PROTOCOL'" class="script-item__id mono">{{ s.packetId }}</span>
                  <span class="ellipsis flex-1">{{ s.title || s.name }}</span>
                  <i v-if="s.errors > 0" class="status-dot is-off" :title="s.errors + ' 次错误'"></i>
                  <i v-else-if="s.modified" class="status-dot is-warn" title="已修改（与内置不同）"></i>
                </div>
                <div class="script-item__sub mono">
                  <template v-if="s.kind === 'PROTOCOL'">{{ hex(s.packetId, 4) }} · cls{{ s.cls }} · </template>{{ s.name }}
                </div>
              </div>
            </template>
          </template>
          <UiEmpty v-if="!loading && !groups.length" compact text="没有匹配的脚本" />
        </div>
      </aside>

      <!-- 编辑器 -->
      <section v-if="editing" class="scripts-editor">
        <div class="scripts-editor__close"><UiButton size="sm" type="ghost" icon="list" title="返回列表总览" @click="closeEditor">总览</UiButton></div>
        <ScriptEditor v-if="draft" ref="editorRef" :key="'new' + draftKey" :draft="draft" :categories="categories" @saved="onSaved" @deleted="onDeleted" @dirty="(v) => (editorDirty = v)" />
        <ScriptEditor v-else ref="editorRef" :key="selectedId" :script-id="selectedId" :categories="categories" @saved="onSaved" @deleted="onDeleted" @dirty="(v) => (editorDirty = v)" />
      </section>

      <!-- 总览表 -->
      <section v-else class="scripts-overview">
        <div v-if="loadError" class="notice notice--danger" style="margin: 16px"><UiIcon name="alert" :size="14" /><span>脚本列表加载失败：{{ loadError }}</span></div>
        <div v-if="loading && !scripts.length" class="center" style="padding: 60px"><UiSpinner text="加载中…" /></div>
        <UiEmpty v-else-if="!groups.length && !loadError" icon="code" :text="scripts.length ? '没有匹配的脚本' : '还没有脚本'">
          <UiButton type="primary" icon="plus" @click="newScript">新建脚本</UiButton>
        </UiEmpty>
        <div v-for="g in groups" :key="g.key" class="scripts-group">
          <div class="scripts-group__head" @click="toggleGroup(g.key)">
            <UiIcon :name="collapsed.has(g.key) ? 'chevronRight' : 'chevronDown'" :size="14" />
            <UiIcon :name="g.icon" :size="15" />
            <b>{{ g.label }}</b>
            <span class="muted small">{{ g.items.length }} 个</span>
            <span v-if="g.scope" class="muted small mono">{{ SCRIPT_SCOPES[g.scope] }} / {{ g.scope }}</span>
          </div>
          <UiTable v-if="!collapsed.has(g.key)" v-model:sort="sort" :columns="g.kind === 'PROTOCOL' ? overviewCols : libCols" :data="g.items" size="sm" clickable
            :row-class="(r) => (!r.enabled ? 'is-muted' : '')" @row-click="open">
            <template #cell-packetId="{ row }"><span class="mono"><b>{{ row.packetId }}</b> <span class="muted">{{ hex(row.packetId, 4) }}</span></span></template>
            <template #cell-name="{ row }">
              <span class="cell-stack">
                <span class="flex gap-4"><b>{{ row.title || row.name }}</b><UiTag v-if="row.modified" size="sm" type="warning">已修改</UiTag><UiTag v-if="!row.builtin" size="sm" type="info">自定义</UiTag></span>
                <span class="cell-sub mono">{{ row.name }}</span>
              </span>
            </template>
            <template #cell-category="{ row }"><UiTag v-if="row.category" size="sm">{{ row.category }}</UiTag></template>
            <template #cell-enabled="{ row }"><span @click.stop><UiSwitch size="sm" :model-value="row.enabled" @change="(v) => toggleEnabled(row, v)" /></span></template>
            <template #cell-version="{ row }"><span class="mono" :title="(row.updatedBy || '') + ' ' + fmtTime(row.updatedAt)">v{{ row.version }}</span></template>
            <template #cell-calls="{ row }"><span class="num">{{ fmtNum(row.calls ?? 0) }}</span></template>
            <template #cell-errors="{ row }"><span class="num" :class="{ 'danger-text strong': row.errors > 0, muted: !row.errors }">{{ fmtNum(row.errors ?? 0) }}</span></template>
            <template #cell-avgMicros="{ row }"><span class="num">{{ row.avgMicros !== undefined ? fmtMicros(row.avgMicros) : '—' }}</span></template>
            <template #cell-lastError="{ row }">
              <span v-if="row.lastError" class="danger-text small ellipsis" style="display: block" :title="row.lastError + '\n' + fmtTime(row.lastErrorAt)">{{ truncate(row.lastError.split('\n')[0], 120) }}</span>
              <span v-else class="muted">—</span>
            </template>
          </UiTable>
        </div>
      </section>
    </div>
  </div>

  <NewScriptDialog v-model:open="newOpen" :scripts="scripts" :preset="newPreset" @create="onCreate" @open-existing="open" />
</template>
