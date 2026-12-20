import { reactive, computed } from 'vue'

const KEY = 'dnf.auth'

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && v.token && (!v.expiresAt || v.expiresAt > Date.now())) return v
  } catch {
    // 忽略损坏的数据
  }
  return null
}

/** 登录状态：门户与控制台共用一个令牌。 */
export const auth = reactive({
  token: '',
  id: 0,
  username: '',
  role: -1,
  expiresAt: 0,
})

const saved = load()
if (saved) Object.assign(auth, saved)

export const isLoggedIn = computed(() => !!auth.token)
export const isGm = computed(() => !!auth.token && auth.role >= 1)
export const isSuper = computed(() => !!auth.token && auth.role >= 2)

export function setAuth(r) {
  Object.assign(auth, {
    token: r.token,
    id: r.id,
    username: r.username,
    role: r.role,
    expiresAt: typeof r.expiresAt === 'number' ? r.expiresAt : Date.parse(r.expiresAt) || 0,
  })
  localStorage.setItem(KEY, JSON.stringify({ ...auth }))
}

export function clearAuth() {
  Object.assign(auth, { token: '', id: 0, username: '', role: -1, expiresAt: 0 })
  localStorage.removeItem(KEY)
}

// 其他标签页登录/退出时同步
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  const v = load()
  if (v) Object.assign(auth, v)
  else Object.assign(auth, { token: '', id: 0, username: '', role: -1, expiresAt: 0 })
})
