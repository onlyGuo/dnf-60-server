<script setup vapor>
import { ref, computed, watch } from 'vue'
import RLink from '../router/RLink.vue'
import { router } from '../router/index.js'
import { auth, clearAuth } from '../stores/auth.js'
import { theme, toggleTheme } from '../stores/theme.js'
import { authApi } from '../api/index.js'
import { roleName } from '../utils/constants.js'
import { confirm } from '../stores/dialogs.js'
import UiIcon from '../components/UiIcon.vue'
import UiDropdown from '../components/UiDropdown.vue'

const route = router.current
const collapsed = ref(localStorage.getItem('dnf.sidebar') === '1')
const mobileOpen = ref(false)
watch(collapsed, (v) => localStorage.setItem('dnf.sidebar', v ? '1' : '0'))
watch(() => route.path, () => { mobileOpen.value = false })

const MENU = [
  { group: '概览', items: [
    { to: '/admin', label: '仪表盘', icon: 'dashboard', exact: true },
    { to: '/admin/sessions', label: '在线会话', icon: 'wifi' },
    { to: '/admin/logs', label: '实时日志', icon: 'activity' },
    { to: '/admin/crashes', label: '崩溃日志', icon: 'alert' },
  ] },
  { group: '游戏运营', items: [
    { to: '/admin/accounts', label: '账号管理', icon: 'users' },
    { to: '/admin/characters', label: '角色管理', icon: 'sword' },
    { to: '/admin/news', label: '公告管理', icon: 'news' },
  ] },
  { group: '服务器', items: [
    { to: '/admin/server', label: '服务器配置', icon: 'settings', role: 2 },
    { to: '/admin/channels', label: '频道管理', icon: 'radio', role: 2 },
    { to: '/admin/versions', label: '客户端版本', icon: 'package' },
    { to: '/admin/pvf', label: 'PVF 管理', icon: 'layers' },
    { to: '/admin/files', label: '文件管理', icon: 'folder', role: 2 },
  ] },
  { group: '开发与运维', items: [
    { to: '/admin/scripts', label: '协议管理', icon: 'code', role: 2 },
    { to: '/admin/db', label: '数据库管理', icon: 'database', role: 2 },
    { to: '/admin/mcp', label: 'MCP / Agent', icon: 'bot', role: 2 },
    { to: '/admin/audit', label: '审计日志', icon: 'shield' },
  ] },
]
const menu = computed(() => MENU.map((g) => ({ ...g, items: g.items.filter((i) => !i.role || auth.role >= i.role) })).filter((g) => g.items.length))
const crumbs = computed(() => {
  const out = []
  const parent = route.meta.parent
  if (parent) {
    const p = MENU.flatMap((g) => g.items).find((i) => i.to === parent)
    if (p) out.push({ to: p.to, label: p.label })
  }
  out.push({ label: route.meta.title || '' })
  return out
})
const userMenu = computed(() => [
  { label: '返回门户首页', value: 'portal', icon: 'home' },
  { label: theme.value === 'dark' ? '切换浅色主题' : '切换深色主题', value: 'theme', icon: theme.value === 'dark' ? 'sun' : 'moon' },
  { divider: true },
  { label: '退出登录', value: 'logout', icon: 'logout', danger: true },
])
async function onUser(cmd) {
  if (cmd === 'portal') router.push('/')
  else if (cmd === 'theme') toggleTheme()
  else if (cmd === 'logout') {
    if (!(await confirm({ title: '退出登录', message: '确定退出控制台？' }))) return
    await authApi.logout().catch(() => {})
    clearAuth()
    router.push('/admin/login')
  }
}
</script>

<template>
  <div class="admin" :class="{ 'is-collapsed': collapsed, 'is-mobile-open': mobileOpen }">
    <aside class="a-side">
      <RLink to="/admin" class="a-brand" exact active-class="">
        <img src="/favicon.svg" alt="" width="28" height="28" />
        <span class="a-brand__text">DNF 60 <small>管理控制台</small></span>
      </RLink>
      <nav class="a-menu">
        <div v-for="g in menu" :key="g.group" class="a-menu__group">
          <div class="a-menu__title">{{ g.group }}</div>
          <RLink v-for="it in g.items" :key="it.to" :to="it.to" :exact="!!it.exact" class="a-menu__item" :title="collapsed ? it.label : null">
            <UiIcon :name="it.icon" :size="17" />
            <span class="a-menu__label">{{ it.label }}</span>
            <span v-if="it.role === 2" class="a-menu__lock" title="仅超级管理员"><UiIcon name="lock" :size="11" /></span>
          </RLink>
        </div>
      </nav>
      <button type="button" class="a-side__collapse" :title="collapsed ? '展开侧边栏' : '收起侧边栏'" @click="collapsed = !collapsed">
        <UiIcon :name="collapsed ? 'chevronRight' : 'chevronLeft'" :size="15" />
        <span class="a-menu__label">收起菜单</span>
      </button>
    </aside>
    <div class="a-side-mask" @click="mobileOpen = false"></div>
    <div class="a-body">
      <header class="a-top">
        <button type="button" class="a-top__btn a-top__menu" title="菜单" @click="mobileOpen = !mobileOpen"><UiIcon name="menu" :size="18" /></button>
        <div class="a-crumbs">
          <template v-for="(c, i) in crumbs" :key="i">
            <UiIcon v-if="i > 0" name="chevronRight" :size="13" class="muted" />
            <RLink v-if="c.to" :to="c.to" class="a-crumbs__link" active-class="">{{ c.label }}</RLink>
            <span v-else class="a-crumbs__cur">{{ c.label }}</span>
          </template>
        </div>
        <div class="a-top__right">
          <button type="button" class="a-top__btn" :title="theme === 'dark' ? '切换浅色主题' : '切换深色主题'" @click="toggleTheme">
            <UiIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="17" />
          </button>
          <a class="a-top__btn" href="/" title="打开门户" target="_blank" rel="noopener"><UiIcon name="external" :size="16" /></a>
          <UiDropdown :items="userMenu" @command="onUser">
            <button type="button" class="a-user">
              <span class="a-user__avatar">{{ (auth.username || '?').slice(0, 1).toUpperCase() }}</span>
              <span class="a-user__info"><b>{{ auth.username }}</b><small>{{ roleName(auth.role) }}</small></span>
              <UiIcon name="chevronDown" :size="13" />
            </button>
          </UiDropdown>
        </div>
      </header>
      <main class="a-main" :class="{ 'is-full': route.meta.full }"><slot /></main>
    </div>
  </div>
</template>
