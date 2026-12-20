import { reactive } from 'vue'
import { catalogApi } from '../api/index.js'

/**
 * PVF 静态目录缓存（物品/任务/副本名称）。
 * 接口由 PvfCatalogController 提供，可能尚未就绪：失败时 state.items = false，界面降级为只显示编号。
 */
export const catalogState = reactive({
  /** null=未知 true=可用 false=不可用 */
  items: null,
  itemsError: '',
  quests: null,
  dungeons: null,
})

const items = new Map() // id -> reactive({ loading, data, error })
const queue = []
let running = 0
const MAX = 6

function pump() {
  while (running < MAX && queue.length) {
    const id = queue.shift()
    const entry = items.get(id)
    running++
    catalogApi.item(id)
      .then((d) => {
        entry.data = d
        catalogState.items = true
      })
      .catch((e) => {
        entry.error = e.message
        if (e.status === 404 && !e.data?.error) markItemsUnavailable(e)
      })
      .finally(() => {
        entry.loading = false
        running--
        pump()
      })
  }
}

export function markItemsUnavailable(e) {
  if (catalogState.items === true) return
  catalogState.items = false
  catalogState.itemsError = e?.status === 404 || e?.status === 405 ? '物品目录接口未就绪' : e?.message || '物品目录接口未就绪'
}

/** 取物品信息（响应式，首次调用触发加载） */
export function itemInfo(id) {
  if (id === null || id === undefined) return { loading: false, data: null }
  let e = items.get(id)
  if (!e) {
    e = reactive({ loading: true, data: null, error: '' })
    items.set(id, e)
    if (catalogState.items === false) e.loading = false
    else {
      queue.push(id)
      pump()
    }
  }
  return e
}

/** 预取一批物品 */
export function prefetchItems(ids) {
  for (const id of new Set(ids)) itemInfo(id)
}

// 任务、副本名称：一次性拉取大页建立索引
const nameMaps = { quests: null, dungeons: null }
const nameLoading = {}
export async function nameMap(kind) {
  if (nameMaps[kind]) return nameMaps[kind]
  if (nameLoading[kind]) return nameLoading[kind]
  nameLoading[kind] = (async () => {
    try {
      // 后端每页最多返回 200 条（size 超出会被截断），按 total 继续拉取其余页；副本接口直接返回数组
      const PAGE = 200
      const r = await catalogApi[kind]({ page: 1, size: PAGE })
      const list = Array.isArray(r) ? [...r] : [...(r?.items || [])]
      if (!Array.isArray(r) && r?.total > list.length) {
        const pageSize = Number(r.size) || PAGE
        const pages = Math.min(100, Math.ceil(r.total / pageSize))
        const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => catalogApi[kind]({ page: i + 2, size: pageSize }).catch(() => null)))
        for (const p of rest) list.push(...(Array.isArray(p) ? p : p?.items || []))
      }
      const m = new Map()
      for (const x of list) m.set(Number(x.id), x)
      nameMaps[kind] = m
      catalogState[kind] = true
      return m
    } catch {
      catalogState[kind] = false
      nameMaps[kind] = new Map()
      return nameMaps[kind]
    } finally {
      nameLoading[kind] = null
    }
  })()
  return nameLoading[kind]
}

// 职业与技能（/api/admin/pvf/jobs）：[{ job, name, growTypeNames, skills: [{ id, name, maxLevel, iconUrl, … }] }]
let jobsPromise = null
export function jobsCatalog() {
  if (!jobsPromise) {
    jobsPromise = catalogApi.jobs()
      .then((r) => (Array.isArray(r) ? r : []))
      .catch(() => { jobsPromise = null; return [] })
  }
  return jobsPromise
}
/** 某职业的技能表：Map(skillId → skill) */
export async function skillMap(job) {
  const list = await jobsCatalog()
  const j = list.find((x) => Number(x.job) === Number(job))
  return new Map((j?.skills || []).map((s) => [Number(s.id), s]))
}