<script setup vapor>
import { ref, reactive, computed, onMounted } from 'vue'
import { serverApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtTime, fmtAgo, copyText } from '../../utils/format.js'
import { HOST_MODES, checkHost, checkPort, checkWebUrl, deriveWebUrl } from '../../utils/net.js'
import UiCard from '../../components/UiCard.vue'
import UiButton from '../../components/UiButton.vue'
import UiTag from '../../components/UiTag.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiInput from '../../components/UiInput.vue'
import UiRadioCards from '../../components/UiRadioCards.vue'

const s = ref(null)
const loading = ref(false)
const error = ref('')
const resolving = ref(false)
const channels = ref([])

async function load() {
  loading.value = true
  try {
    const [st, ch] = await Promise.all([serverApi.settings({ silent: !!s.value }), serverApi.channels({ silent: true }).catch(() => [])])
    s.value = st
    channels.value = ch || []
    error.value = ''
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
onMounted(load)

const isDdns = computed(() => s.value?.publicHostMode === 'ddns')
const ddnsChannels = computed(() => channels.value.filter((c) => c.hostMode === 'ddns'))
const ro = computed(() => s.value?.readonly || {})
const usages = computed(() => {
  const v = s.value
  if (!v) return []
  const ip = v.publicIp || ''
  const web = v.effectiveWebUrl || ''
  return [
    { k: '网关下发的频道 IP', d: '0x12 频道列表 char ip[16]（频道未设置地址覆盖时）', v: ip },
    { k: '登录器启动参数 host', d: '/api/launcher/login 返回的 99?host?端口?…', v: ip },
    { k: '补丁包 server.ini url', d: 'patch.zip / patch-full.zip 中的服务器地址', v: web },
    { k: '补丁包 server.ini host', d: '游戏连接地址', v: ip },
    { k: 'MCP 端点', d: 'AI Agent 接入地址', v: web ? web + '/mcp' : '' },
    { k: '门户注册页', d: '登录器「注册账号」打开的地址', v: web ? web + '/register' : '' },
  ]
})
const readonlyRows = computed(() => [
  { k: '网关端口', key: 'dnf.bridge.ports', v: (ro.value.bridgePorts || []).join(', ') },
  { k: '登录器使用的网关端口', key: '有 7001 用 7001，否则第一个', v: ro.value.loginBridgePort },
  { k: 'UDP', key: 'dnf.udp.enabled / port', v: ro.value.udpEnabled ? '已启用 · 端口 ' + ro.value.udpPort : '未启用' },
  { k: '绑定地址', key: 'dnf.bind-host', v: ro.value.bindHost },
  { k: 'Web 实际监听端口', key: 'server.port', v: ro.value.httpPort },
])

async function resolveNow() {
  resolving.value = true
  try {
    const r = await serverApi.resolve()
    const errs = (r.resolutions || []).filter((x) => x.error)
    if (r.error) toast.warning('服务器域名' + r.error)
    else if (errs.length) toast.warning(errs.length + ' 个频道域名解析失败')
    else toast.success(r.resolutions?.length ? '已解析 ' + r.resolutions.length + ' 个域名，对外 IP ' + (r.ip || '—') : '没有需要解析的域名，对外 IP ' + (r.ip || '—'))
    load()
  } finally {
    resolving.value = false
  }
}
async function copy(v) {
  if (v && (await copyText(String(v)))) toast.success('已复制')
}

// ---------------- 编辑 ----------------
const MODE_OPTIONS = [
  { value: 'fixed', label: '固定 IP', icon: 'server', desc: '公网或内网的固定 IPv4，客户端直接连接这个地址' },
  { value: 'ddns', label: 'DDNS 域名', icon: 'globe', desc: '动态域名，服务端每 60 秒解析为 IPv4 下发给客户端' },
]
const f = reactive({ open: false, saving: false, serverName: '', mode: 'fixed', value: '', webPort: 8080, webUrl: '', formError: '' })
const err = reactive({ serverName: '', value: '', webPort: '', webUrl: '' })
function openEdit() {
  const v = s.value
  if (!v) return
  Object.assign(f, { open: true, saving: false, serverName: v.serverName || '', mode: v.publicHostMode || 'fixed', value: v.publicHostValue || '', webPort: v.webPort ?? 8080, webUrl: v.webUrl || '', formError: '' })
  Object.keys(err).forEach((k) => (err[k] = ''))
}
const derived = computed(() => (checkHost(f.mode, f.value) ? '' : deriveWebUrl(f.value, f.webPort)))
function validate() {
  const name = f.serverName.trim()
  err.serverName = !name ? '请输入服务器名称' : name.length > 64 ? '不超过 64 个字符' : ''
  err.value = checkHost(f.mode, f.value)
  err.webPort = checkPort(f.webPort)
  err.webUrl = checkWebUrl(f.webUrl)
  return !Object.values(err).some(Boolean)
}
async function save() {
  f.formError = ''
  if (!validate()) return
  const v = s.value
  const body = {}
  if (f.serverName.trim() !== v.serverName) body.serverName = f.serverName.trim()
  if (f.mode !== v.publicHostMode) body.publicHostMode = f.mode
  if (f.value.trim() !== v.publicHostValue) body.publicHostValue = f.value.trim()
  if (f.webPort !== v.webPort) body.webPort = f.webPort
  const url = f.webUrl.trim().replace(/\/+$/, '')
  if (url !== (v.webUrl || '')) body.webUrl = url
  if (!Object.keys(body).length) { f.open = false; toast.info('没有修改'); return }
  const addrChanged = body.publicHostMode !== undefined || body.publicHostValue !== undefined
  const webChanged = addrChanged || body.webPort !== undefined || body.webUrl !== undefined
  const lines = []
  if (addrChanged) lines.push('· 对外地址改为「' + HOST_MODES[f.mode] + '：' + f.value.trim() + '」，网关下发的频道 IP 与登录器启动参数立即使用新地址；已在线的玩家不受影响，下次登录时生效。')
  if (webChanged) lines.push('· 对外 Web 地址为 ' + (url || derived.value) + '，门户下载的补丁包（server.ini / launcher.ini）与 MCP 端点同步更新；已安装的登录器仍使用 launcher.ini 中的旧地址。')
  if (body.serverName !== undefined) lines.push('· 服务器名称在门户、登录器和新下载的补丁包中显示为「' + body.serverName + '」。')
  if (!(await confirm({ title: '保存服务器设置', message: '保存后立即生效：\n' + lines.join('\n'), confirmText: '保存并生效' }))) return
  f.saving = true
  try {
    const r = await serverApi.saveSettings(body)
    s.value = r
    f.open = false
    toast.success('服务器设置已保存：客户端下次登录生效，补丁包地址已同步更新', 4000)
    if (r.ddns?.error) toast.warning('域名' + r.ddns.error, 6000)
    load()
  } catch (e) {
    f.formError = e.message
  } finally {
    f.saving = false
  }
}
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">服务器配置</div>
      <div class="page-desc">服务器名称、对外地址与对外 Web 地址保存在数据库中，修改后立即生效，无需重启。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton>
      <UiButton type="primary" icon="edit" :disabled="!s" @click="openEdit">编辑设置</UiButton>
    </div>
  </div>

  <div v-if="!s && loading" class="ui-card" style="padding: 60px; text-align: center"><UiSpinner text="正在加载…" /></div>
  <div v-else-if="!s && error" class="notice notice--danger"><UiIcon name="alert" :size="16" /><span>服务器设置加载失败：{{ error }}</span></div>
  <template v-else-if="s">
    <div class="srv-hero ui-card">
      <div class="srv-hero__icon"><UiIcon name="server" :size="26" /></div>
      <div class="srv-hero__main">
        <div class="srv-hero__name">{{ s.serverName }}</div>
        <div class="srv-hero__meta">
          <UiTag :type="isDdns ? 'info' : 'primary'" size="sm">{{ HOST_MODES[s.publicHostMode] || s.publicHostMode }}</UiTag>
          <span class="mono">{{ s.publicHostValue }}</span>
          <span class="muted">→</span>
          <span class="mono" :class="{ 'danger-text': !s.publicIp }">{{ s.publicIp || '尚未解析成功' }}</span>
        </div>
      </div>
      <div class="srv-hero__web">
        <span class="muted small">对外 Web 地址</span>
        <a class="mono" :href="s.effectiveWebUrl" target="_blank" rel="noopener">{{ s.effectiveWebUrl }}</a>
        <span class="small muted">{{ s.webUrl ? '手动设置' : '自动推导（留空时 = http://对外地址:Web 端口）' }}</span>
      </div>
    </div>

    <div class="grid srv-grid mt-16">
      <UiCard title="当前设置" icon="settings">
        <template #extra><UiButton size="sm" type="text" icon="edit" @click="openEdit">编辑</UiButton></template>
        <table class="kv-table srv-kv">
          <tbody>
            <tr><th>服务器名称</th><td>{{ s.serverName }}</td></tr>
            <tr><th>对外地址模式</th><td>{{ HOST_MODES[s.publicHostMode] || s.publicHostMode }}</td></tr>
            <tr><th>对外地址</th><td><span class="mono">{{ s.publicHostValue }}</span> <button type="button" class="ui-link-btn" @click="copy(s.publicHostValue)">复制</button></td></tr>
            <tr><th>对外 IPv4</th><td class="mono">
              <span v-if="s.publicIp">{{ s.publicIp }}</span><span v-else class="danger-text">尚未解析成功，客户端无法连接</span>
            </td></tr>
            <tr><th>Web 端口</th><td><span class="mono">{{ s.webPort }}</span> <span class="muted small">（只用于拼接默认 Web 地址）</span></td></tr>
            <tr><th>对外 Web 地址</th><td>
              <span v-if="s.webUrl" class="mono">{{ s.webUrl }}</span>
              <span v-else><span class="muted">留空，自动：</span><span class="mono">{{ s.effectiveWebUrl }}</span></span>
            </td></tr>
            <tr><th>最后修改</th><td>{{ s.updatedBy || '—' }} <span class="muted">· {{ fmtTime(s.updatedAt) }}</span></td></tr>
          </tbody>
        </table>
      </UiCard>

      <UiCard title="DDNS 状态" icon="globe">
        <template #extra>
          <UiButton size="sm" icon="refresh" :loading="resolving" @click="resolveNow">立即解析</UiButton>
        </template>
        <template v-if="isDdns && s.ddns">
          <div class="srv-ddns" :class="{ 'is-error': s.ddns.error }">
            <div class="srv-ddns__host mono">{{ s.ddns.host }}</div>
            <div class="srv-ddns__ip">
              <UiIcon name="arrowRight" :size="14" class="muted" />
              <b class="mono">{{ s.ddns.ip || '—' }}</b>
              <UiTag v-if="s.ddns.error" type="danger" size="sm">解析失败</UiTag>
              <UiTag v-else-if="s.ddns.ip" type="success" size="sm">正常</UiTag>
            </div>
          </div>
          <table class="kv-table mt-8">
            <tbody>
              <tr><th>上次成功解析</th><td>{{ s.ddns.resolvedAt ? fmtTime(s.ddns.resolvedAt) + '（' + fmtAgo(s.ddns.resolvedAt) + '）' : '从未成功' }}</td></tr>
              <tr v-if="s.ddns.error"><th>错误</th><td class="danger-text">{{ s.ddns.error }}<div class="muted small">{{ fmtTime(s.ddns.errorAt) }}{{ s.ddns.ip ? '，继续使用上次结果 ' + s.ddns.ip : '' }}</div></td></tr>
            </tbody>
          </table>
        </template>
        <div v-else-if="isDdns" class="muted">域名尚未解析，点击「立即解析」。</div>
        <div v-else class="srv-ddns-off">
          <UiIcon name="checkCircle" :size="18" class="success-text" />
          <div>
            <div>当前为固定 IP 模式，不需要域名解析。</div>
            <div class="muted small mt-8">切换到 DDNS 后，服务端每 60 秒把域名解析为 IPv4，解析失败时沿用上次结果并在实时日志中告警。</div>
          </div>
        </div>
        <div v-if="ddnsChannels.length" class="mt-12">
          <div class="form-section">频道地址覆盖（DDNS）</div>
          <div v-for="c in ddnsChannels" :key="c.id" class="srv-chan-dns">
            <span class="mono">#{{ c.id }}</span><span>{{ c.name }}</span><span class="mono muted">{{ c.hostValue }}</span>
            <span class="mono right" :class="{ 'danger-text': !c.host }">{{ c.host || '未解析' }}</span>
          </div>
        </div>
        <div class="muted small mt-12">「立即解析」会同时解析服务器与各频道用到的全部域名。Java 自带约 30 秒 DNS 缓存，记录变化后最多约 90 秒生效。</div>
      </UiCard>

      <UiCard title="地址用途" icon="link" desc="以下位置使用当前设置">
        <table class="mini-table srv-usage">
          <thead><tr><th>用途</th><th>当前值</th></tr></thead>
          <tbody>
            <tr v-for="u in usages" :key="u.k">
              <td><div>{{ u.k }}</div><div class="muted small">{{ u.d }}</div></td>
              <td class="mono"><span v-if="u.v" class="copyable" title="点击复制" @click="copy(u.v)">{{ u.v }}</span><span v-else class="danger-text">—</span></td>
            </tr>
          </tbody>
        </table>
        <div class="flex gap-8 mt-12">
          <UiButton size="sm" icon="radio" @click="router.push('/admin/channels')">频道管理</UiButton>
          <UiButton size="sm" icon="bot" @click="router.push('/admin/mcp')">MCP 接入</UiButton>
        </div>
      </UiCard>

      <UiCard title="启动参数" icon="lock" desc="application.yml">
        <table class="mini-table">
          <thead><tr><th>项目</th><th>当前值</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in readonlyRows" :key="r.k">
              <td><div>{{ r.k }}</div><div class="muted small mono">{{ r.key }}</div></td>
              <td class="mono">{{ r.v ?? '—' }}</td>
              <td class="is-right"><UiTag size="sm" type="warning">需重启</UiTag></td>
            </tr>
          </tbody>
        </table>
        <div class="muted small mt-12">{{ ro.note || '以上项目在 application.yml 中配置，修改后重启生效' }}。控制台不能修改这些项目。</div>
      </UiCard>
    </div>
  </template>

  <UiDialog v-model:open="f.open" title="编辑服务器设置" width="640px">
    <UiFormItem label="服务器名称" required :error="err.serverName" hint="在门户、登录器与补丁包 server.ini 中显示">
      <UiInput v-model="f.serverName" maxlength="64" :invalid="!!err.serverName" />
    </UiFormItem>
    <UiFormItem label="对外地址模式" required>
      <UiRadioCards v-model="f.mode" :options="MODE_OPTIONS" />
    </UiFormItem>
    <UiFormItem :label="f.mode === 'ddns' ? '域名' : 'IPv4 地址'" required :error="err.value"
      :hint="f.mode === 'ddns' ? '例如 dnf.example.com；保存后立即解析一次' : '例如 192.168.1.10（局域网）或公网 IP；给外网玩家请填写公网地址'">
      <UiInput v-model="f.value" mono :placeholder="f.mode === 'ddns' ? 'dnf.example.com' : '192.168.1.10'" :invalid="!!err.value" @blur="err.value = checkHost(f.mode, f.value)" />
    </UiFormItem>
    <div class="form-grid form-grid--2">
      <UiFormItem label="Web 端口" required :error="err.webPort" hint="仅用于拼接默认 Web 地址，不改监听端口">
        <UiInput v-model="f.webPort" number type="number" min="1" max="65535" :invalid="!!err.webPort" />
      </UiFormItem>
      <UiFormItem label="对外 Web 地址" :error="err.webUrl" :hint="'留空时自动为 ' + (derived || 'http://对外地址:端口')">
        <UiInput v-model="f.webUrl" mono clearable :placeholder="derived || 'http://dnf.example.com:8080'" :invalid="!!err.webUrl" />
      </UiFormItem>
    </div>
    <div class="notice notice--info">
      <UiIcon name="info" :size="16" />
      <div>保存后立即生效：网关下发的频道 IP、登录器启动参数使用新的对外地址（已在线的玩家下次登录生效）；门户下载的补丁包 <code>server.ini</code> 与 MCP 端点使用新的对外 Web 地址。使用反向代理或 HTTPS 时请填写完整的对外 Web 地址。</div>
    </div>
    <div v-if="f.formError" class="notice notice--danger mt-12"><UiIcon name="alert" :size="16" /><span>{{ f.formError }}</span></div>
    <template #footer>
      <UiButton @click="f.open = false">取消</UiButton>
      <UiButton type="primary" :loading="f.saving" @click="save">保存</UiButton>
    </template>
  </UiDialog>
</template>
