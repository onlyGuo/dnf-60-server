<script setup vapor>
import { reactive, ref, computed, onMounted } from 'vue'
import UiIcon from './UiIcon.vue'
import UiSpinner from './UiSpinner.vue'

/**
 * 懒加载树（内部拍平成列表渲染，不递归组件，节点多时也流畅）。
 * 节点：{ key, label, leaf?, icon?, desc?, data? }
 */
const props = defineProps({
  load: { type: Function, required: true },
  selectedKey: { type: [String, Number, null], default: null },
  rootLabel: String,
  emptyText: { type: String, default: '空目录' },
  /** 动态节点标记：(node) => ({ badge, badgeType, badgeTitle, cls })，依赖的响应式数据变化时自动刷新 */
  nodeMeta: Function,
})
const emit = defineEmits(['select', 'toggle'])

const children = reactive(new Map()) // key -> nodes[]
const expanded = reactive(new Set())
const loading = reactive(new Set())
const errors = reactive(new Map())
const ROOT = '\u0000root'
const rootLoading = ref(false)

async function loadChildren(node) {
  const key = node ? node.key : ROOT
  if (loading.has(key)) return
  loading.add(key)
  if (!node) rootLoading.value = true
  try {
    const list = await props.load(node)
    children.set(key, Array.isArray(list) ? list : [])
    errors.delete(key)
  } catch (e) {
    errors.set(key, e?.message || '加载失败')
    children.set(key, [])
  } finally {
    loading.delete(key)
    if (!node) rootLoading.value = false
  }
}

const rows = computed(() => {
  const out = []
  const walk = (key, depth) => {
    const list = children.get(key) || []
    for (const n of list) {
      out.push({ node: n, depth, meta: props.nodeMeta ? props.nodeMeta(n) : null })
      if (!n.leaf && expanded.has(n.key)) {
        if (loading.has(n.key) && !children.has(n.key)) out.push({ loading: true, depth: depth + 1, key: n.key + '\u0000l' })
        else if ((children.get(n.key) || []).length === 0) out.push({ empty: true, depth: depth + 1, key: n.key + '\u0000e', text: errors.get(n.key) })
        else walk(n.key, depth + 1)
      }
    }
  }
  walk(ROOT, 0)
  return out
})

async function toggle(n) {
  if (n.leaf) return
  if (expanded.has(n.key)) expanded.delete(n.key)
  else {
    expanded.add(n.key)
    if (!children.has(n.key)) await loadChildren(n)
  }
  emit('toggle', n, expanded.has(n.key))
}
function select(n) {
  emit('select', n)
  if (!n.leaf && !expanded.has(n.key)) toggle(n)
}
/** 重新加载某节点（null 为根） */
async function reload(key = null) {
  if (key === null || key === ROOT) {
    const keep = new Set(expanded)
    children.clear()
    await loadChildren(null)
    for (const k of keep) {
      const n = findNode(k)
      if (n) await loadChildren(n)
    }
    return
  }
  const n = findNode(key)
  if (n) await loadChildren(n)
}
function findNode(key) {
  for (const list of children.values()) {
    const n = list.find((x) => x.key === key)
    if (n) return n
  }
  return null
}
/** 依次展开路径上的节点（keys 自上而下） */
async function expandPath(keys) {
  for (const k of keys) {
    const n = findNode(k)
    if (!n || n.leaf) continue
    expanded.add(k)
    if (!children.has(k)) await loadChildren(n)
  }
}
onMounted(() => loadChildren(null))
defineExpose({ reload, expandPath })
</script>

<template>
  <div class="ui-tree">
    <div v-if="rootLoading && !rows.length" class="ui-tree__tip"><UiSpinner :size="14" text="加载中…" /></div>
    <div v-else-if="!rows.length" class="ui-tree__tip muted">{{ errors.get(ROOT) || emptyText }}</div>
    <template v-for="r in rows" :key="r.node ? r.node.key : r.key">
      <div v-if="r.node" class="ui-tree__node" :class="[r.meta?.cls || r.node.cls, { 'is-selected': r.node.key === selectedKey }]"
        :style="{ paddingLeft: 6 + r.depth * 16 + 'px' }" :title="r.node.title || r.node.label" @click="select(r.node)">
        <span class="ui-tree__arrow" :class="{ 'is-open': expanded.has(r.node.key), 'is-leaf': r.node.leaf }" @click.stop="toggle(r.node)">
          <UiSpinner v-if="loading.has(r.node.key)" :size="10" />
          <UiIcon v-else-if="!r.node.leaf" name="chevronRight" :size="12" :stroke="2.5" />
        </span>
        <UiIcon class="ui-tree__icon" :name="r.node.icon || (r.node.leaf ? 'file' : expanded.has(r.node.key) ? 'folderOpen' : 'folder')" :size="14" />
        <span class="ui-tree__label ellipsis">{{ r.node.label }}</span>
        <span v-if="r.meta?.badge || r.node.badge" class="ui-tree__badge" :class="'is-' + (r.meta?.badgeType || r.node.badgeType || 'primary')"
          :title="r.meta?.badgeTitle || r.node.badgeTitle || null">{{ r.meta?.badge || r.node.badge }}</span>
        <span v-if="r.node.desc" class="ui-tree__desc">{{ r.node.desc }}</span>
      </div>
      <div v-else-if="r.loading" class="ui-tree__tip" :style="{ paddingLeft: 24 + r.depth * 16 + 'px' }"><UiSpinner :size="12" /></div>
      <div v-else class="ui-tree__tip muted" :style="{ paddingLeft: 24 + r.depth * 16 + 'px' }">{{ r.text || emptyText }}</div>
    </template>
  </div>
</template>
