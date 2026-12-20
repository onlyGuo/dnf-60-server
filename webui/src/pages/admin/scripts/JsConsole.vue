<script setup vapor>
import { ref, computed, onMounted, nextTick } from 'vue'
import { scriptApi, adminApi } from '../../../api/index.js'
import { router } from '../../../router/index.js'
import { toast } from '../../../stores/toast.js'
import { loadTypings } from '../../../monaco/index.js'
import { fmtClock, copyText, truncate } from '../../../utils/format.js'
import { CONSOLE_SAMPLE, CONSOLE_HEADER } from './templates.js'
import MonacoEditor from '../../../components/MonacoEditor.vue'
import UiButton from '../../../components/UiButton.vue'
import UiSelect from '../../../components/UiSelect.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiTag from '../../../components/UiTag.vue'
import UiEmpty from '../../../components/UiEmpty.vue'
import ScriptLogPanel from './ScriptLogPanel.vue'

const HKEY = 'dnf.console.history'
const code = ref(localStorage.getItem('dnf.console.draft') || CONSOLE_SAMPLE)
const sessions = ref([])
const sessionId = ref(router.current.query.session ? Number(router.current.query.session) : null)
const running = ref(false)
const outputs = ref([])
const history = ref(loadHistory())
const outBox = ref(null)

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HKEY) || '[]') } catch { return [] }
}
async function loadSessions() {
  try {
    sessions.value = await adminApi.sessions({ silent: true })
  } catch {
    sessions.value = []
  }
}
const sessionOptions = computed(() => {
  const opts = sessions.value.map((s) => ({
    value: s.id,
    label: `#${s.id} ${s.username || '未登录'}${s.characterName ? ' / ' + s.characterName : ''}`,
    desc: s.scope === 'CHANNEL' ? '频道 ' + (s.channelId ?? '') : '网关',
  }))
  if (sessionId.value && !opts.some((o) => o.value === sessionId.value)) opts.unshift({ value: sessionId.value, label: `#${sessionId.value}（已离线）`, desc: '' })
  return opts
})
function onChange(v) {
  code.value = v
  localStorage.setItem('dnf.console.draft', v)
}
async function run(text) {
  const src = (typeof text === 'string' && text.trim() ? text : code.value).trim()
  if (!src) return toast.warning('请输入代码')
  running.value = true
  outputs.value = [...outputs.value, { id: Date.now() + Math.random(), code: src, sessionId: sessionId.value, at: Date.now(), result: '', elapsedMs: 0, error: false, pending: true }].slice(-100)
  const entry = outputs.value[outputs.value.length - 1] // 响应式代理
  scrollOut()
  try {
    const r = await scriptApi.eval(src, sessionId.value)
    entry.result = r.result
    entry.elapsedMs = r.elapsedMs
    entry.error = typeof r.result === 'string' && r.result.startsWith('错误:')
  } catch (e) {
    entry.result = e.message
    entry.error = true
  } finally {
    entry.pending = false
    running.value = false
    scrollOut()
  }
  const h = [src, ...history.value.filter((x) => x !== src)].slice(0, 40)
  history.value = h
  localStorage.setItem(HKEY, JSON.stringify(h))
}
function scrollOut() {
  nextTick(() => { if (outBox.value) outBox.value.scrollTop = outBox.value.scrollHeight })
}
function useHistory(h) {
  if (!h) return
  code.value = h
  localStorage.setItem('dnf.console.draft', h)
}
async function copy(t) {
  if (await copyText(t)) toast.success('已复制')
}
const historyOptions = computed(() => history.value.map((h) => ({ label: truncate(h.replace(/\s+/g, ' '), 70), value: h })))
const sessLabel = (id) => (id ? '会话 #' + id : '全局（lane-0）')
onMounted(() => { loadSessions(); loadTypings() })
</script>

<template>
  <div class="js-console">
    <div class="js-console__left">
      <div class="pane-head">
        <span class="pane-head__title"><UiIcon name="terminal" :size="15" /> JS 控制台</span>
        <span class="muted small">在服务端脚本引擎中执行（已记入审计日志）</span>
      </div>
      <div class="js-console__bar">
        <span class="small muted">目标会话</span>
        <UiSelect v-model="sessionId" :options="sessionOptions" filterable clearable placeholder="不指定（s = null）" size="sm" pop-width="340px" style="width: 240px" />
        <UiButton size="sm" type="ghost" square icon="refresh" title="刷新会话列表" @click="loadSessions" />
        <UiSelect :model-value="null" :options="historyOptions" size="sm" placeholder="历史记录" filterable pop-width="480px" style="width: 120px" empty-text="暂无历史" @update:model-value="useHistory" />
        <UiButton class="right" type="primary" size="sm" icon="play" :loading="running" @click="run()">执行</UiButton>
      </div>
      <div class="js-console__editor">
        <MonacoEditor :model-value="code" language="javascript" path="file:///console/console.js" :header="CONSOLE_HEADER" @update:model-value="onChange" @run="run" />
      </div>
      <div class="hint-bar"><span class="ellipsis" title="指定会话时在该玩家的业务线程中执行，变量 s 为该会话，执行后自动保存存档"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 执行选中代码或全部 · 指定会话时在该玩家的业务线程中执行，变量 <code>s</code> 为该会话，执行后自动保存存档</span></div>
    </div>
    <div class="js-console__right">
      <div class="pane-head">
        <span class="pane-head__title">执行结果</span>
        <button v-if="outputs.length" type="button" class="ui-link-btn small right" @click="outputs = []">清空</button>
      </div>
      <div ref="outBox" class="js-console__out">
        <UiEmpty v-if="!outputs.length" compact icon="terminal" text="执行结果会显示在这里" />
        <div v-for="o in outputs" :key="o.id" class="js-out" :class="{ 'is-error': o.error }">
          <div class="js-out__head">
            <span class="mono">{{ fmtClock(o.at) }}</span>
            <UiTag size="sm">{{ sessLabel(o.sessionId) }}</UiTag>
            <span v-if="o.pending" class="muted"><UiIcon name="refresh" spin :size="11" /> 执行中…</span>
            <span v-else class="muted">{{ o.elapsedMs }} ms</span>
            <button type="button" class="ui-link-btn small right" @click="useHistory(o.code)">再次编辑</button>
            <button v-if="!o.pending" type="button" class="ui-link-btn small" @click="copy(o.result)">复制结果</button>
          </div>
          <pre class="js-out__code">{{ truncate(o.code, 400) }}</pre>
          <pre v-if="!o.pending" class="js-out__result">{{ o.result === '' ? '(无返回值)' : o.result }}</pre>
        </div>
      </div>
      <ScriptLogPanel class="js-console__logs" :script="null" source="console.js" :closable="false" />
    </div>
  </div>
</template>
