<script setup vapor>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { theme } from '../stores/theme.js'
import UiSpinner from './UiSpinner.vue'

/** Monaco 差异对比（左：original，右：modified，只读） */
const props = defineProps({
  original: { type: String, default: '' },
  modified: { type: String, default: '' },
  language: { type: String, default: 'plaintext' },
  sideBySide: { type: Boolean, default: true },
})
const el = ref(null)
const loading = ref(true)
let monaco, diff, mo, mm, disposed = false

onMounted(async () => {
  const mod = await import('../monaco/index.js')
  monaco = mod.monaco
  if (disposed || !el.value) return
  // JS 对比模型放在 file:///diff/ 下，require('库名') 能按 node_modules 解析，不会出现「找不到模块」波浪线
  const lang = props.language
  const ext = { javascript: 'js', sql: 'sql', json: 'json' }[lang] || 'txt'
  const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  mo = monaco.editor.createModel(props.original, lang, monaco.Uri.parse(`file:///diff/${tag}-original.${ext}`))
  mm = monaco.editor.createModel(props.modified, lang, monaco.Uri.parse(`file:///diff/${tag}-modified.${ext}`))
  diff = monaco.editor.createDiffEditor(el.value, {
    theme: theme.value === 'dark' ? 'dnf-dark' : 'dnf-light',
    readOnly: true,
    originalEditable: false,
    automaticLayout: true,
    renderSideBySide: props.sideBySide,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize: 13,
    fontFamily: "'Cascadia Mono', 'JetBrains Mono', Consolas, monospace",
    renderOverviewRuler: true,
    ignoreTrimWhitespace: false,
    scrollbar: { vertical: 'visible', horizontal: 'visible', verticalScrollbarSize: 12, horizontalScrollbarSize: 12, alwaysConsumeMouseWheel: false },
  })
  diff.setModel({ original: mo, modified: mm })
  loading.value = false
})
watch(() => props.original, (v) => mo?.setValue(v))
watch(() => props.modified, (v) => mm?.setValue(v))
watch(() => props.sideBySide, (v) => diff?.updateOptions({ renderSideBySide: v }))
watch(theme, (t) => monaco?.editor.setTheme(t === 'dark' ? 'dnf-dark' : 'dnf-light'))
onBeforeUnmount(() => {
  disposed = true
  diff?.dispose()
  mo?.dispose()
  mm?.dispose()
})
</script>

<template>
  <div class="monaco-host">
    <div ref="el" class="monaco-host__el"></div>
    <div v-if="loading" class="monaco-host__loading"><UiSpinner :size="18" text="正在加载对比视图…" /></div>
  </div>
</template>
