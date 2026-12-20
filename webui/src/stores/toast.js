import { reactive } from 'vue'

/** 全局消息提示。toast.success('已保存')、toast.error('失败原因') */
export const toasts = reactive([])
let seq = 0

function push(type, message, duration) {
  const text = String(message ?? '')
  // 相同内容的提示合并，避免轮询失败时刷屏
  const dup = toasts.find((t) => t.text === text && t.type === type)
  if (dup) {
    dup.count++
    clearTimeout(dup.timer)
    dup.timer = setTimeout(() => remove(dup.id), duration)
    return dup.id
  }
  const id = ++seq
  const t = { id, type, text, count: 1, timer: 0 }
  t.timer = setTimeout(() => remove(id), duration)
  toasts.push(t)
  if (toasts.length > 6) remove(toasts[0].id)
  return id
}

export function remove(id) {
  const i = toasts.findIndex((t) => t.id === id)
  if (i >= 0) {
    clearTimeout(toasts[i].timer)
    toasts.splice(i, 1)
  }
}

export const toast = {
  success: (m, d = 2500) => push('success', m, d),
  error: (m, d = 5000) => push('error', m, d),
  warning: (m, d = 4000) => push('warning', m, d),
  info: (m, d = 3000) => push('info', m, d),
}
