<script setup vapor>
import { reactive, ref } from 'vue'
import RLink from '../../router/RLink.vue'
import { router } from '../../router/index.js'
import { authApi } from '../../api/index.js'
import { setAuth } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { checkUsername } from '../../utils/constants.js'
import UiInput from '../../components/UiInput.vue'
import UiButton from '../../components/UiButton.vue'
import UiFormItem from '../../components/UiFormItem.vue'

const form = reactive({ username: '', password: '' })
const errors = reactive({ username: '', password: '' })
const loading = ref(false)
const serverError = ref('')

async function submit() {
  errors.username = checkUsername(form.username)
  errors.password = form.password ? '' : '请输入密码'
  serverError.value = ''
  if (errors.username || errors.password) return
  loading.value = true
  try {
    const r = await authApi.login(form.username, form.password)
    setAuth(r)
    toast.success('欢迎回来，' + r.username)
    const redirect = router.current.query.redirect
    router.replace(redirect && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/me')
  } catch (e) {
    serverError.value = e.message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="p-auth">
    <div class="p-auth__card">
      <h1 class="p-auth__title">登录</h1>
      <p class="p-auth__sub">使用游戏账号登录官网，查看角色与点券。</p>
      <form @submit.prevent="submit">
        <UiFormItem label="账号" :error="errors.username">
          <UiInput v-model="form.username" size="lg" icon="user" placeholder="3~20 位字母、数字或下划线" autocomplete="username" autofocus :invalid="!!errors.username" />
        </UiFormItem>
        <UiFormItem label="密码" :error="errors.password">
          <UiInput v-model="form.password" size="lg" type="password" icon="lock" placeholder="请输入密码" autocomplete="current-password" :invalid="!!errors.password" @enter="submit" />
        </UiFormItem>
        <div v-if="serverError" class="p-auth__error">{{ serverError }}</div>
        <UiButton type="primary" size="lg" block native-type="submit" :loading="loading">登录</UiButton>
      </form>
      <div class="p-auth__foot">还没有账号？<RLink to="/register">立即注册</RLink></div>
    </div>
  </section>
</template>
