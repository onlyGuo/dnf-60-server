import { ref } from 'vue'
import { portalApi } from '../api/index.js'

/** 门户共享的服务器状态（头部在线人数与首页共用，30 秒刷新） */
export const serverStatus = ref(null)
export const statusError = ref('')
export const statusLoading = ref(false)
let timer = 0
let users = 0

export async function refreshStatus() {
  statusLoading.value = true
  try {
    serverStatus.value = await portalApi.status({ silent: true })
    statusError.value = ''
  } catch (e) {
    statusError.value = e.message || '服务器状态获取失败'
  } finally {
    statusLoading.value = false
  }
}

export function useServerStatus() {
  users++
  if (users === 1) {
    refreshStatus()
    timer = setInterval(refreshStatus, 30000)
  }
  return () => {
    users--
    if (users <= 0) {
      users = 0
      clearInterval(timer)
    }
  }
}
