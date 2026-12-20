<script setup vapor>
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { pvfApi, adminApi } from '../../../api/index.js'
import { toast } from '../../../stores/toast.js'
import { fmtBytes, fmtNum, fmtClock, fmtTime, fmtDuration } from '../../../utils/format.js'
import UiDialog from '../../../components/UiDialog.vue'
import UiButton from '../../../components/UiButton.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiCheckbox from '../../../components/UiCheckbox.vue'
import UiProgress from '../../../components/UiProgress.vue'
import UiTag from '../../../components/UiTag.vue'
import UiSpinner from '../../../components/UiSpinner.vue'

/**
 * 一键应用 / 从备份恢复：确认 → 任务进度（轮询 apply/status）→ 结果。
 * resume 传入正在运行的任务时直接进入进度视图（页面刷新后接上进行中的任务）。
 */
const props = defineProps({
  open: Boolean,
  /** apply | restore */
  kind: { type: String, default: 'apply' },
  /** 恢复的备份文件名 */
  backup: String,
  /** { count, conflicts } */
  pending: { type: Object, default: () => ({ count: 0, conflicts: 0 }) },
  /** 进行中的任务（接管轮询） */
  resume: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'done'])

const STEPS = {
  apply: ['准备', '生成新 PVF', '断开在线玩家', '备份当前 PVF', '替换 Script.pvf', '重新加载 PVF 与脚本', '刷新客户端清单', '恢复频道', '清理待应用变更'],
  restore: ['校验备份', '断开在线玩家', '备份当前 PVF', '替换 Script.pvf', '重新加载 PVF 与脚本', '刷新客户端清单', '恢复频道'],
}

const phase = ref('confirm') // confirm | running | done
const ack = ref(false)
const force = ref(false)
const starting = ref(false)
const startError = ref('')
const task = ref(null)
const online = ref(null)
const logBox = ref(null)
let timer = 0
let polling = false

const kindOf = computed(() => task.value?.type || props.kind)
const steps = computed(() => STEPS[kindOf.value] || STEPS.apply)
const title = computed(() => (kindOf.value === 'restore' ? '从备份恢复 PVF' : '一键应用 PVF 变更'))
const needForce = computed(() => props.kind === 'apply' && props.pending.conflicts > 0)
const canStart = computed(() => ack.value && (!needForce.value || force.value) && !starting.value)

watch(() => props.open, (v) => {
  if (!v) return
  startError.value = ''
  if (props.resume && props.resume.id !== task.value?.id) {
    task.value = props.resume
    phase.value = props.resume.status === 'running' ? 'running' : 'done'
    if (phase.value === 'running') poll()
    return
  }
  if (phase.value === 'running') return // 后台运行中重新打开：继续显示进度
  phase.value = 'confirm'
  ack.value = false
  force.value = false
  task.value = null
  online.value = null
  adminApi.dashboard({ silent: true }).then((d) => { online.value = d.online ?? null }).catch(() => {})
}, { immediate: true })
onBeforeUnmount(stopPoll)

async function start() {
  if (!canStart.value) return
  starting.value = true
  startError.value = ''
  try {
    const r = props.kind === 'restore' ? await pvfApi.restore(props.backup) : await pvfApi.apply(force.value)
    task.value = r.task
    phase.value = 'running'
    poll()
  } catch (e) {
    startError.value = e.message
  } finally {
    starting.value = false
  }
}

function stopPoll() {
  clearTimeout(timer)
  timer = 0
}
async function poll() {
  stopPoll()
  if (polling || !task.value) return
  polling = true
  try {
    const r = await pvfApi.applyStatus(task.value.id)
    if (r.task) {
      const prevLogs = task.value?.logs?.length || 0
      task.value = r.task
      if ((r.task.logs?.length || 0) !== prevLogs) scrollLogs()
    }
  } catch {
    // 应用期间服务端可能短暂繁忙，继续轮询
  } finally {
    polling = false
  }
  if (task.value?.status === 'running') {
    timer = setTimeout(poll, props.open ? 500 : 1500)
  } else if (task.value) {
    phase.value = 'done'
    emit('done', task.value)
    if (!props.open) notifyResult(task.value)
  }
}
function notifyResult(t) {
  if (t.status === 'success') toast.success(t.type === 'restore' ? 'PVF 已从备份恢复' : 'PVF 变更已应用')
  else toast.error((t.type === 'restore' ? '恢复失败：' : '应用失败：') + (t.error || '未知错误') + (t.rolledBack ? '（已回滚）' : ''), 8000)
}
async function scrollLogs() {
  await nextTick()
  const el = logBox.value
  if (el) el.scrollTop = el.scrollHeight
}

/** 日志中出现过的步骤（【步骤名】标记），用于判断失败时走到了哪一步 */
const reached = computed(() => {
  const set = new Set()
  for (const l of task.value?.logs || []) {
    const m = /^【(.+)】/.exec(l.message || '')
    if (m) set.add(m[1])
  }
  if (task.value?.step) set.add(task.value.step)
  return set
})
function stepState(name, i) {
  const t = task.value
  if (!t) return 'todo'
  if (t.status === 'success') return 'done'
  const cur = steps.value.indexOf(t.step)
  if (t.status === 'running') {
    if (cur < 0) return reached.value.has(name) ? 'done' : 'todo'
    return i < cur ? 'done' : i === cur ? 'current' : 'todo'
  }
  // 失败：最后一个到达的步骤标红
  let last = -1
  steps.value.forEach((s, j) => { if (reached.value.has(s)) last = j })
  return i < last ? 'done' : i === last ? 'failed' : 'todo'
}
const elapsed = computed(() => {
  const t = task.value
  if (!t) return ''
  return fmtDuration((t.finishedAt || Date.now()) - t.startedAt)
})
const resultRows = computed(() => {
  const r = task.value?.result || {}
  const rows = []
  if (r.changes !== undefined) rows.push(['变更数', fmtNum(r.changes)])
  if (r.modified !== undefined) rows.push(['修改 / 新增 / 删除', `${r.modified ?? 0} / ${r.added ?? 0} / ${r.deleted ?? 0}`])
  if (r.restoredFrom) rows.push(['恢复自', r.restoredFrom])
  if (r.entries !== undefined) rows.push(['PVF 文件数', fmtNum(r.entries)])
  if (r.size !== undefined) rows.push(['新 PVF 大小', fmtBytes(r.size)])
  if (r.kicked !== undefined) rows.push(['断开连接', fmtNum(r.kicked) + ' 个'])
  if (task.value?.backup) rows.push(['应用前备份', task.value.backup])
  if (r.manifestVersion) rows.push(['客户端清单版本', (r.manifestBefore || '—') + ' → ' + r.manifestVersion])
  return rows
})
function close() {
  emit('update:open', false)
}
</script>

<template>
  <UiDialog :open="open" :title="title" width="680px" @close="close">
    <!-- 确认 -->
    <div v-if="phase === 'confirm'" class="pvf-apply">
      <div class="pvf-apply__hero is-danger">
        <UiIcon name="alert" :size="26" />
        <div>
          <b v-if="kind === 'restore'">将用备份 <code>{{ backup }}</code> 替换当前的 Script.pvf</b>
          <b v-else>将把 {{ pending.count }} 个待应用变更写入 Script.pvf</b>
          <div class="small">这是影响全服的操作，请在低峰期执行。当前在线 <b class="num">{{ online ?? '…' }}</b> 人。</div>
        </div>
      </div>
      <ol class="pvf-apply__list">
        <li><UiIcon name="layers" :size="16" /><div><b>重建 PVF</b><span v-if="kind === 'restore'">复制并校验备份文件（目录 CRC、条目数）。替换前会先备份当前 PVF，所以恢复本身也可以撤销。</span><span v-else>生成新的 Script.pvf 并逐项校验（目录 CRC、变更文件内容、抽样比对未修改文件）。替换前自动备份当前 PVF，只保留最近 5 份。</span></div></li>
        <li class="is-danger"><UiIcon name="logout" :size="16" /><div><b>所有在线玩家将被强制下线</b><span>频道暂停接受新连接；有在线玩家时先发全服提示，约 2 秒后在各自线程先落库再断开。网关连接不受影响。</span></div></li>
        <li><UiIcon name="refresh" :size="16" /><div><b>服务端重新加载 PVF</b><span>重新读取 PVF、重建物品 / 任务 / 副本等静态目录，脚本代次 +1，JS 中缓存的目录对象自动换成新的。</span></div></li>
        <li><UiIcon name="download" :size="16" /><div><b>客户端自动更新</b><span>客户端清单重新计算 Script.pvf 的哈希，玩家下次启动登录器时自动下载新的 Script.pvf（约 85 MB）。已打开游戏的玩家需要重启登录器。</span></div></li>
      </ol>
      <div v-if="needForce" class="notice notice--warning">
        <UiIcon name="alert" :size="16" />
        <div>
          <div>有 <b>{{ pending.conflicts }}</b> 个变更存在冲突：保存后原文件又发生了变化（例如从备份恢复过）。不强制时应用会失败。</div>
          <UiCheckbox v-model="force" class="mt-8">强制应用：忽略冲突，以待应用版本为准</UiCheckbox>
        </div>
      </div>
      <div v-if="startError" class="notice notice--danger mt-12"><UiIcon name="alert" :size="16" /><span>{{ startError }}</span></div>
      <UiCheckbox v-model="ack" class="mt-12">我已了解：所有在线玩家会被断开连接，客户端需要重新下载 Script.pvf</UiCheckbox>
    </div>

    <!-- 进度 / 结果 -->
    <div v-else class="pvf-apply">
      <div v-if="phase === 'done' && task" class="pvf-apply__result" :class="task.status === 'success' ? 'is-ok' : 'is-fail'">
        <UiIcon :name="task.status === 'success' ? 'checkCircle' : 'xCircle'" :size="34" />
        <div>
          <b v-if="task.status === 'success'">{{ task.type === 'restore' ? '已从备份恢复' : '变更已应用' }}</b>
          <b v-else>{{ task.type === 'restore' ? '恢复失败' : '应用失败' }}</b>
          <div class="small">
            <template v-if="task.status === 'success'">用时 {{ elapsed }}。玩家现在可以重新登录，登录器会自动下载新的 Script.pvf。</template>
            <template v-else>{{ task.error }}</template>
          </div>
          <div v-if="task.status !== 'success'" class="mt-8">
            <UiTag v-if="task.rolledBack" type="warning">已回滚：Script.pvf 已恢复为应用前的备份，待应用变更保留</UiTag>
            <UiTag v-else type="default">未替换 Script.pvf，PVF 与待应用变更均未改变</UiTag>
          </div>
        </div>
      </div>
      <div v-else class="pvf-apply__running">
        <UiSpinner :size="18" />
        <b>{{ task?.step || '排队中' }}</b>
        <span class="muted small right">已用时 {{ elapsed }}</span>
      </div>
      <UiProgress :value="task?.progress || 0" :max="100" show-text :height="8"
        :color="task?.status === 'failed' ? 'var(--danger)' : task?.status === 'success' ? 'var(--success)' : null" />

      <ol class="pvf-steps">
        <li v-for="(st, i) in steps" :key="st" :class="'is-' + stepState(st, i)">
          <span class="pvf-steps__dot">
            <UiIcon v-if="stepState(st, i) === 'done'" name="check" :size="11" :stroke="3" />
            <UiIcon v-else-if="stepState(st, i) === 'failed'" name="x" :size="11" :stroke="3" />
            <UiSpinner v-else-if="stepState(st, i) === 'current'" :size="10" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span>{{ st }}</span>
        </li>
      </ol>

      <table v-if="phase === 'done' && resultRows.length" class="kv-table pvf-apply__kv">
        <tbody><tr v-for="r in resultRows" :key="r[0]"><th>{{ r[0] }}</th><td class="mono">{{ r[1] }}</td></tr></tbody>
      </table>

      <div class="form-section mt-12">任务日志 <span class="muted mono">{{ task?.id }}</span></div>
      <div ref="logBox" class="pvf-apply__logs">
        <div v-for="(l, i) in task?.logs || []" :key="i" class="pvf-apply__log" :class="{ 'is-step': /^【/.test(l.message), 'is-err': /失败|错误|回滚/.test(l.message) }">
          <span class="mono muted">{{ fmtClock(l.time) }}</span><span>{{ l.message }}</span>
        </div>
        <div v-if="!task?.logs?.length" class="muted small">等待任务开始…</div>
      </div>
      <div v-if="task" class="muted small mt-8">操作人 {{ task.operator }} · 开始于 {{ fmtTime(task.startedAt) }}<template v-if="task.finishedAt"> · 结束于 {{ fmtTime(task.finishedAt) }}</template></div>
    </div>

    <template #footer>
      <template v-if="phase === 'confirm'">
        <UiButton @click="close">取消</UiButton>
        <UiButton type="danger" :icon="kind === 'restore' ? 'history' : 'zap'" :disabled="!canStart" :loading="starting" @click="start">
          {{ kind === 'restore' ? '开始恢复' : '开始应用（' + pending.count + '）' }}
        </UiButton>
      </template>
      <template v-else-if="phase === 'running'">
        <span class="muted small" style="margin-right: auto">关闭窗口不会中断任务，完成后会提示结果。</span>
        <UiButton @click="close">在后台运行</UiButton>
      </template>
      <UiButton v-else type="primary" @click="close">关闭</UiButton>
    </template>
  </UiDialog>
</template>
