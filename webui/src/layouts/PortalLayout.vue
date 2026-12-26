<script setup vapor>
import { ref, onBeforeUnmount, computed, watch } from 'vue'
import RLink from '../router/RLink.vue'
import { router } from '../router/index.js'
import { auth, isGm, clearAuth } from '../stores/auth.js'
import { serverStatus, statusError, useServerStatus } from '../stores/portal.js'
import { authApi } from '../api/index.js'
import { toast } from '../stores/toast.js'
import UiIcon from '../components/UiIcon.vue'

const stop = useServerStatus()
onBeforeUnmount(stop)
const menuOpen = ref(false)
watch(() => router.current.path, () => { menuOpen.value = false })
const online = computed(() => serverStatus.value?.online ?? null)
const year = new Date().getFullYear()

async function logout() {
  await authApi.logout().catch(() => {})
  clearAuth()
  toast.success('已退出登录')
  router.push('/')
}
</script>

<template>
  <div class="portal">
    <header class="p-header">
      <div class="p-container p-header__inner">
        <RLink to="/" class="p-logo" :exact="true" active-class="">
          <img src="/favicon.svg" alt="" width="34" height="34" />
          <span class="p-logo__text"><span><b>DNF</b> 60 怀旧服</span><small>地下城与勇士 · 国服 60 版本</small></span>
        </RLink>
        <nav class="p-nav" :class="{ 'is-open': menuOpen }">
          <RLink to="/" exact>首页</RLink>
          <a href="/webplay/" class="p-nav__sub">网页版试玩</a>
          <RLink to="/download">下载</RLink>
          <RLink to="/docs" class="p-nav__icon"><UiIcon name="rocket" :size="14" />私有部署</RLink>
          <RLink to="/rank">排行榜</RLink>
          <RLink to="/letter" class="p-nav__letter"><UiIcon name="feather" :size="14" />写给勇士的一封信</RLink>
          <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener" class="p-nav__gh" title="GitHub - onlyGuo/dnf-60-server: DNF 60 服务器"><UiIcon name="github" :size="15" />GitHub</a>
          <template v-if="auth.token">
            <RLink to="/me">个人中心</RLink>
            <RLink v-if="isGm" to="/admin">管理控制台</RLink>
            <a href="#" class="p-nav__sub" @click.prevent="logout">退出</a>
          </template>
          <template v-else>
            <RLink to="/login">登录</RLink>
            <RLink to="/register" class="p-nav__cta">注册账号</RLink>
          </template>
        </nav>
        <div class="p-header__status" :title="statusError || '当前在线人数'">
          <i class="status-dot" :class="statusError ? 'is-off' : serverStatus ? 'is-on' : ''"></i>
          <span v-if="statusError">服务器离线</span>
          <span v-else-if="online !== null">在线 <b>{{ online }}</b></span>
          <span v-else>连接中…</span>
        </div>
        <button type="button" class="p-menu-btn" aria-label="菜单" @click="menuOpen = !menuOpen">
          <UiIcon :name="menuOpen ? 'x' : 'menu'" :size="22" />
        </button>
      </div>
    </header>
    <main class="p-main"><slot /></main>
    <footer class="p-footer">
      <div class="p-container p-footer__inner">
        <div>
          <div class="p-footer__brand">DNF 60 怀旧服</div>
          <div class="muted small">本服务器仅供学习交流，请支持正版游戏。游戏客户端版权归原权利人所有。</div>
        </div>
        <div class="p-footer__links">
          <a href="/webplay/">网页版试玩</a>
          <RLink to="/download">下载</RLink>
          <RLink to="/docs">私有部署</RLink>
          <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener">GitHub 开源</a>
          <RLink to="/rank">排行榜</RLink>
          <RLink to="/letter">写给勇士的一封信</RLink>
          <RLink to="/register">注册</RLink>
          <RLink to="/admin">控制台</RLink>
        </div>
        <div class="muted small">勇士集结地 · QQ 群 866626769 · © {{ year }} DNF 60 怀旧服</div>
      </div>
    </footer>
  </div>
</template>
