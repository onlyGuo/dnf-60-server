import { shallowRef, reactive, ref } from 'vue'

/**
 * 小型 history 路由（纯 Vapor 应用使用，不依赖 vue-router 的 RouterView）。
 *
 * 路由记录：{ path: '/admin/characters/:id', component: () => import(...), layout, meta }
 *  - 支持 :param、可选参数 :param?、通配 *
 *  - 组件可以是异步加载函数，首次进入时加载并缓存
 *  - 全局守卫 beforeEach(to, from) 返回 true / false / 重定向路径
 *  - 页面级离开确认 onLeave(fn)：fn 返回 false 或 Promise<false> 时取消导航（未保存提示）
 */
export function createRouter(routes) {
  const compiled = routes.map((r) => {
    const keys = []
    const pattern = r.path === '*'
      ? '.*'
      : r.path
        .replace(/\/+$/, '')
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\/:(\w+)(\?)?/g, (_, k, opt) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)' })
        .replace(/\/\*$/, () => { keys.push('pathMatch'); return '(?:/(.*))?' })
    return { ...r, keys, re: new RegExp('^' + (pattern || '') + '/?$') }
  })

  const current = reactive({ path: '/', fullPath: '/', params: {}, query: {}, hash: '', record: null, meta: {} })
  const view = shallowRef(null)
  const loading = ref(false)
  const guards = []
  const leaveHooks = new Set()
  const cache = new Map()
  let navId = 0

  function parseQuery(search) {
    const q = {}
    new URLSearchParams(search).forEach((v, k) => { q[k] = v })
    return q
  }
  function stringifyQuery(q) {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(q || {})) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
    const s = p.toString()
    return s ? '?' + s : ''
  }
  function resolve(to) {
    let path, query = {}, hash = ''
    if (typeof to === 'string') {
      const u = new URL(to, location.origin)
      path = u.pathname
      query = parseQuery(u.search)
      hash = u.hash
    } else {
      path = to.path ?? current.path
      query = to.query || {}
      hash = to.hash || ''
    }
    path = decodeURI(path)
    for (const r of compiled) {
      const m = r.re.exec(path)
      if (!m) continue
      const params = {}
      r.keys.forEach((k, i) => { if (m[i + 1] !== undefined) params[k] = decodeURIComponent(m[i + 1]) })
      return { path, query, hash, params, record: r, meta: r.meta || {}, fullPath: encodeURI(path) + stringifyQuery(query) + hash }
    }
    return { path, query, hash, params: {}, record: null, meta: {}, fullPath: path }
  }
  async function loadComponent(record) {
    if (!record) return null
    if (cache.has(record)) return cache.get(record)
    let c = record.component
    if (typeof c === 'function' && !c.__vapor && !c.setup && !c.render) {
      const mod = await c()
      c = mod.default || mod
    }
    cache.set(record, c)
    return c
  }

  async function navigate(to, { replace = false, pop = false, force = false } = {}) {
    const target = resolve(to)
    const from = { ...current }
    if (!force && target.fullPath === current.fullPath && current.record) return true
    const id = ++navId

    // 页面离开确认（仅在路由记录变化或参数变化时）
    if (!force && current.record && (target.record !== current.record || JSON.stringify(target.params) !== JSON.stringify(current.params))) {
      for (const fn of [...leaveHooks]) {
        const ok = await fn(target, from)
        if (ok === false) {
          if (pop) history.pushState(null, '', current.fullPath) // 撤销浏览器后退
          return false
        }
      }
    }
    for (const g of guards) {
      const r = await g(target, from)
      if (r === false) {
        if (pop) history.pushState(null, '', current.fullPath)
        return false
      }
      if (typeof r === 'string' || (r && typeof r === 'object')) {
        return navigate(r, { replace: true })
      }
    }
    loading.value = true
    let comp
    try {
      comp = await loadComponent(target.record)
    } catch (e) {
      loading.value = false
      console.error(e)
      if (id === navId) {
        // 新版本发布后旧的分块不存在：整页刷新
        location.href = target.fullPath
      }
      return false
    }
    if (id !== navId) return false
    loading.value = false
    if (!pop) {
      if (replace) history.replaceState(null, '', target.fullPath)
      else history.pushState(null, '', target.fullPath)
    }
    const changedRecord = target.record !== current.record || JSON.stringify(target.params) !== JSON.stringify(current.params)
    Object.assign(current, target)
    view.value = comp
    if (changedRecord && !target.hash) window.scrollTo(0, 0)
    for (const h of afterHooks) h(current, from)
    return true
  }

  const afterHooks = []
  window.addEventListener('popstate', () => {
    navigate(location.pathname + location.search + location.hash, { pop: true })
  })

  const router = {
    current,
    view,
    loading,
    resolve,
    push: (to) => navigate(to),
    replace: (to) => navigate(to, { replace: true }),
    back: () => history.back(),
    reload: () => navigate(current.fullPath, { force: true }),
    /** 只更新 URL 查询参数（不触发离开确认，不重新加载组件） */
    setQuery(q, replace = true) {
      const query = { ...current.query, ...q }
      for (const k of Object.keys(query)) if (query[k] === undefined || query[k] === null || query[k] === '') delete query[k]
      current.query = query
      current.fullPath = encodeURI(current.path) + stringifyQuery(query)
      if (replace) history.replaceState(null, '', current.fullPath)
      else history.pushState(null, '', current.fullPath)
    },
    beforeEach(fn) { guards.push(fn) },
    afterEach(fn) { afterHooks.push(fn) },
    /** 注册离开确认，返回注销函数 */
    addLeaveGuard(fn) { leaveHooks.add(fn); return () => leaveHooks.delete(fn) },
    /** 页面内切换视图（例如客户端版本标签）前执行全部离开确认，任一返回 false 即取消 */
    async confirmLeave() {
      for (const fn of [...leaveHooks]) if ((await fn(current, { ...current })) === false) return false
      return true
    },
    start() { return navigate(location.pathname + location.search + location.hash, { replace: true, force: true }) },
    isActive(path, exact = false) {
      if (exact) return current.path === path
      return current.path === path || current.path.startsWith(path.replace(/\/$/, '') + '/')
    },
  }
  return router
}
