<script setup vapor>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { serverApi } from '../../api/index.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtTime, fmtAgo, fmtNum, fmtDuration } from '../../utils/format.js'
import { HOST_MODES, checkHost, checkPort } from '../../utils/net.js'
import UiButton from '../../components/UiButton.vue'
import UiTag from '../../components/UiTag.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiInput from '../../components/UiInput.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiProgress from '../../components/UiProgress.vue'
import UiDropdown from '../../components/UiDropdown.vue'
import UiRadioCards from '../../components/UiRadioCards.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import UiTable from '../../components/UiTable.vue'

const list = ref([])
const settings = ref(null)
const loading = ref(false)
const error = ref('')
const lastAt = ref(0)
const busy = reactive({}) // id -> 'start' | 'stop' | 'restart' | 'delete'
const view = ref(localStorage.getItem('dnf.channels.view') === 'table' ? 'table' : 'cards')
let timer = 0

async function load(silent = true) {
  if (loading.value) return
  loading.value = true
  try {
    list.value = await serverApi.channels({ silent })
    error.value = ''
    lastAt.value = Date.now()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
async function loadSettings() {
  try { settings.value = await serverApi.settings({ silent: true }) } catch { /* 校验退化为只校验格式 */ }
}
onMounted(() => {
  load(false)
  loadSettings()
  timer = setInterval(() => { if (!document.hidden) load() }, 5000)
})
onBeforeUnmount(() => clearInterval(timer))
function setView(v) {
  view.value = v
  localStorage.setItem('dnf.channels.view', v)
}

const sum = computed(() => {
  const l = list.value
  return {
    total: l.length,
    running: l.filter((c) => c.running).length,
    failed: l.filter((c) => !c.running && c.error).length,
    online: l.reduce((a, c) => a + (c.online || 0), 0),
    connections: l.reduce((a, c) => a + (c.connections || 0), 0),
    capacity: l.filter((c) => c.running).reduce((a, c) => a + (c.maxUsers || 0), 0),
    paused: l.some((c) => c.paused),
    pending: l.filter((c) => c.restartPending).length,
  }
})

/** 运行状态：running | stopped | failed | pending | disabled */
function stateOf(c) {
  if (c.running && c.restartPending) return { key: 'pending', label: '重启待生效', type: 'warning', dot: 'is-warn' }
  if (c.running && c.paused) return { key: 'paused', label: '暂停接入', type: 'warning', dot: 'is-warn' }
  if (c.running) return { key: 'running', label: '运行中', type: 'success', dot: 'is-on' }
  if (c.error) return { key: 'failed', label: '监听失败', type: 'danger', dot: 'is-off' }
  if (!c.enabled) return { key: 'disabled', label: '已停用', type: 'default', dot: '' }
  return { key: 'stopped', label: '已停止', type: 'default', dot: '' }
}
const TYPE_LABEL = { normal: '普通', pvp: '决斗' }
function hostLabel(c) {
  return c.hostMode === 'inherit' || !c.hostMode ? '继承服务器' : HOST_MODES[c.hostMode] + ' ' + c.hostValue
}

// ---------------- 运行时操作 ----------------
async function start(c) {
  busy[c.id] = 'start'
  try {
    await serverApi.start(c.id)
    toast.success(`频道 ${c.id}「${c.name}」已开始监听端口 ${c.port}`)
  } finally {
    delete busy[c.id]
    load()
  }
}
function impact(c) {
  return c.online || c.connections
    ? `该频道当前有 ${c.online || 0} 名在线玩家（${c.connections || 0} 个连接），他们会被断开连接；存档会先保存再断开。`
    : '该频道当前没有在线玩家。'
}
async function stop(c) {
  if (!(await confirm({
    title: '停止频道', danger: true, confirmText: '停止频道',
    message: `停止频道 ${c.id}「${c.name}」将关闭端口 ${c.listeningPort || c.port} 的监听。\n${impact(c)}\n\n只影响本次运行，服务端重启后按「启用」设置决定是否监听。`,
  }))) return
  busy[c.id] = 'stop'
  try {
    const r = await serverApi.stop(c.id)
    toast.success(`频道已停止${r?.kicked ? '，断开 ' + r.kicked + ' 个连接' : ''}`)
  } finally {
    delete busy[c.id]
    load()
  }
}
async function restart(c) {
  if (!(await confirm({
    title: '重启频道', danger: !!(c.online || c.connections), confirmText: '重启频道',
    message: `重启频道 ${c.id}「${c.name}」：关闭端口后重新监听 ${c.port}${c.restartPending ? '（新端口，原端口 ' + c.listeningPort + ' 将关闭）' : ''}。\n${impact(c)}`,
  }))) return
  busy[c.id] = 'restart'
  try {
    await serverApi.restart(c.id)
    toast.success(`频道 ${c.id} 已重启，监听端口 ${c.port}`)
  } finally {
    delete busy[c.id]
    load()
  }
}
async function remove(c) {
  if (!(await confirm({
    title: '删除频道', danger: true, confirmText: '下一步',
    message: `删除频道 ${c.id}「${c.name}」会停止监听并从频道表中移除，网关不再下发该频道。\n${impact(c)}`,
  }))) return
  if (!(await confirm({
    title: '再次确认删除', danger: true, typeToConfirm: String(c.id), confirmText: '确认删除',
    message: `此操作不可撤销（需要时可以用相同频道号重新新建）。请输入频道号 ${c.id} 确认删除。`,
  }))) return
  busy[c.id] = 'delete'
  try {
    const r = await serverApi.deleteChannel(c.id)
    toast.success(`频道 ${c.id} 已删除${r?.kicked ? '，断开 ' + r.kicked + ' 个连接' : ''}`)
  } finally {
    delete busy[c.id]
    load()
  }
}
function moreItems(c) {
  return [
    { label: '编辑', value: 'edit', icon: 'edit' },
    { label: '重启', value: 'restart', icon: 'refresh', disabled: !c.running && !c.enabled },
    { divider: true },
    { label: '删除频道', value: 'delete', icon: 'trash', danger: true },
  ]
}
function onMore(cmd, c) {
  if (cmd === 'edit') openEdit(c)
  else if (cmd === 'restart') restart(c)
  else if (cmd === 'delete') remove(c)
}

// ---------------- 新建 / 编辑 ----------------
const TYPE_OPTIONS = [
  { value: 'normal', label: '普通频道', icon: 'map', desc: '城镇、副本、交易' },
  { value: 'pvp', label: '决斗频道', icon: 'sword', desc: '决斗场（PVP）' },
]
const HOST_OPTIONS = [
  { value: 'inherit', label: '继承服务器', desc: '使用服务器配置的对外地址' },
  { value: 'fixed', label: '固定 IP', desc: '该频道单独的 IPv4' },
  { value: 'ddns', label: 'DDNS 域名', desc: '该频道单独的域名' },
]
const f = reactive({ open: false, mode: 'create', saving: false, orig: null, id: null, port: null, name: '', type: 'normal', maxUsers: 1000, hostMode: 'inherit', hostValue: '', enabled: true, sortOrder: null, remark: '', formError: '' })
const err = reactive({ id: '', port: '', name: '', maxUsers: '', hostValue: '', remark: '', sortOrder: '' })
function resetErr() { Object.keys(err).forEach((k) => (err[k] = '')) }
function openCreate() {
  const used = new Set(list.value.map((c) => c.id))
  let id = 1
  while (used.has(id) && id < 255) id++
  const maxPort = Math.max(7100, ...list.value.map((c) => c.port || 0))
  Object.assign(f, { open: true, mode: 'create', saving: false, orig: null, id, port: maxPort + 1, name: '', type: 'normal', maxUsers: 1000, hostMode: 'inherit', hostValue: '', enabled: true, sortOrder: null, remark: '', formError: '' })
  resetErr()
}
function openEdit(c) {
  Object.assign(f, { open: true, mode: 'edit', saving: false, orig: c, id: c.id, port: c.port, name: c.name, type: c.type || 'normal', maxUsers: c.maxUsers, hostMode: c.hostMode || 'inherit', hostValue: c.hostValue || '', enabled: !!c.enabled, sortOrder: c.sortOrder, remark: c.remark || '', formError: '' })
  resetErr()
}
const ro = computed(() => settings.value?.readonly || {})
function validate() {
  resetErr()
  if (f.mode === 'create') {
    if (!Number.isInteger(f.id) || f.id < 1 || f.id > 255) err.id = '频道号必须在 1~255 之间（客户端以 u8 传输）'
    else if (list.value.some((c) => c.id === f.id)) err.id = '频道号 ' + f.id + ' 已存在'
  }
  err.port = checkPort(f.port)
  if (!err.port) {
    if ((ro.value.bridgePorts || []).includes(f.port)) err.port = '端口 ' + f.port + ' 已被网关使用'
    else if (ro.value.httpPort === f.port) err.port = '端口 ' + f.port + ' 已被 Web 服务使用'
    const other = list.value.find((c) => c.id !== f.id && c.port === f.port)
    if (other) err.port = '端口 ' + f.port + ' 已被频道 ' + other.id + '（' + other.name + '）使用'
  }
  const name = f.name.trim()
  err.name = !name ? '请输入频道名称' : name.length > 32 ? '不超过 32 个字符' : ''
  err.maxUsers = !Number.isInteger(f.maxUsers) || f.maxUsers < 1 || f.maxUsers > 100000 ? '范围 1~100000' : ''
  err.hostValue = f.hostMode === 'inherit' ? '' : checkHost(f.hostMode, f.hostValue)
  err.remark = f.remark.length > 255 ? '不超过 255 个字符' : ''
  err.sortOrder = f.sortOrder !== null && f.sortOrder !== undefined && !Number.isInteger(f.sortOrder) ? '请输入整数' : ''
  return !Object.values(err).some(Boolean)
}
const editWarn = computed(() => {
  const o = f.orig
  if (f.mode !== 'edit' || !o) return ''
  const n = (o.online || 0) + '/' + (o.connections || 0)
  if (o.running && f.port !== o.port) return `修改端口会关闭旧端口 ${o.port} 并监听新端口 ${f.port}，该频道的在线玩家（在线 / 连接 = ${n}）会先落库再断开。`
  if (o.running && o.enabled && !f.enabled) return `停用会立即停止监听，该频道的在线玩家（在线 / 连接 = ${n}）会先落库再断开。`
  return ''
})
async function save() {
  f.formError = ''
  if (!validate()) return
  const body = {
    port: f.port, name: f.name.trim(), type: f.type, maxUsers: f.maxUsers, hostMode: f.hostMode,
    hostValue: f.hostMode === 'inherit' ? '' : f.hostValue.trim(), enabled: f.enabled, remark: f.remark.trim(),
  }
  if (f.sortOrder !== null && f.sortOrder !== undefined) body.sortOrder = f.sortOrder
  if (editWarn.value && !(await confirm({ title: '保存频道', danger: true, message: editWarn.value, confirmText: '保存' }))) return
  f.saving = true
  try {
    const r = f.mode === 'create' ? await serverApi.createChannel({ id: f.id, ...body }) : await serverApi.updateChannel(f.id, body)
    f.open = false
    if (r?.warning) toast.warning(r.warning, 8000)
    else toast.success(f.mode === 'create' ? `频道 ${r.id} 已创建${r.running ? '并开始监听' : ''}` : '频道已保存')
    load()
  } catch (e) {
    f.formError = e.message
  } finally {
    f.saving = false
  }
}

const columns = [
  { key: 'id', title: '频道', width: '190px' },
  { key: 'type', title: '类型', width: '70px' },
  { key: 'port', title: '端口', width: '110px' },
  { key: 'host', title: '地址', minWidth: '190px' },
  { key: 'state', title: '状态', width: '150px' },
  { key: 'online', title: '在线 / 上限', width: '150px' },
  { key: 'connections', title: '连接', width: '64px', align: 'right' },
  { key: 'startedAt', title: '启动时间', width: '120px' },
  { key: 'actions', title: '操作', width: '170px' },
]
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">频道管理</div>
      <div class="page-desc">
        频道配置保存在数据库，新建、修改、启停立即生效。状态每 5 秒刷新
        <span v-if="lastAt"> · 更新于 {{ fmtTime(lastAt).slice(11) }}</span>
        <span v-if="error" class="danger-text"> · {{ error }}</span>
      </div>
    </div>
    <div class="page-actions">
      <span class="ui-btn-group">
        <UiButton size="sm" :type="view === 'cards' ? 'primary' : 'default'" icon="grid" title="卡片" @click="setView('cards')" />
        <UiButton size="sm" :type="view === 'table' ? 'primary' : 'default'" icon="list" title="表格" @click="setView('table')" />
      </span>
      <UiButton icon="refresh" :loading="loading" @click="load(false)">刷新</UiButton>
      <UiButton type="primary" icon="plus" @click="openCreate">新建频道</UiButton>
    </div>
  </div>

  <div class="ch-stats">
    <div class="ch-stat"><span>运行中</span><b>{{ sum.running }}<small> / {{ sum.total }}</small></b></div>
    <div class="ch-stat"><span>在线玩家</span><b>{{ fmtNum(sum.online) }}<small> / {{ fmtNum(sum.capacity) }}</small></b></div>
    <div class="ch-stat"><span>TCP 连接</span><b>{{ fmtNum(sum.connections) }}</b></div>
    <div class="ch-stat" :class="{ 'is-bad': sum.failed }"><span>监听失败</span><b>{{ sum.failed }}</b></div>
    <div class="ch-stat" :class="{ 'is-warn': sum.pending }"><span>重启待生效</span><b>{{ sum.pending }}</b></div>
  </div>
  <div v-if="sum.paused" class="notice notice--warning mb-16"><UiIcon name="alert" :size="16" /><span>频道已暂停接受新连接（PVF 一键应用或从备份恢复进行中），完成后自动恢复。</span></div>

  <div v-if="!list.length && loading" class="ui-card" style="padding: 60px; text-align: center"><UiSpinner text="正在加载…" /></div>
  <div v-else-if="!list.length" class="ui-card"><UiEmpty icon="radio" text="还没有频道" desc="网关只下发运行中的频道，没有频道时玩家无法进入游戏。"><UiButton type="primary" icon="plus" @click="openCreate">新建频道</UiButton></UiEmpty></div>

  <div v-else-if="view === 'cards'" class="ch-grid">
    <div v-for="c in list" :key="c.id" class="ch-card ui-card" :class="'is-' + stateOf(c).key">
      <div class="ch-card__head">
        <span class="ch-card__no">{{ c.id }}</span>
        <div class="ch-card__title">
          <b class="ellipsis">{{ c.name }}</b>
          <span class="ch-card__sub">
            <UiTag size="sm" :type="c.type === 'pvp' ? 'danger' : 'default'">{{ TYPE_LABEL[c.type] || c.type }}</UiTag>
            <span v-if="!c.enabled" class="muted small">已停用</span>
            <span v-if="c.remark" class="muted small ellipsis" :title="c.remark">{{ c.remark }}</span>
          </span>
        </div>
        <UiTag :type="stateOf(c).type" dot>{{ stateOf(c).label }}</UiTag>
      </div>
      <div class="ch-card__body">
        <div class="ch-card__load">
          <div class="flex between small"><span class="muted">在线 / 上限</span><span class="num"><b>{{ fmtNum(c.online) }}</b> / {{ fmtNum(c.maxUsers) }}</span></div>
          <UiProgress :value="c.online || 0" :max="c.maxUsers || 1" auto :height="6" />
        </div>
        <div class="ch-card__kv">
          <div><span>端口</span><b class="mono">{{ c.port }}<template v-if="c.restartPending"> <small class="warning-text">（监听中 {{ c.listeningPort }}）</small></template></b></div>
          <div><span>连接数</span><b class="num">{{ fmtNum(c.connections) }}</b></div>
          <div class="is-wide"><span>地址</span><b><span class="muted">{{ hostLabel(c) }}</span> <span class="mono" :class="{ 'danger-text': !c.host }">→ {{ c.host || '未解析' }}</span></b></div>
          <div class="is-wide"><span>启动时间</span><b>{{ c.startedAt ? fmtTime(c.startedAt) + '（已运行 ' + fmtDuration(Date.now() - c.startedAt) + '）' : '—' }}</b></div>
        </div>
        <div v-if="c.error && !c.running" class="ch-card__err"><UiIcon name="alert" :size="14" /><span>{{ c.error }}</span></div>
        <div v-if="c.restartPending" class="ch-card__warn"><UiIcon name="refresh" :size="14" /><span>端口已改为 {{ c.port }}，重启后生效</span></div>
      </div>
      <div class="ch-card__foot">
        <UiButton v-if="!c.running" size="sm" type="success" icon="play" :loading="busy[c.id] === 'start'" :disabled="!!busy[c.id]" @click="start(c)">启动</UiButton>
        <UiButton v-else size="sm" icon="stop" :loading="busy[c.id] === 'stop'" :disabled="!!busy[c.id]" @click="stop(c)">停止</UiButton>
        <UiButton size="sm" icon="refresh" :type="c.restartPending ? 'warning' : 'default'" :loading="busy[c.id] === 'restart'" :disabled="!!busy[c.id]" @click="restart(c)">重启</UiButton>
        <UiButton size="sm" icon="edit" :disabled="!!busy[c.id]" @click="openEdit(c)">编辑</UiButton>
        <UiButton class="right" size="sm" type="ghost" icon="trash" title="删除频道" :loading="busy[c.id] === 'delete'" :disabled="!!busy[c.id]" @click="remove(c)" />
      </div>
    </div>
  </div>

  <div v-else class="ui-card is-flush">
    <UiTable :columns="columns" :data="list" row-key="id">
      <template #cell-id="{ row }">
        <span class="cell-main"><span class="ch-no-sm">{{ row.id }}</span><span class="cell-stack"><b>{{ row.name }}</b><span v-if="row.remark" class="cell-sub ellipsis">{{ row.remark }}</span></span></span>
      </template>
      <template #cell-type="{ row }"><UiTag size="sm" :type="row.type === 'pvp' ? 'danger' : 'default'">{{ TYPE_LABEL[row.type] || row.type }}</UiTag></template>
      <template #cell-port="{ row }"><span class="mono">{{ row.port }}</span><span v-if="row.restartPending" class="cell-sub warning-text">监听中 {{ row.listeningPort }}</span></template>
      <template #cell-host="{ row }"><span class="cell-stack"><span class="mono" :class="{ 'danger-text': !row.host }">{{ row.host || '未解析' }}</span><span class="cell-sub">{{ hostLabel(row) }}</span></span></template>
      <template #cell-state="{ row }">
        <span class="cell-stack"><span><UiTag :type="stateOf(row).type" size="sm" dot>{{ stateOf(row).label }}</UiTag></span><span v-if="row.error && !row.running" class="cell-sub danger-text ellipsis" :title="row.error">{{ row.error }}</span></span>
      </template>
      <template #cell-online="{ row }"><div style="min-width: 110px"><span class="num small">{{ row.online }} / {{ row.maxUsers }}</span><UiProgress :value="row.online || 0" :max="row.maxUsers || 1" auto :height="4" /></div></template>
      <template #cell-startedAt="{ row }"><span :title="fmtTime(row.startedAt)">{{ row.startedAt ? fmtAgo(row.startedAt) : '—' }}</span></template>
      <template #cell-actions="{ row }">
        <span class="row-actions">
          <UiButton v-if="!row.running" size="sm" type="text" :loading="busy[row.id] === 'start'" @click="start(row)">启动</UiButton>
          <UiButton v-else size="sm" type="text" :loading="busy[row.id] === 'stop'" @click="stop(row)">停止</UiButton>
          <UiButton size="sm" type="text" @click="openEdit(row)">编辑</UiButton>
          <UiDropdown :items="moreItems(row)" @command="(cmd) => onMore(cmd, row)">
            <UiButton size="sm" type="ghost" square icon="more" title="更多" />
          </UiDropdown>
        </span>
      </template>
    </UiTable>
  </div>

  <UiDialog v-model:open="f.open" :title="f.mode === 'create' ? '新建频道' : '编辑频道 ' + f.id" width="640px">
    <div class="form-grid form-grid--3">
      <UiFormItem label="频道号" required :error="err.id" :hint="f.mode === 'create' ? '1~255，创建后不可修改' : '频道号不可修改'">
        <UiInput v-model="f.id" number type="number" min="1" max="255" :disabled="f.mode === 'edit'" :invalid="!!err.id" />
      </UiFormItem>
      <UiFormItem label="监听端口" required :error="err.port" :hint="'不能与网关 ' + ((ro.bridgePorts || []).join('/') || '') + '、Web 端口冲突'">
        <UiInput v-model="f.port" number type="number" min="1" max="65535" :invalid="!!err.port" />
      </UiFormItem>
      <UiFormItem label="人数上限" required :error="err.maxUsers" hint="下发给客户端显示负载">
        <UiInput v-model="f.maxUsers" number type="number" min="1" max="100000" :invalid="!!err.maxUsers" />
      </UiFormItem>
    </div>
    <div class="form-grid form-grid--2">
      <UiFormItem label="频道名称" required :error="err.name">
        <UiInput v-model="f.name" maxlength="32" placeholder="例如 格兰之森 A" :invalid="!!err.name" />
      </UiFormItem>
      <UiFormItem label="排序" :error="err.sortOrder" hint="小在前，决定网关下发顺序；留空排最后">
        <UiInput v-model="f.sortOrder" number type="number" placeholder="自动" :invalid="!!err.sortOrder" />
      </UiFormItem>
    </div>
    <UiFormItem label="频道类型">
      <UiRadioCards v-model="f.type" :options="TYPE_OPTIONS" size="sm" />
    </UiFormItem>
    <UiFormItem label="对外地址">
      <UiRadioCards v-model="f.hostMode" :options="HOST_OPTIONS" size="sm" />
    </UiFormItem>
    <UiFormItem v-if="f.hostMode !== 'inherit'" :label="f.hostMode === 'ddns' ? '域名' : 'IPv4 地址'" required :error="err.hostValue"
      hint="该频道单独的对外地址，网关下发频道列表时使用（例如频道部署在另一台机器的端口映射上）">
      <UiInput v-model="f.hostValue" mono :placeholder="f.hostMode === 'ddns' ? 'ch1.example.com' : '192.168.1.20'" :invalid="!!err.hostValue" />
    </UiFormItem>
    <div v-else class="muted small mb-12">使用服务器配置的对外地址{{ settings ? '：' + settings.publicHostValue + ' → ' + (settings.publicIp || '未解析') : '' }}。</div>
    <UiFormItem label="启用" hint="启用的频道在服务端启动时自动监听；停用立即停止监听">
      <UiSwitch v-model="f.enabled" on-text="启用" off-text="停用" />
    </UiFormItem>
    <UiFormItem label="备注" :error="err.remark">
      <UiInput v-model="f.remark" maxlength="255" placeholder="可选" />
    </UiFormItem>
    <div v-if="editWarn" class="notice notice--warning"><UiIcon name="alert" :size="16" /><span>{{ editWarn }}</span></div>
    <div v-if="f.formError" class="notice notice--danger mt-12"><UiIcon name="alert" :size="16" /><span>{{ f.formError }}</span></div>
    <template #footer>
      <UiButton @click="f.open = false">取消</UiButton>
      <UiButton type="primary" :loading="f.saving" @click="save">{{ f.mode === 'create' ? (f.enabled ? '创建并启动' : '创建') : '保存' }}</UiButton>
    </template>
  </UiDialog>
</template>
