<script setup vapor>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { characterApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { itemInfo, prefetchItems, nameMap, skillMap, catalogState } from '../../stores/catalog.js'
import { JOBS, JOB_COLORS, JOB_SHORT, fullJobName, jobName, roleName, spaceName, gradeName, QUEST_STATES, DIFFICULTIES, GROW_TYPES, villageName } from '../../utils/constants.js'
import { fmtTime, fmtAgo, fmtNum, fmtGold, fmtSeconds, truncate } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiTextarea from '../../components/UiTextarea.vue'
import UiTag from '../../components/UiTag.vue'
import UiTabs from '../../components/UiTabs.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiProgress from '../../components/UiProgress.vue'
import UiDialog from '../../components/UiDialog.vue'
import ItemIcon from '../../components/ItemIcon.vue'
import GiveItemDialog from './character/GiveItemDialog.vue'
import MailDialog from './character/MailDialog.vue'

const id = Number(router.current.params.id)
const data = ref(null)
const loading = ref(true)
const error = ref('')
const tab = ref(router.current.query.tab || 'basic')
watch(tab, (t) => router.setQuery({ tab: t === 'basic' ? null : t }))

const ch = computed(() => data.value?.character || {})
const online = computed(() => !!data.value?.online)

async function load(silent = false) {
  if (!silent) loading.value = true
  try {
    data.value = await characterApi.get(id)
    error.value = ''
    resetForm()
    prefetchItems((data.value.items || []).map((i) => i.itemId))
    document.title = (data.value.character?.name || '角色') + ' · 角色详情'
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}

// ---------------- 基础属性表单 ----------------
const FIELDS = [
  { group: '基本信息', items: [
    { key: 'name', label: '角色名', type: 'text', max: 12 },
    { key: 'job', label: '职业', type: 'select', options: JOBS.map((n, i) => ({ label: n, value: i })) },
    { key: 'growType', label: '转职', type: 'grow' },
    { key: 'awakening', label: '觉醒', type: 'number', min: 0 },
    { key: 'level', label: '等级', type: 'number', min: 1, max: 70 },
    { key: 'exp', label: '经验值', type: 'number', min: 0 },
    { key: 'gold', label: '金币', type: 'number', min: 0 },
    { key: 'sp', label: 'SP', type: 'number', min: 0 },
    { key: 'tp', label: 'TP', type: 'number', min: 0 },
    { key: 'skillTree', label: '技能树', type: 'number', min: 0 },
  ] },
  { group: '位置', items: [
    { key: 'village', label: '城镇', type: 'number', min: 0 },
    { key: 'area', label: '区域', type: 'number', min: 0 },
    { key: 'posX', label: 'X 坐标', type: 'number' },
    { key: 'posY', label: 'Y 坐标', type: 'number' },
  ] },
  { group: '疲劳与健康', items: [
    { key: 'fatigueUsed', label: '已用疲劳', type: 'number', min: 0 },
    { key: 'fatigueMax', label: '疲劳上限', type: 'number', min: 0 },
    { key: 'fatigueBuff', label: '额外疲劳', type: 'number', min: 0 },
    { key: 'stamina', label: '健康度', type: 'number', min: 0, max: 100 },
  ] },
  { group: '决斗场', items: [
    { key: 'winPoint', label: '胜点', type: 'number', min: 0 },
    { key: 'pvpGrade', label: '段位', type: 'number', min: 0 },
    { key: 'pvpPoint', label: '决斗点数', type: 'number', min: 0 },
  ] },
  { group: '属性加成', items: [
    { key: 'bonusStr', label: '力量', type: 'number' },
    { key: 'bonusVit', label: '体力', type: 'number' },
    { key: 'bonusInt', label: '智力', type: 'number' },
    { key: 'bonusSpr', label: '精神', type: 'number' },
  ] },
  { group: '其他', items: [
    { key: 'tutorialDone', label: '新手引导完成', type: 'number', min: 0 },
    { key: 'expertJob', label: '副职业', type: 'number', min: 0 },
    { key: 'expertLevel', label: '副职业等级', type: 'number', min: 0 },
    { key: 'expertExp', label: '副职业经验', type: 'number', min: 0 },
    { key: 'displayOrder', label: '显示顺序', type: 'number' },
    { key: 'slot', label: '角色栏位', type: 'number', min: 0 },
  ] },
]
const form = reactive({})
const formErr = reactive({})
const saving = ref(false)
function resetForm() {
  for (const g of FIELDS) for (const f of g.items) { form[f.key] = ch.value[f.key] ?? null; formErr[f.key] = '' }
}
const changed = computed(() => {
  const out = {}
  for (const g of FIELDS) for (const f of g.items) {
    const a = form[f.key], b = ch.value[f.key]
    if (a !== b && !(a === null && b === undefined) && String(a ?? '') !== String(b ?? '')) out[f.key] = a
  }
  return out
})
const growOptions = computed(() => [{ label: '未转职', value: 0 }, ...(GROW_TYPES[form.job] || []).map((n, i) => ({ label: n, value: i + 1 }))])
async function saveForm() {
  const body = { ...changed.value }
  if (!Object.keys(body).length) return toast.info('没有修改')
  let bad = false
  for (const g of FIELDS) for (const f of g.items) {
    if (!(f.key in body)) continue
    const v = body[f.key]
    let err = ''
    if (f.type === 'text') { if (!String(v || '').trim()) err = '不能为空'; else if (String(v).trim().length > (f.max || 32)) err = '最多 ' + f.max + ' 个字符' }
    else if (v === null || v === '' || !Number.isInteger(Number(v))) err = '请输入整数'
    else if (f.min !== undefined && v < f.min) err = '最小 ' + f.min
    else if (f.max !== undefined && v > f.max) err = '最大 ' + f.max
    formErr[f.key] = err
    if (err) bad = true
  }
  if (bad) return toast.warning('请修正表单中的错误')
  if (body.name) body.name = String(body.name).trim()
  saving.value = true
  try {
    const r = await characterApi.update(id, body)
    toast.success(r?.online ? '已保存并即时同步到在线角色' : '已保存到数据库')
    await load(true)
  } finally {
    saving.value = false
  }
}

// ---------------- 物品 ----------------
const itemFilter = ref('')
const spaces = computed(() => {
  const map = new Map()
  const k = itemFilter.value.trim().toLowerCase()
  for (const it of data.value?.items || []) {
    if (k) {
      const info = itemInfo(it.itemId)
      const name = info.data?.name || ''
      if (!String(it.itemId).includes(k) && !name.toLowerCase().includes(k)) continue
    }
    if (!map.has(it.space)) map.set(it.space, [])
    map.get(it.space).push(it)
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([space, items]) => ({ space, items: items.sort((a, b) => a.slot - b.slot) }))
})
async function removeItem(it) {
  const name = itemInfo(it.itemId).data?.name || '物品 #' + it.itemId
  if (!(await confirm({ title: '删除物品', message: `删除 ${spaceName(it.space)} 第 ${it.slot} 格的「${name}」${it.count > 1 ? ' ×' + it.count : ''}？`, danger: true }))) return
  const r = await characterApi.removeItem(id, it.space, it.slot)
  toast.success('已删除' + (r?.result ? '：' + r.result : ''))
  load(true)
}

// ---------------- 任务 / 副本名称 ----------------
const questNames = ref(new Map())
const dungeonNames = ref(new Map())
const skillNames = ref(new Map())
let skillJob = null
watch([tab, () => data.value?.character?.job], async ([t, job]) => {
  if (t === 'skills' && job !== undefined && job !== skillJob) { skillJob = job; skillNames.value = await skillMap(job) }
  if (t === 'quests' && !questNames.value.size) questNames.value = await nameMap('quests')
  if (t === 'dungeons' && !dungeonNames.value.size) dungeonNames.value = await nameMap('dungeons')
}, { immediate: true })
const questCols = [
  { key: 'questId', title: '任务 ID', width: '100px' },
  { key: 'name', title: '名称', minWidth: '200px' },
  { key: 'state', title: '状态', width: '90px' },
  { key: 'progress', title: '进度', width: '100px', align: 'right' },
  { key: 'slot', title: '栏位', width: '70px', align: 'center', format: (v) => (v === null || v === undefined || v < 0 ? '—' : v) },
  { key: 'acceptedAt', title: '接受时间', width: '160px', format: (v) => fmtTime(v) },
  { key: 'completedAt', title: '完成时间', width: '160px', format: (v) => fmtTime(v) },
  { key: 'actions', title: '操作', width: '90px' },
]
const quests = computed(() => [...(data.value?.quests || [])].sort((a, b) => a.state - b.state || a.questId - b.questId))
const activeQuests = computed(() => quests.value.filter((q) => q.state === 1).length)
const questBusy = ref(null)
async function completeQuest(q) {
  const all = q === null
  if (!(await confirm({ title: all ? '完成全部任务' : '完成任务', message: all ? `将 ${activeQuests.value} 个进行中的任务全部设为完成？` : `将任务 #${q.questId} 设为完成？` }))) return
  questBusy.value = all ? 'all' : q.questId
  try {
    const r = await characterApi.completeQuest(id, all ? null : q.questId)
    toast.success('已完成' + (r?.result ? '：' + r.result : ''))
    load(true)
  } finally {
    questBusy.value = null
  }
}
const skillCols = [
  { key: 'skillId', title: '技能 ID', width: '90px' },
  { key: 'name', title: '名称', minWidth: '200px' },
  { key: 'tree', title: '技能树', width: '90px' },
  { key: 'level', title: '等级', width: '110px', align: 'right' },
  { key: 'slot', title: '快捷栏位置', width: '120px', align: 'right', format: (v) => (v < 0 ? '未放置' : v) },
]
const dungeonCols = [
  { key: 'dungeonId', title: '副本 ID', width: '100px' },
  { key: 'name', title: '名称', minWidth: '180px' },
  { key: 'maxDifficulty', title: '最高难度', width: '110px', format: (v) => DIFFICULTIES[v] ?? v },
  { key: 'clearCount', title: '通关次数', width: '100px', align: 'right' },
  { key: 'bestRank', title: '最佳评价', width: '100px', align: 'right' },
  { key: 'bestTimeMs', title: '最快用时', width: '110px', align: 'right', format: (v) => (v ? (v / 1000).toFixed(1) + ' 秒' : '—') },
  { key: 'updatedAt', title: '更新时间', width: '160px', format: (v) => fmtTime(v) },
]
const flags = computed(() => Object.entries(data.value?.flags || {}).map(([kind, ids]) => ({ kind, ids: [...ids].sort((a, b) => a - b) })))
const kv = computed(() => Object.entries(data.value?.kv || {}).map(([k, v]) => ({ k, v })))
const kvView = ref(null)
function prettyJson(v) {
  try { return JSON.stringify(JSON.parse(v), null, 2) } catch { return v }
}
const mailCols = [
  { key: 'id', title: 'ID', width: '70px' },
  { key: 'sender_name', title: '发件人', width: '90px' },
  { key: 'title', title: '标题', minWidth: '160px' },
  { key: 'gold', title: '金币', width: '100px', align: 'right', format: (v) => fmtNum(v) },
  { key: 'item', title: '物品', width: '200px' },
  { key: 'state', title: '状态', width: '120px' },
  { key: 'created_at', title: '时间', width: '160px', format: (v) => fmtTime(v) },
]

// ---------------- GM 操作 ----------------
const giveOpen = ref(false)
const mailOpen = ref(false)
const gm = reactive({ open: false, action: '', body: '{}', error: '', running: false, result: null })
async function runAction() {
  gm.error = ''
  if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(gm.action)) { gm.error = '动作名只能包含字母、数字、下划线，且以字母开头'; return }
  let body
  try { body = gm.body.trim() ? JSON.parse(gm.body) : {} } catch (e) { gm.error = '参数不是合法 JSON：' + e.message; return }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) { gm.error = '参数必须是 JSON 对象'; return }
  gm.running = true
  try {
    const r = await characterApi.action(id, gm.action, body)
    gm.result = r?.result ?? ''
    toast.success('已执行 gm.' + gm.action)
    load(true)
  } finally {
    gm.running = false
  }
}
async function kick() {
  if (!(await confirm({ title: '踢下线', message: `将「${ch.value.name}」踢下线？`, danger: true, confirmText: '踢下线' }))) return
  await characterApi.kick(id)
  toast.success('已踢下线')
  setTimeout(() => load(true), 600)
}
async function remove() {
  if (!(await confirm({ title: '删除角色', danger: true, message: `删除角色「${ch.value.name}」？角色会被标记为已删除，可在「已删除」列表中恢复。`, typeToConfirm: ch.value.name }))) return
  await characterApi.remove(id)
  toast.success('角色已删除')
  load(true)
}
async function restore() {
  if (!(await confirm({ title: '恢复角色', message: `恢复角色「${ch.value.name}」？` }))) return
  const r = await characterApi.restore(id)
  toast.success('已恢复为「' + r.name + '」')
  load(true)
}

const tabs = computed(() => [
  { key: 'basic', label: '基础属性', icon: 'sliders' },
  { key: 'items', label: '物品', icon: 'package', badge: data.value?.items?.length ?? '' },
  { key: 'skills', label: '技能', icon: 'zap', badge: data.value?.skills?.length ?? '' },
  { key: 'quests', label: '任务', icon: 'scroll', badge: data.value?.quests?.length ?? '' },
  { key: 'dungeons', label: '副本进度', icon: 'map', badge: data.value?.dungeons?.length ?? '' },
  { key: 'flags', label: '标志位', icon: 'flag', badge: flags.value.length || '' },
  { key: 'kv', label: '扩展数据', icon: 'database', badge: kv.value.length || '' },
  { key: 'mails', label: '邮件', icon: 'mail', badge: data.value?.mails?.length ?? '' },
])
const fatigueLeft = computed(() => Math.max(0, (ch.value.fatigueMax || 0) + (ch.value.fatigueBuff || 0) - (ch.value.fatigueUsed || 0)))
onMounted(() => load())
</script>

<template>
  <div v-if="loading && !data" class="ui-card" style="padding: 80px; text-align: center"><UiSpinner text="正在读取角色存档…" /></div>
  <div v-else-if="error && !data" class="ui-card" style="padding: 40px">
    <UiEmpty icon="alert" :text="error">
      <UiButton @click="router.push('/admin/characters')">返回角色列表</UiButton>
      <UiButton type="primary" @click="load()">重试</UiButton>
    </UiEmpty>
  </div>
  <template v-else-if="data">
    <!-- 角色卡片 -->
    <div class="char-hero" :style="{ '--job-color': JOB_COLORS[ch.job] || '#888' }">
      <div class="char-hero__avatar">
        <span class="char-hero__emblem">{{ JOB_SHORT[ch.job] || '?' }}</span>
        <span class="char-hero__lv">Lv.{{ ch.level }}</span>
      </div>
      <div class="char-hero__main">
        <div class="char-hero__name">
          {{ ch.name }}
          <UiTag v-if="online" type="success" dot>在线 · 会话 #{{ data.sessionId }}</UiTag>
          <UiTag v-else>离线</UiTag>
          <UiTag v-if="ch.deleted" type="danger">已删除</UiTag>
        </div>
        <div class="char-hero__job">{{ fullJobName(ch.job, ch.growType) }}<template v-if="ch.growType"> · {{ jobName(ch.job) }}</template><template v-if="ch.awakening"> · 觉醒 {{ ch.awakening }}</template></div>
        <div class="char-hero__stats">
          <div><span>金币</span><b :title="fmtNum(ch.gold)">{{ fmtGold(ch.gold) }}</b></div>
          <div><span>经验</span><b>{{ fmtNum(ch.exp) }}</b></div>
          <div class="char-hero__fatigue"><span>疲劳 {{ fatigueLeft }} / {{ (ch.fatigueMax || 0) + (ch.fatigueBuff || 0) }}</span><UiProgress :value="fatigueLeft" :max="(ch.fatigueMax || 0) + (ch.fatigueBuff || 0) || 1" :height="5" color="var(--warning)" /></div>
          <div><span>位置</span><b>{{ villageName(ch.village) }} · {{ ch.area }}</b></div>
          <div><span>SP / TP</span><b>{{ ch.sp }} / {{ ch.tp }}</b></div>
          <div><span>决斗胜点</span><b>{{ fmtNum(ch.winPoint) }}</b></div>
        </div>
        <div class="char-hero__meta">
          <span>角色 ID <b class="mono">{{ ch.id }}</b></span>
          <span>账号 <a href="#" @click.prevent="router.push({ path: '/admin/accounts', query: { q: data.account?.username } })">{{ data.account?.username }}</a>（{{ roleName(data.account?.role) }}）</span>
          <span>点券 {{ fmtNum(data.account?.cera) }}</span>
          <span>游戏时长 {{ fmtSeconds(ch.playSeconds) }}</span>
          <span>创建于 {{ fmtTime(ch.createdAt, false) }}</span>
          <span>最近登录 {{ ch.lastLoginAt ? fmtAgo(ch.lastLoginAt) : '—' }}</span>
        </div>
      </div>
      <div class="char-hero__actions">
        <UiButton type="primary" icon="gift" @click="giveOpen = true">发放物品</UiButton>
        <UiButton icon="mail" @click="mailOpen = true">发送邮件</UiButton>
        <UiButton icon="zap" @click="gm.open = true">GM 动作</UiButton>
        <UiButton v-if="online" type="warning" icon="logout" @click="kick">踢下线</UiButton>
        <UiButton v-if="isSuper && !ch.deleted" type="danger-text" icon="trash" @click="remove">删除</UiButton>
        <UiButton v-if="isSuper && ch.deleted" icon="undo" @click="restore">恢复</UiButton>
        <UiButton type="ghost" icon="refresh" :loading="loading" title="重新读取" @click="load(true)" />
      </div>
    </div>

    <div class="notice mb-12" :class="online ? 'notice--success' : 'notice--info'">
      <UiIcon :name="online ? 'zap' : 'database'" :size="15" />
      <span v-if="online">角色在线：显示的是内存中的实时存档，修改会在该玩家的会话线程中执行并即时推送到客户端（需要 gm 公共库支持，否则重新登录后生效）。</span>
      <span v-else>角色离线：修改直接写入数据库，下次登录生效。</span>
    </div>

    <UiCard flush>
      <div style="padding: 0 12px"><UiTabs v-model="tab" :tabs="tabs" /></div>

      <!-- 基础属性 -->
      <div v-if="tab === 'basic'" class="char-tab">
        <div v-for="g in FIELDS" :key="g.group">
          <div class="form-section">{{ g.group }}</div>
          <div class="form-grid">
            <UiFormItem v-for="f in g.items" :key="f.key" :label="f.label" :error="formErr[f.key]">
              <UiSelect v-if="f.type === 'select'" v-model="form[f.key]" :options="f.options" />
              <UiSelect v-else-if="f.type === 'grow'" v-model="form[f.key]" :options="growOptions" />
              <UiInput v-else-if="f.type === 'text'" v-model="form[f.key]" :maxlength="f.max" :invalid="!!formErr[f.key]" />
              <UiInput v-else v-model="form[f.key]" number type="number" :min="f.min" :max="f.max" :invalid="!!formErr[f.key]" />
            </UiFormItem>
          </div>
        </div>
        <div class="char-tab__foot">
          <span class="muted small">{{ Object.keys(changed).length ? '已修改 ' + Object.keys(changed).length + ' 项：' + Object.keys(changed).join(', ') : '未修改' }}</span>
          <UiButton :disabled="!Object.keys(changed).length" @click="resetForm">撤销修改</UiButton>
          <UiButton type="primary" icon="save" :loading="saving" :disabled="!Object.keys(changed).length" @click="saveForm">保存</UiButton>
        </div>
      </div>

      <!-- 物品 -->
      <div v-else-if="tab === 'items'" class="char-tab">
        <div class="toolbar mb-12">
          <UiInput v-model="itemFilter" icon="search" clearable placeholder="按物品 ID 或名称筛选" style="width: 260px" />
          <span v-if="catalogState.items === false" class="muted small"><UiIcon name="info" :size="13" /> {{ catalogState.itemsError || '物品目录接口未就绪' }}，只显示物品 ID</span>
          <UiButton class="right" type="primary" icon="gift" @click="giveOpen = true">发放物品</UiButton>
        </div>
        <UiEmpty v-if="!spaces.length" :text="itemFilter ? '没有匹配的物品' : '角色没有物品'" icon="package" />
        <div v-for="sp in spaces" :key="sp.space" class="inv-space">
          <div class="form-section">{{ spaceName(sp.space) }}<span class="muted">（space={{ sp.space }}，{{ sp.items.length }} 格）</span></div>
          <div class="inv-grid">
            <div v-for="it in sp.items" :key="it.space + '-' + it.slot" class="inv-cell" :class="{ 'is-locked': it.locked }">
              <span class="inv-cell__slot">{{ it.slot }}</span>
              <ItemIcon :item="itemInfo(it.itemId).data" :size="38" :badge="it.upgrade ? '+' + it.upgrade : ''" :count="it.count" />
              <div class="inv-cell__main">
                <div class="inv-cell__name ellipsis" :class="'rarity-' + (itemInfo(it.itemId).data?.rarity ?? 0)" :title="itemInfo(it.itemId).data?.name">
                  <template v-if="it.upgrade">+{{ it.upgrade }} </template>{{ itemInfo(it.itemId).data?.name || (itemInfo(it.itemId).loading ? '加载中…' : '物品 #' + it.itemId) }}
                </div>
                <div class="inv-cell__meta">
                  <span class="mono">#{{ it.itemId }}</span>
                  <span v-if="it.count > 1">×{{ fmtNum(it.count) }}</span>
                  <span v-if="it.grade !== undefined && (itemInfo(it.itemId).data?.equipType || it.grade)">{{ gradeName(it.grade) }}</span>
                  <span v-if="it.durability">耐久 {{ it.durability }}</span>
                  <span v-if="it.seal" class="warning-text">封装</span>
                  <span v-if="it.locked" class="danger-text">锁定</span>
                  <span v-if="it.expireAt" class="warning-text" :title="fmtTime(it.expireAt)">限时</span>
                </div>
              </div>
              <button type="button" class="inv-cell__del" title="删除物品" @click="removeItem(it)"><UiIcon name="trash" :size="13" /></button>
            </div>
          </div>
        </div>
      </div>

      <!-- 技能 -->
      <div v-else-if="tab === 'skills'" class="char-tab is-flush">
        <UiTable :columns="skillCols" :data="data.skills || []" :row-key="(r) => r.tree + '-' + r.skillId" empty-text="没有技能数据" size="sm">
            <template #cell-name="{ row }">
              <span v-if="skillNames.get(Number(row.skillId))" class="cell-main">
                <ItemIcon :item="skillNames.get(Number(row.skillId))" :size="24" />
                <span>{{ skillNames.get(Number(row.skillId)).name }}</span>
                <span class="cell-sub">{{ String(skillNames.get(Number(row.skillId)).type || '').replace(/^\[|\]$/g, '') === 'passive' ? '被动' : '' }}</span>
              </span>
              <span v-else class="muted">—</span>
            </template>
            <template #cell-level="{ row }"><span class="num">{{ row.level }}<span v-if="skillNames.get(Number(row.skillId))?.maxLevel" class="muted"> / {{ skillNames.get(Number(row.skillId)).maxLevel }}</span></span></template>
          </UiTable>
      </div>

      <!-- 任务 -->
      <div v-else-if="tab === 'quests'" class="char-tab is-flush">
        <div class="filter-bar">
          <span class="small">进行中 <b>{{ activeQuests }}</b> 个，已完成 <b>{{ quests.length - activeQuests }}</b> 个</span>
          <span v-if="catalogState.quests === false" class="muted small">（任务目录接口未就绪，不显示名称）</span>
          <UiButton class="right" type="primary" icon="check" :disabled="!activeQuests" :loading="questBusy === 'all'" @click="completeQuest(null)">全部完成</UiButton>
        </div>
        <UiTable :columns="questCols" :data="quests" row-key="questId" empty-text="没有任务记录" size="sm">
          <template #cell-name="{ row }">{{ questNames.get(Number(row.questId))?.name || '—' }}</template>
          <template #cell-state="{ row }"><UiTag :type="row.state === 2 ? 'success' : 'warning'" size="sm">{{ QUEST_STATES[row.state] || row.state }}</UiTag></template>
          <template #cell-progress="{ row }"><span class="num">{{ fmtNum(row.progress) }}</span></template>
          <template #cell-actions="{ row }">
            <UiButton v-if="row.state === 1" size="sm" type="text" :loading="questBusy === row.questId" @click="completeQuest(row)">完成</UiButton>
          </template>
        </UiTable>
      </div>

      <!-- 副本 -->
      <div v-else-if="tab === 'dungeons'" class="char-tab is-flush">
        <UiTable :columns="dungeonCols" :data="data.dungeons || []" row-key="dungeonId" empty-text="没有副本进度" size="sm">
          <template #cell-name="{ row }">{{ dungeonNames.get(Number(row.dungeonId))?.name || '—' }}</template>
        </UiTable>
      </div>

      <!-- 标志位 -->
      <div v-else-if="tab === 'flags'" class="char-tab">
        <UiEmpty v-if="!flags.length" icon="flag" text="没有标志位" />
        <div v-for="g in flags" :key="g.kind" class="mb-16">
          <div class="form-section">{{ g.kind }}<span class="muted">（{{ g.ids.length }}）</span></div>
          <div class="flex wrap gap-4"><UiTag v-for="x in g.ids" :key="x" size="sm" class="mono">{{ x }}</UiTag></div>
        </div>
      </div>

      <!-- KV -->
      <div v-else-if="tab === 'kv'" class="char-tab is-flush">
        <UiTable :columns="[{ key: 'k', title: '键', width: '220px', mono: true }, { key: 'v', title: '值（JSON）', minWidth: '300px' }]" :data="kv" row-key="k" empty-text="没有扩展数据" size="sm" clickable @row-click="(r) => (kvView = r)">
          <template #cell-v="{ row }"><code class="small ellipsis" style="display: block">{{ truncate(row.v, 160) }}</code></template>
        </UiTable>
      </div>

      <!-- 邮件 -->
      <div v-else-if="tab === 'mails'" class="char-tab is-flush">
        <div class="filter-bar">
          <span class="muted small">最近 50 封</span>
          <UiButton class="right" icon="mail" @click="mailOpen = true">发送邮件</UiButton>
        </div>
        <UiTable :columns="mailCols" :data="data.mails || []" empty-text="没有邮件" size="sm">
          <template #cell-title="{ row }"><span class="cell-stack"><b>{{ row.title || '(无标题)' }}</b><span v-if="row.body" class="cell-sub ellipsis">{{ row.body }}</span></span></template>
          <template #cell-item="{ row }">
            <span v-if="row.item_id" class="cell-main">
              <ItemIcon :item="itemInfo(row.item_id).data" :size="24" />
              <span class="ellipsis">{{ itemInfo(row.item_id).data?.name || '#' + row.item_id }} <span class="muted">×{{ row.item_count }}<template v-if="row.item_upgrade"> +{{ row.item_upgrade }}</template></span></span>
            </span>
            <span v-else class="muted">—</span>
          </template>
          <template #cell-state="{ row }">
            <UiTag :type="row.claimed ? 'success' : 'warning'" size="sm">{{ row.claimed ? '已领取' : '未领取' }}</UiTag>
            <UiTag v-if="!row.is_read" type="primary" size="sm" style="margin-left: 4px">未读</UiTag>
          </template>
        </UiTable>
      </div>
    </UiCard>
  </template>

  <GiveItemDialog v-model:open="giveOpen" :character-id="id" :character-name="ch.name" :online="online" @done="load(true)" />
  <MailDialog v-model:open="mailOpen" :character-id="id" :character-name="ch.name" @done="load(true)" />

  <UiDialog v-model:open="gm.open" title="通用 GM 动作" width="560px">
    <div class="notice notice--info mb-12">
      <UiIcon name="info" :size="14" />
      <span>调用 <code>gm.&lt;动作名&gt;(s|null, {{ id }}, 参数)</code>，由 JS 公共库 gm 实现，便于扩展新的 GM 功能（如 setLevel、addExp、unlockDungeon）。</span>
    </div>
    <UiFormItem label="动作名" required :error="gm.error && !gm.error.startsWith('参数') ? gm.error : ''">
      <UiInput v-model="gm.action" mono placeholder="例如 addExp" @enter="runAction">
        <template #prefix><span class="muted mono">gm.</span></template>
      </UiInput>
    </UiFormItem>
    <UiFormItem label="参数（JSON 对象）" :error="gm.error && gm.error.startsWith('参数') ? gm.error : ''">
      <UiTextarea v-model="gm.body" mono :rows="5" placeholder='{"value": 1000}' @submit="runAction" />
    </UiFormItem>
    <div v-if="gm.result !== null" class="mb-8">
      <div class="small muted mb-8">返回结果</div>
      <pre class="code-block">{{ typeof gm.result === 'string' ? gm.result || '(空)' : JSON.stringify(gm.result, null, 2) }}</pre>
    </div>
    <template #footer>
      <UiButton @click="gm.open = false">关闭</UiButton>
      <UiButton type="primary" icon="play" :loading="gm.running" @click="runAction">执行</UiButton>
    </template>
  </UiDialog>

  <UiDialog :open="!!kvView" :title="'扩展数据：' + (kvView?.k || '')" width="640px" mask-closable @close="kvView = null">
    <pre v-if="kvView" class="code-block" style="max-height: 60vh">{{ prettyJson(kvView.v) }}</pre>
  </UiDialog>
</template>
