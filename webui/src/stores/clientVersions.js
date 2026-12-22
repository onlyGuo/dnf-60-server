import { reactive, computed } from 'vue'
import { versionApi } from '../api/index.js'
import { viewingVersion, setViewingVersion } from './versionScope.js'

/** 客户端版本列表（版本标签、版本管理页共用） */
export const versions = reactive({ items: [], active: '', loaded: false, loading: false, error: '' })

let pending = null

/** 加载版本列表；查看中的版本已不存在时回到激活版本 */
export function loadVersions(force = false) {
  if (pending && !force) return pending
  versions.loading = true
  pending = versionApi.list({ silent: true })
    .then((r) => {
      versions.items = r.items || []
      versions.active = r.active || ''
      versions.loaded = true
      versions.error = ''
      if (viewingVersion.value && !versions.items.some((v) => v.code === viewingVersion.value)) setViewingVersion('')
      return versions
    })
    .catch((e) => {
      versions.error = e.message
      throw e
    })
    .finally(() => {
      versions.loading = false
      pending = null
    })
  return pending
}

/** 当前查看的版本代号（未选择时 = 激活版本） */
export const viewingCode = computed(() => viewingVersion.value || versions.active)
export const viewingInfo = computed(() => versions.items.find((v) => v.code === viewingCode.value) || null)
export const viewingIsActive = computed(() => !!versions.active && viewingCode.value === versions.active)

/** 切换查看的版本（选择激活版本时清空，跟随服务端激活版本） */
export function viewVersion(code) {
  setViewingVersion(code === versions.active ? '' : code)
}
