<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { logs, streamState, paused, useLogStream, setPaused, clearView, MAX_LOGS } from '../../stores/logs.js'
import { adminApi } from '../../api/index.js'
import { isSuper } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { LOG_LEVELS, LOG_CATEGORIES } from '../../utils/constants.js'
import { fmtClock, fmtTime, copyText, debounce } from '../../utils/format.js'
import UiVirtualList from '../../components/UiVirtualList.vue'
import UiButton from '../../components/UiButton.vue'
import UiInput from '../../components/UiInput.vue'
import UiSelect from '../../components/UiSelect.vue'
import UiCheckbox from '../../components/UiCheckbox.vue'
import UiIcon from '../../components/UiIcon.vue'
import UiTag from '../../components/UiTag.vue'

const STATE_TEXT = { open: '实时', waiting: '等待新日志', error: '重连中', connecting: '连接中', idle: '未连接' }
const STATE_TIP = { open: '实时推送正常', waiting: '已发起实时连接，服务端会在产生新日志时开始推送', error: '实时连接中断，正在重连', connecting: '正在建立实时连接' }
const levels = ref(new Set(['INFO', 'WARN', 'ERROR']))
const cats = ref(new Set(Object.keys(LOG_CATEGORIES)))
const keyword = ref('')
const kw = ref('')
const session = ref(null)
const follow = ref(true)
const selected = ref(null)
const list = ref(null)
const setKw = debounce((v) => { kw.value = v }, 200)
watch(keyword, (v) => setKw(v))

let stop = null
onMounted(() => { stop = useLogStream() })
onBeforeUnmount(() => stop?.())

function toggle(setRef, v) {
  const s = new Set(setRef.value)
  if (s.has(v)) s.delete(v)
  else s.add(v)
  setRef.value = s
}
const sessions = computed(() => {
  const m = new Map()
  for (const e of logs.value) if (e.session) m.set(e.session, (m.get(e.session) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([s, n]) => ({ label: s, value: s, desc: String(n) }))
})
const shown = computed(() => {
  const k = kw.value.trim().toLowerCase()
  const lv = levels.value, ct = cats.value, ss = session.value
  let re = null
  if (k.startsWith('/') && k.length > 2 && k.endsWith('/')) {
    try { re = new RegExp(k.slice(1, -1), 'i') } catch { re = null }
  }
  return logs.value.filter((e) => {
    if (!lv.has(e.level)) return false
    if (e.category in LOG_CATEGORIES && !ct.has(e.category)) return false
    if (ss && e.session !== ss) return false
    if (!k) return true
    const text = e.message + ' ' + (e.session || '')
    return re ? re.test(text) : text.toLowerCase().includes(k)
  })
})
const counts = computed(() => {
  const c = { ERROR: 0, WARN: 0 }
  for (const e of logs.value) if (e.level in c) c[e.level]++
  return c
})
function onScrollState(s) {
  if (!s.atBottom && follow.value) follow.value = false
}
function togglePause() {
  setPaused(!paused.value)
}
async function clearServer() {
  if (!(await confirm({ title: '清空服务端日志', message: '清空服务端内存中保存的全部运行日志（最多 5000 条）？其他管理员也将看不到这些日志。', danger: true, confirmText: '清空' }))) return
  await adminApi.clearLogs()
  clearView()
  toast.success('服务端日志已清空')
}
function isHexMsg(e) {
  return e.category === 'packet'
}
/** 数据包日志：把十六进制部分拆成每 16 字节一行 */
function hexDump(msg) {
  const m = msg.match(/^(.*?)((?:[0-9A-Fa-f]{2}[ ]?){8,}.*)$/)
  if (!m) return { head: msg, rows: [] }
  const bytes = m[2].replace(/[^0-9A-Fa-f]/g, ' ').trim().split(/\s+/).filter((b) => /^[0-9A-Fa-f]{2}$/.test(b))
  const tail = m[2].replace(/^[0-9A-Fa-f ]+/, '')
  const rows = []
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16)
    const ascii = chunk.map((b) => { const c = parseInt(b, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : '.' }).join('')
    rows.push({ off: i.toString(16).padStart(4, '0'), hex: chunk.join(' ').padEnd(47, ' '), ascii })
  }
  return { head: m[1].trim(), rows, tail: tail.trim() }
}
async function copyLine(e) {
  if (await copyText(`${fmtTime(e.time)} [${e.level}] [${e.category}]${e.session ? '[' + e.session + ']' : ''} ${e.message}`)) toast.success('已复制')
}
function resume() {
  follow.value = true
  list.value?.scrollToBottom()
}
</script>

<template>
  <div class="logs-page">
    <div class="logs-bar">
      <div class="logs-bar__group">
        <button v-for="l in LOG_LEVELS" :key="l" type="button" class="log-chip" :class="['is-' + l.toLowerCase(), { 'is-on': levels.has(l) }]" @click="toggle(levels, l)">
          {{ l }}<span v-if="counts[l]" class="log-chip__n">{{ counts[l] }}</span>
        </button>
      </div>
      <div class="logs-bar__group">
        <button v-for="(n, c) in LOG_CATEGORIES" :key="c" type="button" class="log-chip" :class="{ 'is-on': cats.has(c) }" @click="toggle(cats, c)">{{ n }}</button>
      </div>
      <UiInput v-model="keyword" size="sm" icon="search" clearable placeholder="关键字（/正则/）" style="width: 220px" />
      <UiSelect v-model="session" size="sm" :options="sessions" filterable clearable placeholder="全部会话" pop-width="280px" style="width: 160px" />
      <span class="logs-bar__right">
        <span class="logs-state" :title="STATE_TIP[streamState] || ''">
          <i class="status-dot" :class="streamState === 'open' || streamState === 'waiting' ? 'is-on' : streamState === 'error' ? 'is-off' : 'is-warn'"></i>
          {{ STATE_TEXT[streamState] || '连接中' }}
        </span>
        <UiCheckbox v-model="follow" label="自动滚动" />
        <UiButton size="sm" :type="paused ? 'warning' : 'default'" :icon="paused ? 'play' : 'pause'" @click="togglePause">{{ paused ? '继续' : '暂停' }}</UiButton>
        <UiButton size="sm" icon="trash" title="只清空当前页面显示" @click="clearView">清屏</UiButton>
        <UiButton v-if="isSuper" size="sm" type="danger-text" title="清空服务端保存的日志" @click="clearServer">清空服务端</UiButton>
      </span>
    </div>
    <div v-if="paused" class="logs-paused"><UiIcon name="pause" :size="13" /> 已暂停接收显示（后台仍在缓存新日志，继续后补齐）</div>
    <div class="logs-main">
      <UiVirtualList ref="list" class="logs-list" :items="shown" :item-height="24" :follow="follow" @scroll-state="onScrollState">
        <template #default="{ item }">
          <div class="log-row" :class="['is-' + item.level.toLowerCase(), { 'is-selected': selected && selected.seq === item.seq, 'is-packet': isHexMsg(item) }]" @click="selected = item">
            <span class="log-row__time">{{ fmtClock(item.time, true) }}</span>
            <span class="log-row__level">{{ item.level }}</span>
            <span class="log-row__cat" :class="'cat-' + item.category">{{ LOG_CATEGORIES[item.category] || item.category }}</span>
            <span class="log-row__sess" :class="{ 'is-empty': !item.session }" :title="item.session">{{ item.session || '—' }}</span>
            <span class="log-row__msg">{{ item.message.length > 400 ? item.message.slice(0, 400) + '…' : item.message.split('\n')[0] }}</span>
          </div>
        </template>
        <template #empty><span class="muted">{{ logs.length ? '没有符合筛选条件的日志' : '暂无日志' }}</span></template>
      </UiVirtualList>
      <button v-if="!follow" type="button" class="logs-jump" @click="resume"><UiIcon name="chevronDown" :size="14" /> 回到底部</button>
    </div>
    <div v-if="selected" class="logs-detail">
      <div class="logs-detail__head">
        <UiTag size="sm" :type="selected.level === 'ERROR' ? 'danger' : selected.level === 'WARN' ? 'warning' : 'default'">{{ selected.level }}</UiTag>
        <UiTag size="sm">{{ LOG_CATEGORIES[selected.category] || selected.category }}</UiTag>
        <span class="mono small">{{ fmtTime(selected.time) }} · #{{ selected.seq }}</span>
        <span v-if="selected.session" class="small">会话 <a href="#" @click.prevent="session = selected.session">{{ selected.session }}</a></span>
        <span class="right flex gap-8">
          <UiButton size="sm" icon="copy" @click="copyLine(selected)">复制</UiButton>
          <UiButton size="sm" type="ghost" square icon="x" @click="selected = null" />
        </span>
      </div>
      <div class="logs-detail__body">
        <template v-if="isHexMsg(selected) && hexDump(selected.message).rows.length">
          <div class="mono small mb-8">{{ hexDump(selected.message).head }}</div>
          <div class="hexdump">
            <div v-for="r in hexDump(selected.message).rows" :key="r.off" class="hexdump__row"><span class="hexdump__off">{{ r.off }}</span><span class="hexdump__hex">{{ r.hex }}</span><span class="hexdump__ascii">{{ r.ascii }}</span></div>
          </div>
          <div v-if="hexDump(selected.message).tail" class="mono small muted">{{ hexDump(selected.message).tail }}</div>
        </template>
        <pre v-else class="code-block">{{ selected.message }}</pre>
      </div>
    </div>
    <div class="hint-bar">
      <span>显示 {{ shown.length }} / {{ logs.length }} 条（最多保留 {{ MAX_LOGS }} 条）</span>
      <span class="right">点击日志查看详情；数据包日志按 16 字节分行显示十六进制</span>
    </div>
  </div>
</template>
