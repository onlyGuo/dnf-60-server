<script setup vapor>
import RLink from '../../router/RLink.vue'
import UiEmpty from '../../components/UiEmpty.vue'
</script>

<template>
  <div class="ui-card" style="padding: 40px 0">
    <UiEmpty icon="help" text="页面不存在" desc="请检查地址是否正确，或从左侧菜单进入。">
      <RLink to="/admin" class="ui-btn ui-btn--primary ui-btn--md">返回仪表盘</RLink>
    </UiEmpty>
  </div>
</template>
