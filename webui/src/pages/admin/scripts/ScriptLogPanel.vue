<script setup vapor>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { logs, streamState, useLogStream } from '../../../stores/logs.js'
import { fmtClock } from '../../../utils/format.js'
import UiVirtualList from '../../../components/UiVirtualList.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiCheckbox from '../../../components/UiCheckbox.vue'

/**
 * 编辑器下方的运行日志：只显示 category=script，或与当前协议/脚本相关的日志。
 * 错误信息中的「@ 文件名:行号」可点击跳转到编辑器对应行。
 */
const props = defineProps({
  script: { type: Object, default: null },
  source: { type: String, default: '' },
  closable: { type: Boolean, default: true },
})
const emit = defineEmits(['goto', 'close'])
const onlyCurrent = ref(true)
const follow = ref(true)
const clearedAt = ref(0)
let stop = null
onMounted(() => { stop = useLogStream() })
onBeforeUnmount(() => stop?.())

const pktRe = computed(() => {
  const s = props.script
  if (!s || s.kind !== 'PROTOCOL' || s.packetId === null || s.packetId === undefined) return null
  return new RegExp(`cls=${s.cls} id=${s.packetId}(?!\\d)`)
})
const list = computed(() => {
  const src = props.source
  const name = props.script?.name
  const re = pktRe.value
  const out = []
  const all = logs.value
  for (let i = Math.max(0, all.length - 3000); i < all.length; i++) {
    const e = all[i]
    if (e.seq <= clearedAt.value) continue
    const msg = e.message || ''
    let hit
    if (onlyCurrent.value) {
      hit = (src && msg.includes(src)) || (re && e.category === 'packet' && re.test(msg)) ||
        (e.category === 'script' && name && msg.includes('[' + src + ']'))
    } else hit = e.category === 'script' || (src && msg.includes(src)) || (re && re.test(msg))
    if (hit) out.push(e)
  }
  return out.slice(-1000)
})
function lineOf(e) {
  const src = props.source
  if (!src) return 0
  const i = e.message.indexOf(src + ':')
  if (i < 0) return 0
  return parseInt(e.message.slice(i + src.length + 1), 10) || 0
}
function clear() {
  const all = logs.value
  clearedAt.value = all.length ? all[all.length - 1].seq : 0
}
</script>

<template>
  <div class="script-logs">
    <div class="script-logs__bar">
      <span class="strong small"><UiIcon name="activity" :size="13" /> 运行日志</span>
      <i class="status-dot" :class="streamState === 'open' || streamState === 'waiting' ? 'is-on' : streamState === 'error' ? 'is-off' : 'is-warn'" :title="streamState === 'open' ? '实时连接中' : streamState === 'waiting' ? '已连接，等待新日志' : streamState === 'error' ? '连接中断，正在重连' : '正在连接'"></i>
      <UiCheckbox v-model="onlyCurrent" label="只看当前脚本" />
      <UiCheckbox v-model="follow" label="自动滚动" />
      <span class="muted small">{{ list.length }} 条</span>
      <button type="button" class="ui-link-btn small right" @click="clear">清屏</button>
      <button v-if="closable" type="button" class="ui-dialog__close" title="关闭日志面板" @click="emit('close')"><UiIcon name="x" :size="14" /></button>
    </div>
    <UiVirtualList class="script-logs__list" :items="list" :item-height="22" :follow="follow">
      <template #default="{ item }">
        <div class="log-line" :class="'is-' + item.level.toLowerCase()" :title="item.message">
          <span class="log-line__time">{{ fmtClock(item.time) }}</span>
          <span class="log-line__level">{{ item.level }}</span>
          <span class="log-line__cat">{{ item.category }}</span>
          <span v-if="item.session" class="log-line__sess">{{ item.session }}</span>
          <span class="log-line__msg">{{ item.message.split('\n')[0] }}</span>
          <button v-if="lineOf(item)" type="button" class="log-line__goto" @click="emit('goto', lineOf(item))">第 {{ lineOf(item) }} 行</button>
        </div>
      </template>
      <template #empty><span class="muted small">{{ onlyCurrent ? '当前脚本暂无日志（log.info 输出、执行错误、对应协议的收发包会显示在这里）' : '暂无脚本日志' }}</span></template>
    </UiVirtualList>
  </div>
</template>
