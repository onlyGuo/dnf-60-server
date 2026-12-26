<script setup vapor>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import RLink from '../../router/RLink.vue'
import { router } from '../../router/index.js'
import { DOC_GROUPS, DOC_LIST, DEFAULT_DOC, docSource } from '../../content/docs/index.js'
import { renderMarkdown, plainText, escapeHtml } from '../../utils/markdown.js'
import { copyText, debounce } from '../../utils/format.js'
import UiIcon from '../../components/UiIcon.vue'

const route = router.current
const slug = computed(() => (route.params.slug && docSource(route.params.slug) !== null ? route.params.slug : route.params.slug ? '' : DEFAULT_DOC))
const meta = computed(() => DOC_LIST.find((d) => d.slug === slug.value) || null)

// 渲染缓存
const cache = new Map()
function rendered(s) {
  if (!cache.has(s)) cache.set(s, renderMarkdown(docSource(s) || ''))
  return cache.get(s)
}
const doc = computed(() => (slug.value ? rendered(slug.value) : null))
const outline = computed(() => (doc.value?.headings || []).filter((h) => h.depth === 2 || h.depth === 3))
const index = computed(() => DOC_LIST.findIndex((d) => d.slug === slug.value))
const prev = computed(() => (index.value > 0 ? DOC_LIST[index.value - 1] : null))
const next = computed(() => (index.value >= 0 && index.value < DOC_LIST.length - 1 ? DOC_LIST[index.value + 1] : null))
watch(meta, (m) => { document.title = (m ? m.title + ' · ' : '') + '私有部署 · DNF 60 怀旧服' }, { immediate: true })

// ---------------- 搜索 ----------------
const q = ref('')
const query = ref('')
const setQuery = debounce((v) => { query.value = v.trim() }, 160)
watch(q, (v) => setQuery(v))
/** 每篇文档按标题切成小节：{ slug, docTitle, id, heading, text } */
let sections = null
function buildIndex() {
  const out = []
  for (const d of DOC_LIST) {
    const src = docSource(d.slug) || ''
    const heads = rendered(d.slug).headings
    let hi = -1
    let cur = { slug: d.slug, docTitle: d.title, id: '', heading: d.title, lines: [] }
    let fence = false
    for (const line of src.split('\n')) {
      if (/^\s*```/.test(line)) fence = !fence
      const m = !fence && /^(#{1,6})\s+(.+)$/.exec(line)
      if (m) {
        hi++
        if (cur.lines.length || cur.id) out.push(cur)
        const h = heads[hi]
        cur = { slug: d.slug, docTitle: d.title, id: h?.depth === 1 ? '' : h?.id || '', heading: h?.text || m[2], lines: [] }
      } else cur.lines.push(line)
    }
    out.push(cur)
  }
  return out.map((s) => ({ ...s, text: plainText(s.lines.join('\n')).replace(/\s+/g, ' ').trim(), lines: undefined }))
}
const results = computed(() => {
  const k = query.value.toLowerCase()
  if (!k) return []
  if (!sections) sections = buildIndex()
  const terms = k.split(/\s+/).filter(Boolean)
  const out = []
  for (const s of sections) {
    const hay = (s.heading + ' ' + s.text).toLowerCase()
    if (!terms.every((t) => hay.includes(t))) continue
    const inHead = terms.some((t) => s.heading.toLowerCase().includes(t))
    const pos = s.text.toLowerCase().indexOf(terms[0])
    const start = Math.max(0, pos - 30)
    const snippet = pos >= 0 ? (start ? '…' : '') + s.text.slice(start, start + 110) + (start + 110 < s.text.length ? '…' : '') : s.text.slice(0, 100)
    out.push({ ...s, score: (inHead ? 10 : 0) + (s.id ? 0 : 1), snippet })
  }
  out.sort((a, b) => b.score - a.score)
  return out.slice(0, 60)
})
function mark(text) {
  let h = escapeHtml(text)
  for (const t of query.value.split(/\s+/).filter(Boolean)) {
    const re = new RegExp(escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    h = h.replace(re, (m) => '<mark>' + m + '</mark>')
  }
  return h
}
function openResult(r) {
  q.value = ''
  query.value = ''
  router.push('/docs/' + r.slug + (r.id ? '#' + r.id : ''))
  if (r.slug === slug.value) scrollToHash(r.id)
}
const searchEl = ref(null)
function onKey(e) {
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !/input|textarea/i.test(document.activeElement?.tagName || ''))) {
    e.preventDefault()
    searchEl.value?.focus()
    searchEl.value?.select()
  }
}

// ---------------- 正文交互 ----------------
const article = ref(null)
const active = ref('')
const navOpen = ref(false)
async function onArticleClick(e) {
  const btn = e.target.closest('[data-copy]')
  if (btn) {
    const code = btn.closest('.md-code')?.querySelector('pre code')?.textContent || ''
    if (await copyText(code)) {
      btn.textContent = '已复制'
      btn.classList.add('is-done')
      setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('is-done') }, 1600)
    }
    return
  }
  const a = e.target.closest('a')
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.target === '_blank') return
  const href = a.getAttribute('href') || ''
  if (href.startsWith('#')) {
    e.preventDefault()
    scrollToHash(decodeURIComponent(href.slice(1)))
    history.replaceState(null, '', route.path + href)
  } else if (href.startsWith('/') && !href.startsWith('/download/') && !href.startsWith('/api/') && !href.startsWith('/webplay/') && !href.startsWith('/docs-img/')) {
    e.preventDefault()
    router.push(href)
  }
}
function scrollToHash(id) {
  if (!id) { window.scrollTo({ top: 0 }); return }
  const el = document.getElementById(id)
  if (!el) return
  const top = el.getBoundingClientRect().top + window.scrollY - 84
  window.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  active.value = id
}
function onOutline(e, h) {
  e.preventDefault()
  scrollToHash(h.id)
  history.replaceState(null, '', route.path + '#' + h.id)
}
let raf = 0
function onScroll() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    let cur = ''
    for (const h of outline.value) {
      const el = document.getElementById(h.id)
      if (el && el.getBoundingClientRect().top < 120) cur = h.id
      else if (el) break
    }
    active.value = cur || outline.value[0]?.id || ''
  })
}
watch([slug, () => route.hash], async () => {
  navOpen.value = false
  await nextTick()
  if (route.hash) setTimeout(() => scrollToHash(decodeURIComponent(route.hash.slice(1))), 30)
  onScroll()
})
onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onKey)
  if (route.hash) setTimeout(() => scrollToHash(decodeURIComponent(route.hash.slice(1))), 60)
  onScroll()
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('keydown', onKey)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="docs">
    <div class="docs__wrap">
      <aside class="docs-side" :class="{ 'is-open': navOpen }">
        <div class="docs-side__inner">
          <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener" class="docs-gh">
            <UiIcon name="github" :size="18" />
            <div class="docs-gh__text">
              <b>onlyGuo/dnf-60-server</b>
              <small>DNF 60 服务器 · GitHub 开源仓库</small>
            </div>
            <UiIcon name="external" :size="13" />
          </a>
          <div class="docs-quick-btns">
            <RLink to="/admin" class="docs-quick-btn" active-class=""><UiIcon name="settings" :size="13" /> 管理后台</RLink>
            <RLink to="/admin/mcp" class="docs-quick-btn" active-class=""><UiIcon name="bot" :size="13" /> MCP 令牌</RLink>
            <RLink to="/download" class="docs-quick-btn" active-class=""><UiIcon name="download" :size="13" /> 下载页</RLink>
          </div>
          <div class="docs-search">
            <UiIcon name="search" :size="15" />
            <input ref="searchEl" v-model="q" type="search" placeholder="搜索部署教程 / GM / 协议" spellcheck="false" aria-label="搜索文档" @keydown.escape="q = ''" />
            <kbd v-if="!q">Ctrl K</kbd>
            <button v-else type="button" class="docs-search__x" title="清空" @click="q = ''"><UiIcon name="x" :size="13" /></button>
          </div>
          <div v-if="query" class="docs-results">
            <div class="docs-results__count">{{ results.length ? results.length + (results.length >= 60 ? '+' : '') + ' 个结果' : '没有找到「' + query + '」' }}</div>
            <button v-for="(r, i) in results" :key="r.slug + r.id + i" type="button" class="docs-result" @click="openResult(r)">
              <span class="docs-result__path">{{ r.docTitle }}<template v-if="r.id"> › </template><b v-if="r.id" v-html="mark(r.heading)"></b></span>
              <span class="docs-result__snip" v-html="mark(r.snippet)"></span>
            </button>
          </div>
          <nav v-else class="docs-nav">
            <div v-for="g in DOC_GROUPS" :key="g.group" class="docs-nav__group">
              <div class="docs-nav__title"><UiIcon :name="g.icon" :size="14" />{{ g.group }}</div>
              <RLink v-for="d in g.items" :key="d.slug" :to="'/docs/' + d.slug" class="docs-nav__item" :class="{ 'is-active': d.slug === slug }" active-class="">{{ d.title }}</RLink>
            </div>
          </nav>
        </div>
      </aside>

      <main class="docs-main">
        <button type="button" class="docs-menu" @click="navOpen = !navOpen"><UiIcon name="menu" :size="16" /> 私有部署与文档目录</button>
        <template v-if="doc">
          <div class="docs-crumb">
            <RLink to="/docs" active-class="">私有部署</RLink><UiIcon name="chevronRight" :size="12" /><span>{{ meta?.group }}</span><UiIcon name="chevronRight" :size="12" /><b>{{ meta?.title }}</b>
          </div>
          <article ref="article" class="md" @click="onArticleClick" v-html="doc.html"></article>
          <nav class="docs-pager">
            <RLink v-if="prev" :to="'/docs/' + prev.slug" class="docs-pager__item" active-class=""><small><UiIcon name="arrowLeft" :size="13" /> 上一篇</small><b>{{ prev.title }}</b></RLink>
            <span v-else></span>
            <RLink v-if="next" :to="'/docs/' + next.slug" class="docs-pager__item is-next" active-class=""><small>下一篇 <UiIcon name="arrowRight" :size="13" /></small><b>{{ next.title }}</b></RLink>
          </nav>
        </template>
        <div v-else class="docs-404">
          <div class="p-404__code" style="font-size: 72px">404</div>
          <p>没有这篇文档。</p>
          <RLink to="/docs" class="p-btn" active-class="">返回私有部署首页</RLink>
        </div>
      </main>

      <aside class="docs-toc">
        <div v-if="outline.length" class="docs-toc__inner">
          <div class="docs-toc__title">本页目录</div>
          <a v-for="h in outline" :key="h.id" :href="'#' + h.id" class="docs-toc__item" :class="['is-h' + h.depth, { 'is-active': active === h.id }]" @click="onOutline($event, h)">{{ h.text }}</a>
          <button type="button" class="docs-toc__top" @click="scrollToHash('')"><UiIcon name="chevronUp" :size="13" /> 回到顶部</button>
        </div>
      </aside>
    </div>
  </div>
</template>
