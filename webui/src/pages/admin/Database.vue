<script setup vapor>
import { ref, computed, onMounted, watch } from 'vue'
import { dbApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { fmtNum, fmtBytes } from '../../utils/format.js'
import UiInput from '../../components/UiInput.vue'
import UiTabs from '../../components/UiTabs.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiButton from '../../components/UiButton.vue'
import TableData from './db/TableData.vue'
import TableStructure from './db/TableStructure.vue'
import SqlConsole from './db/SqlConsole.vue'

const tables = ref([])
const loading = ref(false)
const q = ref('')
const current = ref(router.current.query.table || '')
const tab = ref(router.current.query.tab || (current.value ? 'data' : 'sql'))
const filtered = computed(() => {
  const k = q.value.trim().toLowerCase()
  return k ? tables.value.filter((t) => t.name.toLowerCase().includes(k) || (t.comment || '').toLowerCase().includes(k)) : tables.value
})
const info = computed(() => tables.value.find((t) => t.name === current.value) || null)
const tabs = computed(() => [
  { key: 'data', label: '数据', icon: 'grid', disabled: !current.value },
  { key: 'structure', label: '结构', icon: 'list', disabled: !current.value },
  { key: 'sql', label: 'SQL 控制台', icon: 'terminal' },
])

async function load() {
  loading.value = true
  try {
    tables.value = await dbApi.tables()
  } finally {
    loading.value = false
  }
}
function pick(t) {
  current.value = t.name
  if (tab.value === 'sql') tab.value = 'data'
}
const sqlMounted = ref(tab.value === 'sql')
watch([current, tab], () => {
  if (tab.value === 'sql') sqlMounted.value = true
  router.setQuery({ table: current.value || null, tab: tab.value })
})
onMounted(load)
</script>

<template>
  <div class="split">
    <aside class="split__side db-side">
      <div class="pane-head">
        <span class="pane-head__title"><UiIcon name="database" :size="15" /> 数据表</span>
        <span class="muted small">{{ tables.length }}</span>
        <UiButton class="right" size="sm" type="ghost" square icon="refresh" title="刷新" :loading="loading" @click="load" />
      </div>
      <div style="padding: 8px"><UiInput v-model="q" size="sm" icon="search" clearable placeholder="筛选表名 / 注释" /></div>
      <div class="pane-body db-tables">
        <div v-if="loading && !tables.length" class="center" style="padding: 20px"><UiSpinner /></div>
        <div v-for="t in filtered" :key="t.name" class="db-table" :class="{ 'is-active': t.name === current }" :title="t.comment || t.name" @click="pick(t)">
          <UiIcon name="grid" :size="13" />
          <div class="flex-1 cell-stack">
            <span class="db-table__name">{{ t.name }}</span>
            <span v-if="t.comment" class="db-table__comment ellipsis">{{ t.comment }}</span>
          </div>
          <span class="db-table__rows" :title="'约 ' + fmtNum(t.approxRows) + ' 行（InnoDB 统计估算值，可能与实际不符），' + fmtBytes(t.bytes)">≈{{ fmtNum(t.approxRows) }}</span>
        </div>
        <div v-if="!loading && !filtered.length" class="muted small center" style="padding: 20px">没有匹配的表</div>
      </div>
    </aside>
    <section class="split__main">
      <div class="pane-head db-head">
        <span class="pane-head__title">
          <template v-if="current && tab !== 'sql'"><span class="mono">{{ current }}</span><span v-if="info?.comment" class="muted small ellipsis" :title="info.comment">{{ info.comment }}</span></template>
          <template v-else>SQL 控制台</template>
        </span>
        <span class="db-warn"><UiIcon name="alert" :size="13" /> 在线玩家存档在内存中，直接改库可能被下次保存覆盖，修改在线角色请使用角色管理</span>
      </div>
      <div style="padding: 0 12px; background: var(--bg-elev); border-bottom: 1px solid var(--border)">
        <UiTabs v-model="tab" :tabs="tabs" />
      </div>
      <div class="db-body">
        <TableData v-if="tab === 'data' && current" :key="'d-' + current" :table="current" />
        <TableStructure v-else-if="tab === 'structure' && current" :key="'s-' + current" :table="current" />
        <div v-else-if="tab !== 'sql'" class="center muted" style="padding: 60px">从左侧选择一张表</div>
        <div v-if="sqlMounted" v-show="tab === 'sql'" class="db-sql-wrap"><SqlConsole :tables="tables" /></div>
      </div>
    </section>
  </div>
</template>
