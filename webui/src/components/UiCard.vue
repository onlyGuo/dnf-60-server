<script setup vapor>
import { useSlots } from 'vue'
import UiIcon from './UiIcon.vue'
const props = defineProps({
  title: String,
  icon: String,
  desc: String,
  /** 内容区不留内边距 */
  flush: Boolean,
})
const slots = useSlots()
</script>

<template>
  <section class="ui-card" :class="{ 'is-flush': flush }">
    <header v-if="title || slots.header || slots.extra" class="ui-card__head">
      <div class="ui-card__title">
        <UiIcon v-if="icon" :name="icon" :size="16" />
        <slot name="header">{{ title }}</slot>
        <span v-if="desc" class="ui-card__desc">{{ desc }}</span>
      </div>
      <div class="ui-card__extra"><slot name="extra" /></div>
    </header>
    <div class="ui-card__body"><slot /></div>
  </section>
</template>
