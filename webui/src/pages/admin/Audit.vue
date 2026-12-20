<script setup vapor>
import { ref, onMounted, watch } from 'vue'
import { adminApi } from '../../api/index.js'
import { fmtTime, fmtNum, truncate, debounce } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiPagination from '../../components/UiPagination.vue'
import UiTag from '../../components/UiTag.vue'
import UiDialog from '../../components/UiDialog.vue'

const q = ref('')
const page = ref(1)
const size = ref(50)
const total = ref(0)
const list = ref([])
const loading = ref(false)
const detail = ref(null)
const columns = [
  { key: 'id', title: 'ID', width: '64px' },
  { key: 'created_at', title: '时间', width: '160px' },
  { key: 'operator', title: '操作者', width: '110px' },
  { key: 'action', title: '操作', width: '130px' },
  { key: 'target', title: '对象', width: '170px' },
  { key: 'detail', title: '详情', minWidth: '260px' },
  { key: 'ip', title: 'IP', width: '124px', mono: true },
]
const DANGER = /删除|封禁|执行 SQL|数据库|重置|恢复内置|踢/
async function load() {
  loading.value = true
  try {
    const r = await adminApi.audit({ q: q.value.trim(), page: page.value, size: size.value })
    list.value = r.items || []
    total.value = r.total || 0
  } finally {
    loading.value = false
  }
}
const search = debounce(() => { page.value = 1; load() }, 350)
watch(q, () => search())
onMounted(load)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">审计日志</div>
      <div class="page-desc">控制台与接口的全部写操作记录，共 {{ fmtNum(total) }} 条。</div>
    </div>
    <div class="page-actions"><UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton></div>
  </div>
  <UiCard flush>
    <div class="filter-bar"><UiInput v-model="q" icon="search" clearable placeholder="搜索操作者 / 操作 / 对象" @enter="search.cancel(); page = 1; load()" /></div>
    <UiTable :columns="columns" :data="list" :loading="loading" size="sm" clickable empty-text="没有审计记录" @row-click="(r) => (detail = r)">
      <template #cell-created_at="{ row }">{{ fmtTime(row.created_at) }}</template>
      <template #cell-action="{ row }"><UiTag size="sm" :type="DANGER.test(row.action) ? 'danger' : 'default'">{{ row.action }}</UiTag></template>
      <template #cell-target="{ row }"><span class="ellipsis mono small" style="display: block" :title="row.target">{{ row.target || '—' }}</span></template>
      <template #cell-detail="{ row }"><span class="ellipsis small muted" style="display: block" :title="truncate(row.detail, 600)">{{ truncate(String(row.detail || '').replace(/\s+/g, ' '), 200) || '—' }}</span></template>
    </UiTable>
    <div class="card-foot"><UiPagination v-model:page="page" v-model:size="size" :total="total" :sizes="[20, 50, 100, 200]" @change="load" /></div>
  </UiCard>
  <UiDialog :open="!!detail" :title="detail ? '审计记录 #' + detail.id : ''" width="640px" mask-closable @close="detail = null">
    <table v-if="detail" class="kv-table">
      <tbody>
        <tr><th>时间</th><td>{{ fmtTime(detail.created_at) }}</td></tr>
        <tr><th>操作者</th><td>{{ detail.operator }}</td></tr>
        <tr><th>操作</th><td>{{ detail.action }}</td></tr>
        <tr><th>对象</th><td class="mono">{{ detail.target || '—' }}</td></tr>
        <tr><th>IP</th><td class="mono">{{ detail.ip || '—' }}</td></tr>
        <tr><th>详情</th><td><pre class="code-block" style="max-height: 50vh">{{ detail.detail || '—' }}</pre></td></tr>
      </tbody>
    </table>
  </UiDialog>
</template>
