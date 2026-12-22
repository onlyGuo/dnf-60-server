import { auth, clearAuth } from '../stores/auth.js'
import { toast } from '../stores/toast.js'
import { viewingVersion, versionScoped, VERSION_HEADER } from '../stores/versionScope.js'

/** 接口错误：message 为服务端返回的中文原因（{"error": "..."}） */
export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

let onUnauthorized = null
/** 由路由层注册：401 时跳转到对应登录页 */
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

export function buildUrl(url, query) {
  if (!query) return url
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    p.append(k, typeof v === 'boolean' ? String(v) : v)
  }
  const s = p.toString()
  return s ? url + (url.includes('?') ? '&' : '?') + s : url
}

/** 给 URL 附加 ?token=（<img>、EventSource、下载链接无法设置请求头）；按版本隔离的接口同时附加 cv= */
export function withToken(url) {
  if (versionScoped(url)) url += (url.includes('?') ? '&' : '?') + 'cv=' + encodeURIComponent(viewingVersion.value)
  if (!auth.token) return url
  return url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(auth.token)
}

const STATUS_TEXT = {
  400: '请求参数错误',
  401: '请先登录',
  403: '权限不足',
  404: '接口不存在',
  405: '请求方法不被允许',
  409: '操作冲突',
  413: '上传内容过大',
  500: '服务器内部错误',
  502: '服务器未启动或无法连接',
  503: '服务暂不可用',
  504: '服务器响应超时',
}

async function parseError(res) {
  let data = null
  let msg = ''
  try {
    const text = await res.text()
    try {
      data = JSON.parse(text)
      msg = data?.error || data?.message || ''
    } catch {
      msg = text && text.length < 200 && !text.trim().startsWith('<') ? text : ''
    }
  } catch {
    // 忽略
  }
  return new ApiError(msg || STATUS_TEXT[res.status] || '请求失败（HTTP ' + res.status + '）', res.status, data)
}

/**
 * 统一请求：
 *  - 自动带 Authorization: Bearer <token>
 *  - body 为普通对象时按 JSON 发送，FormData 原样发送
 *  - 超时（默认 20 秒）、错误 toast（silent: true 关闭）、401 跳转登录
 *  - 返回解析后的 JSON / 文本
 */
export async function request(method, url, opts = {}) {
  const { query, body, timeout = 20000, silent = false, headers = {}, responseType, signal } = opts
  const ctrl = new AbortController()
  const timer = timeout > 0 ? setTimeout(() => ctrl.abort('timeout'), timeout) : 0
  if (signal) signal.addEventListener('abort', () => ctrl.abort(signal.reason), { once: true })
  const h = { Accept: 'application/json, text/plain, */*', ...headers }
  if (auth.token) h.Authorization = 'Bearer ' + auth.token
  if (versionScoped(url)) h[VERSION_HEADER] = viewingVersion.value
  let payload
  if (body !== undefined && body !== null) {
    if (body instanceof FormData || body instanceof Blob || typeof body === 'string') payload = body
    else {
      payload = JSON.stringify(body)
      h['Content-Type'] = 'application/json'
    }
  }
  let res
  try {
    res = await fetch(buildUrl(url, query), { method, headers: h, body: payload, signal: ctrl.signal })
  } catch (e) {
    clearTimeout(timer)
    const err = ctrl.signal.aborted && ctrl.signal.reason === 'timeout'
      ? new ApiError('请求超时，请检查服务器状态', 0)
      : ctrl.signal.aborted
        ? new ApiError('请求已取消', -1)
        : new ApiError('无法连接服务器', 0)
    if (!silent && err.status !== -1) toast.error(err.message)
    throw err
  }
  clearTimeout(timer)
  if (!res.ok) {
    const err = await parseError(res)
    if (res.status === 401) {
      const hadToken = !!auth.token
      clearAuth()
      if (onUnauthorized) onUnauthorized(hadToken)
      if (!silent && hadToken) toast.warning('登录已过期，请重新登录')
      else if (!silent && !hadToken) toast.error(err.message)
    } else if (!silent) {
      toast.error(err.message)
    }
    throw err
  }
  if (responseType === 'blob') return res.blob()
  if (responseType === 'text') return res.text()
  if (res.status === 204) return null
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) return res.json()
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export const http = {
  get: (url, query, opts) => request('GET', url, { ...opts, query }),
  post: (url, body, opts) => request('POST', url, { ...opts, body }),
  put: (url, body, opts) => request('PUT', url, { ...opts, body }),
  del: (url, query, opts) => request('DELETE', url, { ...opts, query }),
}

/**
 * 上传（XHR，可获得进度）。onProgress(loaded, total)
 * 返回 { promise, abort }
 */
export function upload(url, form, { query, onProgress } = {}) {
  const xhr = new XMLHttpRequest()
  const promise = new Promise((resolve, reject) => {
    xhr.open('POST', buildUrl(url, query))
    if (auth.token) xhr.setRequestHeader('Authorization', 'Bearer ' + auth.token)
    if (versionScoped(url)) xhr.setRequestHeader(VERSION_HEADER, viewingVersion.value)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total) }
    xhr.onload = () => {
      let data = null
      try { data = JSON.parse(xhr.responseText) } catch { data = xhr.responseText }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data)
      else {
        const msg = (data && data.error) || STATUS_TEXT[xhr.status] || '上传失败（HTTP ' + xhr.status + '）'
        if (xhr.status === 401) { clearAuth(); onUnauthorized?.(true) }
        reject(new ApiError(msg, xhr.status, data))
      }
    }
    xhr.onerror = () => reject(new ApiError('上传失败：无法连接服务器', 0))
    xhr.onabort = () => reject(new ApiError('上传已取消', -1))
    xhr.send(form)
  })
  return { promise, abort: () => xhr.abort() }
}

/** 触发浏览器下载（带 token） */
export function download(url, query) {
  const a = document.createElement('a')
  a.href = withToken(buildUrl(url, query))
  a.rel = 'noopener'
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
}
