<script setup vapor>
import { reactive, ref, onMounted } from 'vue'
import { router } from '../../router/index.js'
import { authApi } from '../../api/index.js'
import { setAuth, auth, clearAuth } from '../../stores/auth.js'
import { theme, toggleTheme } from '../../stores/theme.js'
import { toast } from '../../stores/toast.js'
import { checkUsername } from '../../utils/constants.js'
import UiInput from '../../components/UiInput.vue'
import UiButton from '../../components/UiButton.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiIcon from '../../components/UiIcon.vue'

const form = reactive({ username: '', password: '' })
const errors = reactive({ username: '', password: '' })
const loading = ref(false)
const serverError = ref('')

onMounted(() => {
  if (router.current.query.denied) serverError.value = '当前账号不是 GM，无法进入控制台，请使用管理员账号登录。'
  else if (auth.token && auth.role >= 1) router.replace(safeRedirect())
})
function safeRedirect() {
  const r = router.current.query.redirect
  return r && r.startsWith('/admin') ? r : '/admin'
}
async function submit() {
  errors.username = checkUsername(form.username)
  errors.password = form.password ? '' : '请输入密码'
  serverError.value = ''
  if (errors.username || errors.password) return
  loading.value = true
  try {
    const r = await authApi.login(form.username, form.password)
    if (r.role < 1) {
      serverError.value = '该账号没有控制台权限（需要 GM 或超级管理员）。'
      // 令牌对门户仍有效：保存为门户登录状态
      setAuth(r)
      return
    }
    setAuth(r)
    toast.success('登录成功')
    router.replace(safeRedirect())
  } catch (e) {
    serverError.value = e.message
  } finally {
    loading.value = false
  }
}
function usePortal() {
  router.push('/')
}
</script>

<template>
  <div class="a-login">
    <button type="button" class="a-top__btn a-login__theme" :title="theme === 'dark' ? '浅色主题' : '深色主题'" @click="toggleTheme">
      <UiIcon :name="theme === 'dark' ? 'sun' : 'moon'" :size="17" />
    </button>
    <div class="a-login__card">
      <div class="a-login__brand">
        <img src="/favicon.svg" alt="" width="42" height="42" />
        <div>
          <h1>DNF 60 管理控制台</h1>
          <p>仅限 GM 与超级管理员登录</p>
        </div>
      </div>
      <form @submit.prevent="submit">
        <UiFormItem label="账号" :error="errors.username">
          <UiInput v-model="form.username" size="lg" icon="user" placeholder="管理员账号" autocomplete="username" autofocus :invalid="!!errors.username" />
        </UiFormItem>
        <UiFormItem label="密码" :error="errors.password">
          <UiInput v-model="form.password" size="lg" type="password" icon="lock" placeholder="密码" autocomplete="current-password" :invalid="!!errors.password" @enter="submit" />
        </UiFormItem>
        <div v-if="serverError" class="notice notice--danger mb-12"><UiIcon name="alert" :size="14" /><span>{{ serverError }}</span></div>
        <UiButton type="primary" size="lg" block native-type="submit" :loading="loading">登录控制台</UiButton>
      </form>
      <div class="a-login__foot">
        <a href="/" @click.prevent="usePortal">← 返回门户</a>
        <span>登录有效期 12 小时</span>
      </div>
    </div>
  </div>
</template>
