<script setup vapor>
import { ref, reactive, computed, onMounted } from 'vue'
import { newsApi } from '../../api/index.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { fmtTime, truncate } from '../../utils/format.js'
import UiCard from '../../components/UiCard.vue'
import UiTable from '../../components/UiTable.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiTextarea from '../../components/UiTextarea.vue'
import UiSwitch from '../../components/UiSwitch.vue'
import UiTag from '../../components/UiTag.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiFormItem from '../../components/UiFormItem.vue'

const list = ref([])
const loading = ref(false)
const q = ref('')
const CATS = ['公告', '活动', '更新', '维护']
const columns = [
  { key: 'title', title: '标题', minWidth: '260px' },
  { key: 'category', title: '分类', width: '90px' },
  { key: 'pinned', title: '置顶', width: '80px', align: 'center' },
  { key: 'published', title: '发布', width: '80px', align: 'center' },
  { key: 'author', title: '作者', width: '110px' },
  { key: 'created_at', title: '发布时间', width: '170px' },
  { key: 'actions', title: '操作', width: '130px' },
]
const shown = computed(() => {
  const k = q.value.trim().toLowerCase()
  return k ? list.value.filter((n) => (n.title + ' ' + n.content).toLowerCase().includes(k)) : list.value
})
async function load() {
  loading.value = true
  try {
    list.value = await newsApi.list()
  } finally {
    loading.value = false
  }
}
const ed = reactive({ open: false, id: null, title: '', content: '', category: '公告', pinned: false, published: true, saving: false, err: '' })
function openEdit(n) {
  Object.assign(ed, n
    ? { open: true, id: n.id, title: n.title, content: n.content || '', category: n.category || '公告', pinned: !!n.pinned, published: !!n.published, saving: false, err: '' }
    : { open: true, id: null, title: '', content: '', category: '公告', pinned: false, published: true, saving: false, err: '' })
}
async function save() {
  ed.err = !ed.title.trim() ? '标题不能为空' : ed.title.length > 128 ? '标题最多 128 字' : ''
  if (ed.err) return
  ed.saving = true
  const body = { title: ed.title.trim(), content: ed.content, category: (ed.category || '公告').slice(0, 16), pinned: ed.pinned, published: ed.published }
  try {
    if (ed.id) await newsApi.update(ed.id, body)
    else await newsApi.create(body)
    toast.success(ed.id ? '公告已更新' : '公告已发布')
    ed.open = false
    load()
  } finally {
    ed.saving = false
  }
}
async function toggle(n, field, v) {
  const old = n[field]
  n[field] = v ? 1 : 0
  try {
    await newsApi.update(n.id, { [field]: v })
    toast.success(field === 'pinned' ? (v ? '已置顶' : '已取消置顶') : v ? '已发布' : '已下线')
  } catch {
    n[field] = old
  }
}
async function remove(n) {
  if (!(await confirm({ title: '删除公告', message: `删除公告「${n.title}」？`, danger: true }))) return
  await newsApi.remove(n.id)
  toast.success('已删除')
  load()
}
onMounted(load)
</script>

<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">公告管理</div>
      <div class="page-desc">门户首页显示已发布的公告，置顶的排在最前。</div>
    </div>
    <div class="page-actions">
      <UiButton icon="refresh" @click="load">刷新</UiButton>
      <UiButton type="primary" icon="plus" @click="openEdit(null)">发布公告</UiButton>
    </div>
  </div>
  <UiCard flush>
    <div class="filter-bar"><UiInput v-model="q" icon="search" clearable placeholder="搜索标题或内容" /></div>
    <UiTable :columns="columns" :data="shown" :loading="loading" empty-text="还没有公告">
      <template #cell-title="{ row }">
        <span class="cell-stack"><b>{{ row.title }}</b><span class="cell-sub ellipsis">{{ truncate(row.content, 80) }}</span></span>
      </template>
      <template #cell-category="{ row }"><UiTag size="sm">{{ row.category }}</UiTag></template>
      <template #cell-pinned="{ row }"><UiSwitch size="sm" :model-value="!!row.pinned" @change="(v) => toggle(row, 'pinned', v)" /></template>
      <template #cell-published="{ row }"><UiSwitch size="sm" :model-value="!!row.published" @change="(v) => toggle(row, 'published', v)" /></template>
      <template #cell-created_at="{ row }">{{ fmtTime(row.created_at) }}</template>
      <template #cell-actions="{ row }">
        <span class="row-actions">
          <UiButton size="sm" type="text" @click="openEdit(row)">编辑</UiButton>
          <UiButton size="sm" type="danger-text" @click="remove(row)">删除</UiButton>
        </span>
      </template>
    </UiTable>
  </UiCard>

  <UiDialog v-model:open="ed.open" :title="ed.id ? '编辑公告' : '发布公告'" width="640px">
    <UiFormItem label="标题" required :error="ed.err">
      <UiInput v-model="ed.title" maxlength="128" placeholder="公告标题" autofocus :invalid="!!ed.err" />
    </UiFormItem>
    <UiFormItem label="分类">
      <div class="flex gap-8 wrap">
        <button v-for="c in CATS" :key="c" type="button" class="chip" :class="{ 'is-active': ed.category === c }" @click="ed.category = c">{{ c }}</button>
        <UiInput v-model="ed.category" size="sm" maxlength="16" placeholder="自定义" style="width: 120px" />
      </div>
    </UiFormItem>
    <UiFormItem label="内容" hint="纯文本，换行会原样显示">
      <UiTextarea v-model="ed.content" :rows="10" placeholder="公告正文" />
    </UiFormItem>
    <div class="flex gap-16">
      <UiSwitch v-model="ed.pinned" label="置顶" />
      <UiSwitch v-model="ed.published" label="立即发布（关闭则保存为草稿）" />
    </div>
    <template #footer>
      <UiButton @click="ed.open = false">取消</UiButton>
      <UiButton type="primary" :loading="ed.saving" @click="save">{{ ed.id ? '保存' : '发布' }}</UiButton>
    </template>
  </UiDialog>
</template>
