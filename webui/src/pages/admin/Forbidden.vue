<script setup vapor>
import RLink from '../../router/RLink.vue'
import UiEmpty from '../../components/UiEmpty.vue'
import { router } from '../../router/index.js'
import { auth } from '../../stores/auth.js'
import { roleName } from '../../utils/constants.js'
const from = router.current.query.from
</script>

<template>
  <div class="ui-card" style="padding: 40px 0">
    <UiEmpty icon="lock" text="权限不足" :desc="'当前身份为「' + roleName(auth.role) + '」，' + (from ? '页面 ' + from + ' ' : '该页面') + '仅超级管理员可访问。'">
      <RLink to="/admin" class="ui-btn ui-btn--primary ui-btn--md">返回仪表盘</RLink>
    </UiEmpty>
  </div>
</template>
