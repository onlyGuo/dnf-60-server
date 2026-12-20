<script setup vapor>
import { ref, reactive, onMounted, watch } from 'vue'
import { accountApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { auth, isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { ROLES, ROLE_TYPES, roleName, fullJobName, JOB_COLORS, JOB_SHORT, checkUsername, checkPassword } from '../../utils/constants.js'
import { fmtTime, fmtAgo, fmtNum, fmtGold, debounce } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiTag from '../../components/UiTag.vue'
import UiPagination from '../../components/UiPagination.vue'
import UiDrawer from '../../components/UiDrawer.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiDropdown from '../../components/UiDropdown.vue'
import UiIcon from '../../components/UiIcon.vue'

const f = reactive({ q: router.current.query.q || '', role: null, status: null })
const page = ref(1)
const size = ref(20)
const total = ref(0)
const list = ref([])
const loading = ref(false)

const columns = [
  { key: 'id', title: 'ID', width: '64px' },
  { key: 'username', title: '账号', minWidth: '160px' },
  { key: 'role', title: '身份', width: '100px' },
  { key: 'status', title: '状态', width: '100px' },
  { key: 'cera', title: '点券 / 代币券', width: '120px', align: 'right' },
  { key: 'character_count', title: '角色', width: '72px', align: 'center' },
  { key: 'last_login_at', title: '最近登录', width: '150px' },
  { key: 'created_at', title: '注册时间', width: '140px' },
  { key: 'actions', title: '操作', width: '168px' },
]
const roleOptions = ROLES.map((n, i) => ({ label: n, value: i }))
const statusOptions = [{ label: '正常', value: 0 }, { label: '封禁', value: 1 }]

async function load() {
  loading.value = true
  try {
    const r = await accountApi.list({ q: f.q.trim(), role: f.role, status: f.status, page: page.value, size: size.value })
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

// ---------- 详情抽屉 ----------
const drawer = ref(false)
const detail = ref(null)
const detailLoading = ref(false)
async function openDetail(row) {
  drawer.value = true
  detail.value = { ...row, characters: null }
  detailLoading.value = true
  try {
    detail.value = await accountApi.get(row.id)
  } finally {
    detailLoading.value = false
  }
}
async function refreshDetail() {
  if (drawer.value && detail.value) detail.value = await accountApi.get(detail.value.id)
}

// ---------- 编辑 ----------
const edit = reactive({ open: false, id: 0, username: '', role: 0, banned: false, banReason: '', cera: 0, ceraPoint: 0, maxSlots: 8, email: '', saving: false, orig: null })
const editErr = reactive({ cera: '', ceraPoint: '', maxSlots: '', email: '', banReason: '' })
function openEdit(a) {
  Object.assign(edit, {
    open: true, id: a.id, username: a.username, role: a.role, banned: !!a.status, banReason: a.ban_reason || '', cera: Number(a.cera || 0),
    ceraPoint: Number(a.cera_point || 0), maxSlots: Number(a.max_slots || 8), email: a.email || '', saving: false, orig: a,
  })
  Object.keys(editErr).forEach((k) => (editErr[k] = ''))
}
async function saveEdit() {
  const o = edit.orig
  editErr.cera = !Number.isInteger(edit.cera) || edit.cera < 0 ? '请输入非负整数' : ''
  editErr.ceraPoint = !Number.isInteger(edit.ceraPoint) || edit.ceraPoint < 0 ? '请输入非负整数' : ''
  editErr.maxSlots = !Number.isInteger(edit.maxSlots) || edit.maxSlots < 1 || edit.maxSlots > 32 ? '范围 1~32' : ''
  editErr.email = edit.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(edit.email) ? '邮箱格式不正确' : ''
  editErr.banReason = edit.banned && !edit.banReason.trim() ? '请填写封禁原因' : ''
  if (Object.values(editErr).some(Boolean)) return
  const body = {}
  if (Number(!!o.status) !== Number(edit.banned)) body.status = edit.banned ? 1 : 0
  if ((o.ban_reason || '') !== edit.banReason) body.banReason = edit.banReason || null
  if (Number(o.cera || 0) !== edit.cera) body.cera = edit.cera
  if (Number(o.cera_point || 0) !== edit.ceraPoint) body.ceraPoint = edit.ceraPoint
  if (Number(o.max_slots || 8) !== edit.maxSlots) body.maxSlots = edit.maxSlots
  if ((o.email || '') !== edit.email) body.email = edit.email || null
  if (isSuper.value && o.role !== edit.role) body.role = edit.role
  if (!Object.keys(body).length) { edit.open = false; return toast.info('没有修改') }
  if (body.status === 1 && !(await confirm({ title: '封禁账号', message: `封禁「${edit.username}」后该账号会被立即踢下线并无法登录。`, danger: true, confirmText: '确认封禁' }))) return
  if (body.role !== undefined && !(await confirm({ title: '调整身份', message: `将「${edit.username}」的身份改为「${roleName(body.role)}」？该账号的登录令牌会失效。`, danger: body.role > 0, confirmText: '确认调整' }))) return
  edit.saving = true
  try {
    await accountApi.update(edit.id, body)
    toast.success(list.value.find((x) => x.id === edit.id)?.online ? '已保存（玩家在线，已即时同步）' : '已保存')
    edit.open = false
    load()
    refreshDetail()
  } finally {
    edit.saving = false
  }
}

// ---------- 重置密码 ----------
const pwd = reactive({ open: false, id: 0, username: '', value: '', error: '', saving: false })
function openPwd(a) { Object.assign(pwd, { open: true, id: a.id, username: a.username, value: '', error: '', saving: false }) }
function genPwd() {
  const cs = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const arr = crypto.getRandomValues(new Uint32Array(10))
  pwd.value = Array.from(arr, (n) => cs[n % cs.length]).join('')
}
async function savePwd() {
  pwd.error = checkPassword(pwd.value)
  if (pwd.error) return
  pwd.saving = true
  try {
    await accountApi.resetPassword(pwd.id, pwd.value)
    toast.success('密码已重置，该账号需重新登录')
    pwd.open = false
  } finally {
    pwd.saving = false
  }
}

// ---------- 新建 ----------
const create = reactive({ open: false, username: '', password: '', role: 0, saving: false })
const createErr = reactive({ username: '', password: '' })
function openCreate() { Object.assign(create, { open: true, username: '', password: '', role: 0, saving: false }); createErr.username = ''; createErr.password = '' }
async function saveCreate() {
  createErr.username = checkUsername(create.username)
  createErr.password = checkPassword(create.password)
  if (createErr.username || createErr.password) return
  create.saving = true
  try {
    const r = await accountApi.create({ username: create.username, password: create.password, role: create.role })
    toast.success('账号已创建，ID ' + r.id)
    create.open = false
    load()
  } finally {
    create.saving = false
  }
}

// ---------- 其他操作 ----------
async function kick(a) {
  if (!(await confirm({ title: '踢下线', message: `将账号「${a.username}」的所有在线连接断开？`, danger: true, confirmText: '踢下线' }))) return
  await accountApi.kick(a.id)
  toast.success('已踢下线')
  setTimeout(load, 500)
}
async function remove(a) {
  if (!(await confirm({
    title: '删除账号', danger: true, typeToConfirm: a.username,
    message: `永久删除账号「${a.username}」及其全部角色、物品、邮件等数据，此操作不可恢复！`,
  }))) return
  await accountApi.remove(a.id)
  toast.success('账号已删除')
  if (detail.value?.id === a.id) drawer.value = false
  load()
}
function moreItems(a) {
  return [
    { label: '编辑', value: 'edit', icon: 'edit' },
    { label: '重置密码', value: 'pwd', icon: 'key' },
    { label: '查看角色', value: 'chars', icon: 'sword' },
    { label: '踢下线', value: 'kick', icon: 'logout', disabled: !a.online },
    ...(isSuper.value ? [{ divider: true }, { label: '删除账号', value: 'delete', icon: 'trash', danger: true, disabled: a.id === auth.id }] : []),
  ]
}
function onMore(cmd, a) {
  if (cmd === 'edit') openEdit(a)
  else if (cmd === 'pwd') openPwd(a)
  else if (cmd === 'chars') router.push({ path: '/admin/characters', query: { q: a.username } })
  else if (cmd === 'kick') kick(a)
  else if (cmd === 'delete') remove(a)
}
onMounted(load)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">账号管理</div>
      <div class="page-desc">共 {{ fmtNum(total) }} 个账号。点券、封禁等修改对在线玩家即时生效。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="refresh" @click="load">刷新</UiButton>
      <UiButton v-if="isSuper" type="primary" icon="plus" @click="openCreate">新建账号</UiButton>
    </div>
  </div>

  <UiCard flush>
    <div class="filter-bar">
      <UiInput v-model="f.q" icon="search" clearable placeholder="账号名 / ID / 登录 IP" @enter="search.cancel(); page = 1; load()" />
      <UiSelect v-model="f.role" :options="roleOptions" placeholder="全部身份" clearable @change="page = 1; load()" />
      <UiSelect v-model="f.status" :options="statusOptions" placeholder="全部状态" clearable @change="page = 1; load()" />
    </div>
    <UiTable :columns="columns" :data="list" :loading="loading" clickable @row-click="openDetail">
      <template #cell-username="{ row }">
        <span class="cell-main">
          <i class="status-dot" :class="{ 'is-on': row.online }" :title="row.online ? '在线' : '离线'"></i>
          <span class="cell-stack"><b>{{ row.username }}</b><span v-if="row.email" class="cell-sub">{{ row.email }}</span></span>
        </span>
      </template>
      <template #cell-role="{ row }"><UiTag :type="ROLE_TYPES[row.role]" size="sm">{{ roleName(row.role) }}</UiTag></template>
      <template #cell-status="{ row }">
        <UiTag v-if="row.status" type="danger" size="sm" :title="row.ban_reason || ''">封禁</UiTag>
        <UiTag v-else type="success" size="sm">正常</UiTag>
        <span v-if="row.status && row.ban_reason" class="cell-sub ellipsis" style="display: block; max-width: 100px">{{ row.ban_reason }}</span>
      </template>
      <template #cell-cera="{ row }"><span class="num">{{ fmtNum(row.cera) }}</span><span class="muted"> / </span><span class="num muted">{{ fmtNum(row.cera_point) }}</span></template>
      <template #cell-character_count="{ row }"><span class="num">{{ row.character_count }}</span><span class="muted small"> / {{ row.max_slots }}</span></template>
      <template #cell-last_login_at="{ row }">
        <span v-if="row.last_login_at" class="cell-stack" :title="fmtTime(row.last_login_at)"><span>{{ fmtAgo(row.last_login_at) }}</span><span class="cell-sub mono">{{ row.last_login_ip }}</span></span>
        <span v-else class="muted">从未登录</span>
      </template>
      <template #cell-created_at="{ row }">{{ fmtTime(row.created_at, false) }}</template>
      <template #cell-actions="{ row }">
        <span class="row-actions" @click.stop>
          <UiButton size="sm" type="text" @click="openEdit(row)">编辑</UiButton>
          <UiButton size="sm" type="text" @click="openPwd(row)">重置密码</UiButton>
          <UiDropdown :items="moreItems(row)" @command="(c) => onMore(c, row)">
            <UiButton size="sm" type="ghost" square icon="more" title="更多" />
          </UiDropdown>
        </span>
      </template>
    </UiTable>
    <div class="card-foot">
      <UiPagination v-model:page="page" v-model:size="size" :total="total" @change="load" />
    </div>
  </UiCard>

  <!-- 详情 -->
  <UiDrawer v-model:open="drawer" :title="detail ? '账号：' + detail.username : '账号详情'" width="600px">
    <template #extra>
      <UiButton v-if="detail" size="sm" icon="edit" @click="openEdit(detail)">编辑</UiButton>
    </template>
    <div v-if="detail">
      <div class="desc-list mb-16">
        <div class="desc-list__item"><span class="desc-list__label">账号 ID</span><span class="desc-list__value mono">{{ detail.id }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">身份</span><span class="desc-list__value"><UiTag :type="ROLE_TYPES[detail.role]" size="sm">{{ roleName(detail.role) }}</UiTag></span></div>
        <div class="desc-list__item"><span class="desc-list__label">状态</span><span class="desc-list__value">
          <UiTag v-if="detail.status" type="danger" size="sm">封禁</UiTag><UiTag v-else type="success" size="sm">正常</UiTag>
          <UiTag v-if="detail.online" type="primary" size="sm" dot style="margin-left: 6px">在线</UiTag>
        </span></div>
        <div v-if="detail.status" class="desc-list__item"><span class="desc-list__label">封禁原因</span><span class="desc-list__value">{{ detail.ban_reason || '—' }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">点券</span><span class="desc-list__value num">{{ fmtNum(detail.cera) }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">代币券</span><span class="desc-list__value num">{{ fmtNum(detail.cera_point) }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">角色栏位上限</span><span class="desc-list__value">{{ detail.max_slots }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">邮箱</span><span class="desc-list__value">{{ detail.email || '—' }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">注册时间</span><span class="desc-list__value">{{ fmtTime(detail.created_at) }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">最近登录</span><span class="desc-list__value">{{ fmtTime(detail.last_login_at) }}</span></div>
        <div class="desc-list__item"><span class="desc-list__label">登录 IP</span><span class="desc-list__value mono">{{ detail.last_login_ip || '—' }}</span></div>
      </div>
      <div class="form-section">角色列表</div>
      <div v-if="detailLoading && !detail.characters" class="center" style="padding: 20px"><UiSpinner /></div>
      <div v-else-if="!detail.characters?.length" class="muted center" style="padding: 20px">该账号还没有角色</div>
      <div v-else class="acc-chars">
        <div v-for="c in detail.characters" :key="c.id" class="acc-char" :class="{ 'is-deleted': c.deleted }" @click="router.push('/admin/characters/' + c.id)">
          <span class="job-badge" :style="{ background: JOB_COLORS[c.job] || '#888' }">{{ JOB_SHORT[c.job] || '?' }}</span>
          <div class="flex-1 cell-stack">
            <span><b>{{ c.name }}</b> <UiTag v-if="c.deleted" size="sm" type="danger">已删除</UiTag></span>
            <span class="cell-sub">Lv.{{ c.level }} {{ fullJobName(c.job, c.grow_type) }} · 金币 {{ fmtGold(c.gold) }} · ID {{ c.id }}</span>
          </div>
          <span class="cell-sub">{{ c.last_login_at ? fmtAgo(c.last_login_at) : '未登录' }}</span>
          <UiIcon name="chevronRight" :size="14" class="muted" />
        </div>
      </div>
    </div>
    <template #footer>
      <UiButton v-if="detail" @click="openPwd(detail)" icon="key">重置密码</UiButton>
      <UiButton v-if="detail?.online" type="warning" icon="logout" @click="kick(detail)">踢下线</UiButton>
      <UiButton v-if="detail && isSuper && detail.id !== auth.id" type="danger" icon="trash" @click="remove(detail)">删除账号</UiButton>
    </template>
  </UiDrawer>

  <!-- 编辑 -->
  <UiDialog v-model:open="edit.open" :title="'编辑账号：' + edit.username" width="560px">
    <div class="form-grid form-grid--2">
      <UiFormItem label="点券" :error="editErr.cera">
        <UiInput v-model="edit.cera" number type="number" min="0" :invalid="!!editErr.cera" />
      </UiFormItem>
      <UiFormItem label="代币券" :error="editErr.ceraPoint">
        <UiInput v-model="edit.ceraPoint" number type="number" min="0" :invalid="!!editErr.ceraPoint" />
      </UiFormItem>
      <UiFormItem label="角色栏位上限" :error="editErr.maxSlots" hint="1~32">
        <UiInput v-model="edit.maxSlots" number type="number" min="1" max="32" :invalid="!!editErr.maxSlots" />
      </UiFormItem>
      <UiFormItem label="邮箱" :error="editErr.email">
        <UiInput v-model="edit.email" placeholder="可选" :invalid="!!editErr.email" />
      </UiFormItem>
    </div>
    <UiFormItem label="身份" :hint="isSuper ? (edit.id === auth.id ? '不能修改自己的身份' : '调整后该账号需要重新登录') : '仅超级管理员可调整身份'">
      <UiSelect v-model="edit.role" :options="roleOptions" :disabled="!isSuper || edit.id === auth.id" style="width: 200px" />
    </UiFormItem>
    <UiFormItem label="封禁">
      <UiSwitch v-model="edit.banned" on-text="封禁中（无法登录，在线会被踢下线）" off-text="正常" />
    </UiFormItem>
    <UiFormItem v-if="edit.banned" label="封禁原因" required :error="editErr.banReason">
      <UiInput v-model="edit.banReason" maxlength="255" placeholder="玩家登录时会看到此原因" :invalid="!!editErr.banReason" />
    </UiFormItem>
    <template #footer>
      <UiButton @click="edit.open = false">取消</UiButton>
      <UiButton type="primary" :loading="edit.saving" @click="saveEdit">保存</UiButton>
    </template>
  </UiDialog>

  <!-- 重置密码 -->
  <UiDialog v-model:open="pwd.open" :title="'重置密码：' + pwd.username" width="440px">
    <UiFormItem label="新密码" :error="pwd.error" hint="6~32 位可见字符，不能包含 ? 和 &quot;；重置后该账号所有登录令牌失效">
      <UiInput v-model="pwd.value" mono maxlength="32" placeholder="输入或随机生成" :invalid="!!pwd.error" @enter="savePwd">
        <template #suffix><button type="button" class="ui-link-btn" @click="genPwd">随机生成</button></template>
      </UiInput>
    </UiFormItem>
    <template #footer>
      <UiButton @click="pwd.open = false">取消</UiButton>
      <UiButton type="primary" :loading="pwd.saving" @click="savePwd">重置密码</UiButton>
    </template>
  </UiDialog>

  <!-- 新建 -->
  <UiDialog v-model:open="create.open" title="新建账号" width="440px">
    <UiFormItem label="账号" required :error="createErr.username">
      <UiInput v-model="create.username" maxlength="20" placeholder="3~20 位字母、数字或下划线" autofocus :invalid="!!createErr.username" />
    </UiFormItem>
    <UiFormItem label="密码" required :error="createErr.password">
      <UiInput v-model="create.password" mono maxlength="32" placeholder="6~32 位，不能包含 ? 和 &quot;" :invalid="!!createErr.password" />
    </UiFormItem>
    <UiFormItem label="身份">
      <UiSelect v-model="create.role" :options="roleOptions" style="width: 200px" />
    </UiFormItem>
    <template #footer>
      <UiButton @click="create.open = false">取消</UiButton>
      <UiButton type="primary" :loading="create.saving" @click="saveCreate">创建</UiButton>
    </template>
  </UiDialog>
</template>
