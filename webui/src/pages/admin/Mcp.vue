<script setup vapor>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { mcpApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtTime, fmtAgo, fmtDate, copyText } from '../../utils/format.js'
import { groupTools, toolKind, CONFIRM_TOOLS } from './mcp/tools.js'
import UiCard from '../../components/UiCard.vue'
import UiButton from '../../components/UiButton.vue'
import UiTag from '../../components/UiTag.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiTabs from '../../components/UiTabs.vue'
import UiTable from '../../components/UiTable.vue'
import UiInput from '../../components/UiInput.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiRadioCards from '../../components/UiRadioCards.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import CodeBlock from '../../components/CodeBlock.vue'

const TAB_KEYS = ['tokens', 'config', 'tools', 'resources', 'skill']
const tab = ref(TAB_KEYS.includes(router.current.query.tab) ? router.current.query.tab : 'tokens')
watch(tab, (t) => router.setQuery({ tab: t === 'tokens' ? null : t }))

const info = ref(null)
const infoError = ref('')
const tokens = ref([])
const tokensLoading = ref(false)

async function loadInfo() {
  try {
    info.value = await mcpApi.info()
    infoError.value = ''
  } catch (e) {
    infoError.value = e.message
  }
}
async function loadTokens() {
  tokensLoading.value = true
  try {
    tokens.value = await mcpApi.tokens()
  } catch {
    // 已提示
  } finally {
    tokensLoading.value = false
  }
}
onMounted(() => { loadInfo(); loadTokens() })

const toolStats = computed(() => {
  const l = info.value?.tools || []
  return { total: l.length, read: l.filter((t) => toolKind(t) === 'read').length, write: l.filter((t) => toolKind(t) === 'write').length, danger: l.filter((t) => toolKind(t) === 'danger').length, confirm: l.filter((t) => CONFIRM_TOOLS.has(t.name)).length }
})
const tabs = computed(() => [
  { key: 'tokens', label: '访问令牌', icon: 'key', badge: tokens.value.length || null },
  { key: 'config', label: '客户端配置', icon: 'terminal' },
  { key: 'tools', label: '工具清单', icon: 'wrench', badge: toolStats.value.total || null },
  { key: 'resources', label: '资源与提示词', icon: 'book' },
  { key: 'skill', label: 'Agent Skill', icon: 'sparkles' },
])
async function copy(v, msg = '已复制') {
  if (v && (await copyText(v))) toast.success(msg)
}
const skillUrl = computed(() => {
  const ep = info.value?.endpoint || ''
  return (ep ? ep.replace(/\/mcp$/, '') : location.origin) + (info.value?.skillDownload || '/download/agent-skill.zip')
})

// ---------------- 令牌 ----------------
const KINDS = { read: { label: '只读', type: 'success' }, write: { label: '写', type: 'warning' }, danger: { label: '危险', type: 'danger' } }
const PERM_OPTIONS = [
  { value: 'readonly', label: '只读 readonly', icon: 'eye', desc: '只能调用只读工具（含只读 SQL），在控制器中等同 GM。适合日常巡检与排查' },
  { value: 'full', label: '完全 full', icon: 'zap', tone: 'danger', desc: '可调用全部 89 个工具，等同超级管理员。建议设置有效期' },
]
const EXPIRE_PRESETS = [{ label: '7 天', v: 7 }, { label: '30 天', v: 30 }, { label: '90 天', v: 90 }, { label: '1 年', v: 365 }, { label: '永不过期', v: null }]
const NAME_RE = /^[\p{L}\p{N}_.-]{1,28}$/u
const c = reactive({ open: false, name: '', permission: 'readonly', expires: 30, custom: null, saving: false, error: '', nameError: '' })
function openCreate() {
  Object.assign(c, { open: true, name: '', permission: 'readonly', expires: 30, custom: null, saving: false, error: '', nameError: '' })
}
async function create() {
  const name = c.name.trim()
  c.nameError = !name ? '请输入令牌名称' : !NAME_RE.test(name) ? '1~28 个字符，只能包含字母、数字、汉字、下划线、点、横线' : tokens.value.some((t) => t.name === name) ? '名称已存在' : ''
  const days = c.expires === 'custom' ? c.custom : c.expires
  c.error = c.expires === 'custom' && (!Number.isInteger(days) || days < 1 || days > 3650) ? '有效天数需为 1~3650' : ''
  if (c.nameError || c.error) return
  c.saving = true
  try {
    const r = await mcpApi.createToken({ name, permission: c.permission, expiresDays: days ?? null })
    c.open = false
    Object.assign(reveal, { open: true, token: r.token, name: r.name, permission: r.permission, expiresAt: r.expiresAt, copied: false })
    loadTokens()
  } catch (e) {
    c.error = e.message
  } finally {
    c.saving = false
  }
}
const reveal = reactive({ open: false, token: '', name: '', permission: '', expiresAt: null, copied: false })
async function copyToken() {
  if (await copyText(reveal.token)) {
    reveal.copied = true
    toast.success('令牌已复制，请妥善保存')
  }
}
async function closeReveal() {
  if (!reveal.copied && !(await confirm({ title: '确认已保存令牌', message: '关闭后将无法再次查看这个令牌的明文（库中只保存哈希）。确定已经复制保存了吗？', confirmText: '已保存，关闭' }))) return
  reveal.open = false
  reveal.token = ''
}
const busy = reactive({})
async function toggle(t, v) {
  busy[t.id] = true
  try {
    await mcpApi.setEnabled(t.id, v)
    toast.success(v ? `令牌「${t.name}」已启用` : `令牌「${t.name}」已停用，下一个请求起返回 401`)
  } finally {
    delete busy[t.id]
    loadTokens()
  }
}
async function remove(t) {
  if (!(await confirm({ title: '删除令牌', danger: true, message: `删除令牌「${t.name}」（${t.prefix}）？使用它的 MCP 客户端会立即无法访问，此操作不可恢复。\n审计日志中 mcp:${t.name} 的记录会保留。`, confirmText: '删除' }))) return
  await mcpApi.removeToken(t.id)
  toast.success('令牌已删除')
  loadTokens()
}
const columns = [
  { key: 'name', title: '名称', minWidth: '150px' },
  { key: 'prefix', title: '前缀', width: '150px' },
  { key: 'permission', title: '权限', width: '90px' },
  { key: 'createdBy', title: '创建', width: '150px' },
  { key: 'lastUsedAt', title: '最后使用', width: '150px' },
  { key: 'expiresAt', title: '有效期', width: '120px' },
  { key: 'enabled', title: '启用', width: '70px' },
  { key: 'actions', title: '', width: '64px', align: 'right' },
]

// ---------------- 客户端配置 ----------------
const tokenInput = ref('')
const fill = (s) => (tokenInput.value.trim() ? String(s || '').replaceAll('<token>', tokenInput.value.trim()) : String(s || ''))
const ex = computed(() => info.value?.clientConfigExamples || {})
const curl = computed(() => {
  const ep = info.value?.endpoint || 'http://127.0.0.1:8080/mcp'
  const tk = tokenInput.value.trim() || '<token>'
  return `URL=${ep}; TOKEN=${tk}
# 1. 握手，记下响应头 Mcp-Session-Id
curl -si $URL -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
SID=<上一步的 Mcp-Session-Id>
# 2. 通知已初始化
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
# 3. 调用工具
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"server_status","arguments":{}}}'`
})
const revealClaude = computed(() => String(ex.value.claudeCode || '').replaceAll('<token>', reveal.token))
const revealGeneric = computed(() => String(ex.value.generic || '').replaceAll('<token>', reveal.token))

// ---------------- 工具清单 ----------------
const toolQ = ref('')
const toolKindFilter = ref('all')
const groups = computed(() => {
  const k = toolQ.value.trim().toLowerCase()
  const list = (info.value?.tools || []).filter((t) => {
    if (toolKindFilter.value === 'confirm') { if (!CONFIRM_TOOLS.has(t.name)) return false } else if (toolKindFilter.value !== 'all' && toolKind(t) !== toolKindFilter.value) return false
    return !k || t.name.toLowerCase().includes(k) || (t.title || '').toLowerCase().includes(k) || (t.description || '').toLowerCase().includes(k)
  })
  return groupTools(list)
})
const shownTools = computed(() => groups.value.reduce((a, g) => a + g.items.length, 0))
const openTool = ref('')
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">MCP / Agent</div>
      <div class="page-desc">内置 MCP（Model Context Protocol）服务，豆包、Workbuddy、Claude Code、Cursor 等 AI Agent 用令牌接入后即可直接用自然语言管理整个服务器与 GM 操作。所有写操作以 <code>mcp:</code>+令牌名 记入审计日志。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="book" @click="router.push('/docs/mcp')">接入文档</UiButton>
      <UiButton type="primary" icon="plus" @click="tab = 'tokens'; openCreate()">创建令牌</UiButton>
    </div>
  </div>

  <div v-if="infoError" class="notice notice--danger mb-16"><UiIcon name="alert" :size="16" /><span>接入信息加载失败：{{ infoError }}</span></div>
  <div class="mcp-hero ui-card">
    <div class="mcp-hero__main">
      <span class="mcp-hero__label">MCP 端点</span>
      <div class="mcp-hero__ep">
        <code class="mono">{{ info?.endpoint || '加载中…' }}</code>
        <UiButton size="sm" icon="copy" :disabled="!info" @click="copy(info.endpoint, '端点已复制')">复制</UiButton>
      </div>
      <span class="muted small">由「服务器配置」的对外 Web 地址拼接 /mcp。公网访问请在前面加 HTTPS 反向代理并把对外 Web 地址设为 https://…</span>
    </div>
    <div class="mcp-hero__facts">
      <div><span>协议版本</span><b class="mono">{{ info?.protocolVersion || '—' }}</b><small v-if="info?.supportedProtocolVersions">兼容 {{ info.supportedProtocolVersions.filter((v) => v !== info.protocolVersion).join('、') }}</small></div>
      <div><span>传输</span><b class="mono">{{ info?.transport || '—' }}</b><small>POST /mcp · JSON-RPC 2.0</small></div>
      <div><span>服务</span><b class="mono">{{ info ? info.serverName + ' ' + info.serverVersion : '—' }}</b><small>tools · resources · prompts</small></div>
      <div><span>工具</span><b>{{ toolStats.total }}</b><small><span class="success-text">只读 {{ toolStats.read }}</span> · <span class="warning-text">写 {{ toolStats.write }}</span> · <span class="danger-text">危险 {{ toolStats.danger }}</span></small></div>
    </div>
  </div>

  <div class="mcp-tabs mt-16"><UiTabs v-model="tab" :tabs="tabs" /></div>

  <!-- 令牌 -->
  <div v-if="tab === 'tokens'" class="mcp-pane">
    <UiCard flush>
      <template #header>访问令牌<span class="ui-card__desc">令牌明文只在创建时显示一次，库中只保存 SHA-256；停用或删除立即生效</span></template>
      <template #extra>
        <UiButton size="sm" icon="refresh" :loading="tokensLoading" @click="loadTokens">刷新</UiButton>
        <UiButton size="sm" type="primary" icon="plus" @click="openCreate">创建令牌</UiButton>
      </template>
      <UiTable :columns="columns" :data="tokens" :loading="tokensLoading" row-key="id" empty-text="还没有 MCP 令牌" :row-class="(r) => (!r.enabled || r.expired ? 'is-muted' : '')">
        <template #cell-name="{ row }"><span class="cell-main"><UiIcon name="key" :size="14" class="muted" /><b>{{ row.name }}</b></span></template>
        <template #cell-prefix="{ row }"><span class="mono small">{{ row.prefix }}</span></template>
        <template #cell-permission="{ row }"><UiTag size="sm" :type="row.permission === 'full' ? 'danger' : 'success'">{{ row.permission === 'full' ? '完全' : '只读' }}</UiTag></template>
        <template #cell-createdBy="{ row }"><span class="cell-stack"><span>{{ row.createdBy || '—' }}</span><span class="cell-sub">{{ fmtTime(row.createdAt, false) }}</span></span></template>
        <template #cell-lastUsedAt="{ row }">
          <span v-if="row.lastUsedAt" class="cell-stack" :title="fmtTime(row.lastUsedAt)"><span>{{ fmtAgo(row.lastUsedAt) }}</span><span class="cell-sub mono">{{ row.lastUsedIp || '' }}</span></span>
          <span v-else class="muted">从未使用</span>
        </template>
        <template #cell-expiresAt="{ row }">
          <UiTag v-if="row.expired" size="sm" type="danger">已过期</UiTag>
          <span v-else-if="row.expiresAt" :title="fmtTime(row.expiresAt)">{{ fmtDate(row.expiresAt) }}</span>
          <span v-else class="muted">永不过期</span>
        </template>
        <template #cell-enabled="{ row }"><UiSwitch :model-value="row.enabled" size="sm" :loading="!!busy[row.id]" @change="(v) => toggle(row, v)" /></template>
        <template #cell-actions="{ row }"><UiButton size="sm" type="ghost" square icon="trash" title="删除" @click="remove(row)" /></template>
      </UiTable>
    </UiCard>
    <div class="grid grid-3 mt-16 mcp-tips">
      <div class="mcp-tip"><UiIcon name="eye" :size="18" /><div><b>按需发令牌</b><span>日常巡检、排查用 readonly；只有需要改动时才发 full，并设置有效期。每个人 / 每个 Agent 一个令牌，名称写清用途。</span></div></div>
      <div class="mcp-tip"><UiIcon name="lock" :size="18" /><div><b>readonly 也能读敏感数据</b><span><code>db_query</code> 能读到密码哈希、令牌哈希等字段，不要把令牌发给不可信的人。</span></div></div>
      <div class="mcp-tip"><UiIcon name="shield" :size="18" /><div><b>令牌泄露</b><span>立即停用或删除（下一个请求就会 401），再到审计日志搜索 <code>mcp:</code>+令牌名 核查它做过什么。</span></div></div>
    </div>
  </div>

  <!-- 客户端配置 -->
  <div v-else-if="tab === 'config'" class="mcp-pane">
    <div class="mcp-token-fill ui-card">
      <UiIcon name="key" :size="16" class="muted" />
      <span>把令牌填进下面的配置：</span>
      <UiInput v-model="tokenInput" size="sm" mono clearable type="password" placeholder="粘贴 dnfmcp_… 令牌（只在本页使用，不会保存或发送）" style="max-width: 460px" />
      <span class="muted small">留空时保留占位符 <code>&lt;token&gt;</code></span>
    </div>
    <div class="grid grid-2 mt-16">
      <UiCard title="Claude Code" icon="terminal" desc="命令行一键添加">
        <CodeBlock :code="fill(ex.claudeCode)" label="bash / PowerShell" wrap />
        <div class="muted small mt-8">添加后在 Claude Code 中输入 <code>/mcp</code> 查看连接状态。配合下方「Agent Skill」使用效果更好。</div>
      </UiCard>
      <UiCard title="Cursor" icon="code" desc="~/.cursor/mcp.json 或项目 .cursor/mcp.json">
        <CodeBlock :code="fill(ex.cursor)" label="mcp.json" />
      </UiCard>
      <UiCard title="豆包 / Workbuddy / 通用（Streamable HTTP）" icon="plug" desc="豆包桌面端、Workbuddy、VS Code、Claude Desktop 等">
        <CodeBlock :code="fill(ex.generic)" label="json" />
        <div class="muted small mt-8">只支持 stdio 的客户端可以用 <code>npx mcp-remote {{ info?.endpoint || '…/mcp' }} --header "Authorization: Bearer …"</code> 之类的桥接工具。</div>
      </UiCard>
      <UiCard title="用 curl 测试" icon="activity" desc="握手 → 通知 → 调用工具">
        <CodeBlock :code="curl" label="bash" />
      </UiCard>
    </div>
    <div class="notice notice--info mt-16"><UiIcon name="info" :size="16" />
      <span>请求头必须带 <code>Authorization: Bearer &lt;令牌&gt;</code>；<code>initialize</code> 响应头返回的 <code>Mcp-Session-Id</code> 之后每个请求都要带上。带 <code>Origin</code> 头的请求只接受本机或与对外 Web 地址同主机的来源（防 DNS 重绑定），命令行与 IDE 客户端不受影响。</span>
    </div>
  </div>

  <!-- 工具清单 -->
  <div v-else-if="tab === 'tools'" class="mcp-pane">
    <div class="mcp-toolbar">
      <UiInput v-model="toolQ" icon="search" clearable placeholder="搜索工具名、标题或说明" style="max-width: 360px" />
      <div class="flex gap-4 wrap">
        <button v-for="k in [['all', '全部', toolStats.total], ['read', '只读', toolStats.read], ['write', '写', toolStats.write], ['danger', '危险', toolStats.danger], ['confirm', '需 confirm', toolStats.confirm]]" :key="k[0]"
          type="button" class="chip" :class="{ 'is-active': toolKindFilter === k[0] }" @click="toolKindFilter = k[0]">{{ k[1] }} <span class="chip__count">{{ k[2] }}</span></button>
      </div>
      <span class="muted small right">显示 {{ shownTools }} / {{ toolStats.total }} 个 · readonly 令牌只能看到并调用「只读」工具</span>
    </div>
    <div v-if="!info" class="center" style="padding: 40px"><UiSpinner text="加载中…" /></div>
    <UiEmpty v-else-if="!groups.length" icon="search" text="没有匹配的工具" />
    <div v-for="g in groups" :key="g.key" class="mcp-group">
      <div class="mcp-group__head"><UiIcon :name="g.icon" :size="15" /><b>{{ g.label }}</b><span class="muted small">{{ g.items.length }} 个</span></div>
      <div class="mcp-tools">
        <div v-for="t in g.items" :key="t.name" class="mcp-tool" :class="['is-' + toolKind(t), { 'is-open': openTool === t.name }]" @click="openTool = openTool === t.name ? '' : t.name">
          <div class="mcp-tool__top">
            <code class="mcp-tool__name">{{ t.name }}</code>
            <span class="mcp-tool__title">{{ t.title }}</span>
            <span class="mcp-tool__tags">
              <UiTag size="sm" :type="KINDS[toolKind(t)].type">{{ KINDS[toolKind(t)].label }}</UiTag>
              <UiTag v-if="t.confirm" size="sm" type="danger" plain title="参数必须带 confirm: true">confirm</UiTag>
            </span>
          </div>
          <div class="mcp-tool__desc" :class="{ ellipsis: openTool !== t.name }">{{ t.description }}</div>
        </div>
      </div>
    </div>
  </div>

  <!-- 资源与提示词 -->
  <div v-else-if="tab === 'resources'" class="mcp-pane grid grid-2">
    <UiCard title="资源" icon="book" :desc="(info?.resources?.length || 0) + ' 个 + ' + (info?.resourceTemplates?.length || 0) + ' 个模板'">
      <div class="mcp-res">
        <div v-for="r in info?.resources || []" :key="r.uri" class="mcp-res__item">
          <div class="flex gap-8"><code class="mono">{{ r.uri }}</code><span class="muted small right">{{ r.mimeType }}</span></div>
          <div class="small"><b>{{ r.title }}</b> <span class="muted">{{ r.description }}</span></div>
        </div>
        <div class="form-section mt-12">资源模板</div>
        <div v-for="r in info?.resourceTemplates || []" :key="r.uriTemplate" class="mcp-res__item">
          <div class="flex gap-8"><code class="mono">{{ r.uriTemplate }}</code><span class="muted small right">{{ r.mimeType }}</span></div>
          <div class="small"><b>{{ r.title }}</b> <span class="muted">{{ r.description }}</span></div>
        </div>
      </div>
    </UiCard>
    <UiCard title="提示词" icon="message" :desc="(info?.prompts?.length || 0) + ' 个'">
      <div v-for="p in info?.prompts || []" :key="p.name" class="mcp-prompt">
        <div class="flex gap-8"><code class="mono">{{ p.name }}</code><b>{{ p.title }}</b></div>
        <div class="muted small">{{ p.description }}</div>
        <div v-if="p.arguments?.length" class="mcp-prompt__args">
          <span v-for="a in p.arguments" :key="a.name" class="mcp-arg" :title="a.description"><code>{{ a.name }}</code><i v-if="a.required">必填</i> {{ a.description }}</span>
        </div>
        <div v-else class="muted small">无参数</div>
      </div>
    </UiCard>
  </div>

  <!-- Agent Skill -->
  <div v-else class="mcp-pane mcp-skill">
    <div class="mcp-skill__hero ui-card">
      <div class="mcp-skill__icon"><UiIcon name="sparkles" :size="28" /></div>
      <div class="flex-1">
        <div class="mcp-skill__title">dnf60-server-admin</div>
        <div class="muted">配套的 Agent Skill：操作守则（先读后写、踢人操作先征得同意、SQL 先预览…）与标准工作流（排查登录、补发物品、新增协议、改 PVF 并应用、换 IP、处理未实现协议），以及全部工具的参数说明。</div>
      </div>
      <a class="ui-btn ui-btn--primary ui-btn--md" :href="info?.skillDownload || '/download/agent-skill.zip'" download><UiIcon name="download" :size="15" /><span class="ui-btn__text">下载 agent-skill.zip</span></a>
    </div>
    <div class="grid grid-2 mt-16">
      <UiCard title="安装" icon="folder">
        <ol class="mcp-steps">
          <li>下载并解压 <code>agent-skill.zip</code>，得到 <code>dnf60-server-admin/</code> 目录（含 <code>SKILL.md</code>、<code>references/</code>、<code>scripts/</code>）。</li>
          <li>放到个人技能目录 <code>~/.claude/skills/</code>（所有项目可用），或项目的 <code>.claude/skills/</code>（随仓库共享）。</li>
          <li>按「客户端配置」添加 MCP 服务 <code>dnf60</code>，重启 Claude Code。技能在你提到这台 DNF 服务器的运维任务时自动启用。</li>
        </ol>
        <CodeBlock label="Windows PowerShell" :code="`Invoke-WebRequest ${skillUrl} -OutFile agent-skill.zip\nExpand-Archive agent-skill.zip -DestinationPath $env:USERPROFILE\\.claude\\skills -Force`" />
        <CodeBlock class="mt-8" label="macOS / Linux" :code="`curl -fsSLo /tmp/agent-skill.zip ${skillUrl}\nmkdir -p ~/.claude/skills && unzip -o /tmp/agent-skill.zip -d ~/.claude/skills`" />
        <div class="muted small mt-8">解压后应为 <code>~/.claude/skills/dnf60-server-admin/SKILL.md</code>。没有安装技能的客户端也能通过 MCP 资源 <code>dnf://skill/SKILL.md</code> 读到同样的守则。</div>
      </UiCard>
      <UiCard title="使用示例" icon="message">
        <div class="mcp-chat">
          <div class="mcp-chat__u">玩家 xiaoming 说登录器提示「账号或密码错误」，帮我查一下。</div>
          <div class="mcp-chat__a">调用 <code>get_account</code>、<code>list_channels</code>、<code>get_logs keyword=xiaoming</code> 只读排查，给出结论与证据：例如账号被封禁及封禁人、票据过期或频道对外 IP 不对，并给出修复建议，等你确认后再动手。</div>
          <div class="mcp-chat__u">给角色「剑魂小明」补发 10 瓶 HP 药剂。</div>
          <div class="mcp-chat__a"><code>list_characters</code> → <code>pvf_search_items</code> 确认物品编号 → 向你确认角色、物品、数量 → <code>give_item</code>（在线直接入包，离线进 GM 邮件）→ 复核。</div>
          <div class="mcp-chat__u">把物品 27000 的需求等级改成 30，晚上 2 点应用。</div>
          <div class="mcp-chat__a"><code>pvf_read</code> → <code>pvf_write</code> 保存为待应用 → 把 <code>pvf_pending_diff</code> 给你审阅 → 到时间查看在线人数，经你同意后 <code>pvf_apply confirm=true</code> 并轮询进度。</div>
        </div>
      </UiCard>
    </div>
    <div class="notice notice--warning mt-16"><UiIcon name="alert" :size="16" />
      <span>高风险工具（<code>pvf_apply</code>、<code>pvf_restore_backup</code>、停止 / 重启 / 删除频道、<code>delete_account</code>、<code>db_execute</code> 等）要求参数 <code>confirm: true</code>。建议在 Agent 客户端开启「每次调用前确认」，不要对写工具设置自动批准。</span>
    </div>
  </div>

  <!-- 创建令牌 -->
  <UiDialog v-model:open="c.open" title="创建 MCP 令牌" width="600px">
    <UiFormItem label="名称" required :error="c.nameError" hint="写清用途，例如 claude-巡检；审计日志中的操作人为 mcp:名称">
      <UiInput v-model="c.name" maxlength="28" autofocus placeholder="1~28 个字符：字母、数字、汉字、_ . -" :invalid="!!c.nameError" @enter="create" />
    </UiFormItem>
    <UiFormItem label="权限" required>
      <UiRadioCards v-model="c.permission" :options="PERM_OPTIONS" />
    </UiFormItem>
    <UiFormItem label="有效期">
      <div class="flex wrap gap-4">
        <button v-for="p in EXPIRE_PRESETS" :key="String(p.v)" type="button" class="chip" :class="{ 'is-active': c.expires === p.v }" @click="c.expires = p.v">{{ p.label }}</button>
        <button type="button" class="chip" :class="{ 'is-active': c.expires === 'custom' }" @click="c.expires = 'custom'">自定义</button>
        <UiInput v-if="c.expires === 'custom'" v-model="c.custom" size="sm" number type="number" min="1" max="3650" placeholder="天数" style="width: 110px">
          <template #suffix>天</template>
        </UiInput>
      </div>
    </UiFormItem>
    <div v-if="c.permission === 'full'" class="notice notice--warning"><UiIcon name="alert" :size="16" /><span>full 令牌可以踢人、改库、执行任意 JS、一键应用 PVF。请只发给可信的 Agent，并设置有效期。</span></div>
    <div v-if="c.error" class="notice notice--danger mt-12"><UiIcon name="alert" :size="16" /><span>{{ c.error }}</span></div>
    <template #footer>
      <UiButton @click="c.open = false">取消</UiButton>
      <UiButton type="primary" icon="key" :loading="c.saving" @click="create">创建</UiButton>
    </template>
  </UiDialog>

  <!-- 令牌明文（只显示一次） -->
  <UiDialog :open="reveal.open" title="令牌已创建" width="640px" :closable="false">
    <div class="mcp-reveal">
      <div class="notice notice--warning"><UiIcon name="alert" :size="16" />
        <span><b>令牌只显示这一次。</b>关闭窗口后无法再次查看，请立即复制并保存到安全的地方（例如密码管理器）。遗失后只能删除并重新创建。</span>
      </div>
      <div class="mcp-reveal__meta">
        <b>{{ reveal.name }}</b>
        <UiTag size="sm" :type="reveal.permission === 'full' ? 'danger' : 'success'">{{ reveal.permission === 'full' ? '完全' : '只读' }}</UiTag>
        <span class="muted small">{{ reveal.expiresAt ? '有效期至 ' + fmtTime(reveal.expiresAt, false) : '永不过期' }}</span>
      </div>
      <div class="mcp-reveal__token">
        <code>{{ reveal.token }}</code>
        <UiButton :type="reveal.copied ? 'success' : 'primary'" :icon="reveal.copied ? 'check' : 'copy'" @click="copyToken">{{ reveal.copied ? '已复制' : '复制令牌' }}</UiButton>
      </div>
      <div class="form-section mt-16">带令牌的豆包 / Workbuddy / 通用 JSON 配置</div>
      <CodeBlock :code="revealGeneric" label="json" />
      <div class="form-section mt-12">带令牌的 Claude Code 命令</div>
      <CodeBlock :code="revealClaude" label="bash / PowerShell" wrap />
    </div>
    <template #footer>
      <UiButton type="primary" @click="closeReveal">我已保存，关闭</UiButton>
    </template>
  </UiDialog>
</template>
