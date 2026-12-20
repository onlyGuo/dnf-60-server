<script setup vapor>
import { computed, watch } from 'vue'
import { router } from './router/index.js'
import { setArea } from './stores/theme.js'
import PortalLayout from './layouts/PortalLayout.vue'
import AdminLayout from './layouts/AdminLayout.vue'
import ToastHost from './components/ToastHost.vue'
import DialogHost from './components/DialogHost.vue'

const route = router.current
const view = router.view
const navLoading = router.loading
const area = computed(() => route.meta.area || 'portal')
watch(area, (a) => setArea(a), { immediate: true })
const layout = computed(() => (route.meta.blank ? null : area.value === 'admin' ? AdminLayout : PortalLayout))
// 同一路由记录内只换参数时（例如文档中心切换章节）保留页面实例：meta.keepAlive
const pageKey = computed(() => (route.meta.keepAlive && route.record ? route.record.path : route.path))
</script>

<template>
  <div v-if="navLoading" class="route-progress"><i></i></div>
  <component :is="layout" v-if="layout && view">
    <component :is="view" :key="pageKey" />
  </component>
  <component :is="view" v-else-if="view" :key="pageKey" />
  <ToastHost />
  <DialogHost />
</template>
