import { shallowRef, ref, triggerRef } from 'vue'
import { adminApi } from '../api/index.js'

/**
 * 运行日志流（全局共享一条 SSE 连接，多个面板按需订阅）。
 *  - 先 GET /api/admin/logs?after=0&limit=500 取历史，再连 EventSource /api/admin/logs/stream?token=
 *  - 断线自动重连，并用 after=<最后 seq> 补齐断线期间的日志
 *  - 最多保留 5000 条
 */
export const MAX_LOGS = 5000
export const logs = shallowRef([])
// idle | connecting | waiting（未报错但尚未收到响应头：后端在第一条新日志时才返回响应头）| open | error
export const streamState = ref('idle')
export const paused = ref(false)

let es = null
let users = 0
let lastSeq = 0
let retry = 0
let retryTimer = 0
let waitTimer = 0
let pending = []
let flushTimer = 0
const listeners = new Set()

function append(list) {
  if (!list.length) return
  const fresh = list.filter((e) => e.seq > lastSeq)
  if (!fresh.length) return
  lastSeq = fresh[fresh.length - 1].seq
  for (const fn of listeners) fn(fresh)
  if (paused.value) {
    pending.push(...fresh)
    if (pending.length > MAX_LOGS) pending = pending.slice(-MAX_LOGS)
    return
  }
  let arr = logs.value
  arr.push(...fresh)
  if (arr.length > MAX_LOGS) arr = arr.slice(arr.length - MAX_LOGS)
  logs.value = arr
  triggerRef(logs)
}

// SSE 高频时合并成每 100ms 刷新一次，避免频繁重渲染
function queue(e) {
  pending.push(e)
  if (!flushTimer && !paused.value) {
    flushTimer = setTimeout(() => {
      flushTimer = 0
      const p = pending
      pending = []
      append(p)
    }, 100)
  }
}

async function backfill() {
  try {
    const list = await adminApi.logs(lastSeq, lastSeq ? 5000 : 500)
    if (Array.isArray(list)) append(list)
  } catch {
    // 首次失败也继续连接 SSE
  }
}

function connect() {
  if (es) return
  streamState.value = 'connecting'
  es = new EventSource(adminApi.logStreamUrl())
  const self = es
  clearTimeout(waitTimer)
  waitTimer = setTimeout(() => { if (es === self && streamState.value === 'connecting') streamState.value = 'waiting' }, 3000)
  es.addEventListener('open', () => {
    streamState.value = 'open'
    if (retry > 0) backfill()
    retry = 0
  })
  es.addEventListener('log', (ev) => {
    streamState.value = 'open'
    try {
      const e = JSON.parse(ev.data)
      if (e.seq <= lastSeq) return
      if (paused.value) {
        pending.push(e)
        if (pending.length > MAX_LOGS) pending = pending.slice(-MAX_LOGS)
        if (e.seq > lastSeq) lastSeq = e.seq
        for (const fn of listeners) fn([e])
      } else queue(e)
    } catch {
      // 忽略无法解析的事件
    }
  })
  es.addEventListener('error', () => {
    streamState.value = 'error'
    es?.close()
    es = null
    if (users > 0) {
      retry++
      clearTimeout(retryTimer)
      retryTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(retry, 4)))
    }
  })
}

/** 订阅日志流（组件挂载时调用，返回取消函数） */
export function useLogStream() {
  users++
  if (users === 1) {
    backfill().then(() => { if (users > 0) connect() })
  }
  return () => {
    users--
    if (users <= 0) {
      users = 0
      clearTimeout(retryTimer)
      clearTimeout(waitTimer)
      es?.close()
      es = null
      streamState.value = 'idle'
    }
  }
}

/** 监听新日志（不受暂停影响），返回取消函数 */
export function onLogs(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setPaused(v) {
  paused.value = v
  if (!v && pending.length) {
    const p = pending
    pending = []
    // pending 中的条目已推进 lastSeq，这里直接并入
    let arr = logs.value
    arr.push(...p.filter((e) => !arr.length || e.seq > arr[arr.length - 1].seq))
    if (arr.length > MAX_LOGS) arr = arr.slice(arr.length - MAX_LOGS)
    logs.value = arr
    triggerRef(logs)
  }
}

export function clearView() {
  logs.value = []
  pending = []
  triggerRef(logs)
}
