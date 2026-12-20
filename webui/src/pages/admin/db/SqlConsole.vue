<script setup vapor>
import { ref, computed, shallowRef } from 'vue'
import { dbApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { confirm } from '../../../stores/dialogs.js'
import { fmtNum, fmtTime, copyText, truncate } from '../../../utils/format.js'
import MonacoEditor from '../../../components/MonacoEditor.vue'
import UiButton from '../../../components/UiButton.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiTable from '../../../components/UiTable.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiTag from '../../../components/UiTag.vue'
import UiDrawer from '../../../components/UiDrawer.vue'
import UiEmpty from '../../../components/UiEmpty.vue'
import UiInput from '../../../components/UiInput.vue'

const props = defineProps({ tables: { type: Array, default: () => [] } })
const HKEY = 'dnf.sql.history'
const DKEY = 'dnf.sql.draft'
const READ_ONLY = /^\s*(select|show|describe|desc|explain|with)\b/i

const sql = ref(localStorage.getItem(DKEY) || 'SELECT id, username, role, status, cera, created_at\nFROM accounts\nORDER BY id DESC\nLIMIT 50;')
const maxRows = ref(1000)
const running = ref(false)
const result = shallowRef(null)
const error = ref('')
const lastSql = ref('')
const history = ref(loadHistory())
const historyOpen = ref(false)
const historyQ = ref('')
const editor = ref(null)

let draftTimer = 0
function onChange(v) {
  sql.value = v
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => localStorage.setItem(DKEY, v), 400)
}
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HKEY) || '[]') } catch { return [] }
}
function pushHistory(entry) {
  const list = [entry, ...history.value.filter((h) => h.sql !== entry.sql)].slice(0, 100)
  history.value = list
  localStorage.setItem(HKEY, JSON.stringify(list))
}
const filteredHistory = computed(() => {
  const k = historyQ.value.trim().toLowerCase()
  return k ? history.value.filter((h) => h.sql.toLowerCase().includes(k)) : history.value
})

/** 拆分多条语句（忽略字符串与注释中的分号），只执行第一条非空语句 */
function firstStatement(text) {
  let inS = null, out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], nx = text[i + 1]
    if (!inS && ch === '-' && nx === '-') { const e = text.indexOf('\n', i); out += text.slice(i, e < 0 ? text.length : e); i = e < 0 ? text.length : e - 1; continue }
    if (!inS && ch === '/' && nx === '*') { const e = text.indexOf('*/', i + 2); out += text.slice(i, e < 0 ? text.length : e + 2); i = e < 0 ? text.length : e + 1; continue }
    if (inS) { if (ch === '\\') { out += ch + (nx ?? ''); i++; continue } if (ch === inS) inS = null }
    else if (ch === "'" || ch === '"' || ch === '`') inS = ch
    else if (ch === ';') { if (out.trim()) return { stmt: out.trim(), rest: text.slice(i + 1).trim() } ; out = ''; continue }
    out += ch
  }
  return { stmt: out.trim(), rest: '' }
}
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*--.*$/gm, ' ').trim()
}

async function run(text) {
  const src = typeof text === 'string' && text.trim() ? text : sql.value
  const { stmt, rest } = firstStatement(src)
  if (!stmt) return toast.warning('请输入 SQL')
  const clean = stripComments(stmt)
  if (!clean) return toast.warning('请输入 SQL')
  if (!READ_ONLY.test(clean)) {
    const ok = await confirm({
      title: '执行写操作', danger: true, confirmText: '确认执行',
      message: '这条语句会修改数据库（已记入审计日志）。在线玩家的存档在内存中，直接改库可能被覆盖。',
      detail: truncate(clean, 1200),
    })
    if (!ok) return
  }
  if (rest) toast.info('一次只执行一条语句，已执行第一条')
  running.value = true
  error.value = ''
  lastSql.value = clean
  const t0 = performance.now()
  try {
    const r = await dbApi.query(clean, maxRows.value)
    result.value = r
    pushHistory({ sql: clean, at: Date.now(), ok: true, summary: r.type === 'resultset' ? r.rows.length + ' 行' : '影响 ' + r.affected + ' 行', ms: r.elapsedMs })
  } catch (e) {
    error.value = e.message
    result.value = null
    pushHistory({ sql: clean, at: Date.now(), ok: false, summary: truncate(e.message, 80), ms: Math.round(performance.now() - t0) })
  } finally {
    running.value = false
  }
}

const resCols = computed(() => {
  const r = result.value
  if (!r || r.type !== 'resultset') return []
  return [{ key: '__n', title: '#', width: '56px', align: 'right', class: 'muted' }, ...r.columns.map((c, i) => ({ key: 'c' + i, title: c, width: '160px' }))]
})
const resRows = computed(() => {
  const r = result.value
  if (!r || r.type !== 'resultset') return []
  return r.rows.map((row, idx) => {
    const o = { __n: idx + 1 }
    row.forEach((v, i) => { o['c' + i] = v })
    return o
  })
})
function cellText(v) {
  return v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)
}
async function copyAll(kind) {
  const r = result.value
  if (!r || r.type !== 'resultset') return
  let text
  if (kind === 'json') text = JSON.stringify(r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]]))), null, 2)
  else text = [r.columns.join('\t'), ...r.rows.map((row) => row.map((v) => cellText(v).replace(/[\t\n]/g, ' ')).join('\t'))].join('\n')
  if (await copyText(text)) toast.success('已复制 ' + r.rows.length + ' 行（' + (kind === 'json' ? 'JSON' : '制表符分隔') + '）')
}
async function copyCell(row, col) {
  if (col.key === '__n') return
  if (await copyText(cellText(row[col.key]))) toast.success('已复制单元格')
}
function useHistory(h) {
  sql.value = h.sql
  localStorage.setItem(DKEY, h.sql)
  historyOpen.value = false
}
async function clearHistory() {
  if (!(await confirm({ title: '清空历史', message: '清空本机保存的全部 SQL 历史记录？', danger: true, confirmText: '清空' }))) return
  history.value = []
  localStorage.removeItem(HKEY)
}
function insertTable(t) {
  const ed = editor.value?.getEditor()
  if (!ed) return
  ed.trigger('keyboard', 'type', { text: '`' + t + '`' })
  ed.focus()
}
const tableOptions = computed(() => props.tables.map((t) => ({ label: t.name, value: t.name, desc: t.comment })))
</script>

<template>
  <div class="sql-console">
    <div class="sql-console__bar">
      <UiButton type="primary" icon="play" :loading="running" @click="run()">执行</UiButton>
      <span class="muted small"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 执行选中内容或全部（一次一条）</span>
      <span class="right flex gap-8">
        <UiSelect :model-value="null" size="sm" :options="tableOptions" filterable placeholder="插入表名" pop-width="260px" style="width: 130px" @update:model-value="(v) => v && insertTable(v)" />
        <UiSelect v-model="maxRows" size="sm" :options="[100, 500, 1000, 5000, 10000].map((n) => ({ label: '最多 ' + n + ' 行', value: n }))" style="width: 130px" />
        <UiButton size="sm" icon="history" @click="historyOpen = true">历史 {{ history.length ? '(' + history.length + ')' : '' }}</UiButton>
      </span>
    </div>
    <div class="sql-console__editor">
      <MonacoEditor ref="editor" :model-value="sql" language="sql" path="file:///console/query.sql" @update:model-value="onChange" @run="run" />
    </div>
    <div class="sql-console__result">
      <div class="sql-console__status">
        <template v-if="running"><UiIcon name="refresh" spin :size="13" /> 正在执行…</template>
        <template v-else-if="error"><UiTag type="danger" size="sm">错误</UiTag><span class="danger-text sql-console__err">{{ error }}</span></template>
        <template v-else-if="result?.type === 'resultset'">
          <UiTag type="success" size="sm">查询</UiTag>
          <span>{{ fmtNum(result.rows.length) }} 行 · {{ result.columns.length }} 列</span>
          <span v-if="result.truncated" class="warning-text">（已达上限 {{ fmtNum(maxRows) }} 行，结果被截断）</span>
          <span class="muted">耗时 {{ result.elapsedMs }} ms</span>
          <span class="right flex gap-8">
            <span class="muted small">双击单元格复制 · 拖动表头边缘调整列宽</span>
            <UiButton size="sm" icon="copy" @click="copyAll('tsv')">复制为表格</UiButton>
            <UiButton size="sm" icon="copy" @click="copyAll('json')">复制为 JSON</UiButton>
          </span>
        </template>
        <template v-else-if="result?.type === 'update'">
          <UiTag type="primary" size="sm">执行成功</UiTag>
          <span>影响 <b>{{ fmtNum(result.affected) }}</b> 行</span>
          <span class="muted">耗时 {{ result.elapsedMs }} ms</span>
        </template>
        <span v-else class="muted">执行结果将显示在这里</span>
      </div>
      <div class="sql-console__table">
        <UiTable v-if="result?.type === 'resultset'" :columns="resCols" :data="resRows" row-key="__n" resizable bordered striped size="sm" max-height="100%" :render-limit="500"
          empty-text="查询结果为空" @cell-dblclick="copyCell">
          <template #cell="{ value, column }">
            <span v-if="column.key !== '__n' && (value === null || value === undefined)" class="db-null">NULL</span>
            <span v-else :title="String(value).length > 30 ? truncate(String(value), 500) : null">{{ typeof value === 'object' && value !== null ? JSON.stringify(value) : value }}</span>
          </template>
        </UiTable>
        <UiEmpty v-else-if="!result && !error && !running" compact icon="terminal" text="输入 SQL 后按 Ctrl+Enter 执行" />
      </div>
    </div>
  </div>

  <UiDrawer v-model:open="historyOpen" title="SQL 历史（保存在本机浏览器）" width="560px">
    <template #extra><UiButton size="sm" type="danger-text" :disabled="!history.length" @click="clearHistory">清空</UiButton></template>
    <UiInput v-model="historyQ" icon="search" clearable placeholder="搜索历史" class="mb-12" />
    <UiEmpty v-if="!filteredHistory.length" compact text="没有历史记录" />
    <div v-for="(h, i) in filteredHistory" :key="i" class="sql-history" @click="useHistory(h)">
      <div class="sql-history__meta">
        <UiTag :type="h.ok ? 'success' : 'danger'" size="sm">{{ h.ok ? '成功' : '失败' }}</UiTag>
        <span>{{ h.summary }}</span>
        <span class="right muted">{{ fmtTime(h.at) }} · {{ h.ms }} ms</span>
      </div>
      <pre class="sql-history__sql">{{ truncate(h.sql, 600) }}</pre>
    </div>
  </UiDrawer>
</template>
