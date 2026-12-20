<script setup vapor>
import { ref, onMounted } from 'vue'
import { dbApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { copyText } from '../../../utils/format.js'
import UiTable from '../../../components/UiTable.vue'
import UiTag from '../../../components/UiTag.vue'
import UiButton from '../../../components/UiButton.vue'
import MonacoEditor from '../../../components/MonacoEditor.vue'

const props = defineProps({ table: { type: String, required: true } })
const cols = ref([])
const ddl = ref('')
const loading = ref(true)
const columns = [
  { key: 'name', title: '列名', width: '180px', mono: true },
  { key: 'type', title: '类型', width: '170px', mono: true },
  { key: 'nullable', title: '可空', width: '70px', align: 'center' },
  { key: 'key', title: '键', width: '80px', align: 'center' },
  { key: 'defaultValue', title: '默认值', width: '150px', mono: true, nullText: '—' },
  { key: 'extra', title: '附加', width: '170px' },
  { key: 'comment', title: '注释', minWidth: '200px' },
]
onMounted(async () => {
  try {
    const [c, d] = await Promise.all([dbApi.columns(props.table), dbApi.ddl(props.table)])
    cols.value = c
    ddl.value = String(d?.ddl || '')
  } finally {
    loading.value = false
  }
})
async function copyDdl() {
  if (await copyText(ddl.value)) toast.success('DDL 已复制')
}
</script>

<template>
  <div class="db-structure">
    <div class="db-structure__cols">
      <UiTable :columns="columns" :data="cols" row-key="name" :loading="loading" size="sm" bordered>
        <template #cell-nullable="{ value }"><span :class="value === 'YES' ? 'muted' : ''">{{ value === 'YES' ? '是' : '否' }}</span></template>
        <template #cell-key="{ value }">
          <UiTag v-if="value === 'PRI'" type="warning" size="sm">主键</UiTag>
          <UiTag v-else-if="value === 'UNI'" type="primary" size="sm">唯一</UiTag>
          <UiTag v-else-if="value === 'MUL'" size="sm">索引</UiTag>
        </template>
      </UiTable>
    </div>
    <div class="db-structure__ddl">
      <div class="pane-head">
        <span class="pane-head__title">建表语句（DDL）</span>
        <UiButton class="right" size="sm" icon="copy" :disabled="!ddl" @click="copyDdl">复制</UiButton>
      </div>
      <div class="db-structure__editor"><MonacoEditor :model-value="ddl" language="sql" read-only /></div>
    </div>
  </div>
</template>
