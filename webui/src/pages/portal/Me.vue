<script setup vapor>
import { ref, reactive, onMounted } from 'vue'
import { router } from '../../router/index.js'
import RLink from '../../router/RLink.vue'
import { authApi } from '../../api/index.js'
import { clearAuth, isGm } from '../../stores/auth.js'
import { toast } from '../../stores/toast.js'
import { confirm } from '../../stores/dialogs.js'
import { checkPassword, fullJobName, jobName, roleName, JOB_COLORS, JOB_SHORT, villageName } from '../../utils/constants.js'
import { fmtTime, fmtNum, fmtGold, fmtAgo } from '../../utils/format.js'
import UiIcon from '../../components/UiIcon.vue'
import UiInput from '../../components/UiInput.vue'
import UiButton from '../../components/UiButton.vue'
import UiFormItem from '../../components/UiFormItem.vue'
import UiSpinner from '../../components/UiSpinner.vue'

const me = ref(null)
const loading = ref(true)
const error = ref('')
const pwd = reactive({ old: '', next: '', confirm: '' })
const pwdErr = reactive({ old: '', next: '', confirm: '', server: '' })
const pwdLoading = ref(false)

async function load() {
  loading.value = true
  error.value = ''
  try {
    me.value = await authApi.me()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
async function changePwd() {
  pwdErr.old = pwd.old ? '' : '请输入当前密码'
  pwdErr.next = checkPassword(pwd.next)
  if (!pwdErr.next && pwd.next === pwd.old) pwdErr.next = '新密码不能与当前密码相同'
  pwdErr.confirm = pwd.confirm !== pwd.next ? '两次输入的新密码不一致' : ''
  pwdErr.server = ''
  if (pwdErr.old || pwdErr.next || pwdErr.confirm) return
  pwdLoading.value = true
  try {
    await authApi.changePassword(pwd.old, pwd.next)
    toast.success('密码已修改，请使用新密码重新登录')
    clearAuth()
    router.replace('/login')
  } catch (e) {
    pwdErr.server = e.message
  } finally {
    pwdLoading.value = false
  }
}
async function logout() {
  if (!(await confirm({ title: '退出登录', message: '确定退出当前账号？' }))) return
  await authApi.logout().catch(() => {})
  clearAuth()
  toast.success('已退出登录')
  router.replace('/')
}
onMounted(load)
</script>

<template>
  <section class="p-page-hero is-compact">
    <div class="p-container flex between wrap gap-12">
      <div>
        <h1 class="p-page-hero__title">个人中心</h1>
        <p class="p-page-hero__desc">账号信息、点券与角色一览。</p>
      </div>
      <div class="flex gap-8">
        <RLink v-if="isGm" to="/admin" class="p-btn"><UiIcon name="dashboard" :size="16" /> 管理控制台</RLink>
        <button type="button" class="p-btn" @click="logout"><UiIcon name="logout" :size="16" /> 退出登录</button>
      </div>
    </div>
  </section>
  <section class="p-section">
    <div class="p-container">
      <div v-if="loading" class="p-panel p-empty"><UiSpinner text="加载中…" /></div>
      <div v-else-if="error" class="p-panel p-empty">{{ error }} <button type="button" class="p-link" @click="load">重试</button></div>
      <template v-else-if="me">
        <div class="p-me-grid">
          <div class="p-panel p-account">
            <div class="p-account__head">
              <div class="p-account__avatar">{{ me.username.slice(0, 1).toUpperCase() }}</div>
              <div>
                <div class="p-account__name">{{ me.username }}</div>
                <div class="muted small">账号 ID {{ me.id }} · {{ roleName(me.role) }}<span v-if="me.status" class="danger-text"> · 已封禁</span></div>
              </div>
            </div>
            <div class="p-account__money">
              <div><span>点券</span><b>{{ fmtNum(me.cera) }}</b></div>
              <div><span>代币券</span><b>{{ fmtNum(me.cera_point) }}</b></div>
            </div>
            <table class="p-kv">
              <tbody>
                <tr><th>注册时间</th><td>{{ fmtTime(me.created_at) }}</td></tr>
                <tr><th>最近登录</th><td>{{ me.last_login_at ? fmtTime(me.last_login_at) + '（' + fmtAgo(me.last_login_at) + '）' : '—' }}</td></tr>
                <tr><th>角色数量</th><td>{{ me.characters?.length || 0 }}</td></tr>
              </tbody>
            </table>
          </div>

          <div class="p-panel">
            <div class="p-panel__title">修改密码</div>
            <form class="p-pwd" @submit.prevent="changePwd">
              <UiFormItem label="当前密码" :error="pwdErr.old">
                <UiInput v-model="pwd.old" type="password" autocomplete="current-password" :invalid="!!pwdErr.old" />
              </UiFormItem>
              <UiFormItem label="新密码" :error="pwdErr.next" hint="6~32 位可见字符，不能包含 ? 和 &quot;">
                <UiInput v-model="pwd.next" type="password" maxlength="32" autocomplete="new-password" :invalid="!!pwdErr.next" />
              </UiFormItem>
              <UiFormItem label="确认新密码" :error="pwdErr.confirm">
                <UiInput v-model="pwd.confirm" type="password" maxlength="32" autocomplete="new-password" :invalid="!!pwdErr.confirm" @enter="changePwd" />
              </UiFormItem>
              <div v-if="pwdErr.server" class="p-auth__error">{{ pwdErr.server }}</div>
              <UiButton type="primary" native-type="submit" :loading="pwdLoading">修改密码</UiButton>
              <span class="muted small" style="margin-left: 10px">修改后所有设备需要重新登录</span>
            </form>
          </div>
        </div>

        <div class="p-section__head mt-16"><h2 class="p-section__title">我的角色</h2><span class="p-section__sub">{{ me.characters?.length || 0 }} 个角色</span></div>
        <div v-if="!me.characters?.length" class="p-panel p-empty">还没有角色，进入游戏创建你的第一个冒险家吧！</div>
        <div v-else class="p-chars">
          <div v-for="c in me.characters" :key="c.id" class="p-char">
            <div class="p-char__top">
              <span class="job-badge job-badge--lg" :style="{ background: JOB_COLORS[c.job] || '#666' }">{{ JOB_SHORT[c.job] || '?' }}</span>
              <div class="flex-1">
                <div class="p-char__name">{{ c.name }}</div>
                <div class="p-char__job">{{ fullJobName(c.job, c.grow_type) }}<span v-if="c.grow_type"> · {{ jobName(c.job) }}</span></div>
              </div>
              <div class="p-char__lv">Lv.<b>{{ c.level }}</b></div>
            </div>
            <div class="p-char__meta">
              <span><UiIcon name="coin" :size="13" /> {{ fmtGold(c.gold) }}</span>
              <span><UiIcon name="map" :size="13" /> {{ villageName(c.village) }}</span>
              <span><UiIcon name="clock" :size="13" /> {{ c.last_login_at ? fmtAgo(c.last_login_at) : '未登录' }}</span>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
