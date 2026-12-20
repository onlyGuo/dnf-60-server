<script setup vapor>
import { ref, reactive, onMounted, watch } from 'vue'
import { characterApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { JOBS, JOB_COLORS, JOB_SHORT, fullJobName, jobName, villageName } from '../../utils/constants.js'
import { fmtTime, fmtAgo, fmtNum, fmtGold, fmtSeconds, debounce } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiTag from '../../components/UiTag.vue'
import UiPagination from '../../components/UiPagination.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiTabs from '../../components/UiTabs.vue'

const qy = router.current.query
const f = reactive({ q: qy.q || '', job: null, online: qy.online === '1', deleted: qy.deleted === '1' })
const page = ref(1)
const size = ref(20)
const total = ref(0)
const list = ref([])
const loading = ref(false)

const columns = [
  { key: 'id', title: 'ID', width: '80px' },
  { key: 'name', title: '角色', minWidth: '200px' },
  { key: 'username', title: '账号', width: '130px' },
  { key: 'level', title: '等级', width: '80px', align: 'right' },
  { key: 'gold', title: '金币', width: '110px', align: 'right' },
  { key: 'fatigue', title: '疲劳', width: '100px', align: 'right' },
  { key: 'village', title: '位置', width: '110px' },
  { key: 'play_seconds', title: '游戏时长', width: '110px' },
  { key: 'last_login_at', title: '最近登录', width: '110px' },
  { key: 'actions', title: '操作', width: '150px' },
]
const jobOptions = JOBS.map((n, i) => ({ label: n, value: i }))
const tab = ref(f.deleted ? 'deleted' : 'normal')

async function load() {
  loading.value = true
  try {
    const r = await characterApi.list({ q: f.q.trim(), job: f.job, online: f.online || undefined, deleted: f.deleted || undefined, page: page.value, size: size.value })
    list.value = r.items || []
    total.value = r.total || 0
  } catch {
    // 已提示
  } finally {
    loading.value = false
  }
}
const search = debounce(() => { page.value = 1; load() }, 350)
watch(() => f.q, () => search())
watch(() => [f.job, f.online], () => { page.value = 1; load() })
watch(tab, (t) => { f.deleted = t === 'deleted'; page.value = 1; router.setQuery({ deleted: f.deleted ? '1' : null }); load() })

async function restore(c) {
  if (!(await confirm({ title: '恢复角色', message: `恢复角色「${c.name}」？若原名已被占用将保留当前名称。` }))) return
  const r = await characterApi.restore(c.id)
  toast.success('已恢复为「' + r.name + '」')
  load()
}
async function kick(c) {
  if (!(await confirm({ title: '踢下线', message: `将角色「${c.name}」踢下线？`, danger: true, confirmText: '踢下线' }))) return
  await characterApi.kick(c.id)
  toast.success('已踢下线')
  setTimeout(load, 500)
}
function open(c) {
  router.push('/admin/characters/' + c.id)
}
onMounted(load)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">角色管理</div>
      <div class="page-desc">在线角色的修改会在其会话线程中执行并即时推送到客户端。</div>
    </div>
    <div class="page-actions"><UiButton icon="refresh" @click="load">刷新</UiButton></div>
  </div>
  <UiCard flush>
    <div style="padding: 0 16px">
      <UiTabs v-model="tab" :tabs="[{ key: 'normal', label: '正常角色' }, { key: 'deleted', label: '已删除' }]" />
    </div>
    <div class="filter-bar">
      <UiInput v-model="f.q" icon="search" clearable placeholder="角色名 / 角色 ID / 账号名" @enter="search.cancel(); page = 1; load()" />
      <UiSelect v-model="f.job" :options="jobOptions" placeholder="全部职业" clearable />
      <UiSwitch v-model="f.online" size="sm" label="仅在线" />
      <span class="right muted small">共 {{ fmtNum(total) }} 个角色</span>
    </div>
    <UiTable :columns="columns" :data="list" :loading="loading" clickable :row-class="(r) => (r.online ? 'is-online' : '')" @row-click="open">
      <template #cell-name="{ row }">
        <span class="cell-main">
          <span class="job-badge" :style="{ background: JOB_COLORS[row.job] || '#888' }">{{ JOB_SHORT[row.job] || '?' }}</span>
          <span class="cell-stack">
            <span><b>{{ row.name }}</b> <UiTag v-if="row.online" type="success" size="sm" dot>在线</UiTag></span>
            <span class="cell-sub">{{ fullJobName(row.job, row.grow_type) }}<template v-if="row.grow_type"> · {{ jobName(row.job) }}</template></span>
          </span>
        </span>
      </template>
      <template #cell-username="{ row }"><span class="cell-stack"><span>{{ row.username }}</span><span class="cell-sub">账号 {{ row.account_id }}</span></span></template>
      <template #cell-level="{ row }"><span class="num strong">Lv.{{ row.level }}</span></template>
      <template #cell-gold="{ row }"><span class="num" :title="fmtNum(row.gold)">{{ fmtGold(row.gold) }}</span></template>
      <template #cell-fatigue="{ row }"><span class="num">{{ Math.max(0, (row.fatigue_max || 0) - (row.fatigue_used || 0)) }}</span><span class="muted small"> / {{ row.fatigue_max }}</span></template>
      <template #cell-village="{ row }">{{ villageName(row.village) }}<span class="muted small"> · 区域 {{ row.area }}</span></template>
      <template #cell-play_seconds="{ row }">{{ fmtSeconds(row.play_seconds) }}</template>
      <template #cell-last_login_at="{ row }"><span :title="fmtTime(row.last_login_at)">{{ row.last_login_at ? fmtAgo(row.last_login_at) : '—' }}</span></template>
      <template #cell-actions="{ row }">
        <span class="row-actions" @click.stop>
          <UiButton size="sm" type="text" @click="open(row)">详情</UiButton>
          <UiButton v-if="row.online" size="sm" type="danger-text" @click="kick(row)">踢下线</UiButton>
          <UiButton v-if="f.deleted && isSuper" size="sm" type="text" icon="undo" @click="restore(row)">恢复</UiButton>
        </span>
      </template>
    </UiTable>
    <div class="card-foot"><UiPagination v-model:page="page" v-model:size="size" :total="total" @change="load" /></div>
  </UiCard>
</template>
