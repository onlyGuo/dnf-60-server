<script setup vapor>
const props = defineProps({ size: { type: Number, default: 20 }, text: String })
</script>

<template>
  <span class="ui-spinner-wrap">
    <span class="ui-spinner" :style="{ width: size + 'px', height: size + 'px' }"></span>
    <span v-if="text" class="ui-spinner__text">{{ text }}</span>
  </span>
</template>
