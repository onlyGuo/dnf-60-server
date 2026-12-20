<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { adminApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { auth } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtAgo, fmtNum, fmtTime, fmtDuration } from '../../utils/format.js'
import { jobName, JOB_COLORS, JOB_SHORT, SCRIPT_SCOPES } from '../../utils/constants.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiTag from '../../components/UiTag.vue'
import UiSwitch from '../../components/UiSwitch.vue'

const list = ref([])
const loading = ref(false)
const q = ref('')
const scope = ref(null)
const onlyPlaying = ref(false)
const auto = ref(true)
const now = ref(Date.now())
let timer = 0

const columns = [
  { key: 'id', title: '会话', width: '80px' },
  { key: 'scope', title: '来源', width: '110px' },
  { key: 'username', title: '账号', width: '140px' },
  { key: 'characterName', title: '角色', minWidth: '180px' },
  { key: 'remoteIp', title: 'IP', width: '140px', mono: true },
  { key: 'traffic', title: '收 / 发包', width: '120px', align: 'right' },
  { key: 'lane', title: '线程', width: '64px', align: 'center' },
  { key: 'connectedAt', title: '连接时长', width: '110px' },
  { key: 'lastActiveAt', title: '最后活跃', width: '100px' },
  { key: 'actions', title: '操作', width: '230px' },
]
const scopeOptions = [{ label: '频道', value: 'CHANNEL' }, { label: '网关', value: 'BRIDGE' }]
const filtered = computed(() => {
  const k = q.value.trim().toLowerCase()
  return list.value.filter((s) => {
    if (scope.value && s.scope !== scope.value) return false
    if (onlyPlaying.value && !s.characterId) return false
    if (!k) return true
    return [s.id, s.username, s.characterName, s.remoteIp, s.characterId, s.accountId].some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(k))
  })
})
const stats = computed(() => ({
  total: list.value.length,
  playing: list.value.filter((s) => s.characterId).length,
  channel: list.value.filter((s) => s.scope === 'CHANNEL').length,
}))

async function load() {
  loading.value = true
  try {
    list.value = await adminApi.sessions({ silent: list.value.length > 0 })
    now.value = Date.now()
  } catch {
    // 已提示
  } finally {
    loading.value = false
  }
}
function schedule() {
  clearInterval(timer)
  if (auto.value) timer = setInterval(() => { if (!document.hidden) load() }, 5000)
}
async function kick(s) {
  const who = s.characterName ? `角色「${s.characterName}」` : s.username ? `账号「${s.username}」` : `会话 #${s.id}`
  if (!(await confirm({ title: '踢下线', message: `确定将${who}踢下线？存档会在断线时自动保存。`, danger: true, confirmText: '踢下线' }))) return
  await adminApi.kickSession(s.id)
  toast.success('已断开会话 #' + s.id)
  setTimeout(load, 500)
}
function runJs(s) {
  router.push({ path: '/admin/scripts', query: { tab: 'console', session: s.id } })
}
onMounted(() => { load(); schedule() })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">在线会话</div>
      <div class="page-desc">共 {{ stats.total }} 个连接，{{ stats.playing }} 名玩家已进入角色，频道连接 {{ stats.channel }} 个</div>
    </div>
    <div class="page-actions">
      <UiSwitch v-model="auto" size="sm" label="自动刷新" @change="schedule" />
      <UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton>
    </div>
  </div>
  <UiCard flush>
    <div class="filter-bar">
      <UiInput v-model="q" icon="search" clearable placeholder="账号 / 角色 / IP / 会话号" />
      <UiSelect v-model="scope" :options="scopeOptions" placeholder="全部来源" clearable />
      <UiSwitch v-model="onlyPlaying" size="sm" label="只看已选角色" />
    </div>
    <UiTable :columns="columns" :data="filtered" :loading="loading && !list.length" empty-text="当前没有在线会话">
      <template #cell-id="{ row }"><span class="mono">#{{ row.id }}</span></template>
      <template #cell-scope="{ row }">
        <UiTag :type="row.scope === 'CHANNEL' ? 'primary' : 'default'" size="sm">{{ SCRIPT_SCOPES[row.scope] || row.scope }}</UiTag>
        <span class="muted small mono"> {{ row.channelId ? 'ch' + row.channelId : ':' + row.port }}</span>
      </template>
      <template #cell-username="{ row }">
        <span v-if="row.username" class="cell-stack"><span>{{ row.username }}</span><span class="cell-sub">ID {{ row.accountId }}</span></span>
        <span v-else class="muted">未登录</span>
      </template>
      <template #cell-characterName="{ row }">
        <span v-if="row.characterId" class="cell-main">
          <span class="job-badge" :style="{ background: JOB_COLORS[row.job] || '#888' }">{{ JOB_SHORT[row.job] || '?' }}</span>
          <span class="cell-stack">
            <a href="#" @click.prevent="router.push('/admin/characters/' + row.characterId)">{{ row.characterName }}</a>
            <span class="cell-sub">Lv.{{ row.level }} {{ jobName(row.job) }} · ID {{ row.characterId }}</span>
          </span>
        </span>
        <span v-else class="muted">—</span>
      </template>
      <template #cell-traffic="{ row }"><span class="num">{{ fmtNum(row.rx) }} / {{ fmtNum(row.tx) }}</span></template>
      <template #cell-connectedAt="{ row }"><span :title="fmtTime(row.connectedAt)">{{ fmtDuration(now - row.connectedAt) }}</span></template>
      <template #cell-lastActiveAt="{ row }"><span :title="fmtTime(row.lastActiveAt)">{{ fmtAgo(row.lastActiveAt) }}</span></template>
      <template #cell-actions="{ row }">
        <span class="row-actions">
          <UiButton v-if="row.characterId" size="sm" type="text" @click="router.push('/admin/characters/' + row.characterId)">角色详情</UiButton>
          <UiButton v-if="auth.role >= 2" size="sm" type="text" icon="terminal" @click="runJs(row)">执行 JS</UiButton>
          <UiButton size="sm" type="danger-text" @click="kick(row)">踢下线</UiButton>
        </span>
      </template>
    </UiTable>
  </UiCard>
</template>
