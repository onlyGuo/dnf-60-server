<script setup vapor>
import { ref, onMounted } from 'vue'
import RLink from '../../router/RLink.vue'
import { router } from '../../router/index.js'
import { portalApi } from '../../api/index.js'
import { fmtTime } from '../../utils/format.js'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'

const item = ref(null)
const loading = ref(true)
const error = ref('')
onMounted(async () => {
  try {
    const list = await portalApi.news(100)
    item.value = list.find((n) => String(n.id) === router.current.params.id) || null
    if (!item.value) error.value = '公告不存在或已下线'
    else document.title = item.value.title + ' · DNF 60 怀旧服'
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="p-section">
    <div class="p-container p-narrow">
      <RLink to="/" class="p-link"><UiIcon name="chevronLeft" :size="14" /> 返回首页</RLink>
      <div v-if="loading" class="p-panel p-empty mt-12"><UiSpinner text="加载中…" /></div>
      <div v-else-if="error" class="p-panel p-empty mt-12">{{ error }}</div>
      <article v-else class="p-panel p-article mt-12">
        <h1>{{ item.title }}</h1>
        <div class="p-news-detail__meta">
          <span class="p-news__cat" :class="{ 'is-pinned': item.pinned }">{{ item.category || '公告' }}</span>
          <span>{{ fmtTime(item.created_at, false) }}</span>
          <span v-if="item.author">发布：{{ item.author }}</span>
        </div>
        <div class="p-news-detail__content">{{ item.content }}</div>
      </article>
    </div>
  </section>
</template>
