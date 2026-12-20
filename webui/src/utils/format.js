// 显示格式化工具

/** 解析后端返回的时间：毫秒数 / 秒数 / ISO 字符串 / "yyyy-MM-dd HH:mm:ss" / Jackson 数组 */
export function toDate(v) {
  if (v === null || v === undefined || v === '' || v === 0) return null
  if (v instanceof Date) return v
  if (Array.isArray(v)) {
    const [y, mo = 1, d = 1, h = 0, mi = 0, s = 0] = v
    return new Date(y, mo - 1, d, h, mi, s)
  }
  if (typeof v === 'number') return new Date(v < 1e11 ? v * 1000 : v)
  if (typeof v === 'string') {
    if (/^\d+$/.test(v)) return toDate(Number(v))
    const d = new Date(v.includes('T') || v.includes('Z') ? v : v.replace(' ', 'T'))
    return isNaN(d.getTime()) ? null : d
  }
  return null
}

const pad = (n, w = 2) => String(n).padStart(w, '0')

export function fmtTime(v, withSec = true) {
  const d = toDate(v)
  if (!d) return '—'
  const s = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  return withSec ? s + ':' + pad(d.getSeconds()) : s
}
export function fmtDate(v) {
  const d = toDate(v)
  if (!d) return '—'
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export function fmtClock(v, ms = false) {
  const d = toDate(v)
  if (!d) return '—'
  const s = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  return ms ? s + '.' + pad(d.getMilliseconds(), 3) : s
}

/** 相对时间：刚刚 / 5 分钟前 / 3 天前 */
export function fmtAgo(v) {
  const d = toDate(v)
  if (!d) return '—'
  const diff = (Date.now() - d.getTime()) / 1000
  if (diff < 0) return fmtTime(d)
  if (diff < 10) return '刚刚'
  if (diff < 60) return Math.floor(diff) + ' 秒前'
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前'
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前'
  if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前'
  return fmtDate(d)
}

/** 时长（毫秒） → 3天 4小时 / 12分 5秒 */
export function fmtDuration(ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return '—'
  let s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400); s -= d * 86400
  const h = Math.floor(s / 3600); s -= h * 3600
  const m = Math.floor(s / 60); s -= m * 60
  if (d) return `${d} 天 ${h} 小时`
  if (h) return `${h} 小时 ${m} 分`
  if (m) return `${m} 分 ${s} 秒`
  return `${s} 秒`
}
export const fmtSeconds = (s) => fmtDuration((s || 0) * 1000)

export function fmtBytes(n, digits = 1) {
  if (n === null || n === undefined || isNaN(n)) return '—'
  n = Number(n)
  if (n < 1024) return n + ' B'
  const u = ['KB', 'MB', 'GB', 'TB']
  let i = -1
  do { n /= 1024; i++ } while (n >= 1024 && i < u.length - 1)
  return n.toFixed(n >= 100 ? 0 : digits) + ' ' + u[i]
}

export function fmtNum(n) {
  if (n === null || n === undefined || n === '') return '—'
  const x = Number(n)
  if (isNaN(x)) return String(n)
  return x.toLocaleString('zh-CN')
}

/** 金币：12,345,678 → 1234.6万 */
export function fmtGold(n) {
  if (n === null || n === undefined) return '—'
  const x = Number(n)
  if (Math.abs(x) >= 1e8) return (x / 1e8).toFixed(2).replace(/\.?0+$/, '') + ' 亿'
  if (Math.abs(x) >= 1e4) return (x / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万'
  return x.toLocaleString('zh-CN')
}

export function hex(n, width = 0) {
  if (n === null || n === undefined || isNaN(n)) return '—'
  return '0x' + Number(n).toString(16).toUpperCase().padStart(width, '0')
}

export function fmtMicros(us) {
  if (us === null || us === undefined) return '—'
  if (us < 1000) return us + ' μs'
  return (us / 1000).toFixed(us < 10000 ? 2 : 1) + ' ms'
}

export function shortHash(h, n = 10) {
  if (!h) return '—'
  return h.length > n ? h.slice(0, n) + '…' : h
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    ta.remove()
    return ok
  }
}

export function debounce(fn, ms) {
  let t = 0
  const d = (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
  d.cancel = () => clearTimeout(t)
  return d
}

/** 文本截断 */
export function truncate(s, n = 80) {
  if (s === null || s === undefined) return ''
  s = String(s)
  return s.length > n ? s.slice(0, n) + '…' : s
}
