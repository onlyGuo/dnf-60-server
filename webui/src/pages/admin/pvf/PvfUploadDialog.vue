<script setup vapor>
import { reactive, ref, watch } from 'vue'
import { pvfApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { fmtBytes } from '../../../utils/format.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiInput from '../../../components/UiInput.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiProgress from '../../../components/UiProgress.vue'

/** 上传文件替换或新增 PVF 文件（二进制或文本原样字节），保存为待应用变更 */
const props = defineProps({ open: Boolean, path: { type: String, default: '' } })
const emit = defineEmits(['update:open', 'saved'])
const MAX = 32 * 1024 * 1024

const f = reactive({ path: '', file: null, note: '', loaded: 0, total: 0, uploading: false, error: '', drag: false })
const input = ref(null)
let job = null
watch(() => props.open, (v) => {
  if (v) Object.assign(f, { path: props.path || '', file: null, note: '', loaded: 0, total: 0, uploading: false, error: '', drag: false })
  else job?.abort()
})
function pick(file) {
  if (!file) return
  f.file = file
  f.error = file.size > MAX ? '文件超过 32MB 上限（受 MySQL max_allowed_packet 限制）' : ''
  if (!f.path.trim() || f.path.endsWith('/')) f.path = (f.path.trim() || '') + file.name.toLowerCase()
}
function onDrop(e) {
  f.drag = false
  pick(e.dataTransfer?.files?.[0])
}
async function submit() {
  const p = f.path.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
  if (!f.file) { f.error = '请选择文件'; return }
  if (!p || p.endsWith('/')) { f.error = '请输入目标路径（文件）'; return }
  if (f.file.size > MAX) return
  f.uploading = true
  f.error = ''
  job = pvfApi.upload(f.file, p, f.note.trim(), (l, t) => { f.loaded = l; f.total = t })
  try {
    const r = await job.promise
    toast.success(r.unchanged ? '上传内容与 PVF 中的文件相同，没有产生变更' : '已保存为待应用变更：' + p)
    emit('saved', p)
    emit('update:open', false)
  } catch (e) {
    if (e.status !== -1) f.error = e.message
  } finally {
    f.uploading = false
    job = null
  }
}
</script>

<template>
  <UiDialog :open="open" title="上传文件替换 / 新增" width="560px" :closable="!f.uploading" @close="emit('update:open', false)">
    <div class="pvf-drop" :class="{ 'is-drag': f.drag, 'has-file': f.file }" @click="input?.click()"
      @dragover.prevent="f.drag = true" @dragleave="f.drag = false" @drop.prevent="onDrop">
      <UiIcon name="upload" :size="26" />
      <template v-if="f.file"><b>{{ f.file.name }}</b><span class="muted small">{{ fmtBytes(f.file.size) }} · 点击更换</span></template>
      <template v-else><b>点击选择或拖入文件</b><span class="muted small">二进制（img/npk/ogg…）或文本，按原样字节保存，最大 32 MB</span></template>
      <input ref="input" type="file" hidden @change="pick($event.target.files[0]); $event.target.value = ''" />
    </div>
    <UiFormItem label="PVF 内路径" required class="mt-12" hint="已存在的路径为替换，不存在的路径为新增；路径会转为小写">
      <UiInput v-model="f.path" mono placeholder="例如 sounds/xxx.ogg" />
    </UiFormItem>
    <UiFormItem label="备注">
      <UiInput v-model="f.note" maxlength="255" placeholder="可选" />
    </UiFormItem>
    <UiProgress v-if="f.uploading" :value="f.loaded" :max="f.total || 1" show-text />
    <div v-if="f.error" class="notice notice--danger mt-8"><UiIcon name="alert" :size="16" /><span>{{ f.error }}</span></div>
    <template #footer>
      <UiButton :disabled="f.uploading" @click="emit('update:open', false)">取消</UiButton>
      <UiButton type="primary" icon="upload" :loading="f.uploading" :disabled="!f.file" @click="submit">上传为待应用</UiButton>
    </template>
  </UiDialog>
</template>
