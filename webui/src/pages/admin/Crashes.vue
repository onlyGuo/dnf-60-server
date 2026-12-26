<script setup vapor>
import { ref, computed, onMounted, watch } from 'vue'
import { crashApi } from '../../api/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtTime, fmtNum, truncate, copyText, debounce } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiPagination from '../../components/UiPagination.vue'
import UiTag from '../../components/UiTag.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiTabs from '../../components/UiTabs.vue'

const TRIGGERS = {
  veh: { label: 'VEH 异常捕获', type: 'danger' },
  process_exit: { label: '进程异常退出', type: 'danger' },
  startup_pending: { label: '重启补传', type: 'warning' },
  manual: { label: '手动诊断', type: 'default' },
}

const q = ref('')
const page = ref(1)
const size = ref(50)
const total = ref(0)
const list = ref([])
const loading = ref(false)
const detail = ref(null)
const detailLoading = ref(false)
const tab = ref('overview')

const columns = [
  { key: 'id', title: 'ID', width: '64px' },
  { key: 'created_at', title: '上报时间', width: '160px' },
  { key: 'trigger_type', title: '类型', width: '118px' },
  { key: 'username', title: '账号', width: '110px' },
  { key: 'fault_location', title: '崩溃位置 / 退出码', width: '220px', mono: true },
  { key: 'summary', title: '摘要 / 客户端目录', minWidth: '240px' },
  { key: 'client_ip', title: 'IP', width: '124px', mono: true },
]

const tabs = computed(() => {
  const d = detail.value || {}
  return [
    { key: 'overview', label: '概览与文件校验' },
    { key: 'plugins', label: 'plugins.log', badge: d.plugins_log ? d.plugins_log.split('\n').length : 0 },
    { key: 'trc', label: 'DNF.trc (已解码)', badge: d.dnf_trc ? d.dnf_trc.split('\n').length : 0 },
    { key: 'launcher', label: 'launcher.log', badge: d.launcher_log ? d.launcher_log.split('\n').length : 0 },
    { key: 'extra', label: '补充信息', badge: d.extra_log ? '有' : '' },
  ]
})

const currentLogText = computed(() => {
  const d = detail.value
  if (!d) return ''
  if (tab.value === 'plugins') return d.plugins_log || '（无 plugins/plugins.log，可能未加载 core.dll 或被杀毒软件拦截）'
  if (tab.value === 'trc') return d.dnf_trc || '（无 DNF.trc 内容）'
  if (tab.value === 'launcher') return d.launcher_log || '（无 launcher.log 内容）'
  if (tab.value === 'extra') return d.extra_log || '（无补充信息）'
  return d.files_info || '（无文件校验信息）'
})

function triggerMeta(t) {
  return TRIGGERS[t] || { label: t || 'auto', type: 'warning' }
}

async function load() {
  loading.value = true
  try {
    const r = await crashApi.list({ q: q.value.trim(), page: page.value, size: size.value })
    list.value = r.items || []
    total.value = r.total || 0
  } finally {
    loading.value = false
  }
}

async function openDetail(row) {
  detailLoading.value = true
  tab.value = 'overview'
  detail.value = { ...row }
  try {
    detail.value = await crashApi.get(row.id)
  } finally {
    detailLoading.value = false
  }
}

async function copyCurrent() {
  const d = detail.value
  if (!d) return
  let text = currentLogText.value
  if (tab.value === 'overview') {
    text = [
      `#${d.id}  ${fmtTime(d.created_at)}  [${d.client_version || '—'}]  trigger=${d.trigger_type}`,
      `账号=${d.username || '—'}  IP=${d.client_ip || '—'}  程序=${d.exe_name || '—'}`,
      `退出码=${d.exit_code || '—'}  崩溃位置=${d.fault_location || '—'}`,
      `系统=${d.os_info || '—'}`,
      `目录=${d.game_dir || '—'}`,
      `摘要=${d.summary || '—'}`,
      '',
      '=== 关键文件校验 ===',
      d.files_info || '—',
    ].join('\n')
  }
  if (await copyText(text)) toast.success('已复制当前页内容')
}

async function removeOne(row) {
  if (!(await confirm({ title: '删除崩溃日志', message: `确定删除崩溃日志 #${row.id}？`, danger: true, confirmText: '删除' }))) return
  await crashApi.remove(row.id)
  toast.success('已删除 #' + row.id)
  if (detail.value && detail.value.id === row.id) detail.value = null
  load()
}

async function clearAll() {
  if (!(await confirm({ title: '清空全部崩溃日志', message: '确定清空数据库中保存的全部客户端崩溃与诊断日志？此操作不可恢复。', danger: true, confirmText: '全部清空' }))) return
  const r = await crashApi.clear()
  toast.success(`已清空 ${r.removed || 0} 条日志`)
  detail.value = null
  page.value = 1
  load()
}

const search = debounce(() => { page.value = 1; load() }, 350)
watch(q, () => search())
onMounted(load)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">崩溃日志</div>
      <div class="page-desc">客户端发生崩溃或玩家在登录器「设置 → 上传诊断日志」时自动汇总到这里（含解码后的 DNF.trc、plugins.log 及核心补丁校验），共 {{ fmtNum(total) }} 条。</div>
    </div>
    <div class="page-actions">
      <UiButton v-if="isSuper && total > 0" type="danger-text" icon="trash" @click="clearAll">清空全部</UiButton>
      <UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton>
    </div>
  </div>
  <UiCard flush>
    <div class="filter-bar">
      <UiInput v-model="q" icon="search" clearable placeholder="搜索账号 / IP / 崩溃模块偏移 / 退出码 / 目录" @enter="search.cancel(); page = 1; load()" />
    </div>
    <UiTable :columns="columns" :data="list" :loading="loading" size="sm" clickable empty-text="暂无客户端崩溃或诊断上报记录" @row-click="openDetail">
      <template #cell-created_at="{ row }">{{ fmtTime(row.created_at) }}</template>
      <template #cell-trigger_type="{ row }">
        <UiTag size="sm" :type="triggerMeta(row.trigger_type).type">{{ triggerMeta(row.trigger_type).label }}</UiTag>
      </template>
      <template #cell-username="{ row }">{{ row.username || '—' }}</template>
      <template #cell-fault_location="{ row }">
        <span class="ellipsis mono small" style="display: block" :title="(row.fault_location || '') + ' ' + (row.exit_code || '')">
          {{ row.fault_location || row.exit_code || '—' }}
          <small v-if="row.fault_location && row.exit_code" class="muted">({{ row.exit_code }})</small>
        </span>
      </template>
      <template #cell-summary="{ row }">
        <span class="ellipsis small" style="display: block" :title="(row.summary || '') + (row.game_dir ? '\n' + row.game_dir : '')">
          {{ truncate(row.summary, 120) || '—' }}
          <small v-if="row.game_dir" class="muted mono"> · {{ truncate(row.game_dir, 60) }}</small>
        </span>
      </template>
    </UiTable>
    <div class="card-foot">
      <UiPagination v-model:page="page" v-model:size="size" :total="total" :sizes="[20, 50, 100, 200]" @change="load" />
    </div>
  </UiCard>

  <UiDialog :open="!!detail" :title="detail ? `客户端崩溃/诊断报告 #${detail.id}` : ''" width="880px" mask-closable @close="detail = null">
    <template v-if="detail">
      <UiTabs v-model="tab" :tabs="tabs" style="margin-bottom: 12px">
        <template #extra>
          <div class="flex gap-8">
            <UiButton size="sm" icon="copy" @click="copyCurrent">复制当前页</UiButton>
            <UiButton v-if="isSuper" size="sm" type="danger-text" icon="trash" @click="removeOne(detail)">删除</UiButton>
          </div>
        </template>
      </UiTabs>

      <div v-if="tab === 'overview'">
        <table class="kv-table" style="margin-bottom: 12px">
          <tbody>
            <tr><th>上报时间</th><td>{{ fmtTime(detail.created_at) }} <span class="muted small">（服务端版本 {{ detail.client_version || '—' }}）</span></td></tr>
            <tr><th>触发来源</th><td><UiTag size="sm" :type="triggerMeta(detail.trigger_type).type">{{ triggerMeta(detail.trigger_type).label }}</UiTag></td></tr>
            <tr><th>账号 / IP</th><td><b>{{ detail.username || '（未记录）' }}</b> <span class="mono muted">· {{ detail.client_ip || '—' }}</span></td></tr>
            <tr><th>主程序</th><td class="mono">{{ detail.exe_name || '—' }}</td></tr>
            <tr><th>崩溃位置 / 退出码</th><td class="mono">{{ detail.fault_location || '—' }} <span v-if="detail.exit_code" class="muted">({{ detail.exit_code }})</span></td></tr>
            <tr><th>客户端系统</th><td>{{ detail.os_info || '—' }}</td></tr>
            <tr><th>游戏目录</th><td class="mono">{{ detail.game_dir || '—' }}</td></tr>
            <tr><th>摘要</th><td>{{ detail.summary || '—' }}</td></tr>
          </tbody>
        </table>
        <div class="small muted" style="margin-bottom: 6px">关键补丁 / DLL 完整性快照：</div>
        <pre class="code-block" style="max-height: 34vh">{{ detailLoading && !detail.files_info ? '加载中…' : (detail.files_info || '—') }}</pre>
      </div>

      <pre v-else class="code-block" style="max-height: 60vh">{{ detailLoading ? '加载中…' : currentLogText }}</pre>
    </template>
  </UiDialog>
</template>
