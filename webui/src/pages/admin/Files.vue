<script setup vapor>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { fileApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { toast } from '../../stores/toast.js'
import { viewingCode, viewingInfo, viewingIsActive } from '../../stores/clientVersions.js'
import UiCheckbox from '../../components/UiCheckbox.vue'
import { confirm, prompt } from '../../stores/dialogs.js'
import { FILE_CATEGORIES } from '../../utils/constants.js'
import { fmtBytes, fmtNum, fmtTime, fmtAgo, shortHash, copyText } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiTag from '../../components/UiTag.vue'
import UiTree from '../../components/UiTree.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiProgress from '../../components/UiProgress.vue'
import UiInput from '../../components/UiInput.vue'
import FileTextEditor from './files/FileTextEditor.vue'

const TEXT_EXT = /\.(ini|cfg|txt|xml|lst|json|csv|log|conf|properties|nut|etc)$/i

const status = ref(null)
const dir = ref(router.current.query.dir || '')
const entries = ref([])
const loading = ref(false)
const q = ref('')
const tree = ref(null)
let pollTimer = 0

const crumbs = computed(() => {
  const parts = dir.value ? dir.value.split('/') : []
  return [{ label: '游戏根目录', path: '' }, ...parts.map((p, i) => ({ label: p, path: parts.slice(0, i + 1).join('/') }))]
})
const shown = computed(() => {
  const k = q.value.trim().toLowerCase()
  return k ? entries.value.filter((e) => e.name.toLowerCase().includes(k)) : entries.value
})
const summary = computed(() => {
  const files = entries.value.filter((e) => !e.dir)
  return { dirs: entries.value.length - files.length, files: files.length, size: files.reduce((s, f) => s + (f.size || 0), 0) }
})
const columns = [
  { key: 'name', title: '名称', minWidth: '180px' },
  { key: 'size', title: '大小', width: '90px', align: 'right' },
  { key: 'mtime', title: '修改时间', width: '140px' },
  { key: 'sha256', title: 'SHA-256', width: '110px' },
  { key: 'category', title: '分类', width: '120px' },
  { key: 'required', title: '仅缺失时下载', width: '96px', align: 'center', tip: '开启后：客户端已有该文件时不强制与服务器一致（required=false），适合玩家可自定义的配置文件' },
  { key: 'actions', title: '操作', width: '176px' },
]
const catOptions = Object.entries(FILE_CATEGORIES).map(([value, label]) => ({ label, value, desc: value }))

async function loadStatus() {
  try {
    status.value = await fileApi.status({ silent: true })
    clearTimeout(pollTimer)
    if (status.value?.scanning) pollTimer = setTimeout(loadStatus, 1500)
  } catch {
    // 忽略
  }
}
async function loadDir() {
  loading.value = true
  try {
    const r = await fileApi.list(dir.value)
    entries.value = r.entries || []
  } catch {
    entries.value = []
  } finally {
    loading.value = false
  }
}
function go(path) {
  dir.value = path
  q.value = ''
}
watch(dir, (d) => { router.setQuery({ dir: d || null }); loadDir() })
async function treeLoad(node) {
  const r = await fileApi.list(node ? node.key : '')
  return (r.entries || []).filter((e) => e.dir).map((e) => ({ key: e.path, label: e.name, leaf: false, desc: e.children ? String(e.children) : '' }))
}
function refreshAll() {
  loadDir()
  loadStatus()
  tree.value?.reload(null)
}
async function rescan() {
  await fileApi.rescan()
  toast.info('已开始重新扫描，完成后清单版本会更新')
  setTimeout(loadStatus, 300)
}

// ---------- 分类 / 强制更新 ----------
async function setCategory(e, cat) {
  const old = e.category
  e.category = cat
  try {
    await fileApi.meta(e.path, cat, null)
    toast.success(`${e.name} → ${FILE_CATEGORIES[cat]}`)
    loadStatus()
  } catch {
    e.category = old
  }
}
async function setOptional(e, optional) {
  const old = e.required
  e.required = !optional
  e.saving = true
  try {
    await fileApi.meta(e.path, null, !optional)
    toast.success(optional ? `${e.name}：仅在客户端缺失时下载` : `${e.name}：强制与服务器一致`)
  } catch {
    e.required = old
  } finally {
    e.saving = false
  }
}

// ---------- 文件操作 ----------
function openEntry(e) {
  if (e.dir) go(e.path)
}
async function mkdir() {
  const name = await prompt({ title: '新建目录', label: '目录名（可用 / 创建多级）', placeholder: '例如 ImagePacks2', required: true, validate: (v) => (/[\\:*?"<>|]/.test(v) ? '名称不能包含 \\ : * ? " < > |' : '') })
  if (!name) return
  const path = (dir.value ? dir.value + '/' : '') + name.trim().replace(/^\/+|\/+$/g, '')
  await fileApi.mkdir(path)
  toast.success('已创建目录 ' + path)
  loadDir()
  tree.value?.reload(dir.value || null)
}
async function rename(e) {
  const name = await prompt({ title: '重命名', label: '新名称（包含 / 时视为相对根目录的新路径）', value: e.name, required: true, validate: (v) => (/[\\:*?"<>|]/.test(v) ? '名称不能包含 \\ : * ? " < > |' : '') })
  if (!name || name === e.name) return
  const to = name.includes('/') ? name.replace(/^\/+/, '') : (dir.value ? dir.value + '/' : '') + name
  await fileApi.rename(e.path, to)
  toast.success('已重命名为 ' + to)
  loadDir()
  if (e.dir) tree.value?.reload(null)
  loadStatus()
}
async function remove(e) {
  const ok = await confirm({
    title: e.dir ? '删除目录' : '删除文件', danger: true,
    message: e.dir ? `删除目录「${e.path}」及其中全部 ${e.children ?? ''} 项内容？客户端更新清单会同步移除这些文件。` : `删除文件「${e.path}」？`,
    typeToConfirm: e.dir ? e.name : '',
  })
  if (!ok) return
  await fileApi.remove(e.path)
  toast.success('已删除')
  loadDir()
  if (e.dir) tree.value?.reload(null)
  loadStatus()
}
function download(e) {
  const a = document.createElement('a')
  a.href = fileApi.downloadUrl(e.path)
  a.download = e.name
  document.body.appendChild(a)
  a.click()
  a.remove()
}
async function copyHash(e) {
  if (e.sha256 && (await copyText(e.sha256))) toast.success('SHA-256 已复制')
}
const editing = ref(null)

// ---------- 上传 ----------
const fileInput = ref(null)
const folderInput = ref(null)
const uploads = reactive({ active: false, total: 0, done: 0, files: 0, finished: 0, current: '', abort: null, errors: [] })
const dragOver = ref(false)
const BATCH_BYTES = 256 * 1024 * 1024
// 每个文件在 multipart 里占 2 个字段（文件 + 路径），服务端 max-part-count = 3000
const BATCH_FILES = 100
/** 上传文件夹时只上传文件夹里面的内容（去掉最外层文件夹名） */
const contentsOnly = ref(localStorage.getItem('dnf.files.contentsOnly') === '1')
watch(contentsOnly, (v) => localStorage.setItem('dnf.files.contentsOnly', v ? '1' : '0'))
/** 去掉最外层目录：a/b/c.txt → b/c.txt；没有目录层的文件不变 */
function stripTop(p) {
  const i = p.indexOf('/')
  return contentsOnly.value && i > 0 ? p.slice(i + 1) : p
}

async function startUpload(list) {
  if (!list.length) return
  if (uploads.active) return toast.warning('已有上传任务进行中')
  const total = list.reduce((s, x) => s + x.file.size, 0)
  const ok = await confirm({
    title: '上传到 ' + (dir.value || '游戏根目录'),
    message: `上传 ${list.length} 个文件（${fmtBytes(total)}）？同名文件会被覆盖，并立即作为更新发布给登录器。`,
    detail: list.slice(0, 15).map((x) => x.path).join('\n') + (list.length > 15 ? `\n… 等 ${list.length} 个` : ''),
    confirmText: '开始上传',
  })
  if (!ok) return
  Object.assign(uploads, { active: true, total, done: 0, files: list.length, finished: 0, current: '', errors: [] })
  const batches = []
  let cur = [], bytes = 0
  for (const x of list) {
    if (cur.length && (bytes + x.file.size > BATCH_BYTES || cur.length >= BATCH_FILES)) { batches.push(cur); cur = []; bytes = 0 }
    cur.push(x)
    bytes += x.file.size
  }
  if (cur.length) batches.push(cur)
  let base = 0
  for (const b of batches) {
    if (!uploads.active) break
    uploads.current = b[0].path + (b.length > 1 ? ` 等 ${b.length} 个` : '')
    const job = fileApi.upload(dir.value, b.map((x) => x.file), b.map((x) => x.path), (loaded) => { uploads.done = base + loaded })
    uploads.abort = job.abort
    try {
      await job.promise
      uploads.finished += b.length
    } catch (e) {
      uploads.errors.push(e.message)
      if (e.status === -1) break
    }
    base += b.reduce((s, x) => s + x.file.size, 0)
    uploads.done = base
  }
  const errs = uploads.errors.length
  uploads.active = false
  uploads.abort = null
  if (errs) toast.error(`上传结束：成功 ${uploads.finished} 个，失败 ${errs} 批（${uploads.errors[0]}）`)
  else toast.success(`已上传 ${uploads.finished} 个文件`)
  loadDir()
  loadStatus()
  tree.value?.reload(null)
}
function cancelUpload() {
  uploads.active = false
  uploads.abort?.()
}
function onPickFiles(e) {
  const list = [...e.target.files].map((f) => ({ file: f, path: f.name }))
  e.target.value = ''
  startUpload(list)
}
function onPickFolder(e) {
  const list = [...e.target.files].map((f) => ({ file: f, path: stripTop(f.webkitRelativePath || f.name) }))
  e.target.value = ''
  startUpload(list)
}
function readEntry(entry, prefix, out) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((f) => { out.push({ file: f, path: prefix + f.name }); resolve() }, () => resolve())
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      const all = []
      const next = () => reader.readEntries(async (batch) => {
        if (!batch.length) {
          for (const c of all) await readEntry(c, prefix + entry.name + '/', out)
          resolve()
        } else { all.push(...batch); next() }
      }, () => resolve())
      next()
    } else resolve()
  })
}
async function onDrop(e) {
  e.preventDefault()
  dragOver.value = false
  const items = [...(e.dataTransfer?.items || [])]
  const out = []
  if (items.length && items[0].webkitGetAsEntry) {
    const entries2 = items.map((i) => i.webkitGetAsEntry()).filter(Boolean)
    for (const en of entries2) await readEntry(en, '', out)
  } else {
    for (const f of e.dataTransfer?.files || []) out.push({ file: f, path: f.name })
  }
  startUpload(out.map((x) => ({ ...x, path: stripTop(x.path) })))
}
let dragDepth = 0
function onDragEnter(e) { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragDepth++; dragOver.value = true } }
function onDragLeave() { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragOver.value = false }

// ---------- 清空全部文件 ----------
const clearing = ref(false)
async function clearAll() {
  const v = viewingInfo.value
  const code = viewingCode.value
  if (viewingIsActive.value) {
    toast.warning('激活版本正在为玩家提供服务，不能清空。请先激活其他版本')
    return
  }
  const ok = await confirm({
    title: '清空全部客户端文件', danger: true, confirmText: '清空',
    message: `删除「${v?.name || code}」游戏目录下的全部 ${fmtNum(status.value?.fileCount ?? 0)} 个文件与子目录？`,
    detail: `目录：${status.value?.root || ''}\n\n删除后无法恢复，需要重新上传。该版本的协议脚本与 PVF 待应用变更不受影响。`,
    typeToConfirm: code,
  })
  if (!ok) return
  clearing.value = true
  try {
    const r = await fileApi.clear(code)
    toast.success(`已清空：删除 ${fmtNum(r.deleted)} 个文件`)
    go('')
    refreshAll()
  } finally {
    clearing.value = false
  }
}

onMounted(() => { loadDir(); loadStatus() })
onBeforeUnmount(() => { clearTimeout(pollTimer); if (uploads.active) cancelUpload() })
</script>

<template>
  <div class="files-page">
  <div class="page-head files-head">
    <div class="page-head__main">
      <div class="page-title">客户端文件管理</div>
      <div class="page-desc">上传即发布更新：登录器按文件清单（SHA-256）比对后自动下载有变化的文件。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="refresh" @click="refreshAll">刷新</UiButton>
      <UiButton icon="search" :loading="status?.scanning" @click="rescan">重新扫描</UiButton>
      <UiButton type="danger-text" icon="trash" :loading="clearing" :disabled="viewingIsActive || uploads.active" :title="viewingIsActive ? '激活版本不能清空，请先激活其他版本' : '删除该版本游戏目录下的全部文件'" @click="clearAll">清空全部文件</UiButton>
    </div>
  </div>

  <div class="ui-card files-stats">
    <div class="files-stat"><span class="files-stat__ico"><UiIcon name="file" :size="15" /></span><div><b>{{ fmtNum(status?.fileCount) }}</b><span>文件数</span></div></div>
    <div class="files-stat"><span class="files-stat__ico"><UiIcon name="database" :size="15" /></span><div><b>{{ fmtBytes(status?.totalSize) }}</b><span>总大小</span></div></div>
    <div class="files-stat"><span class="files-stat__ico"><UiIcon name="package" :size="15" /></span><div><b>{{ fmtNum(status?.patchFiles) }}</b><span>补丁文件</span></div></div>
    <div class="files-stat"><span class="files-stat__ico"><UiIcon name="history" :size="15" /></span><div><b :title="fmtTime(status?.lastScanAt)">{{ status?.lastScanAt ? fmtAgo(status.lastScanAt) : '—' }}</b><span>上次扫描</span></div></div>
    <div class="files-stat files-stat--scan">
      <span class="files-stat__ico" :class="status?.scanning ? 'is-busy' : 'is-ok'"><UiIcon :name="status?.scanning ? 'refresh' : 'checkCircle'" :spin="!!status?.scanning" :size="15" /></span>
      <div v-if="status?.scanning" class="flex-1">
        <UiProgress :value="status.done" :max="status.total || 1" :text="fmtNum(status.done) + ' / ' + fmtNum(status.total)" />
        <span>正在扫描</span>
      </div>
      <div v-else><b class="success-text">空闲</b><span>扫描状态</span></div>
    </div>
    <div class="files-meta">
      <div class="files-meta__row"><span>清单版本</span><code class="mono ellipsis" :title="status?.version">{{ status?.version || '—' }}</code></div>
      <div class="files-meta__row"><span>根目录</span><code class="mono ellipsis" :title="status?.root">{{ status?.root || '—' }}</code></div>
    </div>
  </div>
  <div class="ui-card files-box" :class="{ 'is-drag': dragOver }" @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="onDragLeave" @drop="onDrop">
    <aside class="files-tree">
      <div class="files-tree__root" :class="{ 'is-selected': dir === '' }" @click="go('')"><UiIcon name="home" :size="14" /> 游戏根目录</div>
      <UiTree ref="tree" :load="treeLoad" :selected-key="dir || null" empty-text="无子目录" @select="(n) => go(n.key)" />
    </aside>
    <section class="files-main">
      <div class="files-bar">
        <div class="files-crumbs">
          <template v-for="(c, i) in crumbs" :key="c.path">
            <UiIcon v-if="i > 0" name="chevronRight" :size="12" class="muted" />
            <a href="#" :class="{ 'is-cur': i === crumbs.length - 1 }" @click.prevent="go(c.path)">{{ c.label }}</a>
          </template>
        </div>
        <UiInput v-model="q" size="sm" icon="search" clearable placeholder="筛选当前目录" style="width: 180px" />
        <UiButton size="sm" icon="upload" type="primary" :disabled="uploads.active" @click="fileInput.click()">上传文件</UiButton>
        <UiButton size="sm" icon="folder" :disabled="uploads.active" @click="folderInput.click()">上传文件夹</UiButton>
        <UiCheckbox v-model="contentsOnly" label="仅上传文件夹内的内容" title="勾选：选中 client 文件夹时，只把里面的文件传到当前目录；不勾选：连 client 文件夹本身一起传" />
        <UiButton size="sm" icon="plus" @click="mkdir">新建目录</UiButton>
        <input ref="fileInput" type="file" multiple hidden @change="onPickFiles" />
        <input ref="folderInput" type="file" webkitdirectory directory multiple hidden @change="onPickFolder" />
      </div>

      <div v-if="uploads.active" class="files-upload">
        <UiIcon name="upload" :size="15" />
        <div class="flex-1">
          <div class="small">正在上传 {{ uploads.finished }} / {{ uploads.files }}：<span class="mono">{{ uploads.current }}</span></div>
          <UiProgress :value="uploads.done" :max="uploads.total || 1" :text="fmtBytes(uploads.done) + ' / ' + fmtBytes(uploads.total)" />
        </div>
        <UiButton size="sm" type="danger-text" @click="cancelUpload">取消</UiButton>
      </div>

      <div class="files-table">
        <UiTable :columns="columns" :data="shown" row-key="path" :loading="loading" size="sm" empty-text="空目录（可拖拽文件或文件夹到此处上传）" @row-dblclick="openEntry">
          <template #cell-name="{ row }">
            <span class="cell-main">
              <UiIcon :name="row.dir ? 'folder' : TEXT_EXT.test(row.name) ? 'fileText' : 'file'" :size="15" :class="row.dir ? 'files-ico-dir' : 'muted'" />
              <a v-if="row.dir" href="#" class="strong" @click.prevent="go(row.path)">{{ row.name }}</a>
              <span v-else class="ellipsis" :title="row.path">{{ row.name }}</span>
              <span v-if="row.dir" class="cell-sub">{{ row.children }} 项</span>
              <UiTag v-if="!row.dir && !row.tracked && row.category !== 'ignore'" size="sm" type="warning" title="不在更新清单中（未扫描或被忽略）">未入清单</UiTag>
            </span>
          </template>
          <template #cell-size="{ row }"><span v-if="!row.dir" class="num" :title="fmtNum(row.size) + ' 字节'">{{ fmtBytes(row.size) }}</span><span v-else></span></template>
          <template #cell-mtime="{ row }"><span v-if="!row.dir" :title="fmtTime(row.mtime)">{{ fmtTime(row.mtime, false) }}</span><span v-else></span></template>
          <template #cell-sha256="{ row }">
            <span v-if="row.sha256" class="hex copyable" :title="row.sha256 + '（点击复制）'" @click.stop="copyHash(row)">{{ shortHash(row.sha256, 10) }}</span>
            <span v-else-if="!row.dir" class="muted">—</span><span v-else></span>
          </template>
          <template #cell-category="{ row }">
            <UiSelect v-if="!row.dir" size="sm" :model-value="row.category || 'resource'" :options="catOptions" @change="(v) => setCategory(row, v)" /><span v-else></span>
          </template>
          <template #cell-required="{ row }">
            <UiSwitch v-if="!row.dir && row.category !== 'ignore'" size="sm" :model-value="row.required === false" :loading="row.saving" @change="(v) => setOptional(row, v)" /><span v-else></span>
          </template>
          <template #cell-actions="{ row }">
            <span class="row-actions">
              <span class="row-actions__icon"><UiButton v-if="!row.dir" size="sm" type="text" square icon="download" title="下载" @click="download(row)" /></span>
              <span class="row-actions__icon"><UiButton v-if="!row.dir && TEXT_EXT.test(row.name) && row.size <= 1048576" size="sm" type="text" square icon="edit" title="在线编辑" @click="editing = row" /></span>
              <UiButton size="sm" type="text" @click="rename(row)">重命名</UiButton>
              <UiButton size="sm" type="danger-text" @click="remove(row)">删除</UiButton>
            </span>
          </template>
        </UiTable>
      </div>
      <div class="hint-bar">
        <span>{{ summary.dirs }} 个目录，{{ summary.files }} 个文件，{{ fmtBytes(summary.size) }}</span>
        <span class="right">支持把文件 / 文件夹直接拖到此区域上传 · 双击目录进入</span>
      </div>
    </section>
    <div v-if="dragOver" class="files-drop"><UiIcon name="upload" :size="36" /><div>松开鼠标，上传到「{{ dir || '游戏根目录' }}」</div></div>
  </div>

  </div>

  <FileTextEditor :file="editing" @close="editing = null" @saved="loadDir(); loadStatus()" />
</template>
