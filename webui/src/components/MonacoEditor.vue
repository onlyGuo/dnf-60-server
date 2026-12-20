<script setup vapor>
import { ref, watch, onMounted, onBeforeUnmount, shallowRef } from 'vue'
import { theme } from '../stores/theme.js'
import UiSpinner from './UiSpinner.vue'

/**
 * Monaco 编辑器封装。
 *  - header：隐藏在第 1 行之前的文本（例如 JSDoc 类型注释，让 handle(s, pkt) 的参数获得类型），
 *    不显示、不计入行号、不随 v-model 输出
 *  - Ctrl+S → save，Ctrl+Enter → run(选中文本或全部)
 */
const props = defineProps({
  modelValue: { type: String, default: '' },
  language: { type: String, default: 'plaintext' },
  readOnly: Boolean,
  /** 模型 URI（JS 需以 .js 结尾，语言服务据此判断文件类型）；变化时重建模型 */
  path: String,
  header: { type: String, default: '' },
  minimap: Boolean,
  wordWrap: { type: String, default: 'off' },
  fontSize: { type: Number, default: 13 },
  lineNumbers: { type: Boolean, default: true },
  options: { type: Object, default: () => ({}) },
  placeholder: String,
})
const emit = defineEmits(['update:modelValue', 'ready', 'save', 'run', 'cursor'])

const el = ref(null)
const loading = ref(true)
const loadError = ref('')
let monaco = null
const editorRef = shallowRef(null)
let editor = null
let model = null
let lastEmitted = null
let silent = false
let disposed = false
let seq = 0
const headerLines = () => (props.header ? props.header.split('\n').length - 1 : 0)

function ext() {
  return { javascript: 'js', typescript: 'ts', sql: 'sql', json: 'json', xml: 'xml', ini: 'ini', html: 'html' }[props.language] || 'txt'
}
function makeUri() {
  if (props.path) {
    const u = monaco.Uri.parse(props.path)
    const exist = monaco.editor.getModel(u)
    if (!exist || exist === model) return u
  }
  return monaco.Uri.parse(`file:///editor/m${Date.now().toString(36)}${++seq}.${ext()}`)
}
function fullText(v) {
  return (props.header || '') + (v ?? '')
}
function strip(text) {
  const h = props.header
  return h && text.startsWith(h) ? text.slice(h.length) : text
}
function applyHidden() {
  if (!editor) return
  const n = headerLines()
  // setHiddenAreas 是 CodeEditorWidget 的公开方法（monaco.d.ts 未声明），用于隐藏类型注释头
  if (typeof editor.setHiddenAreas === 'function') {
    editor.setHiddenAreas(n > 0 ? [{ startLineNumber: 1, startColumn: 1, endLineNumber: n, endColumn: 1 }] : [], 'dnf-header')
  }
  editor.updateOptions({ lineNumbers: props.lineNumbers ? (n > 0 ? (x) => (x > n ? String(x - n) : '') : 'on') : 'off' })
}
function createModel() {
  const old = model
  model = monaco.editor.createModel(fullText(props.modelValue), props.language, makeUri())
  lastEmitted = props.modelValue
  prevFull = model.getValue()
  model.onDidChangeContent(() => {
    if (silent) {
      prevFull = model.getValue()
      return
    }
    const text = model.getValue()
    if (props.header && !text.startsWith(props.header)) {
      // 编辑触及了隐藏头（全选后输入、在第一行行首退格等）：恢复隐藏头，只保留用户内容
      repairHeader(prevFull, text)
      return
    }
    prevFull = text
    const v = strip(text)
    lastEmitted = v
    emit('update:modelValue', v)
  })
  if (editor) {
    editor.setModel(model)
    applyHidden()
    const n = headerLines()
    if (n) editor.setPosition({ lineNumber: n + 1, column: 1 })
  }
  old?.dispose()
}
let prevFull = ''
let repairing = false
function repairHeader(prev, next) {
  const h = props.header
  // 找出这次编辑替换的区间：prev[p, prev.length - s) → next[p, next.length - s)
  let p = 0
  const max = Math.min(prev.length, next.length)
  while (p < max && prev.charCodeAt(p) === next.charCodeAt(p)) p++
  let s = 0
  while (s < max - p && prev.charCodeAt(prev.length - 1 - s) === next.charCodeAt(next.length - 1 - s)) s++
  const inserted = next.slice(p, next.length - s)
  const prevEnd = prev.length - s
  const keptHead = p > h.length ? prev.slice(h.length, p) : ''
  const user = keptHead + inserted + prev.slice(Math.max(h.length, prevEnd))
  const caret = h.length + keptHead.length + inserted.length
  if (repairing) return
  repairing = true
  queueMicrotask(() => {
    repairing = false
    if (!model || model.isDisposed()) return
    silent = true
    try {
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text: h + user }], () => null)
      model.pushStackElement()
    } finally {
      silent = false
    }
    prevFull = model.getValue()
    applyHidden()
    editor?.setPosition(model.getPositionAt(caret))
    lastEmitted = user
    emit('update:modelValue', user)
  })
}

onMounted(async () => {
  try {
    const mod = await import('../monaco/index.js')
    monaco = mod.monaco
  } catch (e) {
    loadError.value = '编辑器加载失败：' + (e?.message || e)
    loading.value = false
    return
  }
  if (disposed || !el.value) return
  createModel()
  editor = monaco.editor.create(el.value, {
    model,
    theme: theme.value === 'dark' ? 'dnf-dark' : 'dnf-light',
    readOnly: props.readOnly,
    automaticLayout: true,
    minimap: { enabled: props.minimap },
    wordWrap: props.wordWrap,
    fontSize: props.fontSize,
    fontFamily: "'Cascadia Mono', 'JetBrains Mono', Consolas, 'Microsoft YaHei Mono', monospace",
    tabSize: 2,
    scrollBeyondLastLine: false,
    renderWhitespace: 'selection',
    fixedOverflowWidgets: true,
    smoothScrolling: true,
    contextmenu: true,
    placeholder: props.placeholder,
    // 滚动条始终可见；滚到边界后把滚轮交还给页面
    scrollbar: { vertical: 'visible', horizontal: 'visible', verticalScrollbarSize: 12, horizontalScrollbarSize: 12, useShadows: true, alwaysConsumeMouseWheel: false },
    ...props.options,
  })
  editorRef.value = editor
  applyHidden()
  const n = headerLines()
  if (n) editor.setPosition({ lineNumber: n + 1, column: 1 })
  const { KeyMod, KeyCode } = monaco
  editor.addAction({ id: 'dnf.save', label: '保存', keybindings: [KeyMod.CtrlCmd | KeyCode.KeyS], run: () => emit('save') })
  editor.addAction({
    id: 'dnf.run',
    label: '执行',
    keybindings: [KeyMod.CtrlCmd | KeyCode.Enter],
    run: () => {
      const sel = editor.getSelection()
      const text = sel && !sel.isEmpty() ? model.getValueInRange(sel) : strip(model.getValue())
      emit('run', text)
    },
  })
  editor.onDidChangeCursorPosition((e) => emit('cursor', { line: e.position.lineNumber - headerLines(), column: e.position.column }))
  // 选区不能进入隐藏头（Ctrl+A 全选时只选中可见内容，复制/替换都不会带上隐藏头）
  editor.onDidChangeCursorSelection((e) => {
    const n = headerLines()
    if (!n || !model) return
    const sels = editor.getSelections() || []
    if (!sels.some((x) => x.startLineNumber <= n || x.endLineNumber <= n)) return
    const first = { lineNumber: n + 1, column: 1 }
    editor.setSelections(sels.map((x) => {
      const clamp = (ln, col) => (ln <= n ? first : { lineNumber: ln, column: col })
      const a = clamp(x.selectionStartLineNumber, x.selectionStartColumn)
      const b = clamp(x.positionLineNumber, x.positionColumn)
      return new monaco.Selection(a.lineNumber, a.column, b.lineNumber, b.column)
    }))
  })
  loading.value = false
  emit('ready', editor, monaco)
})

watch(() => props.modelValue, (v) => {
  if (!model || v === lastEmitted) return
  lastEmitted = v
  silent = true
  try {
    // 用编辑操作替换全文，保留撤销历史
    model.pushStackElement()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: fullText(v) }], () => null)
    model.pushStackElement()
    applyHidden()
  } finally {
    silent = false
  }
})
watch(() => props.path, () => { if (monaco && editor) createModel() })
watch(() => props.header, () => {
  if (!model) return
  silent = true
  model.setValue(fullText(lastEmitted ?? props.modelValue))
  silent = false
  applyHidden()
})
watch(() => props.language, (l) => { if (model) monaco.editor.setModelLanguage(model, l) })
watch(() => props.readOnly, (v) => editor?.updateOptions({ readOnly: v }))
watch(() => props.wordWrap, (v) => editor?.updateOptions({ wordWrap: v }))
watch(theme, (t) => monaco?.editor.setTheme(t === 'dark' ? 'dnf-dark' : 'dnf-light'))

onBeforeUnmount(() => {
  disposed = true
  editor?.dispose()
  model?.dispose()
  editor = null
  model = null
})

/** 设置诊断标记（行列以用户可见内容为准，自动加上隐藏头的行数） */
function setMarkers(list, owner = 'server') {
  if (!monaco || !model) return
  const n = headerLines()
  monaco.editor.setModelMarkers(model, owner, (list || []).map((d) => ({
    severity: d.severity ?? monaco.MarkerSeverity.Error,
    message: d.message,
    startLineNumber: (d.line || 1) + n,
    startColumn: d.column || 1,
    endLineNumber: (d.endLine || d.line || 1) + n,
    endColumn: d.endColumn && (d.endLine !== d.line || d.endColumn > d.column) ? d.endColumn : (d.column || 1) + 1,
  })))
}
function revealLine(line) {
  if (!editor) return
  const l = line + headerLines()
  editor.revealLineInCenter(l)
  editor.setPosition({ lineNumber: l, column: 1 })
  editor.focus()
}
function getValue() {
  return model ? strip(model.getValue()) : props.modelValue
}
defineExpose({ setMarkers, revealLine, getValue, focus: () => editor?.focus(), getEditor: () => editor, getMonaco: () => monaco, layout: () => editor?.layout() })
</script>

<template>
  <div class="monaco-host">
    <div ref="el" class="monaco-host__el"></div>
    <div v-if="loading" class="monaco-host__loading"><UiSpinner :size="18" text="正在加载编辑器…" /></div>
    <div v-if="loadError" class="monaco-host__loading danger-text">{{ loadError }}</div>
  </div>
</template>
