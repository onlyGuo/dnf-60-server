<script setup vapor>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { scriptApi } from '../../../api/index.js'
import { router } from '../../../router/index.js'
import { toast } from '../../../stores/toast.js'
import { confirm } from '../../../stores/dialogs.js'
import { loadTypings, setActiveLibrary, releaseActiveLibrary, updateLibrarySource } from '../../../monaco/index.js'
import { SCRIPT_KINDS, SCRIPT_SCOPES } from '../../../utils/constants.js'
import { fmtTime, fmtAgo, fmtNum, fmtMicros, hex, debounce, truncate } from '../../../utils/format.js'
import { typeHeader, sourceName, parsePacketId } from './templates.js'
import MonacoEditor from '../../../components/MonacoEditor.vue'
import MonacoDiff from '../../../components/MonacoDiff.vue'
import UiButton from '../../../components/UiButton.vue'
import UiInput from '../../../components/UiInput.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiTextarea from '../../../components/UiTextarea.vue'
import UiSwitch from '../../../components/UiSwitch.vue'
import UiTag from '../../../components/UiTag.vue'
import UiTabs from '../../../components/UiTabs.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiSpinner from '../../../components/UiSpinner.vue'
import UiEmpty from '../../../components/UiEmpty.vue'
import UiDropdown from '../../../components/UiDropdown.vue'
import ScriptLogPanel from './ScriptLogPanel.vue'

const props = defineProps({
  scriptId: { type: Number, default: null },
  /** 新建草稿：{ kind, scope, cls, packetId, name, title, category, description, enabled, content } */
  draft: { type: Object, default: null },
  categories: { type: Array, default: () => [] },
})
const emit = defineEmits(['saved', 'deleted', 'dirty'])

const isNew = computed(() => !props.scriptId)
const record = ref(null)
const loading = ref(false)
const error = ref('')
const content = ref('')
const savedContent = ref('')
const meta = reactive({ kind: 'PROTOCOL', scope: 'CHANNEL', cls: 1, packetId: '', name: '', title: '', category: '', description: '', enabled: true })
const savedMeta = ref('')
const metaErr = reactive({ name: '', packetId: '', cls: '' })
const note = ref('')
const saving = ref(false)
const view = ref('code')
const showMeta = ref(localStorage.getItem('dnf.script.meta') !== '0')
const showLogs = ref(localStorage.getItem('dnf.script.logs') === '1')
watch(showMeta, (v) => localStorage.setItem('dnf.script.meta', v ? '1' : '0'))
watch(showLogs, (v) => localStorage.setItem('dnf.script.logs', v ? '1' : '0'))
const editor = ref(null)
const cursor = ref({ line: 1, column: 1 })
const diags = ref([])
const validating = ref(false)
const typingsOk = ref(null)

const metaJson = () => JSON.stringify({ ...meta, packetId: String(meta.packetId) })
const dirty = computed(() => content.value !== savedContent.value || metaJson() !== savedMeta.value)
watch(dirty, (v) => emit('dirty', v), { immediate: true })
const header = computed(() => typeHeader(meta.kind, meta.name, savedContent.value))
const modelPath = computed(() => `file:///scripts/${props.scriptId || 'new-' + Date.now().toString(36)}.js`)
const src = computed(() => sourceName({ ...meta, packetId: parsePacketId(meta.packetId) }))
const isProto = computed(() => meta.kind === 'PROTOCOL')

function applyRecord(r) {
  record.value = r
  Object.assign(meta, {
    kind: r.kind, scope: r.scope || 'CHANNEL', cls: r.cls ?? 1, packetId: r.kind === 'PROTOCOL' ? String(r.packetId ?? '') : '',
    name: r.name || '', title: r.title || '', category: r.category || '', description: r.description || '', enabled: r.enabled !== false,
  })
  savedMeta.value = metaJson()
  content.value = r.content ?? ''
  savedContent.value = content.value
}
async function load() {
  if (!props.scriptId) return
  loading.value = true
  error.value = ''
  try {
    applyRecord(await scriptApi.get(props.scriptId))
    validateNow()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
function initDraft() {
  const d = props.draft || {}
  record.value = null
  Object.assign(meta, {
    kind: d.kind || 'PROTOCOL', scope: d.scope || 'CHANNEL', cls: d.cls ?? 1, packetId: d.packetId !== undefined && d.packetId !== null ? String(d.packetId) : '',
    name: d.name || '', title: d.title || '', category: d.category || '', description: d.description || '', enabled: d.enabled !== false,
  })
  savedMeta.value = ''
  content.value = d.content || ''
  savedContent.value = ''
  validateNow()
}

// ---------------- 语法检查（停止输入 600ms 后） ----------------
let vSeq = 0
async function validateNow() {
  const id = ++vSeq
  validating.value = true
  try {
    const list = await scriptApi.validate(content.value, meta.kind)
    if (id !== vSeq) return
    diags.value = Array.isArray(list) ? list : []
    editor.value?.setMarkers(diags.value)
  } catch {
    // 校验接口失败时不打扰
  } finally {
    if (id === vSeq) validating.value = false
  }
}
const validateLater = debounce(validateNow, 600)
function onInput(v) {
  content.value = v
  validateLater()
}
function onReady() {
  editor.value?.setMarkers(diags.value)
}

// ---------------- 保存 ----------------
function validateMeta() {
  metaErr.name = !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(meta.name) ? '只能包含字母、数字、下划线、点、横线，且以字母或下划线开头（≤64）' : ''
  metaErr.packetId = ''
  metaErr.cls = ''
  if (isProto.value) {
    const pid = parsePacketId(meta.packetId)
    if (!Number.isInteger(pid) || pid < 0 || pid > 65535) metaErr.packetId = '协议号需为 0~65535（支持 0x 十六进制）'
    if (!Number.isInteger(meta.cls) || meta.cls < 0 || meta.cls > 255) metaErr.cls = '范围 0~255'
  }
  return !metaErr.name && !metaErr.packetId && !metaErr.cls
}
async function save() {
  if (saving.value) return
  if (!validateMeta()) {
    showMeta.value = true
    return toast.warning('请修正脚本属性中的错误')
  }
  if (!isNew.value && !dirty.value) return toast.info('没有修改')
  if (diags.value.length && !(await confirm({ title: '存在语法错误', message: `脚本有 ${diags.value.length} 处语法错误，保存后该脚本将无法正常执行。仍然保存？`, danger: true, confirmText: '仍然保存' }))) return
  const body = {
    kind: meta.kind, scope: isProto.value ? meta.scope : '', cls: isProto.value ? meta.cls : 0, packetId: isProto.value ? parsePacketId(meta.packetId) : 0,
    name: meta.name.trim(), title: meta.title.trim() || meta.name.trim(), description: meta.description, category: meta.category.trim(),
    enabled: meta.enabled, content: content.value, note: note.value.trim() || null,
  }
  saving.value = true
  try {
    const r = isNew.value ? await scriptApi.create(body) : await scriptApi.update(props.scriptId, body)
    const wasNew = isNew.value
    applyRecord(r)
    note.value = ''
    toast.success(wasNew ? '脚本已创建并生效' : `已保存为 v${r.version}，已热更新`)
    if (r.kind === 'LIBRARY') {
      updateLibrarySource(r.name, r.content)
      loadTypings(true)
    }
    if (view.value === 'history') loadRevisions()
    else revisions.value = null
    emit('saved', r, wasNew)
  } finally {
    saving.value = false
  }
}

// ---------------- 历史版本 ----------------
const revisions = ref(null)
const revLoading = ref(false)
const revSel = ref(null)
const revContent = ref('')
const revContentLoading = ref(false)
async function loadRevisions() {
  if (!props.scriptId) return
  revLoading.value = true
  try {
    revisions.value = await scriptApi.revisions(props.scriptId)
    if (revisions.value.length && !revSel.value) pickRevision(revisions.value[0])
  } finally {
    revLoading.value = false
  }
}
async function pickRevision(r) {
  revSel.value = r
  revContentLoading.value = true
  try {
    revContent.value = (await scriptApi.revision(r.id)).content
  } finally {
    revContentLoading.value = false
  }
}
async function restoreRevision() {
  if (!revSel.value) return
  if (dirty.value && !(await confirm({ title: '载入历史版本', message: '当前有未保存的修改，载入后会被覆盖。', danger: true, confirmText: '载入' }))) return
  content.value = revContent.value
  view.value = 'code'
  validateLater()
  toast.info(`已载入 v${revSel.value.version} 的内容，按 Ctrl+S 保存后生效`)
  if (!note.value) note.value = '恢复到 v' + revSel.value.version
}

// ---------------- 内置版本 ----------------
const builtin = ref(null)
const builtinLoading = ref(false)
async function loadBuiltin() {
  builtinLoading.value = true
  try {
    builtin.value = (await scriptApi.builtin(props.scriptId)).content
  } catch {
    builtin.value = null
  } finally {
    builtinLoading.value = false
  }
}
async function resetBuiltin() {
  if (!(await confirm({ title: '恢复内置版本', danger: true, confirmText: '恢复内置',
    message: '用内置种子脚本覆盖当前内容并立即生效？当前内容会保留在历史版本中。' + (dirty.value ? '\n未保存的修改将丢失。' : '') }))) return
  const r = await scriptApi.reset(props.scriptId)
  applyRecord(r)
  validateNow()
  if (r.kind === 'LIBRARY') {
    updateLibrarySource(r.name, r.content)
    loadTypings(true)
  }
  revisions.value = null
  view.value = 'code'
  toast.success('已恢复内置版本')
  emit('saved', r, false)
}
watch(view, (v) => {
  if (v === 'history' && !revisions.value) loadRevisions()
  if (v === 'builtin' && builtin.value === null) loadBuiltin()
})

// ---------------- 删除 / 其他 ----------------
async function remove() {
  if (!(await confirm({ title: '删除脚本', danger: true, typeToConfirm: meta.name,
    message: `删除「${meta.title || meta.name}」（${src.value}）？删除后对应${isProto.value ? '协议将不再被处理' : meta.kind === 'LIBRARY' ? '公共库将无法被 require' : '事件将不再触发'}，历史版本也会一并删除。` }))) return
  await scriptApi.remove(props.scriptId)
  toast.success('脚本已删除')
  emit('deleted', props.scriptId)
}
async function toggleEnabled(v) {
  meta.enabled = v
  if (isNew.value) return
  // 启用开关单独保存，不影响未保存的代码
  try {
    const r = await scriptApi.update(props.scriptId, { enabled: v, note: v ? '启用' : '停用' })
    record.value = { ...record.value, ...r, content: undefined }
    const m = JSON.parse(savedMeta.value)
    m.enabled = v
    savedMeta.value = JSON.stringify(m)
    toast.success(v ? '已启用' : '已停用')
    emit('saved', r, false)
  } catch {
    meta.enabled = !v
  }
}
const moreItems = computed(() => [
  { label: '历史版本', value: 'history', icon: 'history', disabled: isNew.value },
  { label: '与内置版本对比', value: 'builtin', icon: 'diff', disabled: !record.value?.builtin },
  { label: '恢复内置版本', value: 'reset', icon: 'undo', disabled: !record.value?.builtin },
  { divider: true },
  { label: '重新语法检查', value: 'validate', icon: 'check' },
  { label: '刷新类型提示', value: 'typings', icon: 'refresh' },
  { divider: true },
  { label: '删除脚本', value: 'delete', icon: 'trash', danger: true, disabled: isNew.value },
])
async function onMore(cmd) {
  if (cmd === 'history' || cmd === 'builtin') view.value = cmd
  else if (cmd === 'reset') resetBuiltin()
  else if (cmd === 'validate') validateNow()
  else if (cmd === 'typings') { typingsOk.value = await loadTypings(true); toast[typingsOk.value ? 'success' : 'error'](typingsOk.value ? '类型提示已刷新' : '类型声明加载失败') }
  else if (cmd === 'delete') remove()
}
const tabs = computed(() => [
  { key: 'code', label: '代码', icon: 'code' },
  { key: 'history', label: '历史版本', icon: 'history', disabled: isNew.value, badge: revisions.value ? revisions.value.length : '' },
  { key: 'builtin', label: '与内置对比', icon: 'diff', disabled: !record.value?.builtin, badge: record.value?.modified ? '已改' : '' },
])
function gotoLine(l) {
  view.value = 'code'
  setTimeout(() => editor.value?.revealLine(l), 30)
}
const kindOptions = Object.entries(SCRIPT_KINDS).map(([value, label]) => ({ label: label + '（' + value + '）', value }))
const scopeOptions = Object.entries(SCRIPT_SCOPES).map(([value, label]) => ({ label: label + '（' + value + '）', value }))
const catOptions = computed(() => props.categories.map((c) => ({ label: c, value: c })))
const pidNum = computed(() => parsePacketId(meta.packetId))

// 正在编辑的公共库不作为 extraLib 注入（编辑器模型就是它本身）
const libName = computed(() => (meta.kind === 'LIBRARY' ? (record.value?.name || meta.name || '').trim() || null : null))
let registeredLib = null
watch(libName, (n) => {
  if (registeredLib && registeredLib !== n) releaseActiveLibrary(registeredLib)
  registeredLib = n
  if (n) setActiveLibrary(n)
}, { immediate: true })

// 离开确认
function onBeforeUnload(e) {
  if (dirty.value) { e.preventDefault(); e.returnValue = '' }
}
let offGuard = null
onMounted(async () => {
  window.addEventListener('beforeunload', onBeforeUnload)
  offGuard = router.addLeaveGuard(() => (dirty.value ? confirm({ title: '离开页面', message: '脚本有未保存的修改，确定离开？', danger: true, confirmText: '放弃修改并离开' }) : true))
  typingsOk.value = await loadTypings()
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  offGuard?.()
  validateLater.cancel()
  releaseActiveLibrary(registeredLib)
})
if (props.scriptId) load()
else initDraft()

defineExpose({ isDirty: () => dirty.value, save })
</script>

<template>
  <div class="se">
    <div v-if="loading && !record" class="se-loading"><UiSpinner text="正在加载脚本…" /></div>
    <UiEmpty v-else-if="error" icon="alert" :text="error"><UiButton @click="load">重试</UiButton></UiEmpty>
    <template v-else>
      <div class="se-bar">
        <div class="se-title">
          <div class="se-title__main">
            <span class="ellipsis">{{ meta.title || meta.name || '未命名脚本' }}</span>
            <UiTag size="sm" :type="meta.kind === 'PROTOCOL' ? 'primary' : meta.kind === 'LIBRARY' ? 'info' : 'warning'">{{ SCRIPT_KINDS[meta.kind] }}</UiTag>
            <UiTag v-if="isNew" size="sm" type="success">新建</UiTag>
            <UiTag v-if="record?.modified" size="sm" type="warning" title="与内置版本不同">已修改</UiTag>
            <UiTag v-if="!meta.enabled" size="sm" type="danger">已停用</UiTag>
            <span v-if="dirty" class="se-dirty" title="有未保存的修改">●</span>
          </div>
          <div class="se-title__sub mono">
            <template v-if="isProto">{{ meta.scope }} · cls={{ meta.cls }} · id={{ Number.isInteger(pidNum) ? pidNum + ' (' + hex(pidNum, 4) + ')' : '?' }} · </template>
            {{ meta.name || '—' }}
            <template v-if="record"> · v{{ record.version }} · {{ record.updatedBy || '—' }} {{ record.updatedAt ? fmtAgo(record.updatedAt) : '' }}</template>
          </div>
        </div>
        <div class="se-actions">
          <UiSwitch :model-value="meta.enabled" size="sm" label="启用" @change="toggleEnabled" />
          <UiInput v-model="note" size="sm" placeholder="修改备注（可选）" maxlength="255" style="width: 170px" @enter="save" />
          <UiButton type="primary" size="sm" icon="save" :loading="saving" :disabled="!isNew && !dirty" title="保存并热更新 (Ctrl+S)" @click="save">保存</UiButton>
          <UiButton size="sm" :type="showMeta ? 'default' : 'ghost'" icon="sidebar" title="脚本属性" @click="showMeta = !showMeta">属性</UiButton>
          <UiButton size="sm" :type="showLogs ? 'default' : 'ghost'" icon="activity" title="运行日志" @click="showLogs = !showLogs">日志</UiButton>
          <UiDropdown :items="moreItems" @command="onMore"><UiButton size="sm" type="ghost" square icon="more" title="更多" /></UiDropdown>
        </div>
      </div>
      <div class="se-tabs"><UiTabs v-model="view" :tabs="tabs" size="sm" /></div>
      <div class="se-body">
        <div class="se-main">
          <!-- 代码 -->
          <div v-show="view === 'code'" class="se-code">
            <div class="se-editor">
              <MonacoEditor ref="editor" :model-value="content" language="javascript" :path="modelPath" :header="header" minimap
                @update:model-value="onInput" @save="save" @ready="onReady" @cursor="(c) => (cursor = c)" />
            </div>
            <div v-if="diags.length" class="se-problems">
              <div v-for="(d, i) in diags.slice(0, 5)" :key="i" class="se-problem" @click="gotoLine(d.line)">
                <UiIcon name="xCircle" :size="13" /><span class="mono">第 {{ d.line }} 行 {{ d.column }} 列</span><span class="ellipsis">{{ d.message }}</span>
              </div>
            </div>
            <ScriptLogPanel v-if="showLogs" class="se-logs" :script="{ ...meta, packetId: pidNum }" :source="src" @goto="gotoLine" @close="showLogs = false" />
          </div>
          <!-- 历史 -->
          <div v-if="view === 'history'" class="se-history">
            <div class="se-history__list">
              <div v-if="revLoading && !revisions" class="center" style="padding: 20px"><UiSpinner /></div>
              <div v-else-if="!revisions?.length" class="muted small center" style="padding: 20px">没有历史版本</div>
              <div v-for="r in revisions || []" :key="r.id" class="se-rev" :class="{ 'is-active': revSel?.id === r.id }" @click="pickRevision(r)">
                <div class="flex gap-8"><b>v{{ r.version }}</b><span v-if="record && r.version === record.version" class="ui-tag ui-tag--success ui-tag--sm">当前</span><span class="right muted small">{{ fmtNum(r.size) }} 字</span></div>
                <div class="small">{{ r.note || '（无备注）' }}</div>
                <div class="muted small">{{ r.updated_by || '—' }} · {{ fmtTime(r.created_at) }}</div>
              </div>
            </div>
            <div class="se-history__diff">
              <div class="se-diff-bar">
                <span v-if="revSel" class="small">左：<b>v{{ revSel.version }}</b>　右：<b>编辑器当前内容</b>{{ dirty ? '（未保存）' : '' }}</span>
                <UiButton class="right" size="sm" type="primary" icon="undo" :disabled="!revSel || revContentLoading" @click="restoreRevision">恢复到此版本</UiButton>
              </div>
              <div class="se-diff">
                <div v-if="revContentLoading" class="se-loading"><UiSpinner /></div>
                <MonacoDiff v-else-if="revSel" :original="revContent" :modified="content" language="javascript" />
                <UiEmpty v-else compact text="选择左侧的版本查看差异" />
              </div>
            </div>
          </div>
          <!-- 内置对比 -->
          <div v-if="view === 'builtin'" class="se-history__diff">
            <div class="se-diff-bar">
              <span class="small">左：<b>内置版本</b>　右：<b>编辑器当前内容</b>{{ dirty ? '（未保存）' : '' }}</span>
              <UiTag v-if="record && !record.modified && !dirty" type="success" size="sm">与内置一致</UiTag>
              <UiButton class="right" size="sm" type="danger" icon="undo" @click="resetBuiltin">恢复内置版本</UiButton>
            </div>
            <div class="se-diff">
              <div v-if="builtinLoading" class="se-loading"><UiSpinner /></div>
              <MonacoDiff v-else-if="builtin !== null" :original="builtin" :modified="content" language="javascript" />
              <UiEmpty v-else compact text="该脚本没有内置版本" />
            </div>
          </div>
        </div>

        <!-- 属性 -->
        <aside v-if="showMeta" class="se-meta">
          <div class="form-section">脚本属性</div>
          <UiFormItem label="类型">
            <UiSelect v-model="meta.kind" :options="kindOptions" :disabled="!isNew" />
          </UiFormItem>
          <template v-if="isProto">
            <UiFormItem label="来源">
              <UiSelect v-model="meta.scope" :options="scopeOptions" />
            </UiFormItem>
            <div class="form-grid form-grid--2">
              <UiFormItem label="cls" :error="metaErr.cls"><UiInput v-model="meta.cls" number type="number" min="0" max="255" :invalid="!!metaErr.cls" /></UiFormItem>
              <UiFormItem label="协议号" :error="metaErr.packetId" :hint="Number.isInteger(pidNum) ? hex(pidNum, 4) : '十进制或 0x'"><UiInput v-model="meta.packetId" mono placeholder="如 15 或 0x0F" :invalid="!!metaErr.packetId" /></UiFormItem>
            </div>
          </template>
          <UiFormItem :label="isProto ? '常量名' : meta.kind === 'LIBRARY' ? '库名（require 名称）' : '事件名'" required :error="metaErr.name">
            <UiInput v-model="meta.name" mono maxlength="64" :placeholder="isProto ? 'CS_SELECT_CHARACTER' : meta.kind === 'LIBRARY' ? 'gm' : 'channel.connect'" :invalid="!!metaErr.name" @blur="validateMeta" />
          </UiFormItem>
          <UiFormItem label="中文名称"><UiInput v-model="meta.title" maxlength="64" placeholder="例如 选择角色" /></UiFormItem>
          <UiFormItem label="分类">
            <UiInput v-model="meta.category" maxlength="32" placeholder="例如 角色 / 物品 / 副本" />
            <div v-if="catOptions.length" class="flex wrap gap-4 mt-8">
              <button v-for="c in catOptions.slice(0, 16)" :key="c.value" type="button" class="chip" :class="{ 'is-active': meta.category === c.value }" @click="meta.category = c.value">{{ c.label }}</button>
            </div>
          </UiFormItem>
          <UiFormItem label="描述"><UiTextarea v-model="meta.description" :rows="4" maxlength="1024" placeholder="协议用途、字段说明…" /></UiFormItem>
          <div class="se-meta__src muted small">源文件名：<code>{{ src }}</code></div>
          <template v-if="record">
            <div class="form-section mt-16">运行统计</div>
            <table class="kv-table small">
              <tbody>
                <tr><th>调用次数</th><td class="num">{{ fmtNum(record.calls ?? 0) }}</td></tr>
                <tr><th>错误次数</th><td class="num" :class="{ 'danger-text': record.errors > 0 }">{{ fmtNum(record.errors ?? 0) }}</td></tr>
                <tr><th>平均耗时</th><td>{{ record.avgMicros !== undefined ? fmtMicros(record.avgMicros) : '—' }}</td></tr>
                <tr><th>最后调用</th><td>{{ record.lastCallAt ? fmtTime(record.lastCallAt) : '—' }}</td></tr>
                <tr v-if="record.lastError"><th>最后错误</th><td><div class="danger-text pre small">{{ truncate(record.lastError, 600) }}</div><div class="muted">{{ fmtTime(record.lastErrorAt) }}</div></td></tr>
              </tbody>
            </table>
          </template>
        </aside>
      </div>
      <div class="se-status">
        <span>第 {{ cursor.line }} 行，第 {{ cursor.column }} 列</span>
        <span v-if="validating" class="muted"><UiIcon name="refresh" spin :size="11" /> 检查中</span>
        <span v-else-if="diags.length" class="danger-text"><UiIcon name="xCircle" :size="11" /> {{ diags.length }} 个语法错误</span>
        <span v-else class="success-text"><UiIcon name="checkCircle" :size="11" /> 语法正确</span>
        <span v-if="typingsOk === false" class="warning-text" title="GET /api/admin/scripts/typings 失败"><UiIcon name="alert" :size="11" /> 类型提示未加载</span>
        <span class="right muted">JavaScript (GraalJS) · <kbd>Ctrl</kbd>+<kbd>S</kbd> 保存 · <kbd>Ctrl</kbd>+<kbd>Space</kbd> 补全</span>
      </div>
    </template>
  </div>
</template>
