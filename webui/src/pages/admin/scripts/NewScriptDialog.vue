<script setup vapor>
import { ref, reactive, computed, watch } from 'vue'
import { SCRIPT_SCOPES } from '../../../utils/constants.js'
import { hex } from '../../../utils/format.js'
import { TEMPLATES, parsePacketId } from './templates.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiInput from '../../../components/UiInput.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiFormItem from '../../../components/UiFormItem.vue'
import UiIcon from '../../../components/UiIcon.vue'

/** 新建脚本：选择模板，或「从协议号新建」 */
const props = defineProps({ open: Boolean, scripts: { type: Array, default: () => [] }, preset: { type: Object, default: null } })
const emit = defineEmits(['update:open', 'create', 'open-existing'])

const mode = ref('PROTOCOL')
const f = reactive({ scope: 'CHANNEL', cls: 1, packetId: '', name: '', title: '' })
const err = reactive({ packetId: '', name: '' })
const MODES = [
  { key: 'PROTOCOL', icon: 'code', title: '协议处理器', desc: 'function handle(s, pkt) {}，处理某个协议号的上行包' },
  { key: 'FROM_ID', icon: 'hash', title: '从协议号新建', desc: '输入来源与协议号，自动生成常量名，检查是否已存在' },
  { key: 'LIBRARY', icon: 'package', title: '公共库', desc: 'module.exports = {}，供其他脚本 require 复用' },
  { key: 'EVENT', icon: 'zap', title: '事件脚本', desc: '连接、断开、定时、未处理协议等事件' },
]
const scopeOptions = Object.entries(SCRIPT_SCOPES).map(([value, label]) => ({ label: label + '（' + value + '）', value }))
const EVENTS = ['channel.connect', 'channel.disconnect', 'bridge.connect', 'bridge.disconnect', 'packet.unhandled', 'udp.packet', 'server.start', 'server.minute']

watch(() => props.open, (v) => {
  if (!v) return
  mode.value = props.preset?.packetId !== undefined ? 'FROM_ID' : 'PROTOCOL'
  Object.assign(f, { scope: props.preset?.scope || 'CHANNEL', cls: props.preset?.cls ?? 1, packetId: props.preset?.packetId !== undefined ? String(props.preset.packetId) : '', name: '', title: '' })
  err.packetId = ''
  err.name = ''
})
const pid = computed(() => parsePacketId(f.packetId))
const existing = computed(() => {
  if (mode.value !== 'FROM_ID' && mode.value !== 'PROTOCOL') return null
  if (!Number.isInteger(pid.value)) return null
  return props.scripts.find((s) => s.kind === 'PROTOCOL' && s.scope === f.scope && s.cls === f.cls && s.packetId === pid.value) || null
})
const autoName = computed(() => (Number.isInteger(pid.value) ? `${f.scope}_${f.cls}_${pid.value}` : ''))

function submit() {
  const kind = mode.value === 'FROM_ID' ? 'PROTOCOL' : mode.value
  err.packetId = ''
  err.name = ''
  if (kind === 'PROTOCOL') {
    if (!Number.isInteger(pid.value) || pid.value < 0 || pid.value > 65535) { err.packetId = '协议号需为 0~65535（支持 0x 十六进制）'; return }
    if (existing.value) { err.packetId = '该协议已有处理脚本'; return }
  }
  const name = (f.name || (kind === 'PROTOCOL' ? autoName.value : '')).trim()
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(name)) { err.name = '只能包含字母、数字、下划线、点、横线，且以字母或下划线开头'; return }
  if (kind !== 'PROTOCOL' && props.scripts.some((s) => s.kind === kind && s.name === name)) { err.name = '已存在同名' + (kind === 'LIBRARY' ? '公共库' : '事件脚本'); return }
  emit('create', {
    kind, scope: kind === 'PROTOCOL' ? f.scope : '', cls: kind === 'PROTOCOL' ? f.cls : 0, packetId: kind === 'PROTOCOL' ? pid.value : 0,
    name, title: f.title.trim() || (kind === 'PROTOCOL' ? '协议 ' + pid.value + ' (' + hex(pid.value, 4) + ')' : name),
    category: '', description: '', enabled: true, content: TEMPLATES[kind],
  })
  emit('update:open', false)
}
</script>

<template>
  <UiDialog :open="open" title="新建脚本" width="640px" @update:open="emit('update:open', $event)">
    <div class="new-script__modes">
      <button v-for="m in MODES" :key="m.key" type="button" class="new-script__mode" :class="{ 'is-active': mode === m.key }" @click="mode = m.key">
        <UiIcon :name="m.icon" :size="18" />
        <span><b>{{ m.title }}</b><small>{{ m.desc }}</small></span>
      </button>
    </div>
    <div class="divider"></div>
    <template v-if="mode === 'PROTOCOL' || mode === 'FROM_ID'">
      <div class="form-grid form-grid--3">
        <UiFormItem label="来源"><UiSelect v-model="f.scope" :options="scopeOptions" /></UiFormItem>
        <UiFormItem label="cls"><UiInput v-model="f.cls" number type="number" min="0" max="255" /></UiFormItem>
        <UiFormItem label="协议号" required :error="err.packetId" :hint="Number.isInteger(pid) ? '十进制 ' + pid + ' · ' + hex(pid, 4) : '十进制或 0x 十六进制'">
          <UiInput v-model="f.packetId" mono autofocus placeholder="如 15 或 0x0F" :invalid="!!err.packetId" @enter="submit" />
        </UiFormItem>
      </div>
      <div v-if="existing" class="notice notice--warning mb-12">
        <UiIcon name="alert" :size="14" />
        <span>该协议已由「{{ existing.title || existing.name }}」处理。<button type="button" class="ui-link-btn" @click="emit('open-existing', existing); emit('update:open', false)">打开它</button></span>
      </div>
      <div class="form-grid form-grid--2">
        <UiFormItem label="常量名" :error="err.name" :hint="'留空使用 ' + (autoName || 'SCOPE_cls_id')"><UiInput v-model="f.name" mono :placeholder="autoName" :invalid="!!err.name" /></UiFormItem>
        <UiFormItem label="中文名称"><UiInput v-model="f.title" placeholder="可选，例如 选择频道" /></UiFormItem>
      </div>
    </template>
    <template v-else>
      <div class="form-grid form-grid--2">
        <UiFormItem :label="mode === 'LIBRARY' ? '库名（require 名称）' : '事件名'" required :error="err.name">
          <UiInput v-model="f.name" mono autofocus :placeholder="mode === 'LIBRARY' ? '例如 util2' : '例如 server.minute'" :invalid="!!err.name" @enter="submit" />
        </UiFormItem>
        <UiFormItem label="中文名称"><UiInput v-model="f.title" placeholder="可选" /></UiFormItem>
      </div>
      <div v-if="mode === 'EVENT'" class="flex wrap gap-4">
        <span class="muted small">内置事件：</span>
        <button v-for="e in EVENTS" :key="e" type="button" class="chip" :class="{ 'is-active': f.name === e }" @click="f.name = e">{{ e }}</button>
      </div>
    </template>
    <template #footer>
      <UiButton @click="emit('update:open', false)">取消</UiButton>
      <UiButton type="primary" @click="submit">创建并编辑</UiButton>
    </template>
  </UiDialog>
</template>
