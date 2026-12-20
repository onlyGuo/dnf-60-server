<script setup vapor>
import UiDialog from './UiDialog.vue'
import ItemPicker from './ItemPicker.vue'

/** 弹窗形式的物品选择器：选中即关闭并返回物品 */
const props = defineProps({ open: Boolean, title: { type: String, default: '选择物品' } })
const emit = defineEmits(['update:open', 'pick'])
function pick(it) {
  emit('pick', it)
  emit('update:open', false)
}
</script>

<template>
  <UiDialog :open="open" :title="title" width="820px" @update:open="emit('update:open', $event)">
    <div style="height: 560px; max-height: 64vh">
      <ItemPicker v-if="open" @pick="pick" />
    </div>
  </UiDialog>
</template>
