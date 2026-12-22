import { ref } from 'vue'

/**
 * 控制台当前「查看」的客户端版本（协议管理 / PVF 管理 / 文件管理共用）。
 * 空串表示跟随服务端的激活版本（请求不带版本头）。
 * 本模块不依赖 api，避免与 http.js 循环引用。
 */
const KEY = 'dnf.clientVersion'

export const viewingVersion = ref(localStorage.getItem(KEY) || '')

export function setViewingVersion(code) {
  viewingVersion.value = code || ''
  if (code) localStorage.setItem(KEY, code)
  else localStorage.removeItem(KEY)
}

/** 按版本隔离的接口（服务端按 X-Client-Version 头 / cv 参数选择版本） */
const SCOPED = ['/api/admin/scripts', '/api/admin/pvf/', '/api/admin/files']

export function versionScoped(url) {
  return !!viewingVersion.value && SCOPED.some((p) => url.startsWith(p))
}

export const VERSION_HEADER = 'X-Client-Version'
