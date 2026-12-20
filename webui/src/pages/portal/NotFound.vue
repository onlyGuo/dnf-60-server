<script setup vapor>
import RLink from '../../router/RLink.vue'
</script>

<template>
  <section class="p-section">
    <div class="p-container p-404">
      <div class="p-404__code">404</div>
      <p>你要找的页面不存在，可能已被移动或删除。</p>
      <RLink to="/" class="p-btn p-btn--primary">返回首页</RLink>
    </div>
  </section>
</template>
