<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { adminApi, serverApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtBytes, fmtDuration, fmtNum, fmtTime } from '../../utils/format.js'
import { SCRIPT_SCOPES } from '../../utils/constants.js'
import UiCard from '../../components/UiCard.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiTag from '../../components/UiTag.vue'
import UiButton from '../../components/UiButton.vue'
import UiProgress from '../../components/UiProgress.vue'
import UiTextarea from '../../components/UiTextarea.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiSpinner from '../../components/UiSpinner.vue'

const d = ref(null)
const error = ref('')
const lastAt = ref(0)
const auto = ref(true)
const loading = ref(false)
let timer = 0

const mem = computed(() => d.value?.memory || { used: 0, total: 0, max: 0 })
const lanes = computed(() => Object.entries(d.value?.lanes || {}).map(([k, v]) => ({ name: k, ...v })).sort((a, b) => parseInt(a.name.slice(5)) - parseInt(b.name.slice(5))))
const listenersUp = computed(() => (d.value?.listeners || []).filter((l) => l.up).length)

async function load() {
  if (loading.value) return
  loading.value = true
  try {
    const [dash, chs] = await Promise.all([
      adminApi.dashboard({ silent: !!d.value }),
      isSuper.value ? serverApi.channels({ silent: true }).catch(() => null) : Promise.resolve(null),
    ])
    d.value = dash
    channels.value = chs
    error.value = ''
    lastAt.value = Date.now()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
/** 频道：超级管理员读频道管理接口（含在线人数），GM 读仪表盘的配置摘要 */
const channels = ref(null)
const channelRows = computed(() => channels.value || d.value?.config?.channels || [])
const channelsUp = computed(() => channelRows.value.filter((c) => c.running).length)
function schedule() {
  clearInterval(timer)
  if (auto.value) timer = setInterval(() => { if (!document.hidden) load() }, 5000)
}
onMounted(() => { load(); schedule() })
onBeforeUnmount(() => clearInterval(timer))

// 全服公告
const msg = ref('')
const sending = ref(false)
async function broadcast() {
  const m = msg.value.trim()
  if (!m) return toast.warning('请输入公告内容')
  if (m.length > 200) return toast.warning('公告内容不能超过 200 字')
  if (!(await confirm({ title: '发送全服公告', message: '将向所有在线玩家发送以下公告：', detail: m, confirmText: '发送' }))) return
  sending.value = true
  try {
    const r = await adminApi.broadcast(m)
    toast.success('公告已发送' + (r?.result ? '：' + r.result : ''))
    msg.value = ''
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">仪表盘</div>
      <div class="page-desc">
        服务运行概况
        <span v-if="lastAt"> · 更新于 {{ fmtTime(lastAt).slice(11) }}</span>
        <span v-if="error" class="danger-text"> · {{ error }}</span>
      </div>
    </div>
    <div class="page-actions">
      <UiSwitch v-model="auto" size="sm" label="每 5 秒刷新" @change="schedule" />
      <UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton>
    </div>
  </div>

  <div v-if="!d && !error" class="ui-card" style="padding: 60px; text-align: center"><UiSpinner text="正在加载…" /></div>
  <div v-else-if="!d && error" class="notice notice--danger"><UiIcon name="alert" :size="16" /><span>仪表盘加载失败：{{ error }}</span></div>
  <template v-else>
    <div class="grid grid-4 mb-16">
      <div class="ui-card dash-stat">
        <div class="stat">
          <span class="stat__label"><UiIcon name="clock" :size="14" /> 运行时长</span>
          <span class="stat__value dash-stat__v">{{ fmtDuration(d.uptimeMs) }}</span>
          <span class="stat__sub">Java {{ d.javaVersion }}</span>
        </div>
      </div>
      <div class="ui-card dash-stat">
        <div class="stat">
          <span class="stat__label"><UiIcon name="cpu" :size="14" /> 内存</span>
          <span class="stat__value dash-stat__v">{{ fmtBytes(mem.used) }}<small>/ {{ fmtBytes(mem.max) }}</small></span>
          <UiProgress :value="mem.used" :max="mem.max" auto :height="5" />
          <span class="stat__sub">已分配 {{ fmtBytes(mem.total) }}</span>
        </div>
      </div>
      <div class="ui-card dash-stat is-link" @click="router.push('/admin/sessions')">
        <div class="stat">
          <span class="stat__label"><UiIcon name="wifi" :size="14" /> 在线玩家</span>
          <span class="stat__value dash-stat__v">{{ fmtNum(d.online) }}<small>人</small></span>
          <span class="stat__sub">TCP 会话 {{ fmtNum(d.sessions) }} 个</span>
        </div>
      </div>
      <div class="ui-card dash-stat">
        <div class="stat">
          <span class="stat__label"><UiIcon name="users" :size="14" /> 账号 / 角色</span>
          <span class="stat__value dash-stat__v">{{ fmtNum(d.accounts) }}<small>/ {{ fmtNum(d.characters) }}</small></span>
          <span class="stat__sub">已删除角色不计入</span>
        </div>
      </div>
    </div>

    <div class="grid dash-grid">
      <UiCard title="端口监听" icon="server" :desc="listenersUp + ' / ' + (d.listeners?.length || 0) + ' 正常'">
        <div class="dash-listeners">
          <div v-for="l in d.listeners" :key="l.scope + l.port" class="dash-listener" :class="{ 'is-down': !l.up }" :title="l.error || ''">
            <i class="status-dot" :class="l.up ? 'is-on' : 'is-off'"></i>
            <span class="dash-listener__scope">{{ SCRIPT_SCOPES[l.scope] || l.scope }}</span>
            <span class="mono">:{{ l.port }}</span>
            <span v-if="l.error" class="dash-listener__err ellipsis">{{ l.error }}</span>
          </div>
          <div v-if="!d.listeners?.length" class="muted small">没有监听端口</div>
        </div>
      </UiCard>

      <UiCard title="业务线程" icon="cpu" :desc="lanes.length + ' 条'">
        <table class="mini-table">
          <thead><tr><th>线程</th><th class="is-right">会话</th><th class="is-right">已编译</th><th class="is-right">代数</th><th>JS 上下文</th></tr></thead>
          <tbody>
            <tr v-for="l in lanes" :key="l.name">
              <td class="mono">{{ l.name }}</td>
              <td class="is-right num">{{ l.sessions }}</td>
              <td class="is-right num">{{ l.compiled }}</td>
              <td class="is-right num">{{ l.generation }}</td>
              <td><UiTag :type="l.contextReady ? 'success' : 'default'" size="sm">{{ l.contextReady ? '就绪' : '未创建' }}</UiTag></td>
            </tr>
          </tbody>
        </table>
      </UiCard>

      <UiCard title="协议脚本" icon="code">
        <template #extra><UiButton v-if="true" size="sm" type="text" @click="router.push('/admin/scripts')">管理 →</UiButton></template>
        <div class="dash-kv">
          <div><span>脚本总数</span><b>{{ fmtNum(d.scripts?.total) }}</b></div>
          <div><span>加载代数</span><b>{{ fmtNum(d.scripts?.generation) }}</b></div>
          <div><span>累计调用</span><b>{{ fmtNum(d.scripts?.calls) }}</b></div>
          <div><span>累计错误</span><b :class="{ 'danger-text': d.scripts?.errors > 0 }">{{ fmtNum(d.scripts?.errors) }}</b></div>
        </div>
      </UiCard>

      <UiCard title="PVF" icon="layers">
        <template #extra><UiTag :type="d.pvf?.loaded ? 'success' : 'danger'" dot>{{ d.pvf?.loaded ? '已加载' : '未加载' }}</UiTag></template>
        <div class="dash-kv">
          <div><span>文件条目</span><b>{{ fmtNum(d.pvf?.entries) }}</b></div>
          <div><span>解析缓存</span><b>{{ fmtNum(d.pvf?.cache) }}</b></div>
        </div>
        <div class="dash-path mono" :title="d.pvf?.path">{{ d.pvf?.path || '—' }}</div>
        <div class="flex wrap gap-4 mt-8">
          <UiTag v-for="c in d.pvf?.catalogs || []" :key="c" size="sm">{{ c }}</UiTag>
          <span v-if="!d.pvf?.catalogs?.length" class="muted small">没有静态目录</span>
        </div>
      </UiCard>

      <UiCard title="客户端文件" icon="folder">
        <template #extra><UiTag v-if="d.files?.scanning" type="warning" dot>扫描中</UiTag></template>
        <div class="dash-kv">
          <div><span>文件数</span><b>{{ fmtNum(d.files?.count) }}</b></div>
          <div><span>总大小</span><b>{{ fmtBytes(d.files?.size) }}</b></div>
        </div>
        <div class="dash-path"><span class="muted">清单版本 </span><code>{{ d.files?.version || '—' }}</code></div>
      </UiCard>

      <UiCard title="配置摘要" icon="settings">
        <template #extra><UiButton v-if="isSuper" size="sm" type="text" @click="router.push('/admin/server')">服务器配置 →</UiButton></template>
        <table class="kv-table">
          <tbody>
            <tr><th>服务器名称</th><td>{{ d.config?.serverName || '—' }}</td></tr>
            <tr><th>对外地址</th><td class="mono">{{ d.config?.publicHostValue }}<span v-if="d.config?.publicHostValue !== d.config?.publicHost" class="muted"> → {{ d.config?.publicHost || '未解析' }}</span></td></tr>
            <tr><th>对外 Web</th><td class="mono">{{ d.config?.webUrl }}</td></tr>
            <tr><th>网关端口</th><td class="mono">{{ (d.config?.bridgePorts || []).join(', ') }}</td></tr>
            <tr><th>UDP 端口</th><td class="mono">{{ d.config?.udpPort }}</td></tr>
            <tr><th>AES 密钥</th><td class="mono">{{ d.config?.aesKey }}</td></tr>
            <tr><th>通知填充</th><td class="mono">{{ d.config?.notifyPadding }}</td></tr>
          </tbody>
        </table>
      </UiCard>

      <UiCard title="频道" icon="radio" :desc="channelsUp + ' / ' + channelRows.length + ' 运行中'">
        <template #extra><UiButton v-if="isSuper" size="sm" type="text" @click="router.push('/admin/channels')">频道管理 →</UiButton></template>
        <div class="dash-channels">
          <div v-for="c in channelRows" :key="c.id" class="dash-channel" :class="{ 'is-down': !c.running }" :title="c.error || ''">
            <i class="status-dot" :class="c.running ? (c.paused ? 'is-warn' : 'is-on') : c.error ? 'is-off' : ''"></i>
            <span class="mono muted">#{{ c.id }}</span>
            <span class="ellipsis">{{ c.name }}</span>
            <span class="mono muted">:{{ c.port }}</span>
            <span class="right small">
              <template v-if="c.online !== undefined"><b class="num">{{ c.online }}</b><span class="muted"> / {{ c.maxUsers }}</span></template>
              <template v-else>{{ c.running ? '运行中' : c.enabled === false ? '已停用' : '已停止' }}</template>
            </span>
          </div>
          <div v-if="!channelRows.length" class="muted small">没有频道</div>
        </div>
      </UiCard>
    </div>

    <UiCard class="mt-16" title="全服公告" icon="bell" desc="通过 gm 公共库 broadcast() 发送给所有在线玩家">
      <div class="dash-broadcast">
        <UiTextarea v-model="msg" :rows="2" maxlength="200" placeholder="输入公告内容，Ctrl+Enter 发送" @submit="broadcast" />
        <UiButton type="primary" icon="send" :loading="sending" @click="broadcast">发送公告</UiButton>
      </div>
    </UiCard>
  </template>
</template>
