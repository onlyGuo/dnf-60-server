<script setup vapor>
import { reactive, watch, computed } from 'vue'
import { pvfApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { debounce } from '../../../utils/format.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiInput from '../../../components/UiInput.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiIcon from '../../../components/UiIcon.vue'
import MonacoEditor from '../../../components/MonacoEditor.vue'

/** 新增 PVF 文本文件（保存为待应用变更） */
const props = defineProps({ open: Boolean, dir: { type: String, default: '' } })
const emit = defineEmits(['update:open', 'saved'])

const BINARY_EXT = ['img', 'npk', 'ogg', 'wav', 'mp3', 'png', 'jpg', 'bmp', 'gif', 'dds', 'tga', 'dll', 'exe', 'bin', 'zip', 'pvf']
const f = reactive({ path: '', charset: 'auto', content: '', note: '', saving: false, error: '', exists: null })
watch(() => props.open, (v) => {
  if (!v) return
  Object.assign(f, { path: props.dir ? props.dir.replace(/\/?$/, '/') : '', charset: 'auto', content: '#PVF_File\n\n', note: '', saving: false, error: '', exists: null })
})
function normPath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
}
function pathError(p) {
  if (!p) return '请输入 PVF 内路径'
  if (p.endsWith('/')) return '路径必须是文件，例如 etc/mytable.etc'
  if (p.split('/').some((x) => !x || x === '.' || x === '..')) return '路径不能包含空段、. 或 ..'
  if (p.length > 512) return '路径过长（最多 512 个字符）'
  const ext = p.includes('.') ? p.slice(p.lastIndexOf('.') + 1) : ''
  if (BINARY_EXT.includes(ext)) return '.' + ext + ' 属于二进制文件，请使用「上传文件」'
  return ''
}
const autoCharset = computed(() => (normPath(f.path).includes('.chn.') ? 'GBK' : 'CP949'))
const charsetOptions = computed(() => [
  { label: '自动（' + autoCharset.value + '）', value: 'auto' },
  { label: 'CP949（韩文脚本）', value: 'CP949' },
  { label: 'GBK（*.chn.* 中文字符串）', value: 'GBK' },
])
const checkExists = debounce(async () => {
  const p = normPath(f.path)
  if (pathError(p)) { f.exists = null; return }
  try {
    const r = await pvfApi.file(p, { pending: true })
    if (normPath(f.path) === p) f.exists = r.exists ? 'pvf' : r.hasPending ? 'pending' : null
  } catch {
    if (normPath(f.path) === p) f.exists = null
  }
}, 400)
watch(() => f.path, () => checkExists())

async function save() {
  const p = normPath(f.path)
  f.error = pathError(p)
  if (f.error) return
  f.saving = true
  try {
    const r = await pvfApi.save({ path: p, content: f.content, charset: f.charset === 'auto' ? null : f.charset, note: f.note.trim() || null })
    toast.success(r.unchanged ? '内容与 PVF 中的文件相同，没有产生变更' : '已保存为待应用变更：' + p)
    emit('saved', p)
    emit('update:open', false)
  } catch (e) {
    f.error = e.message
  } finally {
    f.saving = false
  }
}
</script>

<template>
  <UiDialog :open="open" title="新增 PVF 文件" width="760px" @close="emit('update:open', false)">
    <div class="form-grid" style="grid-template-columns: minmax(0, 1fr) 220px">
      <UiFormItem label="PVF 内路径" required :error="f.error" hint="小写、正斜杠，例如 etc/my_table.etc；保存后在一键应用时写入 PVF">
        <UiInput v-model="f.path" mono autofocus placeholder="例如 etc/my_table.etc" :invalid="!!f.error" />
      </UiFormItem>
      <UiFormItem label="编码" hint="CP949 不含简体中文">
        <UiSelect v-model="f.charset" :options="charsetOptions" />
      </UiFormItem>
    </div>
    <div v-if="f.exists" class="notice notice--warning mb-12"><UiIcon name="alert" :size="16" />
      <span>{{ f.exists === 'pvf' ? '该路径已存在于 PVF 中，保存会作为「修改」覆盖原文件。' : '该路径已有一个待应用的新增，保存会覆盖它。' }}</span>
    </div>
    <div class="pvf-new-editor">
      <MonacoEditor v-model="f.content" language="ini" path="file:///pvf/new-file.txt" @save="save" />
    </div>
    <UiFormItem label="备注" class="mt-12">
      <UiInput v-model="f.note" maxlength="255" placeholder="可选，例如：新增活动掉落表" />
    </UiFormItem>
    <template #footer>
      <UiButton @click="emit('update:open', false)">取消</UiButton>
      <UiButton type="primary" icon="save" :loading="f.saving" @click="save">保存为待应用</UiButton>
    </template>
  </UiDialog>
</template>
