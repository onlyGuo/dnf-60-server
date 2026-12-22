<script setup vapor>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { pvfApi, catalogApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { isSuper } from '../../stores/auth.js'
import { viewingIsActive } from '../../stores/clientVersions.js'
import { toast } from '../../stores/toast.js'
import { confirm, prompt } from '../../stores/dialogs.js'
import { fmtBytes, fmtNum, fmtTime, copyText, debounce, shortHash } from '../../utils/format.js'
import { rarityName, gradeName } from '../../utils/constants.js'
import UiTabs from '../../components/UiTabs.vue'
import UiTree from '../../components/UiTree.vue'
import UiInput from '../../components/UiInput.vue'
import UiButton from '../../components/UiButton.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import UiTag from '../../components/UiTag.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiDropdown from '../../components/UiDropdown.vue'
import MonacoEditor from '../../components/MonacoEditor.vue'
import ItemPicker from '../../components/ItemPicker.vue'
import ItemIcon from '../../components/ItemIcon.vue'
import PvfPending from './pvf/PvfPending.vue'
import PvfBackups from './pvf/PvfBackups.vue'
import PvfApplyDialog from './pvf/PvfApplyDialog.vue'
import PvfNewFileDialog from './pvf/PvfNewFileDialog.vue'
import PvfUploadDialog from './pvf/PvfUploadDialog.vue'

const TAB_KEYS = ['files', 'items', 'pending', 'backups']
// 物品目录来自运行时（激活版本）的 PVF 静态目录，未激活版本不提供
const tab = ref(TAB_KEYS.includes(router.current.query.tab) && !(router.current.query.tab === 'items' && !viewingIsActive.value) ? router.current.query.tab : 'files')
watch(tab, (t) => router.setQuery({ tab: t === 'files' ? null : t }))
const canWrite = computed(() => isSuper.value)

// =====================================================================
// 待应用变更
// =====================================================================
const pending = reactive({ items: [], count: 0, conflicts: 0, applying: false, loading: false })
const pendingSel = ref(router.current.query.diff || '')
const pendingMap = computed(() => new Map(pending.items.map((p) => [p.path, p])))
async function loadPending() {
  pending.loading = true
  try {
    const r = await pvfApi.pending({ silent: true })
    Object.assign(pending, { items: r.items || [], count: r.count || 0, conflicts: r.conflicts || 0, applying: !!r.applying })
  } catch {
    // 保留旧列表
  } finally {
    pending.loading = false
  }
}
const tabs = computed(() => [
  { key: 'files', label: '文件浏览', icon: 'folder' },
  { key: 'items', label: '物品目录', icon: 'package', disabled: !viewingIsActive.value },
  { key: 'pending', label: '待应用变更', icon: 'diff', badge: pending.count || null },
  { key: 'backups', label: '备份', icon: 'archive' },
])
function kindOf(p) {
  return p.op === 'delete' ? 'delete' : p.existsInPvf ? 'modify' : 'add'
}
const MARK = { modify: { badge: 'M', type: 'warning', title: '有待应用的修改' }, add: { badge: 'A', type: 'success', title: '待应用的新增文件' }, delete: { badge: 'D', type: 'danger', title: '已标记删除（待应用）' } }
function nodeMeta(n) {
  const map = pendingMap.value
  if (n.leaf) {
    const p = map.get(n.key)
    if (!p) return null
    const m = MARK[kindOf(p)]
    return { badge: m.badge, badgeType: m.type, badgeTitle: m.title + (p.conflict ? '（冲突）' : ''), cls: 'is-pending is-' + kindOf(p) }
  }
  const prefix = n.key + '/'
  let c = 0
  for (const k of map.keys()) if (k.startsWith(prefix)) c++
  return c ? { badge: String(c), badgeType: 'warning', badgeTitle: c + ' 个待应用变更' } : null
}

// =====================================================================
// 文件浏览与编辑
// =====================================================================
const tree = ref(null)
const editorRef = ref(null)
const path = ref(router.current.query.path || '')
const doc = ref(null)
const content = ref('')
const base = ref('')
const charset = ref('')
const editing = ref(false)
const saving = ref(false)
const fileLoading = ref(false)
const fileError = ref('')
const q = ref('')
const results = ref(null)
const searching = ref(false)
const wrap = ref(false)
const reloading = ref(false)
/** 每次载入文件换一个 Monaco 模型，撤销历史不会跨文件 */
const docSeq = ref(0)
/** 根目录加载失败的原因（例如该版本还没有 Script.pvf） */
const treeError = ref('')
async function treeLoad(node) {
  let r
  try {
    r = await pvfApi.list(node ? node.key : '')
    if (!node) treeError.value = ''
  } catch (e) {
    if (node) throw e
    treeError.value = e.message
    return []
  }
  const b = r.dir || ''
  return [
    ...(r.dirs || []).map((d) => ({ key: b + d, label: d, leaf: false })),
    ...(r.files || []).map((f) => ({ key: f.path, label: f.name, leaf: true, desc: f.size >= 0 ? fmtBytes(f.size) : '新增', icon: f.added ? 'filePlus' : 'fileText' })),
  ]
}
const isPendingView = computed(() => doc.value?.source === 'pending')
const pendingOp = computed(() => doc.value?.pendingOp || null)
const docKind = computed(() => {
  const d = doc.value
  if (!d?.hasPending) return null
  return d.pendingOp === 'delete' ? 'delete' : d.exists ? 'modify' : 'add'
})
/** 当前看到的是不是「工作版本」（有修改时是待应用版本，没有修改时是原版） */
const isWorking = computed(() => {
  const d = doc.value
  if (!d) return false
  if (!d.hasPending) return true
  return d.pendingOp === 'upsert' && isPendingView.value
})
const canEdit = computed(() => canWrite.value && !!doc.value && !doc.value.binary && !doc.value.deleted && isWorking.value)
const dirty = computed(() => editing.value && content.value !== base.value)
const language = computed(() => (/\.xml$/i.test(path.value) ? 'xml' : 'ini'))
const charsetOptions = [{ label: 'CP949', value: 'CP949', desc: '韩文脚本' }, { label: 'GBK', value: 'GBK', desc: '中文字符串' }]

async function loadDoc(p, { mode = 'auto', cs = '' } = {}) {
  fileLoading.value = true
  fileError.value = ''
  try {
    const r = await pvfApi.file(p, { pending: mode !== 'original', charset: cs || undefined })
    if (p !== path.value) return
    doc.value = r
    charset.value = r.charset || 'CP949'
    content.value = r.content ?? ''
    base.value = content.value
    docSeq.value++
  } catch (e) {
    if (p !== path.value) return
    doc.value = null
    content.value = base.value = ''
    fileError.value = e.message
  } finally {
    if (p === path.value) fileLoading.value = false
  }
}
async function confirmDiscard(what = '打开其他文件') {
  if (!dirty.value) return true
  return confirm({ title: '放弃未保存的修改', message: `「${path.value}」有未保存的修改，${what}将丢失这些修改。`, danger: true, confirmText: '放弃修改' })
}
async function openFile(p, opts = {}) {
  if (p === path.value && doc.value && !Object.keys(opts).length) return
  if (p !== path.value && !(await confirmDiscard())) return
  path.value = p
  router.setQuery({ path: p })
  linkResult.value = null
  editing.value = !!opts.edit
  await loadDoc(p, opts)
}
function onSelect(n) {
  if (n.leaf) openFile(n.key)
}
async function switchView(mode) {
  if (mode === (isPendingView.value ? 'pending' : 'original')) return
  if (!(await confirmDiscard('切换版本'))) return
  editing.value = false
  loadDoc(path.value, { mode, cs: charset.value })
}
async function changeCharset(cs) {
  if (!doc.value || cs === doc.value.charset) return
  if (!(await confirmDiscard('切换编码'))) { charset.value = doc.value.charset; return }
  loadDoc(path.value, { mode: isPendingView.value ? 'pending' : 'original', cs })
}
watch(charset, (cs) => changeCharset(cs))
async function toggleEdit() {
  if (!canEdit.value) return
  if (editing.value) {
    if (!(await confirmDiscard('退出编辑'))) return
    content.value = base.value
    editing.value = false
  } else {
    editing.value = true
    setTimeout(() => editorRef.value?.focus(), 50)
  }
}
async function save() {
  if (!canEdit.value) {
    if (doc.value && canWrite.value && !isWorking.value) toast.info('当前查看的是原版，请切换到「待应用版本」再编辑')
    return
  }
  if (!editing.value) { toast.info('先点击「编辑」进入编辑模式'); return }
  if (!dirty.value) { toast.info('没有修改'); return }
  const note = await prompt({
    title: '保存为待应用变更', label: '修改备注（可选，显示在待应用列表与审计日志中）', placeholder: '例如：调整需求等级为 30',
    value: doc.value?.pendingNote || '', confirmText: '保存',
  })
  if (note === null) return
  saving.value = true
  try {
    const r = await pvfApi.save({ path: path.value, content: content.value, charset: charset.value, note: note.trim() || null })
    if (r.unchanged) toast.info('内容与 PVF 原文件相同，已撤销该文件的待应用变更')
    else toast.success(`已保存为待应用变更（共 ${r.pendingCount} 项），审阅后点击「一键应用」生效`, 4000)
    await Promise.all([loadPending(), loadDoc(path.value, { cs: charset.value })])
    editing.value = !r.unchanged
  } catch (e) {
    toast.error('保存失败：' + e.message, 8000)
    // 编码错误会指出行号：在编辑器里标出来
    const m = /第\s*(\d+)\s*行/.exec(e.message || '')
    if (m) editorRef.value?.setMarkers([{ line: Number(m[1]), column: 1, endColumn: 400, message: e.message }], 'pvf-save')
  } finally {
    saving.value = false
  }
}
async function markDelete() {
  const note = await prompt({
    title: '标记删除', danger: true, confirmText: '标记删除',
    message: `把「${path.value}」标记为删除。文件现在不会被删除，一键应用时才会从 PVF 中移除；在应用前可以随时撤销。`,
    label: '备注（可选）', placeholder: '删除原因',
  })
  if (note === null) return
  try {
    const r = await pvfApi.markDelete(path.value, note.trim() || null)
    toast.success(r.unchanged ? '已撤销这个未应用的新增文件' : '已标记删除（待应用）')
    editing.value = false
    await afterChange()
  } catch {
    // 已提示
  }
}
async function discardCurrent() {
  const d = doc.value
  if (!d?.hasPending) return
  if (!(await confirm({ title: '撤销待应用变更', message: `撤销「${path.value}」的待应用${docKind.value === 'delete' ? '删除标记' : docKind.value === 'add' ? '新增' : '修改'}？保存的内容会被丢弃，PVF 中的文件不受影响。`, danger: true, confirmText: '撤销变更' }))) return
  await discard(path.value)
}
async function discard(p) {
  try {
    await pvfApi.discard(p)
    toast.success('已撤销：' + p)
    if (p === path.value) editing.value = false
    await afterChange(p)
  } catch {
    // 已提示
  }
}
async function afterChange(p = path.value) {
  await loadPending()
  tree.value?.reload(null)
  if (p === path.value && path.value) {
    await loadDoc(path.value, { cs: charset.value })
    if (fileError.value) { path.value = ''; doc.value = null; fileError.value = ''; router.setQuery({ path: null }) }
  }
}
async function onCreated(p) {
  await loadPending()
  tree.value?.reload(null)
  tab.value = 'files'
  openFile(p)
}
async function onUploaded(p) {
  await loadPending()
  tree.value?.reload(null)
  if (p === path.value) loadDoc(p)
  else openFile(p)
}
function showDiff(p = path.value) {
  pendingSel.value = p
  tab.value = 'pending'
}
function openFromPending(item) {
  tab.value = 'files'
  openFile(item.path, { mode: item.op === 'delete' ? 'original' : 'auto' })
}
async function discardFromPending(item) {
  if (!(await confirm({ title: '撤销待应用变更', message: `撤销「${item.path}」的待应用变更？保存的内容会被丢弃。`, danger: true, confirmText: '撤销变更' }))) return
  discard(item.path)
}
const moreItems = computed(() => {
  const d = doc.value
  const out = [{ label: '复制路径', value: 'copy', icon: 'copy' }]
  if (canWrite.value && d) {
    out.push({ divider: true })
    out.push({ label: d.exists ? '上传文件替换…' : '上传文件…', value: 'upload', icon: 'upload' })
    if (d.hasPending) out.push({ label: '查看差异', value: 'diff', icon: 'diff' })
    if (d.hasPending) out.push({ label: '撤销待应用变更', value: 'discard', icon: 'undo', danger: true })
    if (d.exists && pendingOp.value !== 'delete') out.push({ label: '标记删除', value: 'delete', icon: 'trash', danger: true })
  }
  return out
})
function onMore(cmd) {
  if (cmd === 'copy') copyPath()
  else if (cmd === 'upload') openUpload(path.value)
  else if (cmd === 'diff') showDiff()
  else if (cmd === 'discard') discardCurrent()
  else if (cmd === 'delete') markDelete()
}

const doSearch = debounce(async () => {
  const k = q.value.trim()
  if (!k) { results.value = null; return }
  searching.value = true
  try {
    results.value = await pvfApi.search(k.toLowerCase(), 500)
  } catch {
    results.value = []
  } finally {
    searching.value = false
  }
}, 350)
watch(q, () => doSearch())
async function copyPath() {
  if (await copyText(path.value)) toast.success('路径已复制')
}
async function reloadPvf() {
  if (!(await confirm({ title: '重新加载 PVF', message: '从磁盘重新读取 Script.pvf 并重建静态目录（不断开玩家，脚本代次 +1）。用于手动替换了 PVF 文件之后；待应用变更不受影响。', confirmText: '重新加载' }))) return
  reloading.value = true
  try {
    const r = await pvfApi.reload()
    toast.success(`PVF 已重新加载：${fmtNum(r.entries)} 个文件`)
    tree.value?.reload(null)
    loadPending()
  } finally {
    reloading.value = false
  }
}

// 新增 / 上传
const newOpen = ref(false)
const newDir = computed(() => (path.value.includes('/') ? path.value.slice(0, path.value.lastIndexOf('/')) : ''))
const upload = reactive({ open: false, path: '' })
function openUpload(p = '') {
  upload.path = p
  upload.open = true
}

// 离开确认
const offLeave = router.addLeaveGuard(async () => !dirty.value || (await confirm({ title: '离开页面', message: `「${path.value}」有未保存的修改，离开后将丢失。`, danger: true, confirmText: '离开' })))
function beforeUnload(e) {
  if (dirty.value) { e.preventDefault(); e.returnValue = '' }
}
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => { offLeave(); window.removeEventListener('beforeunload', beforeUnload) })

// =====================================================================
// 字符串引用
// =====================================================================
const link = ref('')
const linkResult = ref(null)
const linkLoading = ref(false)
const links = computed(() => {
  const set = new Set()
  const re = /<\d+::[^<>\s`]+`?[^<>]*?>/g
  let m
  while ((m = re.exec(content.value)) && set.size < 60) set.add(m[0])
  return [...set]
})
async function resolveLink(l) {
  const v = (l ?? link.value).trim()
  if (!v) return
  link.value = v
  linkLoading.value = true
  try {
    linkResult.value = await pvfApi.string(v)
  } finally {
    linkLoading.value = false
  }
}

// =====================================================================
// 一键应用 / 备份恢复
// =====================================================================
const applyDlg = reactive({ open: false, kind: 'apply', backup: '', resume: null })
const backupsRef = ref(null)
async function openApply() {
  if (dirty.value && !(await confirm({ title: '有未保存的修改', message: `「${path.value}」的修改还没有保存为待应用变更，不会包含在这次应用中。是否继续？`, confirmText: '继续' }))) return
  await loadPending()
  if (!pending.count) { toast.info('没有待应用的变更'); return }
  Object.assign(applyDlg, { open: true, kind: 'apply', backup: '', resume: null })
}
function openRestore(name) {
  Object.assign(applyDlg, { open: true, kind: 'restore', backup: name, resume: null })
}
async function onApplyDone(t) {
  pending.applying = false
  await loadPending()
  tree.value?.reload(null)
  backupsRef.value?.load()
  if (path.value && t.status === 'success') {
    editing.value = false
    await loadDoc(path.value)
    if (fileError.value) { path.value = ''; doc.value = null; fileError.value = '' }
  }
}

onMounted(async () => {
  loadPending()
  if (path.value) loadDoc(path.value)
  try {
    const r = await pvfApi.applyStatus()
    if (r.busy && r.task?.status === 'running') Object.assign(applyDlg, { open: true, kind: r.task.type, backup: r.task.result?.restoredFrom || '', resume: r.task })
  } catch {
    // 忽略
  }
})

// =====================================================================
// 物品目录
// =====================================================================
const item = ref(null)
const itemDetail = ref(null)
const itemLoading = ref(false)
async function pickItem(it) {
  item.value = it
  itemDetail.value = null
  if (it.manual) return
  itemLoading.value = true
  try {
    itemDetail.value = await catalogApi.item(it.id)
  } catch {
    itemDetail.value = null
  } finally {
    itemLoading.value = false
  }
}
const detailRows = computed(() => {
  const d = itemDetail.value || item.value
  if (!d) return []
  const LABELS = { id: '物品 ID', name: '名称', category: '分类', equipType: '装备类型', minLevel: '最低等级', rarity: '稀有度', wearSlot: '穿戴部位', durability: '耐久', stackLimit: '堆叠上限', iconImg: '图标文件', iconFrame: '图标帧', path: 'PVF 路径', grade: '品级', price: '价格', weight: '重量', explain: '说明' }
  return Object.entries(d).filter(([k, v]) => k !== 'iconUrl' && v !== null && v !== undefined && v !== '' && typeof v !== 'object').map(([k, v]) => ({
    k, label: LABELS[k] || k, v: k === 'rarity' ? rarityName(v) : k === 'grade' ? gradeName(v) : v,
  }))
})
const detailObjects = computed(() => {
  const d = itemDetail.value
  if (!d) return []
  return Object.entries(d).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => ({ k, v: JSON.stringify(v, null, 2) }))
})
function openItemFile(edit = false) {
  const p = itemDetail.value?.path
  if (!p) return
  tab.value = 'files'
  openFile(p, { edit: edit && canWrite.value })
}
</script>

<template>
  <div class="pvf-page">
    <div class="pvf-top">
      <UiTabs v-model="tab" :tabs="tabs">
        <template #extra>
          <template v-if="canWrite">
            <UiButton size="sm" icon="filePlus" @click="newOpen = true">新增文件</UiButton>
            <UiButton size="sm" icon="upload" @click="openUpload('')">上传</UiButton>
            <UiButton size="sm" icon="refresh" :loading="reloading" @click="reloadPvf">重新加载</UiButton>
            <button type="button" class="pvf-apply-btn" :class="{ 'is-empty': !pending.count, 'is-busy': pending.applying }"
              :title="pending.count ? '把全部待应用变更写入 Script.pvf' : '没有待应用的变更'" @click="pending.applying ? (applyDlg.open = true) : openApply()">
              <UiIcon :name="pending.applying ? 'refresh' : 'zap'" :size="14" :spin="pending.applying" />
              <span>{{ pending.applying ? '应用中…' : '一键应用' }}</span>
              <span class="pvf-apply-btn__badge">{{ pending.count }}</span>
            </button>
          </template>
        </template>
      </UiTabs>
    </div>
    <div v-if="pending.applying" class="pvf-busy-bar">
      <UiSpinner :size="14" /><span>PVF 任务执行中：频道暂停接受新连接，期间不能保存修改。</span>
      <button type="button" class="ui-link-btn" @click="applyDlg.open = true">查看进度</button>
    </div>

    <!-- 文件浏览 -->
    <div v-show="tab === 'files'" class="split">
      <aside class="split__side" style="width: 320px">
        <div style="padding: 8px"><UiInput v-model="q" size="sm" icon="search" clearable placeholder="搜索文件路径（如 equipment/ 或 .stk）" /></div>
        <div class="pane-body" style="padding: 0 4px 8px">
          <template v-if="q.trim()">
            <div v-if="searching" class="center" style="padding: 16px"><UiSpinner :size="16" /></div>
            <div v-else-if="!results?.length" class="muted small center" style="padding: 16px">没有匹配的文件</div>
            <template v-else>
              <div class="muted small" style="padding: 4px 8px">{{ results.length >= 500 ? '前 500 个结果' : results.length + ' 个结果' }}</div>
              <div v-for="r in results" :key="r.path" class="ui-tree__node" :class="[pendingMap.get(r.path) ? 'is-pending is-' + kindOf(pendingMap.get(r.path)) : '', { 'is-selected': r.path === path }]" :title="r.path" @click="openFile(r.path)">
                <UiIcon name="fileText" :size="13" class="ui-tree__icon" />
                <span class="ui-tree__label ellipsis">{{ r.path }}</span>
                <span v-if="pendingMap.get(r.path)" class="ui-tree__badge" :class="'is-' + MARK[kindOf(pendingMap.get(r.path))].type">{{ MARK[kindOf(pendingMap.get(r.path))].badge }}</span>
                <span class="ui-tree__desc">{{ fmtBytes(r.size) }}</span>
              </div>
            </template>
          </template>
          <div v-if="treeError && !q.trim()" class="notice notice--warning" style="margin: 4px"><UiIcon name="alert" :size="14" /><span>{{ treeError }}</span></div>
          <UiTree v-show="!q.trim() && !treeError" ref="tree" :load="treeLoad" :node-meta="nodeMeta" :selected-key="path || null" empty-text="空目录（PVF 未加载？）" @select="onSelect" />
        </div>
        <div v-if="pending.count" class="pvf-side-foot" @click="tab = 'pending'">
          <UiIcon name="diff" :size="14" /><span><b>{{ pending.count }}</b> 个待应用变更<template v-if="pending.conflicts">，<b class="danger-text">{{ pending.conflicts }}</b> 个冲突</template></span>
          <UiIcon name="chevronRight" :size="14" class="right" />
        </div>
      </aside>
      <section class="split__main">
        <div class="pane-head pvf-head">
          <span class="pane-head__title mono ellipsis" :title="path">{{ path || '未打开文件' }}</span>
          <template v-if="doc">
            <UiTag v-if="docKind === 'modify'" size="sm" type="warning" dot title="有待应用的修改">待应用 · 修改</UiTag>
            <UiTag v-else-if="docKind === 'add'" size="sm" type="success" dot title="尚未写入 PVF">待应用 · 新增</UiTag>
            <UiTag v-else-if="docKind === 'delete'" size="sm" type="danger" dot>已标记删除</UiTag>
            <UiTag v-if="doc.binary" size="sm">二进制</UiTag>
            <UiTag v-if="pendingMap.get(path)?.conflict" size="sm" type="danger">冲突</UiTag>
            <span v-if="dirty" class="se-dirty" title="有未保存的修改">● 未保存</span>
          </template>
          <span v-if="doc" class="right flex gap-4 pvf-head__tools">
            <span v-if="doc.hasPending && doc.exists && pendingOp === 'upsert'" class="ui-btn-group pvf-ver">
              <UiButton size="sm" :type="isPendingView ? 'primary' : 'default'" @click="switchView('pending')">待应用版本</UiButton>
              <UiButton size="sm" :type="!isPendingView ? 'primary' : 'default'" @click="switchView('original')">原版</UiButton>
            </span>
            <UiSelect v-if="!doc.binary && !doc.deleted" v-model="charset" size="sm" :options="charsetOptions" style="width: 96px" title="文本编码" />
            <UiButton v-if="!doc.binary" size="sm" :type="wrap ? 'default' : 'ghost'" @click="wrap = !wrap">换行</UiButton>
            <UiButton v-if="canEdit" size="sm" :type="editing ? 'default' : 'ghost'" :icon="editing ? 'eye' : 'edit'" @click="toggleEdit">{{ editing ? '只读' : '编辑' }}</UiButton>
            <UiButton v-if="canEdit && editing" size="sm" :type="dirty ? 'primary' : 'default'" icon="save" :loading="saving" :disabled="pending.applying" title="Ctrl+S" @click="save">保存</UiButton>
            <UiButton v-if="doc.hasPending" size="sm" icon="diff" @click="showDiff()">差异</UiButton>
            <UiDropdown :items="moreItems" @command="onMore"><UiButton size="sm" type="ghost" square icon="more" title="更多" /></UiDropdown>
          </span>
        </div>
        <div v-if="doc && docKind === 'delete'" class="pvf-doc-banner is-danger">
          <UiIcon name="trash" :size="15" /><span>此文件已标记删除，一键应用时会从 PVF 中移除。下面显示的是原版内容。<template v-if="doc.pendingNote">备注：{{ doc.pendingNote }}</template></span>
          <UiButton v-if="canWrite" size="sm" icon="undo" @click="discardCurrent">撤销删除</UiButton>
        </div>
        <div v-else-if="doc && doc.hasPending && !isPendingView" class="pvf-doc-banner">
          <UiIcon name="eye" :size="15" /><span>正在查看 PVF 中的原版（只读）。这个文件有待应用的修改，切换到「待应用版本」继续编辑。</span>
          <UiButton size="sm" @click="switchView('pending')">待应用版本</UiButton>
        </div>
        <div v-else-if="doc && canEdit && !editing" class="pvf-doc-banner is-muted">
          <UiIcon name="lock" :size="14" /><span>只读模式。点击「编辑」后修改，<kbd>Ctrl</kbd>+<kbd>S</kbd> 保存为待应用变更（不会立即修改 PVF）。</span>
        </div>
        <div class="pvf-viewer">
          <div class="pvf-viewer__code">
            <div v-if="fileLoading" class="monaco-host__loading"><UiSpinner text="正在解析…" /></div>
            <UiEmpty v-else-if="fileError" icon="alert" :text="fileError" />
            <UiEmpty v-else-if="!path" icon="layers" text="从左侧目录树选择文件"
              :desc="canWrite ? '打开文件后可在线编辑：保存为待应用变更 → 审阅差异 → 一键应用到 Script.pvf。' : 'PVF 文件只读显示；编辑需要超级管理员。'" />
            <UiEmpty v-else-if="doc?.binary" icon="package" text="二进制文件，不能文本编辑"
              :desc="fmtBytes(doc.size) + ' · SHA-256 ' + (doc.sha256 || '—')">
              <UiButton v-if="canWrite" icon="upload" @click="openUpload(path)">上传文件替换</UiButton>
            </UiEmpty>
            <MonacoEditor v-else ref="editorRef" v-model="content" :language="language" :read-only="!(editing && canEdit)"
              :word-wrap="wrap ? 'on' : 'off'" minimap :path="'file:///pvf/doc-' + docSeq + '.txt'" @save="save" />
          </div>
          <aside class="pvf-links">
            <div class="form-section">字符串引用解析</div>
            <div class="flex gap-4">
              <UiInput v-model="link" size="sm" mono placeholder="例如 <3::name_100>" @enter="resolveLink()" />
              <UiButton size="sm" :loading="linkLoading" @click="resolveLink()">解析</UiButton>
            </div>
            <div v-if="linkResult" class="pvf-links__result">
              <div class="muted small mono">{{ linkResult.link }}</div>
              <div class="pvf-links__text">{{ linkResult.text || '（未找到对应字符串）' }}</div>
            </div>
            <template v-if="links.length">
              <div class="form-section mt-12">本文件中的引用 <span class="muted">（{{ links.length }}）</span></div>
              <div class="flex wrap gap-4">
                <button v-for="l in links" :key="l" type="button" class="chip mono" :title="l" @click="resolveLink(l)">{{ l.length > 28 ? l.slice(0, 28) + '…' : l }}</button>
              </div>
            </template>
          </aside>
        </div>
        <div v-if="doc" class="hint-bar">
          <span>{{ isPendingView ? '待应用版本' : 'PVF 原版' }}</span>
          <span v-if="!doc.binary">· {{ doc.charset }}</span>
          <span>· {{ fmtBytes(doc.size) }}</span>
          <span class="mono" :title="doc.sha256">· SHA-256 {{ shortHash(doc.sha256, 12) }}</span>
          <span v-if="doc.pendingNote" class="ellipsis">· 备注：{{ doc.pendingNote }}</span>
          <span v-if="canEdit" class="right"><kbd>Ctrl</kbd>+<kbd>S</kbd> 保存为待应用</span>
        </div>
      </section>
    </div>

    <!-- 物品目录 -->
    <div v-if="tab === 'items'" class="split">
      <section class="split__main" style="padding: 12px; background: var(--bg-elev)">
        <ItemPicker :selected-id="item?.id ?? null" view="grid" :page-size="60" @pick="pickItem" />
      </section>
      <aside class="split__side pvf-item" style="width: 340px; border-left: 1px solid var(--border); border-right: 0">
        <UiEmpty v-if="!item" icon="package" text="选择物品查看详情" />
        <div v-else class="pvf-item__body">
          <div class="pvf-item__head">
            <ItemIcon :item="itemDetail || item" :size="56" />
            <div class="cell-stack">
              <b class="pvf-item__name" :class="'rarity-' + (itemDetail || item).rarity">{{ (itemDetail || item).name }}</b>
              <span class="mono muted">#{{ item.id }}</span>
              <span><UiTag v-if="(itemDetail || item).rarity !== undefined" size="sm">{{ rarityName((itemDetail || item).rarity) }}</UiTag></span>
            </div>
          </div>
          <div v-if="itemLoading" class="center" style="padding: 16px"><UiSpinner /></div>
          <table class="kv-table small">
            <tbody><tr v-for="r in detailRows" :key="r.k"><th>{{ r.label }}</th><td :class="{ mono: typeof r.v === 'number' || r.k === 'path' || r.k === 'iconImg' }">{{ r.v }}</td></tr></tbody>
          </table>
          <div v-for="o in detailObjects" :key="o.k" class="mt-8">
            <div class="form-section">{{ o.k }}</div>
            <pre class="code-block">{{ o.v }}</pre>
          </div>
          <div v-if="itemDetail?.path" class="flex gap-8 mt-12">
            <UiButton size="sm" icon="fileText" @click="openItemFile(false)">查看 PVF 源文件</UiButton>
            <UiButton v-if="canWrite" size="sm" icon="edit" @click="openItemFile(true)">编辑</UiButton>
          </div>
        </div>
      </aside>
    </div>

    <!-- 待应用变更 -->
    <PvfPending v-if="tab === 'pending'" v-model:selected="pendingSel" :items="pending.items" :loading="pending.loading" :can-write="canWrite"
      :applying="pending.applying" @refresh="loadPending" @open="openFromPending" @discard="discardFromPending" @apply="openApply" />

    <!-- 备份 -->
    <div v-if="tab === 'backups'" class="pvf-scroll">
      <PvfBackups ref="backupsRef" :can-write="canWrite" :applying="pending.applying" @restore="openRestore" />
    </div>

    <PvfApplyDialog v-model:open="applyDlg.open" :kind="applyDlg.kind" :backup="applyDlg.backup" :resume="applyDlg.resume"
      :pending="{ count: pending.count, conflicts: pending.conflicts }" @done="onApplyDone" />
    <PvfNewFileDialog v-model:open="newOpen" :dir="newDir" @saved="onCreated" />
    <PvfUploadDialog v-model:open="upload.open" :path="upload.path" @saved="onUploaded" />
  </div>
</template>
