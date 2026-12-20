<script setup vapor>
import { ref, onMounted } from 'vue'
import { pvfApi } from '../../../api/index.js'
import { fmtBytes, fmtTime, fmtAgo, copyText } from '../../../utils/format.js'
import { toast } from '../../../stores/toast.js'
import UiTable from '../../../components/UiTable.vue'
import UiButton from '../../../components/UiButton.vue'
import UiIcon from '../../../components/UiIcon.vue'

/** PVF 备份列表（data/pvf-backups，最多保留 5 份），恢复由父组件弹出确认与进度 */
const props = defineProps({ canWrite: Boolean, applying: Boolean })
const emit = defineEmits(['restore'])

const items = ref([])
const dir = ref('')
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    const r = await pvfApi.backups()
    items.value = r.items || []
    dir.value = r.dir || ''
  } catch {
    // 已提示
  } finally {
    loading.value = false
  }
}
onMounted(load)
defineExpose({ load })
async function copyDir() {
  if (await copyText(dir.value)) toast.success('目录已复制')
}
const columns = [
  { key: 'name', title: '备份文件', minWidth: '260px' },
  { key: 'size', title: '大小', width: '110px', align: 'right' },
  { key: 'createdAt', title: '创建时间', width: '210px' },
  { key: 'actions', title: '操作', width: '140px' },
]
</script>

<template>
  <div class="pvf-backups">
    <div class="page-head">
      <div class="page-head__main">
        <div class="page-title" style="font-size: 16px">PVF 备份</div>
        <div class="page-desc">每次一键应用或从备份恢复前，都会把当前的 Script.pvf 复制一份到备份目录，只保留最近 5 份（每份约 85 MB）。</div>
      </div>
      <div class="page-actions"><UiButton icon="refresh" :loading="loading" @click="load">刷新</UiButton></div>
    </div>
    <div class="pvf-backups__dir"><UiIcon name="folder" :size="14" /><span class="mono ellipsis" :title="dir">{{ dir || '—' }}</span><button v-if="dir" type="button" class="ui-link-btn" @click="copyDir">复制</button></div>
    <div class="ui-card is-flush mt-12">
      <UiTable :columns="columns" :data="items" :loading="loading" row-key="name" empty-text="还没有备份（第一次一键应用时自动创建）">
        <template #cell-name="{ row, index }"><span class="cell-main"><UiIcon name="archive" :size="15" class="muted" /><span class="mono">{{ row.name }}</span><span v-if="index === 0" class="ui-tag ui-tag--primary ui-tag--sm">最新</span></span></template>
        <template #cell-size="{ row }"><span class="num">{{ fmtBytes(row.size) }}</span></template>
        <template #cell-createdAt="{ row }"><span>{{ fmtTime(row.createdAt) }}</span> <span class="muted small">{{ fmtAgo(row.createdAt) }}</span></template>
        <template #cell-actions="{ row }">
          <UiButton v-if="canWrite" size="sm" icon="history" :disabled="applying" @click="emit('restore', row.name)">恢复此备份</UiButton>
          <span v-else class="muted small">仅超级管理员可恢复</span>
        </template>
      </UiTable>
    </div>
    <div class="notice notice--info mt-12">
      <UiIcon name="info" :size="16" />
      <span>恢复与一键应用走相同的流程：断开所有在线玩家 → 备份当前 PVF（所以恢复也可以撤销）→ 替换 → 重新加载 → 刷新客户端清单 → 恢复频道。待应用变更不会清空，恢复后它们多半会显示「冲突」。</span>
    </div>
  </div>
</template>
