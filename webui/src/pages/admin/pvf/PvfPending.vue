<script setup vapor>
import { ref, computed, watch } from 'vue'
import { pvfApi } from '../../../api/index.js'
import { fmtBytes, fmtTime, fmtAgo, shortHash } from '../../../utils/format.js'
import UiButton from '../../../components/UiButton.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiTag from '../../../components/UiTag.vue'
import UiInput from '../../../components/UiInput.vue'
import UiEmpty from '../../../components/UiEmpty.vue'
import UiSpinner from '../../../components/UiSpinner.vue'
import MonacoDiff from '../../../components/MonacoDiff.vue'

/** 待应用变更：列表 + 差异（Monaco diff）+ 撤销 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  loading: Boolean,
  selected: { type: String, default: '' },
  canWrite: Boolean,
  applying: Boolean,
})
const emit = defineEmits(['update:selected', 'discard', 'open', 'refresh', 'apply'])

const q = ref('')
const filtered = computed(() => {
  const k = q.value.trim().toLowerCase()
  return k ? props.items.filter((p) => p.path.includes(k) || (p.note || '').toLowerCase().includes(k) || (p.updatedBy || '').toLowerCase().includes(k)) : props.items
})
const counts = computed(() => {
  const c = { modify: 0, add: 0, delete: 0, conflict: 0 }
  for (const p of props.items) {
    c[kindOf(p)]++
    if (p.conflict) c.conflict++
  }
  return c
})
function kindOf(p) {
  return p.op === 'delete' ? 'delete' : p.existsInPvf ? 'modify' : 'add'
}
const KIND = { modify: { label: '修改', type: 'warning' }, add: { label: '新增', type: 'success' }, delete: { label: '删除', type: 'danger' } }

const diff = ref(null)
const diffLoading = ref(false)
const diffError = ref('')
const sideBySide = ref(window.innerWidth > 1500)
let seq = 0
watch(() => props.items, (list) => {
  if (props.selected && !list.some((x) => x.path === props.selected)) emit('update:selected', list[0]?.path || '')
  else if (!props.selected && list.length) emit('update:selected', list[0].path)
})
async function loadDiff(p) {
  const my = ++seq
  diff.value = null
  diffError.value = ''
  if (!p) return
  diffLoading.value = true
  try {
    const d = await pvfApi.diff(p)
    if (my === seq) diff.value = d
  } catch (e) {
    if (my === seq) diffError.value = e.message
  } finally {
    if (my === seq) diffLoading.value = false
  }
}
const language = computed(() => (/\.xml$/i.test(props.selected) ? 'xml' : 'ini'))
const cur = computed(() => props.items.find((x) => x.path === props.selected) || null)
watch(() => props.selected, (p) => loadDiff(p), { immediate: true })
</script>

<template>
  <div class="pvf-pending">
    <aside class="pvf-pending__side">
      <div class="pvf-pending__summary">
        <div><b>{{ items.length }}</b><span>待应用</span></div>
        <div class="is-warn"><b>{{ counts.modify }}</b><span>修改</span></div>
        <div class="is-ok"><b>{{ counts.add }}</b><span>新增</span></div>
        <div class="is-bad"><b>{{ counts.delete }}</b><span>删除</span></div>
        <div :class="{ 'is-bad': counts.conflict }"><b>{{ counts.conflict }}</b><span>冲突</span></div>
      </div>
      <div class="flex gap-8" style="padding: 8px">
        <UiInput v-model="q" size="sm" icon="search" clearable placeholder="筛选路径 / 备注 / 修改人" />
        <UiButton size="sm" square icon="refresh" title="刷新" :loading="loading" @click="emit('refresh')" />
      </div>
      <div class="pane-body">
        <div v-if="loading && !items.length" class="center" style="padding: 24px"><UiSpinner :size="16" /></div>
        <UiEmpty v-else-if="!items.length" icon="checkCircle" text="没有待应用的变更" desc="在「文件浏览」中编辑 PVF 文件并按 Ctrl+S 保存，变更会先出现在这里，审阅后再一键应用。" compact />
        <div v-for="p in filtered" :key="p.path" class="pvf-pend" :class="{ 'is-active': p.path === selected, 'is-conflict': p.conflict }" @click="emit('update:selected', p.path)">
          <div class="pvf-pend__top">
            <UiTag size="sm" :type="KIND[kindOf(p)].type">{{ KIND[kindOf(p)].label }}</UiTag>
            <span class="pvf-pend__path mono ellipsis" :title="p.path">{{ p.path }}</span>
            <UiTag v-if="p.conflict" size="sm" type="danger" title="保存后原文件又发生了变化">冲突</UiTag>
          </div>
          <div v-if="p.note" class="pvf-pend__note ellipsis" :title="p.note">{{ p.note }}</div>
          <div class="pvf-pend__meta">
            <span>{{ p.op === 'delete' ? '—' : fmtBytes(p.size) }}</span>
            <span v-if="p.charset">{{ p.charset }}</span>
            <span v-else-if="p.op !== 'delete'">二进制</span>
            <span><UiIcon name="user" :size="11" /> {{ p.updatedBy || '—' }}</span>
            <span :title="fmtTime(p.updatedAt)">{{ fmtAgo(p.updatedAt) }}</span>
          </div>
        </div>
      </div>
      <div v-if="canWrite && items.length" class="pvf-pending__foot">
        <UiButton type="danger" icon="zap" block :disabled="applying" @click="emit('apply')">一键应用 {{ items.length }} 个变更</UiButton>
      </div>
    </aside>

    <section class="pvf-pending__main">
      <template v-if="cur">
        <div class="pane-head">
          <UiTag size="sm" :type="KIND[kindOf(cur)].type">{{ KIND[kindOf(cur)].label }}</UiTag>
          <span class="pane-head__title mono ellipsis" :title="cur.path">{{ cur.path }}</span>
          <span v-if="diff && !diff.binary && diff.addedLines !== undefined" class="pvf-diffstat"><b class="success-text">+{{ diff.addedLines }}</b> <b class="danger-text">−{{ diff.removedLines }}</b></span>
          <span class="right flex gap-4">
            <UiButton v-if="diff && !diff.binary && diff.original !== null && diff.modified !== null" size="sm" :type="sideBySide ? 'default' : 'ghost'" icon="sidebar" @click="sideBySide = !sideBySide">{{ sideBySide ? '并排' : '行内' }}</UiButton>
            <UiButton size="sm" icon="fileText" @click="emit('open', cur)">在编辑器中打开</UiButton>
            <UiButton v-if="canWrite" size="sm" type="danger" icon="undo" :disabled="applying" @click="emit('discard', cur)">撤销此变更</UiButton>
          </span>
        </div>
        <div class="pvf-diff-meta">
          <span>原文 <b class="mono">{{ diff?.originalSize === null || diff?.originalSize === undefined ? '（不存在）' : fmtBytes(diff.originalSize) }}</b> <span class="mono muted" :title="diff?.originalSha256">{{ shortHash(diff?.originalSha256, 12) }}</span></span>
          <UiIcon name="arrowRight" :size="13" class="muted" />
          <span>新文 <b class="mono">{{ diff?.newSize === null || diff?.newSize === undefined ? '（删除）' : fmtBytes(diff.newSize) }}</b> <span class="mono muted" :title="diff?.newSha256">{{ shortHash(diff?.newSha256, 12) }}</span></span>
          <span v-if="diff?.charset" class="mono">{{ diff.charset }}</span>
          <span class="right muted">{{ cur.updatedBy }} · {{ fmtTime(cur.updatedAt) }}</span>
        </div>
        <div v-if="cur.note" class="pvf-diff-note"><UiIcon name="message" :size="13" /> {{ cur.note }}</div>
        <div v-if="cur.conflict" class="notice notice--danger pvf-diff-notice"><UiIcon name="alert" :size="16" />
          <span>冲突：保存这个变更后，PVF 中的原文件又发生了变化（当前 SHA-256 {{ shortHash(cur.currentSha256, 12) }}，保存时 {{ shortHash(cur.origSha256, 12) }}）。下面的「原文」是当前 PVF 中的版本。重新打开编辑后保存可以消除冲突，或在一键应用时选择强制应用。</span>
        </div>
        <div class="pvf-diff-body">
          <div v-if="diffLoading" class="monaco-host__loading"><UiSpinner text="正在计算差异…" /></div>
          <UiEmpty v-else-if="diffError" icon="alert" :text="diffError" />
          <UiEmpty v-else-if="diff?.binary" icon="package" text="二进制文件，无法显示文本差异" :desc="'原文 ' + (diff.originalSize ?? '—') + ' 字节 → 新文 ' + (diff.newSize ?? '—') + ' 字节，SHA-256 ' + (diff.newSha256 || '—')" />
          <MonacoDiff v-else-if="diff" :key="cur.path + ':' + cur.updatedAt" :original="diff.original ?? ''" :modified="diff.modified ?? ''" :language="language" :side-by-side="sideBySide" />
        </div>
      </template>
      <UiEmpty v-else icon="diff" text="选择左侧的变更查看差异" />
    </section>
  </div>
</template>
