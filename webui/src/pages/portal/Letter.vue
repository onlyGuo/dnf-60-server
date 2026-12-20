<script setup vapor>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import RLink from '../../router/RLink.vue'
import { renderMarkdown } from '../../utils/markdown.js'
import { title, subtitle, bodyMd } from '../../content/letter.js'
import UiIcon from '../../components/UiIcon.vue'
import QqGroupCard from '../../components/QqGroupCard.vue'

const html = renderMarkdown(bodyMd, { headingIds: false }).html
const paper = ref(null)
const ready = ref(false)
let io = null

onMounted(() => {
  const el = paper.value
  if (!el) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const blocks = [...el.querySelectorAll('.l-body > *')]
  blocks.forEach((b, i) => {
    b.classList.add('l-reveal')
    const txt = b.textContent.trim()
    if (b.tagName === 'HR') b.classList.add('l-orn')
    else if (b.tagName === 'P' && b.children.length === 1 && b.firstElementChild.tagName === 'STRONG' && /^——/.test(txt)) b.classList.add('l-sign')
    else if (i === 0 && /[：:]$/.test(txt)) b.classList.add('l-greet')
  })
  ready.value = true
  if (reduce || !('IntersectionObserver' in window)) {
    blocks.forEach((b) => b.classList.add('is-in'))
    return
  }
  // 首屏内的段落依次淡入，之后随滚动逐段出现
  let first = 0
  io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue
      const b = e.target
      b.style.transitionDelay = (first < 8 ? first++ * 140 : 60) + 'ms'
      b.classList.add('is-in')
      io.unobserve(b)
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 })
  blocks.forEach((b) => io.observe(b))
})
onBeforeUnmount(() => io?.disconnect())
</script>

<template>
  <div class="letter">
    <div class="letter__sky" aria-hidden="true"><i class="l-stars l-stars--1"></i><i class="l-stars l-stars--2"></i><i class="l-stars l-stars--3"></i><i class="letter__glow"></i></div>
    <header class="letter__head">
      <div class="letter__eyebrow"><span></span>致 · 每一位阿拉德的勇士<span></span></div>
      <h1 class="letter__title">{{ title }}</h1>
      <p class="letter__subtitle">{{ subtitle }}</p>
      <div class="letter__divider" aria-hidden="true"><i></i><b>✦</b><i></i></div>
    </header>

    <article ref="paper" class="l-paper" :class="{ 'is-ready': ready }">
      <div class="l-paper__edge" aria-hidden="true"></div>
      <div class="l-body" v-html="html"></div>
      <div class="l-seal" aria-hidden="true"><span>2008</span></div>
    </article>

    <section class="letter__join">
      <QqGroupCard />
      <div class="letter__links">
        <RLink to="/download" class="p-btn p-btn--primary p-btn--lg"><UiIcon name="download" :size="18" /> 下载补丁，回到阿拉德</RLink>
        <RLink to="/" class="p-btn p-btn--lg" :exact="true" active-class=""><UiIcon name="home" :size="18" /> 返回首页</RLink>
      </div>
    </section>
  </div>
</template>
