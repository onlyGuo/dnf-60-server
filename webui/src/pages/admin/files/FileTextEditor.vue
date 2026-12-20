<script setup vapor>
import { ref, watch, computed } from 'vue'
import { fileApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { confirm } from '../../../stores/dialogs.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiSpinner from '../../../components/UiSpinner.vue'
import MonacoEditor from '../../../components/MonacoEditor.vue'

/** 客户端文本文件在线编辑（默认 GBK） */
const props = defineProps({ file: { type: Object, default: null } })
const emit = defineEmits(['close', 'saved'])

const content = ref('')
const original = ref('')
const charset = ref('GBK')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dirty = computed(() => content.value !== original.value)
const language = computed(() => {
  const n = props.file?.name?.toLowerCase() || ''
  if (/\.(ini|cfg|conf|properties)$/.test(n)) return 'ini'
  if (/\.xml$/.test(n)) return 'xml'
  if (/\.json$/.test(n)) return 'json'
  return 'plaintext'
})

async function load() {
  if (!props.file) return
  loading.value = true
  error.value = ''
  try {
    const r = await fileApi.text(props.file.path, charset.value)
    content.value = r.content
    original.value = r.content
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
watch(() => props.file, (f) => { if (f) { charset.value = 'GBK'; load() } })
async function changeCharset(c) {
  if (dirty.value && !(await confirm({ title: '切换编码', message: '切换编码会重新读取文件，未保存的修改将丢失。', danger: true, confirmText: '继续' }))) return
  charset.value = c
  load()
}
async function save() {
  if (!props.file || saving.value) return
  if (!dirty.value) return toast.info('没有修改')
  saving.value = true
  try {
    await fileApi.saveText(props.file.path, content.value, charset.value)
    original.value = content.value
    toast.success('已保存（' + charset.value + '），更新清单已刷新')
    emit('saved')
  } finally {
    saving.value = false
  }
}
async function close() {
  if (dirty.value && !(await confirm({ title: '放弃修改', message: '文件有未保存的修改，确定关闭？', danger: true, confirmText: '放弃修改' }))) return
  emit('close')
}
</script>

<template>
  <UiDialog :open="!!file" :closable="false" fullscreen flush :title="file ? '编辑：' + file.path : ''">
    <div class="file-editor">
      <div v-if="loading" class="monaco-host__loading"><UiSpinner text="正在读取…" /></div>
      <div v-else-if="error" class="notice notice--danger" style="margin: 16px">{{ error }}</div>
      <MonacoEditor v-else v-model="content" :language="language" :path="'file:///files/' + (file?.path || 'x.txt')" word-wrap="on" @save="save" />
    </div>
    <template #footer>
      <span class="muted small" style="margin-right: auto">
        <template v-if="dirty"><span class="warning-text">● 未保存</span> · </template><kbd>Ctrl</kbd>+<kbd>S</kbd> 保存
      </span>
      <span class="small muted">编码</span>
      <UiSelect :model-value="charset" size="sm" :options="['GBK', 'UTF-8']" style="width: 100px" @change="changeCharset" />
      <UiButton @click="close">关闭</UiButton>
      <UiButton type="primary" icon="save" :loading="saving" :disabled="!dirty" @click="save">保存</UiButton>
    </template>
  </UiDialog>
</template>
