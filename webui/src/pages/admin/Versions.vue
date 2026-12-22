<script setup vapor>
import { reactive, computed, onMounted } from 'vue'
import { versionApi } from '../../api/index.js'
import { router } from '../../router/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { versions, loadVersions, viewVersion } from '../../stores/clientVersions.js'
import { fmtBytes, fmtNum, fmtTime } from '../../utils/format.js'
import UiButton from '../../components/UiButton.vue'
import UiTag from '../../components/UiTag.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'

const busy = reactive({ code: '', action: '' })

async function refresh() {
  try {
    await loadVersions(true)
  } catch (e) {
    toast.error('加载失败：' + e.message)
  }
}

/** 跳转到某版本的协议 / PVF / 文件管理 */
function openScoped(v, path) {
  viewVersion(v.code)
  router.push(path)
}

async function activate(v) {
  if (!v.pvfExists) {
    toast.warning(`「${v.name}」还没有 Script.pvf，请先在文件管理中上传客户端文件`)
    return
  }
  const cur = versions.items.find((x) => x.active)
  const ok = await confirm({
    title: '激活客户端版本',
    message: `把激活版本从「${cur?.name || versions.active}」切换为「${v.name}」？`,
    detail: '切换时会：\n· 向在线玩家发送提示，存档落库后断开全部频道连接\n· 运行时改用该版本的 Script.pvf、协议脚本与游戏目录\n· 登录器更新与补丁包改为分发该版本的客户端文件\n\n切换失败会自动回到原版本。',
    confirmText: '激活',
    danger: true,
  })
  if (!ok) return
  Object.assign(busy, { code: v.code, action: 'activate' })
  try {
    const r = await versionApi.activate(v.code)
    toast.success(`已激活「${v.name}」：断开 ${r.kicked} 个连接，PVF ${fmtNum(r.pvfEntries)} 个文件，协议脚本 ${r.scripts} 个，用时 ${(r.elapsedMs / 1000).toFixed(1)}s`, 6000)
  } catch (e) {
    toast.error('激活失败：' + e.message, 8000)
  } finally {
    Object.assign(busy, { code: '', action: '' })
    refresh()
  }
}

async function remove(v) {
  const ok = await confirm({
    title: '删除客户端版本',
    danger: true,
    message: `删除「${v.name}」（${v.code}）？该版本的 ${v.scripts} 个协议脚本、${v.pendingEdits} 个 PVF 待应用变更与文件清单记录会被删除。`,
    detail: `磁盘上的游戏目录不会删除：\n${v.gameRoot}`,
    typeToConfirm: v.code,
  })
  if (!ok) return
  Object.assign(busy, { code: v.code, action: 'delete' })
  try {
    await versionApi.remove(v.code)
    toast.success('已删除「' + v.name + '」')
  } finally {
    Object.assign(busy, { code: '', action: '' })
    refresh()
  }
}

// ---------------- 新建 / 编辑 ----------------
const ed = reactive({ open: false, mode: 'create', code: '', name: '', gameRoot: '', pvfPath: '', remark: '', copyFrom: '', active: false, saving: false, err: {} })
const copyOptions = computed(() => [
  ...versions.items.map((v) => ({ label: '复制「' + v.name + '」的协议脚本', value: v.code, desc: v.scripts + ' 个' })),
  { label: '从内置脚本导入', value: 'builtin', desc: '系统自带' },
])
const defaultRoot = computed(() => {
  if (ed.mode === 'edit') return versions.items.find((v) => v.code === ed.code)?.defaultGameRoot || ''
  const ch5 = versions.items.find((v) => v.code === 'ch5') || versions.items[0]
  if (!ch5) return ''
  const base = ch5.defaultGameRoot.replace(/[\\/][^\\/]*$/, '')
  return ed.code ? base + (ch5.defaultGameRoot.includes('\\') ? '\\' : '/') + ed.code.trim().toLowerCase() : '游戏目录同级的 <代号> 目录'
})
function openCreate() {
  Object.assign(ed, { open: true, mode: 'create', code: '', name: '', gameRoot: '', pvfPath: '', remark: '', copyFrom: versions.active || 'builtin', active: false, saving: false, err: {} })
}
function openEdit(v) {
  Object.assign(ed, { open: true, mode: 'edit', code: v.code, name: v.name, gameRoot: v.gameRootRaw || '', pvfPath: v.pvfPathRaw || '', remark: v.remark || '', copyFrom: '', active: v.active, saving: false, err: {} })
}
function validate() {
  const err = {}
  if (ed.mode === 'create' && !/^[a-z][a-z0-9_-]{0,31}$/.test(ed.code.trim())) err.code = '小写字母开头，只含小写字母、数字、_、-，最多 32 个字符'
  if (!ed.name.trim()) err.name = '请填写版本名称'
  ed.err = err
  return !Object.keys(err).length
}
async function save() {
  if (!validate()) return
  ed.saving = true
  try {
    if (ed.mode === 'create') {
      await versionApi.create({ code: ed.code.trim(), name: ed.name.trim(), gameRoot: ed.gameRoot.trim(), pvfPath: ed.pvfPath.trim(), remark: ed.remark.trim(), copyFrom: ed.copyFrom })
      toast.success(`已新建「${ed.name.trim()}」：协议管理、PVF 管理、文件管理中已出现该版本的标签`, 5000)
    } else {
      const body = { name: ed.name.trim(), remark: ed.remark.trim() }
      if (!ed.active) Object.assign(body, { gameRoot: ed.gameRoot.trim(), pvfPath: ed.pvfPath.trim() })
      await versionApi.update(ed.code, body)
      toast.success('已保存')
    }
    ed.open = false
    refresh()
  } catch (e) {
    toast.error(e.message, 6000)
  } finally {
    ed.saving = false
  }
}

onMounted(refresh)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">客户端版本管理</div>
      <div class="page-desc">每个版本拥有独立的协议脚本、Script.pvf 与客户端文件，在协议管理、PVF 管理、文件管理页面顶部用标签切换。同一时刻只有一个激活版本为在线服务提供数据。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="refresh" :loading="versions.loading" @click="refresh">刷新</UiButton>
      <UiButton v-if="isSuper" type="primary" icon="plus" @click="openCreate">新建版本</UiButton>
    </div>
  </div>

  <div v-if="!versions.loaded && versions.loading" class="center" style="padding: 60px"><UiSpinner text="加载中…" /></div>
  <UiEmpty v-else-if="!versions.items.length" icon="layers" :text="versions.error || '没有客户端版本'" />
  <div v-else class="ver-grid">
    <section v-for="v in versions.items" :key="v.code" class="ui-card ver-card" :class="{ 'is-active': v.active }">
      <header class="ver-card__head">
        <span class="ver-card__ico"><UiIcon :name="v.active ? 'checkCircle' : 'layers'" :size="18" /></span>
        <div class="ver-card__title">
          <b>{{ v.name }}</b>
          <span class="flex gap-4 wrap">
            <UiTag size="sm" class="mono">{{ v.code }}</UiTag>
            <UiTag v-if="v.active" size="sm" type="success" dot>激活中</UiTag>
            <UiTag v-if="v.builtin" size="sm" type="info">内置</UiTag>
            <UiTag v-else size="sm">自定义</UiTag>
          </span>
        </div>
        <UiButton v-if="isSuper && !v.active" size="sm" type="primary" icon="power" :loading="busy.code === v.code && busy.action === 'activate'"
          :disabled="!!busy.code" :title="v.pvfExists ? '切换为激活版本' : '该版本还没有 Script.pvf'" @click="activate(v)">激活</UiButton>
      </header>
      <div class="ver-card__stats">
        <button type="button" class="ver-stat" title="打开该版本的协议管理" @click="openScoped(v, '/admin/scripts')">
          <b>{{ fmtNum(v.scripts) }}</b><span><UiIcon name="code" :size="12" /> 协议脚本</span>
        </button>
        <button type="button" class="ver-stat" title="打开该版本的 PVF 管理" @click="openScoped(v, '/admin/pvf')">
          <b :class="{ 'danger-text': !v.pvfExists }">{{ v.pvfExists ? fmtBytes(v.pvfSize) : '缺失' }}</b>
          <span><UiIcon name="layers" :size="12" /> Script.pvf<template v-if="v.pendingEdits"> · {{ v.pendingEdits }} 待应用</template></span>
        </button>
        <button type="button" class="ver-stat" title="打开该版本的文件管理" @click="openScoped(v, '/admin/files')">
          <b>{{ fmtNum(v.files) }}</b><span><UiIcon name="folder" :size="12" /> 客户端文件</span>
        </button>
      </div>
      <table class="kv-table small ver-card__kv">
        <tbody>
          <tr><th>游戏目录</th><td class="mono ellipsis" :title="v.gameRoot">{{ v.gameRoot }}<UiTag v-if="!v.gameRootExists" size="sm" type="warning">不存在</UiTag></td></tr>
          <tr><th>Script.pvf</th><td class="mono ellipsis" :title="v.pvfPath">{{ v.pvfPath }}</td></tr>
          <tr><th>补丁文件集</th><td class="mono ellipsis" :title="v.patchDir">{{ v.patchExists ? v.patchDir : '无（不同步补丁）' }}</td></tr>
          <tr v-if="v.remark"><th>备注</th><td>{{ v.remark }}</td></tr>
          <tr><th>更新</th><td>{{ fmtTime(v.updatedAt) }}<template v-if="v.updatedBy"> · {{ v.updatedBy }}</template></td></tr>
        </tbody>
      </table>
      <div v-if="!v.pvfExists" class="notice notice--warning ver-card__notice">
        <UiIcon name="alert" :size="14" />
        <span>该版本还没有 Script.pvf，不能激活。请在<a href="#" @click.prevent="openScoped(v, '/admin/files')">文件管理</a>中切换到该版本，把客户端文件上传到它的游戏目录。</span>
      </div>
      <footer v-if="isSuper" class="ver-card__foot">
        <UiButton size="sm" type="text" icon="edit" @click="openEdit(v)">编辑</UiButton>
        <UiButton v-if="!v.builtin && !v.active" size="sm" type="danger-text" icon="trash" :loading="busy.code === v.code && busy.action === 'delete'"
          :disabled="!!busy.code" @click="remove(v)">删除</UiButton>
      </footer>
    </section>
  </div>

  <UiDialog v-model:open="ed.open" :title="ed.mode === 'create' ? '新建客户端版本' : '编辑「' + ed.name + '」'" width="600px">
    <UiFormItem v-if="ed.mode === 'create'" label="版本代号" required :error="ed.err.code" hint="唯一标识，创建后不能修改，例如 ch7">
      <UiInput v-model="ed.code" mono maxlength="32" placeholder="ch7" autofocus :invalid="!!ed.err.code" />
    </UiFormItem>
    <UiFormItem label="版本名称" required :error="ed.err.name">
      <UiInput v-model="ed.name" maxlength="64" placeholder="例如 第七章：魔界大战" :invalid="!!ed.err.name" />
    </UiFormItem>
    <UiFormItem v-if="ed.mode === 'create'" label="协议脚本副本" hint="新版本的协议脚本从这里复制一份，之后两边各自修改、互不影响">
      <UiSelect v-model="ed.copyFrom" :options="copyOptions" />
    </UiFormItem>
    <UiFormItem label="游戏目录" :hint="ed.active ? '激活版本不能修改目录，请先激活其他版本' : '留空使用默认目录：' + defaultRoot">
      <UiInput v-model="ed.gameRoot" mono maxlength="512" :disabled="ed.active" :placeholder="defaultRoot" />
    </UiFormItem>
    <UiFormItem label="Script.pvf 路径" hint="留空 = 游戏目录/Script.pvf">
      <UiInput v-model="ed.pvfPath" mono maxlength="512" :disabled="ed.active" placeholder="游戏目录/Script.pvf" />
    </UiFormItem>
    <UiFormItem label="备注">
      <UiInput v-model="ed.remark" maxlength="255" placeholder="可选" />
    </UiFormItem>
    <div v-if="ed.mode === 'create'" class="notice notice--info">
      <UiIcon name="info" :size="14" />
      <span>新版本的游戏目录是空的，创建后在「文件管理」中切换到该版本上传客户端（至少包含 Script.pvf）才能激活。</span>
    </div>
    <template #footer>
      <UiButton @click="ed.open = false">取消</UiButton>
      <UiButton type="primary" :loading="ed.saving" @click="save">{{ ed.mode === 'create' ? '创建' : '保存' }}</UiButton>
    </template>
  </UiDialog>
</template>
