<script setup vapor>
import { toasts, remove } from '../stores/toast.js'
import UiIcon from './UiIcon.vue'
const ICON = { success: 'checkCircle', error: 'xCircle', warning: 'alert', info: 'info' }
</script>

<template>
  <Teleport to="body">
    <div class="ui-toasts">
      <div v-for="t in toasts" :key="t.id" class="ui-toast" :class="'ui-toast--' + t.type" @click="remove(t.id)">
        <UiIcon :name="ICON[t.type]" :size="16" />
        <span class="ui-toast__text">{{ t.text }}</span>
        <span v-if="t.count > 1" class="ui-toast__count">×{{ t.count }}</span>
      </div>
    </div>
  </Teleport>
</template>
