<script setup vapor>
import { computed, onMounted } from 'vue'
import { router } from '../../../router/index.js'
import { isSuper } from '../../../stores/auth.js'
import { versions, loadVersions, viewingCode, viewingInfo, viewingIsActive, viewVersion } from '../../../stores/clientVersions.js'
import UiTabs from '../../../components/UiTabs.vue'
import UiIcon from '../../../components/UiIcon.vue'
import UiSpinner from '../../../components/UiSpinner.vue'
import UiButton from '../../../components/UiButton.vue'

/**
 * 按客户端版本隔离的页面外壳（协议管理 / PVF 管理 / 文件管理）：顶部版本标签，切换后以新版本重新挂载页面。
 */
const props = defineProps({
  /** 页面组件 */
  page: { type: Object, required: true },
  /** 页面名称（提示文字用） */
  label: { type: String, default: '' },
})

const tabs = computed(() => versions.items.map((v) => ({
  key: v.code,
  label: v.name,
  icon: v.active ? 'checkCircle' : (v.builtin ? 'package' : 'layers'),
  badge: v.active ? '激活' : null,
})))

async function pick(code) {
  if (code === viewingCode.value) return
  if (!(await router.confirmLeave())) return
  // 打开中的脚本 / 文件属于原版本，切换后不再沿用
  router.setQuery({ id: null, path: null, dir: null, diff: null })
  viewVersion(code)
}

onMounted(() => { loadVersions(true).catch(() => {}) })
</script>

<template>
  <div class="vscope">
    <div class="vscope-bar">
      <span class="vscope-bar__title"><UiIcon name="layers" :size="14" /> 客户端版本</span>
      <UiTabs v-if="versions.loaded" :model-value="viewingCode" :tabs="tabs" size="sm" @change="pick" />
      <span v-else-if="versions.error" class="danger-text small">版本列表加载失败：{{ versions.error }}</span>
      <UiSpinner v-else :size="14" />
      <span class="vscope-bar__hint">
        <template v-if="versions.loaded && !viewingIsActive && viewingInfo">
          <UiIcon name="info" :size="13" />
          正在查看未激活的「{{ viewingInfo.name }}」：这里的修改不影响在线玩家，激活该版本后生效
        </template>
        <template v-else-if="versions.loaded && viewingInfo">
          <UiIcon name="checkCircle" :size="13" class="success-text" />
          「{{ viewingInfo.name }}」是激活版本，{{ props.label || '修改' }}即对在线服务生效
        </template>
      </span>
      <UiButton v-if="isSuper" size="sm" type="ghost" icon="settings" @click="router.push('/admin/versions')">版本管理</UiButton>
    </div>
    <div v-if="versions.loaded" class="vscope-body">
      <component :is="props.page" :key="viewingCode" />
    </div>
    <div v-else-if="!versions.error" class="center" style="padding: 60px"><UiSpinner text="加载客户端版本…" /></div>
  </div>
</template>
