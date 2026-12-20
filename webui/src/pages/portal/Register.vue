<script setup vapor>
import { reactive, ref, computed } from 'vue'
import RLink from '../../router/RLink.vue'
import { router } from '../../router/index.js'
import { authApi } from '../../api/index.js'
import { setAuth } from '../../stores/auth.js'
import { serverStatus } from '../../stores/portal.js'
import { toast } from '../../stores/toast.js'
import { checkUsername, checkPassword } from '../../utils/constants.js'
import UiInput from '../../components/UiInput.vue'
import UiButton from '../../components/UiButton.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiIcon from '../../components/UiIcon.vue'

const form = reactive({ username: '', password: '', confirm: '' })
const errors = reactive({ username: '', password: '', confirm: '' })
const loading = ref(false)
const serverError = ref('')
const closed = computed(() => serverStatus.value && serverStatus.value.allowRegister === false)

const strength = computed(() => {
  const p = form.password
  if (!p) return 0
  let s = 0
  if (p.length >= 8) s++
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++
  if (/\d/.test(p)) s++
  if (/[^A-Za-z0-9]/.test(p)) s++
  return Math.max(1, Math.min(3, s))
})

function validate() {
  errors.username = checkUsername(form.username)
  errors.password = checkPassword(form.password)
  errors.confirm = !form.confirm ? '请再次输入密码' : form.confirm !== form.password ? '两次输入的密码不一致' : ''
  return !errors.username && !errors.password && !errors.confirm
}
async function submit() {
  serverError.value = ''
  if (!validate()) return
  loading.value = true
  try {
    await authApi.register(form.username, form.password)
    toast.success('注册成功')
    try {
      setAuth(await authApi.login(form.username, form.password))
      router.replace('/me')
    } catch {
      router.replace('/login')
    }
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
      <h1 class="p-auth__title">注册账号</h1>
      <p class="p-auth__sub">账号用于登录器和游戏，注册后即可下载补丁进入游戏。</p>
      <div v-if="closed" class="p-auth__error"><UiIcon name="ban" :size="14" /> 当前服务器未开放注册，请联系管理员。</div>
      <form @submit.prevent="submit">
        <UiFormItem label="账号" :error="errors.username" hint="3~20 位字母、数字或下划线，注册后不可修改">
          <UiInput v-model="form.username" size="lg" icon="user" maxlength="20" placeholder="请输入账号" autocomplete="username" autofocus :invalid="!!errors.username" @blur="form.username && (errors.username = checkUsername(form.username))" />
        </UiFormItem>
        <UiFormItem label="密码" :error="errors.password" hint="6~32 位可见字符（字母、数字、符号），不能包含 ? 和 &quot;">
          <UiInput v-model="form.password" size="lg" type="password" icon="lock" maxlength="32" placeholder="请输入密码" autocomplete="new-password" :invalid="!!errors.password" @blur="form.password && (errors.password = checkPassword(form.password))" />
          <div v-if="form.password && !errors.password" class="p-strength" :class="'is-' + strength">
            <i></i><i></i><i></i><span>{{ ['', '弱', '中', '强'][strength] }}</span>
          </div>
        </UiFormItem>
        <UiFormItem label="确认密码" :error="errors.confirm">
          <UiInput v-model="form.confirm" size="lg" type="password" icon="lock" maxlength="32" placeholder="再次输入密码" autocomplete="new-password" :invalid="!!errors.confirm" @enter="submit" />
        </UiFormItem>
        <div v-if="serverError" class="p-auth__error">{{ serverError }}</div>
        <UiButton type="primary" size="lg" block native-type="submit" :loading="loading" :disabled="closed">注册</UiButton>
      </form>
      <div class="p-auth__foot">已有账号？<RLink to="/login">去登录</RLink></div>
    </div>
  </section>
</template>
