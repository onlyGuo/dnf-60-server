// Monaco 编辑器初始化（本地打包，worker 由 Vite 构建，不访问任何 CDN）
// 中文界面语言包必须在编辑器模块之前执行
import 'monaco-editor/nls/lang/zh-cn'
import * as monaco from 'monaco-editor/editor/editor.main'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import { scriptApi } from '../api/index.js'
import { viewingVersion } from '../stores/versionScope.js'

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === 'typescript' || label === 'javascript') return new TsWorker()
    if (label === 'json') return new JsonWorker()
    return new EditorWorker()
  },
}

// ---------------- 主题 ----------------
monaco.editor.defineTheme('dnf-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6a7a8c', fontStyle: 'italic' },
    { token: 'keyword', foreground: '2f4fd6' },
    { token: 'string', foreground: 'a3501b' },
    { token: 'number', foreground: '0b8a6a' },
  ],
  colors: {
    'editor.background': '#ffffff',
    'editorLineNumber.foreground': '#a3acbb',
    'editorLineNumber.activeForeground': '#3b4558',
    'editor.lineHighlightBackground': '#f4f7fc',
    'editorGutter.background': '#fbfcfe',
  },
})
monaco.editor.defineTheme('dnf-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6c7a90', fontStyle: 'italic' },
  ],
  colors: {
    'editor.background': '#12161d',
    'editorGutter.background': '#12161d',
    'editor.lineHighlightBackground': '#1a202b',
    'editorLineNumber.foreground': '#4b5568',
    'editorLineNumber.activeForeground': '#aab3c2',
    'editorWidget.background': '#171b23',
    'editorSuggestWidget.background': '#171b23',
    'editorHoverWidget.background': '#171b23',
  },
})

// ---------------- JavaScript 语言服务 ----------------
// monaco-editor 0.55+ 把 TS 语言服务导出在顶层 monaco.typescript，旧版本在 monaco.languages.typescript
const ts = monaco.typescript || monaco.languages.typescript
const ES2022 = 9 // ts.ScriptTarget.ES2022

ts.javascriptDefaults.setCompilerOptions({
  allowJs: true,
  checkJs: true,
  target: ES2022,
  lib: ['es2022'], // 只用 ES2022 标准库，避免出现 window/document 等 DOM 提示
  allowNonTsExtensions: true,
  noEmit: true,
  strict: false,
  noImplicitAny: false,
  // require('库名')：公共库源码以 file:///node_modules/<库名>/index.js 注入，按 CommonJS + Node 解析
  module: 1, // CommonJS
  moduleResolution: 2, // Node
  maxNodeModuleJsDepth: 2,
})
ts.javascriptDefaults.setDiagnosticsOptions({
  noSemanticValidation: false,
  noSyntaxValidation: false,
  // 每个脚本都是独立运行的，但在语言服务里共享全局作用域：忽略跨文件的重复声明
  diagnosticCodesToIgnore: [2393, 2451, 2300, 2441, 2725, 1108, 1375, 1378, 80001, 80002, 7016],
})
ts.javascriptDefaults.setEagerModelSync(true)

let typingsLib = null
let typingsPromise = null
let typingsError = ''

// ---------------- 公共库源码（require 补全） ----------------
/** name → { content, lib: IDisposable | null } */
const libraries = new Map()
/** 正在编辑的公共库：不注入（编辑器模型本身就是它，重复注入会冲突、提示过期） */
let activeLibrary = null
const libUri = (name) => `file:///node_modules/${name}/index.js`

function injectLibrary(name) {
  const e = libraries.get(name)
  if (!e) return
  e.lib?.dispose()
  e.lib = name === activeLibrary ? null : ts.javascriptDefaults.addExtraLib(e.content, libUri(name))
}

function applyLibrarySources(list) {
  const seen = new Set()
  for (const l of Array.isArray(list) ? list : []) {
    if (!l || !l.name || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(l.name)) continue
    seen.add(l.name)
    const content = String(l.content ?? '')
    const old = libraries.get(l.name)
    if (old && old.content === content && (old.lib || l.name === activeLibrary)) continue
    old?.lib?.dispose()
    libraries.set(l.name, { content, lib: null })
    injectLibrary(l.name)
  }
  // 已删除的库
  for (const [name, e] of libraries) {
    if (!seen.has(name)) {
      e.lib?.dispose()
      libraries.delete(name)
    }
  }
}

/**
 * 设置当前正在编辑的公共库名（null 表示不是公共库）。
 * 被编辑的库从 extraLib 中移除；之前编辑的库恢复注入（内容为最近一次从服务端取到的版本）。
 */
export function setActiveLibrary(name) {
  const next = name || null
  if (next === activeLibrary) return
  const prev = activeLibrary
  activeLibrary = next
  if (prev) injectLibrary(prev)
  if (next) injectLibrary(next)
}

/** 编辑器卸载时调用：只有当前登记的仍是该库时才清除（切换脚本时新编辑器可能先登记） */
export function releaseActiveLibrary(name) {
  if (name && activeLibrary === name) setActiveLibrary(null)
}

/** 更新单个库的源码（保存公共库后调用，不必重新拉取全部） */
export function updateLibrarySource(name, content) {
  if (!name) return
  const old = libraries.get(name)
  old?.lib?.dispose()
  libraries.set(name, { content: String(content ?? ''), lib: null })
  injectLibrary(name)
}

/** 从服务端取 d.ts 与全部公共库源码并注入（重复调用 force=true 会刷新，例如保存公共库后） */
let typingsVersion = null
export async function loadTypings(force = false) {
  // 公共库按客户端版本隔离：查看的版本变了就重新拉取
  if (typingsPromise && !force && typingsVersion === viewingVersion.value) return typingsPromise
  typingsVersion = viewingVersion.value
  typingsPromise = (async () => {
    const [typ, libs] = await Promise.allSettled([scriptApi.typings(), scriptApi.librarySources()])
    if (libs.status === 'fulfilled') applyLibrarySources(libs.value)
    if (typ.status === 'fulfilled') {
      typingsLib?.dispose()
      typingsLib = ts.javascriptDefaults.addExtraLib(String(typ.value), 'file:///typings/dnf-api.d.ts')
      typingsError = ''
      return true
    }
    typingsError = typ.reason?.message || '加载失败'
    typingsPromise = null
    return false
  })()
  return typingsPromise
}
export const typingsStatus = () => ({ loaded: !!typingsLib, error: typingsError, libraries: libraries.size })

export { monaco }
export default monaco
